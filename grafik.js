/* grafik.js — Работен график (етап 1г, 02.11.2026): месечният график на обекта и
   персоналът. Модулът е в разработка: табът се вижда само от имейлите с роля в
   grafik_access (view / trz / edit от 27.11.2026; преди — beta; HIDDEN-FEATURES.md) —
   браузърът го научава от grafik-api „me“, защото списъкът не е публичен; данните са
   само през grafik-api (таблиците grafik_* са без права за anon) и само след личния ПИН.
   Изчисленията — в grafik-engine.js (GrafikEngine), общи с файла за ТРЗ (1д).

   Въвеждане: само клавиатура — буква / число 0,5–24 (през 0,5; от 16.12.2026), стрелки, Tab, Enter, Delete;
   поставяне от Excel (Ctrl+V); Ctrl+L — заключва/отключва официалния код на
   клетката. Автозапис по ред (grSaveSoon).

   „📎 Документи“ (25.12.2026, сесия grafik-dokumenti-1): болничен / отпуск към отсъствие — САМО в панела „📎 Документи“
   (grDocs*). Нарочно НЕ се показва в: клетките на таблицата, Excel-а, печата, „Днес“ и имейлите.
   Етап 2 (решение на Тенчо 25.12.2026, сесия grafik-dokumenti-2): документът е с дати и се сравнява с графика
   (GrafikEngine.docPlan). Нанесеният код е обикновен код — вижда се навсякъде, където се виждат кодовете (работен,
   официален, „Днес“, Excel, печат, отчет по хора). Самият документ, „чака ТРЗ“, причината за отказ и „графикът не
   съвпада“ са САМО в панела — не в Excel-а, печата, „Днес“ и имейлите.
   Етап 3 (решения на Тенчо 25–26.12.2026, сесия grafik-dokumenti-3): „✔ Обработен“ от ТРЗ / admin и броячите в „🏬 Обекти“
   (само числа, без имена). „Обработен“, файловете без запис и броячите също НЕ са в Excel-а за ТРЗ, обобщението, печата, „Днес“
   и имейлите — медицински данни. */

var GR_LETTERS_FALLBACK = ['ЛД','ЗД','П','В','М','О','Б','НО','К','О4'];
var GR_WORK_LETTERS = ['ЛД','ЗД','П','В','М','К'];
/* Т.4: нова буква от „Смени и букви“ (работен код) също е смяна — по настройката на отворения месец. */
var grWorkPFor = null, grWorkPv = null;
/* Т.6 (02.12.2026): „Не влиза в човекочасовете на обекта“ (регионален, назначен на обекта) — човекът е в
   графика, бланката за ТРЗ и нормата, но не в „На смяна“, сборовете, покритието и сборовете при „Подай“. */
function grInStoreHours(s){ return !(s && s.not_in_store_hours === true); }
/* 10.12.2026 (решение на Тенчо): такъв човек не се проверява и по вътрешната норма (184) — „Часове“ /
   „До нормата“ в работния изглед без цвят, не е в брояча „под 184“ и в „⚠ Под вътрешната норма“.
   Законовата норма, официалният изглед, ТРЗ и присъствената — както досега. */
var GR_OUT_TXT = 'не влиза в човекочасовете';
function grIntExempt(x){ return !!x && !grInStoreHours(x.staff); }
function grIsWork(L){
  if(!L) return false;
  if(GR_WORK_LETTERS.indexOf(L) >= 0) return true;
  if(!grData) return false;
  if(grWorkPFor !== grData){ grWorkPFor = grData; grWorkPv = GrafikEngine.prepare(grData.setup || {}); }
  return GrafikEngine.isWork(grWorkPv, L);
}
/* 11.12.2026: „на смяна“ за ПОКРИТИЕТО — работна буква ИЛИ число (свободни часове). Само за броенето
   (ред „на смяна“ в групата, „На смяна“ / „на смяна: сектор“ под мрежата, „Сектори без човек“, точката над деня,
   телефона); grIsWork / GrafikEngine.isWork остават за часовете, нормата и кодовете. Ден в майчинство — не.
   „✅ Днес“ брои числото и досега (grAttOnShift, on_shift от grafik-api). */
function grOnShift(L){ return grIsWork(L) || GrafikEngine.isHours(L || ''); }
function grOnShiftAt(x, L, d){ return grOnShift(L && L[d]) && !GrafikEngine.inMaternity(x.staff, grCalc.month.dates[d]); }
/* Т.3 (Станислава, 03.12.2026): новите букви от „Смени и букви“ — работни ('work') / командировка ('trip')
   по кода си (GrafikEngine.prepare → extraWork). setup — на месеца (grData) или на деня („Днес“ → norm_ctx). */
var grExtraFor = null, grExtraV = {};
function grExtraWork(setup){
  if(!setup) return {};
  if(grExtraFor !== setup){ grExtraFor = setup; grExtraV = GrafikEngine.prepare(setup).extraWork || {}; }
  return grExtraV;
}
function grExtraWorkList(setup, kind){
  var x = grExtraWork(setup);
  return Object.keys(x).filter(function(k){ return !kind || x[k] === kind; }).sort();
}
/* Буквата има ли смяна за сезона на месеца (ЗД/1 — само Зима 1; решение на Тенчо 03.12.2026) — ОТМЕНЕНО 16.12.2026
   (решение на Тенчо, сесия grafik-raboten-dopalnenia): буква без ред за сезона се приема в работния като всяка друга
   (вътрешните — от друг сезон), в официалния — обикновената смяна по договора. Функцията остава (извикванията — клетката,
   списъците, „Промени“, „Днес“, пренасянето от миналия месец), но винаги връща '' — както grafik-api letterSeasonMsg.
   23.12.2026: „ЗД“ и „ЗД/1“ са едно и също и имат ред за всеки режим — при пренасяне буквата остава, кодът е по режима. */
function grLetterSeasonMsg(L, st){ return ''; }
/* Заглавията на легендата: лятото — дословно от бланката v70 (ГРАФИК ЗА ЯВЯВАНЕ, A82); зимата — от 23.12.2026 (Тенчо): по
   новия ВТР (чл. 18) режимът е по заповед за обекта, не по месеци → grLegendWinter с режима на месеца (подаден — от снимката). */
var GR_LEGEND_TITLE = {
  'Л': 'Работните смени при лятно работно време (май–октомври) са:'
};
var GR_REGIME_NAME = { 'З1': 'Зимен режим I', 'З2': 'Зимен режим II', 'Л': 'Летен режим' };
function grLegendWinter(season){
  return 'Работните смени при зимно работно време са (Зимен режим I – до 19:30, Зимен режим II – до 19:00; режимът на обекта за месеца по заповед: ' + (GR_REGIME_NAME[season] || '—') + '):';
}
/* 23.12.2026 (Тенчо): майчинството в ОФИЦИАЛНИЯ (изглед, Excel за ТРЗ, печат, легенда, „Промени за подпис“) се пише „М“, както в
   присъствената. Само показване: кодът в базата, снимките и поправките остава „Майч“, защото „М“ е буквата за сутрешната смяна в
   работния и в „Промени“. Законов код „М“ няма. */
function grOffCode(c){ return c === GrafikEngine.MATERNITY ? 'М' : c; }
/* Цветовете в мрежата — от условното форматиране на бланката v70 (месечния лист). */
var GR_GRID_FILL = { o: '#FFF2CC', b: '#B4C6E7', outside: '#D9D9D9', maternity: '#E5E7EB', leaving: '#BDD7EE', bad: '#FF8080', under: '#FF8080', over: '#FFC000' };
/* Старт на основна брошура (молба на Теодор 21.12.2026, решение на Тенчо 22.12.2026): петъкът на старта и
   съботата / неделята след него — зелена колона в РАБОТНИЯ изглед (мрежа, заглавие, телефон), за да се
   планират повече хора. Не и в официалния, печата, Excel за ТРЗ, „Днес“. Списъкът — прочетен от
   temax-brochure-manager.onrender.com (/api/bootstrap, kind=main) на 22.12.2026; без база и без връзка с
   Brochure Manager. За 2028 се допълва РЪЧНО тук (ключ — петъкът на старта, YYYY-MM-DD). */
var GR_BROSHURI = {
  '2026-12-18': 'Брошура 17/2026',
  '2027-01-08': '1/2027', '2027-01-29': '2/2027', '2027-02-26': '3/2027', '2027-03-19': '4/2027', '2027-04-09': '5/2027',
  '2027-04-30': '6/2027', '2027-05-21': '7/2027', '2027-06-11': '8/2027', '2027-07-02': '9/2027', '2027-07-23': '10/2027',
  '2027-08-13': '11/2027', '2027-09-03': '12/2027', '2027-09-24': '13/2027', '2027-10-15': '14/2027', '2027-11-05': '15/2027',
  '2027-11-26': '16/2027', '2027-12-17': '17/2027'
};
var GR_BRO_FILL = '#d9f99d', GR_BRO_HEAD = '#bef264';   // светлозелено (лайм) — различно от сивия уикенд и от тюркоазената поправка на ТРЗ
/* Името на брошурата, ако ds (YYYY-MM-DD) е петъкът на старта, съботата или неделята след него; иначе ''.
   Сметката е по местни дати (new Date(г, м, д)) — без UTC отместване. */
function grBroshura(ds){
  var p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ds || ''));
  if(!p) return '';
  for(var k = 0; k <= 2; k++){
    var t = new Date(+p[1], +p[2] - 1, +p[3] - k);
    if(t.getDay() !== 5) continue;                      // стартът е петък: k=0 петък, 1 събота, 2 неделя
    var key = t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2);
    return GR_BROSHURI[key] || '';
  }
  return '';
}
/* Само в работния изглед. */
function grBroOn(ds){ return grOfficialOn() ? '' : grBroshura(ds); }
var GR_POSITIONS = ['Каса','Продавач','ОТЗ','Склад','Шофьор','Снабдител','Ръководител'];   // без списъка в базата (преди миграцията)
/* Длъжности (Станислава, 03.12.2026, т.1): общият списък идва с настройката на месеца (setup.positions —
   [{ name, sort_order, daily_group, hidden }]); скритите за магазина / изключените не се предлагат, но
   сегашната длъжност на човека остава в падащото меню. Без списъка (стар grafik-api) — GR_POSITIONS. */
function grPositionList(){ var s = grData && grData.setup; return s && Array.isArray(s.positions) ? s.positions : null; }
function grPositions(cur){
  var L = grPositionList();
  var out = L ? L.filter(function(p){ return !p.hidden; }).map(function(p){ return p.name; }) : GR_POSITIONS.slice();
  if(cur && out.indexOf(cur) < 0) out.push(cur);
  return out;
}
var GR_MONTHS = ['януари','февруари','март','април','май','юни','юли','август','септември','октомври','ноември','декември'];
var GR_DOW = ['','Пн','Вт','Ср','Чт','Пт','Сб','Нд'];
/* Фонетична кирилица: магазинът пише и на латиница (p → П, ld → ЛД). */
var GR_LATIN = {a:'А',b:'Б',v:'В',w:'В',g:'Г',d:'Д',e:'Е',z:'З',i:'И',k:'К',l:'Л',m:'М',n:'Н',o:'О',p:'П',r:'Р',s:'С',t:'Т',u:'У',f:'Ф',h:'Х',c:'Ц'};

var grTabOk = false, grTabRes = null, grUsersSeq = 0, grLoadSeq = 0;
var grMe = null;            // отговорът на action "me"
var grStarted = false;      // първото отваряне на таба в тази сесия („преглед“ започва от обзора)
var grStore = '', grMonth = '';
var grView = 'grid';        // 'grid' | 'staff' | 'overview' | 'changes' | 'att' | 'shifts' (т.4)
var grOverview = null;      // action "overview" за grMonth (етап 1е-1)
var grData = null;          // load_month
var grRows = {};            // staff_id → {letters:[], locked:{}}
var grCalc = null;          // GrafikEngine.computeMonth(...)
var grPrev = null;          // предходният месец {setup, ym, rows} — за седмицата през границата (или null)
var grLeave = { policy: null, before: {} };   // етап В: настройката и летните месеци преди отворения {staff_id: [{ym, letters}]}
var grSel = { r: 0, d: 0 }; // избрана клетка (ред в grVisible, ден 0..days-1)
var grEdit = '';            // буфер при въвеждане
var grAnc = null;           // котвата на избора (Shift+клик / Shift+стрелки); null = само избраната клетка
var grDrop = false;         // падащият списък в избраната клетка е отворен
var grFill = null;          // дърпане на квадратчето: { r0, r1, d0, d1, to }
var grDrag = null;          // маркиране с влачене (18.12.2026): { r, d, moved } — котвата е клетката на натискането
var grDragJust = false;     // кликът веднага след влачене не нулира избора
/* Назад / напред (22.12.2026): стъпка = списък { id, d, k: 'L' буква | 'K' заключен код, a: преди, b: след } само за
   пипнатите клетки. Само в паметта; смяната на обект / месец, grLoadMonth и заключването с ПИН ги чистят. */
var GR_UNDO_MAX = 50, GR_CLEAR_ASK = 20;
var grUndo = [], grRedo = [], grUndoCur = null, grUndoing = false;
var grGroupBy = null;       // 'sector' (по подразбиране) | 'flat' — помни се в браузъра
var grOrder = [];
var grMore = null;
var grPainted = null;        // редовете на избора при последното рисуване (за grUpdate)
var grTouched = {};         // редове (по екрана), сменени след последното рисуване          // „▸ още“ под мрежата е отворено — помни се в браузъра (по подразбиране сгънато)           // редът на екрана: индекси в grCalc.rows (данните остават по sort_order)
var grDirty = {}, grSaveTimer = null, grSavePromise = null, grSaveState = '';
var grSaved = {};           // staff_id → има ред в grafik_rows за този месец (сървърът го знае)
/* Едновременна работа (23.12.2026, сесия grafik-obnovyavane-kolegi) — виж „Колега сменя същия месец“ при автозаписа. */
var grVer = {};             // staff_id → updated_at на заредения / записания ред (версията за save_rows)
var grConf = {};            // staff_id → { by, at }: редът е сменен от колега; нашите букви са само на екрана
var grUnsure = {};          // staff_id → [съдържание], пратено без отговор (мрежа / 500) — може и да е записано
var grStale = null;         // { by }: колега е сменил месеца, а тук има незаписано → лентата „обнови“
var grConfOwn = null;       // { store, month } на редовете в grConf — и когато зареждането е паднало (grData = null)
var grQuietAt = 0;          // кога е последното тихо обновяване: връщането на скрола не е „действие“ на човека
var grSaveN = 0, grSubmitting = false, grStampBusy = false;
var GR_STK_W = [34, 150, 90];  // ширините на залепените колони (№, Служител, Сектор), px
var grViewKey = '';
var grVisible = [];         // служителите в графика за месеца (подредени)

/* ─── Достъп (бутонът) ─────────────────────────────────── */
function grCanSee(){ return grTabOk; }
function grSyncButton(){
  var b = document.getElementById('tab-grafik');
  if(b) b.style.display = grCanSee() ? '' : 'none';
}
/* Табът — по отговора на grafik-api „me“ (списъкът beta е в grafik_access, без права за
   anon): ок → показан, 403 not_beta / 401 / мрежа → скрит. Истинската проверка остава в
   grafik-api при всяка заявка; отговорът пълни и grMe. */
/* maxAgeMs (11.11.2026): отварянето на таба ползва отговора от влизането, ако е по-нов от
   това — или още тече (същата заявка, не втора). Влизането (shared.js) вика без аргумент,
   тоест винаги пита наново. Правата пак се проверяват от grafik-api при всяка заявка. */
var GR_ME_TTL = 5 * 60 * 1000, grMeAt = 0, grMePending = null;
function grLoadUsers(maxAgeMs){
  if(maxAgeMs){
    if(grMePending) return grMePending;
    if(grTabRes && Date.now() - grMeAt < maxAgeMs){ grSyncButton(); return Promise.resolve(grCanSee()); }
  }
  var seq = ++grUsersSeq;
  var p = grApi('me', {}).then(function(res){
    if(seq === grUsersSeq){ grTabOk = !!res.ok; grTabRes = res; grMe = res.ok ? res.data : null; grMeAt = Date.now(); }
    if(grMePending === p) grMePending = null;
    grSyncButton();
    return grCanSee();
  });
  grMePending = p;
  return p;
}

/* ─── grafik-api ───────────────────────────────────────── */
/* Връща {ok, status, data}. 401 → „влез отново“ (пропускът е 12 ч. и само в паметта).
   Етап Б (27.11.2026): всяка заявка носи и ключа за графика (pin_token) след верен ПИН; всеки
   отговор връща нов (плъзгащ се срок 15 мин). 401 pin_required → ключът е изтекъл: екранът се
   заключва (grPinLock) и обещанието остава висящо — повикващият не рисува грешка върху ПИН-а. */
var GR_PIN_FREE = ['me', 'pin_set', 'pin_unlock'];
/* onPin (26.12.2026) — вика се точно преди висящото обещание: за започнатото, което иначе остава (празен раздел, качване). */
function grApi(action, payload, onPin){
  var body = { action: action, session: (typeof currentSession !== 'undefined' ? currentSession : null) };
  if(grPin.tok) body.pin_token = grPin.tok;
  for(var k in (payload || {})) if(Object.prototype.hasOwnProperty.call(payload, k)) body[k] = payload[k];
  return fetch(SB_URL + '/functions/v1/grafik-api', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + SB_KEY, 'apikey': SB_KEY },
    body: JSON.stringify(body)
  }).then(function(r){
    return r.json().catch(function(){ return null; }).then(function(d){
      return { ok: r.ok && !!d && d.ok === true, status: r.status, data: d || {} };
    });
  }).catch(function(e){
    return { ok: false, status: 0, data: { reason: 'network', message: 'Няма връзка със сървъра.' } };
  }).then(function(res){
    if(res.data && typeof res.data.pin_token === 'string') grPinSave(res.data.pin_token, res.data.pin_exp);
    if(res.status === 401 && res.data && res.data.reason === 'pin_required'){
      grPinClear();
      if(GR_PIN_FREE.indexOf(action) < 0){ grPinLock(); if(onPin) onPin(); return new Promise(function(){}); }
    }
    return res;
  });
}
function grErrText(res){
  var d = res && res.data || {};
  if(res && res.status === 401 && d.reason !== 'pin_required') return 'Сесията е изтекла — излез и влез отново.';
  return d.message || ('Грешка ' + (res ? res.status : ''));
}

/* ─── ПИН за графика (етап Б, решение на Тенчо 27.11.2026) ──────────────────
   Личен ПИН 4–6 цифри при отваряне на таба; важи до затваряне на браузъра (sessionStorage —
   новият таб и новото влизане питат пак), заключва се след 15 мин без действие. Истинската
   защита е на сървъра (ключът изтича 15 мин след последната заявка; без него grafik-api не дава
   данни) — тук само се чисти екранът. Първия път човекът го задава сам; забравен — нулира
   администратор (роля „редакция“) или Теодор (can_reset_pin). */
var GR_IDLE_MS = 15 * 60 * 1000;
var grPin = { tok: null, exp: 0, at: 0 };   // ключът, срокът му (сек.) и кога е получен (мс)
var grLastAct = Date.now();
(function(){
  try {
    var s = JSON.parse(sessionStorage.getItem('gr-pin') || 'null');
    if(s && typeof s.tok === 'string' && s.exp * 1000 > Date.now()) grPin = { tok: s.tok, exp: s.exp, at: Date.now() };
  } catch(e){}
})();
function grPinSave(tok, exp){
  grPin = { tok: tok, exp: +exp || 0, at: Date.now() };
  try { sessionStorage.setItem('gr-pin', JSON.stringify({ tok: tok, exp: grPin.exp })); } catch(e){}
}
function grPinClear(){
  grPin = { tok: null, exp: 0, at: 0 };
  try { sessionStorage.removeItem('gr-pin'); } catch(e){}
}
function grActivity(e){
  if(e && e.type === 'scroll' && Date.now() - grQuietAt < 1000) return;   // 23.12.2026: иначе ПИН-ът не заключва, докато колега пише
  grLastAct = Date.now();
}
['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach(function(t){
  try { document.addEventListener(t, grActivity, { capture: true, passive: true }); } catch(e){}
});
/* На всеки 30 сек.: 15 мин без действие (или изтекъл ключ) → заключване; има действие след
   последната заявка, а ключът изтича до 3 мин → „pin_touch“ (само подновява срока). */
function grIdleTick(now){
  now = now || Date.now();
  if(!grPin.tok) return;
  if(now - grLastAct >= GR_IDLE_MS || grPin.exp * 1000 <= now){ grPinClear(); grPinLock(); return; }
  if(grPin.exp * 1000 - now < 3 * 60 * 1000 && grLastAct > grPin.at) grApi('pin_touch', {});
}
setInterval(function(){ grIdleTick(); }, 30000);

/* Заключване: ключът е махнат; данните на графика излизат от паметта и от екрана (табът и
   картата в Администрация) — на тяхно място е формулярът за ПИН. */
function grPinLock(){
  grData = null; grRows = {}; grCalc = null; grOverview = null; grPrev = null; grChanges = null; grDirty = {};
  grConf = {}; grUnsure = {}; grVer = {}; grStale = null; grSubmitting = false; grStampBusy = false;
  grUndoReset();
  grAtt = null; grAttEdit = {};
  grStX = null; grEgnEditId = ''; grEgnImp = null; grSalFail = {}; grSalBusy = false; grBonBusy = false;
  grSdForm = null; grSdBox = null; grSdOpen = null;
  ['gr-sd-modal', 'gr-sd-box-modal', 'gr-sal-modal', 'gr-sal-hist-modal', 'gr-bon-modal', 'gr-bon-list-modal', 'gr-bon-rej-modal'].forEach(function(k){ closeModal(k); var e = document.getElementById(k); if(e) e.innerHTML = ''; });   // сумата не остава под екрана за ПИН
  var sf = document.getElementById('gr-sf-sal'); if(sf) sf.value = '';   // и в отворения „➕ Нов служител“
  grDocs = null; grDocsList = []; grDocBusy = {}; grDocForm = null; grDocFree = {}; grDocRej = null; grOvDocs = null;
  /* Отговорът на текущия запис / зареждане вече няма да дойде (grApi) — без това след отключване не се записва нищо. */
  grSavePromise = null; grLoading = 0; grLeaving = false; grEdit = '';
  grFixBusy = false; grFixBulk = null; grFixNote = null; closeModal('gr-fixb-modal'); grEvenClose();   // 24.12.2026: и масовата поправка, и „💡 Изравни“
  if(grSaveTimer){ clearTimeout(grSaveTimer); grSaveTimer = null; }
  grMeAt = 0;
  if(grMe){ grMe.unlocked = false; grMe.stores = []; if(grMe.pin && grMe.pin.state === 'none') grMe.pin.state = 'set'; }
  var el = document.getElementById('mod-grafik');
  if(el && el.innerHTML) el.innerHTML = grTitle() + grPinFormHtml('mod', grMe && grMe.pin, '🔒 Графикът е заключен — въведи ПИН-а, за да продължиш.');
  var card = document.getElementById('gr-admin-card');
  if(card) card.innerHTML = '<div class="card-title">📆 График</div>' + grPinFormHtml('adm', grMe && grMe.pin, '🔒 Въведи ПИН-а за графика.');
}
/* Пакет 1, т.8: обектите за избор — само в обхвата на графика (с дружество; me.in_scope). „Централен офис“ не се
   предлага и не се отваря по подразбиране; логистичните складове (без ВТР) — да, от 26.12.2026. Стар сървър (без in_scope) — всички. */
function grScopeStores(){ return ((grMe && grMe.stores) || []).filter(function(s){ return s.in_scope !== false; }); }
/* Без ПИН ли е „me“ (сървър от етап Б)? Стар сървър — без поле pin → както досега. */
function grNeedsPin(me){ return !!me && !!me.pin && me.unlocked === false; }
function grPinFormHtml(ctx, pin, lead){
  var st = (pin && pin.state) || 'set', id = function(n){ return 'gr-pin-' + ctx + '-' + n; };
  var box = function(n, ph){ return '<input class="fi" type="password" inputmode="numeric" autocomplete="off" maxlength="6" id="' + id(n) + '" placeholder="' + ph + '" style="max-width:140px;letter-spacing:4px;" onkeydown="if(event.key===\'Enter\')grPinSubmit(\'' + ctx + '\')">'; };
  var h = '<div class="card" id="gr-pin-' + ctx + '" data-state="' + st + '" style="max-width:420px;">';
  if(st === 'blocked'){
    h += '<div style="font-weight:600;color:#dc2626;">🔒 ПИН-ът за графика е заключен след 10 грешни опита.</div>' +
      '<div style="font-size:12px;color:#64748b;margin-top:6px;">Помоли администратор да го нулира — после задаваш нов.</div>';
    return h + '</div>';
  }
  if(st === 'none'){
    h += '<div style="font-weight:600;">🔑 Задай личен ПИН за графика</div>' +
      '<div style="font-size:12px;color:#64748b;margin:4px 0 8px;">4–6 цифри, само твой. Ще го въвеждаш при всяко отваряне на таба; след 15 мин без действие графикът се заключва. Без еднакви или поредни цифри (1111, 1234).</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">' + box(1, 'ПИН') + box(2, 'още веднъж') +
      '<button class="btn btn-green" onclick="grPinSubmit(\'' + ctx + '\')">Задай</button></div>';
  } else {
    h += '<div style="font-weight:600;">' + escVal(lead || '🔑 Въведи ПИН-а за графика') + '</div>' +
      (st === 'locked' && pin.locked_until ? '<div style="font-size:12px;color:#dc2626;margin-top:4px;">Твърде много грешни опити — опитай пак след ' + escVal(grFmtAt(pin.locked_until)) + '.</div>' : '') +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:8px;">' + box(1, 'ПИН') +
      '<button class="btn btn-green" onclick="grPinSubmit(\'' + ctx + '\')">Отключи</button></div>' +
      '<div style="font-size:11px;color:#94a3b8;margin-top:6px;">Забравен ПИН — нулира администратор.</div>';
  }
  return h + '<div id="gr-pin-' + ctx + '-msg" style="font-size:12px;color:#dc2626;margin-top:6px;"></div></div>';
}
function grPinSubmit(ctx){
  var box = document.getElementById('gr-pin-' + ctx), msg = document.getElementById('gr-pin-' + ctx + '-msg');
  if(!box) return;
  var a = String(v('gr-pin-' + ctx + '-1') || '').trim(), setting = box.getAttribute('data-state') === 'none';
  var say = function(t){ if(msg) msg.textContent = t; };
  if(!/^[0-9]{4,6}$/.test(a)){ say('ПИН-ът е от 4 до 6 цифри.'); return; }
  if(setting && a !== String(v('gr-pin-' + ctx + '-2') || '').trim()){ say('Двата ПИН-а не съвпадат.'); return; }
  say('');
  return grApi(setting ? 'pin_set' : 'pin_unlock', { pin: a }).then(function(res){
    if(!res.ok){
      var d = res.data || {};
      var f = document.getElementById('gr-pin-' + ctx + '-1'); if(f) f.value = '';
      if(d.reason === 'pin_blocked' || d.reason === 'pin_exists' || d.reason === 'pin_not_set'){ grMeAt = 0; grPinReload(); }
      say(grErrText(res));
      return;
    }
    grActivity();
    if(typeof toast === 'function') toast(setting ? '🔑 ПИН-ът е зададен.' : '🔓 Графикът е отключен.');
    grPinReload();
  });
}
/* След отключване (или смяна на състоянието) — наново „me“ и каквото е отворено. */
function grPinReload(){
  grMeAt = 0; grTabRes = null;
  var el = document.getElementById('mod-grafik');
  var p = el && el.innerHTML ? loadGrafik() : grLoadUsers();
  return Promise.resolve(p).then(function(){ if(document.getElementById('gr-admin-card')) return grAdminLoad(); });
}
/* Печат и файлове — в одита (етап В): кой, кой обект, кой месец. Без да чака отговора. */
function grLogOut(what){
  if(grStore && grMonth) grApi('log', { what: what, store: grStore, month: grMonth });
}

/* ─── Помощни ──────────────────────────────────────────── */
function grPad(n){ return (n < 10 ? '0' : '') + n; }
function grThisMonth(){ var d = new Date(); return d.getFullYear() + '-' + grPad(d.getMonth() + 1); }
function grShiftMonth(ym, n){
  var y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1 + n;
  y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
  return y + '-' + grPad(m + 1);
}
function grMonthLabel(ym){ return GR_MONTHS[+ym.slice(5, 7) - 1] + ' ' + ym.slice(0, 4) + ' г.'; }
function grAllowedLetters(){
  var s = {}, out = [];
  ((grData && grData.setup && grData.setup.letter_map) || []).forEach(function(l){ if(!s[l.letter]){ s[l.letter] = 1; out.push(l.letter); } });
  out = out.filter(function(L){ return !grLetterSeasonMsg(L); });   // т.3: буква без смяна за сезона — не се предлага
  return out.length ? out : GR_LETTERS_FALLBACK.slice();
}
/* „p“, „ld“, „пп“ → буква/число или null. */
function grNormalize(v){
  var t = String(v == null ? '' : v).trim();
  if(!t) return '';
  if(/^\d+$/.test(t)) return GrafikEngine.isHours(String(+t)) ? String(+t) : null;
  if(/^\d+[.,]5$/.test(t)){ var hv = String(+t.slice(0, -2)) + ',5'; return GrafikEngine.isHours(hv) ? hv : null; }   // 10.12.2026: „10.5“ / „10,5“ → „10,5“
  var u = '';
  for(var i = 0; i < t.length; i++){
    var ch = t.charAt(i), lo = ch.toLowerCase();
    u += GR_LATIN[lo] || ch.toUpperCase();
  }
  if(u === '04' || u === 'О0') u = 'О4';
  u = u.replace(/^O/, 'О');
  if(u.indexOf('/') < 0) u = u.replace(/0$/, '');   // т.3: „ЗД/10“ остава „ЗД/10“
  u = u.replace(/^О(\d)$/, 'О$1');
  grNormalizeLast = u;
  return grAllowedLetters().indexOf(u) >= 0 ? u : null;
}
var grNormalizeLast = '';   // т.3: последната нормализирана стойност — за текста „няма смяна за сезона“
/* 11.12.2026: ред от снимка — целият месец в майчинство? По датите в „Персонал“; гост (не е в персонала) — по кодовете. */
function grMatWholeRow(id, codes, M){ var s = grStaffById(id); return s ? GrafikEngine.maternityWhole(M, s) : GrafikEngine.maternityCodesOnly(codes); }
function grStaffById(id){
  var list = (grData && grData.staff) || [];
  for(var i = 0; i < list.length; i++) if(list[i].id === id) return list[i];
  return null;
}
function grCanEdit(){ return !!(grData && grData.can_edit) && !grLocked(); }
/* 22.12.2026 (сесия grafik-otvoreni-dva-dogovora): смяната на обект / месец сменя grStore / grMonth веднага, а редовете са
   на стария, докато grafik-api отговори — написаното (и „Подай“) тръгваше към НОВИЯ месец. Затова:
   (1) от смяната до отговора мрежата не приема нищо (grLocked → grCanEdit / grCellEdit / grSetCell) и се вижда „Зарежда се…“;
   (2) save_rows отива към обекта и месеца, от които са редовете (grData.gr_for), не към избраните в лентата.
   grLoading — номерът на текущото зареждане; надминато от друго (друг изглед) вече не заключва. */
var grLoading = 0, grLeaving = false;
function grLocked(){ return grLeaving || grTrzBusy || (!!grLoading && grLoading === grLoadSeq) || (!!grData && !grOwnMonth()); }
function grOwnMonth(){ var f = grData && grData.gr_for; return !f || (f.store === grStore && f.month === grMonth); }
function grLoadingShow(){
  var el = document.getElementById('mod-grafik'), old = document.getElementById('gr-loading'), bar = document.getElementById('gr-toolbar'), on = grLocked();
  if(old) old.parentNode.removeChild(old);
  if(!el || !bar) return;                                  // без лентата — loadGrafik() вече пише „Зареждане...“
  /* Всичко под лентата е още на стария месец — и бутоните („✎ Промени“, Excel, печат), не само мрежата. */
  for(var n = bar.nextElementSibling; n; n = n.nextElementSibling){ n.style.opacity = on ? '.45' : ''; n.style.pointerEvents = on ? 'none' : ''; }
  if(!on) return;
  /* „📎 Документи“ (26.12.2026): броячите във филтрите са на стария месец — „…“, докато дойде новият. */
  Array.prototype.forEach.call(document.querySelectorAll('#gr-docs-bar .gr-doc-n'), function(x){ x.textContent = ' (…)'; });
  el.insertAdjacentHTML('beforeend', '<div id="gr-loading" role="status" style="position:fixed;top:45%;left:50%;transform:translate(-50%,-50%);z-index:60;background:#1e293b;color:#fff;border-radius:10px;padding:12px 20px;font-weight:600;box-shadow:0 4px 16px rgba(0,0,0,.3);">⏳ Зарежда се… ' +
    (grLeaving ? '' : escVal(grStore + ', ' + grMonthLabel(grMonth))) + '</div>');
}
/* Т.5 (02.12.2026) — човек с 2 договора: два реда в grafik_staff с общ pair_id. В мрежата се пише
   САМО в реда на първия договор (pair_part 1); вторият следва (П → В, О / Б / НО — същото; от 17.12.2026 всяка
   друга работна буква / число → В, К → К — GrafikEngine.pairLetter) и в
   нормалния изглед не се показва. В „👁 Официален график“, печата, Excel за ТРЗ, присъствената и
   „Днес“ — два реда с пълното име и длъжността по договор. */
function grPairPart(s){ return GrafikEngine.pairPart(s); }
function grPairMate(s){
  if(!grPairPart(s)) return null;
  var list = (grData && grData.staff) || [];
  for(var i = 0; i < list.length; i++) if(list[i].pair_id === s.pair_id && list[i].id !== s.id) return list[i];
  return null;
}
function grCalcById(id){
  var rows = (grCalc && grCalc.rows) || [];
  for(var i = 0; i < rows.length; i++) if(rows[i].staff.id === id) return rows[i];
  return null;
}
/* Вторият договор, чийто първи е в месеца — следва го (буквите са сметнати от първия). */
function grPairFollower(x){ return !!x && !!x.pair && x.pair.part === 2 && !!grCalcById((grPairMate(x.staff) || {}).id); }
/* Първият договор с втори в месеца → сметнатият ред на втория; иначе null. */
function grPairSecond(x){
  if(!x || !x.pair || x.pair.part !== 1) return null;
  var m = grPairMate(x.staff);
  return m ? grCalcById(m.id) : null;
}
/* Работният изглед: редът е ЧОВЕК (решение на Тенчо 22.12.2026) — при 2 договора „Часове“, целта и „До нормата“ са сборът
   на двата (160 / 160, не 80 / 80). Без втори договор — самият ред. Официалният, Excel за ТРЗ, снимката и
   grSubmitIssues — по договор (не минават оттук). noDays са дни на човека — не се събират. */
function grPairSum(x){
  var x2 = grPairSecond(x);
  if(!x2) return x;
  var E = GrafikEngine, r2 = function(n){ return Math.round(n * 100) / 100; };
  var h = r2(x.intHours + x2.intHours), t = r2(x.intTarget + x2.intTarget), d = Math.round((h - t) * 2) / 2;
  return { staff: x.staff, second: x2, internal: r2(x.internal + x2.internal), intHours: h, intTarget: t, intDiff: d, intExc: r2((x.intExc || 0) + (x2.intExc || 0)), normInternal: r2(x.normInternal + x2.normInternal),
    under_norm_int: d < 0 && E.underNormOk(x.staff) && E.underNormOk(x2.staff) ? E.underNormReason(x.staff) || E.underNormReason(x2.staff) : '', noDays: x.noDays };
}
function grRowSum(x){ return grOfficialOn() ? x : grPairSum(x); }
function grPairIntTxt(x){ return (x.staff.contract_title || (x.pair && x.pair.part === 2 ? 'втори договор' : 'първи договор')) + ': ' + grHrsTxt(x.intHours) + '/' + grHrsTxt(x.intTarget) + ' ч.'; }
function grPairName(s){ return (s.short_name || s.full_name || '') + (grPairPart(s) && s.contract_title ? ' (' + s.contract_title + ')' : ''); }
function grPairNormTxt(x){ return (x.staff.contract_title || (x.pair && x.pair.part === 2 ? 'втори договор' : 'първи договор')) + ': ' + grHrsTxt(x.official) + '/' + grHrsTxt(x.target) + ' ч.'; }
/* Подаден или одобрен (етап Б) — заключен, със снимка, „Промени“, присъствена. */
/* Две одобрения (16.12.2026): „одобрен от регионалния“ (approved_regional) също е подаден — снимка, „Промени“,
   присъствена, Excel, официален; заключен за редакция. Едно място за проверката: grStFiled. */
function grStFiled(st){ return st === 'submitted' || st === 'approved_regional' || st === 'approved'; }
function grFiled(){ return !!grData && grStFiled(grData.status); }
/* 23.12.2026 (сесия grafik-smeni-po-rezhim): „цял ден“ по режима важи за чернова и върнат; подаден / одобрен — само ако
   снимката му е строена с него (regime_shifts на редовете), иначе — картата отпреди (GrafikEngine.oldDaySetup). „П“ —
   първа / втора: на подаден месец от снимката (grSnapCodes), не се дели наново. */
function grSetupFor(setup, status, snapRows){
  return GrafikEngine.setupFor(setup, grStFiled(status), snapRows);
}
function grSnapRowsOf(mr){ return (mr && mr.snapshot && mr.snapshot.rows) || []; }
function grSnapCodes(status, mr){
  if(!grStFiled(status)) return null;
  var o = {};
  grSnapRowsOf(mr).forEach(function(r){ o[r.staff_id] = r.codes || []; });
  return o;
}
function grDataPrep(d){ if(d) d.setup_new = d.setup; if(d) d.setup = grSetupFor(d.setup, d.status, grSnapRowsOf(d.month_row)); return d; }
/* 22.12.2026 (сесия grafik-oficialen-po-chasove): договор под 8 ч. — официалният по часовете (GrafikEngine.hoursFill) в чернова
   и върнат; подаден / одобрен — само ако снимката му е строена с правилото (hours_fill от grSnapshot). Подаденият преди
   правилото не мени официалния си вид (таблицата му се смята наново — claude/open/22-12-grafik-filed-grid-not-snapshot.md),
   а подаденият след него показва същото като снимката си (Excel за ТРЗ, присъствената). */
function grHoursFillOn(){
  if(!grFiled()) return true;
  var s = grData.month_row && grData.month_row.snapshot;
  return !!s && s.hours_fill === true;
}
/* 23.12.2026 (ТРЗ, сесия grafik-trz-pravila-norma): прагът 3 ч. под нормата; над нея — дълъг ден → втората смяна и неделята ±1 ч.,
   вместо махнат ден. В чернова и върнат — да; подаден / одобрен — само ако снимката му е по тях (trz_rules на реда, от grSnapshot). */
function grTrzRows(rows){ return (rows || []).some(function(r){ return !!r && r.trz_rules === true; }); }
function grTrzRulesOn(){ return !grFiled() || grTrzRows(grSnapRowsOf(grData.month_row)); }
/* Отделно (втори комит): отсъствията само в официалните работни дни и неделята до затваряне — trz_days на реда. Месец, подаден
   между двата комита, е само с trz_rules. На реда, защото report_people дава само редовете. */
function grDayRows(rows){ return (rows || []).some(function(r){ return !!r && r.trz_days === true; }); }
function grDayRulesOn(){ return !grFiled() || grDayRows(grSnapRowsOf(grData.month_row)); }
/* Кодът на деня за работния изглед — с отсъствията, които в официалния са почивка (x.absOff). */
function grWorkCode(x, d){ return x.codes[d] || (x.absOff || {})[d + 1] || ''; }
/* Телефонът, официален изглед: денят е почивка заради отсъствие — по план (О / Б / НО, майчинство; без поправка на ТРЗ за
   деня) или от „Промени“ в празник с работен код. */
function grAbsOffDay(x, d){
  if(!grOfficialOn()) return false;
  if(!x.codes[d]) return !!(x.absOff || {})[d + 1] && !(x.fixed || []).some(function(f){ return f.day === d + 1; });
  if(!grDayRulesOn() || !grCalc.month.holiday[d] || GrafikEngine.isAbsCode(GrafikEngine.prepare(grData.setup || {}), x.codes[d])) return false;
  return (grChanges || []).some(function(c){ return c.staff_id === x.staff.id && c.day === d + 1 && GR_PER_KINDS.indexOf(c.actual) >= 0; });
}
/* ─── Д — „Официално на обект“ (Станислава т.2, решения на Тенчо 03.12.2026) ─────────
   Работният график — в обекта на човека; официалният график / Excel за ТРЗ / присъствената — в
   official_store. grafik-api (load_month) дава official: elsewhere (нашите, официално другаде — излизат
   от документите тук, с реда „N служител е официално в …“), guests (подаденото от работния им обект —
   влиза тук), missing (работният не е подаден → Excel / присъствената спират), choices (за полето).
   Без official (преди миграцията) — всичко както досега. */
function grOff(){ return grData && grData.official ? grData.official : null; }
function grOffElsewhere(id){ var o = grOff(); return o && o.elsewhere && o.elsewhere[id] ? String(o.elsewhere[id]) : ''; }
function grOffRows(list, idOf){ return grOff() ? list.filter(function(x){ return !grOffElsewhere(idOf(x)); }) : list; }
/* 18.12.2026 (решение на Тенчо, по файла на ТРЗ): ОФИЦИАЛНИТЕ изходи — 👁 Официален график, Excel за ТРЗ, печатът,
   присъствената (и към днес, и Excel) — по азбучен ред на трите имена (localeCompare 'bg'); гостите и майчинството —
   вътре в общия списък (отменя maternityLast от 11.12 само тук; „✎ Буквите“ остават по сектори, майчинството — долу).
   Двата договора на един човек — един до друг, първият, после вторият (името и частта — по персонала; без запис
   там, напр. гост — редът на снимката). */
function grAlphaSort(list, nameOf, idOf){
  var st = {}, first = {};
  ((grData && grData.staff) || []).forEach(function(s){ st[s.id] = s; if(s.pair_id && +s.pair_part === 1) first[s.pair_id] = s.full_name || s.short_name || ''; });
  return (list || []).map(function(x, i){
    var id = idOf(x), s = id ? st[id] : null, pr = s && s.pair_id ? s.pair_id : '';
    return { x: x, n: String((pr && first[pr]) || nameOf(x) || ''), g: pr, p: pr ? (+s.pair_part || 0) : 0, i: i };
  }).sort(function(a, b){ return a.n.localeCompare(b.n, 'bg') || (a.g < b.g ? -1 : a.g > b.g ? 1 : 0) || a.p - b.p || a.i - b.i; }).map(function(k){ return k.x; });   // g — pair_id: съименници, двойката пак заедно
}
function grOffGuestRows(){
  var o = grOff(), out = [];
  if(o) (o.guests || []).forEach(function(g){ (g.rows || []).forEach(function(r){ out.push(r); }); });
  return out;
}
function grOffGuests(){ var o = grOff(); return o ? (o.guests || []) : []; }
function grOffGuestChanges(){
  var o = grOff(), out = [];
  if(o) (o.guests || []).forEach(function(g){ (g.changes || []).forEach(function(c){ out.push(c); }); });
  return out;
}
function grOffMissing(){
  var o = grOff();
  return o ? (o.missing || []).map(function(x){ return '„' + x.store + '“ не е подаден за месеца — ' + x.name + ' липсва (официално в „' + grStore + '“).'; }) : [];
}
/* „1 служител е официално в „Севлиево““ — само за хората в документа за месеца. */
/* Над мрежата: нашите, официално другаде (един ред), и гостите — само за четене (т.4): подаденото от
   работния им обект; неподадените — в червено (Excel за ТРЗ и присъствената тук спират). */
/* 23.12.2026 (Тенчо): празник с официален код + отсъствие от „Промени“ → почивка, часовете отпадат (E.absDrop) — едно място за
   мрежата, телефона, госта и Excel за ТРЗ. days: {ден: отсъствието}, T — сборовете след отпадането; null — нищо не отпада. */
function grDropOf(sid, codes, hpd, neu){
  if(neu !== true || !grFiled() || !grCalc) return null;
  var P = GrafikEngine.prepare((grData && grData.setup) || {}), M = grCalc.month, days = {}, n = 0;
  (grChanges || []).concat(grOffGuestChanges()).forEach(function(c){
    if(c.staff_id === sid && GrafikEngine.absDrop(P, M, c.day - 1, (codes || [])[c.day - 1] || '', c.actual, true)){ days[c.day] = c.actual; n++; }
  });
  return n ? { days: days, T: GrafikEngine.officialTotals(P, M, (codes || []).slice(0, M.days).map(function(c, i){ return days[i + 1] ? '' : c; }), +hpd || 8) } : null;
}
function grOffShown(x){
  var dr = grDropOf(x.staff.id, x.codes, x.staff.hours_per_day, grDayRulesOn());
  return dr ? { hours: dr.T.hours, hol: dr.T.holHours, days: dr.T.holDays, less: x.official - dr.T.hours } : { hours: x.official, hol: x.holidayHours, days: x.holidayDays, less: 0 };
}
/* Часовете на госта — от кодовете на снимката (GrafikEngine.officialTotals, 11.12.2026), не от записаното official. */
function grGuestHrs(r){
  if(!grCalc || !r.codes) return grHrsTxt(+r.official || 0);
  r = grFixApply([r], r.emp ? grCutAll(grCut(), 'fixes') : grFixesAll())[0];   // 18.12.2026: поправките на ТРЗ (гостът — от работния си обект)
  var T = GrafikEngine.officialTotals(GrafikEngine.prepare(grData.setup || {}), grCalc.month, (r.codes || []).slice(0, grCalc.month.days), +r.hours_per_day || 8), dr = grDropOf(r.staff_id, r.codes, r.hours_per_day, r.trz_days);
  if(dr) T = dr.T;
  return grHrsTxt(T.hours) + (T.holHours ? ' ' + grHolNote(T.holHours) : '');
}
function grOffBoxHtml(){
  var o = grOff();
  if(!o) return '';
  var h = '', note = grOffNote(grCalc ? grCalc.rows : [], function(x){ return x.staff.id; });
  if(note) h += '<div class="card" id="gr-off-note" style="font-size:13px;color:#475569;">📄 ' + escVal(note) + '</div>';
  var guests = o.guests || [], miss = o.missing || [];
  if(!guests.length && !miss.length) return h;
  h += '<div class="card" id="gr-off-guests"><b>📄 Официално в „' + escVal(grStore) + '“, работят в друг обект</b> <span style="color:#64748b;font-size:12px;">— само за четене; графикът им се пише и подава в работния обект</span>' +
    '<div class="tbl-wrap tbl-auto" style="margin-top:6px;"><table><thead><tr><th>Служител</th><th>Длъжност</th><th>Работен обект</th><th>Графикът там</th><th>Офиц. ч.</th><th>Цел</th></tr></thead><tbody>';
  var gCut = grCut().guests;                                      // 29.12.2026
  guests.forEach(function(g, gi){
    ((gCut[gi] || g).rows || []).forEach(function(r){
      h += '<tr class="gr-off-guest"><td>' + escVal(r.full_name || r.short_name || '') + '</td><td>' + escVal(r.contract_title || '') + '</td><td>' + escVal(g.store) + '</td><td>' +
        (g.status === 'approved' ? '✔ одобрен' : g.status === 'approved_regional' ? '✔ одобрен от регионалния' : '📤 подаден') + (g.submitted_by_name ? ' <span style="color:#64748b;font-size:11px;">' + escVal(g.submitted_by_name) + '</span>' : '') + '</td><td>' + grGuestHrs(r) + '</td><td>' + grHrsTxt(+r.target || 0) + '</td></tr>';
    });
  });
  miss.forEach(function(x){
    h += '<tr class="gr-off-miss" style="color:#b91c1c;"><td>' + escVal(x.name) + '</td><td></td><td>' + escVal(x.store) + '</td><td colspan="3">не е подаден — Excel за ТРЗ и присъствената тук спират</td></tr>';
  });
  return h + '</tbody></table></div></div>';
}
function grOffTag(s){
  var w = grOffElsewhere(s.id);
  return w ? ' <span class="gr-st-off" style="color:#0f766e;font-size:11px;" title="Официалният график, Excel за ТРЗ и присъствената — в „' + escAttrVal(w) + '“">📄 официално: ' + escVal(w) + '</span>' : '';
}
/* Полето в „✏️ Служител“: задават admin и регионалният с право тук (choices идва само за тях). */
function grStaffOfficialHtml(s, id){
  var o = grOff();
  if(!id || !o) return '';
  var cur = grOffElsewhere(id);
  if(!o.choices) return cur ? '<div id="gr-sf-official" style="margin:6px 0;font-size:12px;color:#0f766e;">📄 Официално в „' + escVal(cur) + '“ <span style="color:#64748b;">(сменят admin и регионалният)</span></div>' : '';
  var opts = o.choices.slice();
  if(cur && opts.indexOf(cur) < 0) opts.push(cur);
  return '<div id="gr-sf-official" style="margin:6px 0;padding:6px 8px;background:#f0fdfa;border-radius:6px;font-size:12px;">📄 <b>Официално на обект</b> — официалният график, Excel за ТРЗ и присъствената; работният график остава тук.' +
    '<div style="display:flex;gap:6px;margin-top:4px;"><select id="gr-sf-off-sel" style="flex:1;"><option value="">— този обект —</option>' + opts.map(function(x){
      return '<option' + (x === cur ? ' selected' : '') + '>' + escVal(x) + '</option>';
    }).join('') + '</select><button class="btn-sm" id="gr-sf-off-save" onclick="grStaffOfficial(\'' + escAttrVal(id) + '\')">Запиши</button></div>' +
    (grPairPart(s) ? '<div style="color:#64748b;margin-top:2px;">Важи и за другия договор.</div>' : '') + '</div>';
}
function grStaffOfficial(id){
  var e = document.getElementById('gr-sf-off-sel');
  if(!e || !grOff() || !grOff().choices) return;
  var v = String(e.value || '');
  return grApi('staff_official', { store: grStore, id: id, official_store: v || null }).then(function(res){
    if(!res.ok){ toast('Не е записано: ' + grErrText(res), '#dc2626'); return; }
    closeModal('gr-staff-modal');
    toast(v ? 'Официално в „' + v + '“.' : 'Официално — в този обект.');
    return grLoadMonth();
  });
}
function grOffNote(list, idOf){
  if(!grOff()) return '';
  var by = {}, keys = [];
  list.forEach(function(x){ var s = grOffElsewhere(idOf(x)); if(!s) return; if(!by[s]){ by[s] = 0; keys.push(s); } by[s]++; });
  return keys.sort(function(a, b){ return a.localeCompare(b, 'bg'); }).map(function(s){
    return by[s] + (by[s] === 1 ? ' служител е' : ' служители са') + ' официално в „' + s + '“';
  }).join('; ') + (keys.length ? ' (в официалния график, Excel за ТРЗ и присъствената на онзи обект).' : '');
}
/* „👁 Официален график“ (етап А4, 23.11.2026): клетките показват кодовете (Д1/З…), колоните
   Офиц. / Цел се връщат; само за четене. Помни се в браузъра; за ТРЗ — включен по подразбиране. */
var grOfficial = null;
function grOfficialOn(){
  if(grOfficial === null){
    var v = null; try { v = localStorage.getItem('gr-official'); } catch(e){}
    if(v === '1' || v === '0') grOfficial = v === '1';
    else return !!grMe && grMe.kind === 'trz';          // без избор — по ролята, без да се кешира
  }
  return grOfficial;
}
function grToggleOfficial(){
  grOfficial = !grOfficialOn(); grDrop = false; grEdit = '';
  try { localStorage.setItem('gr-official', grOfficial ? '1' : '0'); } catch(e){}
  grAnc = null;
  if(grCalc) grRecalc();                                  // т.5: вторият договор — само в официалния изглед
  grRender();
}
function grCellEdit(){ return (grCanEdit() || grWorkFixOn() || grCorrEdit()) && !grOfficialOn(); }   // клетките — не и в официалния изглед
/* ─── „✏️ Корекция“ на одобрен месец (решения на Тенчо 29 и 30.12.2026; сесии grafik-korekcia, grafik-korekcia-bez-odobrenie) ───
   Обектът (регионалният, admin) сменя буквите от утре нататък и записва: „💾 Запиши корекцията“ сменя официалния веднага, ТРЗ не
   одобрява — получава писмо. Докато се подготвя, официалният е старият (снимката); новите букви са в grRows — работният изглед и
   печатът му са по тях. „В сила“ показва старите букви: тогава grRows е correction.base, а новите чакат в grRowsNew (записът чете
   тях). Правата и проверките са в grafik-api. */
var grRowsNew = null, grCorrShow = null, grCorrToastAt = 0;
var GR_CORR_TXT = { draft: 'в корекция' };
var GR_CORR_AFTER = 'Като я запишеш, официалният график се сменя веднага, без одобрение; ТРЗ и регионалният получават писмо.';
function grCorr(){ return (grData && grData.status === 'approved' && grData.correction) || null; }
function grCorrEdit(){ var c = grCorr(); return !!c && c.can_edit === true && !grLocked(); }
function grCorrDay(n){ return grPad(n) + '.' + grMonth.slice(5, 7); }
/* Първият ден, който още може да се пише: денят след днешния (и след полунощ, без презареждане). */
function grCorrMin(){
  var c = grCorr(), t = today();
  if(!c) return 1;
  return Math.max(c.min_day || c.from, t.slice(0, 7) === grMonth ? +t.slice(8, 10) + 1 : t.slice(0, 7) > grMonth ? 32 : 1);
}
/* Отказва ли корекцията тази клетка — с причината (веднъж за масово действие). */
function grCorrStop(id, day){
  if(!grCorrEdit()) return false;
  var mate = (grPairMate(grStaffById(id) || {}) || {}).id, past = day < grCorrMin();
  if(!past && !(grChanges || []).some(function(c){ return c.day === day && (c.staff_id === id || c.staff_id === mate); })) return false;
  if(Date.now() - grCorrToastAt > 1000) toast(past ? grCorrDay(day) + ' е заключен — корекцията е от утре нататък; отработените дни се описват в ✎ Промени.' : GR_WF_CHANGE_TXT, '#dc2626');
  grCorrToastAt = Date.now();
  return true;
}
/* „В сила“ или „Корекцията“: работният — по подразбиране новите букви; официалният — старите кодове, докато не е записана. */
function grCorrOffView(){ return grView === 'grid' && grOfficialOn(); }   // „👁“ се помни и в другите табове — там важат новите букви
function grCorrMode(){
  var c = grCorr();
  if(!c || !c.base) return '';
  if(grCorrOffView()) return 'old';
  return grView === 'grid' && grCorrShow === 'old' ? 'old' : 'new';
}
function grCorrOld(){ return grCorrMode() === 'old'; }
function grCorrKey(){ return grCorr() ? grCorrMode() + grCorrOffView() : ''; }
var grCorrAt = '';
function grCorrSync(){
  grCorrAt = grCorrKey();
  if(grCorrOld()){
    if(grRowsNew) return;
    var b = grCorr().base, o = {};
    Object.keys(b).forEach(function(id){ o[id] = grWfRow(b[id]); });
    grRowsNew = grRows; grRows = o;
  } else if(grRowsNew){ grRows = grRowsNew; grRowsNew = null; }
}
function grCorrShowSet(v){ grCommitEdit(); grCorrShow = v; grDrop = false; grAnc = null; if(grCalc) grRecalc(); grRender(); }
/* Настройките на двигателя: корекцията е по днешните правила, а отработените дни са замразени (GrafikEngine.frozenFor);
   коригираният месец в сила е точно снимката. null — месец без корекции, както досега. */
function grCorrOpts(staff){
  var c = grCorr(), snap = grData.month_row && grData.month_row.snapshot, m = grCorrMode(), n = GrafikEngine.monthInfo(grMonth, []).days;
  if(m === 'new') return { setup: grData.setup_new, frozen: GrafikEngine.frozenFor({ setup: grData.setup_new, ym: grMonth, from: c.from, staff: staff, before: c.base, after: grRows, snapshot: snap }) };
  if(c || (grFiled() && GrafikEngine.corrFrom(snap))) return { frozen: GrafikEngine.frozenSnap(snap, n), noHoursFill: !grHoursFillOn(), oldTrz: !grTrzRulesOn(), oldDays: !grDayRulesOn(), snap: grSnapCodes(grData.status, grData.month_row) };
  return null;
}
/* За мрежата: сменените дни (◆) и заключените при писане. */
function grCorrCtx(){
  var c = grCorr();
  if(!c || !c.base || grOfficialOn()) return null;
  var now = grRowsNew || grRows;
  return { min: grCorrEdit() ? grCorrMin() : 0, was: function(id, d){
    var a = ((c.base[id] || {}).letters || [])[d] || '', b = ((now[id] || {}).letters || [])[d] || '';
    return a !== b ? { was: a, now: b } : null;
  } };
}
function grCorrBadge(c){
  return '<div class="gr-ov-corr" style="margin-top:3px;"><span style="background:#ede9fe;color:#5b21b6;border-radius:10px;padding:1px 8px;font-weight:600;font-size:12px;"' +
    (c.by_name ? ' title="' + escAttrVal(c.by_name) + '"' : '') + '>✏️ Подготвя се корекция</span></div>';
}
function grCorrButtonsHtml(mob){
  if(!grData) return '';
  var c = grCorr(), h = '', sw = function(v, t){ var on = grCorrMode() === v; return '<button class="filter-btn' + (on ? ' active' : '') + '" id="gr-corr-show-' + v + '" onclick="grCorrShowSet(\'' + v + '\')">' + t + '</button>'; };
  if(!c) return grData.can_correct && !mob ? '<button class="btn" id="gr-corr-open" onclick="grCorrOpen()" title="' + escAttrVal('Дните от утре нататък; важи веднага след „💾 Запиши корекцията“, без одобрение.') + '">✏️ Корекция</button>' : '';
  if(c.base && !grOfficialOn()) h += '<span id="gr-corr-show" style="display:inline-flex;gap:4px;">' + sw('old', 'Сега в сила') + sw('new', 'Корекцията') + '</span>';
  if(c.can_edit && !mob){
    if(!grOfficialOn() && !grCorrOld()) h += '<button class="btn btn-green" id="gr-corr-submit" onclick="grCorrSubmit()">💾 Запиши корекцията</button>';
    if(c.can_cancel) h += '<button class="btn-sm" id="gr-corr-cancel" onclick="grCorrCancel()">✕ Откажи корекцията</button>';
  }
  return h;
}
function grCorrNames(){
  var n = {};
  grSnapRowsOf(grData.month_row).forEach(function(r){ n[r.staff_id] = r.full_name || r.short_name; });
  return function(id){ var s = grStaffById(id) || {}; return s.full_name || s.short_name || n[id] || 'служител'; };
}
/* Има ли сменен ден (буква или 🔒) спрямо одобрения график. */
function grCorrChanged(){
  var c = grCorr(), now = grRowsNew || grRows;
  return !!c && !!c.base && Object.keys(Object.assign({}, c.base, now)).some(function(id){ return grRowKey(c.base[id] || {}) !== grRowKey(now[id] || {}); });
}
function grCorrHtml(){
  var c = grCorr(), box = function(id, col, bg, t){ return '<div class="card" id="' + id + '" style="border-left:4px solid ' + col + ';background:' + bg + ';font-size:13px;">' + t + '</div>'; };
  if(!c) return grCorrSavedHtml() + grCorrUndoneHtml();
  return box('gr-corr-box', '#7c3aed', '#f5f3ff', '✏️ <b>Подготвя се корекция</b> от ' + escVal(grCorrDay(c.from)) + ' нататък (започната' + (c.opened_by_name ? ' от ' + escVal(c.opened_by_name) : '') + (c.opened_at ? ' на ' + escVal(grFmtAt(c.opened_at)) : '') +
    '). Докато не се запише, официалният график е старият.') + grCorrSavedHtml() + grCorrUndoneHtml();
}
/* Записаните корекции (в снимката): лентата в официалния — за всички; историята — ТРЗ, регионален, admin (решение на Тенчо 30.12.2026).
   approved_by_name / approved_at — кой и кога я е записал. */
function grCorrSaved(){ var s = grFiled() && (grData.month_row || {}).snapshot; return (s && s.corrections) || []; }
function grCorrDm(at){ return grFmtAt(at).slice(0, 5); }
function grCorrN(n){ return n + (n === 1 ? ' ден' : ' дни'); }
function grCorrHistCan(){ return !!grMe && (grMe.kind === 'trz' || grMe.kind === 'regional' || !!grMe.can_admin); }
function grCorrSavedHtml(){
  var l = grCorrSaved(), x = l[l.length - 1];
  if(!x || !grOfficialOn()) return '';
  return '<div class="card" id="gr-corr-saved" style="border-left:4px solid #7c3aed;background:#f5f3ff;font-size:13px;">✏️ Коригиран на <b>' + escVal(grCorrDm(x.approved_at)) + '</b>' + (x.approved_by_name ? ' от ' + escVal(x.approved_by_name) : '') +
    (typeof x.n === 'number' ? ': <b>' + grCorrN(x.n) + '</b>' : '') + ' (от ' + escVal(grCorrDay(x.from)) + ' нататък)' + (l.length > 1 ? ' · корекции за месеца: ' + l.length : '') +
    (grCorrHistCan() ? ' <button class="btn-sm" id="gr-corr-hist" onclick="grCorrHistOpen()">🕘 История на корекциите</button>' : '') + '</div>';
}
function grCorrHistOpen(){
  var old = document.getElementById('gr-corr-hist-modal'), l = grCorrSaved().slice().reverse();
  if(old) old.parentNode.removeChild(old);
  if(!l.length || !grCorrHistCan()) return;
  var cell = function(days, f){ return (days || []).map(function(d){ return grCorrDay(d.day) + ' ' + f(d.was) + ' → ' + f(d.now); }).join('; ') || '—'; };
  var L = function(v){ return v || 'почивка'; }, C = function(v){ return grOffCode(v || '') || 'почивка'; };
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-corr-hist-modal"><div class="modal" style="max-width:820px;"><h3>🕘 Корекции — ' + escVal(grStore) + ', ' + escVal(grMonthLabel(grMonth)) + '</h3>' +
    l.map(function(x){
      return '<div class="gr-corr-hist-one" style="margin-bottom:12px;"><div style="font-size:13px;"><b>' + escVal(grFmtAt(x.approved_at)) + '</b>' + (x.approved_by_name ? ' · ' + escVal(x.approved_by_name) : '') + ' · от ' + escVal(grCorrDay(x.from)) + (typeof x.n === 'number' ? ' · ' + grCorrN(x.n) : '') +
        ((x.fixes_removed || []).length ? ' · отпаднали поправки на ТРЗ: ' + x.fixes_removed.length : '') + '</div>' + ((x.notes || []).length ? '<div style="font-size:12px;color:#92400e;">' + escVal(x.notes.join('; ')) + '</div>' : '') +
        '<div class="tbl-wrap"><table><thead><tr><th>Служител</th><th>Работен</th><th>Официален</th></tr></thead><tbody>' + (x.days || []).map(function(p){
          return '<tr><td>' + escVal(p.name) + '</td><td style="white-space:normal;">' + escVal(cell(p.letters, L)) + '</td><td style="white-space:normal;">' + escVal(cell(p.codes, C)) + '</td></tr>';
        }).join('') + '</tbody></table></div></div>';
    }).join('') + '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-corr-hist-modal\')">Затвори</button></div></div></div>');
}
/* Отказана корекция: дните, минали по новия план, а официалният е старият — докато не се опишат в „✎ Промени“. */
function grCorrUndone(){
  var u = grFiled() && ((grData.month_row || {}).snapshot || {}).correction_undone, k = u && 'gr-corr-undone|' + grStore + '|' + grMonth + '|' + u.at;
  if(!u) return null;
  try { if(localStorage.getItem(k)) return null; } catch(e){}
  var l = (u.days || []).filter(function(x){ return !(grChanges || []).some(function(c){ return c.staff_id === x.staff_id && c.day === x.day; }); });
  return l.length ? { key: k, days: l, by: u.by_name, at: u.at } : null;
}
function grCorrUndoneHtml(){
  var u = grMe && grMe.kind !== 'view' ? grCorrUndone() : null, nm = u && grCorrNames();
  if(!u) return '';
  return '<div class="card" id="gr-corr-undone" style="border-left:4px solid #dc2626;background:#fef2f2;font-size:13px;">⚠ Корекцията е отказана' + (u.by ? ' от ' + escVal(u.by) : '') + (u.at ? ' на ' + escVal(grFmtAt(u.at)) : '') +
    '. В тези дни е важал новият план, а официалният график е старият — опиши ги в „✎ Промени“: <b>' + u.days.map(function(x){ return escVal(nm(x.staff_id) + ' ' + grCorrDay(x.day) + ' (' + (x.plan || 'почивка') + ' → ' + (x.worked || 'почивка') + ')'); }).join('; ') + '</b> ' +
    '<button class="btn-sm" id="gr-corr-undone-x" onclick="grCorrUndoneHide()" title="Ако дните са работени по стария график — няма какво да се описва">Скрий при мен</button></div>';
}
function grCorrUndoneHide(){ var u = grCorrUndone(); if(u) try { localStorage.setItem(u.key, '1'); } catch(e){} grRender(); }
/* Действията. Отказ на сървъра (колега вече е приключил корекцията…) → месецът се зарежда наново. */
var grCorrBusy = false;
function grCorrCall(action, q, bad, done){
  if(grCorrBusy || grLocked()) return Promise.resolve();
  grCorrBusy = true;
  var data = grData;
  return grFlush().then(function(ok){
    if(data !== grData) return;
    if(!ok){ toast(bad + ': първо графикът трябва да се запише.', '#dc2626'); return; }
    return grApi(action, Object.assign({ store: grStore, month: grMonth }, q)).then(function(res){
      if(!res.ok){
        toast(bad + ': ' + grErrText(res), '#dc2626');
        return data === grData && /^correction_/.test((res.data || {}).reason || '') ? grLoadMonth() : undefined;
      }
      done(res.data || {});
      if(data === grData) return grLoadMonth();
    });
  }).then(function(){ grCorrBusy = false; }, function(e){ grCorrBusy = false; throw e; });
}
function grCorrOpen(){
  if(!grData || !grData.can_correct) return;
  if(!confirm('Корекция на одобрения график — ' + grStore + ', ' + grMonthLabel(grMonth) + '?\nСменят се само дните от утре нататък. ' + GR_CORR_AFTER)) return;
  return grCorrCall('correction_open', {}, 'Корекцията не е започната', function(d){
    grOfficial = false; grCorrShow = null;
    toast('✏️ Корекцията е започната — пиши от ' + grCorrDay(d.from) + ' нататък, после „💾 Запиши корекцията“.');
  });
}
function grCorrSubmit(){
  if(!grCorrEdit() || !grCalc || grOfficialOn() || grCorrOld()) return;
  if(!grCommitEdit()) return;
  if(!grCorrChanged()){ toast('В корекцията няма сменен ден.', '#dc2626'); return; }
  var under = grUnderInternal();
  if(under.length){ grSubmitUnderWarn(under, true); return; }
  if(!confirm('Запис на корекцията за ' + grMonthLabel(grMonth) + ' — ' + grStore + '?\n' + GR_CORR_AFTER)) return;
  return grSubmitGo(true);
}
function grCorrSent(d){
  var nn = grNotifyNote(d.notify, 'ТРЗ и регионалния', 'Няма получатели за ' + grStore);
  toast((nn ? 'Корекцията е записана' + nn : '✔ Корекцията е записана — официалният график е с новите дни.') + (d.fixes_removed ? ' Махнати поправки на ТРЗ: ' + d.fixes_removed + '.' : '') + (d.notes && d.notes.length ? ' Бележки: ' + d.notes.join('; ') : ''), nn ? '#d97706' : undefined);
  return grLoadMonth();
}
function grCorrCancel(){
  if(!grCorrEdit()) return;
  var min = Math.min(grCorrMin(), GrafikEngine.monthInfo(grMonth, []).days + 1);
  if(!confirm('Отказ на корекцията? Връща се одобреният график.' + (min > grCorr().from ? '\nДните от ' + grCorrDay(grCorr().from) + ' до ' + grCorrDay(min - 1) + ' са минали по новия план — ще трябва да се опишат в „✎ Промени“.' : ''))) return;
  return grCorrCall('correction_cancel', {}, 'Корекцията не е отказана', function(d){
    toast('Корекцията е отказана — важи одобреният график.' + ((d.days || []).length ? ' Опиши минал' + (d.days.length === 1 ? 'ия ден' : 'ите дни') + ' в „✎ Промени“.' : ''), (d.days || []).length ? '#d97706' : undefined);
  });
}
/* ─── Корекция в работния на подаден / одобрен месец, без връщане (решение на Тенчо 23.12.2026) ─────────
   Буквата се записва, ако официалният (снимката + поправките на ТРЗ) остава същият: GrafikEngine.workFixDiff — тук веднага, преди
   записа, и в grafik-api (save_rows, work_fix) със същия код. Иначе клетката се връща. Статусът и снимката не се пипат, писмо няма.
   grWfBase — последното прието състояние на редовете; grWfKey — последното записано (дали редът чака запис). */
var GR_WF_TXT = 'Тази промяна сменя официалния график — запиши я в ✎ Промени или върни графика.';
var GR_WF_CHANGE_TXT = 'За този ден вече има промяна — смени я в ✎ Промени.';
var grWfBase = {}, grWfKey = {};
function grWorkFixOn(){ return grFiled() && grData.can_work_fix === true && !grLocked(); }
function grWfRow(r){ return { letters: ((r && r.letters) || []).slice(), locked: (r && r.locked) || {} }; }
function grWfClone(){ var o = {}; Object.keys(grRows).forEach(function(id){ o[id] = grWfRow(grRows[id]); }); return o; }
/* Приема действието (true) или връща клетките му и казва защо (false). */
function grWfCheck(){
  var ids = Object.keys(grRows).filter(function(id){ return grRowKey(grRows[id]) !== grRowKey(grWfRow(grWfBase[id])); });
  if(!ids.length) return true;
  var hasCh = ids.some(function(id){
    var a = grWfRow(grWfBase[id]).letters, b = grRows[id].letters || [], mate = (grPairMate(grStaffById(id) || {}) || {}).id;
    return (grChanges || []).some(function(c){ return (c.staff_id === id || c.staff_id === mate) && (a[c.day - 1] || '') !== (b[c.day - 1] || ''); });
  });
  var bad = hasCh ? GR_WF_CHANGE_TXT : GrafikEngine.workFixDiff({ setup: grData.setup || {}, ym: grMonth, staff: grData.staff || [], before: grWfBase, after: grRows,
    snapshot: grData.month_row && grData.month_row.snapshot, fixes: grFixesOwn(), was: grData.work_fixes || [] }).length ? GR_WF_TXT : '';
  if(!bad){ grWfBase = grWfClone(); return true; }
  ids.forEach(function(id){
    grRows[id] = grWfRow(grWfBase[id]);
    if(grRowKey(grRows[id]) === (grWfKey[id] || grRowKey({}))) delete grDirty[id];   // по-ранна приета корекция, която още чака запис, остава
  });
  grVisible.forEach(function(s, r){ if(ids.indexOf(s.id) >= 0) grTouched[r] = 1; });
  grUndoCur = null;
  grRecalc(); grUpdate();
  toast(bad, '#dc2626');
  return false;
}
function grWfMap(){ var m = {}; if(grFiled()) ((grData && grData.work_fixes) || []).forEach(function(c){ m[c.staff_id + '|' + c.day] = c; }); return m; }
function grWfTip(c){ return 'корекция след подаване — ' + (c.by_name || '') + ', ' + grFmtAt(c.at) + ' (беше: ' + (c.was || 'почивка') + ')'; }
/* Отговорът на сървъра: знаците и записаното; отказ → месецът наново (клетката се връща). */
function grWfSaved(ids, rows, data){
  rows.forEach(function(r){ grWfKey[r.staff_id] = grRowKey(r); });
  (data.derived || []).forEach(function(r){ grWfKey[r.staff_id] = grRowKey(grRows[r.staff_id]); grWfBase[r.staff_id] = grWfRow(grRows[r.staff_id]); });   // вторият договор — от сървъра
  grData.work_fixes = data.work_fixes || [];
  grVisible.forEach(function(s, r){ if(ids.indexOf(s.id) >= 0) grTouched[r] = 1; });
  if(grView === 'grid') grUpdate();
  toast('✎ Корекцията е записана — официалният график е същият.');
}
var GR_WF_DENY = ['official_changed', 'work_fix_change', 'work_fix_marked', 'work_fix_locked', 'not_filed', 'correction_past', 'correction_gone'];
function grTailCols(){ return grOfficialOn() ? 3 : 2; }          // работен: Часове, До нормата; официален: Офиц., Цел, До нормата (10.12.2026)
/* Служител в графика за месеца без нито един ден — няма ред в grafik_rows или редът е
   празен (без букви и без заключени кодове). Изчисленията му дават цел 0 (както бланката),
   но по решение на Тенчо (04.11.2026) това е ИЗВЪН нормата: 0 ч. вместо нормата на човека
   (x.norm — работните дни от назначаването до напускането × договора). Норма 0 (назначен
   след последния работен ден) → нищо не се иска. Връща текста на бележката или ''. */
/* Т.3, вариант В (решение на Тенчо 09.12.2026, временно до ТРЗ): работният изглед — вътрешната цел (всички
   делници × договора; декември 2026: 184), „👁 Официален график“ — законовата (160). От 11.12.2026 (решение на
   Тенчо 10.12, заменя В2) часовете на празник ВЛИЗАТ в нормата и се показват само като бележка „(вкл. N пр.)“. „Подай“ — по законовата (x.diff).
   Корекция 09.12.2026: вътрешната цел е МИНИМУМ — на или над нея е наред (зелено, плюсът се вижда, без 💡);
   законовата — от 10.12.2026 (заменя В2): ТОЧНО нормата, вкл. часовете на празник (x.official = всички,
   x.diff = всички − нормата, и плюс, и минус); празничните — само пояснение „(вкл. N пр.)“ за ТРЗ. */
function grDiffOf(x){ return grOfficialOn() ? x.diff : x.intDiff; }
/* Решение на Тенчо 25.12.2026: Б и НО не свалят вътрешната цел (22.12), но не са повод за предупреждение. x.intExc — договорът ×
   делниците с Б / НО (grIntExcused); липсващото след тях (grIntShort < 0) решава цвета, брояча „под 160“, 💡 и прозореца при
   „Подай“. Числата („Часове“, целта, „До нормата“, отчетът по хора) и официалният — без промяна. */
function grIntExcused(M, x, letters, locked){ return grIntExcDays(M, x, letters, locked).length * (+x.staff.hours_per_day || 8); }
function grIntExcDays(M, x, letters, locked){
  var s = x.staff, out = [];
  for(var d = 0; d < M.days; d++){
    if(M.dow[d] > 5 || (M.extra && M.extra[d]) || (x.pairOut || [])[d]) continue;                    // не е в целта
    if((s.hired_on && M.dates[d] < s.hired_on) || (s.left_on && M.dates[d] > s.left_on) || GrafikEngine.inMaternity(s, M.dates[d])) continue;
    var c = (letters || [])[d] || (locked || {})[d + 1] || (x.intFill || {})[d + 1] || '';          // intFill — празник сред болничен
    if(c !== 'Б' && c !== 'НО' && c !== 'Н') continue;
    if((grChanges || []).some(function(h){ return h.staff_id === s.id && h.day === d + 1 && GrafikEngine.isRealHoursChange(h); })) continue;   // реалните часове вече са в „Часове“
    out.push(d);
  }
  return out;
}
function grIntShort(x){ return Math.min(0, x.intDiff + (x.intExc || 0)); }
function grDiffOk(x){ return grOfficialOn() ? GrafikEngine.rowNormOk(x) : grIntShort(x) >= 0 || !!x.under_norm_int; }   // правило 3 (15.12.2026): до 3 ч. под законовата — наред
// Правило 3: редът е приет до 3 ч. под законовата норма (официалният изглед) — стойността се вижда, не е червена.
function grTolRow(x){ return !!x && grOfficialOn() && x.under_tol > 0; }
var GR_TOL_COLOR = '#b45309';
// Разрешено под нормата (решение на Тенчо 16.12.2026): разликата се вижда, не е червена; title — причината.
// Решение на Тенчо 16.12.2026: и в работния изглед (вътрешната цел) — under_norm_int.
function grUnormRow(x){ return !!x && (grOfficialOn() ? !!x.under_norm : !!x.under_norm_int); }
var GR_UNORM_COLOR = '#0369a1';
function grUnormTxt(x){ return GrafikEngine.UNDER_NORM_TXT + ': ' + (x && (x.under_norm || x.under_norm_int) || ''); }
// Всички официални часове (вкл. на празник) + пояснение колко от тях са на празник (10.12.2026).
function grOffHrs(all, hol){ return grHrsTxt(all) + ' ч.' + (hol ? ' (вкл. ' + grHrsTxt(hol) + ' ч. на празник)' : ''); }
// Клетката „Офиц.“ / мобилният изглед: „(вкл. 17,5 пр.)“ — или празно.
function grHolNote(hol){ return hol ? '(вкл. ' + grHrsTxt(hol) + ' пр.)' : ''; }
function grNormOf(x){ return grOfficialOn() ? x.norm : x.normInternal; }
function grEmptyRow(x){
  if(!x || !grCalc) return '';
  if(grPairFollower(x)) return '';                     // т.5: вторият договор следва първия — празният ред е там
  var r = grRows[x.staff.id];
  var any = r && ((r.letters || []).some(function(v){ return !!v; }) || Object.keys(r.locked || {}).length);
  if(any || !x.norm) return '';
  var norm = x.norm;
  return (r && grSaved[x.staff.id] ? 'редът в графика е празен' : 'няма ред в графика за месеца') + ' (0 ч. вместо ' + grHrsTxt(norm) + ' ч.)';
}
function grOffCount(){ return grCalc.rows.filter(function(x){ return !GrafikEngine.rowNormOk(x) || !!grEmptyRow(x); }).length; }
function grUnormCount(){ return grCalc.rows.filter(function(x){ return !!x.under_norm && !grEmptyRow(x); }).length; }
// Правило 3 (15.12.2026): приети до 3 ч. под нормата — не са „извън“, броят се отделно.
function grTolCount(){ return grCalc.rows.filter(function(x){ return x.under_tol > 0 && !grEmptyRow(x); }).length; }
/* Броячът е по законовата норма (тя спира „Подай“), а „До нормата“ в работния изглед — по вътрешната цел (т.3 В);
   затова там пише „(офиц.)“, за да не се бъркат (09.12.2026). В „👁 Официален график“ — без бележката. */
function grOffText(off){
  var tl = grCalc ? grTolCount() : 0;
  var un = grCalc ? grUnormCount() : 0;
  var t = (off ? off + ' извън нормата' : 'всички на нормата') + (tl ? ' · ' + tl + ' в рамките на ' + GrafikEngine.TOL_UNDER + ' ч. под нормата' : '') + (un ? ' · ' + un + ' ' + GrafikEngine.UNDER_NORM_TXT : '') + (grOfficialOn() ? '' : ' (офиц.)');
  if(grOfficialOn()) return t;
  var u = grUnderInternal().length, n = grHrsTxt(grIntNormMonth());   // вътрешната — само предупреждение (09.12.2026)
  return (u ? u + ' под ' + n : 'всички ≥ ' + n) + ' · ' + t;
}
/* Вътрешната норма — само предупреждение (решение на Тенчо 09.12.2026): брояч в работния изглед и
   прозорец при „📤 Подай“ с избор „Подай все пак“ / „Откажи“; не спира. Числото в брояча — делниците
   на месеца × 8 (декември 2026: 184); на човек — x.intTarget (делници × договора; от 22.12.2026 О / Б / НО не я свалят).
   22.12.2026 (решение на Тенчо): без ръчно въведените почивни дни (M.intWorkDays; януари 2027: 20 × 8 = 160). */
function grIntNormMonth(){ return grCalc.month.intWorkDays * 8; }
// 22.12.2026: по човек — двата договора са един ред със сбора (grPairSum), както в мрежата.
function grUnderInternal(){ return grCalc ? grCalc.rows.filter(function(x){ return !grPairFollower(x); }).map(grPairSum).filter(function(x){ return grIntShort(x) < 0 && !grIntExempt(x) && !x.under_norm_int; }) : []; }   // разрешено под нормата (16.12.2026) — не
function grColorOff(off){ return off ? '#dc2626' : grUnderInternal().length ? '#b45309' : '#16a34a'; }
/* Секторът е от списъка на магазина (grafik_sectors → setup.sectors) по sector_id.
   Старият текст от бланката (staff.sector) НЕ се ползва — от него се разпадаше покритието. */
var GR_NO_SECTOR = 'Без сектор';
function grSectors(){ return (grData && grData.setup && grData.setup.sectors) || []; }
function grSectorById(id){
  var l = grSectors();
  for(var i = 0; i < l.length; i++) if(l[i].id === id) return l[i];
  return null;
}
/* 11.12.2026: групата на реда в мрежата — секторът; целият месец в майчинство (в официалния изглед — в работния
   такива хора са в блока „🍼 В майчинство“ под мрежата) — отделна група „Майчинство“, последна, извън секторите. */
var GR_MAT_GROUP = '🍼 Майчинство';
function grGroupKey(x){ return GrafikEngine.maternityWhole(grCalc.month, x.staff) ? GR_MAT_GROUP : grSector(x.staff); }
function grSector(s){ var x = s && s.sector_id ? grSectorById(s.sector_id) : null; return x ? x.name : GR_NO_SECTOR; }
/* „Следи покритието“ (grafik_sectors.track_coverage, 24.11.2026): без отметка секторът не е дупка — не се
   брои в „Сектори без човек“, в червените колони и в точката над деня. „Без сектор“ никога не се следи.
   Липсва ли полето (сървър отпреди миграцията) — следи се, както досега. */
function grSectorTracked(name){
  if(name === GR_NO_SECTOR) return false;
  var l = grSectors();
  for(var i = 0; i < l.length; i++) if(l[i].name === name) return l[i].track_coverage !== false;
  return true;
}
/* Пълното име на сезона (grafik_vtr_seasons.labels) — „З1“ се чете като „31“. */
function grSeasonLabel(setup){ return (setup && (setup.season_label || setup.season)) || '—'; }
/* Откъде е режимът (ВТР чл. 18, 22.12.2026; setup.season_source от grafik-api): заповед (с основанието), подаденият
   график (снимката пази режима), по подразбиране. Вижда го всеки, който отваря графика. */
function grSeasonSrc(setup){
  var s = setup || {}, b = s.season_basis || {};
  if(s.season_source === 'order') return 'по заповед' + (b.basis ? ': ' + b.basis : '');
  if(s.season_source === 'snapshot') return 'от подадения график';
  if(s.season_source === 'default') return 'по подразбиране';
  return '';
}
/* Нов сектор — admin и регионалният (сървърът проверява същото). */
function grCanAddSector(){ return !!grMe && (grMe.kind === 'admin' || grMe.kind === 'regional') && grCanEditStaff(); }

/* ─── Линкът от писмата (30.12.2026) ─────────────────────
   ?gr=<обект>&gm=ГГГГ-ММ → „📆 График“ на обекта и месеца; само &gm= (писмо за няколко обекта) → „🏬 Обекти“ за месеца.
   Параметърът стои в адреса през входа и ПИН-а и се маха при отваряне. ?store= („Днес“) е друг линк и има предимство.
   Без достъп до графика или до обекта — порталът се отваря както досега. Писмата — grafikLink в grafik-api. */
function grDeepGet(){
  try {
    var q = new URLSearchParams(window.location.search), m = q.get('gm') || '';
    if(q.get('store') || !/^20\d\d-(0[1-9]|1[0-2])$/.test(m)) return null;
    return { store: q.get('gr') || '', month: m };
  } catch(e){ return null; }
}
function grDeepDone(){
  try {
    var q = new URLSearchParams(window.location.search), s;
    q['delete']('gr'); q['delete']('gm'); s = q.toString();
    window.history.replaceState(null, '', window.location.pathname + (s ? '?' + s : '') + window.location.hash);
  } catch(e){}
}
function grDeepHas(store){ return grScopeStores().some(function(s){ return s.name === store; }); }
/* От startApp (shared.js). Достъпът се знае чак от „me“ — дотогава стои началният таб. */
function grDeepLinkBoot(){
  var dl = grDeepGet();
  if(!dl) return false;
  grLoadUsers(GR_ME_TTL).then(function(see){
    if(!grTabRes || (!see && grTabRes.status !== 403)) return;       // мрежа / сървър — линкът остава за следващото отваряне
    if(see && (!dl.store || grNeedsPin(grMe) || grDeepHas(dl.store))) showModule('grafik');
    else grDeepDone();
  });
  return true;
}
/* loadGrafik, след ПИН-а: true — отваря се точно това, а не началният изглед за ролята. */
function grDeepApply(){
  var dl = grDeepGet();
  if(!dl) return false;
  grDeepDone();
  if(dl.store ? !grDeepHas(dl.store) : !grCanOverview()) return false;
  if(dl.store) grStore = dl.store;
  grMonth = dl.month; grView = dl.store ? 'grid' : 'overview';
  grSel = { r: 0, d: 0 }; grAnc = null; grDrop = false; grEdit = '';
  return true;
}

/* ─── Зареждане ────────────────────────────────────────── */
function loadGrafik(){
  var el = document.getElementById('mod-grafik');
  if(!el) return Promise.resolve();
  var seq = ++grLoadSeq;
  if(!grMonth) grMonth = grThisMonth();
  el.innerHTML = grTitle() + '<div style="padding:20px;color:#94a3b8;">⏳ Зареждане...</div>';
  /* grLoadUsers() вече пита grafik-api „me“ — отговорът му е и достъпът, и grMe. */
  return grLoadUsers(GR_ME_TTL).then(function(see){
    if(seq !== grLoadSeq) return;
    var res = grTabRes || {};
    if(!see){
      var beta = !res.data || res.data.reason === 'not_beta' || res.data.reason === 'inactive';
      el.innerHTML = grTitle() + (beta ? '<div class="card" id="gr-noaccess">Нямаш достъп до този модул.</div>'
        : '<div class="card" id="gr-error" style="color:#dc2626;">' + escVal(grErrText(res)) + '</div>');
      return;
    }
    /* Етап Б: без отключен ПИН — само формулярът (задаване първия път / въвеждане). */
    if(grNeedsPin(grMe)){ el.innerHTML = grTitle() + grPinFormHtml('mod', grMe.pin); return; }
    var names = grScopeStores().map(function(s){ return s.name; });
    if(!grStore || names.indexOf(grStore) < 0){
      grStore = (currentUser && names.indexOf(currentUser.store_name) >= 0) ? currentUser.store_name : (names[0] || '');
    }
    /* ТРЗ и „преглед“ (view, 27.11.2026) започват от обзора; регионалният и admin — от своя график. */
    if(grDeepApply()){ /* линк от писмо — изгледът е избран */ }
    else if(grMe.kind === 'trz' || (grMe.kind === 'view' && !grStarted)) grView = 'overview';
    else if(grView === 'overview' && !grCanOverview()) grView = 'grid';
    /* Пакет 2А: на телефона обектът започва от „✅ Днес“ (дневната присъствена е работата му оттам). */
    else if(!grStarted && grMe.kind === 'manager' && grIsMobile()) grView = 'att';
    grStarted = true;
    if(grView === 'overview') return grLoadOverview(seq);
    if(grView === 'shifts') return grShiftsShow(seq);
    if(grView === 'att' && grStore) return grAttShow(seq);
    if(!grStore){ el.innerHTML = grTitle() + '<div class="card" id="gr-nostore">Няма обект, чийто график да виждаш.</div>'; return; }
    return grLoadMonth(seq);
  });
}
function grLoadMonth(seq){
  seq = seq || ++grLoadSeq;
  grLoading = seq;
  grLoadingShow();
  /* Чакащ запис (същият месец — повторно зареждане) — първо той, иначе отговорът го изтрива от екрана. */
  if(grSaveTimer || grSavePromise || Object.keys(grDirty).length) return grFlush().then(function(){ if(seq === grLoadSeq) return grLoadMonthGo(seq); });
  return grLoadMonthGo(seq);
}
/* quiet (23.12.2026): обновяване, защото колега е сменил месеца — без „Зарежда се…“, изборът и скролът остават. Започнато ли е
   нещо, докато отговорът идва → отказва се (true само ако е обновено); следващата проверка опитва пак. */
function grLoadMonthGo(seq, quiet){
  var own = { store: grStore, month: grMonth }, n = grSaveN, was = grData;
  var q = { store: own.store, month: own.month, prev: true };
  if(quiet) q.auto = true;                                  // не подновява ПИН ключа (grafik-api)
  return grApi('load_month', q).then(function(res){
    if(seq !== grLoadSeq) return;
    if(quiet && (!res.ok || was !== grData || n !== grSaveN || grUnsaved() || !grStampOn())) return false;
    var sel = quiet ? grSelKeep() : null, kept = grConfKeep(own);
    if(quiet) grLoading = seq;
    var el = document.getElementById('mod-grafik');
    if(!res.ok){
      grData = null; grLoading = 0;
      el.innerHTML = grTitle() + grToolbar() + '<div class="card" id="gr-error" style="color:#dc2626;">' + escVal(grErrText(res)) + '</div>';
      return;
    }
    grData = grDataPrep(res.data); grData.gr_for = own;
    grRows = {}; grRowsNew = null; if(!quiet) grCorrShow = null;
    grUndoReset();
    (grData.rows || []).forEach(function(r){ grRows[r.staff_id] = { letters: (r.letters || []).slice(), locked: r.locked || {} }; });
    grDirty = {}; grSaveState = ''; grSaved = {}; grTrzNo = {};
    grVer = {}; grStale = null;
    (grData.rows || []).forEach(function(r){ grSaved[r.staff_id] = 1; if(r.updated_at) grVer[r.staff_id] = r.updated_at; });
    grWfKey = {}; Object.keys(grRows).forEach(function(id){ grWfKey[id] = grRowKey(grRows[id]); });
    grConfBack(kept);
    grWfBase = grWfClone();
    return Promise.all([grLoadPrev(seq, res.data), grLoadLeave(seq)]).then(function(){ return grChLoad(quiet); }).then(function(){
      if(seq !== grLoadSeq) return;
      grLoading = 0; own.ready = true;
      grRecalc();
      if(sel){ grSelBack(sel); grQuietAt = Date.now(); }
      grRender();
      return true;
    });
  });
}
/* ─── Обзор по обекти (етап 1е-1, решение на Тенчо 04.11.2026) ───
   admin — всички обекти с ВТР; регионален — своите; ТРЗ — само подадените. Обхватът и правата
   са на сървъра (grafik-api overview). „Извън нормата“ — само за подадените (от снимката);
   за черновите — последната промяна (кой, кога). */
function grCanOverview(){ return !!grMe && (grMe.kind === 'admin' || grMe.kind === 'regional' || grMe.kind === 'trz' || grMe.kind === 'view'); }
function grLoadOverview(seq){
  seq = seq || ++grLoadSeq;
  grOverview = null; grOvDocs = null; grOvDocsFill();
  return grApi('overview', { month: grMonth }).then(function(res){
    if(seq !== grLoadSeq) return;
    if(!res.ok){
      var el = document.getElementById('mod-grafik');
      if(el) el.innerHTML = grTitle() + grToolbar() + '<div class="card" id="gr-error" style="color:#dc2626;">' + escVal(grErrText(res)) + '</div>';
      return;
    }
    grOverview = res.data;
    grRender();
    grOvDocsLoad();                                          // след таблицата — не я бави
    grSdCount();
  });
}
/* Броячите на „📎 Документи“ в „🏬 Обекти“ (решения на Тенчо 25–26.12.2026): grafik-api doc_summary, едно действие за всички обекти;
   правилото е на панела (GrafikEngine.docsAbs / docSummary). Пълнят се само клетките — отметките и скролът остават.
   grOvDocs: { month, by: обект → { no, open, done, can_open, error }, err, loading }. Обект без отговор (ТРЗ — неподаден месец;
   склад без отсъствия) — „—“. „Преглед“ — числата без клик (can_open от сървъра). */
var grOvDocs = null;
function grOvDocsLoad(){
  if(!grOverview || !(grOverview.stores || []).length) return Promise.resolve();
  var q = grOvDocs = { month: grMonth, by: {}, loading: true };
  grOvDocsFill();
  return grApi('doc_summary', { month: q.month, auto: true }).then(function(res){   // auto: не подновява ПИН ключа
    if(q !== grOvDocs) return;
    q.loading = false;
    if(res.ok) (res.data.stores || []).forEach(function(s){ q.by[s.store] = s; }); else q.err = grErrText(res);
    grOvDocsFill();
  });
}
function grOvDocsFill(){
  Array.prototype.forEach.call(document.querySelectorAll('#gr-ov-tbl .gr-ov-docs'), function(td){
    td.innerHTML = grOvDocsHtml(td.getAttribute('data-store'), +td.getAttribute('data-i'));
  });
}
function grOvDocsHtml(store, i){
  var q = grOvDocs, s = q && q.by[store], dash = function(t){ return '<span style="color:#94a3b8;"' + (t ? ' title="' + escAttrVal(t) + '"' : '') + '>—</span>'; };
  if(!q || q.loading) return '<span style="color:#94a3b8;">…</span>';
  if(q.err) return dash('Броячите не се заредиха: ' + q.err);
  if(!s) return dash('');
  if(s.error) return dash('Броячът на този обект не се сметна — отвори „📎 Документи“.');
  var p = function(n, col, t){ return '<span style="color:' + (n ? col : '#94a3b8') + ';">' + t + '</span>'; };
  var h = p(s.no, '#b45309', '⚠ ' + (+s.no || 0) + ' без документ') + ' · ' + p(s.open, '#1d4ed8', '⏳ ' + (+s.open || 0) + ' необработени') + ' · ' + p(s.done, '#16a34a', '✔ ' + (+s.done || 0) + ' обработени');
  return s.can_open ? '<button class="btn-sm gr-ov-docs-open" style="white-space:normal;text-align:left;" onclick="grOvDocsOpen(' + i + ')" title="Отвори „📎 Документи“ за обекта">' + h + '</button>' : h;
}
function grOvDocsOpen(i){
  var s = grOverview && (grOverview.stores || [])[i], c = s && grOvDocs && grOvDocs.by[s.store];
  if(!c || !c.can_open) return;
  grStore = s.store; grView = 'docs'; grDocs = null; grDocsFilter = 'all'; grSel = { r: 0, d: 0 }; grAnc = null; grDrop = false;
  return grLoadMonth();
}
/* ТРЗ (решение на Тенчо 20.11.2026): графикът и промените — само за обект с подаден график за
   месеца. Текущият, ако е подаден; иначе първият подаден от обзора; няма такъв — съобщение,
   а не „Графикът … още не е подаден.“ за обекта по подразбиране (Централен офис). Обзорът е за
   grMonth — така и изборът на обект в лентата е за текущия месец. */
/* ТРЗ: обзорът носи всички обекти (числата като за admin, 08.12.2026), а графикът се отваря само за подадения. */
function grTrzFiled(){ return ((grOverview && grOverview.stores) || []).filter(function(s){ return grStFiled(s.status); }); }
function grTrzEnsure(){
  var have = !!grOverview && String(grOverview.month || '').slice(0, 7) === grMonth;
  return (have ? Promise.resolve({ ok: true, data: grOverview }) : grApi('overview', { month: grMonth })).then(function(res){
    if(!res.ok) return true;                    // грешката ще я покаже load_month
    grOverview = res.data;
    var names = grTrzFiled().map(function(s){ return s.store; });
    if(names.indexOf(grStore) < 0) grStore = names[0] || '';
    if(grStore) return true;
    grData = null;
    var el = document.getElementById('mod-grafik');
    if(el) el.innerHTML = grTitle() + grToolbar() + '<div class="card" id="gr-trz-none" style="color:#64748b;">Няма подаден график за ' + escVal(grMonthLabel(grMonth)) + ' — избери обект от „🏬 Обекти“.</div>';
    return false;
  });
}
function grLoadMonthTrz(){
  if(!(grMe && grMe.kind === 'trz')) return grLoadMonth();
  var seq = ++grLoadSeq;
  return grTrzEnsure().then(function(ok){ if(ok && seq === grLoadSeq) return grLoadMonth(); });
}
/* Етап Б — „🏬 Обекти“: отметки на подадените, „✔ Одобри избраните“, по ред „✔ Одобри“ / „↩ Върни…“.
   Две одобрения (16.12.2026): отметка — за реда, който ТОЗИ човек може да одобри сега (стъпка 1 или 2);
   „✔ Одобри избраните“ праща всяка стъпка със своето действие (approve_regional / approve). */
function grOvCanAct(s){ return !!s && (!!s.can_approve || !!s.can_approve_regional); }
function grOvSelected(){
  return Array.prototype.map.call(document.querySelectorAll('#gr-ov-tbl input.gr-ov-sel'), function(c){ return c; })
    .filter(function(c){ return c.checked; }).map(function(c){ return (grOverview.stores || [])[+c.getAttribute('data-i')]; })
    .filter(grOvCanAct);
}
function grOvSelCount(){
  var n = grOvSelected().length, el = document.getElementById('gr-ov-sel-n');
  if(el) el.textContent = String(n);
  return n;
}
function grOvSelectAll(on){
  Array.prototype.forEach.call(document.querySelectorAll('#gr-ov-tbl input.gr-ov-sel'), function(c){ c.checked = !!on; });
  grOvSelCount();
}
function grApproveSelected(){
  var sel = grOvSelected();
  if(!sel.length){ toast('Отметни поне един подаден обект.', '#dc2626'); return; }
  var reg = sel.filter(function(s){ return s.can_approve_regional; }).map(function(s){ return s.store; });
  var trz = sel.filter(function(s){ return s.can_approve && !s.can_approve_regional; }).map(function(s){ return s.store; });
  grApproveNote = '';
  return (reg.length ? grApprove(reg, 'approve_regional') : Promise.resolve(0))
    .then(function(){ var note = grApproveNote; return (trz.length ? grApprove(trz, 'approve') : Promise.resolve(0)).then(function(){
      // 18.12.2026: втората стъпка презаписва toast-а — предупреждението за известието до ТРЗ се показва пак накрая.
      if(note && trz.length) toast('⚠ Одобрените от регионалния' + note + (grApproveNote ? '; окончателно одобрените' + grApproveNote : ''), '#d97706');
    }); })
    .then(function(){ return grLoadOverview(); });
}
function grApproveAt(i){
  var s = grOverview && (grOverview.stores || [])[i];
  if(!grOvCanAct(s)) return;
  return grApprove([s.store], s.can_approve_regional ? 'approve_regional' : 'approve').then(function(){ return grLoadOverview(); });
}
function grReturnAt(i){
  var s = grOverview && (grOverview.stores || [])[i];
  if(!s || !s.can_return) return;
  return grReturnOpen(s.store);
}
function grOpenStoreAt(i){
  var s = grOverview && (grOverview.stores || [])[i];
  if(!s) return;
  grStore = s.store; grView = 'grid'; grSel = { r: 0, d: 0 }; grAnc = null; grDrop = false;
  return grLoadMonth();
}
function grFmtAt(iso){
  if(!iso) return '';
  var d = new Date(iso);
  if(isNaN(d.getTime())) return '';
  return grPad(d.getDate()) + '.' + grPad(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + grPad(d.getHours()) + ':' + grPad(d.getMinutes());
}
/* Две одобрения (16.12.2026): кой и кога за всяка стъпка — в title на баджа (обзор и график). */
function grStepsTitle(s){
  var at = function(v){ return v ? ' · ' + grFmtAt(v) : ''; }, t = [];
  if(s.submitted_by_name || s.submitted_at) t.push('Подаден' + (s.submitted_by_name ? ' от ' + s.submitted_by_name : '') + at(s.submitted_at));
  if(s.regional_approved_by_name || s.regional_approved_at) t.push('Одобрен от регионалния' + (s.regional_approved_by_name ? ' — ' + s.regional_approved_by_name : '') + at(s.regional_approved_at));
  else if(s.status === 'submitted') t.push('Чака одобрението на регионалния');
  if(s.approved_by_name || s.approved_at) t.push('Одобрен от ТРЗ' + (s.approved_by_name ? ' — ' + s.approved_by_name : '') + at(s.approved_at));
  else if(s.status === 'approved_regional') t.push('Чака одобрението на ТРЗ');
  return t.join('\n');
}
var grOvFilter = 'all';   // филтърът в „🏬 Обекти“ (само на екрана)
function grOvSetFilter(v){ grOvFilter = v || 'all'; grRender(); }
function grOverviewHtml(){
  if(!grOverview) return '<div class="card" style="color:#94a3b8;">⏳ Зареждане...</div>';
  var list = grOverview.stores || [], trz = !!grMe && grMe.kind === 'trz';
  var filed = function(s){ return grStFiled(s.status); };
  /* Етап Б: „върнат“ = чернова с коментар (ТРЗ я виждат като последното подаване + етикета). */
  var returned = function(s){ return !!(s.reopened && s.reopened.comment); };
  var cnt = { approved: 0, regional: 0, submitted: 0, returned: 0, draft: 0, none: 0 }, mine = 0, noVtr = 0;
  list.forEach(function(s){
    if(s.no_vtr){ noVtr++; return; }                       // 26.12.2026: без ВТР не може да подаде — не е „неподаден“
    if(returned(s)) cnt.returned++;
    else if(s.status === 'approved') cnt.approved++;
    else if(s.status === 'approved_regional') cnt.regional++;
    else if(s.status === 'submitted') cnt.submitted++;
    else if(s.status === 'draft') cnt.draft++;
    else cnt.none++;
    if(grOvCanAct(s)) mine++;
  });
  var sub = cnt.approved + cnt.regional + cnt.submitted;
  var canBulk = list.some(grOvCanAct);
  /* Две одобрения: ТРЗ вижда „✔ Одобри“ неактивен на подадения (правило 11 — не го крий). */
  var trzWait = function(s){ return trz && !!grMe.can_approve && s.status === 'submitted' && !returned(s); };
  var fl = grOvFilter, shown = function(s){
    return fl === 'all' || (fl === 'mine' ? grOvCanAct(s) : fl === 'returned' ? returned(s) : !returned(s) && (fl === 'none' ? !s.status : s.status === fl));
  };
  var fOpt = function(v, t){ return '<option value="' + v + '"' + (fl === v ? ' selected' : '') + '>' + t + '</option>'; };
  var h = '<div class="card" id="gr-overview"><div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:8px;">' +
    '<b>Обекти — ' + escVal(grMonthLabel(grMonth)) + '</b>' +
    '<span id="gr-ov-count" style="color:#64748b;font-size:12px;">' + sub + ' подадени от ' + (list.length - noVtr) + '</span>' +
    '<span id="gr-ov-sum" style="color:#64748b;font-size:12px;">· ' + [cnt.approved + ' одобрени', cnt.regional + ' чакат ТРЗ', cnt.submitted + ' чакат регионалния', cnt.returned + ' върнати', cnt.draft + ' чернови', cnt.none + ' не са започнати'].concat(noVtr ? [noVtr + ' без ВТР'] : []).join(' · ') + '</span>' +
    (canBulk || mine ? '<span id="gr-ov-mine" style="color:#1d4ed8;font-size:12px;font-weight:600;">· ' + mine + ' чакат мен</span>' : '') +
    '<select id="gr-ov-filter" onchange="grOvSetFilter(this.value)" style="font-size:12px;" title="Покажи само обектите в това състояние">' +
      fOpt('all', 'Всички') + (canBulk || mine ? fOpt('mine', 'Чакат мен (' + mine + ')') : '') + fOpt('submitted', 'Чакат регионалния') + fOpt('approved_regional', 'Чакат ТРЗ') +
      fOpt('approved', 'Одобрени') + fOpt('returned', 'Върнати') + fOpt('draft', 'Чернови') + fOpt('none', 'Не са започнати') + '</select>' +
    (trz ? '<span style="color:#64748b;font-size:12px;">· ТРЗ: графикът се отваря само за подадените, без редакция</span>' : '') +
    '<span style="flex:1"></span>' +
    /* Пакет 1, т.1–2: ZIP с одобрените (ТРЗ, admin, преглед) и обобщението (всеки, който вижда обзора). */
    (grCanZip() && cnt.approved ? '<button class="btn-sm" id="gr-ov-zip" onclick="grZipApproved()" title="Excel за ТРЗ + присъствената на всеки одобрен обект — един ZIP">📦 Свали всички одобрени (' + cnt.approved + ')</button>' : '') +
    (list.length ? '<button class="btn-sm" id="gr-ov-summary" onclick="grExportSummary()" title="Всички обекти за месеца — Excel">📊 Обобщение (Excel)</button>' : '') +
    (list.length && grCanPeopleReport() ? '<button class="btn-sm" id="gr-ov-people" onclick="grExportPeople()" title="Ред на човек (по договор), всички обекти — Excel за ТРЗ">📤 Месечен отчет по хора (Excel)</button>' : '') +
    (canBulk ? '<button class="btn btn-green" id="gr-ov-approve-sel" onclick="grApproveSelected()">✔ Одобри избраните (<span id="gr-ov-sel-n">0</span>)</button>' : '') + '</div>' +
    (grSdAll() ? '<div style="margin-bottom:8px;"><button class="btn-sm" id="gr-sd-box" onclick="grSdBoxOpen(false)" title="Договори, споразумения и прекратявания от всички обекти">' + grSdBoxTxt() + '</button></div>' : '') +
    '<div id="gr-ov-progress" style="display:none;font-size:12px;color:#475569;margin-bottom:6px;"></div>';
  if(!list.length){
    h += '<div id="gr-ov-empty" style="color:#64748b;padding:8px 0;">' + (trz ? 'Няма подадени графици за ' + escVal(grMonthLabel(grMonth)) : 'Няма обекти за показване.')   /* grMonthLabel завършва на „г.“ */ + '</div>';
  } else {
    h += '<div class="tbl-wrap"><table id="gr-ov-tbl"><thead><tr>' +
      (canBulk ? '<th><input type="checkbox" id="gr-ov-all" title="Всички, които може да одобриш сега" onchange="grOvSelectAll(this.checked)"></th>' : '') +
      '<th>Обект</th><th>Статус</th><th>' + (trz ? 'Подаден' : 'Подаден / последна промяна') + '</th>' +
      '<th>Служители</th><th title="Без целия месец болничен, неплатен или майчинство">Активни</th>' + '<th>Извън нормата</th><th>Промени</th><th title="Документите към отсъствията за месеца — без имена">📎 Документи</th><th>Коментар</th><th></th></tr></thead><tbody>';
    list.forEach(function(s, i){
      if(!shown(s)) return;
      var st = returned(s) ? '<span class="gr-ov-st gr-ov-returned" style="background:#ffedd5;color:#9a3412;border-radius:10px;padding:1px 8px;font-weight:600;">↩ Върнат</span>'
        : s.status === 'approved' ? '<span class="gr-ov-st gr-ov-approved" style="background:#166534;color:#fff;border-radius:10px;padding:1px 8px;font-weight:600;" title="' + escAttrVal(grStepsTitle(s)) + '">✔✔ Одобрен</span>' +
          (s.approved_by_name ? '<div style="font-size:11px;color:#64748b;margin-top:2px;">от ' + escVal(s.approved_by_name) + (s.approved_at ? ' · ' + escVal(grFmtAt(s.approved_at)) : '') + '</div>' : '')
        : s.status === 'approved_regional' ? '<span class="gr-ov-st gr-ov-regional" style="background:#dbeafe;color:#1e3a8a;border-radius:10px;padding:1px 8px;font-weight:600;" title="' + escAttrVal(grStepsTitle(s)) + '">✔ Одобрен от регионалния — чака ТРЗ</span>' +
          (s.regional_approved_by_name ? '<div style="font-size:11px;color:#64748b;margin-top:2px;">от ' + escVal(s.regional_approved_by_name) + (s.regional_approved_at ? ' · ' + escVal(grFmtAt(s.regional_approved_at)) : '') + '</div>' : '')
        : s.status === 'submitted' ? '<span class="gr-ov-st gr-ov-submitted" style="background:#dcfce7;color:#166534;border-radius:10px;padding:1px 8px;font-weight:600;" title="' + escAttrVal(grStepsTitle(s)) + '">✔ Подаден — чака регионалния</span>'
        : s.status === 'draft' ? '<span class="gr-ov-st" style="background:#fef3c7;color:#92400e;border-radius:10px;padding:1px 8px;font-weight:600;">✎ Чернова</span>'
        : '<span class="gr-ov-st" style="color:#94a3b8;">— не е започнат</span>';
      if(s.no_vtr) st += '<div class="gr-ov-novtr" style="color:#92400e;font-size:11px;margin-top:2px;">' + escVal(s.no_vtr) + ' — не се подава</div>';
      if(s.correction) st += grCorrBadge(s.correction);
      st += s.reopened ? '<div style="margin-top:3px;">' + grReopenedHtml(s.reopened) + '</div>' : '';
      var when = filed(s) ? (s.submitted_by_name ? 'от ' + escVal(s.submitted_by_name) + ' · ' : '') + escVal(grFmtAt(s.submitted_at))
        : s.last_at ? escVal(s.last_by || '') + ' · ' + escVal(grFmtAt(s.last_at)) : '<span style="color:#94a3b8;">—</span>';
      var off = !filed(s) ? '<span style="color:#94a3b8;font-size:12px;">само за подадени</span>'
        : !Array.isArray(s.off_norm) ? '<span style="color:#94a3b8;">—</span>'                 // сървър без off_norm — не твърдим „на нормата“
        : s.off_norm.length ? '<div class="gr-ov-off" style="color:#dc2626;font-size:12px;">' + s.off_norm.map(function(t){ return escVal(t); }).join('<br>') + '</div>'
        : '<span style="color:#16a34a;font-weight:600;">всички на нормата</span>';
      var acts = (s.can_approve_regional ? '<button class="btn-sm gr-ov-approve gr-ov-approve-reg" onclick="grApproveAt(' + i + ')" title="Стъпка 1 от 2 — работният график">✔ Одобри работния</button> '
          : s.can_approve ? '<button class="btn-sm gr-ov-approve" onclick="grApproveAt(' + i + ')" title="Стъпка 2 от 2 — официалният график и присъствената за целия месец">✔ Одобри</button> '
          : trzWait(s) ? '<button class="btn-sm gr-ov-approve gr-ov-approve-wait" disabled title="чака одобрението на регионалния">✔ Одобри</button> ' : '') +
        (s.can_return ? '<button class="btn-sm gr-ov-return" onclick="grReturnAt(' + i + ')">↩ Върни…</button> ' : '');
      h += '<tr id="gr-ov-' + i + '">' + (canBulk ? '<td>' + (grOvCanAct(s) ? '<input type="checkbox" class="gr-ov-sel" data-i="' + i + '" onchange="grOvSelCount()">' : '') + '</td>' : '') +
        '<td><b>' + escVal(s.store) + '</b><div style="color:#94a3b8;font-size:11px;">' + escVal(s.company || '') + '</div></td><td>' + st + '</td>' +
        '<td class="gr-ov-when" style="font-size:12px;">' + when + '</td>' + '<td class="gr-ov-staff">' + (+s.staff || 0) + '</td><td class="gr-ov-active">' + (typeof s.active === 'number' ? s.active : '<span style="color:#94a3b8;">—</span>') + '</td>' + '<td>' + off + '</td>' +
        '<td class="gr-ov-ch" style="font-size:12px;">' + (filed(s) && typeof s.changes === 'number' ? s.changes + (s.changes ? ' · <span style="color:' + (s.changes_open ? '#dc2626' : '#16a34a') + ';">неотразени ' + (s.changes_open || 0) + '</span>' : '') : '<span style="color:#94a3b8;">—</span>') + '</td>' +
        '<td class="gr-ov-docs" data-store="' + escAttrVal(s.store) + '" data-i="' + i + '" style="font-size:12px;">' + grOvDocsHtml(s.store, i) + '</td>' +
        '<td class="gr-ov-comment" style="font-size:12px;max-width:260px;white-space:pre-wrap;">' + (returned(s) ? escVal(s.reopened.comment) : '') + '</td>' +
        '<td style="white-space:nowrap;">' + acts + (trz && !filed(s) ? '' : '<button class="btn-sm gr-ov-open" onclick="grOpenStoreAt(' + i + ')">Отвори →</button>') + '</td></tr>';
    });
    h += '</tbody></table></div>';
  }
  if(grOverview.no_company && grOverview.no_company.length){
    h += '<div id="gr-ov-nocomp" style="color:#94a3b8;font-size:12px;margin-top:8px;">Без дружество (не са в обзора): ' + escVal(grOverview.no_company.join(', ')) + ' — Администрация.</div>';
  }
  return h + '</div>';
}

/* ─── Пакет 1, т.1: „📦 Свали всички одобрени“ (ТРЗ, admin, преглед) ─────────────────
   За всеки одобрен обект: графикът и промените му, Excel за ТРЗ и присъствената със СЪЩИТЕ функции
   като бутоните на обекта (grExportModel / grPresenceModel → grBuild*Workbook). Обектите се теглят
   един по един; състоянието на екрана се пази и се връща накрая. Обект с грешка в данните не спира
   другите — изброява се. JSZip — от cdnjs, само при натискане. Всеки обект — ред в одита. */
var GR_JSZIP_SRC = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
function grCanZip(){ return !!grMe && (grMe.kind === 'trz' || grMe.kind === 'admin' || grMe.kind === 'view'); }
function grWithJSZip(){
  if(window.JSZip) return Promise.resolve(window.JSZip);
  return new Promise(function(res, rej){
    var sc = document.createElement('script');
    sc.src = GR_JSZIP_SRC;
    sc.onload = function(){ window.JSZip ? res(window.JSZip) : rej(new Error('JSZip не се зареди')); };
    sc.onerror = function(){ rej(new Error('JSZip не се зареди')); };
    document.head.appendChild(sc);
  });
}
function grFileSafe(s){ return String(s || '').replace(/[\\/:*?"<>|\s]+/g, '_'); }
var GR_CTX_KEYS = ['grStore', 'grData', 'grRows', 'grRowsNew', 'grCalc', 'grPrev', 'grChanges', 'grChNames', 'grChTripStores', 'grSaved', 'grVer', 'grConf', 'grDirty', 'grVisible', 'grOrder', 'grOrderAll'];
function grCtxSave(){ var o = {}; GR_CTX_KEYS.forEach(function(k){ o[k] = window[k]; }); return o; }
function grCtxRestore(o){ GR_CTX_KEYS.forEach(function(k){ window[k] = o[k]; }); }
/* Един обект в текущия контекст (без рисуване): load_month → предишният месец → промените → сметките. */
function grCtxLoad(store){
  grStore = store; grData = null; grRows = {}; grRowsNew = null; grChanges = null; grPrev = null;
  return grApi('load_month', { store: store, month: grMonth, prev: true }).then(function(res){
    if(!res.ok) throw new Error(grErrText(res));
    grData = grDataPrep(res.data); grRows = {}; grSaved = {}; grVer = {}; grConf = {}; grDirty = {};
    (grData.rows || []).forEach(function(r){ grRows[r.staff_id] = { letters: (r.letters || []).slice(), locked: r.locked || {} }; grSaved[r.staff_id] = 1; });
    return grLoadPrev(grLoadSeq, res.data);
  }).then(function(){ return grChLoad(); }).then(function(){ grRecalc(); });
}
function grZipApproved(){
  if(!grOverview || !grCanZip()) return;
  var list = (grOverview.stores || []).filter(function(s){ return s.status === 'approved'; });
  if(!list.length){ toast('Няма одобрени графици за ' + grMonthLabel(grMonth) + '.', '#dc2626'); return; }
  var prog = document.getElementById('gr-ov-progress'), btnZ = document.getElementById('gr-ov-zip');
  var say = function(t){ if(prog){ prog.style.display = t ? '' : 'none'; prog.textContent = t; } };
  if(btnZ) btnZ.disabled = true;
  var saved = grCtxSave(), ym = grMonth, skipped = [], files = 0;
  return Promise.all([grWithJSZip(), grWithExcelJS()]).then(function(L){
    var zip = new L[0](), X = L[1];
    var chain = Promise.resolve();
    list.forEach(function(s, i){
      chain = chain.then(function(){
        say('📦 ' + (i + 1) + ' от ' + list.length + ': ' + s.store + '…');
        return grCtxLoad(s.store).then(function(){
          var m = grExportModel(), pm = grPresenceModel(), bad = [];
          if(!m) throw new Error('няма данни');
          if(m.blocking.length) bad.push('Excel за ТРЗ: ' + m.blocking.slice(0, 2).join('; '));
          /* Д2: нашите, официално в обект, който не е одобрен — не са в нито един файл от пакета. */
          var oe = grOff() ? grOff().elsewhere || {} : {}, notIn = {};
          Object.keys(oe).forEach(function(id){ var w = oe[id]; if(!list.some(function(x){ return x.store === w; })) notIn[w] = (notIn[w] || 0) + 1; });
          Object.keys(notIn).sort().forEach(function(w){ bad.push(notIn[w] + (notIn[w] === 1 ? ' служител е' : ' служители са') + ' официално в „' + w + '“, който не е одобрен — не са в пакета'); });
          var pIss = pm ? (pm.missing || []).concat([].concat.apply([], pm.p.rows.map(function(r){ return r.issues.map(function(t){ return r.name + ' — ' + t; }); }))) : ['няма снимка'];
          if(pIss.length) bad.push('присъствена: ' + pIss.slice(0, 2).join('; '));
          var jobs = [];
          if(!m.blocking.length) jobs.push(grBuildTrzWorkbook(m, X).xlsx.writeBuffer().then(function(b){ zip.file('График_' + grFileSafe(s.store) + '_' + ym + '.xlsx', b); files++; }));
          if(pm && !pIss.length) jobs.push(grBuildPresenceWorkbook(pm, X).xlsx.writeBuffer().then(function(b){ zip.file('Присъствена_' + grFileSafe(s.store) + '_' + ym + '.xlsx', b); files++; }));
          if(bad.length) skipped.push(s.store + ' — ' + bad.join(' · '));
          return Promise.all(jobs).then(function(){ if(jobs.length) grApi('log', { what: 'export_zip', store: s.store, month: ym }); });
        }).catch(function(e){ skipped.push(s.store + ' — ' + (e && e.message ? e.message : e)); });
      });
    });
    return chain.then(function(){
      grCtxRestore(saved);
      if(!files){ say(''); toast('Нито един файл: ' + skipped.join(' | '), '#dc2626'); return; }
      if(skipped.length) zip.file('ПРОПУСНАТИ.txt', 'Пропуснати / непълни обекти:\r\n' + skipped.join('\r\n') + '\r\n');
      return zip.generateAsync({ type: 'blob' }).then(function(blob){
        var name = 'Графици_одобрени_' + ym + '.zip';
        grDownloadBlob(blob, name);
        say(skipped.length ? '⚠ Пропуснати / непълни: ' + skipped.join(' | ') : '');
        toast('📦 ' + name + ' — ' + files + ' файла' + (skipped.length ? ', ' + skipped.length + ' с бележка' : ''), skipped.length ? '#f59e0b' : undefined);
      });
    });
  }).catch(function(e){ grCtxRestore(saved); say(''); toast('ZIP не се направи: ' + (e && e.message ? e.message : e), '#dc2626'); })
    .then(function(){ var b = document.getElementById('gr-ov-zip'); if(b) b.disabled = false; });
}
function grDownloadBlob(blob, name){
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); a.parentNode && a.parentNode.removeChild(a); }, 1000);
}

/* ─── Пакет 1, т.2: „📊 Обобщение (Excel)“ — от данните на „Обекти“ за месеца ─────── */
var GR_ST_TXT = { approved: 'Одобрен', approved_regional: 'Одобрен от регионалния — чака ТРЗ', submitted: 'Подаден — чака регионалния', draft: 'Чернова' };
function grSummaryRows(){
  return ((grOverview && grOverview.stores) || []).map(function(s){
    var filed = grStFiled(s.status), ret = !!(s.reopened && s.reopened.comment);
    return [s.store, s.company || '', ret ? 'Върнат' : (GR_ST_TXT[s.status] || 'Не е започнат'),
      filed ? s.submitted_by_name || '' : '', filed ? grFmtAt(s.submitted_at) : '',
      filed ? s.regional_approved_by_name || '' : '', filed ? grFmtAt(s.regional_approved_at) : '',
      s.status === 'approved' ? s.approved_by_name || '' : '', s.status === 'approved' ? grFmtAt(s.approved_at) : '',
      typeof s.staff === 'number' ? s.staff : '', typeof s.active === 'number' ? s.active : '',
      filed && Array.isArray(s.off_norm) ? s.off_norm.length : '', filed && Array.isArray(s.off_norm) ? s.off_norm.join('\n') : '',
      filed && typeof s.changes === 'number' ? s.changes : '', filed && typeof s.changes_open === 'number' ? s.changes_open : '',
      ret ? s.reopened.comment : ''];
  });
}
var GR_SUMMARY_HEAD = ['Обект', 'Дружество', 'Статус', 'Подаден от', 'Подаден на', 'Одобрен от регионалния', 'Одобрен от регионалния на', 'Одобрен от', 'Одобрен на', 'Служители', 'Активни (без целия месец Б / НО / майчинство)', 'Извън нормата (брой)', 'Извън нормата', 'Промени', 'Неотразени в ТРЗ', 'Коментар при връщане'];
function grExportSummary(){
  if(!grOverview) return;
  var ym = grMonth, rows = grSummaryRows();
  return grWithExcelJS().then(function(X){
    var wb = new X.Workbook(), ws = wb.addWorksheet('Обобщение');
    /* Клетка по клетка (не addRow(масив)) — ExcelJS разпознава масива с instanceof, а това е крехко. */
    var put = function(n, vals, style){ var row = ws.getRow(n); vals.forEach(function(v, i){ row.getCell(i + 1).value = v; }); if(style) style(row); row.commit(); };
    put(1, ['Работен график — обобщение за ' + grMonthLabel(ym)], function(r){ r.font = { bold: true, size: 13 }; });
    put(3, GR_SUMMARY_HEAD, function(r){ r.font = { bold: true }; r.alignment = { wrapText: true, vertical: 'middle' }; });
    rows.forEach(function(v, i){ put(4 + i, v, function(r){ r.alignment = { wrapText: true, vertical: 'top' }; }); });
    [18, 30, 22, 20, 16, 20, 16, 20, 16, 11, 14, 12, 50, 9, 12, 40].forEach(function(w, i){ ws.getColumn(i + 1).width = w; });
    ws.views = [{ state: 'frozen', ySplit: 3 }];
    /* Печат (08.12.2026): A4 хоризонтално, една страница по ширина, заглавният ред — на всяка страница. */
    ws.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '3:3' };
    return wb.xlsx.writeBuffer().then(function(buf){
      var name = 'Обобщение_графици_' + ym + '.xlsx';
      grDownload(buf, name);
      grApi('log', { what: 'export_summary', month: ym });
      toast('📥 ' + name);
    });
  }).catch(function(e){ toast('Обобщението не се направи: ' + (e && e.message ? e.message : e), '#dc2626'); });
}

/* ─── „📤 Месечен отчет по хора (Excel)“ (Теодор, 07.12.2026; план одобрен 09.12) ─────────────────────
   Един файл за всички обекти за месеца — admin и ТРЗ. Ред = човек (при 2 договора — ред на договор);
   „официално на обект“ — към официалния обект. Подаден / одобрен: снимката + „Промени“ (присъствената —
   GrafikEngine.presence); чернова: буквите → GrafikEngine.computeMonth → същото, без „Промени“, със статус
   „ЧЕРНОВА“ и жълт ред. Данните — grafik-api report_people (одитът е там). ЕГН — след т.5; заплатата за месеца — 27.12.2026. */
function grCanPeopleReport(){ return !!grMe && (grMe.kind === 'admin' || grMe.kind === 'trz'); }
var GR_PEOPLE_ABS = [['Б', 'Б'], ['О', 'О'], ['Н', 'НО'], ['К', 'К'], ['М', 'Майч'], ['Д', 'Д'], ['А', 'А'], ['С', 'С']];
var GR_PEOPLE_HEAD = ['№', 'Дружество', 'Обект', 'Три имена', 'ЕГН', 'Длъжност по договор', 'Часове по договор', 'Статус на месеца', 'Норма (ч.)', 'Отработени (ч.)', 'Вътрешни по план (ч.)', 'Вътрешни реално (ч.)', 'Вътрешна цел (ч.)', 'Разлика (норма минус отсъствията)']
  .concat([].concat.apply([], GR_PEOPLE_ABS.map(function(a){ return [a[1] + ' дни', a[1] + ' ч.']; })))
  .concat(['К — в кой обект', 'Работа на празник (дни)', 'Работа на празник (ч.)', 'Заплата (нето, €)', 'Мин. заплата', 'Статус на заплатата', 'Бонус (нето, €)', 'Чакащи предложения (€)', 'Основание', 'Бележка']);
/* Дните на хората в обекта, както ги брои отчетът по хора (кодовете + „Промени“ + поправките на ТРЗ). Ползва се и от
   „📎 Документи“ (grDocsAbs) — едно изчисление, за да съвпадат бройките. st — обектът от report_people. */
function grPeoplePresence(st, ym){ return GrafikEngine.peoplePresence(st, ym); }
/* data — отговорът на report_people; връща { rows: [[...клетки]], draft: [булеви], counts }. Без DOM — тестваемо. */
function grPeopleModel(data, ym){
  var stores = (data && data.stores) || [], company = {}, out = [], egnOf = data && data.egn, salOf = (data && data.salary) || {}, bonOf = (data && data.bonus) || {};
  stores.forEach(function(st){ company[st.store] = st.company || ''; });
  stores.forEach(function(st){
    var q = grPeoplePresence(st, ym), setup = q.setup, P = GrafikEngine.prepare(setup), snapRows = q.snapRows, changes = q.changes, draft = q.draft, pr = q.pr, M = pr.month;
    var realD = GrafikEngine.realWorkDeltas(setup, ym, q.planRows, changes, st.pairs || [], draft || !!(st.snapshot && st.snapshot.hours_fill),
      draft ? null : { fixes: q.fixes, letters: st.letters || {}, was: st.work_was || [] });   // 24.12.2026: „Вътрешни реално“ − „Вътрешни по план“; 25.12: отсъствие / почивка от ТРЗ в ден без ред
    var part = {}; (st.staff || []).forEach(function(x){ if(x.pair_id) part[x.id] = +x.pair_part || 0; });   // 18.12.2026: двата договора — първият, после вторият (чернова; подаден — по реда на снимката)
    var trips = {};
    changes.forEach(function(c){ if(c.trip_store) (trips[c.staff_id] = trips[c.staff_id] || {})[c.trip_store] = 1; });
    var stTxt = st.status ? (GR_ST_TXT[st.status] || st.status) : 'Не е започнат';
    pr.rows.forEach(function(r, i){
      var sr = snapRows[i] || {}, hpd = r.hpd, cnt = { 'К': 0 }, kh = 0;
      // 30.12.2026: „К“ не е код в официалния — денят се познава по работния / „Промени“ (c.trip); часовете — по договора.
      r.cells.forEach(function(c){ if(typeof c.v === 'number' && c.trip){ cnt['К']++; kh += c.v; } });
      var off = sr.official_store && sr.official_store !== st.store ? sr.official_store : st.store;
      var absCells = [];
      GR_PEOPLE_ABS.forEach(function(a){
        var n = a[0] === 'К' ? cnt['К'] : (r[a[0]] || 0);
        absCells.push(n, a[0] === 'К' ? grNum(kh) : grNum(n * hpd));
      });
      var empty = !r.days && !(r['О'] || r['Б'] || r['Н'] || r['М']) && (+sr.norm || 0) > 0;
      var pt = GrafikEngine.officialTotals(P, M, sr.codes || [], hpd);   // 10.12.2026: часовете на плана — от кодовете (същата функция)
      var sal = salOf[sr.staff_id], bon = bonOf[sr.staff_id];
      var emp = GrafikEngine.empTxt(sr.emp, ym);                     // 29.12.2026: напуснал / назначен — дните извън датите не се броят
      var note = empty && !emp ? 'няма ред в графика / празен ред' : (typeof sr.diff === 'number' && Math.abs(pt.hours - (+sr.target || 0)) > 1e-9 && !GrafikEngine.underTol(pt.hours, +sr.target || 0) ? grOffHrs(pt.hours, pt.holHours) + ' вместо ' + grHrsTxt(sr.target) + ' ч.' + (emp ? '' : ' — ' + (sr.under_norm && pt.hours < (+sr.target || 0) ? 'под нормата по разрешение: ' + sr.under_norm : 'извън нормата')) : '');   // 16.12.2026: разрешено под нормата
      if(emp) note = note ? emp + '; ' + note : emp;
      if(sr.not_in_store_hours === true) note = note ? note + '; ' + GR_OUT_TXT : GR_OUT_TXT;   // 10.12.2026 — снимка отпреди: без ключа
      out.push({ sort: [company[off] || '', off, r.name], part: part[sr.staff_id] || 0, idx: out.length, draft: draft,
        cells: [0, company[off] || '', off, r.name, (egnOf && egnOf[sr.staff_id]) || '', r.title, hpd, draft ? 'ЧЕРНОВА' + (st.status ? '' : ' (не е започнат)') : stTxt,
          typeof sr.norm === 'number' ? sr.norm : '', grNum(r.hours),
          // „Вътрешни по план“ = вътрешните часове по буквите (снимката; чернова — intHours), после „реално“ и вътрешната цел.
          // Подаден преди 09.12 — снимката е без int_hours / int_target → празно, не старото internal (то е по кодовете).
          // 24.12.2026 (решение на Тенчо, заменя 22.12): две колони — планът без реалните часове; „реално“ — и отсъствията от
          // „Днес“ / „Промени“ (0 ч.; платеният отпуск „О“ — договорът, като планирания), и числата, и сменените букви, а в ден без ред — отсъствието / почивката от поправка на ТРЗ, 25.12.2026 (GrafikEngine.realWorkDeltas). Чернова — реално = план.
          typeof sr.int_hours === 'number' ? grNum(sr.int_hours) : '', typeof sr.int_hours === 'number' ? grNum(sr.int_hours + (realD[sr.staff_id] || 0)) : '', typeof sr.int_target === 'number' ? grNum(sr.int_target) : '', typeof r.realDiff === 'number' ? r.realDiff : '']
          .concat(absCells).concat([Object.keys(trips[sr.staff_id] || {}).join(', '), r.holDays, grNum(r.holHours), sal ? sal.amount : '', sal && sal.min_wage ? 'да' : '', sal ? (sal.status === 'proposal' ? 'предложение' : 'потвърдена') : '', bon && bon.sum ? bon.sum : '', bon && bon.pending ? bon.pending : '', bon ? bon.reason : '', note]) });   // работата на празник — от присъствената; част от „Отработени“ (10.12.2026), за плащането
    });
  });
  /* 27.12.2026: човек с бонус, когото го няма в подадения график (добавен след „Подай“) — отделен ред, иначе бонусът се губи. */
  ((data && data.bonus_extra) || []).forEach(function(x){
    var off = x.official_store || x.store, bon = bonOf[x.staff_id] || {}, sal = salOf[x.staff_id], cells = GR_PEOPLE_HEAD.map(function(){ return ''; });
    var put = function(k, val){ cells[GR_PEOPLE_HEAD.indexOf(k)] = val; };
    put('Дружество', company[off] || x.company || ''); put('Обект', off); put('Три имена', x.full_name); put('ЕГН', (egnOf && egnOf[x.staff_id]) || ''); put('Длъжност по договор', x.contract_title); put('Часове по договор', +x.hours_per_day || '');
    if(sal){ put('Заплата (нето, €)', sal.amount); put('Мин. заплата', sal.min_wage ? 'да' : ''); put('Статус на заплатата', sal.status === 'proposal' ? 'предложение' : 'потвърдена'); }
    put('Бонус (нето, €)', bon.sum || ''); put('Чакащи предложения (€)', bon.pending || ''); put('Основание', bon.reason || ''); put('Бележка', Object.prototype.hasOwnProperty.call(company, x.store) ? 'няма го в подадения график' : 'обектът не е в отчета (без дружество / правилник)');
    out.push({ sort: [cells[1], off, x.full_name], part: 0, idx: out.length, draft: false, cells: cells });
  });
  out.sort(function(a, b){ for(var i = 0; i < 3; i++){ var c = String(a.sort[i]).localeCompare(String(b.sort[i]), 'bg'); if(c) return c; } return a.part - b.part || a.idx - b.idx; });
  out.forEach(function(x, i){ x.cells[0] = i + 1; });
  return { rows: out.map(function(x){ return x.cells; }), draft: out.map(function(x){ return x.draft; }),
    counts: { stores: stores.length, filed: stores.filter(function(x){ return x.filed; }).length, people: out.length }, egn: egnOf === null ? null : egnOf ? Object.keys(egnOf).length : 0 };
}
/* ─── ЕГН и заплата — колони в „👥 Персонал“ (решения на Тенчо 24 и 27.12.2026; дотогава ЕГН беше отделен таб) ──
   ЕГН (т.5, 09.12.2026): въвеждат и виждат САМО admin и ТРЗ. На екрана — маска „••••••1234“ (сървърът не връща друго);
   пълното ЕГН — само в „📤 Месечен отчет по хора“. Шифрира и проверява grafik-api (egn.ts); тук grEgnValid е само за
   бързия отказ преди заявката. Импорт от Excel на ТРЗ: три имена + обект + ЕГН → преглед (кои съвпадат, кои не) →
   „💾 Запиши“. Въведеното се чисти от екрана веднага след заявката.
   ЗАПЛАТА (евро, нето): вижда я обектът с право на запис, регионалният му, ТРЗ и admin; сменя и потвърждава само admin;
   управителят / регионалният — предложение при „➕ Нов служител“. Правата решава grafik-api (salary_list / salary_set).
   Идва отделно от месеца — сумата я няма в grData, графика, Excel за ТРЗ и печата. Показва се валидната за ИЗБРАНИЯ месец
   (◀ ▶), бъдещата — под нея (решение на Тенчо 27.12.2026). */
function grCanEgn(){ return !!grMe && (grMe.kind === 'admin' || grMe.kind === 'trz'); }
function grCanSalary(){ return !!grMe && (grMe.kind === 'admin' || grMe.kind === 'trz' || ((grMe.kind === 'manager' || grMe.kind === 'regional') && grCanEditStaff())); }
function grStaffTrz(){ return !!grMe && grMe.kind === 'trz'; }
var grEgnEditId = '', grEgnImp = null;
/* Данните на колоните: { store, month, bon (bonus_list, bon.by — по id), bonErr, data (grData, за който са), list / sectors (само ТРЗ), egn, sal: по id, egnErr, salErr, listErr }. */
var grStX = null;
function grEgnValid(v){
  if(!/^[0-9]{10}$/.test(v)) return false;
  var d = v.split('').map(Number), y = d[0] * 10 + d[1], m = d[2] * 10 + d[3], day = d[4] * 10 + d[5];
  if(m > 40){ m -= 40; y += 2000; } else if(m > 20){ m -= 20; y += 1800; } else y += 1900;
  var dt = new Date(Date.UTC(y, m - 1, day));
  if(dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== day) return false;
  var W = [2, 4, 8, 5, 10, 9, 7, 3, 6], t = 0;
  for(var i = 0; i < 9; i++) t += d[i] * W[i];
  return (t % 11) % 10 === d[9];
}
/* Тегли каквото липсва за показания обект; след ново зареждане на месеца (grData) — наново. Един рендер, когато всичко дойде. */
function grStaffNeed(){
  if(grView !== 'staff' || !grStore || (!grStaffTrz() && (!grData || grLoading))) return Promise.resolve();
  if(grStX && grStX.store === grStore && grStX.month === grMonth && grStX.data === grData) return Promise.resolve();
  var was = grStX && grStX.store === grStore ? grStX : {}, same = was.month === grMonth;   // сумите са за месеца — на друг месец „⏳“, не старите
  var x = grStX = { store: grStore, month: grMonth, data: grData, list: was.list || null, sectors: was.sectors || [], egn: was.egn || null, sal: same && was.sal || null, year: same && was.year || '', bon: same && was.bon || null, sd: was.sd || null };
  return Promise.all([grStaffTrz() ? grStaffGet(x, 'staff_list', 'listErr', function(d){ x.list = d.staff || []; x.sectors = d.sectors || []; }) : null, grStaffEgn(x), grStaffSal(x), grStaffBon(x), grStaffSd(x)]).then(function(){ grStaffDraw(x); });
}
/* Само данните на показания обект и месец: докато новият се зарежда — „⏳“, не хората и сумите на стария. */
function grStaffX(){ return grStX && grStX.store === grStore && grStX.month === grMonth ? grStX : {}; }
function grStaffDraw(x){
  if(grStX !== x || grView !== 'staff' || grStore !== x.store || grMonth !== x.month) return;
  var e = document.getElementById('gr-egn-in'), id = grEgnEditId, val = e ? e.value : '';   // започнатото ЕГН не се губи от закъснял отговор
  grRender();
  var n = id && id === grEgnEditId ? document.getElementById('gr-egn-in') : null;
  if(e && n){ n.value = val; try{ n.focus(); }catch(err){} }
  grSdDraw();                                                    // отвореният „📎“ — със същите данни
}
function grStaffGet(x, action, errKey, put, byMonth){
  return grApi(action, byMonth ? { store: x.store, month: x.month } : { store: x.store }).then(function(res){
    x[errKey] = res.ok ? '' : (res.data && res.data.message) || grErrText(res);
    if(res.ok) put(res.data);
  });
}
function grStaffById2(l){ var o = {}; (l || []).forEach(function(s){ o[s.id] = s; }); return o; }
function grStaffEgn(x){ return grCanEgn() ? grStaffGet(x, 'egn_list', 'egnErr', function(d){ x.egn = grStaffById2(d.staff); }) : Promise.resolve(); }
function grStaffSal(x){ return grCanSalary() ? grStaffGet(x, 'salary_list', 'salErr', function(d){ x.sal = grStaffById2(d.staff); x.year = d.year || ''; }, true) : Promise.resolve(); }
function grStaffBon(x){ return grCanSalary() ? grStaffGet(x, 'bonus_list', 'bonErr', function(d){ x.bon = d; d.by = grStaffById2(d.staff); }, true) : Promise.resolve(); }
function grStaffSd(x){ return grCanDocs() ? grStaffGet(x, 'sdoc_list', 'sdErr', function(d){ x.sd = d.documents || []; }) : Promise.resolve(); }
function grEgnShow(){
  var x = grStX;
  grEgnEditId = '';
  return x ? grStaffEgn(x).then(function(){ grStaffDraw(x); }) : Promise.resolve();
}
function grSalShow(){ var x = grStX; return x ? grStaffSal(x).then(function(){ grStaffDraw(x); }) : Promise.resolve(); }
function grEgnTdHtml(id){
  var X = grStaffX(), x = X.egn && X.egn[id], td = '<td class="gr-st-egn" style="white-space:nowrap;">';
  if(!X.egn) return td + (X.egnErr ? '<span style="color:#dc2626;" title="' + escAttrVal(X.egnErr) + '">⚠</span>' : '<span style="color:#94a3b8;">⏳</span>') + '</td>';
  if(!x) return td + '<span style="color:#94a3b8;" title="Напуснал преди повече от 62 дни — ЕГН не се въвежда">—</span></td>';
  var val = x.egn_bad ? '<span style="color:#dc2626;" title="Шифърът не се отваря — въведи го наново">⚠ не се отваря</span>' : x.egn ? '<span class="gr-egn-mask" style="font-family:monospace;">' + escVal(x.egn) + '</span>' : '<span style="color:#94a3b8;">—</span>';
  id = escAttrVal(id);
  return td + (grEgnEditId === x.id
    ? '<input id="gr-egn-in" type="text" inputmode="numeric" autocomplete="off" maxlength="14" placeholder="10 цифри; празно — изтрий" style="width:150px;" onkeydown="if(event.key===\'Enter\')grEgnSave(\'' + id + '\');if(event.key===\'Escape\')grEgnEdit(\'\')"> ' +
      '<button class="btn-sm" id="gr-egn-save" onclick="grEgnSave(\'' + id + '\')">💾</button> <button class="btn-sm" onclick="grEgnEdit(\'\')">✕</button>'
    : val + ' <button class="btn-sm gr-egn-edit" onclick="grEgnEdit(\'' + id + '\')" title="Въведи / смени ЕГН">✏️</button>') + '</td>';
}

/* ─── Заплата (нето, €) ─── */
var grSalFail = {}, grSalBusy = false;   // grSalFail: id → { amount, min_wage } — предложението не се е записало
function grEur(n){ var p = Number(n).toFixed(2).split('.'); return p[0].replace(/\B(?=(\d{3})+$)/g, ' ') + ',' + p[1]; }
/* „1 234,50“ / „1234.5“ → число; всичко друго (и 0) → null. */
function grSalParse(t){
  t = String(t || '').replace(/[\s\u00a0€]/g, '').replace(',', '.');
  return /^\d{1,8}(\.\d{1,2})?$/.test(t) && +t > 0 ? +t : null;
}
var GR_SAL_BAD = 'Заплатата е число над 0, с до 2 знака след запетаята.';
function grSalRowHtml(r, cls){
  var prop = r.status === 'proposal';
  return '<span class="' + cls + (prop ? ' gr-sal-prop' : '') + '" style="' + (prop ? 'background:#fef3c7;color:#92400e;border-radius:6px;padding:1px 6px;' : '') + '" title="' + escAttrVal('от ' + fmtDate(r.valid_from) + ' · ' + (prop ? 'предложи ' : 'записа ') + (r.set_by || '')) + '">' + escVal(grEur(r.amount)) + (prop ? ' · предложение' : '') + '</span>';
}
function grSalPending(s){ return s ? [s.current, s.next].filter(function(r){ return r && r.status === 'proposal'; })[0] || null : null; }
function grSalTdsHtml(id){
  var X = grStaffX(), s = X.sal && X.sal[id], c = s && s.current, n = s && s.next, dash = '<span style="color:#94a3b8;">—</span>', q = escAttrVal(id), adm = !!(grMe && grMe.can_admin), act = '';
  if(!X.sal){
    var w = X.salErr ? '<span class="gr-sal-err" style="color:#dc2626;" title="' + escAttrVal(X.salErr) + '">⚠</span>' : '<span style="color:#94a3b8;">⏳</span>';
    return '<td class="gr-st-sal">' + w + '</td><td class="gr-st-min">' + w + '</td><td class="gr-st-cor">' + w + '</td>';
  }
  if(grSalFail[id] && (adm || (s && s.can_propose))) act = ' <button class="btn-sm gr-sal-fail" style="background:#fee2e2;color:#b91c1c;" onclick="grSalOpen(\'' + q + '\')">⚠ заплатата не е записана — опитай пак</button>';
  else if(adm) act = ' <button class="btn-sm gr-sal-edit" onclick="grSalOpen(\'' + q + '\')" title="Нова заплата — от коя дата">✏️</button>' +
    (grSalPending(s) ? ' <button class="btn-sm gr-sal-ok" style="background:#16a34a;color:#fff;" onclick="grSalConfirm(\'' + q + '\')" title="Потвърди предложението">✔ Потвърди</button>' : '');
  else if(s && s.can_propose) act = ' <button class="btn-sm gr-sal-prop-btn" onclick="grSalOpen(\'' + q + '\')" title="Предложение за заплата — до 24 ч. след „➕ Нов служител“">＋ Предложи</button>';
  return '<td class="gr-st-sal" style="white-space:nowrap;">' + (c ? grSalRowHtml(c, 'gr-sal-cur') : dash) + act + (n ? '<div style="font-size:11px;color:#475569;margin-top:2px;">от ' + escVal(fmtDate(n.valid_from)) + ': ' + grSalRowHtml(n, 'gr-sal-next') + '</div>' : '') + '</td>' +
    '<td class="gr-st-min" style="text-align:center;">' + (c && c.min_wage ? '✓' : dash) + '</td>' +
    '<td class="gr-st-cor" style="white-space:nowrap;">' + (s && (s.history || []).length ? '<button class="btn-sm gr-sal-hist" onclick="grSalHistory(\'' + q + '\')" title="Историята на заплатата">' + (s.corrections ? s.corrections + ' през ' + escVal(X.year) : '0') + '</button>' : dash) + '</td>';
}
function grSalName(id){ var s = ((grStaffTrz() ? grStX && grStX.list : grData && grData.staff) || []).filter(function(x){ return x.id === id; })[0]; return s ? s.full_name || s.short_name || '' : ''; }
function grSalModal(idx, inner, style){
  var old = document.getElementById(idx);
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="' + idx + '"><div class="modal"' + (style ? ' style="' + style + '"' : '') + '>' + inner + '</div></div>');
}
function grSalHistory(id){
  var s = grStX && grStX.sal && grStX.sal[id];
  if(!s) return;
  grSalModal('gr-sal-hist-modal', '<h3>💶 Заплата — ' + escVal(grSalName(id)) + '</h3><div class="modal-sub" style="font-size:12px;">Евро, нето. Корекции през ' + escVal(grStX.year) + ': ' + (s.corrections || 0) + '.</div>' +
    '<div class="tbl-wrap"><table id="gr-sal-hist"><thead><tr><th>Сума</th><th>От дата</th><th>Мин. заплата</th><th>Статус</th><th>Кой</th><th>Кога</th><th>Бележка</th></tr></thead><tbody>' +
    (s.history || []).map(function(r){ return '<tr><td>' + escVal(grEur(r.amount)) + '</td><td>' + escVal(fmtDate(r.valid_from)) + '</td><td>' + (r.min_wage ? '✓' : '') + '</td><td>' + (r.status === 'proposal' ? 'предложение' : 'потвърдена') + '</td><td>' + escVal(r.set_by || '') + '</td><td>' + escVal(grFmtAt(r.set_at)) + '</td><td>' + escVal(r.note || '') + '</td></tr>'; }).join('') +
    '</tbody></table></div><div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-sal-hist-modal\')">Затвори</button></div>');
}
/* Действащата ДНЕС заплата — за попълването на „✏️“: „от дата“ е след днешния месец, а на екрана може да е стар (◀) и сумата
   му да е отпреди корекция. history е от най-новата „от дата“; предложение отпада при потвърден ред от същата или по-ранна дата. */
function grSalNow(s){
  var l = (s.history || []).filter(function(r){ return String(r.valid_from).slice(0, 7) <= today().slice(0, 7); });
  return l.filter(function(r){ return r.status === 'confirmed' || !l.some(function(c){ return c.status === 'confirmed' && c.valid_from <= r.valid_from; }); })[0] || null;
}
/* Admin — нова сума; управителят / регионалният — само повторен опит за предложението (сървърът проверява същото). */
function grSalOpen(id){
  var s = grStX && grStX.sal && grStX.sal[id], adm = !!(grMe && grMe.can_admin);
  if(!s || !(adm || s.can_propose)) return;
  var f = grSalFail[id], c = f || grSalNow(s) || s.current || s.next || {}, st = grStaffById(id) || {};
  var from = f && st.hired_on ? st.hired_on : f ? today().slice(0, 8) + '01' : grShiftMonth(today().slice(0, 7), 1) + '-01';
  grSalModal('gr-sal-modal', '<h3>💶 ' + (adm ? 'Заплата' : 'Предложение за заплата') + ' — ' + escVal(grSalName(id)) + '</h3>' +
    '<label style="display:block;margin:6px 0;font-size:13px;">Сума (нето, €) *<br><input id="gr-sal-amount" type="text" inputmode="decimal" autocomplete="off" style="width:100%;" value="' + (c.amount ? escAttrVal(grEur(c.amount)) : '') + '"></label>' +
    (adm ? '<label style="display:block;margin:6px 0;font-size:13px;">От дата *<br><input id="gr-sal-from" type="date" style="width:100%;" value="' + escAttrVal(from) + '"></label>' : '') +
    '<label style="display:flex;gap:6px;align-items:center;margin:6px 0;font-size:13px;"><input type="checkbox" id="gr-sal-min"' + (c.min_wage ? ' checked' : '') + '> Мин. заплата</label>' +
    '<label style="display:block;margin:6px 0;font-size:13px;">Бележка<br><input id="gr-sal-note" type="text" maxlength="500" style="width:100%;"></label>' +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-sal-modal\')">Откажи</button><button class="btn btn-green" id="gr-sal-save" onclick="grSalSave(\'' + escAttrVal(id) + '\')">Запиши</button></div>');
}
function grSalSave(id){
  var v = function(k){ var e = document.getElementById(k); return e ? String(e.value).trim() : ''; };
  var adm = !!(grMe && grMe.can_admin), a = grSalParse(v('gr-sal-amount')), m = document.getElementById('gr-sal-min');
  if(a === null){ toast(GR_SAL_BAD, '#dc2626'); return Promise.resolve(); }
  var p = { store: grStore, staff_id: id, amount: a, min_wage: !!(m && m.checked), note: v('gr-sal-note') || null };
  if(adm){ p.valid_from = v('gr-sal-from'); if(!p.valid_from){ toast('Избери от коя дата е заплатата.', '#dc2626'); return Promise.resolve(); } }
  return grSalSend(id, p, adm ? '💶 Заплатата е записана' : '💶 Предложението е записано');
}
function grSalConfirm(id){
  var r = grSalPending(grStX && grStX.sal && grStX.sal[id]);
  if(!r || !(grMe && grMe.can_admin)) return Promise.resolve();
  return grSalSend(id, { store: grStore, staff_id: id, amount: r.amount, min_wage: r.min_wage === true, valid_from: r.valid_from, note: r.note || null }, '✔ Заплатата е потвърдена');
}
/* Една заявка наведнъж: вторият клик, докато сървърът мълчи, би записал втори ред. */
function grSalSend(id, p, okTxt){
  if(grSalBusy) return Promise.resolve();
  grSalBusy = true;
  return grApi(grMe.can_admin ? 'salary_set' : 'salary_propose', p, function(){ grSalBusy = false; }).then(function(res){
    grSalBusy = false;
    if(!res.ok){ toast('Заплатата не е записана: ' + grErrText(res), '#dc2626'); return; }
    delete grSalFail[id];
    closeModal('gr-sal-modal');
    toast(okTxt);
    return grSalShow();
  });
}

/* ─── Бонуси за месеца (евро, нето; решения на Тенчо 24 и 27.12.2026) ──────────────────────────────
   Колона „Бонус · <месец>“ в „👥 Персонал“ за избрания месец: сборът на приетите и начислените, под него — чакащите в
   жълто; клик → списъкът. Предлагат управителят и регионалният (до срока — сървърът го казва: bon.open / bon.day), решава и
   начислява admin; ТРЗ само вижда. Сборовете ги смята grafik-api — тук само се показват. Никъде другаде освен отчета по хора. */
var grBonBusy = false;
var GR_BON_ST = { proposed: 'предложен', accepted: 'приет', rejected: 'отказан', withdrawn: 'оттеглен', granted: 'начислен' };
var GR_BON_COLOR = { proposed: '#92400e', accepted: '#166534', rejected: '#b91c1c', withdrawn: '#64748b', granted: '#166534' };
function grBonHead(){ return 'Бонус · ' + GR_MONTHS[+grMonth.slice(5, 7) - 1]; }
function grBonLate(B){ return 'срокът е до ' + B.day + '-то'; }
function grBonBtns(b, B){
  var q = escAttrVal(b.id), h = '';
  if(B.can_decide && b.status === 'proposed') h += ' <button class="btn-sm gr-bon-ok" style="background:#16a34a;color:#fff;" onclick="grBonAccept(\'' + q + '\')">✔ Приеми</button>';
  if(B.can_decide && (b.status === 'proposed' || b.status === 'accepted' || b.status === 'granted')) h += ' <button class="btn-sm gr-bon-no" onclick="grBonRejectOpen(\'' + q + '\')"' + (b.status === 'proposed' ? '' : ' title="Отказва вече решен бонус — после начисли верния"') + '>✕ Откажи</button>';
  if(b.can_withdraw) h += ' <button class="btn-sm gr-bon-back" onclick="grBonWithdraw(\'' + q + '\')">↩ Оттегли</button>';
  return h;
}
function grBonTdHtml(id){
  var X = grStaffX(), B = X.bon, s = B && B.by[id], q = escAttrVal(id), td = '<td class="gr-st-bon" style="white-space:nowrap;">', dash = '<span style="color:#94a3b8;">—</span>';
  if(!B) return td + (X.bonErr ? '<span class="gr-bon-err" style="color:#dc2626;" title="' + escAttrVal(X.bonErr) + '">⚠</span>' : '<span style="color:#94a3b8;">⏳</span>') + '</td>';
  if(!s) return td + dash + '</td>';
  var off = s.items.filter(function(b){ return b.status === 'rejected'; }).length;
  var h = !s.items.length ? dash : '<button class="btn-sm gr-bon-sum" onclick="grBonList(\'' + q + '\')" title="Бонусите за месеца">' + (s.sum ? escVal(grEur(s.sum)) : '—') + (off ? ' <span style="color:#b91c1c;">(отказани: ' + off + ')</span>' : '') + '</button>';
  if(s.in_month && !B.future){
    if(B.can_decide) h += ' <button class="btn-sm gr-bon-add" onclick="grBonOpen(\'' + q + '\')" title="Начисли бонус без предложение">💰 Начисли</button>';
    else if(B.can_propose) h += B.open ? ' <button class="btn-sm gr-bon-add" onclick="grBonOpen(\'' + q + '\')" title="Предложи бонус — до ' + B.day + '-то число на следващия месец">💰 Бонус</button>'
      : ' <button class="btn-sm gr-bon-add" disabled style="color:#94a3b8;background:#f1f5f9;cursor:not-allowed;">💰 Бонус — ' + escVal(grBonLate(B)) + '</button>';
  }
  s.items.forEach(function(b){
    if(b.status !== 'proposed') return;
    h += '<div style="margin-top:3px;"><span class="gr-bon-wait" style="background:#fef3c7;color:#92400e;border-radius:6px;padding:1px 6px;" title="' + escAttrVal(b.reason + ' · предложи ' + (b.proposed_by || '')) + '">чака: ' + escVal(grEur(b.amount)) + '</span>' + (B.can_decide ? grBonBtns(b, B) : '') + '</div>';
  });
  return td + h + '</td>';
}
/* Бонус по номер + човекът му — от заредения списък. */
function grBonFind(bid){
  var out = null;
  (((grStaffX().bon || {}).staff) || []).forEach(function(s){ s.items.forEach(function(b){ if(b.id === bid) out = { staff: s, b: b }; }); });
  return out;
}
/* Прозорецът е по-широк от другите; бутоните се пренасят, а колоната им стои вдясно и при скрол (телефон). */
function grBonList(id){
  var X = grStaffX(), B = X.bon, s = B && B.by[id];
  if(!s) return;
  var who = function(b){ var t = []; if(b.proposed_by) t.push('предложи ' + b.proposed_by + ', ' + grFmtAt(b.proposed_at)); if(b.decided_by) t.push((b.status === 'withdrawn' ? 'оттегли ' : b.status === 'granted' ? 'начисли ' : b.status === 'accepted' ? 'прие ' : 'отказа ') + b.decided_by + ', ' + grFmtAt(b.decided_at)); return t; };
  grSalModal('gr-bon-list-modal', '<h3>💰 Бонус — ' + escVal(grSalName(id)) + ', ' + escVal(grMonthLabel(X.month)) + '</h3><div class="modal-sub" style="font-size:12px;">Евро, нето. Приети и начислени: ' + escVal(grEur(s.sum)) + (s.pending ? '; чакат: ' + escVal(grEur(s.pending)) : '') + '.</div>' +
    '<div class="tbl-wrap"><table id="gr-bon-list" data-staff="' + escAttrVal(id) + '"><thead><tr><th>Сума</th><th>Основание</th><th>Статус</th><th>Кой и кога</th><th>Причина за отказ</th><th></th></tr></thead><tbody>' +
    s.items.map(function(b){ return '<tr><td>' + escVal(grEur(b.amount)) + '</td><td>' + escVal(b.reason) + '</td><td style="color:' + GR_BON_COLOR[b.status] + ';">' + GR_BON_ST[b.status] + '</td><td>' + who(b).map(escVal).join('<br>') + '</td><td>' + escVal(b.decide_note || '') + '</td><td class="gr-bon-act" style="position:sticky;right:0;background:#fff;"><div style="display:flex;flex-wrap:wrap;gap:4px;white-space:nowrap;">' + grBonBtns(b, B) + '</div></td></tr>'; }).join('') +
    '</tbody></table></div><div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-bon-list-modal\')">Затвори</button></div>', 'width:760px;');
}
function grBonOpen(id){
  var X = grStaffX(), B = X.bon, s = B && B.by[id];
  if(!s || !(B.can_decide || (B.can_propose && B.open))) return;
  grSalModal('gr-bon-modal', '<h3>💰 ' + (B.can_decide ? 'Начисли бонус' : 'Предложение за бонус') + ' — ' + escVal(grSalName(id)) + '</h3><div class="modal-sub" style="font-size:12px;">За ' + escVal(grMonthLabel(X.month)) + '</div>' +
    '<label style="display:block;margin:6px 0;font-size:13px;">Сума (нето, €) *<br><input id="gr-bon-amount" type="text" inputmode="decimal" autocomplete="off" style="width:100%;"></label>' +
    '<label style="display:block;margin:6px 0;font-size:13px;">Основание *<br><input id="gr-bon-reason" type="text" maxlength="500" style="width:100%;"></label>' +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-bon-modal\')">Затвори</button><button class="btn btn-green" id="gr-bon-save" onclick="grBonSave(\'' + escAttrVal(id) + '\', \'' + escAttrVal(X.month) + '\')">' + (B.can_decide ? 'Начисли' : 'Предложи') + '</button></div>');
}
/* Месецът е този, за който е отворен прозорецът — не grMonth в мига на клика. */
function grBonSave(id, ym){
  var a = grSalParse((document.getElementById('gr-bon-amount') || {}).value), t = String((document.getElementById('gr-bon-reason') || {}).value || '').trim(), adm = !!(grMe && grMe.can_admin);
  if(a === null){ toast('Бонусът е число над 0, с до 2 знака след запетаята.', '#dc2626'); return Promise.resolve(); }
  if(!t){ toast('Напиши основанието за бонуса.', '#dc2626'); return Promise.resolve(); }
  return grBonSend(adm ? 'bonus_grant' : 'bonus_propose', { staff_id: id, month: ym, amount: a, reason: t }, adm ? '💰 Бонусът е начислен' : '💰 Предложението е изпратено');
}
function grBonAccept(bid){ return grBonFind(bid) ? grBonSend('bonus_decide', { id: bid, decision: 'accept' }, '✔ Бонусът е приет') : Promise.resolve(); }
function grBonWithdraw(bid){ return grBonFind(bid) ? grBonSend('bonus_withdraw', { id: bid }, '↩ Предложението е оттеглено') : Promise.resolve(); }
function grBonRejectOpen(bid){
  var f = grBonFind(bid);
  if(!f) return;
  grSalModal('gr-bon-rej-modal', '<h3>✕ Откажи бонус — ' + escVal(grSalName(f.staff.id)) + '</h3><div class="modal-sub" style="font-size:12px;">' + escVal(grEur(f.b.amount)) + ' € · ' + escVal(f.b.reason) + (f.b.status === 'proposed' ? '' : ' · вече ' + GR_BON_ST[f.b.status] + ' — излиза от сбора, после начисли верния') + '</div>' +
    '<label style="display:block;margin:6px 0;font-size:13px;">Причина *<br><input id="gr-bon-note" type="text" maxlength="500" style="width:100%;"></label>' +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-bon-rej-modal\')">Затвори</button><button class="btn" id="gr-bon-rej" style="background:#dc2626;color:#fff;" onclick="grBonReject(\'' + escAttrVal(bid) + '\')">✕ Откажи бонуса</button></div>');
}
function grBonReject(bid){
  var t = String((document.getElementById('gr-bon-note') || {}).value || '').trim();
  if(!t){ toast('Напиши причината за отказа.', '#dc2626'); return Promise.resolve(); }
  return grBonSend('bonus_decide', { id: bid, decision: 'reject', note: t }, '✕ Бонусът е отказан');
}
/* Една заявка наведнъж. При 409 (друг го е решил междувременно) списъкът се тегли наново. */
function grBonSend(action, p, okTxt){
  if(grBonBusy) return Promise.resolve();
  grBonBusy = true;
  return grApi(action, p, function(){ grBonBusy = false; }).then(function(res){
    grBonBusy = false;
    if(!res.ok) toast('Не е записано: ' + grErrText(res), '#dc2626');
    else { closeModal('gr-bon-modal'); closeModal('gr-bon-rej-modal'); toast(okTxt); }
    return res.ok || res.status === 409 || res.status === 403 ? grBonShow() : null;
  });
}
function grBonShow(){
  var x = grStX;
  return x ? grStaffBon(x).then(function(){
    grStaffDraw(x);
    var m = document.getElementById('gr-bon-list-modal'), t = document.getElementById('gr-bon-list');
    if(m && t && m.classList.contains('open') && grStaffX() === x) grBonList(t.getAttribute('data-staff'));
  }) : Promise.resolve();
}
function grEgnEdit(id){
  grEgnEditId = id || ''; grRender();
  var el = document.getElementById('gr-egn-in'); if(el) el.focus();
}
function grEgnSave(id){
  var el = document.getElementById('gr-egn-in');
  var v = el ? String(el.value || '').replace(/[\s.\-]/g, '') : '';
  if(el) el.value = '';
  if(v && !grEgnValid(v)){ toast('ЕГН не е валидно — 10 цифри с вярна дата и контролна цифра.', '#dc2626'); return Promise.resolve(); }
  return grApi('egn_set', { store: grStore, staff_id: id, egn: v }).then(function(res){
    if(!res.ok){ toast((res.data && res.data.message) || grErrText(res), '#dc2626'); return; }
    toast(v ? '🔐 ЕГН записано' : '🔐 ЕГН изтрито');
    return grEgnShow();
  });
}
/* Импорт: първият лист; заглавният ред — в първите 10 реда (клетки с „ЕГН“, „име“, „обект“/„магазин“).
   Без колона „обект“ — справката на ОМЕКС (26.12.2026): „No. | Име… | Служебен н | ЕГН“, хората са с № в първата
   колона, а обектът е на свой ред, само в третата; дружество, „Складове“ и „Общо:“ прекъсват групата. */
function grEgnCell(v){
  if(v && typeof v === 'object'){
    if(v.richText) return v.richText.map(function(t){ return t.text; }).join('');
    if('result' in v) return v.result;
    if('text' in v) return v.text;
    return '';
  }
  return v === undefined || v === null ? '' : v;
}
function grEgnRowsFromAoa(aoa){
  var hr = -1, ci = {};
  for(var i = 0; i < Math.min(aoa.length, 10) && hr < 0; i++){
    var c = { n: -1, s: -1, e: -1 };
    (aoa[i] || []).forEach(function(v, j){
      var t = String(grEgnCell(v)).trim().toLowerCase();
      if(c.e < 0 && /^егн/.test(t)) c.e = j;
      else if(c.s < 0 && /(обект|магазин)/.test(t)) c.s = j;
      else if(c.n < 0 && /им/.test(t)) c.n = j;
    });
    if(c.n >= 0 && c.s >= 0 && c.e >= 0){ hr = i; ci = c; }
  }
  if(hr < 0) return grEgnRowsOmeks(aoa);
  var out = [];
  for(var k = hr + 1; k < aoa.length; k++){
    var r = aoa[k] || [], nm = String(grEgnCell(r[ci.n])).trim(), st = String(grEgnCell(r[ci.s])).trim(), eg = grEgnCell(r[ci.e]);
    if(!nm && !st && (eg === '' || eg === null)) continue;
    out.push({ line: k + 1, name: nm, store: st, egn: typeof eg === 'number' ? String(eg) : String(eg).trim() });
  }
  return out;
}
function grEgnRowsOmeks(aoa){
  var hr = -1, cn = -1, ce = -1, out = [], st = '';
  var tx = function(r, j){ return String(grEgnCell((r || [])[j])).trim(); };
  for(var i = 0; i < Math.min(aoa.length, 10) && hr < 0; i++){
    cn = ce = -1;
    for(var j = 1; j < (aoa[i] || []).length; j++){
      var t = tx(aoa[i], j).toLowerCase();
      if(ce < 0 && /^егн/.test(t)) ce = j; else if(cn < 0 && /^им/.test(t)) cn = j;
    }
    if(cn >= 0 && ce >= 0 && /^(no|№)/i.test(tx(aoa[i], 0))) hr = i;
  }
  if(hr < 0) return null;
  for(var k = hr + 1; k < aoa.length; k++){
    var r = aoa[k] || [], a = tx(r, 0), b = tx(r, 1), c = tx(r, 2);
    if(/^\d+\.?$/.test(a)) out.push({ line: k + 1, name: tx(r, cn), store: st, egn: tx(r, ce) });
    else if(a || b || c) st = !a && !b ? c : '';
  }
  return out;
}
function grEgnFile(input){
  var f = input && input.files && input.files[0];
  if(!f) return Promise.resolve();
  input.value = '';
  return grWithExcelJS().then(function(X){
    return (f.arrayBuffer ? f.arrayBuffer() : new Promise(function(ok, no){ var rd = new FileReader(); rd.onload = function(e){ ok(e.target.result); }; rd.onerror = no; rd.readAsArrayBuffer(f); })).then(function(buf){
      var wb = new X.Workbook();
      return wb.xlsx.load(buf).then(function(){
        var ws = wb.worksheets[0], aoa = [];
        if(ws) ws.eachRow({ includeEmpty: true }, function(row, n){ aoa[n - 1] = row.values.slice(1); });
        return grEgnImportRows(grEgnRowsFromAoa(aoa));
      });
    });
  }).catch(function(e){ toast('Файлът не се прочете: ' + (e && e.message ? e.message : e), '#dc2626'); });
}
function grEgnImportRows(rows){
  if(!rows){ toast('Не намирам колоните „Три имена“, „Обект“ и „ЕГН“ в първите 10 реда, а файлът не е и справката на ОМЕКС с ЕГН.', '#dc2626'); return Promise.resolve(); }
  if(!rows.length){ toast('Във файла няма редове под заглавния.', '#dc2626'); return Promise.resolve(); }
  var send = rows.map(function(r){ return { name: r.name, store: r.store, egn: r.egn }; });
  return grApi('egn_import', { rows: send }).then(function(res){
    if(!res.ok){ toast((res.data && res.data.message) || grErrText(res), '#dc2626'); return; }
    grEgnImp = { rows: rows, res: res.data };
    grRender();
  });
}
var GR_EGN_IMP_TXT = { 'new': 'ново', change: 'смяна', same: 'без промяна', no_match: 'няма такъв човек в обекта', ambiguous: 'двама със същите три имена в обекта', invalid_egn: 'невалидно ЕГН', no_store: 'няма такъв обект', duplicate: 'човекът е вече по-горе във файла' };
function grEgnImpHtml(){
  var res = grEgnImp.res, c = res.counts || {}, rows = grEgnImp.rows;
  var n = (c['new'] || 0) + (c.change || 0);
  var bad = (res.rows || []).filter(function(x){ return x.status !== 'new' && x.status !== 'change' && x.status !== 'same'; });
  var h = '<div id="gr-egn-imp" style="border:1px solid #cbd5e1;border-radius:8px;padding:10px;margin-bottom:10px;background:#f8fafc;">' +
    '<b>Преглед на импорта</b> — редове: ' + (res.rows || []).length + ' · нови: <b>' + (c['new'] || 0) + '</b> · смени: <b>' + (c.change || 0) + '</b> · без промяна: ' + (c.same || 0) + ' · не съвпадат: <b style="color:' + (bad.length ? '#dc2626' : '#16a34a') + ';">' + bad.length + '</b>';
  if(bad.length){
    h += '<table style="width:100%;border-collapse:collapse;font-size:12px;margin-top:6px;"><thead><tr><th>Ред</th><th style="text-align:left;">Три имена</th><th style="text-align:left;">Обект</th><th style="text-align:left;">Защо</th></tr></thead><tbody>' +
      bad.map(function(x){ var r = rows[x.i] || {}; return '<tr class="gr-egn-bad"><td style="text-align:center;">' + (r.line || x.i + 1) + '</td><td>' + escVal(r.name || '') + '</td><td>' + escVal(r.store || '') + '</td><td>' + escVal(GR_EGN_IMP_TXT[x.status] || x.status) + '</td></tr>'; }).join('') + '</tbody></table>';
  }
  h += '<div style="margin-top:8px;display:flex;gap:8px;">' + (n ? '<button class="btn-sm" id="gr-egn-apply" style="background:#16a34a;color:#fff;" onclick="grEgnApply()">💾 Запиши ' + n + ' (нови и смени)</button>' : '<span>Няма нищо за записване.</span>') +
    '<button class="btn-sm" onclick="grEgnImpCancel()">✕ Откажи</button></div></div>';
  return h;
}
function grEgnImpCancel(){ grEgnImp = null; grRender(); }
/* 15.12.2026: на живо записът на 259 ЕГН отне 34 сек. без знак на екрана и бутонът беше натиснат два пъти. Докато
   сървърът отговори — бутонът е заключен и пише „⏳ Записва…“; повторен клик — нищо; грешка — червен toast и бутонът
   се отключва със стария текст. */
var grEgnBusy = false;
function grEgnApply(){
  if(!grEgnImp || grEgnBusy) return Promise.resolve();
  grEgnBusy = true;
  var b = document.getElementById('gr-egn-apply'), txt = b ? b.textContent : '';
  if(b){ b.disabled = true; b.textContent = '⏳ Записва…'; }
  var unlock = function(){ grEgnBusy = false; var x = document.getElementById('gr-egn-apply'); if(x){ x.disabled = false; x.textContent = txt; } };
  var send = grEgnImp.rows.map(function(r){ return { name: r.name, store: r.store, egn: r.egn }; });
  return grApi('egn_import', { rows: send, apply: true }).then(function(res){
    if(!res.ok){ unlock(); toast((res.data && res.data.message) || grErrText(res), '#dc2626'); return; }
    grEgnBusy = false;
    grEgnImp = null;
    toast('🔐 Записани ' + res.data.written + ' ЕГН');
    return grEgnShow();
  }, function(e){ unlock(); toast('Не е записано: ' + ((e && e.message) || 'няма връзка'), '#dc2626'); });
}
function grExportPeople(){
  if(!grCanPeopleReport()) return;
  var ym = grMonth;
  toast('⏳ Отчетът по хора се събира…');
  return grApi('report_people', { month: ym }).then(function(res){
    if(!res.ok){ toast('Отчетът не се направи: ' + ((res.data && res.data.message) || 'грешка'), '#dc2626'); return; }
    var m = grPeopleModel(res.data, ym);
    return grWithExcelJS().then(function(X){
      var wb = new X.Workbook(), ws = wb.addWorksheet('Отчет по хора');
      var put = function(n, vals, style){ var row = ws.getRow(n); vals.forEach(function(v, i){ row.getCell(i + 1).value = v; }); if(style) style(row); row.commit(); };
      put(1, ['Месечен отчет по хора — ' + grMonthLabel(ym)], function(r){ r.font = { bold: true, size: 13 }; });
      put(2, ['Подадени и одобрени — снимката + „Промени“; ЧЕРНОВА (жълто) — изчислено от буквите, без „Промени“. Обекти: ' + m.counts.stores + ', подадени: ' + m.counts.filed + ', редове: ' + m.counts.people + '.' + (m.egn === null ? ' ЕГН: не е настроено (липсва ключът) — колоната е празна.' : '')], function(r){ r.font = { italic: true, size: 9 }; });
      put(3, GR_PEOPLE_HEAD, function(r){ r.font = { bold: true, size: 9 }; r.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' }; });
      m.rows.forEach(function(v, i){
        put(4 + i, v, function(r){
          r.font = { size: 9 }; r.alignment = { vertical: 'top', wrapText: true };
          if(m.draft[i]) r.eachCell({ includeEmpty: true }, function(c){ c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF3C7' } }; });
          r.getCell(GR_PEOPLE_HEAD.indexOf('ЕГН') + 1).numFmt = '@';   // текст — водещата нула остава
          ['Заплата (нето, €)', 'Бонус (нето, €)', 'Чакащи предложения (€)'].forEach(function(k){ r.getCell(GR_PEOPLE_HEAD.indexOf(k) + 1).numFmt = '#,##0.00'; });
        });
      });
      var W = [5, 26, 16, 28, 12, 20, 8, 13, 8, 10, 9, 9, 9, 12].concat(GR_PEOPLE_ABS.map(function(){ return [6, 6]; }).reduce(function(a, b){ return a.concat(b); }, [])).concat([16, 9, 9, 11, 9, 13, 11, 12, 30, 30]);
      W.forEach(function(w, i){ ws.getColumn(i + 1).width = w; });
      ws.views = [{ state: 'frozen', ySplit: 3, xSplit: 4 }];
      ws.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '3:3' };
      return wb.xlsx.writeBuffer().then(function(buf){
        var name = 'Отчет_по_хора_' + ym + '.xlsx';
        grDownload(buf, name);
        toast('📥 ' + name);
      });
    });
  }).catch(function(e){ toast('Отчетът не се направи: ' + (e && e.message ? e.message : e), '#dc2626'); });
}

function grPrevOf(mr, setup, ym, rows){
  var sn = mr && mr.snapshot;
  return { frozen: grStFiled(mr.status) && GrafikEngine.corrFrom(sn) ? GrafikEngine.frozenSnap(sn, 31) : null, setup: grSetupFor(setup, mr.status, grSnapRowsOf(mr)), ym: ym, rows: rows, snap: grSnapCodes(mr.status, mr), old_trz: grStFiled(mr.status) && !grTrzRows(grSnapRowsOf(mr)), old_days: grStFiled(mr.status) && !grDayRows(grSnapRowsOf(mr)) };
}
/* Предходният месец — само ако първата седмица (пон–нед) почва в него и месецът го има в
   базата. Нужен е за 56-те часа и за поредните дни през границата (ВТР чл. 19). Няма ли го
   (или няма достъп — ТРЗ виждат само подадени) — grPrev = null и седмицата е „непълна“.
   23.12.2026: месец, който почва в понеделник, го ползва само за ротацията на „П“ (shifts_only) — чл. 19 както досега. */
function grLoadPrev(seq, cur){
  grPrev = null;
  var first = GrafikEngine.monthInfo(grMonth, []);
  var mon = first.dow[0] === 1;
  var pym = grShiftMonth(grMonth, -1);
  /* grafik-api v11 (11.11.2026): предишният месец идва в отговора на load_month — без втора заявка.
     Няма ли ключа (сървър до v10) — както досега, отделно load_month. null — няма го / не е видим. */
  if(cur && Object.prototype.hasOwnProperty.call(cur, 'prev_month')){
    var pm = cur.prev_month;
    if(pm && pm.month_row){
      var pr = {};
      (pm.rows || []).forEach(function(r){ pr[r.staff_id] = { letters: r.letters || [], locked: r.locked || {} }; });
      grPrev = grPrevOf(pm.month_row, pm.setup, pym, pr);
      if(mon) grPrev.shifts_only = true;
    }
    return Promise.resolve();
  }
  if(mon) return Promise.resolve();
  return grApi('load_month', { store: grStore, month: pym }).then(function(res){
    if(seq !== grLoadSeq || !res.ok || !res.data || !res.data.month_row) return;
    var rows = {};
    (res.data.rows || []).forEach(function(r){ rows[r.staff_id] = { letters: r.letters || [], locked: r.locked || {} }; });
    grPrev = grPrevOf(res.data.month_row, res.data.setup, pym, rows);
  });
}

/* Етап В (24.11.2026): настройката (app_settings.grafik_leave_policy — JSON; липсва → числата от
   двигателя) и летните месеци ОТ ТАЗИ ГОДИНА ПРЕДИ отворения (load_month за всеки — ТРЗ получават
   подаденото, останалите — черновата; няма го → просто не се брои). Извън лятото — нищо не се тегли. */
function grLoadLeave(seq){
  var store = grStore, ym = grMonth;
  var polP = typeof sbGet === 'function'
    ? sbGet('app_settings', 'key=eq.grafik_leave_policy&select=value&limit=1', true).then(function(rows){
        var v = rows && rows[0] && rows[0].value; try { return v ? JSON.parse(v) : null; } catch(e){ return null; }
      }, function(){ return null; })
    : Promise.resolve(null);
  return polP.then(function(raw){
    var pol = GrafikEngine.leavePolicy(raw), m = +ym.slice(5, 7);
    var months = pol.summer_months.indexOf(m) < 0 ? [] : pol.summer_months.filter(function(x){ return x < m; })
      .sort(function(a, b){ return a - b; }).map(function(x){ return ym.slice(0, 4) + '-' + grPad(x); });
    return Promise.all(months.map(function(pym){
      return grApi('load_month', { store: store, month: pym }).then(function(res){ return { ym: pym, rows: res.ok && res.data ? res.data.rows || [] : [] }; });
    })).then(function(list){
      if(seq !== grLoadSeq) return;
      var before = {};
      list.forEach(function(x){ x.rows.forEach(function(r){ (before[r.staff_id] = before[r.staff_id] || []).push({ ym: x.ym, letters: r.letters || [] }); }); });
      grLeave = { policy: pol, before: before };
    });
  });
}

/* ─── Изчисляване ──────────────────────────────────────── */
/* Сметката на месеца от grRows, без екрана — за grRecalc и за пробата на „💡 Изравни“ (grEvenTrial). */
/* 25.12.2026: и в работния изглед официалните полета (кодовете в подсказките, „извън нормата (офиц.)“) са по подаденото; коригираният
   ден — с кода на новата си буква. Работните полета (часове, цел, предупреждения) — от буквите сега. */
function grOffAsFiled(calc, sub, was){
  var by = {};
  sub.rows.forEach(function(y){ by[y.staff.id] = y; });
  calc.rows.forEach(function(x){
    var y = by[x.staff.id], days = (was[x.staff.id] || []).map(function(c){ return c.day; }), other = function(d){ return days.indexOf(d.day || d) < 0; };
    if(!y || !days.length) return;
    x.codes = y.codes.map(function(c, i){ return other(i + 1) ? c : x.codes[i]; });
    ['changed', 'removed', 'added'].forEach(function(k){ x[k] = (y[k] || []).filter(other); });
    ['official', 'officialAll', 'holidayHours', 'holidayDays', 'target', 'diff', 'reachable', 'under_tol', 'under_norm', 'message'].forEach(function(k){ x[k] = y[k]; });
  });
}
function grCompute(){
  var staff = (grData.staff || []).slice().sort(function(a, b){
    return (a.sort_order || 0) - (b.sort_order || 0) || String(a.short_name).localeCompare(String(b.short_name), 'bg') ||
      (a.pair_id && a.pair_id === b.pair_id ? (+a.pair_part || 0) - (+b.pair_part || 0) : 0);   // 18.12.2026: двата договора — първият, после вторият (и в снимката)
  });
  /* 25.12.2026: официалният изглед на подаден месец — от буквите ПРИ ПОДАВАНЕТО (work_fixes.was): корекция в работния не мести
     и таблицата (Excel, присъствената и печатът са по снимката). */
  var was = {};
  if(grFiled()) (grData.work_fixes || []).forEach(function(c){ (was[c.staff_id] = was[c.staff_id] || []).push(c); });
  var inOf = function(sub){ return staff.map(function(s){
    var r = grRows[s.id] || { letters: [], locked: {} }, L = r.letters;
    if(sub && was[s.id]){ L = L.slice(); was[s.id].forEach(function(c){ while(L.length < c.day) L.push(''); L[c.day - 1] = c.was || ''; }); }
    return { staff: s, letters: L, locked: r.locked };
  }); };
  var co = grCorrOpts(staff), input = inOf(grOfficialOn()), opts = co || { noHoursFill: !grHoursFillOn(), oldTrz: !grTrzRulesOn(), oldDays: !grDayRulesOn(), snap: grSnapCodes(grData.status, grData.month_row) };
  var calc = GrafikEngine.computeMonth((co && co.setup) || grData.setup || {}, grMonth, input, grPrev, opts);
  if(!co && !grOfficialOn() && Object.keys(was).length) grOffAsFiled(calc, GrafikEngine.computeMonth(grData.setup || {}, grMonth, inOf(true), grPrev, opts), was);
  /* 22.12.2026 (реални часове, решение на Тенчо): промяна с число в „Промени“ / „Днес“ — само работните полета („Часове“,
     „До нормата“ в работния изглед); официалните (кодовете, Офиц., Цел, Excel за ТРЗ) остават по плана. */
  GrafikEngine.applyRealHours(grData.setup || {}, grMonth, input, grPrev, calc, grChanges);
  calc.rows.forEach(function(x){ var r = grRows[x.staff.id] || {}; x.intExc = grIntExcused(calc.month, x, x.pair ? x.pair.letters : r.letters, r.locked); });
  /* 11.12.2026: целият месец в майчинство — най-отдолу (редът на изчислението и снимката при „Подай“); майчинство само за
     част от месеца — на мястото си. От 18.12.2026 официалните изходи (👁, Excel за ТРЗ, печатът, присъствената) НЕ
     следват този ред — те са азбучни (grAlphaSort); той важи за „✎ Буквите“. */
  calc.rows = GrafikEngine.maternityLast(calc.rows, function(x){ return GrafikEngine.maternityWhole(calc.month, x.staff); });
  return calc;
}
function grRecalc(){
  if(!grData){ grCalc = null; grVisible = []; return; }
  grCorrSync();
  grCalc = grCompute();
  /* Етап В: отпуските по фирмената политика — отделно от x.warnings, за да не пипа снимката при
     „Подай“, присъствената и Excel. Само предупреждение, не спира „Подай“. */
  var pol = grLeave.policy || GrafikEngine.leavePolicy(null);
  grCalc.rows.forEach(function(x){
    var r = grRows[x.staff.id] || { letters: [] };
    x.leave = GrafikEngine.leaveWarnings(pol, grCalc.month, x.staff, r.letters || [], grLeave.before[x.staff.id] || []);
  });
  var cut = grCut();
  grCutOverlay(cut);   // 29.12.2026: напуснал / назначен — дните извън датите не се броят
  grFixOverlay(cut.own.fixes);   // 18.12.2026: поправките на ТРЗ — само подаден месец (официалният изглед)
  /* Групите по сектор са САМО на екрана: grCalc.rows остава по sort_order, затова снимката при
     „Подай“, Excel за ТРЗ и официалният печат не се променят (работният печат следва екрана). grVisible / grSel.r са по реда на екрана. */
  grOrder = grViewOrder();
  grVisible = grOrder.map(function(i){ return grCalc.rows[i].staff; });
  if(grSel.r >= grVisible.length) grSel.r = Math.max(0, grVisible.length - 1);
  if(grSel.d >= grCalc.month.days) grSel.d = grCalc.month.days - 1;
  // Котвата на избора — също (по-малко хора след „Персонал“ → иначе grVisible[r] е undefined).
  if(grAnc){ grAnc.r = Math.max(0, Math.min(grAnc.r, grVisible.length - 1)); grAnc.d = Math.min(grAnc.d, grCalc.month.days - 1); }
}

/* т.3: по сектори (по подразбиране) или плосък списък — изборът се помни в браузъра. */
function grGroupMode(){
  if(grGroupBy === null){
    var v = null;
    try { v = localStorage.getItem('gr-grid-group'); } catch(e){}
    grGroupBy = v === 'flat' ? 'flat' : 'sector';
  }
  return grGroupBy;
}
/* По реда на секторите на магазина; непознат сектор — след тях по име; „Без сектор“ — последен.
   Вътре в групата — както в данните (sort_order, после името). */
/* Пакет 1, т.5: сгънатите сектори (клик на заглавието на групата) — помнят се в браузъра по име на
   сектора (grToggleSector; grToggleGroup е бутонът „☰ Плосък списък“). Хората в сгъната група излизат от реда на екрана (grOrder / grVisible) — стрелките и изборът
   ги прескачат; заглавието на групата и „на смяна“ остават (grOrderAll, grGroupMembers — по всички). */
var grCollapsed = null;
var grOrderAll = [];
function grCollapsedSet(){
  if(grCollapsed === null){
    grCollapsed = {};
    try { (JSON.parse(localStorage.getItem('gr-grp-collapsed') || '[]') || []).forEach(function(n){ if(typeof n === 'string') grCollapsed[n] = 1; }); } catch(e){}
  }
  return grCollapsed;
}
function grIsCollapsed(sk){ return grGroupMode() === 'sector' && !!grCollapsedSet()[sk]; }
function grToggleSector(sk){
  var c = grCollapsedSet();
  if(c[sk]) delete c[sk]; else c[sk] = 1;
  try { localStorage.setItem('gr-grp-collapsed', JSON.stringify(Object.keys(c))); } catch(e){}
  grDrop = false; grEdit = ''; grAnc = null;
  grRecalc(); grRender();
}
function grViewOrder(){
  var all = grViewOrderAll();
  grOrderAll = all;
  if(grGroupMode() !== 'sector' || grOfficialOn()) return all;   // 18.12.2026: официалният — един азбучен списък
  return all.filter(function(i){ return !grIsCollapsed(grSector(grCalc.rows[i].staff)); });
}
/* Т.3 (02.12.2026): целият месец (дните на работа) в майчинство — извън мрежата, в блока
   „🍼 В майчинство (N)“ под нея (grMatBlockHtml); в снимката, печата и Excel за ТРЗ остава с „Майч“. */
function grMatFull(x){
  var M = grCalc.month, s = x.staff, n = 0;
  for(var d = 0; d < M.days; d++){
    if((s.hired_on && M.dates[d] < s.hired_on) || (s.left_on && M.dates[d] > s.left_on)) continue;
    if(!GrafikEngine.inMaternity(s, M.dates[d])) return false;
    if(((grRows[s.id] || {}).letters || [])[d]) return false;   // стара буква в периода — редът остава, за да се махне
    n++;
  }
  return n > 0;
}
function grMatPeriod(s){ return 'от ' + fmtDate(s.maternity_from) + (s.maternity_to ? ' до ' + fmtDate(s.maternity_to) : ' (без край)'); }
var grMatOpen = false;
function grMatToggle(){ grMatOpen = !grMatOpen; grRender(); }
function grMatBlockHtml(){
  if(grOfficialOn()) return '';                       // в официалния изглед редовете са в мрежата („Майч“)
  var list = grCalc.rows.filter(grMatFull);
  if(!list.length) return '';
  return '<div id="gr-maternity" style="margin:6px 0 0;font-size:12px;color:#475569;">' +
    '<span id="gr-maternity-toggle" onclick="grMatToggle()" style="cursor:pointer;font-weight:600;">' + (grMatOpen ? '▾' : '▸') + ' 🍼 В майчинство (' + list.length + ')</span>' +
    '<span style="color:#94a3b8;"> — целия месец; не се броят в нормата, „Подай“ и покритието</span>' +
    (grMatOpen ? '<ul id="gr-maternity-list" style="margin:4px 0 0 18px;">' + list.map(function(x){
      return '<li>' + escVal(x.staff.full_name || x.staff.short_name || '') + ' <span style="color:#94a3b8;">' + escVal(grMatPeriod(x.staff)) + '</span></li>';
    }).join('') + '</ul>' : '') + '</div>';
}
function grViewOrderAll(){
  var off = grOfficialOn();
  var idx = grCalc.rows.map(function(x, i){ return i; }).filter(function(i){ return (off || !grMatFull(grCalc.rows[i])) && (off || !grPairFollower(grCalc.rows[i])); });   // Станислава 07.12: в официалния — и майчинството (като снимката)
  if(off) return grAlphaSort(idx, function(i){ var s = grCalc.rows[i].staff; return s.full_name || s.short_name || ''; }, function(i){ return grCalc.rows[i].staff.id; });   // 18.12.2026: азбучен ред, без сектори
  if(grGroupMode() !== 'sector') return idx;
  var pos = {};
  grSectors().forEach(function(x, i){ pos[x.name] = i; });
  var key = function(i){ var k = grGroupKey(grCalc.rows[i]); return { k: k, p: k === GR_MAT_GROUP ? 2e9 : k === GR_NO_SECTOR ? 1e9 : (pos[k] === undefined ? 1e8 : pos[k]) }; };   // 11.12.2026: „Майчинство“ — най-отдолу
  return idx.sort(function(a, b){
    var x = key(a), y = key(b);
    return x.p - y.p || (x.p === 1e8 ? x.k.localeCompare(y.k, 'bg') : 0) || a - b;
  });
}
function grCalcRow(r){ return grCalc.rows[grOrder[r]]; }
function grToggleGroup(){
  if(!grCalc) return;
  var cur = grVisible[grSel.r], id = cur && cur.id;
  grCommitEdit();
  grGroupBy = grGroupMode() === 'sector' ? 'flat' : 'sector';
  try { localStorage.setItem('gr-grid-group', grGroupBy); } catch(e){}
  grAnc = null; grDrop = false;
  grRecalc();
  var r = grVisible.map(function(x){ return x.id; }).indexOf(id);
  if(r >= 0) grSel.r = r;                     // избраният човек остава избран
  grRender();
}
function grGroupMembers(sk){ return (grOrderAll.length ? grOrderAll : grOrder).filter(function(i){ return grGroupKey(grCalc.rows[i]) === sk; }); }
/* Етап А1 (24.11.2026, измерено на 1920×1080: 14 сектора = 28 служебни реда, 20 от 40 души на екрана):
   заглавието на групата и „на смяна“ са ЕДИН ред над хората — името (броят) вляво, хората на смяна по дни.
   Класовете остават и двата (gr-grp и gr-grp-cov): бързото обновяване подменя реда през grGroupCovHtml. */
function grGroupHeadHtml(sk){ return grGroupCovHtml(sk); }
/* „На смяна“ в групата — същото броене като картата „Покритие“ (работна буква). 0 → червено. */
function grGroupCovHtml(sk){
  var M = grCalc.month, c = new Array(M.days).fill(0);
  grGroupMembers(sk).forEach(function(i){
    if(!grInStoreHours(grCalc.rows[i].staff) || grPairFollower(grCalc.rows[i])) return;   // т.6; т.5 — човекът веднъж
    var L = (grRows[grCalc.rows[i].staff.id] || { letters: [] }).letters || [];
    for(var d = 0; d < M.days; d++) if(grOnShiftAt(grCalc.rows[i], L, d)) c[d]++;   // 11.12.2026: и числото
  });
  var col = grIsCollapsed(sk);
  var h = '<tr class="gr-grp gr-grp-cov' + (col ? ' gr-grp-closed' : '') + '" data-sector="' + escAttrVal(sk) + '"><td colspan="3" class="gr-stk gr-stk0 gr-stk-last" onclick="grToggleSector(this.parentNode.getAttribute(\'data-sector\'))" style="cursor:pointer;text-align:left;font-weight:700;background:#e2e8f0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" title="' + escAttrVal(sk + ' — на смяна по дни · клик: ' + (col ? 'разгъни' : 'сгъни')) + '">' +
    '<span class="gr-grp-tw" style="display:inline-block;width:12px;color:#475569;">' + (col ? '▸' : '▾') + '</span>' + escVal(sk) + ' <span style="font-weight:400;color:#64748b;">(' + grGroupMembers(sk).length + ')</span>' +
    (sk !== GR_NO_SECTOR && sk !== GR_MAT_GROUP && !grSectorTracked(sk) ? ' <span class="gr-notrack" style="font-weight:400;color:#94a3b8;font-size:10px;" title="Покритието не се следи — сменя се в 👥 Персонал">· не се следи</span>' : '') +
    ' <span class="gr-onshift-lbl" style="font-weight:400;color:#64748b;font-size:10px;">на смяна →</span></td>';
  /* „Без сектор“ — червено без рамката на колоната (не е сектор). Сектор, чието покритие не се следи
     (24.11.2026) — редът остава, но 0 не е червено (сиво, без gr-gcov0). */
  var real = sk !== GR_NO_SECTOR && sk !== GR_MAT_GROUP, quiet = sk === GR_MAT_GROUP || (real && !grSectorTracked(sk));   // 11.12.2026: „Майчинство“ не е сектор — без червено
  c.forEach(function(n){ h += '<td class="gr-gcov' + (n || quiet ? '' : ' gr-gcov0') + '" style="text-align:center;font-size:11px;' + (n ? 'color:#475569;background:#e2e8f0;' : quiet ? 'color:#94a3b8;background:#e2e8f0;' : 'background:#fecaca;color:#991b1b;font-weight:700;' + (real ? 'border-left:2px solid #dc2626;border-right:2px solid #dc2626;border-bottom:2px solid #dc2626;' : '')) + '">' + n + '</td>'; });
  return h + '<td colspan="' + grTailCols() + '" style="background:#e2e8f0;"></td></tr>';
}

/* ─── Рендер ───────────────────────────────────────────── */
function grTitle(){ return '<div class="pg-title">📆 Работен график <span style="font-size:12px;color:#f59e0b;font-weight:600;">· в разработка</span></div>'; }
function grToolbar(){
  var stores = grScopeStores(), trz = !!grMe && grMe.kind === 'trz';
  /* ТРЗ: в избора — само обектите с подаден график за месеца (от обзора); в „👥 Персонал“ — всички. */
  if(trz && grOverview && grView !== 'staff') stores = grTrzFiled().map(function(s){ return { name: s.store }; });
  var h = '<div class="card" id="gr-toolbar" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">';
  if(grView === 'overview') h += '<b>Всички обекти</b>';
  else if(grView === 'shifts') h += '<b>Смени и букви</b>';
  else if(stores.length > 1){
    h += '<select id="gr-store" onchange="grPickStore(this.value)">' + stores.map(function(s){
      return '<option value="' + escAttrVal(s.name) + '"' + (s.name === grStore ? ' selected' : '') + '>' + escVal(s.name) + '</option>';
    }).join('') + '</select>';
  } else h += '<b>' + escVal(grStore) + '</b>';
  if(grView !== 'shifts') h += '<button class="btn-sm" onclick="grGoMonth(-1)" title="Предходен месец">◀</button>' +
       '<b id="gr-month-label" style="min-width:150px;text-align:center;">' + escVal(grMonthLabel(grMonth)) + '</b>' +
       '<button class="btn-sm" onclick="grGoMonth(1)" title="Следващ месец">▶</button>';
  h += '<span style="flex:1"></span>';
  if(grCanOverview()) h += '<button class="filter-btn' + (grView === 'overview' ? ' active' : '') + '" onclick="grSetView(\'overview\')">🏬 Обекти</button>';
  h += '<button class="filter-btn' + (grView === 'att' ? ' active' : '') + '" id="gr-att-tab" onclick="grSetView(\'att\')">✅ Днес</button>';
  h += '<button class="filter-btn' + (grView === 'grid' ? ' active' : '') + '" onclick="grSetView(\'grid\')">📆 График</button>';
  h += '<button class="filter-btn' + (grView === 'changes' ? ' active' : '') + '" onclick="grSetView(\'changes\')">✎ Промени</button>';
  h += '<button class="filter-btn' + (grView === 'staff' ? ' active' : '') + '" onclick="grSetView(\'staff\')">👥 Персонал</button>';
  if(grCanShifts()) h += '<button class="filter-btn' + (grView === 'shifts' ? ' active' : '') + '" id="gr-shifts-tab" onclick="grSetView(\'shifts\')">🕐 Смени и букви</button>';
  if(grCanDocs()) h += '<button class="filter-btn' + (grView === 'docs' ? ' active' : '') + '" id="gr-docs-tab" onclick="grSetView(\'docs\')" title="Болнични и отпуски — документите към отсъствията за месеца">📎 Документи</button>';
  /* 03.12.2026: смяната на ПИН — за всеки с достъп до графика, не само в Администрация. */
  h += '<button class="btn-sm" id="gr-pin-btn" onclick="grPinChangeOpen()" title="Смени личния си ПИН за графика">🔑 Смени моя ПИН</button>';
  h += '</div>';
  return h;
}
/* Върнат в чернова (решение на Тенчо 20.11.2026): ТРЗ виждат последното подаване, обектът и офисът —
   черновата; и двамата с етикета кой и кога го е върнал (grafik-api load_month → reopened). */
function grReopenedHtml(ro, id){
  if(!ro) return '';
  return ' <span' + (id ? ' id="' + id + '"' : '') + ' class="gr-reopened" style="background:#ffedd5;color:#9a3412;border-radius:10px;padding:2px 10px;font-weight:600;font-size:12px;">↩ върнат за корекция' +
    (ro.by_name ? ' от ' + escVal(ro.by_name) : '') + (ro.at ? ' на ' + escVal(grFmtAt(ro.at)) : '') + '</span>';
}
function grStatusBadge(){
  if(!grData) return '';
  /* Върнат с коментар (етап Б) — само лентата с коментара над мрежата, без етикета до статуса (решение 24.11). */
  var ro = grData.reopened;
  return grStatusBadgeBase() + (ro && ro.comment ? '' : grReopenedHtml(ro, 'gr-reopened'));
}
function grStatusBadgeBase(){
  var m = grData.month_row || {}, ttl = escAttrVal(grStepsTitle({ status: grData.status, submitted_by_name: m.submitted_by_name, submitted_at: m.submitted_at,
    regional_approved_by_name: m.regional_approved_by_name, regional_approved_at: m.regional_approved_at, approved_by_name: m.approved_by_name, approved_at: m.approved_at }));
  if(grData.status === 'approved'){
    return '<span id="gr-status" class="gr-st-approved" title="' + ttl + '" style="background:#166534;color:#fff;border-radius:10px;padding:2px 10px;font-weight:600;">✔✔ Одобрен' +
      (m.approved_by_name ? ' от ' + escVal(m.approved_by_name) : '') + (m.approved_at ? ' · ' + escVal(fmtDate(String(m.approved_at).slice(0, 10))) : '') + '</span>' +
      (m.submitted_by_name ? ' <span style="color:#64748b;font-size:12px;">подаден от ' + escVal(m.submitted_by_name) + (m.submitted_at ? ' · ' + escVal(fmtDate(String(m.submitted_at).slice(0, 10))) : '') + '</span>' : '');
  }
  if(grData.status === 'approved_regional'){
    return '<span id="gr-status" class="gr-st-regional" title="' + ttl + '" style="background:#dbeafe;color:#1e3a8a;border-radius:10px;padding:2px 10px;font-weight:600;">✔ Одобрен от регионалния' +
      (m.regional_approved_by_name ? ' (' + escVal(m.regional_approved_by_name) + (m.regional_approved_at ? ' · ' + escVal(fmtDate(String(m.regional_approved_at).slice(0, 10))) : '') + ')' : '') + ' — чака ТРЗ</span>' +
      (m.submitted_by_name ? ' <span style="color:#64748b;font-size:12px;">подаден от ' + escVal(m.submitted_by_name) + (m.submitted_at ? ' · ' + escVal(fmtDate(String(m.submitted_at).slice(0, 10))) : '') + '</span>' : '');
  }
  if(grData.status === 'submitted'){
    return '<span id="gr-status" class="gr-st-submitted" title="' + ttl + '" style="background:#dcfce7;color:#166534;border-radius:10px;padding:2px 10px;font-weight:600;">✔ Подаден' +
      (m.submitted_by_name ? ' от ' + escVal(m.submitted_by_name) : '') + (m.submitted_at ? ' · ' + escVal(fmtDate(String(m.submitted_at).slice(0, 10))) : '') + ' — чака регионалния</span>';
  }
  return '<span id="gr-status" style="background:#fef3c7;color:#92400e;border-radius:10px;padding:2px 10px;font-weight:600;">✎ Чернова</span>';
}
/* Бързото обновяване (11.11.2026): при писане, избор, списък, дърпане и поставяне — само
   засегнатите редове, редовете „на смяна“, долният блок, предупрежденията и броячът. Целият
   модул (grRender) прерисуваше 395 KB HTML за всеки клавиш — 50–110 ms на 41 души. Резултатът
   е същият като при grRender (тестът го сверява). Няма ли мрежа на екрана — пълен рендер. */
function grUpdate(){
  var grid = document.getElementById('gr-grid');
  if(!grid){ grTouched = {}; return grRender(); }      // друг изглед / без данни — #gr-grid го няма
  var ctx = grRowCtx(), rows = {}, k, calc = false;
  for(k in grTouched){
    rows[k] = 1; calc = true;
    /* А5: смяна в сектора може да отвори / затвори червената колона на цялата група — прерисува се групата. */
    if(ctx.grp && grOrder[+k] !== undefined){
      var tsk = grSector(grCalc.rows[grOrder[+k]].staff);
      grOrder.forEach(function(ci, rr){ if(grSector(grCalc.rows[ci].staff) === tsk) rows[rr] = 1; });
    }
  }
  for(k = grPainted.r0; k <= grPainted.r1; k++) rows[k] = 1;
  for(k = ctx.rg.r0; k <= ctx.rg.r1; k++) rows[k] = 1;
  grTouched = {};
  grPainted = { r0: ctx.rg.r0, r1: ctx.rg.r1 };
  for(k in rows){
    var r = +k, ci = grOrder[r];
    if(ci === undefined) continue;
    var tr = document.getElementById('gr-row-' + grCalc.rows[ci].staff.id);
    if(tr) tr.outerHTML = grRowHtml(ci, r, ctx);
  }
  if(calc){
    Array.prototype.forEach.call(grid.querySelectorAll('tr.gr-grp-cov'), function(tr){ tr.outerHTML = grGroupCovHtml(tr.getAttribute('data-sector')); });
    Array.prototype.forEach.call(grid.querySelectorAll('th.gr-dh'), function(th, i){ th.outerHTML = grDayHead(i, ctx.gaps); });
    var ft = grid.querySelector('tbody.gr-foot');
    if(ft) ft.outerHTML = grFootHtml();
    var wb = document.getElementById('gr-warn-box');
    if(wb){
      var was = document.getElementById('gr-warnings'), open = was ? was.open : null;
      wb.innerHTML = grWarningsHtml();
      var now = document.getElementById('gr-warnings');
      if(now && open !== null) now.open = open;
    }
    var tb = document.getElementById('gr-trzabs-box');
    if(tb) tb.innerHTML = grTrzAbsHtml();
    var off = grOffCount(), oe = document.getElementById('gr-offnorm');
    if(oe){ oe.textContent = grOffText(off); oe.style.color = grColorOff(off); }
  }
  var ds = grDrop ? document.getElementById('gr-drop-sel') : null;
  if(ds){ try { ds.focus({ preventScroll: true }); } catch(e){ ds.focus(); } } else grFocusGrid();
}
/* ─── Етап А6 (24.11.2026): телефон — четимо разглеждане по ден или по човек, без редакция ───
   Под 768px мрежата (31 колони) не се чете; вместо нея — карти. Редакцията остава за компютъра.
   „По ден“: секторите по реда на магазина, хората със смяната (буква → код, час, часове);
   сектор без човек на смяна (и с „следи покритието“) — червен. „По човек“: дните на човека,
   „Часове“ и „До нормата“. Изборът (ден / човек / изглед) се помни в браузъра. */
var grMob = { mode: null, day: null, staff: null }, grMobWas = null;
function grIsMobile(){
  try { return !!(window.matchMedia && window.matchMedia('(max-width: 767px)').matches); } catch(e){ return false; }
}
function grMobMode(){
  if(!grMob.mode){ var v = null; try { v = localStorage.getItem('gr-mob-mode'); } catch(e){} grMob.mode = v === 'person' ? 'person' : 'day'; }
  return grMob.mode;
}
function grMobSetMode(m){ grMob.mode = m === 'person' ? 'person' : 'day'; try { localStorage.setItem('gr-mob-mode', grMob.mode); } catch(e){} grRender(); }
function grMobDayIdx(){
  var M = grCalc.month;
  if(grMob.day === null || grMob.day >= M.days){
    var t = new Date(), iso = t.getFullYear() + '-' + grPad(t.getMonth() + 1) + '-' + grPad(t.getDate()), i = M.dates.indexOf(iso);
    grMob.day = i >= 0 ? i : 0;
  }
  return grMob.day;
}
function grMobGoDay(n){ var M = grCalc.month; grMob.day = Math.max(0, Math.min(M.days - 1, grMobDayIdx() + n)); grRender(); }
function grMobPickDay(v){ grMob.day = +v; grRender(); }
function grMobPickStaff(v){ grMob.staff = v; grRender(); }
// Буквата / числото пред кода (10.12.2026: число с код — „8 ч.“; без код — нищо, текстът на грешката го носи).
function grIsTrip(L){ return !!L && GrafikEngine.isTrip({ extraWork: grExtraWork(grData && grData.setup) }, L); }
function grMobLetter(L, code){
  if(!L || (grOfficialOn() && grIsTrip(L))) return '';              // 30.12.2026: в официалния „К“ няма
  if(GrafikEngine.isHours(L)) return code ? '<b>' + escVal(L) + ' ч.</b> ' : '';
  return '<b>' + escVal(L) + '</b> ';
}
// Кодът на деня като текст: „Д1/З 08:00–17:00 · 8 ч.“; отсъствие — кодът и обяснението; празно — „почивка“.
function grMobCodeText(P, x, d, L){
  if(grEmpOut(x, d)) return '<span style="color:#94a3b8;">извън договора</span>';   // 29.12.2026: напуснал / назначен
  var code = x.codes[d] || (grOfficialOn() ? '' : grWorkCode(x, d));
  if(grAbsOffDay(x, d)) return '<span style="color:#94a3b8;">почивка</span>';   // 23.12.2026: отсъствие в почивен / празничен ден
  var fx = (x.fixed || []).filter(function(f){ return f.day === d + 1; })[0];   // 18.12.2026: поправка на ТРЗ
  if(fx) return '<span class="gr-fix-mark" style="color:#0f766e;" title="' + escAttrVal(grFixTip(fx, grFixSnapCode(x.staff.id, d + 1))) + '">✎</span> ' + (code ? grLegendCode(P, code, x.staff && x.staff.hours_per_day) : '<span style="color:#94a3b8;">почивка</span>');
  if(code === GrafikEngine.MATERNITY) return (grOfficialOn() ? '<b>М</b> ' : '') + '<span style="color:#94a3b8;">майчинство</span>';   // т.3
  if(!L && !code) return '<span style="color:#94a3b8;">почивка</span>';
  if(!code && (x.pairOut || [])[d]) return '<span style="color:#94a3b8;">извън договора</span>';   // 22.12.2026: денят е само на другия договор
  if((x.removed || []).indexOf(d + 1) >= 0) return '<span class="gr-rm-mark" style="color:#b45309;" title="' + escAttrVal(GR_REMOVED_OFF) + '">' + escVal(GR_REMOVED_WORK) + '</span>';   // правило 2, 11.12.2026
  if(GrafikEngine.isHours(L) && !code) return '<span style="color:#dc2626;">' + escVal(L) + ' ч. — няма смяна с толкова часа</span>';
  if(!code) return '<span style="color:#dc2626;">' + escVal(L) + ' — няма код</span>';
  return grLegendCode(P, code, x.staff && x.staff.hours_per_day);   // 17.12.2026: „К“ под 8 ч. — по договора
}
function grMobileHtml(){
  var M = grCalc.month, setup = grData.setup || {}, P = GrafikEngine.prepare(setup), mode = grMobMode();
  var h = '<div class="card" id="gr-mob" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">' + grStatusBadge() +
    '<span style="font-size:12px;color:#64748b;">📵 На телефона — само преглед; графикът се пише от компютър.</span>' + grCorrButtonsHtml(true) + grApproveButtonsHtml() + '</div>';
  h += grReturnBannerHtml() + grCorrHtml() + grFixPendHtml() + grFixAutoHtml() + grEmpBannerHtml();
  h += '<div class="card" style="display:flex;gap:6px;">' +
    '<button class="filter-btn' + (mode === 'day' ? ' active' : '') + '" id="gr-mob-day-btn" onclick="grMobSetMode(\'day\')">📅 По ден</button>' +
    '<button class="filter-btn' + (mode === 'person' ? ' active' : '') + '" id="gr-mob-person-btn" onclick="grMobSetMode(\'person\')">👤 По човек</button></div>';
  if(!grCalc.rows.length) return h + '<div class="card" style="color:#64748b;">Няма служители в графика за месеца.</div>';
  return h + (mode === 'person' ? grMobPersonHtml(P, M) : grMobDayHtml(P, M));
}
function grMobTrzHtml(ta){ return ta ? ' <span class="gr-trzabs-mark" style="color:' + GR_TRZABS_COLOR + ';font-size:12px;" title="' + escAttrVal(grTrzAbsTip(ta)) + '">◥ ТРЗ: ' + escVal(grTrzAbsName(ta)) + '</span>' : ''; }
function grMobDayHtml(P, M){
  var d = grMobDayIdx(), hol = M.holiday[d], gaps = grDayGaps()[d] || [];
  var opts = M.dates.map(function(s, i){ return '<option value="' + i + '"' + (i === d ? ' selected' : '') + '>' + escVal(grChDayLabel(i + 1)) + (M.holiday[i] ? ' · празник' : '') + (grBroOn(s) ? ' · старт брошура' : '') + '</option>'; }).join('');
  var h = '<div class="card" style="display:flex;gap:6px;align-items:center;">' +
    '<button class="btn-sm" onclick="grMobGoDay(-1)"' + (d === 0 ? ' disabled' : '') + '>◀</button>' +
    '<select id="gr-mob-day" onchange="grMobPickDay(this.value)" style="flex:1;font-size:15px;">' + opts + '</select>' +
    '<button class="btn-sm" onclick="grMobGoDay(1)"' + (d === M.days - 1 ? ' disabled' : '') + '>▶</button></div>';
  if(hol) h += '<div class="card" style="background:#fee2e2;color:#991b1b;">🎌 ' + escVal(hol) + '</div>';
  var bro = grBroOn(M.dates[d]);
  if(bro) h += '<div class="card gr-mob-bro" style="background:' + GR_BRO_FILL + ';color:#365314;">📰 Старт на брошура ' + escVal(bro) + ' — планирай повече хора</div>';
  var c = grCoverage(), tm = grTrzAbsMap();
  c.order.forEach(function(sk){
    var mem = grGroupMembers(sk);   // телефонът не сгъва — всички в сектора
    var on = c.sec[sk][d], bad = gaps.indexOf(sk) >= 0;
    h += '<div class="card gr-mob-sec" data-sector="' + escAttrVal(sk) + '" style="padding:8px 10px;' + (bad ? 'border-left:4px solid #dc2626;background:#fef2f2;' : '') + '">' +
      '<div style="display:flex;justify-content:space-between;font-weight:700;margin-bottom:4px;"><span>' + escVal(sk) + '</span>' +
      '<span class="gr-mob-on" style="font-weight:600;' + (bad ? 'color:#dc2626;' : 'color:#64748b;') + '">' + (bad ? 'няма човек' : 'на смяна ' + on) + '</span></div>';
    mem.forEach(function(i){
      var x = grCalc.rows[i], L = grEmpOut(x, d) ? '' : ((grRows[x.staff.id] || {}).letters || [])[d] || '';
      var ab = grMobAbs(x, d + 1);   // 17.12.2026: отсъствие от „Промени“ — реалната буква
      var work = !ab && grOnShift(L) && !GrafikEngine.inMaternity(x.staff, M.dates[d]);   // 11.12.2026: и числото
      h += '<div class="gr-mob-person" style="display:flex;justify-content:space-between;gap:8px;padding:3px 0;border-top:1px solid #f1f5f9;font-size:14px;' + (work ? '' : 'color:#94a3b8;') + '">' +
        '<span>' + escVal(x.staff.short_name || x.staff.full_name) + '</span><span style="text-align:right;">' + (ab ? grMobAbsHtml(ab, L) : (grAbsOffDay(x, d) ? '' : grMobLetter(L, x.codes[d])) + grMobCodeText(P, x, d, L)) + grMobTrzHtml(tm[x.staff.id + '|' + (d + 1)]) + '</span></div>';
    });
    h += '</div>';
  });
  return h;
}
function grMobPersonHtml(P, M){
  var list = (grOrderAll.length ? grOrderAll : grOrder).map(function(i){ return grCalc.rows[i]; });   // телефонът не сгъва
  if(!list.length) return '<div class="card" style="color:#64748b;">Няма служители на работа този месец' + (grCalc.rows.some(grMatFull) ? ' — всички са в майчинство' : '') + '.</div>';   // т.3
  if(!grMob.staff || !list.some(function(x){ return x.staff.id === grMob.staff; })) grMob.staff = list[0].staff.id;
  var x = list.filter(function(r){ return r.staff.id === grMob.staff; })[0], L = (grRows[x.staff.id] || {}).letters || [];
  var opts = list.map(function(r){ return '<option value="' + escAttrVal(r.staff.id) + '"' + (r.staff.id === grMob.staff ? ' selected' : '') + '>' + escVal((r.staff.short_name || r.staff.full_name) + ' · ' + grSector(r.staff)) + '</option>'; }).join('');
  var y = grRowSum(x), os = grOffShown(x);                   // 22.12.2026: 2 договора → сборът (работният изглед)
  var er = grEmptyRow(x), df = er ? -(grNormOf(y) || 0) : grDiffOf(y);
  var h = '<div class="card"><select id="gr-mob-staff" onchange="grMobPickStaff(this.value)" style="width:100%;font-size:15px;">' + opts + '</select>' +
    '<div style="display:flex;gap:16px;margin-top:8px;font-size:14px;">' + (grOfficialOn() ?   // 10.12.2026: в официалния — „Офиц.“, не работните часове
      '<span>Офиц.: <b id="gr-mob-off">' + escVal(grHrsTxt(os.hours)) + '</b>' + (os.hol ? ' <span class="gr-holh" style="color:#7c3aed;font-size:12px;">' + escVal(grHolNote(os.hol)) + '</span>' : '') + '</span>' :
      '<span>Часове: <b id="gr-mob-int">' + escVal(grHrsTxt(y.internal)) + '</b></span>') +
    '<span>До нормата: <b id="gr-mob-diff" style="color:' + (!er && grIntExempt(x) && !grOfficialOn() ? '#64748b' : !er && grUnormRow(y) ? GR_UNORM_COLOR : !er && grTolRow(y) ? GR_TOL_COLOR : !er && grDiffOk(y) ? '#16a34a' : '#dc2626') + ';"' + (!er && grUnormRow(y) ? ' title="' + escAttrVal(grUnormTxt(y)) + '"' : '') + (!er && grIntExempt(x) && !grOfficialOn() ? ' title="' + GR_OUT_TXT + '"' : !er && grTolRow(y) ? ' title="' + escAttrVal(GrafikEngine.TOL_TXT) + '"' : '') + '>' + (df > 0 ? '+' : '') + escVal(grHrsTxt(df)) + '</b></span></div></div>';
  h += '<div class="card" id="gr-mob-days" style="padding:4px 10px;">';
  var tm = grTrzAbsMap();
  for(var d = 0; d < M.days; d++){
    var l = grEmpOut(x, d) ? '' : L[d] || '', w = M.dow[d], hol = M.holiday[d], ab = grMobAbs(x, d + 1);
    var bro = grBroOn(M.dates[d]);
    var bg = ab ? GR_CH_ABS_FILL : l === 'О' && !grAbsOffDay(x, d) ? GR_GRID_FILL.o : l === 'Б' && !grAbsOffDay(x, d) ? GR_GRID_FILL.b : hol ? '#fee2e2' : bro ? GR_BRO_FILL : (w >= 6 ? '#f1f5f9' : '');
    h += '<div class="gr-mob-day"' + (bro ? ' title="' + escAttrVal('старт на брошура ' + bro) + '"' : '') + ' style="display:flex;justify-content:space-between;gap:8px;padding:4px 6px;border-top:1px solid #f1f5f9;font-size:14px;' + (bg ? 'background:' + bg + ';' : '') + '">' +
      '<span style="white-space:nowrap;">' + escVal(grChDayLabel(d + 1)) + '</span><span style="text-align:right;">' + (ab ? grMobAbsHtml(ab, l) : (grAbsOffDay(x, d) ? '' : grMobLetter(l, x.codes[d])) + grMobCodeText(P, x, d, l)) + grMobTrzHtml(tm[x.staff.id + '|' + (d + 1)]) + '</span></div>';
  }
  return h + '</div>';
}
function grRender(){
  var el = document.getElementById('mod-grafik');
  if(!el) return;
  if(grView === 'overview'){ el.innerHTML = grTitle() + grToolbar() + grOverviewHtml(); return; }
  if(grView === 'att'){ el.innerHTML = grTitle() + grToolbar() + grAttHtml(); return; }   // пакет 2А — дневна присъствена
  if(grView === 'shifts'){ el.innerHTML = grTitle() + grToolbar() + grShiftsHtml(); return; }   // т.4 — смени и букви
  if(grView === 'staff' && grStaffTrz()){ el.innerHTML = grTitle() + grToolbar() + grStaffHtml(); grStaffNeed(); return; }   // 27.12.2026: ТРЗ — без load_month, за всеки обект; ◀ ▶ сменя месеца на заплатата и бонусите
  if(!grData){ el.innerHTML = grTitle() + grToolbar(); return; }
  if(grCalc && grCorrKey() !== grCorrAt) grRecalc();        // друг изглед — други букви (старите / новите)
  var h = grTitle() + grToolbar();
  if(grView === 'staff') h += grStaffHtml();
  else if(grView === 'changes') h += grChangesHtml();
  else if(grView === 'docs') h += grDocsHtml();   // преди телефона: панелът работи и на тесен екран (единственото изключение)
  else if(grIsMobile()) h += grMobileHtml();      // А6: телефон — само преглед, по ден / по човек
  else h += grGridPageHtml();
  grMobWas = grIsMobile();
  var keep = grKeepView(el);
  grTouched = {};
  el.innerHTML = h;
  grRestoreView(el, keep);
  if(grLocked()) grLoadingShow();
  grStaleShow();
  if(grView !== 'grid') grDrop = false;
  if(grView === 'docs') grDocsEnsure();
  if(grView === 'staff') grStaffNeed();   // ЕГН и заплата — отделно от месеца
  if(grView === 'grid'){
    grStickyLeft();
    grFitBind(); grFitApply();
    var ds = grDrop ? document.getElementById('gr-drop-sel') : null;
    if(ds){ try { ds.focus({ preventScroll: true }); } catch(e){ ds.focus(); } } else grFocusGrid();
  }
}
/* Рендерът сглобява модула наново (innerHTML) и новата кутия на мрежата тръгва от скрол 0 —
   кликът в 25-и ден връщаше изгледа в началото на месеца (Раднево, 05.11.2026). Пазим скрола
   (за същия обект / месец / изглед) и отвореното / затвореното на сгъваемите блокове. */
function grKeepView(el){
  var w = document.getElementById('gr-grid-wrap'), open = {};
  Array.prototype.forEach.call(el.querySelectorAll('details[id]'), function(d){ open[d.id] = d.open; });
  return { key: grViewKey, x: w ? w.scrollLeft : 0, y: w ? w.scrollTop : 0, open: open, had: !!w };
}
function grRestoreView(el, k){
  Array.prototype.forEach.call(el.querySelectorAll('details[id]'), function(d){ if(k.open.hasOwnProperty(d.id)) d.open = k.open[d.id]; });
  // Ключът е на ПОКАЗАНОТО досега (grViewKey), не на текущите grStore / grMonth — при смяна на месеца
  // те вече са новите, а кутията още е от стария.
  var w = document.getElementById('gr-grid-wrap'), now = grStore + '|' + grMonth + '|' + grView;
  if(w && k.had && k.key === now){ w.scrollLeft = k.x; w.scrollTop = k.y; }
  grViewKey = now;
}
/* т.2: №, Служител и Сектор залепват вляво. Отместването на втората и третата колона — по
   реалната ширина на първите (padding-ът и рамките идват от общите правила на таблиците). */
function grStickyLeft(){
  var g = document.getElementById('gr-grid'), st = document.getElementById('gr-stk-css');
  if(!g || !st) return;
  var th = g.querySelectorAll('thead th.gr-stk');
  if(th.length < 3) return;
  var a = th[0].offsetWidth || GR_STK_W[0], b = a + (th[1].offsetWidth || GR_STK_W[1]);
  st.textContent = '#gr-grid .gr-stk1{left:' + a + 'px;}#gr-grid .gr-stk2{left:' + b + 'px;}' + GR_GRID_CSS;   // А1: сбитата мрежа — и след преизчисляването
}
/* При стрелки / Tab / Enter: избраната клетка да се вижда — мести се само кутията, не страницата,
   и клетката не остава под залепените колони. */
function grEnsureVisible(){
  var w = document.getElementById('gr-grid-wrap'), c = document.getElementById('gr-c-' + grSel.r + '-' + grSel.d);
  if(!w || !c || !c.getBoundingClientRect) return;
  var wr = w.getBoundingClientRect(), cr = c.getBoundingClientRect(), sticky = 0, head = 0;
  var last = document.querySelector('#gr-grid thead th.gr-stk2'), hd = document.querySelector('#gr-grid thead');
  if(last) sticky = last.getBoundingClientRect().right - wr.left;
  if(hd) head = hd.getBoundingClientRect().height;
  if(cr.left < wr.left + sticky) w.scrollLeft -= (wr.left + sticky - cr.left);
  else if(cr.right > wr.right) w.scrollLeft += (cr.right - wr.right);
  if(cr.top < wr.top + head) w.scrollTop -= (wr.top + head - cr.top);
  else if(cr.bottom > wr.bottom) w.scrollTop += (cr.bottom - wr.bottom);
}
function grGridPageHtml(){
  var M = grCalc.month, setup = grData.setup || {}, h = '';
  if(setup.no_vtr){
    h += '<div class="card" id="gr-missing" style="border-left:4px solid #d97706;color:#92400e;">⚠ „Подай“ е спрян: ' + escVal(setup.no_vtr) + '. Графикът може да се попълва; кодовете и официалните часове идват с правилника.</div>';
  } else if(setup.missing && setup.missing.length){
    h += '<div class="card" id="gr-missing" style="border-left:4px solid #dc2626;color:#991b1b;">⚠ Липсват данни за дружеството — админ (' + escVal(setup.missing.join(', ')) + '). Графикът може да се попълва, но не и да се подаде.</div>';
  }
  var off = grOffCount();
  h += '<div class="card" style="display:flex;flex-wrap:wrap;gap:12px;align-items:center;">' + grStatusBadge() +
    '<span>Работни дни: <b>' + M.workDays + '</b> · норма <b>' + M.norm + ' ч.</b> · <b id="gr-season">' + escVal(grSeasonLabel(setup)) + '</b>' +
      (grSeasonSrc(setup) ? ' <span id="gr-season-src" style="font-size:12px;color:' + (setup.season_source === 'order' ? '#1d4ed8' : '#64748b') + ';"' +
        (setup.season_basis && setup.season_basis.set_by_name ? ' title="' + escAttrVal('Записал: ' + setup.season_basis.set_by_name + (setup.season_basis.set_at ? ', ' + grFmtAt(setup.season_basis.set_at) : '')) + '"' : '') +
        '>(' + escVal(grSeasonSrc(setup)) + ')</span>' : '') + '</span>' +
    '<span id="gr-offnorm" style="color:' + grColorOff(off) + ';font-weight:600;">' + escVal(grOffText(off)) + '</span>' +
    '<span id="gr-save" style="color:#64748b;font-size:12px;">' + escVal(grSaveText()) + '</span><span style="flex:1"></span>';
  if(grCellEdit()){
    if(grCorrEdit()) h += '<span id="gr-corr-hint" style="font-size:12px;color:#1d4ed8;">✏️ Корекция: пише се от ' + escVal(grCorrDay(grCorrMin())) + ' нататък</span>';
    else if(grFiled()) h += '<span id="gr-wf-hint" style="font-size:12px;color:#1d4ed8;" title="' + escAttrVal('Записва се без връщане и без ново одобрение. Сменя ли се официалният — „✎ Промени“ или „↩ Върни с коментар“.') + '">✎ Буква се сменя и сега, ако официалният остава същият</span>';
    else h += '<button class="btn-sm" onclick="grCopyRhythm()" title="Попълва празните клетки: продължава цикъла на всеки (2 на 2, 3 на 2…) от края на предходния месец; без ясен цикъл — по дните от седмицата">📋 Ритъмът от предходния месец</button>';
    h += '<span id="gr-sel-bar" style="display:inline-flex;flex-wrap:wrap;gap:4px;">' +
      '<button class="btn-sm" onclick="grBtnCopy()" title="Копира избраните клетки (Ctrl+C)">Копирай</button>' +
      '<button class="btn-sm" onclick="grBtnPaste()" title="Поставя от избраната клетка надясно и надолу (Ctrl+V)">Постави</button>' +
      '<button class="btn-sm" onclick="grBtnClear()" title="Изтрива избраните клетки (Delete)">Изчисти избора</button>' +
      '<button class="btn-sm" onclick="grUndoGo()" title="Връща последното действие (Ctrl+Z); напред — Ctrl+Y">↶ Назад</button></span>';
    if(!grFiled() || grCorrEdit()) h += '<button class="btn-sm" onclick="grToggleLock()" title="Ctrl+L">🔒 Заключи / отключи кода</button>';
  }
  if(grCanEdit()) h += '<button class="btn btn-green" onclick="grSubmit()">📤 Подай</button>';
  h += '<button class="btn-sm" id="gr-official-btn" onclick="grToggleOfficial()" title="' + (grOfficialOn() ? 'Обратно към буквите (редакция)' : 'Кодовете по ВТР и официалните часове — само за преглед') + '">' + (grOfficialOn() ? '✎ Буквите' : '👁 Официален график') + '</button>';
  /* Етап Б: „✔ Одобри“ (ТРЗ / admin, подаден) и „↩ Върни с коментар“ (can_return от grafik-api).
     Старият „↩ Върни в чернова“ (без коментар) е махнат на 03.12.2026 — grafik-api винаги връща can_return. */
  h += grCorrButtonsHtml() + grApproveButtonsHtml();
  /* 1д: файл за ТРЗ и печат — за всеки, който вижда графика (засега само beta списъка). */
  h += '<button class="btn-sm" id="gr-fit-btn" onclick="grToggleFit()" title="Смалява мрежата до височината на екрана (не под ' + Math.round(GR_FIT_MIN * 100) + '%)">' + (grFitOn() ? '⤡ Нормален размер' : '⤢ Събери на екрана') + '</button>';
  if(!grOfficialOn()) h += '<button class="btn-sm" id="gr-group-btn" onclick="grToggleGroup()" title="Редовете — по сектори или един общ списък (на екрана и в печата на работния; „👁 Официален график“ и печатът му, Excel и присъствената — по азбучен ред)">' + (grGroupMode() === 'sector' ? '☰ Плосък списък' : '▤ По сектори') + '</button>';
  h += '<button class="btn-sm" onclick="grExportTrz()" title="Excel файл по образеца на ТРЗ">📥 Excel за ТРЗ</button>';
  h += '<button class="btn-sm" id="gr-print-btn" onclick="grPrintView()" title="' + (grOfficialOn() ? 'Печата ОФИЦИАЛНИЯ график — за явяване на работа, кодовете по ВТР, A4 хоризонтално, с подписи' : 'Печата РАБОТНИЯ график — буквите, както са на екрана, A4 хоризонтално (не е за ТРЗ). За официалния — първо „👁 Официален график“') + '">🖨 Печат</button>';
  if(grFiled()) h += grPresenceButtons();
  h += '</div>';
  h += grReturnBannerHtml() + grCorrHtml() + grFixPendHtml() + grFixAutoHtml() + grEmpBannerHtml();
  h += '<div id="gr-trzabs-box">' + grTrzAbsHtml() + '</div>';
  h += grOffBoxHtml();
  h += '<div id="gr-warn-box">' + grWarningsHtml() + '</div>';
  /* Подсказката е НАД мрежата: кутията на мрежата залепва под лентата и трябва да е последна в
     модула — иначе редът под нея я избутва нагоре при скрол докрай (index.html, .gr-grid-wrap). */
  h += '<div id="gr-hint" style="font-size:12px;color:#64748b;margin:6px 2px;">' + grLegendHtml() + grBroLegendHtml() + grHowtoHtml() + '</div>';
  h += grFixBarHtml() + '<div id="gr-fixnote-box">' + grFixNoteHtml() + '</div>';   // 24.12.2026: масовите поправки на ТРЗ — само в официалния
  h += grGridHtml();
  return h;
}
/* Легендата над мрежата (етап А2, 23.11.2026): буквата → кодът, часът и часовете ЗА ОТВОРЕНИЯ МЕСЕЦ —
   от setup (сезонът на месеца и неделята, grafik_letter_map + grafik_vtr_codes), не от кода тук.
   Само общите букви (8-часов договор); договорите с други часове са в тяхната бланка. */
function grLegendCode(P, code, hpd){   // hpd (по избор): договорът на реда — „К“ под 8 ч. с часовете му (17.12.2026)
  if(!code) return '—';
  var c = P.codes[code];
  if(!c) return escVal(code);
  if(c.kind === 'absence'){
    var raw = ((grData.setup || {}).codes || []).filter(function(k){ return k.code === code; })[0];
    return escVal(grOfficialOn() ? grOffCode(code) : code) + (raw && raw.legend ? ' <span style="color:#94a3b8;">' + escVal(raw.legend) + '</span>' : '');
  }
  var hm = function(m){ return grPad(Math.floor(m / 60)) + ':' + grPad(m % 60); };
  var t = c.start !== null && c.end !== null ? hm(c.start) + '–' + hm(c.end) : '';
  var hrs = GrafikEngine.codeHours(P, code, hpd);
  return '<b>' + escVal(code) + '</b>' + (t ? ' ' + t : '') + (hrs ? ' · ' + grHrsTxt(hrs) + ' ч.' : '');
}
/* 10.12.2026: буквата с вътрешни часове от „Смени“, различни от часовете на кода — легендата показва и
   работните („Д5/З 08:00–19:30 · 10,5 ч. · работен: 08:00–20:00 · 11 ч.“). Без вътрешни / същите — нищо.
   lm — редът от setup.letter_map (общият, договор 8 ч.) за буквата и вида ден. */
function grLegendWork(P, code, lm){
  if(!code || !lm || lm.internal_hours === null || lm.internal_hours === undefined || lm.internal_hours === '') return '';
  var c = P.codes[code];
  if(!c || c.kind === 'absence') return '';
  var ih = +lm.internal_hours;
  if(!(ih > 0) || ih === GrafikEngine.codeHours(P, code)) return '';
  var t = lm.internal_start && lm.internal_end ? String(lm.internal_start).slice(0, 5) + '–' + String(lm.internal_end).slice(0, 5) + ' · ' : '';
  return ' <span class="gr-lg-work" style="color:#0f766e;">· работен: ' + escVal(t + grHrsTxt(ih) + ' ч.') + '</span>';
}
function grLegendHtml(){
  var setup = (grData && grData.setup) || {};
  if(!(setup.letter_map || []).length) return '';
  var P = GrafikEngine.prepare(setup), seen = {}, letters = [], lmOf = {};
  (setup.letter_map || []).forEach(function(l){
    if(l.hours_per_day !== null && l.hours_per_day !== undefined) return;
    lmOf[l.letter + '|' + l.day_kind] = l;
    if(!seen[l.letter]){ seen[l.letter] = 1; letters.push(l.letter); }
  });
  var td = 'style="padding:2px 6px;border:1px solid #e2e8f0;white-space:nowrap;"';
  var h = '<div class="tbl-wrap" style="margin-bottom:4px;"><table id="gr-legend" style="border-collapse:collapse;font-size:11px;"><thead><tr><th ' + td + '>Буква</th>' +
    letters.map(function(l){ return '<th ' + td + '>' + escVal(l) + '</th>'; }).join('') + '</tr></thead><tbody>';
  [['Делник · ' + grSeasonLabel(setup), P.season], ['Неделя', 'Н']].forEach(function(k){
    h += '<tr><td ' + td + '><b>' + escVal(k[0]) + '</b></td>' + letters.map(function(l){ return '<td class="gr-lg" data-l="' + escAttrVal(l) + '" data-k="' + escAttrVal(k[1]) + '" ' + td + '>' + grLegendCode(P, GrafikEngine.isTrip(P, l) ? GrafikEngine.officialCode(P, l, k[1] === 'Н' ? 7 : 1, 8) : P.map[l + '|' + k[1]]) + grLegendWork(P, P.map[l + '|' + k[1]], lmOf[l + '|' + k[1]]) + '</td>'; }).join('') + '</tr>';
  });
  return h + '</tbody></table></div>' + grDayCodesHtml(P) + grHoursCodesHtml(P);
}
/* Числата в клетката (10.12.2026, app_settings.grafik_hours_codes): часовете → кодът за месеца (делник / неделя).
   Само числата, които имат код в този месец; другите (от 16.12.2026) → обикновената смяна по договора. */
function grHoursCodesHtml(P){
  var hs = [];
  (P.hoursCodes || []).forEach(function(r){ if(hs.indexOf(r.hours) < 0) hs.push(r.hours); });
  hs.sort(function(a, b){ return a - b; });
  var parts = [];
  hs.forEach(function(h){
    var v = grHrsTxt(h), wd = GrafikEngine.hoursCode(P, v, 1), su = GrafikEngine.hoursCode(P, v, 7);
    if(!wd && !su) return;
    var t = wd && su && wd !== su ? escVal(wd) + ' (неделя: ' + escVal(su) + ')' : wd && su ? escVal(wd) : wd ? escVal(wd) + ' (не в неделя)' : escVal(su) + ' (само неделя)';
    parts.push('<span style="white-space:nowrap;"><b>' + escVal(v) + '</b> → ' + t + '</span>');
  });
  if(!parts.length) return '';
  return '<div id="gr-hourscodes" style="font-size:11px;margin:-2px 0 4px;">🔢 Число в клетката → код в официалния: ' + parts.join(' · ') + ' · друго число → обикновената смяна по договора</div>';
}
/* Празничните смени на месеца (01.12.2026, setup.day_codes): на тези дати ЛД / ЗД / П / В / М → кодът
   (договор 8 ч.; по-късите — своя код). Показва се само ако месецът има такива. */
function grDayCodesHtml(P){
  var days = Object.keys(P.dayCodes || {}).sort();
  if(!days.length) return '';
  return '<div id="gr-daycodes" style="font-size:11px;margin:-2px 0 4px;">🎄 Празнични смени (ЛД, ЗД, П, В, М → кодът на деня, договор 8 ч.; число със същите часове — също): ' +
    days.map(function(d){ return '<span style="white-space:nowrap;">' + escVal(d.slice(8, 10) + '.' + d.slice(5, 7)) + ' ' + grLegendCode(P, P.dayCodes[d]) + '</span>'; }).join(' · ') + '</div>';
}
/* Ред под легендата (22.12.2026): само в работния изглед и само ако месецът има старт на брошура. */
function grBroLegendHtml(){
  if(!grCalc || grOfficialOn()) return '';
  var M = grCalc.month, by = {}, names = [];
  for(var i = 0; i < M.days; i++){
    var b = grBroshura(M.dates[i]);
    if(!b) continue;
    if(!by[b]){ by[b] = []; names.push(b); }
    by[b].push(M.dates[i].slice(8, 10));
  }
  if(!names.length) return '';
  return '<div id="gr-bro-legend" style="font-size:11px;margin:-2px 0 4px;"><span style="background:' + GR_BRO_FILL + ';padding:0 4px;">зелено</span> — старт на брошура (пт–нд): ' +
    names.map(function(n){ var d = by[n]; return escVal(n) + ' (' + d[0] + (d.length > 1 ? '–' + d[d.length - 1] : '') + '.' + grPad(M.month) + ')'; }).join(' · ') + ' — планирай повече хора</div>';
}
function grHowtoOpen(){ var v = null; try { v = localStorage.getItem('gr-howto'); } catch(e){} return v === '1'; }
function grHowtoToggle(el){ try { localStorage.setItem('gr-howto', el.open ? '1' : '0'); } catch(e){} }
function grHowtoHtml(){
  return '<details id="gr-howto"' + (grHowtoOpen() ? ' open' : '') + ' ontoggle="grHowtoToggle(this)"><summary style="cursor:pointer;color:#2563eb;">ⓘ Как се работи</summary>' +
    '<ul style="margin:4px 0 0 18px;">' +
    (grOfficialOn() && grFixCan() ? '<li>Клик — избор на клетка; Shift+клик или Shift+стрелки — правоъгълник; Ctrl+клик — още една; името — целият ред, денят — цялата колона; Ctrl+A — целият месец; Esc — без избор.</li>' +
      '<li>Двоен клик или Enter — поправка на една клетка; Delete — почивка за избраните, с причина; другите действия са в лентата над таблицата. Ctrl+C копира буквите от работния.</li></ul></details>' :
    '<li>Пиши буквата в клетката (' + escVal(grAllowedLetters().join(', ')) + '); число (4, 6, 8, 10, 10,5 …) = толкова часа; в официалния то става кодът със същите часове (🔢 под легендата), а ако за деня няма такъв — обикновената смяна по договора. Буква без смяна за договора — също обикновената смяна.</li>' +
    '<li>Стрелки / Tab / Enter — движение; Shift+клик или Shift+стрелки — избор на няколко клетки.</li>' +
    '<li>Ctrl+C / Ctrl+V — копиране (и от / към Excel); Delete изтрива избраното.</li>' +
    (!grCellEdit() ? '' : '<li>Клик върху името — целият ред; върху числото на деня — цялата колона (с Shift — до него); Ctrl+A — целият месец. Ctrl+Z — назад, Ctrl+Y — напред.</li>') +
    '<li>▾, двоен клик или Alt+↓ — списък с буквите; квадратчето долу вдясно — дръпни надясно, повтаря избраното.</li>' +
    '<li>Ctrl+L заключва кода (🔒). <span style="background:#fde68a;padding:0 4px;">жълто</span> = кодът е сменен автоматично до нормата.</li>' +
    '<li>Червена колона в сектор = в този ден в сектора няма човек на смяна.</li></ul></details>');
}
/* Етап А1 (24.11.2026) — сбита мрежа и „⤢ Събери на екрана“. Измерено в браузър на 1920×1080 преди
   промяната: ред 34px (глобалното td{padding:8px 10px} от index.html бие height:24px), таблица 2544px
   в кутия 962px → 20 от 40 души. Сбиването е САМО в #gr-grid — глобалните правила обслужват другите
   таблици (CLAUDE.md т.12). „Събери“ смалява мрежата с CSS zoom до височината на кутията, но не под
   GR_FIT_MIN — под това буквите стават нечетими; тогава остава скрол. Изборът се помни в браузъра. */
var GR_GRID_CSS = '#gr-grid th,#gr-grid td{padding:1px 3px;}#gr-grid thead th{font-size:11px;}';
var GR_FIT_MIN = 0.75;
var grFitScale = 1;
function grFitOn(){ var v = null; try { v = localStorage.getItem('gr-fit'); } catch(e){} return v === '1'; }
function grFitStyle(){ return grFitOn() && grFitScale < 1 ? 'zoom:' + grFitScale + ';' : ''; }
function grToggleFit(){
  try { localStorage.setItem('gr-fit', grFitOn() ? '0' : '1'); } catch(e){}
  grFitScale = 1;
  grRender();
}
/* Мащабът: свободната височина на кутията (max-height от index.html) ÷ височината на таблицата в мащаб 1. */
function grFitApply(){
  var w = document.getElementById('gr-grid-wrap'), t = document.getElementById('gr-grid');
  if(!w || !t) return;
  if(!grFitOn()){ t.style.zoom = ''; grFitScale = 1; return; }
  t.style.zoom = '';
  var th = t.offsetHeight, mh = parseFloat((window.getComputedStyle ? getComputedStyle(w).maxHeight : '') || '') || w.clientHeight;
  if(!th || !mh) return;
  var s = Math.max(GR_FIT_MIN, Math.min(1, Math.floor(mh / th * 1000) / 1000));
  grFitScale = s;
  t.style.zoom = s < 1 ? String(s) : '';
  var b = document.getElementById('gr-fit-btn');
  if(b) b.title = s < 1 ? 'Мрежата е на ' + Math.round(s * 100) + '%' + (mh / th < GR_FIT_MIN ? ' — не се побира цялата и при ' + Math.round(GR_FIT_MIN * 100) + '%, остава скрол' : '') : 'Мрежата се побира и без смаляване';
}
var grFitBound = false;
function grFitBind(){
  if(grFitBound || typeof window.addEventListener !== 'function') return;
  grFitBound = true;
  var tm = null;
  window.addEventListener('resize', function(){ clearTimeout(tm); tm = setTimeout(function(){
    if(grView !== 'grid' || !grCalc) return;
    if(grMobWas !== null && grMobWas !== grIsMobile()) return grRender();   // А6: телефон ↔ компютър — друг изглед
    grFitApply();
  }, 150); });
}
function grStkW(i){ var w = GR_STK_W[i]; return 'box-sizing:border-box;width:' + w + 'px;min-width:' + w + 'px;max-width:' + w + 'px;'; }
/* gaps — grDayGaps(): секторите без човек на смяна в деня → червена точка и имената при задържане (А5). */
function grDayHead(i, gaps){
  var M = grCalc.month, w = M.dow[i], hol = M.holiday[i], gp = gaps && gaps[i] && gaps[i].length ? gaps[i] : null;
  var bro = grBroOn(M.dates[i]);
  var bg = hol ? '#fecaca' : bro ? GR_BRO_HEAD : (w >= 6 ? '#e2e8f0' : '');
  var fix = grOfficialOn() && grFixCan(), pick = fix || grCellEdit();
  return '<th class="gr-dh"' + (pick ? ' onclick="' + (fix ? 'grFixCol(' : 'grSelectCol(') + i + ',event)"' : '') + (bro ? ' data-bro="1"' : '') + ' title="' + escAttrVal(M.dates[i] + (hol ? ' · ' + hol : '') + (bro ? ' · старт на брошура ' + bro : '') + (gp ? ' · без човек: ' + gp.join(', ') : '')) + '" style="padding:1px 2px;min-width:26px;' + (pick ? 'cursor:pointer;' : '') + (bg ? 'background:' + bg + ';' : '') + '">' +
    (i + 1) + '<br><span style="font-weight:400;font-size:10px;">' + GR_DOW[w] + '</span>' + (gp ? '<span class="gr-dh-gap" style="color:#dc2626;font-size:10px;">●</span>' : '') + '</th>';
}
/* Секторите без човек на смяна по дни (без „Без сектор“ — той не е сектор). */
function grDayGaps(){
  var M = grCalc.month, c = grCoverage(), out = [];
  var secs = c.order.filter(grSectorTracked);   // без „Без сектор“ и без секторите, чието покритие не се следи
  for(var d = 0; d < M.days; d++) out.push(secs.filter(function(k){ return !c.sec[k][d]; }));
  return out;
}
/* Колоните след дните: работният изглед — „Часове“ (вътрешните) и „До нормата“; официалният — „Офиц.“, „Цел“ и
   „До нормата“, без „Часове“ (работният график не е за ТРЗ, 10.12.2026). Броят им — grTailCols(). */
function grTailHead(){
  return (grOfficialOn() ? '' : '<th title="Вътрешни часове по буквите: ЛД / ЗД / П / В / М — часовете от „Смени“ (иначе ЛД 11 · ЗД 10, в неделя 9 · П / В / М 8); К 11 · О4 4 · число — толкова часа; на празник — пак по буквата. Отсъствията — 0 (намаляват целта)">Часове</th>') +
    (grOfficialOn() ? '<th title="Официални часове по кодовете — всички, вкл. на празник (в скобите — от тях на празник)">Офиц.</th><th title="Целта по официалните кодове">Цел</th>' : '') +
    '<th title="' + (grOfficialOn() ? '+/− спрямо законовата норма (всички часове, вкл. на празник)' : '+/− спрямо вътрешната цел (всички делници × договора)') + ': 0 = на нормата">До нормата</th>';
}
function grGridHtml(){
  var M = grCalc.month;
  /* 31 колони → хоризонтален скрол; в такъв контейнер заглавието не може да залепне под лентата
     на страницата, затова мрежата е кутия с височината на екрана и заглавието залепва в нейния
     горен край (index.html, .gr-grid-wrap thead th), без да закрива редове. */
  var h = '<style id="gr-stk-css">#gr-grid .gr-stk1{left:' + GR_STK_W[0] + 'px;}#gr-grid .gr-stk2{left:' + (GR_STK_W[0] + GR_STK_W[1]) + 'px;}' + GR_GRID_CSS + '</style>';
  h += '<div class="tbl-wrap gr-grid-wrap" id="gr-grid-wrap"><table id="gr-grid" tabindex="0" onkeydown="grKey(event)" onpaste="grPaste(event)" oncopy="grCopy(event)" onmousedown="grDragStart(event)" onmouseover="grFillOver(event);grDragOver(event)" style="border-collapse:collapse;font-size:11px;line-height:1.25;-webkit-user-select:none;user-select:none;' + grFitStyle() + '">';
  h += '<thead><tr><th class="gr-stk gr-stk0" style="' + grStkW(0) + '">№</th><th class="gr-stk gr-stk1" style="text-align:left;' + grStkW(1) + '">Служител</th><th class="gr-stk gr-stk2 gr-stk-last" style="' + grStkW(2) + '">Сектор</th>';
  var grp = grGroupMode() === 'sector' && !grOfficialOn(), ctx = grRowCtx(), prevSec = null;   // 18.12.2026: официалният — без групи
  for(var i = 0; i < M.days; i++) h += grDayHead(i, ctx.gaps);
  h += grTailHead() + '</tr></thead><tbody>';
  grPainted = { r0: ctx.rg.r0, r1: ctx.rg.r1 };
  /* Пакет 1, т.5: по всички (grOrderAll) — заглавието и на сгънатата група; хората — само видимите (r = мястото в grOrder). */
  var rOf = {}; grOrder.forEach(function(ci, r){ rOf[ci] = r; });
  (grp ? grOrderAll : grOrder).forEach(function(ci){
    var x = grCalc.rows[ci];
    if(grp){
      var sk = grGroupKey(x);
      if(sk !== prevSec){ h += grGroupHeadHtml(sk); prevSec = sk; }   // А1: един ред на група — над хората
    }
    if(rOf[ci] !== undefined) h += grRowHtml(ci, rOf[ci], ctx);
  });
  if(!grCalc.rows.length) h += '<tr><td colspan="' + (M.days + 3 + grTailCols()) + '" style="padding:14px;color:#64748b;">Няма служители в графика за месеца — добави ги от „👥 Персонал“.</td></tr>';
  h += '</tbody>' + grFootHtml() + '</table></div>' + grMatBlockHtml();
  return h;
}
/* Един ред на мрежата (11.11.2026 — изваден, за да може писането да подменя само него, grUpdate). */
/* Правило 2 (11.12.2026): денят е махнат от официалния (над нормата) — работният график (буквата) остава. */
var GR_REMOVED_OFF = 'махнат — над нормата (както ТРЗ, 11.12.2026)';
var GR_REMOVED_WORK = 'не е в официалния — над нормата';
/* 22.12.2026 (GrafikEngine.hoursFill): договор под 8 ч. — денят е добавен в официалния, защото часовете в работния стигат. */
var GR_ADDED_OFF = 'добавен в официалния — по часовете (договор под 8 ч., 22.12.2026)';
function grRowHtml(ci, r, ctx){
  var M = ctx.M, chMap = ctx.chMap, rg = ctx.rg, edit = ctx.edit, x = grCalc.rows[ci], out = '';
  var s = x.staff, row = grRows[s.id] || { letters: [], locked: {} };
  var changed = {};
  x.changed.forEach(function(c){ changed[c.day] = c; });
  /* Правило 2 (решение на Тенчо 11.12.2026, както ТРЗ): денят, махнат от официалния, защото е над нормата. */
  var removedDay = {};
  (x.removed || []).forEach(function(d){ removedDay[d] = 1; });
  var warnDays = {}, sunLd = {}, intDays = {};
  // 16.12.2026 (grafik-raboten-dopalnenia): предупрежденията по работния график (int_*) — жълто, не червено като ВТР.
  x.warnings.forEach(function(w){ if(/^int_/.test(w.type)){ (intDays[w.day] = intDays[w.day] || []).push(w.text); return; } (warnDays[w.day] = warnDays[w.day] || []).push(w.text); if(w.type === 'sunday_ld') sunLd[w.day] = 1; });
  /* Етап В: О извън фирмената политика — червено (същото като ЛД в неделя), текстът — в подсказката. */
  var leaveBad = {};
  (x.leave || []).forEach(function(w){ (w.days || []).forEach(function(dd){ leaveBad[dd] = 1; (warnDays[dd] = warnDays[dd] || []).push(w.text); }); });
  /* Напуска през месеца — маркиран (бланката: L5:L80, светлосиньо). */
  var leaving = s.left_on && s.left_on >= M.start && s.left_on <= M.end;
  /* А5: в изгледа по сектори — колоната на деня без човек в сектора е с червена рамка (и светлочервено, ако клетката няма свой цвят). */
  var sk = ctx.grp ? grSector(s) : null, gapOf = function(d){ return !!sk && ctx.gaps[d].indexOf(sk) >= 0; };
  var off = ctx.official;
  var x2 = grPairSecond(x), fol = grPairFollower(x);              // т.5
  var nameTip = (s.full_name || '') + (s.contract_title ? ' · ' + s.contract_title : '') + (+s.hours_per_day && +s.hours_per_day !== 8 ? ' · ' + s.hours_per_day + ' ч.' : '') + (leaving ? ' · напуска на ' + fmtDate(s.left_on) : '') +
    (x2 ? ' · 2 договора: ' + (s.contract_title || 'първи') + ' ' + grHrsTxt(+s.hours_per_day) + ' ч. + ' + (x2.staff.contract_title || 'втори') + ' ' + grHrsTxt(+x2.staff.hours_per_day) + ' ч. — пиши тук, вторият следва (работен ден → П + В по договорите, К → К + К)' : '') +
    (fol ? ' · втори договор — следва първия, не се пише' : '');
  var conf = grConf[s.id] || null;                                // 23.12.2026: сменен от колега — нашето тук не е записано
  if(conf) nameTip = '⚠ НЕЗАПИСАНО: ' + grConfTxt(s.id) + ' · ' + nameTip;
  var hrsTag = x2 ? ' <span class="gr-pair-tag" style="color:#7c3aed;">(' + escVal(grHrsTxt(+s.hours_per_day) + '+' + grHrsTxt(+x2.staff.hours_per_day)) + ' ч.)</span>' :
    (+s.hours_per_day && +s.hours_per_day !== 8 ? ' <span style="color:#64748b;">(' + escVal(String(+s.hours_per_day)) + ' ч.)</span>' : '');
  out += '<tr id="gr-row-' + escAttrVal(s.id) + '"><td class="gr-stk gr-stk0" style="' + grStkW(0) + '" title="Номерът в печата и в Excel за ТРЗ">' + (ci + 1) + '</td><td class="gr-name gr-stk gr-stk1' + (leaving ? ' gr-leaving' : '') + (conf ? ' gr-conf' : '') + '"' + (edit || ctx.fixCan ? ' onclick="' + (ctx.fixCan ? 'grFixRow(' : 'grSelectRow(') + r + ',event)"' : '') + ' style="' + (edit || ctx.fixCan ? 'cursor:pointer;' : '') + 'text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;' + grStkW(1) + (leaving ? 'background:' + GR_GRID_FILL.leaving + ';' : '') + (fol ? 'color:#64748b;' : '') + (conf ? 'background:#fee2e2;color:#991b1b;box-shadow:inset 0 0 0 2px #dc2626;' : '') + '" title="' + escAttrVal(nameTip) + '">' +
    (conf ? '⚠ ' : '') + (fol ? '↳ ' : '') + escVal(s.short_name || s.full_name) + hrsTag + '</td><td class="gr-stk gr-stk2 gr-stk-last" style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;' + grStkW(2) + '" title="' + escAttrVal(s.sector_id ? grSector(s) : '') + '">' + escVal(s.sector_id ? grSector(s) : '') + '</td>';
  for(var d = 0; d < M.days; d++){
    var eo = grEmpOut(x, d), L = eo ? '' : row.letters[d] || '', code = off ? x.codes[d] || '' : grWorkCode(x, d), lk = row.locked && row.locked[d + 1];
    var ch = changed[d + 1], w = M.dow[d], hol = M.holiday[d], rmd = !!removedDay[d + 1];
    var outside = (s.hired_on && M.dates[d] < s.hired_on) || (s.left_on && M.dates[d] > s.left_on);
    var mat = code === GrafikEngine.MATERNITY;                    // т.3: ден в майчинство — сив, заключен
    /* Цветовете от бланката (05.11.2026): ЛД в неделя — червено; О / Б — техните; дни извън
       назначението — сиво; после празник и събота/неделя. Автоматично сменен код — жълто, най-отгоре. */
    /* Подаден месец: денят с промяна („Промени“) — оранжев, най-отгоре (бланката: присъствената). */
    var dev = eo ? null : chMap[s.id + '|' + (d + 1)];
    /* 18.12.2026 (решение на Тенчо): в ОФИЦИАЛНИЯ изглед отсъствие в ден без официален код (махнат по правило 2 и др.) не се
       показва — там денят е почивка; в работния остава. Подсказката казва защо. */
    // 23.12.2026: и отсъствие в официален празник, или в събота / неделя без официален код (E.absHidden).
    var offAbs = off && !!dev && GrafikEngine.absHidden(M, d, rmd ? '' : code || (GrafikEngine.isHours(L) ? L : ''), dev.actual, L, ctx.trz) ? dev : null;
    var planAbs = off && !code && (x.absOff || {})[d + 1] || '';    // същото за отсъствие по план (О / Б / НО, майчинство)
    if(offAbs) dev = null;
    /* 22.12.2026 (реални часове): число от „Промени“ / „Днес“ — в работния изглед денят е с толкова часа (числото в клетката);
       в официалния — по плана, промяната не се показва (подсказката казва защо). */
    var offHrs = off && !!dev && GrafikEngine.isHours(dev.actual) ? dev : null;
    if(offHrs) dev = null;
    var devHrs = !off && !!dev && GrafikEngine.isHours(dev.actual);
    /* 17.12.2026 (период на отсъствие): отсъствие от „Промени“ (Б, О, Н…) — реалната буква в клетката, лилаво; планът — в подсказката. */
    var devAbs = !!dev && GR_PER_KINDS.indexOf(dev.actual) >= 0;
    var fx = off ? ctx.fix[s.id + '|' + (d + 1)] : null;
    if(eo && fx && fx.code) fx = null;                             // 29.12.2026: извън датите — не се брои, не се показва
            // 18.12.2026: поправка на ТРЗ — само в официалния
    var bg = devAbs ? GR_CH_ABS_FILL : dev ? GR_CH_FILL : fx ? GR_FIX_FILL : ch && (off || !ch.added) ? '#fde68a' : sunLd[d + 1] || leaveBad[d + 1] ? GR_GRID_FILL.bad : L === 'О' && !planAbs ? GR_GRID_FILL.o : L === 'Б' && !planAbs ? GR_GRID_FILL.b :
      mat ? GR_GRID_FILL.maternity : outside ? GR_GRID_FILL.outside : (hol ? '#fee2e2' : (w >= 6 ? '#f1f5f9' : ''));
    var title = M.dates[d] + (code ? ' · ' + (off ? grOffCode(code) : code) : '') + (dev ? (devAbs ? ' · по план: ' : ' · промяна: ') + (dev.planned_letter || 'почивка') + ' → ' + (off ? (grIsTrip(dev.actual) ? 'командировка — присъствен ден по договора' : grOffCode(dev.actual)) : dev.actual) + ' (' + dev.reason + ')' + (dev.period_id ? ' · период' : '') : '') + (offAbs ? ' · отсъствие ' + offAbs.actual + ' (' + offAbs.reason + ') — само в работния: в официалния денят е почивка' : '') + (planAbs ? ' · ' + planAbs + ' — само в работния: в официалния денят е почивка' : '') + (offHrs ? ' · реално ' + offHrs.actual + ' ч. (' + offHrs.reason + ') — само в работния: в официалния денят е по плана' : '') + (devHrs ? ' · реалните часове — само в работния' : '') + (rmd ? (off ? ' · ' + GR_REMOVED_OFF : ' · ' + GR_REMOVED_WORK) + ' (' + ch.from + ')' : ch && ch.added ? (off ? ' · ' + GR_ADDED_OFF : ' · в официалния: ' + ch.to + ' — ' + GR_ADDED_OFF) : ch ? ' · автоматично: ' + ch.from + ' → ' + ch.to : '') + (lk ? ' · заключен' : '') + (mat ? ' · майчинство ' + grMatPeriod(s) : '') + (warnDays[d + 1] ? ' · ⚠ ' + warnDays[d + 1].join('; ') : '') + (intDays[d + 1] ? ' · ' + intDays[d + 1].join('; ') : '') +
      (fx ? ' · ✏️ ' + grFixTip(fx, grFixSnapCode(s.id, d + 1)) : '') + (ctx.fixCan ? ' · двоен клик — поправка от ТРЗ' : '');
    var picked = ctx.fixCan && !!ctx.fixSel[s.id + '|' + (d + 1)];   // 24.12.2026: изборът за масова поправка
    var sel = (grSel.r === r && grSel.d === d) && (!ctx.fixCan || picked);
    var inR = picked || rg.multi && r >= rg.r0 && r <= rg.r1 && d >= rg.d0 && d <= rg.d1;
    var corner = edit && r === rg.r1 && d === rg.d1, btnDrop = edit && sel && !grEdit;
    var gap = gapOf(d);
    var ta = ctx.trzAbs[s.id + '|' + (d + 1)];                     // 25.12.2026: отсъствие от ТРЗ, което го няма в работния
    if(ta) title += ' · ' + grTrzAbsTip(ta);
    var wfx = ctx.wf[s.id + '|' + (d + 1)];
    if(wfx) title += ' · ' + grWfTip(wfx);
    var cb = ctx.corr && ctx.corr.was(s.id, d), cl = !!ctx.corr && d + 1 < ctx.corr.min;   // корекцията: сменен ден; отработен (заключен) ден
    if(cb) title += ' · в корекцията: ' + (cb.was || 'почивка') + ' → ' + (cb.now || 'почивка');
    if(cl) title += ' · отработен ден — „✎ Промени“';
    if(gap){ title += ' · в сектора няма човек на смяна'; if(!bg) bg = '#fecaca'; }
    var bro = off ? '' : grBroshura(M.dates[d]);   // 22.12.2026: старт на брошура — само в работния, най-ниско ниво (празникът остава червен)
    if(bro){ title += ' · старт на брошура ' + bro; if(!bg || bg === '#f1f5f9') bg = GR_BRO_FILL; }
    /* Официалният изглед — кодът; число без код за деня остава с числото (грешка), за да се види. */
    var shown = sel && grEdit ? grEdit : devAbs ? (off ? grOffCode(grChAbsLetter(dev.actual)) : grChAbsLetter(dev.actual)) : devHrs ? dev.actual : offAbs ? (GrafikEngine.isAbsCode(ctx.P, code) ? grOffCode(code) : '') : fx ? grOffCode(fx.code || '') : mat ? (L || (off ? grOffCode(code) : code)) : off ? (rmd ? '' : code || (GrafikEngine.isHours(L) && !(x.pairOut || [])[d] ? L : '')) : L;
    out += '<td class="gr-c' + (inR ? ' gr-insel' : '') + (gap ? ' gr-secgap' : '') + (fx ? ' gr-fixed' : '') + (ta ? ' gr-trzabs' : '') + (cl ? ' gr-corr-lock' : '') + (cb ? ' gr-corr-ch' : '') + '" id="gr-c-' + r + '-' + d + '" data-r="' + r + '" data-d="' + d + '" onclick="' + (ctx.fixCan ? 'grFixClick(' : 'grSelect(') + r + ',' + d + ',event)" ondblclick="' + (ctx.fixCan ? 'grFixDbl(\'' + escAttrVal(s.id) + '\',' + d + ',event)' : 'grDropOpen(' + r + ',' + d + ')') + '" title="' + escAttrVal(title) + '" style="text-align:center;border:1px solid #e2e8f0;cursor:cell;min-width:26px;height:18px;' +
      (gap ? 'border-left:2px solid #dc2626;border-right:2px solid #dc2626;' : '') +
      (bg ? 'background:' + bg + ';' : '') + (ta ? 'background-image:linear-gradient(225deg,' + GR_TRZABS_COLOR + ' 7px,transparent 7px);' : '') + (sel ? 'outline:2px solid #2563eb;outline-offset:-2px;' : '') + (inR ? 'box-shadow:inset 0 0 0 1000px rgba(37,99,235,.15);' : '') +
      (sel || corner ? 'position:relative;' : '') + (devAbs ? 'font-weight:700;color:#4c1d95;' : '') + (warnDays[d + 1] ? 'color:#dc2626;font-weight:700;' : intDays[d + 1] && !off ? 'color:#b45309;font-weight:700;' : '') + (off ? 'font-size:10px;white-space:nowrap;' : '') + (cl ? 'opacity:.5;' : '') + '">' +
      escVal(shown) + (cb ? '<span class="gr-corr-mark" style="font-size:8px;color:#7c3aed;vertical-align:super;">◆</span>' : '') + (lk ? '<span style="font-size:9px;">🔒</span>' : '') + (fx ? '<span class="gr-fix-mark" style="font-size:8px;color:#0f766e;vertical-align:super;">✎</span>' : '') +
      (wfx ? '<span class="gr-wf-mark" style="font-size:8px;color:#1d4ed8;vertical-align:super;">✎</span>' : '') +
      (rmd && !off ? '<span class="gr-rm-mark" title="' + escAttrVal(GR_REMOVED_WORK) + '" style="font-size:8px;color:#b45309;vertical-align:super;">✂</span>' : '') +
      (btnDrop ? '<span class="gr-drop-btn" onclick="event.stopPropagation();grDropOpen(' + r + ',' + d + ')" title="Списък с буквите (Alt+↓)" style="position:absolute;top:0;right:1px;font-size:9px;line-height:9px;color:#2563eb;cursor:pointer;">▾</span>' : '') +
      (corner ? '<span class="gr-fill" onmousedown="grFillStart(event)" title="Дръпни надясно — повтаря избраното по дните" style="position:absolute;right:-3px;bottom:-3px;width:6px;height:6px;background:#2563eb;border:1px solid #fff;cursor:crosshair;z-index:0;"></span>' : '') +
      (sel && grDrop && edit ? grDropHtml(r) : '') + '</td>';
  }
  /* 22.12.2026 (решение на Тенчо): работният изглед — y = сборът на двата договора, без отделна втора стойност (y2 = null);
     официалният — по договор, както досега (y = x, y2 = x2). */
  var y = grRowSum(x), y2 = off ? x2 : null;
  var er = grEmptyRow(x), tg = er ? grNormOf(y) : x.target, df = er ? -tg : grDiffOf(y);
  var ex = !off && grIntExempt(x);                                     // 10.12.2026: без вътрешна норма — без цвят
  var tol = !er && (grTolRow(y) || grTolRow(y2)) && grDiffOk(y) && !(y2 && !grDiffOk(y2));   // правило 3: до 3 ч. под нормата — не червено
  var und = !er && (grUnormRow(y) || grUnormRow(y2)) && grDiffOk(y) && !(y2 && !grDiffOk(y2));   // разрешено под нормата (16.12.2026)
  var dc = !er && ex ? '#64748b' : und ? GR_UNORM_COLOR : tol ? GR_TOL_COLOR : !er && grDiffOk(y) && !(y2 && !grDiffOk(y2)) ? '#16a34a' : '#dc2626';   // работният изглед: на / над целта — зелено
  /* т.5: двойка — в официалния „До нормата“ е по договор („−4 · 0“); в работния — сборът. Разбивката — в подсказката. */
  var pairTip = !x2 ? '' : off ? grPairNormTxt(x) + ' · ' + grPairNormTxt(x2) : grPairIntTxt(x) + ' · ' + grPairIntTxt(y.second);   // в работния — вътрешните, за да дават сбора
  var df2 = y2 ? grDiffOf(y2) : 0;
  var diffTxt = (df > 0 ? '+' : '') + df + (y2 && !er ? ' · ' + (df2 > 0 ? '+' : '') + df2 : '');
  var os = off ? grOffShown(x) : { hours: 0, hol: 0, days: 0, less: 0 };
  var holTxt = os.hol ? ' <span class="gr-holh" style="color:#7c3aed;font-size:10px;" title="От Офиц. — часове на празник (за ТРЗ, за плащане); влизат в нормата">' + grHolNote(os.hol) + '</span>' : '';
  var diffTip = off ? x.message + (os.less ? ' · отсъствие в празник — без ' + grHrsTxt(os.less) + ' ч.; нормата е по подадения график' : '') + (os.hol ? ' · от тях на празник ' + grHrsTxt(os.hol) + ' ч. (' + os.days + (os.days === 1 ? ' ден' : ' дни') + ') — влизат в нормата, плащат се отделно' : '')
    : 'по график ' + grHrsTxt(y.intHours) + ' ч. (= „Часове“, по буквите; на празник — пак по буквата) · цел ' + grHrsTxt(y.intTarget) + ' ч. (всички делници × договора; О — по договора в часовете, Б и НО — 0 ч., целта не пада) — минимум: на или над нея е наред' + (ex ? ' · ' + GR_OUT_TXT + ' — не се проверява' : '');
  /* „Часове“ (09.12.2026) — същото число като „До нормата“ (intHours = internal, по буквите), спрямо вътрешната
     цел (intTarget — делниците × договора; от 22.12.2026 като Excel-а: О / Б / НО не я свалят, О е в часовете):
     под нея — червено, над нея + 3 ч. — оранжево. НО — отделно като брой дни (колоната „НО“ в Excel-а). */
  var noTxt = x.noDays ? ' · НО: ' + x.noDays + (x.noDays === 1 ? ' ден' : ' дни') : '';
  var inC = grIntExempt(x) ? '' : y.internal + (y.intExc || 0) < y.intTarget ? GR_GRID_FILL.under : y.internal > y.intTarget + 3 ? GR_GRID_FILL.over : '';
  out += (off ? '' : '<td class="gr-int" style="' + (inC ? 'background:' + inC + ';' : '') + '" title="' + escAttrVal('вътрешни ' + grHrsTxt(y.internal) + ' ч. · цел ' + grHrsTxt(y.intTarget) + ' ч. (делниците × договора; О — по договора, Б и НО — 0 ч.)' + noTxt + (x2 ? ' · сборът на двата договора: ' + grPairIntTxt(x) + ' · ' + grPairIntTxt(y.second) : '') + (grIntExempt(x) ? ' · ' + GR_OUT_TXT + ' — не се проверява' : '')) + '">' + y.internal + (x.noDays ? '<span class="gr-no" title="Неплатен отпуск (НО) — дни; 0 ч., целта не пада" style="display:block;font-size:9px;color:#64748b;font-weight:400;">НО ' + x.noDays + '</span>' : '') + '</td>') + (off ? '<td class="gr-off">' + os.hours + holTxt + '</td><td class="gr-tg">' + tg + '</td>' : '') +
    '<td class="gr-diff' + (tol ? ' gr-tol' : '') + (und ? ' gr-unorm' : '') + '" style="color:' + dc + ';font-weight:700;white-space:nowrap;" title="' + escAttrVal(er || (und ? grUnormTxt(grUnormRow(y) ? y : y2) + ' · ' : '') + (tol ? GrafikEngine.TOL_TXT + ' · ' : '') + (pairTip ? pairTip + ' · ' : '') + diffTip) + '">' + diffTxt +
    (function(){ var ht = er || fol ? '' : grHintText(grNormHint(x)); return ht ? ' <span class="gr-hint" title="' + escAttrVal('💡 ' + ht) + '" role="button" onclick="event.stopPropagation();grEvenOpen(\'' + escAttrVal(x.staff.id) + '\')" style="cursor:pointer;">💡</span>' : ''; })() +
    // ТРЗ (без 👥 Персонал) слага / маха „разрешено под нормата“ от реда — при ред под нормата или с изключение (16.12.2026).
    (grMe && grMe.kind === 'trz' && !er && !fol && grOfficialOn() && (x.diff < 0 || x.staff.under_norm_ok === true) ? ' ' + grUnormBtn(x.staff.id) : '') + '</td></tr>';
  return out;
}
function grRowCtx(){
  return { M: grCalc.month, chMap: grChMap(), rg: grRange(), edit: grCellEdit(), official: grOfficialOn(), trz: grDayRulesOn(), P: GrafikEngine.prepare(grData.setup || {}),
    trzAbs: grTrzAbsMap(), corr: grCorrCtx(),
    wf: grOfficialOn() ? {} : grWfMap(),                       // 23.12.2026: корекциите след подаването — само в работния
    fix: grFixMapOf(grFixesOwn()), fixCan: grOfficialOn() && grFixCan(), fixSel: grFixSelMap(),   // 18.12.2026: поправките на ТРЗ; 24.12.2026: изборът
    grp: grGroupMode() === 'sector' && !grOfficialOn(), gaps: grDayGaps() };   // 18.12.2026: официалният — без групи (и без червените колони А5)
}
/* Долният блок на мрежата (08.11.2026, вместо картите „Покритие“ и „Дневни сборове“): в същите
   колони за дните, със същия хоризонтален скрол и залепените леви колони. Отгоре — „На смяна“,
   „Сутрин“, „Вечер“, „Сектори без човек“; под „▸ още“ (сгънато, помни се) — по буква, „Общо на
   ден“, по позиция и в плоския изглед — по сектор (в изгледа по сектори той е под всяка група). */
function grMoreOpen(){
  if(grMore === null){ var v = null; try { v = localStorage.getItem('gr-grid-more'); } catch(e){} grMore = v === '1'; }
  return grMore;
}
function grToggleMore(){
  grMore = !grMoreOpen();
  try { localStorage.setItem('gr-grid-more', grMore ? '1' : '0'); } catch(e){}
  grRender();
}
function grFootHtml(){
  if(!grCalc.rows.length) return '';
  var M = grCalc.month, t = grDaily(), c = grCoverage(), more = grMoreOpen(), flat = grGroupMode() !== 'sector' || grOfficialOn();   // 18.12.2026: официалният — „на смяна: <сектор>“ под „▸ още“, както в плоския
  var on = new Array(M.days).fill(0), empty = grDayGaps();
  grCalc.rows.forEach(function(x){
    if(!grInStoreHours(x.staff) || grPairFollower(x)) return;   // т.6; т.5 — човекът веднъж
    var L = (grRows[x.staff.id] || { letters: [] }).letters || [];
    for(var d = 0; d < M.days; d++) if(grOnShiftAt(x, L, d)) on[d]++;   // 11.12.2026: и числото
  });
  var first = true;
  var line = function(id, label, arr, o){
    o = o || {};
    var top = first ? 'border-top:2px solid #94a3b8;' : '';
    first = false;
    var h = '<tr id="' + id + '" class="gr-foot-row"><td colspan="3" class="gr-stk gr-stk0 gr-stk-last" style="text-align:left;white-space:nowrap;font-size:11px;' + top + (o.bold ? 'font-weight:700;' : '') + '">' + escVal(label) + '</td>';
    arr.forEach(function(n, i){
      var st = o.red0 && !n ? 'background:#fecaca;color:#991b1b;font-weight:700;' : o.redPos && n ? 'background:#fecaca;color:#991b1b;font-weight:700;' : (n ? '' : 'color:#cbd5e1;');
      h += '<td style="text-align:center;font-size:11px;' + top + st + '"' + (o.titles && o.titles[i].length ? ' title="' + escAttrVal(o.titles[i].join(', ')) + '"' : '') + '>' + n + '</td>';
    });
    return h + '<td colspan="' + grTailCols() + '" style="' + top + '"></td></tr>';
  };
  var h = line('gr-foot-onshift', 'На смяна', on, { bold: true, red0: true }) +
    line('gr-daily-morning', 'Сутрин (' + ['ЛД', 'ЗД', 'П'].concat(t.extraMorning).join('+') + ')', t.morning, { bold: true }) +
    line('gr-daily-evening', 'Вечер (' + ['ЛД', 'ЗД', 'В', 'М'].concat(t.extraEvening).join('+') + ')', t.evening, { bold: true }) +
    line('gr-foot-nosec', 'Сектори без човек', empty.map(function(l){ return l.length; }), { redPos: true, titles: empty });
  h += '<tr id="gr-foot-more" class="gr-foot-row"><td colspan="3" class="gr-stk gr-stk0 gr-stk-last" onclick="grToggleMore()" style="text-align:left;white-space:nowrap;font-size:11px;color:#2563eb;cursor:pointer;" title="По буква, „Общо на ден“, по позиция (хората на смяна — работна буква или число)' + (flat ? ', по сектор' : '') + '">' +
    (more ? '▾ по-малко' : '▸ още') + '</td><td colspan="' + (M.days + grTailCols()) + '"></td></tr>';
  if(more){
    h += t.letters.map(function(l){ return line('gr-daily-l-' + l, l, t.by[l]); }).join('') +
      line('gr-daily-total', 'Общо на ден (буквите)', t.total, { bold: true }) +
      t.posOrder.map(function(k){ return line('gr-daily-p-' + k, k, t.pos[k]); }).join('');
    if(flat) h += c.order.map(function(k){ return line('gr-foot-sec-' + k, 'на смяна: ' + k, c.sec[k], { red0: grSectorTracked(k) }); }).join('');
  }
  return '<tbody class="gr-foot">' + h + '</tbody>';
}
/* Покритие по сектор и ден: колко души са на смяна (ЛД, ЗД, П, В, М, К). 0 → червено. */
function grCoverage(){
  var M = grCalc.month, sec = {}, order = [];
  grCalc.rows.forEach(function(x){
    var k = grSector(x.staff);
    if(!sec[k]){ sec[k] = new Array(M.days).fill(0); order.push(k); }
    if(!grInStoreHours(x.staff) || grPairFollower(x)) return;   // т.6: секторът остава в списъка, човекът не се брои; т.5 — веднъж
    var L = (grRows[x.staff.id] || { letters: [] }).letters;
    for(var d = 0; d < M.days; d++) if(grOnShiftAt(x, L, d)) sec[k][d]++;   // 11.12.2026: и числото
  });
  /* По реда на списъка на магазина; „Без сектор“ — последен. */
  var pos = {};
  grSectors().forEach(function(x, i){ pos[x.name] = i; });
  order.sort(function(a, b){
    var pa = a === GR_NO_SECTOR ? 1e9 : (pos[a] === undefined ? 1e8 : pos[a]);
    var pb = b === GR_NO_SECTOR ? 1e9 : (pos[b] === undefined ? 1e8 : pos[b]);
    return pa - pb || a.localeCompare(b, 'bg');
  });
  return { order: order, sec: sec };
}
/* Дневни сборове (бланката: месечният лист, редове 80–100), 05.11.2026: колко души по буква,
   „Общо на ден“ (сборът на буквите), „Сутрин общо“ = ЛД + ЗД + П, „Вечер общо“ = ЛД + ЗД + В + М
   и по позиция. По позиция се броят хората НА СМЯНА (работна буква или число) —
   бланката брои всяка непразна клетка без „О“, т.е. и Б / НО. */
var GR_DAILY_LETTERS = ['ЛД', 'ЗД', 'П', 'В', 'М', 'К', 'Б', 'О', 'НО', 'О4'];
var GR_DAILY_POSITIONS = ['Продавач', 'Ръководител', 'Склад', 'Шофьор', 'Каса', 'Снабдител', 'ОТЗ'];
/* Т.3 (03.12.2026): нова работна буква (напр. ЗД/1) — свой ред „по буква“ (след К) и в сутрин / вечер по
   часовете на кода си за сезона (делничен ден): начало до 09:00 → сутрин, край от 19:00 → вечер.
   Старите букви — както досега. */
function grDailyExtra(){
  var setup = (grData && grData.setup) || {}, list = grExtraWorkList(setup), E = GrafikEngine, P = E.prepare(setup);
  var mo = [], ev = [];
  list.forEach(function(L){
    // 16.12.2026: буква без ред за сезона (ЗД/1 в Зима 2) — по кода ѝ в друг сезон (делник).
    var c = P.codes[E.translate(P, L, 1, 8) || (((P.anySeason || {})[L] || {}).wd || {}).code || ''];
    if(!c || typeof c.start !== 'number' || typeof c.end !== 'number') return;
    if(c.start <= 9 * 60) mo.push(L);
    if(c.end >= 19 * 60) ev.push(L);
  });
  return { list: list, morning: mo, evening: ev };
}
function grDaily(){
  var M = grCalc.month, zero = function(){ return new Array(M.days).fill(0); };
  var by = {}, pos = {}, total = zero(), morning = zero(), evening = zero();
  var ex = grDailyExtra(), k0 = GR_DAILY_LETTERS.indexOf('К') + 1;
  /* Длъжности (03.12.2026): „по позиция“ — по групата от списъка (Управител → Ръководител и т.н.), редът —
     по списъка. Без списъка — както досега (GR_DAILY_POSITIONS). */
  var PL = grPositionList(), grp = {}, order = GR_DAILY_POSITIONS;
  if(PL){
    PL.forEach(function(q){ if(q.daily_group) grp[q.name] = q.daily_group; });
    order = PL.filter(function(q){ return !q.daily_group; }).map(function(q){ return q.name; });
  }
  var letters = GR_DAILY_LETTERS.slice(0, k0).concat(ex.list.filter(function(l){ return GR_DAILY_LETTERS.indexOf(l) < 0; }), GR_DAILY_LETTERS.slice(k0));
  letters.forEach(function(l){ by[l] = zero(); });
  grCalc.rows.forEach(function(x){
    if(!grInStoreHours(x.staff) || grPairFollower(x)) return;   // т.6; т.5 — човекът веднъж
    var L = (grRows[x.staff.id] || { letters: [] }).letters || [], p = x.staff.position || '';
    for(var d = 0; d < M.days; d++){
      var v = GrafikEngine.inMaternity(x.staff, M.dates[d]) ? '' : L[d] || '';   // т.3: буква в майчинство не се брои (и в събота / неделя, 11.12.2026)
      if(by[v]){ by[v][d]++; total[d]++; }
      if(v === 'ЛД' || v === 'ЗД' || v === 'П' || (v && ex.morning.indexOf(v) >= 0)) morning[d]++;
      if(v === 'ЛД' || v === 'ЗД' || v === 'В' || v === 'М' || (v && ex.evening.indexOf(v) >= 0)) evening[d]++;
      if(grIsWork(v) || GrafikEngine.isHours(v)){ var k = grp[p] || p || 'без позиция'; (pos[k] = pos[k] || zero())[d]++; }
    }
  });
  var posOrder = order.filter(function(k){ return pos[k]; }).concat(Object.keys(pos).filter(function(k){ return order.indexOf(k) < 0; }));
  return { by: by, letters: letters, total: total, morning: morning, evening: evening, pos: pos, posOrder: posOrder, extraMorning: ex.morning, extraEvening: ex.evening };
}
/* Подсказка как да се стигне нормата (11.11.2026): само при разлика, само предложение — не се
   записва. Кешира се по буквите и заключените на човека (сметката пробва десетки варианта). */
var grHintCache = {};
/* Последните 6 дни от предходния месец — за 7-те поредни в подсказката (24.12.2026); няма ли го — празни. */
function grPrevTail(id){
  var n = GrafikEngine.monthInfo(grShiftMonth(grMonth, -1), []).days, out = [];
  var src = ((grData.prev_rows || []).filter(function(r){ return r.staff_id === id; })[0] || {}).letters || [];
  for(var i = 6; i >= 1; i--) out.push(src[n - i] || '');
  return out;
}
function grNormHint(x, legal){   // legal — винаги законовата (предупрежденията, които спират „Подай“)
  if(grPairFollower(x)) x = grCalcById(grPairMate(x.staff).id);   // т.5: 💡 на втория договор е тази на първия
  var x2 = grPairSecond(x), m2 = x2 ? x2.staff : null;
  var mode = legal || grOfficialOn() ? '' : 'internal';               // т.3 В: в работния изглед — вътрешната цел
  if(mode && grIntExempt(x)) return null;                               // 10.12.2026: без вътрешна норма — без 💡
  var dOf = function(r){ return mode ? r.intDiff : r.diff; };
  var okOf = function(r){ return mode ? grIntShort(r) >= 0 || !!r.under_norm_int : GrafikEngine.rowNormOk(r); };   // вътрешната цел — минимум (09.12.2026); законовата — правило 3
  var xs = mode ? grPairSum(x) : null;                                  // 22.12.2026: работният изглед — по сбора, както редът
  if(!x || (xs ? okOf(xs) : okOf(x) && !(x2 && !okOf(x2)))) return null;   // празният ред е с разлика 0 в двигателя
  var r = grRows[x.staff.id] || { letters: [], locked: {} };
  var key = grMonth + '|' + x.staff.id + '|' + mode, sig = JSON.stringify([r.letters, r.locked, x.staff.hours_per_day, x.staff.hired_on, x.staff.left_on, x.staff.maternity_from, x.staff.maternity_to, grPrevTail(x.staff.id),
    m2 ? [m2.id, m2.hours_per_day, m2.hired_on, m2.left_on, m2.maternity_from, m2.maternity_to] : null, xs && x2 ? [x.intHours, xs.intHours, xs.intTarget] : null, mode ? (xs || x).intExc : 0]);
  var c = grHintCache[key];
  if(c && c.sig === sig) return c.hint;
  var setup = grData.setup || {}, E = GrafikEngine;
  var P = E.prepare(setup), M = E.monthInfo(grMonth, setup.extra_days);
  /* 25.12.2026: в работния 💡 не наваксва Б / НО — за подсказката те са като „О“ (часовете по договора, целта е същата). */
  var hL = (r.letters || []).slice();
  if(mode && x.intExc) grIntExcDays(M, x, hL, r.locked).forEach(function(d){ if(hL[d]) hL[d] = 'О'; });
  var h0 = E.normHint(P, M, x.staff, hL, r.locked || {}, m2, mode, grPrevTail(x.staff.id));
  if(!h0 && xs && x2 && okOf(x) && okOf(x2)){ grHintCache[key] = { sig: sig, hint: null }; return null; }   // под сбора само от закръгляне (79,75 + 79,75) — без „попълни още дни“
  var h = h0 || { kind: 'many', diff: xs ? dOf(xs) : !okOf(x) ? dOf(x) : dOf(x2) };
  h.why = dOf(x) ? E.normExplain(P, M, x.staff, hL, r.locked || {}, mode, m2) : null;   // дни срещу нормата, празници (01.12.2026)
  if(x2) h.pair = xs ? grPairIntTxt(x) + ' · ' + grPairIntTxt(xs.second) : grPairNormTxt(x) + ' · ' + grPairNormTxt(x2);  // т.5: „Склад: 76/80 ч. · Каса: 80/80 ч.“
  grHintCache[key] = { sig: sig, hint: h };
  return h;
}
var GR_COUNT_WORD = { 1: 'една', 2: 'две', 3: 'три', 4: 'четири' };
function grDaysWord(n){ return n + (n === 1 ? ' ден' : ' дни'); }
/* „Нормата е 20 дни × 8 ч. = 160 ч. Има 21 работни дни (П) → махни 1 ден…“ — само когато
   изравняването не стига, а причината е броят дни (GrafikEngine.normExplain); иначе старият текст.
   Отзад — неработните делници и смените на празник. */
function grHintText(h){
  if(!h) return '';
  var w = h.why || null, t = (h.pair ? h.pair + ' → ' : '') + grHintAction(h, w);
  if(w && w.holidays.length) t += '. Почивни: ' + w.holidays.join(', ') + '.' + grPad(grCalc.month.month);
  if(w && w.onHoliday.length) t += '. ' + w.onHoliday.map(function(o){ return o.letter + ' на ' + grPad(o.day) + '.' + grPad(grCalc.month.month); }).join(', ') + ' — ' + (w.onHoliday.length === 1 ? 'празник' : 'празници');
  return t;
}
function grHintAction(h, w){
  var days = h.days ? h.days.slice().sort(function(p, q){ return p - q; }).map(grChDayLabel).join(', ').replace(/, ([^,]*)$/, ' и $1') : '';
  var rng = h.range ? ' (' + (h.range[0] === h.range[1] ? grHrsTxt(h.range[0]) : grHrsTxt(h.range[0]) + '–' + grHrsTxt(h.range[1])) + ' ч.)' : '';
  if(h.kind === 'part'){                                    // 24.12.2026: дните не стигат заради 7-те поредни
    var ft = h.fit.map(grChDayLabel).join(', ').replace(/, ([^,]*)$/, ' и $1');
    return (h.count ? 'без 7 поредни работни дни може да се добавят най-много ' + grDaysWord(h.count) + (h.count <= 4 ? ' (напр. ' + h.letter + ' на ' + ft + ')' : '') + '; останалото — ' : 'не може да се добави ден без 7 поредни работни дни — ') +
      'смени буквите / разместѝ почивките';
  }
  /* „добави“ с дни — само ако подсказката добавя точно липсващите дни; иначе гъвкавите букви
     покриват част и „Има 16 … → добави 1 ден“ би звучало като противоречие. */
  if(w && (w.dir === 'remove' || (w.dir === 'add' && h.kind === 'add' && h.count === w.need))){
    var head = 'Нормата е ' + grDaysWord(w.normDays) + ' × ' + grHrsTxt(w.hpd) + ' ч. = ' + grHrsTxt(w.target) + ' ч. Има ' + w.days + (w.days === 1 ? ' работен ден' : ' работни дни') + (w.letters.length ? ' (' + w.letters.join(', ') + ')' : '') + ' → ';
    if(w.dir === 'remove'){
      var fl = w.flexFloor.length ? w.flexFloor.join(' и ') + (w.flexFloor.length === 1 ? ' не може' : ' не могат') + ' под 8 ч.; ' : '';
      return head + fl + (h.kind === 'remove' ? 'махни ' + grDaysWord(h.count) + ' ' + h.from + ', напр. на ' + days : 'махни ' + grDaysWord(w.need));
    }
    return head + 'добави ' + grDaysWord(h.count) + ' ' + h.letter + rng + ', напр. на ' + days;
  }
  if(h.kind === 'many') return h.diff < 0 ? 'не стигат и четири смени повече — попълни още дни' : 'над четири смени в повече — махни дни';
  var cnt = GR_COUNT_WORD[h.count] || h.count;
  if(h.kind === 'add') return 'добави ' + cnt + ' ' + h.letter + rng + ', напр. на ' + days;
  return 'махни ' + cnt + ' ' + h.from + ', напр. на ' + days;
}
/* ─── „💡 Изравни“ (решение на Тенчо 23.12.2026) ──────────
   Клик върху 💡 → панел до реда: предложението на normHint по дни, часовете след него и предупрежденията ПРЕДИ прилагане.
   Проба = grCompute върху копие на буквите. „Приложи“ е неактивен, ако предложението създава причина, която спира „Подай“
   (grSubmitIssueList), или 7 поредни работни дни — те сами не спират „Подай“, но порталът не ги предлага („📋 Ритъмът“).
   „Работят заедно“ — хората с ЕДНАКВИ букви във всички дни на месеца; без таблица, смята се от мрежата. */
var grEven = null;                                         // { id, own, sig, off: {staff_id: 1 — отметнат от човека} }
var GR_EVEN_FILED = 'в подаден месец — корекция без връщане или ✎ Промени';
function grEvenKey(id){ var L = ((grRows[id] || {}).letters || []).map(function(v){ return v || ''; }); while(L.length && !L[L.length - 1]) L.pop(); return L.join('|'); }
function grEvenMates(id){
  var key = grEvenKey(id);
  if(!key) return [];                                      // празните редове не са група
  return grCalc.rows.filter(function(x){ return x.staff.id !== id && !grPairFollower(x) && grPairPart(x.staff) !== 2 && grEvenKey(x.staff.id) === key; })
    .map(function(x){ return x.staff.id; });
}
/* Часовете, които редът показва: в работния — вътрешните (при 2 договора — сборът), в официалния — законовите. */
function grEvenHours(x){
  var x2 = grPairSecond(x);
  if(!grOfficialOn()){ var y = grPairSum(x); return { h: y.intHours, t: y.intTarget }; }
  return { h: x.official + (x2 ? x2.official : 0), t: x.target + (x2 ? x2.target : 0) };
}
/* Състоянието на човека по текущите grRows / grCalc. */
function grEvenState(id){
  var x = grCalcById(id), x2 = grPairSecond(x), ids = [id].concat(x2 ? [x2.staff.id] : []);
  return { hrs: grEvenHours(x), warn: x.warnings.concat(x2 ? x2.warnings : []), stop: grSubmitIssueList().filter(function(i){ return ids.indexOf(i.id) >= 0; }) };
}
/* Буквите на ids с предложението → състоянието на всеки; grRows / grCalc се връщат винаги. */
function grEvenTrial(ids, edits){
  var rows0 = grRows, calc0 = grCalc, out = {};
  grRows = Object.assign({}, rows0);
  ids.forEach(function(id){
    var r = rows0[id] || {}, L = (r.letters || []).slice();
    while(L.length < calc0.month.days) L.push('');
    edits.forEach(function(e){ L[e.day - 1] = e.to; });
    grRows[id] = Object.assign({}, r, { letters: L, locked: r.locked || {} });
  });
  try { grCalc = grCompute(); ids.forEach(function(id){ out[id] = grEvenState(id); out[id].seven = grEvenSeven(id, edits); out[id].bar = grEvenBar(id, edits); }); }
  finally { grRows = rows0; grCalc = calc0; }
  return out;
}
/* Каквото сметката не показва: 🔒 в тези дни (официалният остава със заключения код) и ред, сменен от колега (не се записва). */
function grEvenBar(id, edits){
  var lk = (grRows[id] || {}).locked || {}, days = edits.filter(function(e){ return !!lk[String(e.day)]; }).map(function(e){ return grChDayLabel(e.day); });
  return (days.length ? ['заключен код (🔒) на ' + days.join(', ')] : []).concat(grConf[id] ? ['редът е сменен от колега — първо „Обнови“'] : []);
}
function grEvenSeven(id, edits){
  var pm = GrafikEngine.monthInfo(grShiftMonth(grMonth, -1), []), L = grRows[id].letters;
  var src = ((grData.prev_rows || []).filter(function(r){ return r.staff_id === id; })[0] || {}).letters || [];
  return edits.filter(function(e){ return grRhythmWork(e.to) && grRhythmSeventh(src, pm, L, e.day - 1, grCalc.month.days); }).map(function(e){ return e.day; });
}
/* Преди / след → какво спира и какво само предупреждава. */
function grEvenJudge(was, now){
  var had = function(list, f){ var m = {}; list.forEach(function(x){ m[f(x)] = 1; }); return function(x){ return !m[f(x)]; }; };
  var key = function(i){ return i.id + '|' + i.k; }, newStop = had(was.stop, key), cut = function(i){ return i.txt.slice(i.txt.indexOf(': ') + 2); };
  var stop = now.bar.concat(now.stop.filter(newStop).map(cut)), wk = function(w){ return w.type + '|' + w.day + '|' + w.text; };   // с деня — „смяна след напускане“ е еднакъв текст
  if(now.seven.length) stop.push('стават 7 или повече поредни работни дни (' + now.seven.map(grChDayLabel).join(', ') + ')');
  var seen = {}, warn = now.warn.filter(had(was.warn, wk)).filter(function(w){
    if(w.type === 'maternity' || (w.type === 'no_weekly_rest' && now.seven.length) || seen[wk(w)]) return false;   // вече са сред спиращите
    return (seen[wk(w)] = 1);
  }).map(function(w){ return grPad(w.day) + '.' + grPad(grCalc.month.month) + ' — ' + w.text; });
  now.stop.filter(function(i){ return !newStop(i); }).forEach(function(i){ warn.push('и след промяната спира „Подай“: ' + cut(i)); });
  return { stop: stop, warn: warn, from: was.hrs, to: now.hrs };
}
/* Всичко за панела: { text } — без предложение, или { edits, me, mates: [{id, on, …}] }. */
function grEvenPlan(){
  var x = grCalcById(grEven.id), h = x && grNormHint(x), L = (grRows[grEven.id] || {}).letters || [];
  if(!h) return { text: 'Редът вече е на нормата.' };
  if(grFiled()) return { text: grHintText(h), why: GR_EVEN_FILED };
  if(!grCanEdit()) return { text: grHintText(h), why: 'графикът е само за преглед' };
  if(!h.days || !h.days.length) return { text: grHintText(h), why: 'няма точно предложение — смени буквите ръчно' };
  var edits = h.days.slice().sort(function(a, b){ return a - b; }).map(function(d){ return { day: d, from: L[d - 1] || '', to: h.kind === 'add' ? h.letter : '' }; });
  var mates = grEvenMates(grEven.id), all = [grEven.id].concat(mates), was = {}, first = grEvenTrial(all, edits), res = {};
  all.forEach(function(id){ was[id] = grEvenState(id); res[id] = grEvenJudge(was[id], first[id]); });
  var on = mates.filter(function(id){ return !grEven.off[id] && !res[id].stop.length; });
  /* Смените и неделята се делят върху целия обект → пробата пак, само с избраните. */
  if(on.length < mates.length){
    var second = grEvenTrial([grEven.id].concat(on), edits);
    [grEven.id].concat(on).forEach(function(id){ res[id] = grEvenJudge(was[id], second[id]); });
  }
  return { edits: edits, add: h.kind === 'add', me: res[grEven.id], mates: mates.map(function(id){ return Object.assign({ id: id, on: on.indexOf(id) >= 0 }, res[id]); }),
    blocked: [grEven.id].concat(on).some(function(id){ return res[id].stop.length > 0; }) };
}
function grEvenSig(){ return JSON.stringify([grStore, grMonth, grData && grData.status, grOfficialOn(), Object.keys(grConf).sort(), Object.keys(grRows).sort().map(function(id){ return [id, grRowKey(grRows[id])]; })]); }
function grEvenOpen(id){
  if(!grData || !grCalc || grLocked()) return;
  if(grEdit){ if(!grCommitEdit()) return; grUpdate(); }   // недописаната буква влиза в сметката
  if(!grCalcById(id)) return;
  grEven = { id: id, sig: grEvenSig(), off: {} };
  grEvenDraw();
}
function grEvenClose(){
  var el = document.getElementById('gr-even');
  if(el) el.parentNode.removeChild(el);
  grEven = null;
  grFocusGrid();
}
function grEvenToggle(id){
  if(!grEven) return;
  if(grEven.off[id]) delete grEven.off[id]; else grEven.off[id] = 1;
  grEvenDraw();
  var box = document.querySelector('.gr-even-mate[data-id="' + id + '"] input');
  if(box) box.focus();                                     // клавиатурата остава на отметката, не на „Откажи“
}
function grEvenHoursHtml(r, add){
  var d = Math.round((r.to.h - r.from.h) * 100) / 100, up = d ? d > 0 : add;
  return '<span class="gr-even-sum" style="font-weight:700;color:' + (up ? '#166534' : '#b91c1c') + ';">' + (up ? '➕ добавя ' : '➖ маха ') + grHrsTxt(Math.abs(d)) + ' ч.</span> → <b>' + grHrsTxt(r.to.h) + ' от ' + grHrsTxt(r.to.t) + '</b>';
}
function grEvenNotes(r){
  return r.stop.map(function(t){ return '<div class="gr-even-stop" style="color:#991b1b;background:#fee2e2;border-radius:6px;padding:3px 8px;margin-top:4px;">🚫 ' + escVal(t) + '</div>'; }).join('') +
    r.warn.map(function(t){ return '<div class="gr-even-warn" style="color:#92400e;background:#fef3c7;border-radius:6px;padding:3px 8px;margin-top:4px;">⚠ ' + escVal(t) + '</div>'; }).join('');
}
function grEvenDraw(){
  var p = grEvenPlan(), s = grStaffById(grEven.id) || {}, old = document.getElementById('gr-even');
  var h = '<h3 style="margin:0 0 8px;font-size:15px;">💡 Изравни — ' + escVal(s.full_name || s.short_name || '') + '</h3>';
  if(!p.edits){
    h += '<div id="gr-even-text">' + escVal(p.text) + '</div>' + (p.why ? '<div id="gr-even-why" style="color:#92400e;margin-top:6px;">' + escVal(p.why) + '</div>' : '');
  } else {
    h += '<div id="gr-even-days">' + p.edits.map(function(e){ return '<div class="gr-even-day">' + escVal(grChDayLabel(e.day)) + ': ' + escVal(e.from || 'празно') + ' → <b>' + escVal(e.to || 'празно') + '</b></div>'; }).join('') + '</div>' +
      '<div id="gr-even-me" style="margin-top:6px;">' + grEvenHoursHtml(p.me, p.add) + grEvenNotes(p.me) + '</div>';
    if(p.mates.length) h += '<div id="gr-even-mates" style="margin-top:10px;border-top:1px solid #e2e8f0;padding-top:8px;"><b>Еднакъв график имат и:</b>' + p.mates.map(function(m){
      var ms = grStaffById(m.id) || {}, no = m.stop.length > 0 && !m.on;
      return '<div class="gr-even-mate" data-id="' + escAttrVal(m.id) + '" style="margin-top:6px;"><label style="cursor:' + (no ? 'not-allowed' : 'pointer') + ';"><input type="checkbox" style="width:auto;"' + (m.on ? ' checked' : '') + (no ? ' disabled' : '') +
        ' onchange="grEvenToggle(\'' + escAttrVal(m.id) + '\')"> ' + escVal(ms.full_name || ms.short_name || '') + '</label> · ' + grEvenHoursHtml(m, p.add) + grEvenNotes(m) + '</div>';
    }).join('') + '</div>';
    if(p.blocked) h += '<div id="gr-even-blocked" style="color:#991b1b;margin-top:8px;">„Приложи“ е спряно заради отбелязаното с 🚫 — избери дните ръчно.</div>';
  }
  h += '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;"><button class="btn" id="gr-even-no" onclick="grEvenClose()">' + (p.edits ? 'Откажи' : 'Затвори') + '</button>' +
    (p.edits ? '<button class="btn btn-green" id="gr-even-yes" onclick="grEvenApply()"' + (p.blocked ? ' disabled style="opacity:.5;cursor:not-allowed;"' : '') + '>Приложи</button>' : '') + '</div>';
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-even" style="background:rgba(0,0,0,.12);" onclick="if(event.target===this)grEvenClose()" onkeydown="if(event.key===\'Escape\')grEvenClose()">' +
    '<div id="gr-even-box" role="dialog" aria-label="Изравни" tabindex="-1" style="outline:none;position:fixed;width:400px;max-width:94vw;max-height:80vh;overflow:auto;background:#fff;border-radius:10px;padding:14px 16px;font-size:13px;box-shadow:0 8px 28px rgba(0,0,0,.3);">' + h + '</div></div>');
  /* До реда: под 💡, а няма ли място — над него; винаги в екрана. */
  var box = document.getElementById('gr-even-box'), at = document.querySelector('#gr-row-' + grEven.id + ' .gr-hint'), b = box.getBoundingClientRect();
  var a = at ? at.getBoundingClientRect() : { left: 40, right: 40, top: 80, bottom: 80 };
  var top = a.bottom + 6 + b.height <= window.innerHeight ? a.bottom + 6 : a.top - 6 - b.height;
  box.style.top = Math.max(8, Math.min(top, window.innerHeight - b.height - 8)) + 'px';
  box.style.left = Math.max(8, Math.min(a.right - b.width, window.innerWidth - b.width - 8)) + 'px';
  document.getElementById('gr-even-no').focus();           // клавишите да не отиват в мрежата зад панела
}
function grEvenApply(){
  if(!grEven) return;
  if(grLocked() || grEven.sig !== grEvenSig()){ grEvenClose(); toast('Графикът се смени междувременно — отвори 💡 пак.', '#dc2626'); return; }
  var p = grEvenPlan();
  if(!p.edits || p.blocked) return;
  var ids = [grEven.id].concat(p.mates.filter(function(m){ return m.on; }).map(function(m){ return m.id; })), n = 0;
  grEvenClose();
  var open = grUndoReveal(ids.map(function(id){ return { id: id }; }));   // човек в сгънат сектор — секторът се разгъва
  grVisible.forEach(function(s, r){
    if(ids.indexOf(s.id) >= 0) p.edits.forEach(function(e){ if(grSetCell(r, e.day - 1, e.to)) n++; });
  });
  if(!n){ if(open) grRender(); return; }
  grRecalc();
  if(open) grRender(); else grUpdate();
  if(grSaveSoon() === false) return;
  toast('Изравнено: ' + n + (n === 1 ? ' клетка' : ' клетки') + (ids.length > 1 ? ' при ' + ids.length + ' души' : '') + '. ' + (grOfficialOn() ? 'Връщане — „✎ Буквите“, после „↶ Назад“.' : 'Връщане — „↶ Назад“ (Ctrl+Z).'));
}
/* Предупрежденията — таблица по категории с прости думи (етап А3, 23.11.2026; решение на Тенчо:
   „Неделя / празник“ — в „Почивки и празници“; каквото спира „Подай“ — с 🚫 във всяка категория).
   🚫 = същото като grSubmitIssues: извън нормата, празен ред, число без код, ЛД в неделя.
   Категория „Отпуски“ — за етап В (фирмената политика); празна категория не се показва. */
var GR_WARN_CATS = [['over', 'Над нормата'], ['under', 'Под нормата'], ['leave', 'Отпуски'], ['missing', 'Липсват данни'], ['rest', 'Почивки и празници']];
var GR_WARN_CAT = { week_over_56: 'over', shift_over_12: 'over', daily_rest: 'rest', no_weekly_rest: 'rest', sunday_ld: 'rest', holiday: 'rest',
  before_hire: 'missing', after_leave: 'missing', unknown: 'missing', no_contract: 'missing', maternity: 'missing', pair_letter: 'missing', hours_nocode: 'missing',
  int_shift_over_12: 'over', int_week_over_56: 'over', off_week_over_56: 'over' };   // 16.12.2026: по работния график (вътрешните часове) — не спират
var GR_WARN_TODO = {
  week_over_56: 'махни смяна или сложи по-кратка в тази седмица',
  shift_over_12: 'избери по-кратка смяна',
  int_shift_over_12: 'по работния график (вътрешните часове) — провери; не спира „Подай“',
  off_week_over_56: 'официалният — най-много 56 ч. на седмица; спира „Подай“, освен ако часовете вече са отработени',
  int_week_over_56: 'по работния график (вътрешните часове) — провери седмицата; не спира „Подай“',
  daily_rest: 'смени едната смяна — между двете трябват поне 12 ч. почивка',
  no_weekly_rest: 'сложи почивни дни — поне 36 ч. почивка подред в седмицата',
  sunday_ld: 'смени ЛД със ЗД',
  holiday: 'провери дали човекът наистина работи на празника',
  before_hire: 'махни смяната или поправи „Назначен на“ в 👥 Персонал',
  after_leave: 'махни смяната или поправи „Напуснал на“ в 👥 Персонал',
  unknown: 'избери буква от списъка (▾)',
  no_contract: 'админ: букви за този договор (Администрация → 📆 График)',
  maternity: 'махни буквата (Delete) — денят е в майчинство; или поправи периода в 👥 Персонал',
  hours_nocode: 'админ: букви за този договор (Администрация → 📆 График) — без тях числото няма смяна в официалния'
};
function grWarnItems(){
  var list = [], M = grCalc.month, dm = function(d){ return grPad(d) + '.' + grPad(M.month); };
  grCalc.rows.forEach(function(x){
    var name = grPairName(x.staff), fol = grPairFollower(x);   // т.5: при двойка — с длъжността
    var er = fol ? '' : grEmptyRow(x);                           // вторият следва първия — празният ред е там
    if(er) list.push({ cat: 'missing', t: 'norow', name: name, day: '—', what: er, todo: 'попълни реда; ако човекът не работи този месец — „Назначен на“ / „Напуснал на“ в 👥 Персонал', block: true });
    if(!er && x.under_norm && !fol){                            // разрешено под нормата (16.12.2026): не спира, в свитата група
      list.push({ cat: 'under', t: 'under_norm', name: name, day: 'месеца',
        what: grOffHrs(x.official, x.holidayHours) + ' по график, целта е ' + grHrsTxt(x.target) + ' ч. (' + grHrsTxt(x.diff) + ') — ' + grUnormTxt(x),
        todo: 'не спира „Подай“ — изключението се маха в 👥 Персонал (регионален / admin) или от реда (ТРЗ)', block: false });
    }
    if(!GrafikEngine.rowNormOk(x)){                            // правило 3 (15.12.2026): до 3 ч. под нормата — не е предупреждение
      var ht = er ? '' : grHintText(grNormHint(x, true));
      list.push({ cat: x.diff > 0 ? 'over' : 'under', t: 'norm', name: name, day: 'месеца',
        what: grOffHrs(x.official, x.holidayHours) + ' по график, целта е ' + grHrsTxt(x.target) + ' ч. (' + (x.diff > 0 ? '+' : '') + grHrsTxt(x.diff) + ')',
        todo: (ht ? '💡 ' + ht : x.diff > 0 ? 'махни смени' : 'добави смени') + (x.reachable ? '' : ' (изравняването не намира точна комбинация — смени буквите ръчно)'), block: true });
    }
    /* Число в клетката (10.12.2026): с код за деня — наред; от 16.12.2026 без код → обикновената смяна по договора
       (GrafikEngine.officialCode); 'hours_nocode' (спира „Подай“) остава само за договор без букви. */
    var seen = {};
    x.warnings.forEach(function(w){
      var key = w.type + ':' + w.day;
      if(seen[key]) return; seen[key] = 1;
      list.push({ cat: GR_WARN_CAT[w.type] || 'missing', t: w.type === 'hours_nocode' ? 'hours' : w.type, name: name, d: w.day, day: dm(w.day), what: w.text, todo: GR_WARN_TODO[w.type] || '', block: w.type === 'sunday_ld' || w.type === 'maternity' || w.type === 'pair_letter' || w.type === 'hours_nocode' });
    });
    /* Етап В — отпуските по фирмената политика: само предупреждение (без 🚫). */
    (x.leave || []).forEach(function(w){
      var pol = grLeave.policy || GrafikEngine.leavePolicy(null);
      list.push({ cat: 'leave', t: w.type, name: name, day: dm(w.day), what: w.text,
        todo: w.type === 'leave_series' ? 'сложи работен ден между отпуските — до ' + pol.max_consecutive + ' поредни дни О'
          : w.type === 'leave_total' ? 'намали отпуска през лятото — до ' + pol.max_total + ' дни О общо'
          : 'само предупреждение — по ВТР чл. 22 отпуск се ползва след 4 месеца стаж; провери с ТРЗ' });
    });
  });
  (grCalc.notes || []).forEach(function(n){ list.push({ cat: 'missing', t: 'month', name: '—', day: '—', what: n, todo: 'нищо — само за сведение' }); });
  return list;
}
/* Групиране (решение на Тенчо 16.12.2026, сесия grafik-preduprezhdenia — само показване, правилата
   за „Подай“ са в grSubmitIssues и не се пипат): едно и също предупреждение на един човек в много
   дни → ЕДИН ред с броя и списъка на дните; различни причини → отделни редове. Горе — само 🚫
   (обобщение по ХОРА), под тях — категориите, които не спират „Подай“, свити по подразбиране;
   отворено/свито се помни в grWarnOpen (паметта на страницата, не localStorage). */
var grWarnOpen = {};
function grWarnGroups(list){
  var out = [], by = {};
  list.forEach(function(x){
    var key = [x.name, x.t, x.cat, x.block ? 1 : 0, x.todo, x.d ? '' : x.what].join('\u0001');
    var g = by[key];
    if(!g){ g = by[key] = { cat: x.cat, t: x.t, name: x.name, block: !!x.block, todo: x.todo, items: [] }; out.push(g); }
    g.items.push(x);
  });
  out.forEach(function(g){
    var one = g.items.length === 1;
    g.days = g.items.filter(function(x){ return x.d; }).map(function(x){ return x.d; });
    g.day = one ? g.items[0].day : g.days.length + ' дни: ' + g.days.map(grPad).join(', ');
    g.what = one ? g.items[0].what : grWarnMergeText(g.items.map(function(x){ return x.what; }));
  });
  return out;
}
/* Текстът на сгрупирания ред: еднаквите — веднъж; датата вътре („6 ч. на 03.11 — …“) пада, защото
   дните са в колоната; различаващото се в „…“ или водещото число — изброено („„9“, „7“ не стават …“). */
function grWarnMergeText(texts){
  var uniq = function(a){ var s = {}; return a.filter(function(t){ if(s[t]) return false; s[t] = 1; return true; }); };
  var u = uniq(texts.map(function(t){ return t.replace(/ на \d\d\.\d\d/g, ''); }));
  if(u.length === 1) return u[0];
  var pats = [   // [регекс с една група, как се пише изброеното]
    [/„([^“]*)“/, function(v){ return v.map(function(x){ return '„' + x + '“'; }).join(', '); }],
    [/^([\d,]+) ч\./, function(v){ return v.join(', ') + ' ч.'; }]
  ];
  for(var i = 0; i < pats.length; i++){
    var re = pats[i][0], vals = [], shape = null, same = true;
    u.forEach(function(t){
      var m = t.match(re), sh = m ? t.replace(re, '\u0002') : null;
      if(!m || (shape !== null && sh !== shape)) same = false;
      if(m){ shape = sh; vals.push(m[1]); }
    });
    if(same) return shape.replace('\u0002', pats[i][1](uniq(vals))).replace(' не става ', ' не стават ');
  }
  return u.join('; ');
}
function grWarnToggle(sec){
  grWarnOpen[sec] = !grWarnOpen[sec];
  var wb = document.getElementById('gr-warn-box');
  if(wb) wb.innerHTML = grWarningsHtml(true);
}
function grWarnPeople(groups){
  var s = {}, n = 0;
  groups.forEach(function(g){ if(g.block && !s[g.name]){ s[g.name] = 1; n++; } });
  return n;
}
function grWarningsHtml(forceOpen){
  var list = grWarnItems();
  if(!list.length) return '';
  var groups = grWarnGroups(list), blk = groups.filter(function(g){ return g.block; }), np = grWarnPeople(groups);
  var npTxt = np === 1 ? '1 човек спира „Подай“' : np + ' души спират „Подай“';
  var td = 'style="padding:3px 6px;border-bottom:1px solid #e2e8f0;vertical-align:top;"';
  var rowHtml = function(g, sec, hide){
    return '<tr class="gr-warn gr-warn-' + escAttrVal(g.t) + '" data-cat="' + g.cat + '" data-sec="' + sec + '"' + (g.block ? ' data-block="1"' : '') + ' data-n="' + g.items.length + '"' + (hide ? ' style="display:none;"' : '') + '><td ' + td + '>' + (g.block ? '<span title="Спира „Подай“">🚫</span> ' : '') + escVal(g.name) + '</td><td ' + td + ' class="gr-w-day">' + escVal(g.day) + '</td>' +
      '<td ' + td + ' class="gr-w-what">' + escVal(g.what) + '</td><td ' + td + ' class="gr-w-todo">' + escVal(g.todo) + '</td></tr>';
  };
  var h = '<details class="card" id="gr-warnings" style="border-left:4px solid #f59e0b;"' + (forceOpen || blk.length || groups.length <= 12 ? ' open' : '') + '><summary style="cursor:pointer;font-weight:600;">⚠ Предупреждения (' + groups.length + ')' +
    (np ? ' <span class="gr-w-np" style="color:#dc2626;">· 🚫 ' + npTxt + '</span>' : '') + '</summary>' +
    '<div class="tbl-wrap"><table id="gr-warn-tbl" style="border-collapse:collapse;font-size:12px;margin-top:6px;width:100%;"><thead><tr><th ' + td + '>Служител</th><th ' + td + '>Ден</th><th ' + td + '>Какво</th><th ' + td + '>Какво да направиш</th></tr></thead><tbody>';
  if(blk.length){
    h += '<tr class="gr-wcat gr-wcat-block" data-cat="block" data-sec="block"><td colspan="4" style="padding:6px 6px 3px;background:#fee2e2;color:#991b1b;font-weight:700;">🚫 ' + escVal(npTxt) + ' — оправи тези, за да подадеш</td></tr>';
    blk.forEach(function(g){ h += rowHtml(g, 'block', false); });
  }
  GR_WARN_CATS.forEach(function(c){
    var items = groups.filter(function(g){ return !g.block && g.cat === c[0]; });
    if(!items.length) return;
    var open = !!grWarnOpen[c[0]];
    h += '<tr class="gr-wcat" data-cat="' + c[0] + '" data-sec="' + c[0] + '" data-open="' + (open ? 1 : 0) + '" onclick="grWarnToggle(\'' + c[0] + '\')" style="cursor:pointer;" title="Не спира „Подай“ — клик: покажи / скрий"><td colspan="4" style="padding:6px 6px 3px;background:#f1f5f9;font-weight:700;">' + escVal(c[1]) + ' (' + items.length + ')' +
      ' <span class="gr-wcat-tog" style="color:#64748b;font-weight:400;">· ' + (open ? '▾ скрий' : '▸ покажи') + '</span></td></tr>';
    items.forEach(function(g){ h += rowHtml(g, c[0], !open); });
  });
  return h + '</tbody></table></div></details>';
}

/* ─── Навигация ────────────────────────────────────────── */
/* Първо запис на текущия обект/месец, ПОСЛЕ смяната — иначе чакащите редове
   тръгват с новия обект. Откаже ли човекът да изостави незаписаното — остава. */
function grPickStore(v){
  if(!grAttLeaveOk()){ grRender(); return Promise.resolve(); }
  grSwitchStart();
  return grFlushThen(function(){ grLeaving = false; grUndoReset(); grStore = v; grSel = { r: 0, d: 0 }; grAnc = null; grDrop = false; return grView === 'att' ? grAttShow() : grView === 'staff' && grStaffTrz() ? grRender() : grLoadMonth(); }, function(){ grLeaving = false; grRender(); });
}
function grGoMonth(n){
  if(!grAttLeaveOk()) return Promise.resolve();
  if(grView === 'att') grAttDate = '';   // друг месец — „днес“ в него (или най-близкият ден)
  grSwitchStart();
  return grFlushThen(function(){ grLeaving = false; grUndoReset(); grMonth = grShiftMonth(grMonth, n); grSel = { r: 0, d: 0 }; grAnc = null; grDrop = false; return grView === 'overview' ? grLoadOverview() : grView === 'att' ? grAttShow() : grView === 'staff' && grStaffTrz() ? grRender() : grLoadMonthTrz(); }, function(){ grLeaving = false; grRender(); });
}
/* Преди смяната: недописаното („О“ чака „О4“) се записва в стария месец; после — нищо, докато не дойде новият. */
function grSwitchStart(){
  if(grEdit && grCellEdit() && grCalc) grCommitEdit();
  grEdit = ''; grFill = null; grDrag = null;
  grLeaving = true;
  grLoadingShow();
}
/* Обзорът е за всички обекти и тегли сам; от него към графика / персонала — графикът на
   grStore за grMonth наново (месецът може да е сменен в обзора). */
function grSetView(v){
  if(grView === 'att' && v !== 'att' && !grAttLeaveOk()) return;   // незаписаните отметки — и към „Обекти“
  if(v === 'overview'){
    if(!grCanOverview()) return;
    return grFlushThen(function(){ grView = 'overview'; grEdit = ''; return grLoadOverview(); });
  }
  if(v === 'att' && !grStore) return;
  if(v === 'docs'){ if(!grCanDocs()) return; grDocs = null; }   // всяко отваряне — списъкът наново
  if(v === 'shifts'){
    if(!grCanShifts()) return;
    return grFlushThen(function(){ grView = 'shifts'; grEdit = ''; return grShiftsShow(); });
  }
  if(v === 'staff'){ grStX = null; grEgnEditId = ''; grEgnImp = null; }   // всяко отваряне — наново
  if(v === 'staff' && grStaffTrz()){
    if(!grStore) grStore = (grScopeStores()[0] || {}).name || '';
    if(!grStore) return;
    return grFlushThen(function(){ grView = 'staff'; grEdit = ''; grData = null; ++grLoadSeq; grRender(); });
  }
  var from = grView;
  grView = v; grEdit = ''; grAnc = null; grDrop = false;
  if(v === 'att') return grAttShow();
  if(from === 'overview' || from === 'shifts' || !grData) return grLoadMonthTrz();
  grRender();
}
function grSelect(r, d, ev){
  if(grDragJust){ grDragJust = false; return; }          // кликът след влачене — изборът остава
  /* Втори клик в същата избрана клетка — без рендер: двойният клик (списъкът) пада върху
     елемента от втория клик; прерисуван, той вече е откачен от страницата. */
  if(!(ev && ev.shiftKey) && !grAnc && !grDrop && !grEdit && grSel.r === r && grSel.d === d && document.getElementById('gr-c-' + r + '-' + d)){ grFocusGrid(); return; }
  grCommitEdit(); grDrop = false;
  if(ev && ev.shiftKey) grAnc = grShiftFrom('cell');
  else grAnc = null;
  grSel = { r: r, d: d }; grUpdate();
}
/* Цял ред / колона / месец (22.12.2026). Активната клетка (grSel) е в началото — писането след избора почва
   от първия ден / първия човек; котвата е в края. Shift — от котвата до кликнатото. Само видимите хора (grVisible). */
function grSelectBlock(r0, d0, r1, d1){
  grCommitEdit(); grDrop = false;
  grSel = { r: r0, d: d0 }; grAnc = { r: r1, d: d1 };
  grUpdate();
}
/* Котвата за Shift+клик. При цял ред / колона тя е в края на блока — към друг вид избор се тръгва от началото му. */
function grShiftFrom(kind){
  var a = grAnc || grSel, rg = grRange();
  var row = rg.multi && rg.d0 === 0 && rg.d1 === grCalc.month.days - 1, col = rg.multi && rg.r0 === 0 && rg.r1 === grVisible.length - 1;
  return { r: col && !row && kind !== 'col' ? 0 : a.r, d: row && !col && kind !== 'row' ? 0 : a.d };
}
function grSelectRow(r, ev){
  if(!grCellEdit() || !grCalc || !grVisible[r]) return;
  grSelectBlock(r, 0, ev && ev.shiftKey ? grShiftFrom('row').r : r, grCalc.month.days - 1);
}
function grSelectCol(d, ev){
  if(!grCellEdit() || !grCalc || !grVisible.length) return;
  grSelectBlock(0, d, grVisible.length - 1, ev && ev.shiftKey ? grShiftFrom('col').d : d);
}
/* Маркиране с мишката (като в Excel, 18.12.2026): натискане в клетка + влачене = правоъгълник между
   клетката на натискането (grAnc) и тази под мишката (grSel); пускането приключва. Само в чернова с
   право за писане (grCellEdit) и не на телефона. Квадратчето (grFillStart), списъкът и ▾ — свои. */
function grDragStart(e){
  if(!e || e.button || e.shiftKey || grFill || !grCalc || !grCellEdit() || grIsMobile()) return;
  var t = e.target;
  if(!t || !t.closest || t.closest('.gr-fill,.gr-drop,.gr-drop-btn')) return;
  var td = t.closest('td.gr-c');
  if(!td) return;
  grDrag = { r: +td.getAttribute('data-r'), d: +td.getAttribute('data-d'), moved: false };
  grDragJust = false;
  document.addEventListener('mouseup', grDragEnd);
}
function grDragOver(e){
  if(!grDrag) return;
  // Пускането е изпуснато (извън прозореца, alert / модал по средата) — бутонът вече не е натиснат: край.
  if(e.buttons === 0){ grDrag = null; document.removeEventListener('mouseup', grDragEnd); return; }
  var td = e.target && e.target.closest ? e.target.closest('td.gr-c') : null;
  if(!td) return;
  var r = +td.getAttribute('data-r'), d = +td.getAttribute('data-d');
  if(!grDrag.moved && r === grDrag.r && d === grDrag.d) return;   // още в клетката на натискането
  if(grDrag.moved && grSel.r === r && grSel.d === d) return;       // същата клетка — без рендер
  if(!grDrag.moved){
    // Първото излизане от клетката: недописаното се записва (както при Shift+клик); непозната стойност — спира.
    if(!grCommitEdit()){ grDrag = null; document.removeEventListener('mouseup', grDragEnd); grUpdate(); return; }
    grDrop = false;
  }
  grDrag.moved = true;
  grAnc = { r: grDrag.r, d: grDrag.d }; grSel = { r: r, d: d };
  grUpdate();
}
function grDragEnd(){
  document.removeEventListener('mouseup', grDragEnd);
  var g = grDrag;
  grDrag = null;
  if(!g || !g.moved) return;
  grDragJust = true;                                      // кликът (ако дойде) е от това пускане
  setTimeout(function(){ grDragJust = false; }, 0);
  grFocusGrid();
}
/* т.5: изборът — правоъгълникът между котвата и избраната клетка. */
function grRange(){
  var fb = grFixOn() ? grFixBox() : null;                  // 24.12.2026: официалният — изборът за поправки (Ctrl+C)
  if(fb) return fb;
  var a = grAnc || grSel;
  return { r0: Math.min(a.r, grSel.r), r1: Math.max(a.r, grSel.r), d0: Math.min(a.d, grSel.d), d1: Math.max(a.d, grSel.d), multi: !!grAnc && (a.r !== grSel.r || a.d !== grSel.d) };
}
function grRangeText(){
  var rg = grRange(), out = [];
  for(var r = rg.r0; r <= rg.r1; r++){
    var L = (grRows[grVisible[r].id] || { letters: [] }).letters || [], line = [];
    for(var d = rg.d0; d <= rg.d1; d++) line.push(L[d] || '');
    out.push(line.join('\t'));
  }
  return out.join('\r\n');
}
/* Ctrl+C: текст с табулации (Excel го поставя по клетки). Става и за потребителя, който само чете. */
function grCopy(e){
  if(!grData || grView !== 'grid' || !grCalc || !grVisible.length) return;
  if(e.target && e.target.id === 'gr-drop-sel') return;
  var cd = e.clipboardData || window.clipboardData;
  if(!cd) return;
  e.preventDefault();
  cd.setData(e.clipboardData ? 'text/plain' : 'Text', grRangeText());
  grCopyToast();
}
function grCopyToast(){
  var rg = grRange(), n = (rg.r1 - rg.r0 + 1) * (rg.d1 - rg.d0 + 1);
  toast('Копирани ' + n + (n === 1 ? ' клетка.' : ' клетки.'));
}
/* т.6: квадратчето в долния десен ъгъл — дърпане надясно повтаря избраното по дните,
   всеки ред своя шаблон (2 на 2, 5+2 …). Докато се дърпа — само рамка; записът е при пускане. */
function grFillStart(e){
  if(!grCellEdit() || !grCalc) return;
  if(e.preventDefault) e.preventDefault();
  if(e.stopPropagation) e.stopPropagation();
  grCommitEdit();
  var rg = grRange();
  grFill = { r0: rg.r0, r1: rg.r1, d0: rg.d0, d1: rg.d1, to: rg.d1 };
  document.addEventListener('mouseup', grFillEnd);
}
function grFillOver(e){
  if(!grFill) return;
  var td = e.target && e.target.closest ? e.target.closest('td.gr-c') : null;
  if(!td) return;
  grFill.to = +td.getAttribute('data-d');                // наляво (≤ d1) — нищо: рамка и запис само надясно
  Array.prototype.forEach.call(document.querySelectorAll('#gr-grid td.gr-fillto'), function(c){ c.classList.remove('gr-fillto'); c.style.outline = ''; });
  for(var r = grFill.r0; r <= grFill.r1; r++) for(var d = grFill.d1 + 1; d <= grFill.to; d++){
    var c = document.getElementById('gr-c-' + r + '-' + d);
    if(c){ c.classList.add('gr-fillto'); c.style.outline = '1px dashed #2563eb'; c.style.outlineOffset = '-2px'; }
  }
}
function grFillEnd(){
  document.removeEventListener('mouseup', grFillEnd);
  var f = grFill;
  grFill = null;
  if(!f) return;
  if(f.to <= f.d1){ grUpdate(); return; }
  var len = f.d1 - f.d0 + 1, n = 0;
  grRestStart();
  for(var r = f.r0; r <= f.r1; r++){
    var L = ((grRows[grVisible[r].id] || {}).letters || []).slice();
    for(var d = f.d1 + 1; d <= f.to; d++) if(grSetCell(r, d, L[f.d0 + (d - f.d0) % len] || '')) n++;
  }
  grSel = { r: f.r0, d: f.d0 }; grAnc = { r: f.r1, d: f.to };   // изборът — целият попълнен правоъгълник
  if(n){ grRecalc(); if(grSaveSoon() === false){ grRestTail(); return; } }
  grUpdate();
  var rt = grRestTail();
  toast((n ? 'Попълнени ' + n + ' клетки.' : rt.bad ? 'Нищо не е попълнено.' : 'Нищо не се промени — клетките вече са такива.') + rt.txt, rt.bad ? '#dc2626' : undefined);
}
/* т.4: списъкът в клетката (като валидацията в Excel) — двоен клик, ▾ или Alt+↓. */
function grDropOpen(r, d){
  if(!grCellEdit() || !grCalc) return;
  grCommitEdit();
  grAnc = null; grSel = { r: r, d: d }; grDrop = true;
  grUpdate();
}
function grDropHtml(r){
  var cur = ((grRows[grVisible[r].id] || {}).letters || [])[grSel.d] || '';
  var opts = [''].concat(grAllowedLetters());
  // т.5: от 17.12.2026 (решение на Тенчо) човекът с 2 договора пише всяка буква / число — без филтър
  var up = grVisible.length > 6 && r >= grVisible.length - 5;       // долните редове — нагоре
  return '<div class="gr-drop" style="position:absolute;' + (up ? 'bottom:100%;' : 'top:100%;') + 'left:0;z-index:6;background:#fff;border:1px solid #94a3b8;box-shadow:0 4px 12px rgba(0,0,0,.18);text-align:left;">' +
    '<select id="gr-drop-sel" size="' + Math.min(opts.length, 12) + '" onclick="event.stopPropagation();grDropPick()" onkeydown="grDropKey(event)" style="font-size:12px;min-width:96px;border:none;outline:none;">' +
    opts.map(function(l){ return '<option value="' + escAttrVal(l) + '"' + (l === cur ? ' selected' : '') + '>' + escVal(l || '— празно —') + '</option>'; }).join('') + '</select></div>';
}
function grDropPick(){
  var sl = document.getElementById('gr-drop-sel');
  if(!sl || !grDrop) return;
  var v = sl.value;
  grDrop = false;
  if(grSetCell(grSel.r, grSel.d, v)){ grRecalc(); grSaveSoon(); }
  grUpdate();
}
function grDropKey(e){
  if(e.stopPropagation) e.stopPropagation();               // стрелките са за списъка, не за мрежата
  if(e.key === 'Enter'){ e.preventDefault(); grDropPick(); return; }
  if(e.key === 'Escape' || e.key === 'Tab'){ e.preventDefault(); grDrop = false; grUpdate(); }
}
function grFocusGrid(){ var t = document.getElementById('gr-grid'); if(t && t.focus) try { t.focus({ preventScroll: true }); } catch(e){ t.focus(); } }

/* ─── Въвеждане ────────────────────────────────────────── */
/* 23.12.2026 (Тенчо, за да има по-малко поправки на ТРЗ): grRestAbs / grRestNo / grRestDate са ТЕКСТ В ТЕКСТ и в grafik-api/rest-rule.js
   (tests/grafik-otsastvie-pochiven.test.js). Завареното не се пипа: отказва се само ново въвеждане. */
var GR_REST_ABS_TXT = 'Отпуска / отсъствие по молба не се пише в почивен или празничен ден — денят остава почивка.';
var GR_REST_DOC_TXT = 'В официалния график се отразяват само работните дни.';
function grRestAbs(date, a){
  /* Отпуск / отсъствие по молба (О, НО / Н, С, Д, А) в събота, неделя или официален празник (решение на Тенчо 23.12.2026):
     не се въвежда — денят остава почивка. Б и Майч (по документ) — може. Празниците — като GrafikEngine.holidays: датата
     и „ползваният ден“ (празник в събота / неделя → следващият работен ден). Ръчните почивни дни не са тук. */
  if(['О', 'НО', 'Н', 'С', 'Д', 'А'].indexOf(a) < 0) return false;
  return grRestDate(date);
}
function grRestNo(date, a, codes, list){
  /* Отказва се само почивен / празничен ден БЕЗ смяна в официалния (решение на Тенчо 23.12.2026): codes — официалните
     кодове на човека за деня (подаден месец, с поправката на ТРЗ; при 2 договора — и на двата), list — кодовете от ВТР. */
  return grRestAbs(date, a) && !(codes || []).some(function(c){
    return !!c && (list || []).some(function(k){ return !!k && k.code === c && k.kind !== 'absence'; });
  });
}
function grRestDate(date){
  var y = +String(date).slice(0, 4), DAY = 86400000, t = Date.parse(date + 'T00:00:00Z');
  var wend = function(x){ var w = new Date(x).getUTCDay(); return w === 0 || w === 6; };
  if(wend(t)) return true;
  var k = (19 * (y % 19) + 15) % 30, n = k + (2 * (y % 4) + 4 * (y % 7) - k + 34) % 7 + 114;
  var easter = Date.UTC(y, Math.floor(n / 31) - 1, n % 31 + 1) + 13 * DAY, prev = 0;
  return [Date.UTC(y, 0, 1), Date.UTC(y, 2, 3), easter - 2 * DAY, easter + DAY, Date.UTC(y, 4, 1), Date.UTC(y, 4, 6), Date.UTC(y, 4, 24),
    Date.UTC(y, 8, 6), Date.UTC(y, 8, 22), Date.UTC(y, 11, 24), Date.UTC(y, 11, 25), Date.UTC(y, 11, 26)].some(function(d){
    var used = d;
    if(wend(d) || d <= prev){ used = Math.max(d, prev); do { used += DAY; } while(wend(used)); }
    prev = used;
    return t === d || t === used;
  });
}
/* Подаден месец: официалните кодове за деня — от снимката с поправките на ТРЗ, и на другия договор. */
function grRestAt(staffId, day, a){
  var iso = grMonth + '-' + grPad(day);
  if(!grRestAbs(iso, a)) return false;
  var mate = grPairMate(grStaffById(staffId) || {}), ids = [staffId].concat(mate ? [mate.id] : []);
  var rows = grFixApply(grChSnapRows(), grFixesAll()).filter(function(r){ return ids.indexOf(r.staff_id) >= 0; });
  return grRestNo(iso, a, rows.map(function(r){ return (r.codes || [])[day - 1] || ''; }), ((grData && grData.setup) || {}).codes);
}
function grRestDoc(date, a){ return (a === 'Б' || a === 'Майч') && grRestDate(date); }   // по документ — може, със сивия ред
function grRestDocHtml(on){ return on ? '<div class="gr-rest-doc" style="font-size:12px;color:#64748b;margin-top:3px;">' + escVal(GR_REST_DOC_TXT) + '</div>' : ''; }
function grRestDd(iso){ return iso.slice(8, 10) + '.' + iso.slice(5, 7); }
/* Много клетки наведнъж (поставяне, попълване): отказаните дни се събират и се казват в общото съобщение. */
var grRestHits = null;
function grRestStart(){ grRestHits = { no: [], doc: 0 }; }
function grRestTail(){
  var h = grRestHits || { no: [], doc: 0 };
  grRestHits = null;
  var days = h.no.filter(function(x, i){ return h.no.indexOf(x) === i; }).sort();
  return { bad: !!days.length, txt: (days.length ? ' Пропуснати: ' + h.no.length + ' (' + days.join(', ') + '). ' + GR_REST_ABS_TXT : '') + (h.doc ? ' ' + GR_REST_DOC_TXT : '') };
}
function grSetCell(r, d, value){
  if(grLocked()) return false;                             // последната преграда: списъкът, дърпането, ритъмът
  var s = grVisible[r];
  if(!s) return false;
  var row = grRows[s.id] || (grRows[s.id] = { letters: [], locked: {} });
  while(row.letters.length < grCalc.month.days) row.letters.push('');
  if(row.letters[d] === value) return false;
  if(grCorrStop(s.id, d + 1)) return false;                 // корекция: само от утре нататък
  if(grPairPart(s) === 2){ toast('Вторият договор следва първия — пиши в реда на ' + (s.full_name || s.short_name || '') + ' (първия договор).', '#dc2626'); return false; }   // т.5
  if(value && GrafikEngine.inMaternity(s, grCalc.month.dates[d])){ toast(grCalc.month.dates[d].slice(8, 10) + '.' + grCalc.month.dates[d].slice(5, 7) + ' е в майчинство — смяна не се слага (👥 Персонал).', '#dc2626'); return false; }
  var iso = grCalc.month.dates[d];
  if(grRestAbs(iso, value) && !grExtraWork(grData && grData.setup)[value]){
    if(grRestHits) grRestHits.no.push(grRestDd(iso)); else toast(GR_REST_ABS_TXT, '#dc2626');
    return false;
  }
  if(grRestDoc(iso, value)){ if(grRestHits) grRestHits.doc++; else if(!grUndoing) toast(GR_REST_DOC_TXT, '#64748b'); }
  grUndoRec(s.id, d, 'L', row.letters[d], value);
  row.letters[d] = value;
  grDirty[s.id] = true;
  grTouched[r] = 1;
  return true;
}
function grCommitEdit(){
  if(!grEdit) return true;
  var v = grNormalize(grEdit);
  grEdit = '';
  if(v === null){ toast(grLetterSeasonMsg(grNormalizeLast) || ('Непозната стойност. Позволени: ' + grAllowedLetters().join(', ') + ' или число от 0,5 до 24 (през 0,5 — 10,5).'), '#dc2626'); return false; }
  if(grSetCell(grSel.r, grSel.d, v)){ grRecalc(); if(grSaveSoon() === false) return false; }
  return true;
}
function grMove(dr, dd){
  var M = grCalc.month, r = grSel.r + dr, d = grSel.d + dd;
  if(d >= M.days){ d = 0; r++; }
  if(d < 0){ d = M.days - 1; r--; }
  r = Math.max(0, Math.min(grVisible.length - 1, r));
  grSel = { r: r, d: d };
}
/* Shift+стрелки — без прескачане на следващия ред (за разлика от стрелките). */
function grMoveClamp(dr, dd){
  grSel = { r: Math.max(0, Math.min(grVisible.length - 1, grSel.r + dr)), d: Math.max(0, Math.min(grCalc.month.days - 1, grSel.d + dd)) };
}
/* Клавишът с Ctrl: латинската буква; на кирилица — по мястото на клавиатурата (e.code). */
function grCtrlKey(e){
  var k = String(e.key || '').toLowerCase();
  if(/^[a-z]$/.test(k)) return k;
  var m = /^Key([A-Z])$/.exec(e.code || '');
  return m ? m[1].toLowerCase() : '';
}
function grClearRange(){
  var rg = grRange(), n = 0;
  for(var r = rg.r0; r <= rg.r1; r++) for(var d = rg.d0; d <= rg.d1; d++) if(grSetCell(r, d, '')) n++;
  if(n){ grRecalc(); if(grSaveSoon() === false) return 0; }   // върнати — toast-ът вече е казал защо
  grUpdate();
  return n;
}
function grKey(e){
  if(!grData || grView !== 'grid' || !grCalc || !grVisible.length || grLocked()) return;
  if(e.target && e.target.id === 'gr-drop-sel') return;    // клавишите на списъка
  if(grFixOn()) return grFixKey(e);                        // 24.12.2026: официалният за ТРЗ / admin — изборът за поправки
  var k = e.key, edit = grCellEdit();
  if((e.ctrlKey || e.metaKey) && (k === 'l' || k === 'L' || k === 'л' || k === 'Л')){ e.preventDefault(); grToggleLock(); return; }
  if(e.altKey && k === 'ArrowDown'){ e.preventDefault(); grDropOpen(grSel.r, grSel.d); return; }
  if(edit && (e.ctrlKey || e.metaKey) && !e.altKey){
    var ck = grCtrlKey(e);
    if(ck === 'a'){ e.preventDefault(); grSelectBlock(0, 0, grVisible.length - 1, grCalc.month.days - 1); return; }
    if(ck === 'z' || ck === 'y'){ e.preventDefault(); if(ck === 'y' || e.shiftKey) grRedoGo(); else grUndoGo(); return; }
  }
  if(e.ctrlKey || e.metaKey || e.altKey) return;           // Ctrl+V → grPaste, Ctrl+C → grCopy
  var nav = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
  if(nav[k]){
    e.preventDefault();
    if(grCommitEdit()){
      if(e.shiftKey){ if(!grAnc) grAnc = { r: grSel.r, d: grSel.d }; grMoveClamp(nav[k][0], nav[k][1]); }
      else { grAnc = null; grMove(nav[k][0], nav[k][1]); }
    }
    grUpdate(); grEnsureVisible(); return;
  }
  if(k === 'Tab'){ e.preventDefault(); grAnc = null; if(grCommitEdit()) grMove(0, e.shiftKey ? -1 : 1); grUpdate(); grEnsureVisible(); return; }
  if(k === 'Enter'){ e.preventDefault(); grAnc = null; if(grCommitEdit()) grMove(1, 0); grUpdate(); grEnsureVisible(); return; }
  if(k === 'Escape'){ grEdit = ''; grAnc = null; grUpdate(); return; }
  if(!edit) return;
  if(k === 'Delete' || k === 'Backspace'){
    e.preventDefault();
    if(grEdit){ grEdit = grEdit.slice(0, -1); grUpdate(); return; }
    grClearRange(); return;                                 // целият избор
  }
  if(k && k.length === 1 && /[\wА-Яа-я\/,.]/.test(k)){   // т.3: и „/“ (ЗД/1); 10.12.2026: и „,“ / „.“ (10,5)
    e.preventDefault();
    grAnc = null;
    /* 11.11.2026: завършена стойност → курсорът надясно (следващия ден). „О“ (може да е „О4“) и
       „1“ (10–12) чакат следващия клавиш; не продължи ли той стойността, тя се записва и клавишът
       почва следващия ден. Enter — надолу, Tab — надясно, както досега. */
    if(grEdit && grNormalize(grEdit) !== null && !grCouldBe(grEdit + k)){
      if(grCommitEdit()) grMove(0, 1);
    }
    grEdit = (grEdit + k).slice(0, grEditMax());
    if(grNormalize(grEdit) !== null && !grHasLonger(grEdit)){
      if(grCommitEdit()) grMove(0, 1);
      grUpdate(); grEnsureVisible(); return;
    }
    grUpdate();
  }
}
/* Частично въведеното, нормализирано като в grNormalize (латиница → кирилица, 0 → О). */
function grPartial(t){
  t = String(t || '');
  if(/^[\d.,]+$/.test(t)) return t.replace('.', ',');   // 10.12.2026: „10.“ → „10,“
  var u = '';
  for(var i = 0; i < t.length; i++){ var ch = t.charAt(i); u += GR_LATIN[ch.toLowerCase()] || ch.toUpperCase(); }
  return u.replace(/^O/, 'О').replace(/^О0$/, 'О');
}
/* Т.3 (03.12.2026): за „чакай следващия клавиш“ — всички букви на магазина, и тези без смяна за сезона
   (ЗД/1 в Зима 2): иначе „ЗД“ се записва веднага и „/1“ отива в следващия ден, без текста за сезона. */
function grCandidates(){
  var all = ((grData && grData.setup && grData.setup.letter_map) || []).map(function(l){ return l.letter; });
  return grAllowedLetters().concat(all, grHoursCands());
}
/* 16.12.2026 (работният — свободен): всички числа 0,5 … 24 през 0,5 — така „9“ чака „,5“ (или следващия клавиш /
   Enter / Tab), както „1“ чака „0“. Дотогава — 1–12 и само половинките от таблицата „число → код“. */
function grHoursCands(){
  var out = [];
  for(var h = 0.5; h <= 24; h += 0.5){ var v = grHrsTxt(h); if(GrafikEngine.isHours(v)) out.push(v); }
  return out;
}
function grEditMax(){ return grCandidates().reduce(function(n, c){ return Math.max(n, c.length); }, 3); }
function grCouldBe(t){ var p = grPartial(t); return grCandidates().some(function(c){ return c.indexOf(p) === 0; }); }
function grHasLonger(t){ var p = grPartial(t); return grCandidates().some(function(c){ return c.length > p.length && c.indexOf(p) === 0; }); }
/* Поставяне от Excel: редове с табулации, от избраната клетка надясно и надолу. */
function grPaste(e){
  if(!grCellEdit() || !grCalc) return;
  var txt = (e.clipboardData || window.clipboardData) ? (e.clipboardData || window.clipboardData).getData('text') : '';
  if(!txt) return;
  e.preventDefault();
  grPasteText(txt);
}
function grPasteText(txt){
  grEdit = '';
  var lines = String(txt).replace(/\r/g, '').split('\n');
  if(lines.length && lines[lines.length - 1] === '') lines.pop();
  var bad = [], n = 0, rg = grRange(), rt;
  if(rg.multi && lines.length === 1 && lines[0].indexOf('\t') < 0){
    var one = grNormalize(lines[0]);
    if(one === null){ toast('Непозната стойност: „' + String(lines[0]).trim() + '“.', '#dc2626'); return; }
    grRestStart();
    for(var r1 = rg.r0; r1 <= rg.r1; r1++) for(var d1 = rg.d0; d1 <= rg.d1; d1++) if(grSetCell(r1, d1, one)) n++;
    grRecalc(); grUpdate();
    if(n && grSaveSoon() === false){ grRestTail(); return; }
    rt = grRestTail();
    toast('Поставени ' + n + ' клетки.' + rt.txt, rt.bad ? '#dc2626' : undefined);
    return;
  }
  grRestStart();
  lines.forEach(function(line, i){
    line.split('\t').forEach(function(cell, j){
      var r = rg.r0 + i, d = rg.d0 + j;
      if(r >= grVisible.length || d >= grCalc.month.days) return;
      var v = grNormalize(cell);
      if(v === null){ bad.push((grVisible[r].short_name || '') + ' ' + (d + 1) + '-ви: „' + String(cell).trim() + '“'); return; }
      if(grSetCell(r, d, v)) n++;
    });
  });
  grRecalc(); grUpdate();
  if(n && grSaveSoon() === false){ grRestTail(); return; }
  rt = grRestTail();
  if(bad.length) toast('Поставени ' + n + '; непознати (пропуснати) ' + bad.length + ': ' + bad.slice(0, 5).join('; ') + (bad.length > 5 ? '…' : '') + (rt.txt ? '.' + rt.txt : ''), '#dc2626');
  else if(n || rt.txt) toast('Поставени ' + n + ' клетки.' + rt.txt, rt.bad ? '#dc2626' : undefined);
}
/* ─── Лентата „Копирай / Постави / Изчисти избора / Назад“ (22.12.2026) ─── */
function grBtnCopy(){
  if(!grCellEdit() || !grCalc || !grVisible.length) return;
  if(!grCommitEdit()){ grUpdate(); return; }
  grUpdate();
  var no = function(){ toast('Ползвай Ctrl+C', '#dc2626'); };
  if(!navigator.clipboard || !navigator.clipboard.writeText) return no();
  return navigator.clipboard.writeText(grRangeText()).then(grCopyToast, no);
}
function grBtnPaste(){
  if(!grCellEdit() || !grCalc || !grVisible.length) return;
  grFocusGrid();
  var no = function(){ toast('Ползвай Ctrl+V', '#dc2626'); };
  if(!navigator.clipboard || !navigator.clipboard.readText) return no();
  var data = grData;                                       // браузърът може да пита — дотогава месецът да не е сменен
  return navigator.clipboard.readText().then(function(txt){
    if(data !== grData || grView !== 'grid' || !grCellEdit()) return;
    if(!txt){ toast('Няма какво да се постави.'); return; }
    grPasteText(txt);
  }, no);
}
function grBtnClear(){
  if(!grCellEdit() || !grCalc || !grVisible.length) return;
  grEdit = '';
  var rg = grRange(), all = (rg.r1 - rg.r0 + 1) * (rg.d1 - rg.d0 + 1), n = 0;
  for(var r = rg.r0; r <= rg.r1; r++){
    if(grPairPart(grVisible[r]) === 2) continue;           // вторият договор не се пише
    var L = (grRows[grVisible[r].id] || {}).letters || [];
    for(var d = rg.d0; d <= rg.d1; d++) if(L[d]) n++;
  }
  if(!n){ grUpdate(); toast('Изборът вече е празен.'); return; }
  if(all <= GR_CLEAR_ASK) return grBtnClearGo();
  var old = document.getElementById('gr-clear-modal');
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-clear-modal"><div class="modal"><h3>Изчисти избора</h3>' +
    '<p style="font-size:13px;margin:0;">Избрани са ' + all + ' клетки. Ще се ' + (n === 1 ? 'изтрие 1 попълнена клетка' : 'изтрият ' + n + ' попълнени клетки') + '. Може да се върне с „↶ Назад“.</p>' +
    '<div class="modal-actions"><button class="btn" id="gr-clear-no" onclick="closeModal(\'gr-clear-modal\');grFocusGrid()">Откажи</button>' +
    '<button class="btn btn-green" id="gr-clear-yes" onclick="closeModal(\'gr-clear-modal\');grBtnClearGo()">Да</button></div></div></div>');
  document.getElementById('gr-clear-no').focus();          // клавишите да не отиват в мрежата зад прозореца
}
function grBtnClearGo(){
  if(!grCellEdit() || !grCalc) return;
  var n = grClearRange();
  if(n) toast(n === 1 ? 'Изтрита 1 клетка.' : 'Изтрити ' + n + ' клетки.');
}

/* ─── Назад / напред (22.12.2026) ──────────────────────── */
function grUndoReset(){ grUndo = []; grRedo = []; grUndoCur = null; }
function grUndoRec(id, d, k, a, b){
  if(!grUndoing) (grUndoCur = grUndoCur || []).push({ id: id, d: d, k: k, a: a || '', b: b || '' });
}
function grUndoClose(){
  if(!grUndoCur) return;
  grUndo.push(grUndoCur); grUndoCur = null; grRedo = [];
  if(grUndo.length > GR_UNDO_MAX) grUndo.shift();
}
function grUndoGo(){
  if(!grCellEdit() || !grCalc) return;
  if(grEdit){ grEdit = ''; grUpdate(); return; }           // още недописана буква — маха се само тя
  grUndoStep(grUndo, grRedo, 'a', 'Върнато', 'Няма какво да се върне.');
}
function grRedoGo(){
  if(!grCellEdit() || !grCalc) return;
  grCommitEdit();
  grUndoStep(grRedo, grUndo, 'b', 'Повторено', 'Няма какво да се повтори.');
}
function grUndoStep(from, to, side, word, none){
  var st = from.pop();
  if(!st){ grUpdate(); toast(none); return; }
  to.push(st);
  grDrop = false;
  var open = grUndoReveal(st), rOf = {}, n = 0, skip = 0;
  grVisible.forEach(function(s, r){ rOf[s.id] = r; });
  grUndoing = true;
  try {
    st.forEach(function(c){
      var r = rOf[c.id], v = c[side];
      if(r === undefined){ skip++; return; }
      if(c.k === 'K'){
        if(grCorrStop(c.id, c.d + 1)){ skip++; return; }
        var row = grRows[c.id];
        if(v) row.locked[String(c.d + 1)] = v; else delete row.locked[String(c.d + 1)];
        grDirty[c.id] = true; grTouched[r] = 1; n++;
      } else if(grSetCell(r, c.d, v)) n++;
      else if((((grRows[c.id] || {}).letters || [])[c.d] || '') !== v) skip++;   // отказана от grSetCell (майчинство…)
    });
  } finally { grUndoing = false; }
  if(n){ grRecalc(); if(grSaveSoon() === false){ to.pop(); from.push(st); if(open) grRender(); return; } }   // отказана — стъпката остава където беше
  if(open) grRender(); else grUpdate();
  toast(word + ': ' + n + (n === 1 ? ' клетка.' : ' клетки.') + (skip ? ' Пропуснати: ' + skip + ' (майчинство, втори договор или отпуск в почивен ден).' : ''), skip ? '#dc2626' : undefined);
}
/* Стъпката пипа човек в сгънат сектор → секторът се разгъва: връщането да се види, а не да се пропусне. */
function grUndoReveal(st){
  var c = grCollapsedSet(), open = false;
  if(grGroupMode() !== 'sector') return false;
  st.forEach(function(x){
    var row = grCalcById(x.id), sk = row && grSector(row.staff);
    if(sk && c[sk]){ delete c[sk]; open = true; }
  });
  if(!open) return false;
  try { localStorage.setItem('gr-grp-collapsed', JSON.stringify(Object.keys(c))); } catch(e){}
  var cur = grVisible[grSel.r];
  grAnc = null; grRecalc();
  grVisible.forEach(function(s, r){ if(cur && s.id === cur.id) grSel.r = r; });   // избраният човек остава избран
  return true;
}
/* Заключва официалния код на клетката (такъв, какъвто е сега — вкл. автоматично сменен). */
function grToggleLock(){
  if(!grCellEdit() || !grCalc) return;
  if(grFiled() && !grCorrEdit()){ toast('След подаването 🔒 не се сменя — само буквите.', '#dc2626'); return; }
  grCommitEdit();
  var s = grVisible[grSel.r];
  if(!s) return;
  var row = grRows[s.id] || (grRows[s.id] = { letters: [], locked: {} });
  var key = String(grSel.d + 1);
  if(grCorrStop(s.id, grSel.d + 1)) return;
  if(grPairPart(s)){ toast('🔒 при човек с 2 договора — още не (до отговор от ТРЗ).', '#dc2626'); return; }   // т.5: като grafik-api
  if(GrafikEngine.inMaternity(s, grCalc.month.dates[grSel.d])){ toast('Денят е в майчинство — заключен е сам.', '#dc2626'); return; }
  var was = row.locked[key] || '';
  if(was){ delete row.locked[key]; }
  else {
    // 11.12.2026: махнатият по правило 2 ден се заключва с кода си преди махането (тогава правилото маха друг ден).
    var code = GrafikEngine.workedCode(grCalcRow(grSel.r), grSel.d);
    if(!code){ toast('Няма код за заключване в тази клетка.', '#dc2626'); return; }
    row.locked[key] = code;
  }
  grUndoRec(s.id, grSel.d, 'K', was, row.locked[key] || '');
  grDirty[s.id] = true;
  grTouched[grSel.r] = 1;
  grRecalc(); grUpdate(); grSaveSoon();
}
/* Ритъмът (решение на Тенчо 24.12.2026): цикълът на човека (2 на 2, 3 на 2…) продължава от края на предходния месец;
   няма ли ясен цикъл, или е седмичен (5 на 2) — същият ден от седмицата 4 (или 5) седмици назад. Само работните букви
   и „свободните часове“, само в ПРАЗНИ клетки; отсъствията (О, Б, НО) не се пренасят; майчинство и дни извън назначението
   се пропускат; 7 поредни работни дни не се правят никога (броят се и последните от предходния месец). */
var GR_RHYTHM_TAIL = 14;
function grRhythmWork(v){ return !!v && (grIsWork(v) || v === 'О4' || GrafikEngine.isHours(v)); }
/* Цикълът по последните 14 дни → { a, b (работни / почивни), pos (позицията на последния ден), letters (по позиция) } или null.
   Празна клетка между смените е почивка; отсъствие, майчинство или ден извън назначението в тези 14 дни → null (не се гадае).
   „Ясен“: всички поредици са с една и съща дължина, най-много една се различава, и то с 1 ден. Първата и последната
   може да са отрязани. Точно съвпадение в реалните графици почти няма (виж лога от 24.12.2026). */
function grRhythmCycle(s, src, pm){
  var from = pm.days - GR_RHYTHM_TAIL, runs = [], d, i, a, b, best = null, tie = false;
  for(d = from; d < pm.days; d++){
    var v = src[d] || '', w = grRhythmWork(v), iso = pm.dates[d];
    if((v && !w) || GrafikEngine.inMaternity(s, iso) || grRhythmOut(s, iso)) return null;
    if(runs.length && runs[runs.length - 1].w === w) runs[runs.length - 1].n++; else runs.push({ w: w, from: d, n: 1 });
  }
  for(a = 1; a <= 6; a++) for(b = 1; b <= 4; b++){
    var off = 0, far = false, okW = false, okR = false;
    for(i = 0; i < runs.length; i++){
      var len = runs[i].w ? a : b, diff = runs[i].n - len, edge = i === 0 || i === runs.length - 1;
      if(edge && diff < 0) diff = 0;                       // отрязана от границата на 14-те дни / на месеца
      if(diff) off++;
      if(Math.abs(diff) > 1) far = true;
      if(!edge && !diff){ if(runs[i].w) okW = true; else okR = true; }
    }
    if(far || off > 1 || !okW || !okR) continue;
    if(!best || off < best.off){ best = { a: a, b: b, off: off }; tie = false; }
    else if(off === best.off) tie = true;
  }
  if(!best || tie || best.a + best.b === 7) return null;   // неясен или седмичен
  var last = runs[runs.length - 1], letters = [], hours = [], same = [], any = '';
  best.pos = last.w ? Math.min(last.n, best.a) - 1 : best.a + Math.min(last.n, best.b) - 1;
  /* Буквата — от същата позиция в последния цикъл, в който там има буква. Число / О4 остава, ако е постоянно на позицията;
     еднократното (къс 24. / 31.12, неделя) не се размножава — взима се последната буква на човека. */
  runs.forEach(function(r, k){
    if(!r.w) return;
    for(var j = 0; j < r.n; j++){
      var p = k === 0 ? best.a - r.n + j : j, L = src[r.from + j];
      if(p < 0 || p >= best.a || grLetterSeasonMsg(L)) continue;
      if(grIsWork(L)) letters[p] = any = L;
      else { same[p] = hours[p] === L ? (same[p] || 1) + 1 : 1; hours[p] = L; }
    }
  });
  best.letters = [];
  for(i = 0; i < best.a; i++) best.letters.push(letters[i] || (same[i] > 1 ? hours[i] : '') || any || hours[i] || '');
  return best;
}
function grRhythmOut(s, iso){ return !!((s.hired_on && iso < s.hired_on) || (s.left_on && iso > s.left_on)); }
/* Ще станат ли 7 поредни работни дни, ако d е работен: назад — и през предходния месец, напред — вече попълнените. */
function grRhythmSeventh(src, pm, L, d, days){
  var n = 1, i;
  for(i = d - 1; i >= -pm.days && grRhythmWork(i >= 0 ? L[i] : src[pm.days + i]); i--) n++;
  for(i = d + 1; i < days && grRhythmWork(L[i]); i++) n++;
  return n >= 7;
}
function grCopyRhythm(){
  if(!grCellEdit() || !grCalc || grFiled()) return;
  var prev = {};
  (grData.prev_rows || []).forEach(function(r){ prev[r.staff_id] = r.letters || []; });
  var M = grCalc.month, pm = GrafikEngine.monthInfo(grShiftMonth(grMonth, -1), []), n = 0, cyc = 0, wk = 0, rest = 0;
  grVisible.forEach(function(s, r){
    var src = prev[s.id];
    if(!src) return;
    var c = grRhythmCycle(s, src, pm), was = n;
    for(var d = 0; d < M.days; d++){
      var L = (grRows[s.id] && grRows[s.id].letters) || [], v;
      if(L[d] || GrafikEngine.inMaternity(s, M.dates[d]) || grRhythmOut(s, M.dates[d])) continue;
      if(c) v = c.letters[(c.pos + 1 + d) % (c.a + c.b)] || '';
      else {
        var back = d + 1 - 28;                    // ден в предходния месец (отрицателен → от края му)
        while(back > 0) back -= 7;
        v = src[pm.days + back - 1] || '';        // 1..pm.days
      }
      if(!grRhythmWork(v) || grLetterSeasonMsg(v)) continue;   // т.3: ЗД/1 от Зима 1 не се пренася в Зима 2 / лято
      if(grRhythmSeventh(src, pm, L, d, M.days)){ rest++; continue; }
      if(grSetCell(r, d, v)) n++;
    }
    if(n > was){ if(c) cyc++; else wk++; }
  });
  if(!n){ toast('Няма какво да се пренесе (празен предходен месец или клетките вече са попълнени).'); return; }
  grRecalc(); grRender(); grSaveSoon();
  toast('Пренесени ' + n + ' клетки от ' + GR_MONTHS[+grShiftMonth(grMonth, -1).slice(5, 7) - 1] + ': продължен цикъл — ' + cyc + ' души, по ден от седмицата — ' + wk + '.' +
    (rest ? ' Оставени за почивка (седми пореден работен ден): ' + rest + '.' : ''));
}

/* ─── Автозапис ────────────────────────────────────────── */
function grSaveSoon(){
  if(grWorkFixOn() && !grWfCheck()) return false;          // подаден месец: корекцията сменя официалния → клетката е върната
  grUndoClose();                                           // всяко действие свършва тук → една стъпка назад
  if(grSaveTimer) clearTimeout(grSaveTimer);
  grSetSaveState('● Има незаписани промени');
  grSaveTimer = setTimeout(function(){ grSaveTimer = null; grSaveNow(); }, 800);
}
function grSetSaveState(t){ grSaveState = t; var el = document.getElementById('gr-save'); if(el) el.textContent = grSaveText(); }
function grSaveText(){ var c = grConfNames(); return c ? '⚠ Незаписано: ' + c + (grSaveState ? ' · ' + grSaveState : '') : grSaveState; }

/* ─── Колега сменя същия месец (решение на Тенчо 23.12.2026) ──────────────
   (1) Всеки ред се праща с версията си (grVer); сървърът отказва сменения с 409 row_changed. Той остава на екрана с нашите букви
       и ⚠ (grConf), не се праща повече; останалите редове се записват. Маха се само с „Обнови“ (пита) или при смяна на месеца.
   (2) На 60 сек. — month_stamp (само четене, не подновява ПИН ключа): сменено и нищо незаписано → тихо обновяване; има
       незаписано → лента с бутон. „🏬 Обекти“ — същото за статусите. */
function grRowKey(r){
  var L = (r.letters || []).map(function(x){ return x || ''; }), K = r.locked || {};
  while(L.length && L[L.length - 1] === '') L.pop();
  return JSON.stringify([L, Object.keys(K).sort().map(function(k){ return [k, K[k]]; })]);
}
/* null — при нас няма ред; без ключа — редът е записан, но версията му не е известна (стар сървър). */
function grWithVer(r){
  if(grVer[r.staff_id]) r.version = grVer[r.staff_id]; else if(!grSaved[r.staff_id]) r.version = null;
  return r;
}
function grVerSet(ids, at){ ids.forEach(function(id){ grSaved[id] = 1; delete grUnsure[id]; if(at) grVer[id] = at; else delete grVer[id]; }); }
function grConfN(){ return Object.keys(grConf).length; }
function grStaffName(id){ var s = grStaffById(id) || {}; return s.short_name || s.full_name || ''; }
function grConfNames(){ return Object.keys(grConf).map(grStaffName).join(', '); }
function grHm(iso){ var t = grFmtAt(iso); return t ? t.slice(-5) : ''; }
function grConfTxt(id){ var s = grStaffById(id) || {}, c = grConf[id], h = grHm(c.at); return 'Редът на ' + (s.full_name || s.short_name || '') + ' е сменен от ' + c.by + (h ? ' в ' + h : ''); }
function grUnsaved(){ return !!(grEdit || grSaveTimer || grSavePromise || Object.keys(grDirty).length || Object.keys(grDocBusy).length || grDocUp || grConfN()); }
function grUnsureAdd(res, rows){ if(!res.status || res.status >= 500) rows.forEach(function(r){ (grUnsure[r.staff_id] = grUnsure[r.staff_id] || []).push(grRowKey(r)); }); }
/* 409 row_changed: сървърът не е записал нищо. Смененият ред е точно това, което сме пратили без отговор → наш е, продължаваме. */
function grOnRowChanged(ids, list){
  var fresh = [];
  ids.forEach(function(id){ grDirty[id] = true; });
  list.forEach(function(c){
    var id = c.staff_id, mine = (grUnsure[id] || []).indexOf(grRowKey(c)) >= 0;
    delete grUnsure[id];
    if(mine && c.at){ grVer[id] = c.at; return; }
    delete grDirty[id];
    grConf[id] = { by: c.by_name || 'колега', at: c.at }; fresh.push(id);
    grConfOwn = grData.gr_for || { store: grStore, month: grMonth };
  });
  grSetSaveState('');
  if(fresh.length){
    toast(fresh.map(grConfTxt).join('; ') + ' — обнови', '#dc2626');
    if(document.getElementById('gr-grid') && grCalc){ grVisible.forEach(function(s, r){ if(grConf[s.id]) grTouched[r] = 1; }); grUpdate(); }
    grStaleShow();
  }
  return grSaveNow();                                      // останалите редове
}
/* Презареждане по друг повод (Персонал…) не бива да изтрие сменения ред — нашите букви остават с ⚠. */
function grConfKeep(own){
  var f = grConfOwn, k = {};
  if(f && f.store === own.store && f.month === own.month) Object.keys(grConf).forEach(function(id){ k[id] = { c: grConf[id], r: (grRowsNew || grRows)[id] }; });
  return k;
}
function grConfBack(k){
  grConf = {};
  Object.keys(k).forEach(function(id){ if(k[id].r && grStaffById(id)){ grConf[id] = k[id].c; grRows[id] = k[id].r; } });
}
function grStaleShow(){
  var el = document.getElementById('mod-grafik'), old = document.getElementById('gr-stale');
  if(old) old.parentNode.removeChild(old);
  if(!el || !grData || grView !== 'grid' || !(grStale || grConfN())) return;
  var t = grConfN() ? Object.keys(grConf).map(grConfTxt).join('; ') + '. Твоите промени там НЕ са записани.' : 'Колега промени графика' + (grStale.by ? ' (' + grStale.by + ')' : '') + ' — обнови';
  el.insertAdjacentHTML('beforeend', '<div id="gr-stale" role="status" style="position:fixed;bottom:16px;left:50%;transform:translateX(-50%);z-index:55;max-width:90vw;background:#fffbeb;color:#92400e;border:2px solid #f59e0b;border-radius:10px;padding:8px 14px;font-weight:600;box-shadow:0 4px 16px rgba(0,0,0,.25);">🔄 ' +
    escVal(t) + ' <button class="btn-sm" id="gr-stale-btn" onclick="grRefreshNow()">Обнови</button></div>');
}
function grRefreshNow(){
  if(!grData || grLocked()) return;
  if(grEdit && grCellEdit() && grCalc) grCommitEdit();
  return grFlush().then(function(ok){
    if(!ok && !confirm('Промените ти по ' + Object.keys(grConf).concat(Object.keys(grDirty)).map(grStaffName).join(', ') + ' НЕ са записани и ще се загубят. Да обновя ли?')) return;
    grDirty = {}; grConf = {}; grUnsure = {}; grStale = null;
    return grLoadMonth();
  });
}
/* Изборът е по място на екрана; след обновяване редовете може да са други → намира се по човек. */
function grSelKeep(){ var id = function(r){ return (grVisible[r] || {}).id; }; return { s: id(grSel.r), a: grAnc ? id(grAnc.r) : null }; }
function grSelBack(k){
  var at = {};
  grVisible.forEach(function(s, r){ at[s.id] = r; });
  if(at[k.s] !== undefined) grSel.r = at[k.s]; else grAnc = null;
  if(grAnc){ if(at[k.a] !== undefined) grAnc.r = at[k.a]; else grAnc = null; }
}
/* Може ли сега да се пита / обнови: видим таб, отворен модул, мрежата или „🏬 Обекти“, нищо започнато (списък, влачене, прозорец, „Подай“, ZIP). */
function grStampOn(){
  var el = document.getElementById('mod-grafik'), zip = document.getElementById('gr-ov-zip');
  if(document.hidden || !el || el.style.display === 'none' || !grMe || grMe.unlocked === false) return false;
  if(grLocked() || grSubmitting || grDrop || grDrag || grFill || (zip && zip.disabled) || document.querySelector('.modal-bg.open')) return false;
  if(grView === 'overview') return !!grOverview && String(grOverview.month || '').slice(0, 7) === grMonth;
  return grView === 'grid' && !!grData && !!grData.gr_for && !!grData.gr_for.ready && grData.state !== undefined;
}
var GR_STAMP_TXT = { submitted: 'подаден', approved_regional: 'одобрен от регионалния', approved: 'одобрен', draft: 'върнат в чернова' };
function grStampTxt(x){ return GR_CORR_TXT[x.correction_state] || GR_STAMP_TXT[x.status] || 'сменен'; }
function grStampTick(){
  if(grStampBusy || grSavePromise || !grStampOn()) return Promise.resolve();
  var ov = grView === 'overview', was = ov ? grOverview : grData, seq = grLoadSeq, n = grSaveN;
  grStampBusy = true;
  return grApi('month_stamp', ov ? { month: grMonth } : { store: was.gr_for.store, month: was.gr_for.month }).then(function(res){
    grStampBusy = false;
    if(!res.ok || seq !== grLoadSeq || n !== grSaveN || grSavePromise || was !== (ov ? grOverview : grData) || (ov !== (grView === 'overview')) || !grStampOn()) return;
    return ov ? grStampOverview(res.data, seq) : grStampGrid(res.data, seq);
  });
}
function grStampGrid(d, seq){
  var ch = (d.rows || []).filter(function(r){ var v = grVer[r.staff_id]; return v ? Date.parse(v) !== Date.parse(r.updated_at) : !grSaved[r.staff_id]; })
    .sort(function(a, b){ return String(b.updated_at).localeCompare(String(a.updated_at)); });
  var st = d.state !== grData.state;
  if(!ch.length && !st) return;
  var by = (st ? d.state_by : ch[0].by_name) || 'колега';
  if(grUnsaved()){ grStale = { by: by }; grStaleShow(); return; }
  return grLoadMonthGo(seq, true).then(function(done){
    if(done) toast(st ? 'Обновено — графикът е ' + grStampTxt(d) + ' (' + by + ')' : 'Обновено — ' + by + ' промени графика');
  });
}
function grStampOverview(d, seq){
  var now = {}, old = grOverview;
  (d.stores || []).forEach(function(s){ now[s.store] = s; });
  var ch = (old.stores || []).filter(function(s){ return s.state !== undefined && now[s.store] && now[s.store].state !== s.state; }).map(function(s){ return now[s.store]; });
  if(!ch.length) return;
  return grApi('overview', { month: grMonth, auto: true }).then(function(res){
    if(!res.ok || seq !== grLoadSeq || old !== grOverview || grView !== 'overview' || !grStampOn()) return;
    var sel = grOvSelected().map(function(s){ return s.store; }), w = document.querySelector('#gr-overview .tbl-wrap'), x = w ? w.scrollLeft : 0, y = w ? w.scrollTop : 0;
    grOverview = res.data; grQuietAt = Date.now();
    grRender();
    grOvDocsLoad();
    Array.prototype.forEach.call(document.querySelectorAll('#gr-ov-tbl input.gr-ov-sel'), function(c){ c.checked = sel.indexOf(grOverview.stores[+c.getAttribute('data-i')].store) >= 0; });
    grOvSelCount();
    w = document.querySelector('#gr-overview .tbl-wrap'); if(w){ w.scrollLeft = x; w.scrollTop = y; }
    toast('Обновено — ' + ch.slice(0, 3).map(function(s){ return s.store + ': ' + grStampTxt(s) + (s.by_name ? ' (' + s.by_name + ')' : ''); }).join(', ') + (ch.length > 3 ? ' и още ' + (ch.length - 3) : ''));
  });
}
setInterval(function(){ grStampTick(); }, 60000);
/* Записва мръсните редове. Тече ли запис — изчаква го и записва остатъка, тоест
   никога два паралелни save_rows. Връща true, ако след него няма незаписано. */
function grSaveNow(){
  if(grSavePromise) return grSavePromise.then(function(){ return grSaveNow(); });
  var ids = Object.keys(grDirty).filter(function(id){ return !grConf[id]; });   // сменените от колега не се пращат — чакат „Обнови“
  if(!grData) return Promise.resolve(!grConfN());           // паднало зареждане: смененият ред още чака
  grDirty = {};
  if(!ids.length){ if(grConfN() && /^●/.test(grSaveState)) grSetSaveState(''); return Promise.resolve(!grConfN()); }
  grSaveN++;
  var own = grData.gr_for || { store: grStore, month: grMonth };   // откъдето са редовете, не каквото е избрано сега
  var store = own.store, month = own.month, days = grCalc.month.days;
  var rows = ids.map(function(id){
    var r = (grRowsNew || grRows)[id] || { letters: [], locked: {} };   // на екрана може да са старите букви
    var L = r.letters.slice(0, days);
    while(L.length && L[L.length - 1] === '') L.pop();
    return grWithVer({ staff_id: id, letters: L, locked: r.locked || {} });
  });
  grSetSaveState('⏳ Записва…');
  var cf = !!grCorr(), wf = grFiled() && !cf, q = { store: store, month: month, rows: rows };
  if(wf) q.work_fix = true; else if(cf) q.correction = true;
  grSavePromise = grApi('save_rows', q).then(function(res){
    grSavePromise = null;
    var same = (store === grStore && month === grMonth);
    if(res.ok){
      if(same){
        grVerSet(ids, res.data.updated_at);
        grPairApplyDerived(res.data);                          // т.5
        var t = new Date();
        grSetSaveState('💾 Записано ' + grPad(t.getHours()) + ':' + grPad(t.getMinutes()));
        if(wf) grWfSaved(ids, rows, res.data);
      }
      return Object.keys(grDirty).length ? grSaveNow() : !grConfN();
    }
    if(same && res.data.reason === 'row_changed' && (res.data.conflicts || []).length) return grOnRowChanged(ids, res.data.conflicts);
    if(same && (wf || cf) && GR_WF_DENY.indexOf(res.data.reason) >= 0){
      var lost = ids.concat(Object.keys(grDirty)).filter(function(id, i, a){ return a.indexOf(id) === i; }).map(function(id){ return (grStaffById(id) || {}).short_name || ''; });
      grDirty = {}; grSetSaveState('');                      // зареждането връща всички незаписани — затова с имена
      return grLoadMonth().then(function(){ toast('Корекцията НЕ е записана (' + lost.join(', ') + '): ' + grErrText(res), '#dc2626'); return false; });
    }
    if(same) grUnsureAdd(res, rows);
    var msg = grErrText(res);
    if(res.data && res.data.errors) msg += ' ' + res.data.errors.map(function(e){
      var s = grStaffById(e.staff_id); return (s ? s.short_name : '') + ' ' + e.cells.join(', ');
    }).join('; ');
    if(same){
      ids.forEach(function(id){ grDirty[id] = true; });        // нищо не се губи — пак при следващия запис
      grSetSaveState('⚠ Незаписано');
      toast('Графикът НЕ е записан: ' + msg, '#dc2626');
    } else {
      /* Обектът / месецът е сменен — тези редове не бива да тръгнат с чужд обект. */
      toast('Промените за ' + store + ' (' + grMonthLabel(month) + ') НЕ са записани: ' + msg, '#dc2626');
    }
    return false;
  });
  return grSavePromise;
}
/* т.5: save_rows връща derived — редовете на втория договор, сметнати от първия на сървъра. */
function grPairApplyDerived(data){
  ((data && data.derived) || []).forEach(function(r){ (grRowsNew || grRows)[r.staff_id] = { letters: (r.letters || []).slice(), locked: {} }; grVerSet([r.staff_id], data.updated_at); });
}
/* Записаният ред на втория = сметнатото от първия (без празните накрая). */
function grPairSynced(x, x2){
  var a = GrafikEngine.pairLetters((grRows[x.staff.id] || {}).letters || [], GrafikEngine.prepare((grData && grData.setup) || {})), b = ((grRows[x2.staff.id] || {}).letters || []).slice();
  while(a.length && a[a.length - 1] === '') a.pop();
  while(b.length && b[b.length - 1] === '') b.pop();
  return !!grSaved[x2.staff.id] && a.join('|') === b.join('|');
}
/* Записва веднага всичко чакащо; true = няма незаписано. */
function grFlush(){
  if(grSaveTimer){ clearTimeout(grSaveTimer); grSaveTimer = null; }
  return grSaveNow();
}
/* Смяна на обект / месец: първо запис; паднал ли е — пита, преди да изостави промените. */
function grFlushThen(fn, onStay){
  return grFlush().then(function(ok){
    if(!ok && !confirm('Има НЕЗАПИСАНИ промени в графика. Да продължа без тях?')){ if(onStay) onStay(); return; }
    if(!ok){ grDirty = {}; grConf = {}; grUnsure = {}; grStale = null; }   // изоставени — да не тръгнат със следващ запис
    return fn();
  });
}

/* ─── Подаване / връщане ───────────────────────────────── */
function grSnapshot(){
  /* Всички служители в графика за месеца (grSubmit им е осигурил ред). Редовете на
     хора извън месеца (сменена дата на назначаване/напускане) не влизат — сървърът
     ги пропуска при сверката (handler.ts, submit). */
  var M = grCalc.month;
  return {
    // Режимът, с който са сметнати кодовете (22.12.2026) — сървърът отказва подаването, ако заповедта е сменена междувременно.
    season: (grData && grData.setup && grData.setup.season) || null,
    rows: grCalc.rows.map(function(x){
      return { staff_id: x.staff.id, short_name: x.staff.short_name, full_name: x.staff.full_name, contract_title: x.staff.contract_title || '',
        hours_per_day: +x.staff.hours_per_day || 8, codes: x.codes.slice(0, M.days), official: x.official, target: x.target, diff: x.diff, norm: x.norm,
        under_norm: x.under_norm || '',                          // 16.12.2026: сървърът го презаписва от живия персонал
        internal: x.internal, man_days: x.manDays, notes: x.notes, warnings: x.warnings.length,
        // 10.12.2026: official — всички официални часове, вкл. на празник (= нормата); holiday_hours — от тях на празник; вътрешната цел.
        holiday_hours: x.holidayHours, holiday_days: x.holidayDays, norm_internal: x.normInternal,
        // 09.12.2026: вътрешните часове на мрежата („Часове“) и вътрешната цел — за „📤 Месечен отчет по хора“.
        int_hours: x.intHours, int_target: x.intTarget, not_in_store_hours: x.staff.not_in_store_hours === true,   // 10.12.2026 — бележката в отчета по хора
        trz_rules: true,                                           // 23.12.2026: нормата по ТРЗ (grTrzRulesOn)
        trz_days: true, abs_off: x.absOff || {},                   // 23.12.2026: отсъствията и неделята (grDayRulesOn); скритите отсъствия — за вътрешната цел (E.presence)
        // 30.12.2026 (E.weekRules): правилата по поправките на ТРЗ; отметката и часовете от предходния месец — както са при подаването.
        trz_week: true, first_shift: x.staff.first_shift_only === true, week_prev: x.weekPrev || 0,
        regime_shifts: true };                                     // 23.12.2026: смените са по режима (grSetupFor) — на реда, защото report_people дава само редовете
    }),
    totals: { man_days: grCalc.totals.manDays, man_hours: grCalc.totals.manHours, off_norm: grCalc.totals.offNorm, o: grCalc.totals.o, b: grCalc.totals.b, n: grCalc.totals.n },
    work_days: M.workDays, norm: M.norm, engine: 'grafik-engine.js 1д',
    hours_fill: true                                              // 22.12.2026: кодовете са с GrafikEngine.hoursFill (grHoursFillOn)
  };
}
function grSubmit(){
  if(!grCanEdit() || !grCalc) return;
  var setup = grData.setup || {};
  if(setup.no_vtr){ toast('Не може да се подаде: ' + setup.no_vtr + '.', '#dc2626'); return; }
  if(setup.missing && setup.missing.length){ toast('Не може да се подаде: липсват данни за дружеството — админ (' + setup.missing.join(', ') + ').', '#dc2626'); return; }
  grCommitEdit();
  var issues = grSubmitIssues();
  if(issues.length){ grSubmitBlocked(issues); return; }
  var under = grUnderInternal();
  if(under.length){ grSubmitUnderWarn(under); return; }               // само предупреждение — „Подай все пак“ → grSubmitGo
  var q = 'Подаване на графика за ' + grMonthLabel(grMonth) + ' — ' + grStore + '?\n' + GR_SUBMIT_AFTER;
  if(!confirm(q)) return;
  return grSubmitGo();
}
var GR_SUBMIT_AFTER = 'След подаване промени се правят само ако графикът бъде върнат с „↩ Върни с коментар“ — от регионалния (докато е подаден), ТРЗ или admin.';
/* Под вътрешната цел (x.intDiff < 0) — прозорец с хората; „Подай все пак“ подава без второ питане. */
function grSubmitUnderName(x){ return (x.staff.full_name || x.staff.short_name || '') + (x.second ? ' (2 договора)' : grPairPart(x.staff) && x.staff.contract_title ? ' (' + x.staff.contract_title + ')' : ''); }
function grSubmitUnderWarn(under, corr){
  var old = document.getElementById('gr-under-modal');
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-under-modal"><div class="modal"><h3>⚠ Под вътрешната норма</h3>' +
    '<p style="font-size:13px;margin:0;">' + under.length + (under.length === 1 ? ' човек е' : ' души са') + ' под вътрешната цел (делниците × договора; О — по договора в часовете). Часовете, които липсват заради Б или НО, не се броят. Официалната норма е наред — ' + (corr ? 'корекцията може да се запише' : 'графикът може да се подаде') + '.</p>' +
    '<ul id="gr-under-list" style="margin:6px 0 0 18px;font-size:13px;">' + under.map(function(x){ return '<li>' + escVal(grSubmitUnderName(x) + ' — ' + grHrsTxt(x.intHours) + ' ч. вместо поне ' + grHrsTxt(x.intTarget) + (x.intExc ? ' · не стигат ' + grHrsTxt(-grIntShort(x)) + ' ч. (без ' + grHrsTxt(x.intExc) + ' ч. за Б / НО)' : '')) + (x.noDays ? ' · НО ' + x.noDays + (x.noDays === 1 ? ' ден' : ' дни') : '') + '</li>'; }).join('') + '</ul>' +
    '<p style="font-size:12px;color:#64748b;margin:10px 0 0;">' + escVal(corr ? GR_CORR_AFTER : GR_SUBMIT_AFTER) + '</p>' +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-under-modal\')">Откажи</button>' +
    '<button class="btn btn-green" id="gr-under-go" onclick="closeModal(\'gr-under-modal\');grSubmitGo(' + (corr ? 'true' : '') + ')">' + (corr ? '💾 Запиши все пак' : '📤 Подай все пак') + '</button></div></div></div>');
}
function grSubmitGo(corr){
  if(!(corr ? grCorrEdit() && !grOfficialOn() : grCanEdit()) || !grCalc) return;
  /* Месецът / обектът е сменен, докато записът тече → не се подава нищо: снимката и grMonth вече са на другия (22.12.2026). */
  var data = grData, moved = function(){ if(data === grData && !grLocked()) return false; toast((corr ? 'Корекцията не е записана' : 'Не е подаден') + ': месецът или обектът беше сменен. Върни се и натисни ' + (corr ? '„Запиши корекцията“' : '„Подай“') + ' пак.', '#dc2626'); return true; };
  grSubmitting = true;                                     // 23.12.2026: без тихо обновяване под снимката
  var end = function(x){ grSubmitting = false; return x; };
  return grSubmitRun(data, moved, corr).then(end, function(e){ end(); throw e; });
}
function grSubmitRun(data, moved, corr){
  return grFlush().then(function(saved){
    if(moved()) return;
    if(!saved){ toast((corr ? 'Корекцията не е записана: първо буквите трябва да се запишат.' : 'Не е подаден: първо графикът трябва да се запише.'), '#dc2626'); return; }
    /* Всеки служител в графика за месеца трябва да има ред — дори празен. */
    /* т.5: вторият договор — без свой ред (сървърът го пише при записа на първия). Първият, чийто втори
       не е сметнат от сегашните му букви (записан преди сдвояването), се записва пак. */
    var missing = grCalc.rows.filter(function(x){ return !grSaved[x.staff.id] && !(x.pair && x.pair.part === 2); });
    var stale = grCalc.rows.filter(function(x){ var x2 = grPairSecond(x); return !!x2 && grSaved[x.staff.id] && !grPairSynced(x, x2); });
    var preRows = missing.map(function(x){ return { staff_id: x.staff.id, letters: x.pair ? ((grRows[x.staff.id] || {}).letters || []).slice() : [], locked: {} }; })
      .concat(stale.map(function(x){ return { staff_id: x.staff.id, letters: ((grRows[x.staff.id] || {}).letters || []).slice(), locked: {} }; })).map(grWithVer);
    var pre = preRows.length ? grApi('save_rows', Object.assign({ store: grStore, month: grMonth, rows: preRows }, corr ? { correction: true } : {})) : Promise.resolve({ ok: true });
    return pre.then(function(r0){
      if(moved()) return;
      if(!r0.ok){
        grUnsureAdd(r0, preRows);
        if(r0.data.reason === 'row_changed'){ grStale = { by: ((r0.data.conflicts || [])[0] || {}).by_name || '' }; grStaleShow(); }
        toast((corr ? 'Корекцията не е записана: ' : 'Не може да се подаде: ') + grErrText(r0), '#dc2626'); return;
      }
      if(preRows.length) grVerSet(preRows.map(function(r){ return r.staff_id; }), (r0.data || {}).updated_at);
      missing.forEach(function(x){ if(!grRows[x.staff.id]) grRows[x.staff.id] = { letters: [], locked: {} }; });
      grPairApplyDerived(r0.data);
      return grApi(corr ? 'correction_submit' : 'submit', Object.assign({ store: grStore, month: grMonth, snapshot: grSnapshot() }, corr ? { versions: Object.assign({}, grVer) } : {})).then(function(res){
        var d = res.data || {};
        if(!res.ok && d.reason === 'off_norm' && d.issues && d.issues.length){ grSubmitBlocked(d.issues, corr); return; }
        if(!res.ok && d.reason === 'fixes_cleanup'){ toast(grErrText(res), '#dc2626'); return grLoadMonth(); }   // подаден е, но чистенето — не (grFixPendHtml)
        if(!res.ok){ toast((corr ? 'Корекцията не е записана: ' : 'Не е подаден: ') + grErrText(res), '#dc2626'); return corr && /^(row_changed|correction_)/.test(d.reason || '') ? grLoadMonth() : undefined; }
        if(corr) return grCorrSent(d);
        if(d.resumed){ toast(GR_FIX_RESUMED); return grLoadMonth(); }
        var nn = grNotifyNote(d.notify, 'регионалния', 'Няма регионален за ' + grStore);
        toast(nn ? 'Подаден' + nn : '✔ Графикът е подаден.', nn ? '#d97706' : undefined);
        return grLoadMonth();
      });
    });
  });
}
/* „Подай“ спира (решение на Тенчо 04.11.2026, вариант а): служител извън нормата, число без смяна
   с толкова часа (от 10.12.2026; дотогава всяко число; от 16.12.2026 — само при договор без букви) и служител без ред / с празен ред; от 05.11.2026 и ЛД в неделя. Същото проверява
   и grafik-api (submit → 409 off_norm със същия списък) — браузърът е само първата преграда. */
var GR_SUBMIT_HINT = 'Сложи кодове за дните или О/Б/Н; ако човекът не работи този месец — сложи му „Назначен на“ / „Напуснал на“ в 👥 Персонал.';
function grSubmitIssues(){ return grSubmitIssueList().map(function(i){ return i.txt; }); }
/* id — редът, k — видът (с деня / посоката): „💡 Изравни“ сравнява преди и след предложението. */
function grSubmitIssueList(){
  var M = grCalc.month, out = [];
  grCalc.rows.forEach(function(x){
    var fol = grPairFollower(x);
    var name = (x.staff.full_name || x.staff.short_name || '') + (grPairPart(x.staff) && x.staff.contract_title ? ' (' + x.staff.contract_title + ')' : ''), er = fol ? '' : grEmptyRow(x);
    var add = function(k, txt){ out.push({ id: x.staff.id, k: k, txt: name + ': ' + txt }); };
    if(er) add('empty', er);
    else if(!GrafikEngine.rowNormOk(x)) add(x.diff > 0 ? 'over' : 'under', grOffHrs(x.official, x.holidayHours) + ' вместо ' + grHrsTxt(x.target) + ' ч.');   // правило 3: до 3 ч. под — минава
    (x.weekOver || []).forEach(function(w){ if(!w.soft) add('week' + w.from, GrafikEngine.weekMsg(M, w)); });   // 30.12.2026: над 56 официални ч.; като grafik-api
    var L = fol ? [] : (grRows[x.staff.id] || {}).letters || [];
    for(var d = 0; d < M.days; d++){
      // 11.12.2026: по кода ПРЕДИ изравняването / махането (x.before) — махнатият по правило 2 ден не е „число без код“.
      if(GrafikEngine.isHours(L[d] || '')){ if(!x.before[d] && !x.pairOut[d]) add('hours' + d, GrafikEngine.hoursMsg(L[d], M.dates[d])); }   // число без НИКАКЪВ код (16.12.2026: и без обикновената смяна — договор без букви); като grafik-api submitIssues
      else if(L[d] === 'ЛД' && M.dow[d] === 7) add('ld' + d, 'ЛД в неделя на ' + grPad(d + 1) + '.' + grPad(M.month) + ' — ползвай ЗД');
      if(L[d] && GrafikEngine.inMaternity(x.staff, M.dates[d])) add('mat' + d, grPad(d + 1) + '.' + grPad(M.month) + ' е в майчинство — махни „' + L[d] + '“');   // т.3: като grafik-api
    }
    // т.5: „само П, О, Б, НО“ (pair_letter) отпада от 17.12.2026 — и в grafik-api
  });
  return out;
}
function grSubmitBlocked(issues, corr){
  var old = document.getElementById('gr-submit-modal');
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-submit-modal"><div class="modal"><h3>⛔ ' + (corr ? 'Корекцията не може да се запише' : 'Графикът не може да се подаде') + '</h3>' +
    '<ul id="gr-submit-issues" style="margin:6px 0 0 18px;font-size:13px;">' + issues.map(function(t){ return '<li>' + escVal(t) + '</li>'; }).join('') + '</ul>' +
    '<p id="gr-submit-hint" style="font-size:13px;margin:10px 0 0;">' + escVal(GR_SUBMIT_HINT) + '</p>' +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-submit-modal\')">Затвори</button></div></div></div>');
}
/* ─── Етап Б: одобрение от ТРЗ (24.11.2026) ───────────────
   Решения на Тенчо 23.11: одобряват ТРЗ и admin; одобрен връщат ТРЗ и admin; регионалният —
   само подаден; коментарът при връщане е задължителен и стига до обекта САМО на екрана
   (лентата над графика, докато е чернова). Правата решава grafik-api (can_approve / can_return). */
function grReturnBannerHtml(){
  var ro = grData && grData.reopened;
  if(!ro || !ro.comment) return '';
  return '<div class="card" id="gr-return-banner" style="border-left:4px solid #ea580c;background:#fff7ed;">' +
    '<b style="color:#9a3412;">↩ Върнат за корекция' + (ro.by_name ? ' от ' + escVal(ro.by_name) : '') + (ro.at ? ' на ' + escVal(grFmtAt(ro.at)) : '') + ':</b> ' +
    '<span id="gr-return-comment" style="white-space:pre-wrap;">' + escVal(ro.comment) + '</span></div>';
}
/* Две одобрения (16.12.2026): бутоните над графика (и на телефона) — от правата в load_month.
   Стъпка 1 „✔ Одобри работния“ (can_approve_regional), стъпка 2 „✔ Одобри“ (can_approve); ТРЗ на подаден —
   неактивен с причината (правило 11). „↩ Върни с коментар“ — can_return. */
function grApproveButtonsHtml(){
  if(!grData) return '';
  var h = '';
  if(grData.can_approve_regional) h += '<button class="btn btn-green" id="gr-approve-reg-btn" onclick="grApproveOne()" title="Стъпка 1 от 2 — работният график">✔ Одобри работния</button>';
  if(grData.can_approve) h += '<button class="btn btn-green" id="gr-approve-btn" onclick="grApproveOne()" title="Стъпка 2 от 2 — официалният график и присъствената за целия месец">✔ Одобри</button>';
  else if(grMe && grMe.kind === 'trz' && grMe.can_approve && grData.status === 'submitted') h += '<button class="btn" id="gr-approve-btn" disabled title="чака одобрението на регионалния">✔ Одобри</button>';
  if(grData.can_return) h += '<button class="btn-sm" id="gr-return-btn" onclick="grReturnOpen(grStore)">↩ Върни с коментар</button>';
  return h;
}
function grApproveOne(){
  if(!grData || grLocked() || !(grData.can_approve || grData.can_approve_regional)) return;
  return grApprove([grStore], grData.can_approve_regional ? 'approve_regional' : 'approve').then(function(n){ if(n) return grLoadMonth(); });
}
/* Известието при „📤 Подай“ / „✔ Одобри работния“ (решение на Тенчо 18.12.2026): grafik-api връща
   notify {to, mail, push, ok}. Паднало → „но известието до <кого> не е изпратено“; 0 получатели →
   „<none> — никой не е уведомен“; всичко наред (или стар сървър без notify) → ''. */
var grApproveNote = '';     // бележката за известието от последното grApprove (за масовото одобрение)
function grNotifyNote(nt, who, none){
  if(!nt) return '';
  if(nt.ok === false) return ', но известието до ' + who + ' не е изпратено';
  if(!nt.to) return '. ' + none + ' — никой не е уведомен';
  return '';
}
// stores — имената; action — approve_regional (стъпка 1) или approve (стъпка 2, по подразбиране);
// връща броя одобрени. Отказ за някой обект — в съобщението, другите минават.
function grApprove(stores, action){
  var reg = action === 'approve_regional';
  return grApi(reg ? 'approve_regional' : 'approve', { month: grMonth, stores: stores }).then(function(res){
    if(!res.ok){ toast('Не е одобрено: ' + grErrText(res), '#dc2626'); return 0; }
    var bad = (res.data.results || []).filter(function(r){ return !r.ok; });
    var n = res.data.approved || 0;
    var nn = !n ? '' : reg ? grNotifyNote(res.data.notify, 'ТРЗ', 'Няма ТРЗ в графика') : grNotifyNote(res.data.notify, 'обекта', 'Няма получатели за обекта');
    grApproveNote = nn;
    toast((n ? (reg ? '✔ Одобрени от регионалния: ' : '✔ Одобрени: ') + n + (bad.length ? ' · без ' + bad.length + ': ' + bad.map(function(r){ return r.store + ' (' + (r.message || r.reason) + ')'; }).join(', ') : '') : 'Нищо не е одобрено' + (bad.length ? ': ' + bad.map(function(r){ return r.store + ' (' + (r.message || r.reason) + ')'; }).join(', ') : '.')) +
      nn, bad.length || nn ? '#d97706' : undefined);
    return n;
  });
}
function grReturnOpen(store){
  var old = document.getElementById('gr-return-modal');
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-return-modal"><div class="modal"><h3>↩ Върни с коментар — ' + escVal(store) + ', ' + escVal(grMonthLabel(grMonth)) + '</h3>' +
    '<div style="font-size:13px;color:#64748b;margin-bottom:6px;">Графикът става чернова; обектът вижда коментара над графика. Промените остават за новото подаване.</div>' +
    '<textarea id="gr-return-text" rows="4" maxlength="500" style="width:100%;box-sizing:border-box;" placeholder="Какво да поправи обектът — напр. „Иван на 05.11: няма смяна“"></textarea>' +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-return-modal\')">Откажи</button><button class="btn btn-green" id="gr-return-send" onclick="grReturnSend(\'' + escAttrVal(store) + '\')">↩ Върни</button></div></div></div>');
  var t = document.getElementById('gr-return-text'); if(t && t.focus) t.focus();
}
function grReturnSend(store){
  var el = document.getElementById('gr-return-text'), c = el ? String(el.value).trim() : '';
  if(!c){ toast('Напиши коментар — какво да поправи обектът.', '#dc2626'); return; }
  return grApi('return', { store: store, month: grMonth, comment: c }).then(function(res){
    if(!res.ok){ toast('Не е върнат: ' + grErrText(res), '#dc2626'); return; }
    closeModal('gr-return-modal');
    toast('↩ ' + store + ' — върнат с коментар.');
    if(grView === 'overview') return grLoadOverview();
    return grLoadMonth();
  });
}

/* ─── „Промени“ (П2, план одобрен 05.11.2026; решения а–з) ─────────────
   Реалните отклонения от ПОДАДЕН график — лист „Промени“ в бланката v70. Пишат manager /
   регионален / admin за своя обект; „Отразено в ТРЗ“ отмятат ТРЗ и admin; отразената се пипа
   само от admin. Всички проверки са в grafik-api (changes_*); тук са само за бърза подсказка.
   ВТР чл. 19, ал. 4: всяка промяна е актуализация на графика с подпис — „🖨 Промени за подпис“. */
var GR_CH_ACTUALS = [
  ['ЛД', 'ЛД — работена смяна'], ['ЗД', 'ЗД — работена смяна'], ['П', 'П — работена смяна'], ['В', 'В — работена смяна'], ['М', 'М — работена смяна'],
  ['К', 'К — командировка в друг обект'],
  ['почивка', 'почивка — не е дошъл / почивен по размяна'], ['О', 'О — платен отпуск'], ['Б', 'Б — болничен'], ['Н', 'Н — неплатен отпуск'],
  ['Д', 'Д — държавни задължения'], ['А', 'А — с разрешение на администрацията'], ['С', 'С — самоотлъчка'], ['Майч', 'Майч — майчинство']
];
/* Т.3 (03.12.2026): новите работни букви от „Смени и букви“ — след М (като работена смяна). */
function grChActuals(){
  var ex = grExtraWorkList(grData && grData.setup, 'work').filter(function(l){ return !GR_CH_ACTUALS.some(function(a){ return a[0] === l; }) && !grLetterSeasonMsg(l); });
  var i = 5;   // след ЛД, ЗД, П, В, М
  return GR_CH_ACTUALS.slice(0, i).concat(ex.map(function(l){ return [l, l + ' — работена смяна']; }), GR_CH_ACTUALS.slice(i));
}
var GR_CH_FILL = '#F8CBAD';   // „ден с отклонение“ — оранжевото от бланката (ПРИСЪСТВЕНА ФОРМА)
var grChanges = null;         // changes_list за подадения месец; null — чернова или не е зареден
var grChNames = {};           // имейл (малки букви) → име (changes_list → names, 20.11.2026)
var grChTripStores = [];      // обектите за „К“ (changes_list → trip_stores, пакет 1, т.6) — без своя
/* „Въведено от“ / „отметнато от“ — името на човека; имейлът — само ако няма име. */
function grChWho(email){ return email ? (grChNames[String(email).toLowerCase()] || email) : ''; }
function grChCanEdit(){ return grCanEditStaff(); }
function grChCanTrz(){ return !!grMe && (grMe.kind === 'trz' || !!grMe.can_admin); }
/* Пакет 2А, решение 2 (+ 28.11.2026: бъдещите дни — да, напр. планиран отпуск): обектът не пише в „Промени“ за дни
   преди днес − 7 (24.12.2026, дотогава − 2; по датата на компютъра; истината е на сървъра — по София). Регионалният и admin — без ограничение. */
var grChEditId = '';      // пакет 2Б: редактираната промяна в прозореца (за сигнала преди „Запиши“)
var GR_STORE_BACK_DAYS = 7;   // = STORE_BACK_DAYS в grafik-api (решение на Тенчо 24.12.2026)
function grChInWin(day){
  if(grMe && (grMe.kind === 'admin' || grMe.kind === 'regional')) return true;
  var t = new Date(), iso = function(x){ return x.getFullYear() + '-' + grPad(x.getMonth() + 1) + '-' + grPad(x.getDate()); };
  return grMonth + '-' + grPad(day) >= iso(new Date(t.getFullYear(), t.getMonth(), t.getDate() - GR_STORE_BACK_DAYS));
}
var grChErr = false;   // „Промени“ не са се заредили — Excel за ТРЗ спира (23.12.2026)
function grChLoad(auto){
  grChanges = null; grChErr = false;
  if(!grData || !grFiled()) return Promise.resolve();
  var store = grStore, month = grMonth;
  return grApi('changes_list', auto ? { store: store, month: month, auto: true } : { store: store, month: month }).then(function(res){
    if(store !== grStore || month !== grMonth) return;
    grChanges = res.ok ? (res.data.rows || []) : []; grChErr = !res.ok;
    if(grCalc) grRecalc();                                   // 22.12.2026: реалните часове влизат в работния изглед
    grChNames = res.ok && res.data.names ? res.data.names : {};
    grChTripStores = res.ok && Array.isArray(res.data.trip_stores) ? res.data.trip_stores : [];
    if(!res.ok) toast('Промените не се заредиха: ' + grErrText(res), '#dc2626');
  });
}
function grChMap(){
  var m = {};
  (grChanges || []).forEach(function(c){ m[c.staff_id + '|' + c.day] = c; });
  return m;
}
function grChSnapRows(){
  var s = grData && grData.month_row && grData.month_row.snapshot;
  return (s && s.rows) || [];
}
function grChName(staffId){
  var r = grChSnapRows().filter(function(x){ return x.staff_id === staffId; })[0];
  if(r) return r.full_name || r.short_name || '';
  var s = grStaffById(staffId);
  return s ? (s.full_name || s.short_name) : '—';
}
function grChDayLabel(day){
  var M = grCalc.month;
  return grPad(day) + '.' + grPad(M.month) + ' ' + GR_DOW[M.dow[day - 1]];
}
/* „По график“ в списъка „✎ Промени“ и в печата „🖨 Промени за подпис“ (решение на Тенчо 18.12.2026): денят с поправка
   на ТРЗ — поправеният официален код, отбелязан. Само показване: planned_code в базата не се пренаписва; формата
   при въвеждане (grChPlanned) показва това, което сървърът записва — кода от снимката. */
function grChPlanFix(c){ return grFixMapOf(grFixesAll())[c.staff_id + '|' + c.day] || null; }
function grChPlanTxt(c, forPrint){
  var fx = grChPlanFix(c), code = fx ? (fx.code || 'почивка') : (c.planned_code || '');
  if(forPrint) code = grOffCode(code);
  if(forPrint && code && GrafikEngine.isTrip(GrafikEngine.prepare((grData && grData.setup) || {}), c.planned_letter)) return code + (fx ? ' (поправка на ТРЗ)' : '');   // 30.12.2026: „К“ не е в документа
  return (c.planned_letter || 'почивка') + (code ? ' / ' + code : '') + (fx ? (forPrint ? ' (поправка на ТРЗ)' : ' ✎') : '');
}
/* „По график“ — същото, което сървърът ще запише: буквата от графика и кодът от снимката. */
function grChPlanned(staffId, day){
  var L = ((grRows[staffId] || {}).letters || [])[day - 1] || '';
  var r = grChSnapRows().filter(function(x){ return x.staff_id === staffId; })[0];
  var code = r && r.codes ? (r.codes[day - 1] || '') : '';
  return { letter: L, code: code, text: (L || 'почивка') + (code ? ' / ' + code : '') };
}
// Работната буква трябва да има код за договора (часовете — от снимката) и вида ден (сезон / неделя) — както на сървъра.
// 16.12.2026 (работният — свободен): или обикновената смяна по договора (GrafikEngine.officialCode); отказ само при договор без букви.
/* 22.12.2026: часовете са колкото смяната по график (вътрешните часове на буквата — GrafikEngine.internalHours). Сървърът решава. */
/* 22.12.2026: денят е след днес (по компютъра; истината е на сървъра — по София). */
function grChFuture(day){
  var t = new Date(), iso = t.getFullYear() + '-' + grPad(t.getMonth() + 1) + '-' + grPad(t.getDate());
  return grMonth + '-' + grPad(day) > iso;
}
function grHrsSamePlan(hrs, staffId, day, L){
  if(!L) return false;
  if(hrs === L) return true;
  var r = grChSnapRows().filter(function(x){ return x.staff_id === staffId; })[0];
  var hpd = r && +r.hours_per_day ? +r.hours_per_day : 8;
  var E = GrafikEngine, setup = grData.setup || {}, M = E.monthInfo(grMonth, setup.extra_days);
  if(!E.isHours(L) && !grIsWork(L) && L !== 'К' && L !== 'О4') return false;
  return E.internalHours(E.prepare(setup), L, hpd, M.dow[day - 1]) === E.hoursVal(hrs);
}
function grChLetterOk(staffId, day, actual){
  if(GrafikEngine.isHours(actual)) return true;              // 22.12.2026: реалните часове — без код
  if(['ЛД','ЗД','П','В','М','К'].indexOf(actual) < 0 && !grIsWork(actual)) return true;   // т.3: и новите работни букви
  if(grLetterSeasonMsg(actual)) return false;   // т.3: буква без смяна за сезона — и в неделя (както в мрежата)
  var r = grChSnapRows().filter(function(x){ return x.staff_id === staffId; })[0];
  var hpd = r && +r.hours_per_day ? +r.hours_per_day : 8;
  var E = GrafikEngine, setup = grData.setup || {}, M = E.monthInfo(grMonth, setup.extra_days);
  return !!E.officialCode(E.prepare(setup), actual, M.dow[day - 1], hpd);
}
function grChSame(actual, letter){
  var p = letter === 'НО' ? 'Н' : (letter === '' ? 'почивка' : letter);
  return actual === p;
}
function grChangesHtml(){
  if(!grFiled()){
    return '<div class="card" id="gr-ch-draft" style="color:#64748b;">Промените се въвеждат след подаване на графика. По ВТР чл. 19, ал. 4 всяка промяна в утвърдения график е актуализация с подпис.</div>';
  }
  var list = (grChanges || []).slice().sort(function(a, b){ return a.day - b.day || grChName(a.staff_id).localeCompare(grChName(b.staff_id), 'bg'); });
  /* 22.12.2026: реалните часове (число) не се отразяват в ТРЗ — не са „неотразени“. */
  var open = list.filter(function(c){ return !c.trz_done && !GrafikEngine.isRealHoursChange(c); }).length, edit = grChCanEdit(), trz = grChCanTrz(), adm = !!(grMe && grMe.can_admin);
  var h = '<div class="card" id="gr-changes"><div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:8px;">' +
    '<b>Промени — ' + escVal(grStore) + ', ' + escVal(grMonthLabel(grMonth)) + '</b>' +
    '<span id="gr-ch-count" style="color:#64748b;font-size:12px;">' + list.length + (list.length === 1 ? ' промяна' : ' промени') + ' · неотразени в ТРЗ: ' + open + '</span><span style="flex:1"></span>' +
    (edit ? '<button class="btn btn-green" onclick="grChOpen(\'\')">➕ Промяна</button><button class="btn btn-green" id="gr-per-add" onclick="grPerOpen(\'\')" title="Болничен / отпуск за няколко дни — веднъж, от–до">➕ Период</button>' : '') +
    (grPrintChangesList().length ? '<button class="btn-sm" onclick="grPrintChanges()" title="ВТР чл. 19, ал. 4 — актуализация с подпис">🖨 Промени за подпис</button>' : '') + grPresenceButtons() + '</div>';
  if(!list.length){
    h += '<div id="gr-ch-empty" style="color:#64748b;padding:6px 0;">Няма въведени промени за месеца.</div>';
  } else {
    h += '<div class="tbl-wrap"><table id="gr-ch-tbl"><thead><tr><th>Дата</th><th style="text-align:left;">Служител</th><th>По график</th><th>Реално</th><th style="text-align:left;">Основание / документ</th><th>Въведено от</th><th>Отразено в ТРЗ</th>' + (edit || adm ? '<th></th>' : '') + '</tr></thead><tbody>';
    list.forEach(function(c){
      var who = grChWho(c.updated_by || c.created_by || '') + (c.updated_at || c.created_at ? ' · ' + grFmtAt(c.updated_at || c.created_at) : '');
      var tz = GrafikEngine.isRealHoursChange(c) ? '<span class="gr-ch-trz-na" style="color:#94a3b8;" title="Реалните часове са само в работния график — в ТРЗ няма какво да се отразява">—</span>' : trz ? '<input type="checkbox" class="gr-ch-trz" ' + (c.trz_done ? 'checked ' : '') + 'onchange="grChTrz(\'' + escAttrVal(c.id) + '\',this.checked)" title="' + escAttrVal(c.trz_done ? 'отметнато от ' + grChWho(c.trz_done_by) + ' · ' + grFmtAt(c.trz_done_at) : 'отметни, когато е отразено в ТРЗ') + '">'
        : (c.trz_done ? '<span style="color:#16a34a;font-weight:600;" title="' + escAttrVal(grChWho(c.trz_done_by) + ' · ' + grFmtAt(c.trz_done_at)) + '">✔ да</span>' : '<span style="color:#94a3b8;">не</span>');
      var can = (edit && !c.trz_done) || adm;
      h += '<tr id="gr-ch-' + escAttrVal(c.id) + '"><td style="white-space:nowrap;">' + escVal(grChDayLabel(c.day)) + '</td><td style="text-align:left;">' + escVal(grChName(c.staff_id)) + '</td>' +
        (function(){ var fx = grChPlanFix(c); return '<td' + (fx ? ' class="gr-ch-fixed" style="color:#0f766e;" title="' + escAttrVal(grFixTip(fx, grFixSnapCode(c.staff_id, c.day))) + '"' : '') + '>' + escVal(grChPlanTxt(c)) + '</td>'; })() + '<td style="font-weight:700;">' + escVal(c.actual) + (c.trip_store ? '<div class="gr-ch-trip" style="font-weight:400;font-size:11px;color:#475569;">→ ' + escVal(c.trip_store) + '</div>' : '') +
          (c.source === 'daily' ? '<div class="gr-ch-src" style="font-weight:400;font-size:11px;color:#0369a1;" title="Въведено от „✅ Днес“ (дневната присъствена)">📱 дневна</div>' : '') +
          (c.period_id && grPerInfo(c.period_id) ? '<div class="gr-ch-per" style="font-weight:400;font-size:11px;color:#6d28d9;" title="Ден от период — удължава / съкращава се с „📅“">📅 ' +
            escVal(grPerLabel(grPerRows(c.period_id).filter(function(x){ return x.staff_id === c.staff_id; }).map(function(x){ return x.day; }))) + '</div>' : '') +
          (GrafikEngine.isRealHoursChange(c) ? '<div class="gr-ch-offday gr-ch-hrs" style="font-weight:400;font-size:11px;color:#64748b;" title="Реално изработени часове — влизат само в работния график (Часове, До нормата); в официалния, Excel за ТРЗ, присъствената и „Промени за подпис“ денят е по плана">само в работния</div>' : '') +
          (grChOffDay(c) === 'празник' ? '<div class="gr-ch-offday" style="font-weight:400;font-size:11px;color:#64748b;" title="Официален празник със смяна в официалния: денят става почивка — в официалния, присъствената и Excel за ТРЗ (часовете отпадат); редът е в „Промени за подпис“">в официалния — почивка</div>' : grChOffDay(c) ? '<div class="gr-ch-offday" style="font-weight:400;font-size:11px;color:#64748b;" title="Денят няма код в официалния график (напр. махнат по правило 2) — отсъствието е само в работния; в официалния, присъствената и „Промени за подпис“ денят е почивка">само в работния</div>' : '') + '</td>' +
        '<td style="text-align:left;">' + escVal(c.reason) + '</td><td style="font-size:11px;color:#64748b;">' + escVal(who) + '</td><td style="text-align:center;">' + tz + '</td>' +
        (edit || adm ? '<td style="white-space:nowrap;">' + (can ? '<button class="btn-sm" onclick="grChOpen(\'' + escAttrVal(c.id) + '\')"' + (grChInWin(c.day) || grChIsAbs(c.actual) ? '' : ' title="Извън прозореца на обекта — само основанието"') + '>✏️</button>' +
          (c.period_id ? '' : adm || grChInWin(c.day) || grChIsAbs(c.actual) ? ' <button class="btn-sm" onclick="grChDelete(\'' + escAttrVal(c.id) + '\')">✕</button>' : '')
          : '<span style="font-size:11px;color:#94a3b8;" title="Отразена в ТРЗ — само admin">🔒</span>') +
          /* Ден от период: „📅“ — целият период (удължи / съкрати / махни); ✏️ — само този ден (откъсва го при друг вид). */
          (c.period_id ? ' <button class="btn-sm gr-ch-per-btn" onclick="grPerOpen(\'' + escAttrVal(c.period_id) + '\',\'' + escAttrVal(c.staff_id) + '\')" title="Периодът — удължи / съкрати / махни">📅</button>' : '') + '</td>' : '') + '</tr>';
    });
    h += '</tbody></table></div>';
  }
  h += '<div style="font-size:11px;color:#64748b;margin-top:6px;">Една промяна за служител и ден. Отразената в ТРЗ се променя само от admin. Денят с промяна е оранжев в графика; с отсъствие (Б, О, НО…) — лилав, с реалната буква. Болничен / отпуск за няколко дни — „➕ Период“ (веднъж, от–до).</div>';
  return h + '</div>' + grPresenceCheckHtml();
}
function grChOpen(id){
  if(!grChCanEdit() && !(grMe && grMe.can_admin)) return;
  var c = id ? (grChanges || []).filter(function(x){ return x.id === id; })[0] : null;
  if(id && !c) return;
  var M = grCalc.month, rows = grChSnapRows();
  /* Пакет 2А, решение 2: обектът — само днес и 7 дни назад; стара промяна — само основанието. Сървърът решава. */
  /* 18.12.2026 (решение на Тенчо, вариант А): отсъствие — и за по-стари дни; заключено (само основанието) е само друго. */
  var lock = !!c && !grChInWin(c.day) && !grChIsAbs(c.actual), win = [];
  grChEditId = c ? c.id : '';
  for(var w = 1; w <= M.days; w++) if(grChInWin(w)) win.push(w);
  var tnow = new Date(), tday = grMonth === tnow.getFullYear() + '-' + grPad(tnow.getMonth() + 1) ? tnow.getDate() : 0;
  var staffId = c ? c.staff_id : (rows[0] ? rows[0].staff_id : ''), day = c ? c.day : (win.indexOf(tday) >= 0 ? tday : win[0] || tday || M.days);
  var days = ''; for(var d = 1; d <= M.days; d++) if(!lock || d === c.day) days += '<option value="' + d + '"' + (d === day ? ' selected' : '') + '>' + escVal(grChDayLabel(d) + (grChInWin(d) ? '' : ' · само отсъствие')) + '</option>';
  var dis = lock ? ' disabled' : '';
  var ppl = rows.map(function(r){ return '<option value="' + escAttrVal(r.staff_id) + '"' + (r.staff_id === staffId ? ' selected' : '') + '>' + escVal(r.full_name || r.short_name || '') + '</option>'; }).join('');
  var act = grChActuals().map(function(a){ return '<option value="' + escAttrVal(a[0]) + '"' + (c && c.actual === a[0] ? ' selected' : '') + '>' + escVal(a[1]) + '</option>'; }).join('');
  var f = function(lbl, inner){ return '<label style="display:block;margin:6px 0;font-size:13px;">' + lbl + '<br>' + inner + '</label>'; };
  var old = document.getElementById('gr-ch-modal');
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-ch-modal"><div class="modal"><h3>' + (c ? '✏️ Промяна' : '➕ Промяна в графика') + '</h3>' +
    (lock ? '<div id="gr-ch-lock" style="font-size:12px;color:#92400e;background:#fef3c7;border-radius:6px;padding:4px 8px;">Денят е по-стар от днес − ' + GR_STORE_BACK_DAYS + ' дни (прозорецът на обекта) — сменя се само основанието. Друго — регионалният.</div>' : '') +
    f('Дата', '<select id="gr-ch-day" style="width:100%;" onchange="grChPlannedShow()"' + dis + '>' + days + '</select>') +
    f('Служител', '<select id="gr-ch-staff" style="width:100%;" onchange="grChPlannedShow()"' + dis + '>' + ppl + '</select>') +
    f('По график', '<b id="gr-ch-planned"></b>') +
    f('Реално *', '<select id="gr-ch-actual" style="width:100%;" onchange="grChTripShow()"' + dis + '>' + (c && !GrafikEngine.isHours(c.actual) ? '' : '<option value="">— избери —</option>') + act + '</select>') +
    /* 22.12.2026: реално изработени часове — вместо буква (само в работния график). */
    f('или реално изработени часове (0,5–24, само в работния график)', '<input id="gr-ch-hours" class="gr-hrs-in" inputmode="decimal" maxlength="5" placeholder="напр. 10,5" style="width:100%;min-height:44px;" value="' + escAttrVal(c && GrafikEngine.isHours(c.actual) ? c.actual : '') + '" oninput="grChTripShow()"' + dis + '>') +
    /* „К“ — обектът, където е командирован човекът (пакет 1, т.6); часовете при него — пакет 4. */
    '<div id="gr-ch-trip-wrap" style="display:none;">' + f('Командирован в обект *', '<select id="gr-ch-trip" style="width:100%;"' + dis + '><option value="">— избери обект —</option>' +
      grChTripStores.map(function(n){ return '<option value="' + escAttrVal(n) + '"' + (c && c.trip_store === n ? ' selected' : '') + '>' + escVal(n) + '</option>'; }).join('') + '</select>') + '</div>' +
    f('Основание / документ № *', '<input id="gr-ch-reason" style="width:100%;" maxlength="300" value="' + escAttrVal(c ? c.reason : '') + '">') +
    '<div id="gr-ch-corr"></div><div id="gr-ch-rest"></div><div id="gr-ch-sig"></div>' +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-ch-modal\')">Откажи</button><button class="btn btn-green" onclick="grChSave(\'' + escAttrVal(id || '') + '\')">Запиши</button></div></div></div>');
  grChPlannedShow(); grChTripShow();
}
/* 22.12.2026: часовете от полето — „10.5“ / „10,5“ / „ 8 “ → „10,5“ / „8“; невалидно → ''; празно → null. */
function grHoursNorm(s){
  s = String(s === undefined || s === null ? '' : s).trim();
  if(!s) return null;
  if(!/^\d{1,2}(?:[.,]\d)?$/.test(s)) return '';
  var n = +s.replace(',', '.');
  if(!(n * 2 === Math.round(n * 2))) return '';
  var t = n % 1 ? Math.floor(n) + ',5' : String(n);
  return GrafikEngine.isHours(t) ? t : '';
}
var GR_HRS_BAD = 'Часовете са от 0,5 до 24, през 0,5 (напр. 10 или 10,5).';
/* Какво е „Реално“ в прозореца: часовете (ако са попълнени) или буквата. */
function grChActual(){ var h = grHoursNorm(v('gr-ch-hours')); return h === null ? v('gr-ch-actual') : h; }
function grChTripShow(){
  var w = document.getElementById('gr-ch-trip-wrap');
  if(w) w.style.display = grChActual() === 'К' ? '' : 'none';
  grChCorrShow(); grChSigShow();
}
function grChPlannedShow(){
  var el = document.getElementById('gr-ch-planned');
  if(el) el.textContent = grChPlanned(v('gr-ch-staff'), +v('gr-ch-day')).text;
  grChCorrShow(); grChSigShow();
}
/* Одобрен месец, бъдещ ден, друга смяна или почивка → „ползвай ✏️ Корекция“ (решение на Тенчо 30.12.2026). Само подсказка — не спира
   записа; отсъствие, часове и „К“ са за „Промени“ и са без нея. */
var GR_CH_CORR_TXT = 'За нов план за месеца ползвай ✏️ Корекция — размените в „Промени“ не излизат в печата на работния график.';
function grChCorrHint(day, actual){
  return !!grData && grData.status === 'approved' && !!actual && grChFuture(day) && actual !== 'К' && !grChIsAbs(actual) && !GrafikEngine.isHours(actual);
}
function grChCorrShow(){
  var el = document.getElementById('gr-ch-corr');
  if(el) el.innerHTML = grChCorrHint(+v('gr-ch-day'), grChActual()) ? '<div id="gr-ch-corr-txt" style="font-size:12px;color:#1e3a8a;background:#dbeafe;border-radius:6px;padding:4px 8px;margin:6px 0;">ℹ ' + escVal(GR_CH_CORR_TXT) + '</div>' : '';
}
function grChSave(id){
  var hrs = grHoursNorm(v('gr-ch-hours'));
  if(hrs === ''){ toast(GR_HRS_BAD, '#dc2626'); return; }
  if(hrs && v('gr-ch-actual')){ toast('Избери или буква, или часове — не двете.', '#dc2626'); return; }
  var staffId = v('gr-ch-staff'), day = +v('gr-ch-day'), actual = hrs || v('gr-ch-actual'), reason = v('gr-ch-reason'), trip = actual === 'К' ? v('gr-ch-trip') : '';
  if(!staffId || !day){ toast('Избери дата и служител.', '#dc2626'); return; }
  if(!actual){ toast('Избери какво е станало реално.', '#dc2626'); return; }
  if(actual === 'К' && !trip){ toast('При „К“ избери обекта, където е командирован човекът.', '#dc2626'); return; }
  if(!reason){ toast('Основанието / документът е задължително.', '#dc2626'); return; }
  /* 18.12.2026: минал ден (преди днес − 7) — само отсъствие → отсъствие; заключеното (само основанието) минава. Сървърът решава. */
  var cur = id ? (grChanges || []).filter(function(x){ return x.id === id; })[0] : null, reasonOnly = !!cur && !grChInWin(cur.day) && !grChIsAbs(cur.actual);
  if(!reasonOnly && (!grChInWin(day) || (cur && !grChInWin(cur.day))) && !(grChIsAbs(actual) && (!cur || grChIsAbs(cur.actual)))){
    toast('Минал ден (преди днес − ' + GR_STORE_BACK_DAYS + '): обектът въвежда само отсъствие (Б, О, НО, Д, А, С, Майч) с № на документа — смени, „К“ и почивка прави регионалният.', '#dc2626'); return;
  }
  var p = grChPlanned(staffId, day);
  if(grChSame(actual, p.letter)){ toast('Няма отклонение — по график е същото (' + (p.letter || 'почивка') + ').', '#dc2626'); return; }
  if(grRestAt(staffId, day, actual) && !(cur && cur.staff_id === staffId && cur.day === day && cur.actual === actual)){ toast(GR_REST_ABS_TXT, '#dc2626'); return; }
  if(hrs && grChFuture(day)){ toast('Реално изработени часове се пишат само за днес и минали дни — ' + grChDayLabel(day) + ' още не е минал.', '#dc2626'); return; }
  if(hrs && grHrsSamePlan(hrs, staffId, day, p.letter)){ toast('Няма отклонение — по график е ' + p.letter + ' (' + hrs + ' ч.).', '#dc2626'); return; }
  if(!grChLetterOk(staffId, day, actual)){ toast('Буквата „' + actual + '“ няма код за договора на служителя в този ден — избери друга.', '#dc2626'); return; }
  var payload = { store: grStore, month: grMonth, staff_id: staffId, day: day, actual: actual, reason: reason };
  if(trip) payload.trip_store = trip;
  if(id) payload.id = id;
  return grApi('changes_save', payload).then(function(res){
    if(!res.ok){ toast('Не е записана: ' + grErrText(res), '#dc2626'); return; }
    closeModal('gr-ch-modal');
    toast(id ? 'Промяната е обновена.' : 'Промяната е записана.');
    return grChLoad().then(function(){ grRender(); });
  });
}
function grChDelete(id){
  var c = (grChanges || []).filter(function(x){ return x.id === id; })[0];
  if(!c || !confirm('Да махна промяната за ' + grChName(c.staff_id) + ' на ' + grChDayLabel(c.day) + ' (' + c.actual + ')?')) return;
  return grApi('changes_delete', { store: grStore, month: grMonth, id: id }).then(function(res){
    if(!res.ok){ toast('Не е махната: ' + grErrText(res), '#dc2626'); return; }
    toast('Промяната е махната.');
    return grChLoad().then(function(){ grRender(); });
  });
}
function grChTrz(id, done){
  return grApi('changes_trz', { store: grStore, month: grMonth, id: id, done: !!done }).then(function(res){
    if(!res.ok) toast('Не е отметнато: ' + grErrText(res), '#dc2626');
    return grChLoad().then(function(){ grRender(); });
  });
}
/* ─── Период на отсъствие (решение на Тенчо 17.12.2026, по сигнал от Станислава) ─────────────
   Болничен / отпуск и др. след подаването — ВЕДНЪЖ като период: служител, вид, от–до, основание.
   Сървърът (changes_period_save) пише ред за всеки работен ден по график с общ period_id, в една
   транзакция; почивните дни прескача; през два месеца — отказ. Удължава / съкращава / маха се като
   цяло („📅“ на реда). Преди подаването — О / Б направо в работния график (както досега). */
var GR_PER_KINDS = ['Б', 'О', 'Н', 'Д', 'А', 'С', 'Майч'];
var GR_CH_ABS_FILL = '#D9C3F0';   // отсъствие от „Промени“ в клетката — лилаво (различно от О / Б по план и от оранжевото)
/* Буквата в клетката: неплатеният в графика е „НО“, в „Промени“ — „Н“. */
function grChAbsLetter(a){ return a === 'Н' ? 'НО' : a; }
function grChIsAbs(a){ return GR_PER_KINDS.indexOf(a) >= 0; }
/* 18.12.2026: отсъствие в ден без официален код по снимката (с поправката на ТРЗ, ако има) — само в работния (GrafikEngine.absOffDay). */
function grChOffDay(c){
  var r = grFixApply(grChSnapRows(), grFixesAll()).filter(function(x){ return x.staff_id === c.staff_id; })[0];
  if(!r || !Array.isArray(r.codes) || r.codes.length < c.day) return '';
  var cd = r.codes[c.day - 1] || '', neu = r.trz_days === true;
  if(GrafikEngine.absDrop(GrafikEngine.prepare(grData.setup || {}), grCalc.month, c.day - 1, cd, c.actual, neu)) return 'празник';
  return GrafikEngine.absHidden(grCalc.month, c.day - 1, cd, c.actual, c.planned_letter, neu) ? 'без код' : '';
}
/* Телефонът (по ден / по човек) — същото като клетката на компютъра: отсъствие от „Промени“ → реалната буква. */
function grMobAbs(x, day){
  if(!grFiled() || !grChanges || grEmpOut(x, day - 1)) return '';
  var c = grChanges.filter(function(q){ return q.staff_id === x.staff.id && q.day === day; })[0];
  if(c && GrafikEngine.isHours(c.actual)) return grOfficialOn() ? '' : c.actual;   // 22.12.2026: реалните часове — само в работния (както клетката на компютъра)
  if(!c || GR_PER_KINDS.indexOf(c.actual) < 0) return '';
  /* 18.12.2026: в официалния изглед — не, ако денят е без официален код (там е почивка); както клетката на компютъра. */
  if(grOfficialOn()){
    var L = ((grRows[x.staff.id] || {}).letters || [])[day - 1] || '', rm = (x.removed || []).indexOf(day) >= 0, code = (x.codes || [])[day - 1] || '';
    if(GrafikEngine.absHidden(grCalc.month, day - 1, rm ? '' : code || (GrafikEngine.isHours(L) ? L : ''), c.actual, L, grDayRulesOn())) return '';
  }
  return grOfficialOn() ? grOffCode(grChAbsLetter(c.actual)) : grChAbsLetter(c.actual);
}
function grMobAbsHtml(ab, planned){
  return '<b class="gr-mob-abs" style="color:#4c1d95;background:' + GR_CH_ABS_FILL + ';padding:0 6px;border-radius:4px;" title="' + escAttrVal('по план: ' + (planned || 'почивка')) + '">' + escVal(ab) + '</b>';
}
function grPerRows(pid){ return (grChanges || []).filter(function(c){ return !!pid && c.period_id === pid; }); }
function grPerInfo(pid){
  var rows = grPerRows(pid).sort(function(a, b){ return a.day - b.day; });
  if(!rows.length) return null;
  return { from: rows[0].day, to: rows[rows.length - 1].day, rows: rows, actual: rows[0].actual, reason: rows[0].reason, staff_id: rows[0].staff_id,
    trz: rows.some(function(c){ return c.trz_done; }) };
}
function grPerDd(day){ return grPad(day) + '.' + grPad(+grMonth.slice(5, 7)); }
function grPerLabel(days){
  var d = days.slice().sort(function(a, b){ return a - b; });
  return grPerDd(d[0]) + (d.length > 1 ? '–' + grPerDd(d[d.length - 1]) + ' (' + d.length + ' раб. дни)' : '');
}
function grPerOpen(pid, staffId){
  if(!grChCanEdit() && !(grMe && grMe.can_admin)) return;
  var p = pid ? grPerInfo(pid) : null;
  if(pid && !p) return;
  var rows = grChSnapRows(), M = grCalc.month, sid = p ? (staffId || p.staff_id) : (rows[0] ? rows[0].staff_id : '');
  var first = grMonth + '-01', last = grMonth + '-' + grPad(M.days), dis = p ? ' disabled' : '';
  var ppl = rows.map(function(r){ return '<option value="' + escAttrVal(r.staff_id) + '"' + (r.staff_id === sid ? ' selected' : '') + '>' + escVal(r.full_name || r.short_name || '') + '</option>'; }).join('');
  var kinds = GR_CH_ACTUALS.filter(function(a){ return GR_PER_KINDS.indexOf(a[0]) >= 0; })
    .map(function(a){ return '<option value="' + escAttrVal(a[0]) + '"' + (p && p.actual === a[0] ? ' selected' : '') + '>' + escVal(a[1]) + '</option>'; }).join('');
  var f = function(lbl, inner){ return '<label style="display:block;margin:6px 0;font-size:13px;">' + lbl + '<br>' + inner + '</label>'; };
  var old = document.getElementById('gr-per-modal');
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-per-modal"><div class="modal"><h3>' + (p ? '📅 Период на отсъствие' : '➕ Период на отсъствие') + '</h3>' +
    '<div style="font-size:12px;color:#475569;background:#f1f5f9;border-radius:6px;padding:4px 8px;">Записва се ред за всеки работен ден по график; почивните дни се прескачат. Само в рамките на месеца. ' +
      (p ? 'Удължаваш / съкращаваш, като смениш „от“ / „до“ — целият период наведнъж.' : 'Преди подаването на графика — пиши О / Б направо в него.') + '</div>' +
    f('Служител', '<select id="gr-per-staff" onchange="grPerRestShow()" style="width:100%;"' + dis + '>' + ppl + '</select>') +
    f('Вид *', '<select id="gr-per-actual" style="width:100%;" onchange="grPerRestShow()"' + dis + '>' + (p ? '' : '<option value="">— избери —</option>') + kinds + '</select>') +
    '<div style="display:flex;gap:8px;">' + f('От *', '<input type="date" id="gr-per-from" onchange="grPerRestShow()" min="' + first + '" max="' + last + '" value="' + (p ? grMonth + '-' + grPad(p.from) : '') + '">') +
      f('До *', '<input type="date" id="gr-per-to" onchange="grPerRestShow()" min="' + first + '" max="' + last + '" value="' + (p ? grMonth + '-' + grPad(p.to) : '') + '">') + '</div>' +
    '<div id="gr-per-rest" data-pid="' + escAttrVal(pid || '') + '"></div>' +
    f('Основание / документ № * (напр. № на болничния лист)', '<input id="gr-per-reason" style="width:100%;" maxlength="300" value="' + escAttrVal(p ? p.reason : '') + '">') +
    (p && p.trz ? '<div id="gr-per-trz" style="font-size:12px;color:#92400e;">Дни от периода са отразени в ТРЗ — те не се пипат; извън периода не могат да излязат.</div>' : '') +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-per-modal\')">Откажи</button>' +
      (p ? '<button class="btn" id="gr-per-del" onclick="grPerDelete(\'' + escAttrVal(pid) + '\')">🗑 Махни периода</button>' : '') +
      '<button class="btn btn-green" id="gr-per-save" onclick="grPerSave(\'' + escAttrVal(pid || '') + '\')">Запиши</button></div></div></div>');
  grPerRestShow();
}
/* 23.12.2026: кои дни от периода ще се прескочат (О, Н, С, Д, А в почивен / празничен ден); Б и Майч — сивият ред. */
function grPerRestShow(){
  var el = document.getElementById('gr-per-rest'), a = v('gr-per-actual'), from = v('gr-per-from'), to = v('gr-per-to'), no = [], doc = false;
  if(!el) return;
  var own = grPerRows(el.getAttribute('data-pid')).map(function(c){ return c.day; });   // ред, който вече е в периода, остава (grafik-api periodPlan)
  if(a && from && to && from.slice(0, 7) === grMonth && to.slice(0, 7) === grMonth) for(var d = +from.slice(8, 10); d <= +to.slice(8, 10); d++){
    var iso = grMonth + '-' + grPad(d);
    if(grRestAbs(iso, a)){ if(own.indexOf(d) < 0 && grRestAt(v('gr-per-staff'), d, a)) no.push(grRestDd(iso)); } else if(grRestDoc(iso, a)) doc = true;
  }
  el.innerHTML = no.length ? '<div style="font-size:12px;color:#92400e;">Прескачат се (почивни / празнични): ' + escVal(no.join(', ')) + '. ' + escVal(GR_REST_ABS_TXT) + '</div>' : grRestDocHtml(doc);
}
function grPerSave(pid){
  var sid = v('gr-per-staff'), actual = v('gr-per-actual'), from = v('gr-per-from'), to = v('gr-per-to'), reason = v('gr-per-reason');
  if(!sid){ toast('Избери служител.', '#dc2626'); return; }
  if(!actual){ toast('Избери вида на отсъствието.', '#dc2626'); return; }
  if(!from || !to){ toast('Избери „от“ и „до“.', '#dc2626'); return; }
  if(to < from){ toast('„До“ е преди „от“.', '#dc2626'); return; }
  if(!reason){ toast('Основанието / документът е задължително (напр. № на болничния лист).', '#dc2626'); return; }
  var payload = { store: grStore, month: grMonth, staff_id: sid, actual: actual, from: from, to: to, reason: reason };
  if(pid) payload.period_id = pid;
  return grApi('changes_period_save', payload).then(function(res){
    if(!res.ok){ toast('Периодът не е записан: ' + grErrText(res), '#dc2626'); return; }
    var sk = (res.data.skipped || []).length, rs = (res.data.skipped || []).filter(function(x){ return x.rest && x.staff_id === sid; }).map(function(x){ return grRestDd(x.date); });
    closeModal('gr-per-modal');
    toast((pid ? 'Периодът е обновен' : 'Периодът е записан') + ': ' + res.data.days + ' раб. дни' + (sk ? ' · прескочени ' + sk + (rs.length ? ' — почивни / празнични: ' + rs.join(', ') : ' (почивка по график и др.)') : '') + '.');
    return grChLoad().then(function(){ grRender(); });
  });
}
function grPerDelete(pid){
  var p = grPerInfo(pid);
  if(!p || !confirm('Да махна целия период (' + p.actual + ', ' + grPerLabel(p.rows.filter(function(c){ return c.staff_id === p.staff_id; }).map(function(c){ return c.day; })) + ') за ' + grChName(p.staff_id) + '?')) return;
  return grApi('changes_period_delete', { store: grStore, month: grMonth, period_id: pid }).then(function(res){
    if(!res.ok){ toast('Периодът не е махнат: ' + grErrText(res), '#dc2626'); return; }
    closeModal('gr-per-modal');
    toast('Периодът е махнат.');
    return grChLoad().then(function(){ grRender(); });
  });
}
/* Печат за подпис (ВТР чл. 19, ал. 4) — в #mod-print, както графикът; заглавката е от снимката. */
/* Печатът „Промени за подпис“ — съставът на присъствената (Д2, решение на Тенчо 04.12.2026): нашите,
   официално другаде, излизат; промените на гостите (подадени от работния им обект) влизат, с името от
   снимката им и „(работи в …)“. Екранът „✎ Промени“ остава по работния обект — там се пишат и отмятат. */
function grPrintChangesList(){
  var gName = {}, codes = {}, neu = {}, hp = {}, P = GrafikEngine.prepare(grData.setup || {});
  var cut = grCut(), fixAll = grCutAll(cut, 'fixes');   // 18.12.2026: денят с поправка на ТРЗ — по поправения официален код; 29.12: без дните извън датите
  grOffGuests().forEach(function(g, gi){ grFixApply((cut.guests[gi] || g).rows || [], fixAll).forEach(function(r){ gName[r.staff_id] = (r.full_name || r.short_name || '') + ' (работи в „' + g.store + '“)'; codes[r.staff_id] = r.codes; hp[r.staff_id] = +r.hours_per_day || 8; neu[r.staff_id] = r.trz_days === true; }); });
  grFixApply(cut.own.rows, fixAll).forEach(function(r){ codes[r.staff_id] = r.codes; hp[r.staff_id] = +r.hours_per_day || 8; neu[r.staff_id] = r.trz_days === true; });
  /* 18.12.2026: отсъствие в ден без официален код (по снимката) не е в документа — там денят е почивка (както присъствената). */
  /* 22.12.2026: реалните часове (число) не са в документа — само в работния график. */
  /* 23.12.2026: празник с официален код + отсъствие — редът Е тук (часовете отпадат и в Excel за ТРЗ, E.absDrop). */
  /* 30.12.2026: „К“ не е в документа — редът е с кода по договора (както присъствената); същият като по план — няма ред. */
  var tripOf = function(c){
    var cd = codes[c.staff_id] || [], h = hp[c.staff_id] || 8;
    return GrafikEngine.isTrip(P, c.actual) ? GrafikEngine.officialCode(P, c.actual, grCalc.month.dow[c.day - 1], h, grCalc.month.dates[c.day - 1], GrafikEngine.secondRow(P, cd, h) ? 2 : 0) : '';
  };
  var inOff = function(it){ var cd = codes[it.c.staff_id]; if(GrafikEngine.isRealHoursChange(it.c)) return false; it.trip = tripOf(it.c); if(it.trip && Array.isArray(cd) && cd[it.c.day - 1] === it.trip) return false; if(Array.isArray(cd) && GrafikEngine.absDrop(P, grCalc.month, it.c.day - 1, cd[it.c.day - 1] || '', it.c.actual, neu[it.c.staff_id])) return true; return !(Array.isArray(cd) && cd.length >= it.c.day && GrafikEngine.absHidden(grCalc.month, it.c.day - 1, cd[it.c.day - 1] || '', it.c.actual, it.c.planned_letter, neu[it.c.staff_id])); };
  return grOffRows(cut.own.changes, function(c){ return c.staff_id; }).map(function(c){ return { c: c, name: grChName(c.staff_id) }; })
    .concat(grCutGuests(cut, 'changes').map(function(c){ return { c: c, name: gName[c.staff_id] || '—' }; }))
    .filter(inOff)
    .sort(function(a, b){ return a.c.day - b.c.day || a.name.localeCompare(b.name, 'bg'); })
    /* 17.12.2026: периодът на отсъствие — ЕДИН ред за служител (от–до, броят работни дни), на мястото на първия му ден.
       Нов ред, ако между дните има друг ред за човека (откъснат ден) или е сменено основанието на ден —
       иначе интервалът „от–до“ би покрил ден с друга промяна. „По график“ — различните смени в периода. */
    .reduce(function(out, it){
      var c = it.c, k = c.period_id ? c.period_id + '|' + c.staff_id + '|' + c.reason : '';
      var g = k && out.last[c.staff_id] && out.last[c.staff_id].key === k ? out.last[c.staff_id] : null;
      var pl = grChPlanTxt(c, true);   // 18.12.2026: с поправката на ТРЗ
      if(g){ g.days.push(c.day); if(g.planned.indexOf(pl) < 0) g.planned.push(pl); }
      else { g = { c: c, name: it.name, trip: it.trip || '', key: k, days: [c.day], planned: [pl] }; out.list.push(g); }
      out.last[c.staff_id] = g;
      return out;
    }, { list: [], last: {} }).list;
}
function grPrintChanges(){
  if(!grData || !grFiled()) return;
  var items = grPrintChangesList();
  if(!items.length) return;
  var wrap = document.getElementById('mod-print');
  if(!wrap) return;
  var snap = (grData.month_row && grData.month_row.snapshot) || {}, H = snap.header || {};
  var css = '@page{size:A4 landscape;margin:8mm 10mm;}' +
    '#grc-wrap{font-family:Arial,sans-serif;color:#000;}' +
    '.grc-head{display:flex;justify-content:space-between;gap:8mm;font-size:9px;margin-bottom:2mm;}' +
    '.grc-title{text-align:center;font-size:13px;font-weight:700;margin:1mm 0;}' +
    '.grc-tbl{width:277mm;border-collapse:collapse;table-layout:fixed;font-size:8px;}' +
    '.grc-tbl th,.grc-tbl td{box-sizing:border-box;border:1px solid #333;padding:1mm 0.8mm;white-space:normal;word-wrap:break-word;vertical-align:middle;}' +
    '.grc-tbl tr:last-child td{border-bottom:1px solid #333;}' +
    '.grc-tbl th{background:#f1f5f9;font-weight:700;text-align:center;}' +
    '.grc-tbl tr{page-break-inside:avoid;break-inside:avoid;}' +
    '.grc-sign{display:flex;justify-content:space-between;gap:10mm;margin-top:6mm;font-size:9px;break-inside:avoid;}' +
    '@media print{#grc-page{padding:0 !important;}}';
  var cols = '<col style="width:7mm;"><col style="width:20mm;"><col style="width:48mm;"><col style="width:24mm;"><col style="width:20mm;"><col style="width:66mm;"><col style="width:42mm;"><col style="width:50mm;">';
  var rows = items.map(function(it, i){
    var c = it.c;
    return '<tr><td style="text-align:center;">' + (i + 1) + '</td><td style="text-align:center;">' + escVal(it.key && it.days.length > 1 ? grPerLabel(it.days) : grChDayLabel(c.day)) + '</td><td>' + escVal(it.name) + '</td>' +
      '<td style="text-align:center;">' + escVal(it.planned.join(', ')) + '</td><td style="text-align:center;font-weight:700;">' + escVal(it.trip || (c.actual === GrafikEngine.MATERNITY ? 'М (майчинство)' : c.actual)) + '</td>' +   // „М“ сама тук е и сутрешната смяна
      '<td>' + escVal(c.reason) + '</td><td>' + escVal(grChWho(c.created_by)) + '</td><td></td></tr>';
  }).join('');
  wrap.innerHTML = '<style>' + css + '</style>' +
    '<div id="grc-page" style="padding:12px 12px 30px;">' +
      '<div class="no-print" style="display:flex;gap:8px;align-items:center;margin-bottom:10px;">' +
        '<b style="font-size:16px;">🖨 Промени в графика</b><span style="flex:1"></span>' +
        '<button onclick="window.print()" style="border:none;border-radius:8px;padding:8px 16px;background:#16a34a;color:#fff;font-size:13px;font-weight:600;cursor:pointer;">🖨 Принтирай / Запази PDF</button>' +
        '<button onclick="showModule(\'grafik\')" style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 14px;background:#fff;font-size:13px;cursor:pointer;">← Назад</button>' +
      '</div>' +
      '<div id="grc-wrap">' +
        '<div class="grc-head"><div>Предприятие: <b>' + escVal(H.company_name || '') + '</b>, ЕИК ' + escVal(H.company_eik || '') + '<br>Адрес: ' + escVal(H.company_addr || '') + '<br>Обект: <b>' + escVal(H.store_blank_name || grStore) + '</b></div>' +
          '<div style="text-align:right;">Утвърдил: ' + escVal(H.approver || '') + '<br>подпис и печат: ………………</div></div>' +
        '<div class="grc-title" id="grc-title">ПРОМЕНИ В ГРАФИКА ЗА ЯВЯВАНЕ НА РАБОТА</div>' +
        '<div style="text-align:center;font-size:10px;margin-bottom:2mm;">за месец ' + escVal(grMonthLabel(grMonth)) + ' · актуализация по ВТР, чл. 19, ал. 4</div>' +
        '<table class="grc-tbl" id="grc-tbl"><colgroup>' + cols + '</colgroup><thead><tr><th>№</th><th>Дата</th><th>Служител</th><th>По график</th><th>Реално</th><th>Основание / документ №</th><th>Въведено от</th><th>Подпис на служителя</th></tr></thead><tbody>' + rows + '</tbody></table>' +
        '<div class="grc-sign"><div id="grc-made">Изготвил: ………………………… (ръководител обект)</div><div id="grc-appr">Утвърдил: ' + escVal(H.approver || '') + ' ………………………… (управител)</div></div>' +
      '</div>' +
    '</div>';
  grLogOut('print_changes');
  showModule('print');
}

/* ─── „✅ Днес“ — дневна присъствена (пакет 2А, план и решения на Тенчо 27.11.2026) ──────────
   Управителят всеки ден (от телефона) отбелязва кой е дошъл: „Дошъл“ е по подразбиране за всички
   на смяна — едно натискане „✓ Всички дошли — запиши“; отклонение — с клик на човека. Всяко
   отклонение става ред в „✎ Промени“ (source 'daily') на сървъра — без двойно въвеждане.
   Обектът — днес и 7 дни назад („късно“); регионален / admin — всеки ден до днес, извън прозореца
   на обекта — с основание. „Неуточнено“ се уточнява и по-късно („Уточни“). Хората — от снимката на
   подадения график; нов човек → „върни графика“. Всички проверки — в grafik-api (daily_*). */
var grAtt = null;          // daily_get за grStore / grMonth / grAttDate
var grAttDate = '';        // избраният ден (ГГГГ-ММ-ДД); '' — днес (сървърът го избира в месеца)
var grAttEdit = {};        // staff_id → { state, actual, trip_store, note } — незаписаното
var grAttX = {};           // staff_id → true: натиснат ✕ на реда (показва Б / О / ? / Друго… на самия ред)
var grAttSavedAt = '';     // „ЧЧ:ММ“ на успешния запис — бутонът е сив „Записано ✓“, докато нищо не се промени
var GR_ATT_ABSENT = [['Б', 'Б — болничен'], ['О', 'О — платен отпуск'], ['Н', 'НО — неплатен отпуск'], ['Д', 'Д — държавни задължения'],
  ['А', 'А — с разрешение на администрацията'], ['С', 'С — самоотлъчка'], ['Майч', 'Майч — майчинство'], ['почивка', 'почивка (размяна)']];
var GR_ATT_WORK = ['ЛД', 'ЗД', 'П', 'В', 'М'];
// Бутоните за пръст — поне 44 px; причината на отсъствието — едро.
// .gr-att-b задава САМО размера — „Запиши“ / „Откажи“ пазят вида си от .btn / .btn-green (иначе белият фон бие зеленото).
var GR_ATT_CSS = '.gr-att-b{min-height:44px;min-width:44px;}' +
  '.gr-att-yn .gr-att-b,.gr-att-q{padding:6px 10px;font-size:16px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;color:#334155;cursor:pointer;}' +
  '.gr-att-yn .gr-att-b{width:52px;font-size:20px;font-weight:700;margin-left:6px;}' +
  '.gr-att-yes.gr-att-on{background:#16a34a;border-color:#16a34a;color:#fff;}.gr-att-no.gr-att-on{background:#dc2626;border-color:#dc2626;color:#fff;}' +
  '.gr-att-q{font-weight:700;padding:6px 8px;}.gr-att-q.gr-att-on{background:#1e293b;border-color:#1e293b;color:#fff;}' +
  '.gr-att-hrs{min-height:44px;box-sizing:border-box;}' +   // 22.12.2026: полето за часове — за пръст
  '.gr-att-nav{min-height:44px;min-width:44px;}.gr-att-big{font-size:18px;font-weight:700;padding:2px 8px;border-radius:8px;display:inline-block;}';
var GR_ATT_ON = ['ЛД', 'ЗД', 'П', 'В', 'М', 'К'];
/* Т.3 (03.12.2026): „Днес“ няма графика на месеца — новите букви идват от norm_ctx.setup на деня. */
function grAttSetup(){ return grAtt && grAtt.norm_ctx && grAtt.norm_ctx.setup; }
function grAttWork(){
  var st = grAttSetup();
  return GR_ATT_WORK.concat(grExtraWorkList(st, 'work').filter(function(l){ return GR_ATT_WORK.indexOf(l) < 0 && !grLetterSeasonMsg(l, st || {}); }));
}
function grAttLoad(){
  var store = grStore, month = grMonth, date = grAttDate && grAttDate.slice(0, 7) === grMonth ? grAttDate : '';
  return grApi('daily_get', { store: store, month: month, date: date }).then(function(res){
    if(store !== grStore || month !== grMonth) return;
    grAttEdit = {}; grAttX = {}; grAttSavedAt = '';
    if(!res.ok){ grAtt = { error: grErrText(res) }; return; }
    grAtt = res.data; grAttDate = res.data.date || '';
  });
}
/* „Днес“ тегли само деня (daily_get) — без графика на месеца (на телефона — една лека заявка). Друг
   обект / месец от тук → графикът в паметта вече не е техният: grData = null, „📆 График“ го тегли наново. Същото, ако
   месецът още не е дозареден (gr_for.ready) — иначе мрежата излиза със сметката на стария (22.12.2026). */
function grAttShow(seq){
  seq = seq || ++grLoadSeq;
  if(grData && (grData.store !== grStore || String(grData.month || '').slice(0, 7) !== grMonth || (grData.gr_for && !grData.gr_for.ready))){ grData = null; grChanges = null; }
  grAtt = null; grRender();
  return grAttLoad().then(function(){ if(seq === grLoadSeq && grView === 'att') grRender(); });
}
function grAttDirty(){ return Object.keys(grAttEdit).length > 0; }
function grAttLeaveOk(){
  if(grView !== 'att' || !grAttDirty()) return true;
  if(!confirm('Има незаписани отметки за деня — да ги изоставя?')) return false;
  grAttEdit = {}; grAttX = {};
  return true;
}
function grAttOnShift(L){ return GR_ATT_ON.indexOf(L) >= 0 || GrafikEngine.isHours(L || '') || (!!L && !!grExtraWork(grAttSetup())[L]); }
function grAttSame(a, L){ var p = L === 'НО' ? 'Н' : (L === '' ? 'почивка' : L); return a === p; }
// „Реално“ от отметката — както markActual в grafik-api (null — без отклонение).
function grAttActual(st, L){
  var a = st.state === 'trip' ? 'К' : (st.state === 'absent' || st.state === 'other_shift' || st.state === 'extra') ? (st.actual || null) : null;
  return a && !grAttSame(a, L || '') ? a : null;
}
// Състоянието от сървъра: отметката, ако е в съгласие с „Промени“; иначе — промяната (тя е истината).
function grAttServerState(p){
  var L = p.planned_letter || '', c = p.change, ca = c ? c.actual : null;
  if(p.mark){
    var m = { state: p.mark.state, actual: p.mark.actual || null, trip_store: p.mark.trip_store || null, note: p.mark.note || '' };
    if(grAttActual(m, L) === ca) return m;
  }
  if(c){
    if(ca === 'К') return { state: 'trip', actual: 'К', trip_store: c.trip_store || '', note: '' };
    if(grAttWork().indexOf(ca) >= 0 || GrafikEngine.isHours(ca)) return { state: p.on_shift ? 'other_shift' : 'extra', actual: ca, trip_store: null, note: '' };   // 22.12.2026: и реалните часове (от „Промени“)
    return { state: 'absent', actual: ca, trip_store: null, note: '' };
  }
  return { state: p.on_shift ? 'present' : 'off', actual: null, trip_store: null, note: '' };
}
function grAttState(p){ return grAttEdit[p.staff_id] || grAttServerState(p); }
function grAttAbsLabel(a){ var x = GR_ATT_ABSENT.filter(function(y){ return y[0] === a; })[0]; return x ? x[1] : a; }
/* 22.12.2026: смяната или реалните часове („10,5 ч.“). */
function grAttActTxt(a){ return GrafikEngine.isHours(a) ? a + ' ч.' : (a || ''); }
function grAttChip(st, p){
  var s = st.state;
  if(s === 'present') return '<span class="gr-att-chip" data-state="present" style="color:#166534;background:#dcfce7;">✓ дошъл</span>';
  if(s === 'off') return '<span class="gr-att-chip" data-state="off" style="color:#64748b;background:#f1f5f9;">' + (p.planned_letter ? escVal(p.planned_letter) : 'почива') + '</span>';
  if(s === 'unknown') return '<span class="gr-att-chip gr-att-big" data-state="unknown" style="color:#92400e;background:#fef3c7;">? не е дошъл — неуточнено</span>';
  if(s === 'absent') return '<span class="gr-att-chip gr-att-big" data-state="absent" style="color:#991b1b;background:#fee2e2;">✕ ' + escVal(grAttAbsLabel(st.actual)) + '</span>';
  if(s === 'trip') return '<span class="gr-att-chip" data-state="trip" style="color:#9a3412;background:#ffedd5;">К → ' + escVal(st.trip_store || '?') + '</span>';
  if(s === 'other_shift') return '<span class="gr-att-chip" data-state="other_shift" style="color:#1e40af;background:#dbeafe;">↔ ' + escVal(grAttActTxt(st.actual)) + ' вместо ' + escVal(p.planned_letter) + '</span>';
  if(s === 'extra') return '<span class="gr-att-chip" data-state="extra" style="color:#1e40af;background:#dbeafe;">+ ' + escVal(grAttActTxt(st.actual)) + ' (без смяна)</span>';
  return '';
}
function grAttName(p){ return String(p.name || '') + (p.contract_title ? ' · ' + p.contract_title : ''); }   // т.5
function grAttDayLabel(iso){
  var d = new Date(iso + 'T00:00:00Z'), w = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'][d.getUTCDay()];
  return iso.slice(8, 10) + '.' + iso.slice(5, 7) + ' ' + w;
}
function grAttDates(){
  var out = [], d = grAtt.min_date;
  while(d && d <= grAtt.max_date){ out.push(d); var x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); d = x.toISOString().slice(0, 10); }
  if(out.indexOf(grAtt.date) < 0) out.push(grAtt.date);
  /* Т.5 (03.12.2026): дните с неуточнено отсъствие — и извън прозореца на обекта (за „Уточни“). */
  (grAtt.unknown || []).forEach(function(x){ if(x.date && out.indexOf(x.date) < 0) out.push(x.date); });
  return out.sort();
}
function grAttWhoHtml(){
  var D = grAtt.daily;
  if(!D) return '<span id="gr-att-who" style="color:#b45309;font-weight:600;">Денят още не е отбелязан</span>';
  var h = '<span id="gr-att-who" style="color:#166534;">✔ Отбелязано от <b>' + escVal(D.marked_by_name || D.marked_by) + '</b> · ' + escVal(grFmtAt(D.marked_at)) +
    (D.late ? ' <span class="gr-att-late" style="background:#fef3c7;color:#92400e;border-radius:8px;padding:0 6px;font-size:11px;">късно</span>' : '') + '</span>';
  if(D.updated_at) h += '<span style="color:#64748b;font-size:12px;"> · променено от ' + escVal(D.updated_by_name || D.updated_by || '') + ' · ' + escVal(grFmtAt(D.updated_at)) + '</span>';
  if(D.corrected_at) h += '<div id="gr-att-corr" style="font-size:12px;color:#9a3412;">✎ Корекция от ' + escVal(D.corrected_by_name || D.corrected_by || '') + ' · ' + escVal(grFmtAt(D.corrected_at)) + ': ' + escVal(D.correct_reason || '') + '</div>';
  return h;
}
function grAttHtml(){
  if(!grAtt) return '<div class="card" style="color:#94a3b8;">⏳ Зареждане...</div>';
  if(grAtt.error) return '<div class="card" id="gr-error" style="color:#dc2626;">' + escVal(grAtt.error) + '</div>';
  if(!grAtt.filed){
    return '<div class="card" id="gr-att-draft" style="color:#64748b;">Дневната присъствена се води по подаден график. Графикът на ' + escVal(grStore) + ' за ' + escVal(grMonthLabel(grMonth)) +
      (grAtt.status === 'draft' ? ' е чернова' : ' още не е въведен') + ' — първо го подай.</div>';
  }
  var can = !!grAtt.can_mark, dates = grAttDates(), i = dates.indexOf(grAtt.date);
  var h = '<style id="gr-att-css">' + GR_ATT_CSS + '</style><div class="card" id="gr-att-head" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">' +
    '<button class="btn-sm gr-att-nav" onclick="grAttGo(-1)"' + (i <= 0 ? ' disabled' : '') + '>◀</button>' +
    '<select id="gr-att-date" class="gr-att-nav" onchange="grAttPick(this.value)" style="font-size:15px;">' + dates.map(function(d){
      return '<option value="' + d + '"' + (d === grAtt.date ? ' selected' : '') + '>' + escVal(grAttDayLabel(d)) + (d === grAtt.today ? ' · днес' : '') + '</option>';
    }).join('') + '</select>' +
    '<button class="btn-sm gr-att-nav" onclick="grAttGo(1)"' + (i >= dates.length - 1 ? ' disabled' : '') + '>▶</button>' +
    '<button class="btn-sm gr-att-b" id="gr-att-print" onclick="grAttPrintOpen()" title="Лист за подпис — ден или седмица">🖨 Лист</button>' +
    '<span style="flex:1"></span>' + grAttWhoHtml() + '</div>';
  if(!can){
    var why = grAtt.date > grAtt.today ? 'Бъдещ ден — отбелязва се в самия ден.'
      : grCanEditStaff() ? 'Денят е заключен за обекта (днес и ' + grAtt.back_days + ' дни назад) — корекция прави регионалният или admin.' : '';
    if(why) h += '<div class="card" id="gr-att-locked" style="color:#64748b;">🔒 ' + escVal(why) + '</div>';
  }
  if((grAtt.missing || []).length){
    h += '<div class="card" id="gr-att-missing" style="background:#fff7ed;color:#9a3412;">⚠ Не са в подадения график и не могат да се отбележат: <b>' + escVal(grAtt.missing.join(', ')) +
      '</b>. За да ги отбележиш — графикът се връща с „↩ Върни с коментар“ (регионалният, докато е подаден; ТРЗ или admin), добавяш ги и го подаваш пак.</div>';
  }
  h += grAttUnknownHtml();
  var ppl = grAtt.people || [];
  if(!ppl.length) return h + '<div class="card" style="color:#64748b;">Няма служители в графика за този ден.</div>';
  var on = ppl.filter(function(p){ return p.on_shift; }), off = ppl.filter(function(p){ return !p.on_shift; });
  var sig = grAttSignals(), sigN = ppl.filter(function(p){ return grSigBad(sig[p.staff_id]); }).length;
  /* Ред: име (клик → сегашния прозорец) + вдясно ✓ / ✕ (само за хората на смяна — „?“ / „дошъл“ сървърът
     ги приема само за тях). ✕ показва на самия ред Б / О / ? / Друго…; „Друго…“ → сегашния прозорец. */
  var row = function(p){
    var st = grAttState(p), dirty = !!grAttEdit[p.staff_id], id = escAttrVal(p.staff_id), yn = can && p.on_shift;
    var plan = p.planned_letter ? '<b>' + escVal(grAttPlanLetter(p)) + '</b>' + (p.planned_legend ? ' <span style="color:#64748b;font-size:12px;">' + escVal(p.planned_legend) + '</span>' : '') : '<span style="color:#94a3b8;">почивка</span>';
    var resolve = st.state === 'unknown' && !dirty && grAtt.can_resolve && p.mark && p.mark.state === 'unknown'
      ? ' <button class="btn-sm gr-att-resolve" onclick="event.stopPropagation();grAttResolveOpen(\'' + id + '\')">Уточни</button>' : '';
    var bg = st.state === 'absent' ? '#fef2f2' : st.state === 'unknown' ? '#fefce8' : '';
    var no = yn && (st.state !== 'present' || !!grAttX[p.staff_id]);
    var h2 = '<div class="gr-att-person" id="gr-att-' + id + '" data-state="' + st.state + '"' + (dirty ? ' data-dirty="1"' : '') +
      ' style="padding:8px 4px;border-top:1px solid #f1f5f9;font-size:15px;' + (bg ? 'background:' + bg + ';' : '') + (dirty ? 'border-left:4px solid #f59e0b;padding-left:6px;' : '') + '">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
      '<span class="gr-att-name"' + (can ? ' onclick="grAttOpen(\'' + id + '\')" style="cursor:pointer;flex:1;min-width:0;"' : ' style="flex:1;min-width:0;"') + '>' +
      '<span style="font-weight:600;">' + escVal(grAttName(p)) + '</span><br><span style="font-size:13px;">' + plan + '</span>' +
      (yn ? '<div style="margin-top:3px;">' + grAttChip(st, p) + '</div>' : '') + '</span>';
    if(yn){
      h2 += '<span class="gr-att-yn" style="white-space:nowrap;">' + resolve +
        '<button class="gr-att-b gr-att-yes' + (!no ? ' gr-att-on' : '') + '" onclick="grAttYes(\'' + id + '\')" title="Дошъл">✓</button>' +
        '<button class="gr-att-b gr-att-no' + (no ? ' gr-att-on' : '') + '" onclick="grAttNo(\'' + id + '\')" title="Не е дошъл">✕</button></span>';
    } else {
      h2 += '<span style="text-align:right;white-space:nowrap;">' + grAttChip(st, p) + resolve + '</span>';
    }
    h2 += '</div>' + grSigHtml(sig[p.staff_id], 'gr-att-sig');
    if(no){
      var cur = st.state === 'unknown' ? '?' : st.state === 'absent' && (st.actual === 'Б' || st.actual === 'О') ? st.actual : st.state === 'present' ? '' : 'other';
      var qb = function(val, lbl, fn){ return '<button class="gr-att-b gr-att-q' + (cur === val ? ' gr-att-on' : '') + '" data-r="' + val + '" onclick="' + fn + '">' + lbl + '</button>'; };
      h2 += '<div class="gr-att-why" style="display:flex;flex-wrap:wrap;gap:5px;margin-top:6px;">' +
        qb('Б', 'Б', 'grAttQuick(\'' + id + '\',\'Б\')') + qb('О', 'О', 'grAttQuick(\'' + id + '\',\'О\')') +
        qb('?', '? неуточнено', 'grAttQuick(\'' + id + '\',\'?\')') + qb('other', 'Друго…', 'grAttOpen(\'' + id + '\')') + '</div>';
    }
    if(st.state === 'absent') h2 += grRestDocHtml(grRestDoc(grAtt.date, st.actual));
    if(st.note) h2 += '<div style="font-size:12px;color:#64748b;margin-top:3px;' + (yn ? '' : 'text-align:right;') + '">' + escVal(st.note) + '</div>';
    return h2 + '</div>';
  };
  var miss = grAttMissing();
  h += '<div class="card" id="gr-att-count" style="font-size:17px;padding:8px 12px;"><b>' + on.length + '</b> на смяна · <b style="color:' + (miss ? '#dc2626' : '#166534') + ';">' + miss + '</b> ' + (miss === 1 ? 'липсва' : 'липсват') +
    (sigN ? '<div id="gr-att-sig-sum" style="font-size:13px;color:#b45309;margin-top:2px;">⚠ ' + sigN + (sigN === 1 ? ' човек' : ' души') + ' извън нормата / ВТР чл. 19 (прогноза за месеца) — само предупреждение, записът минава</div>' : '') + '</div>';
  var bySec = {}, order = [];
  on.forEach(function(p){ if(!bySec[p.sector]){ bySec[p.sector] = []; order.push(p.sector); } bySec[p.sector].push(p); });
  h += '<div class="card" id="gr-att-on" style="padding:6px 10px;"><div style="font-weight:700;margin-bottom:2px;">На смяна по график — ' + on.length + '</div>';
  order.forEach(function(sk){
    h += '<div class="gr-att-sec" data-sector="' + escAttrVal(sk) + '" style="margin-top:6px;"><div style="font-size:12px;font-weight:700;color:#475569;text-transform:uppercase;">' + escVal(sk) + '</div>' + bySec[sk].map(row).join('') + '</div>';
  });
  if(!on.length) h += '<div style="color:#64748b;padding:6px 0;">Никой не е на смяна по график.</div>';
  h += '</div>';
  if(off.length){
    var offDev = off.filter(function(p){ return grAttState(p).state !== 'off'; }).length;
    h += '<details class="card" id="gr-att-off" style="padding:6px 10px;"' + (offDev ? ' open' : '') + '><summary style="font-weight:700;cursor:pointer;">Не са на смяна — ' + off.length + (offDev ? ' (дошли / отклонения: ' + offDev + ')' : '') + '</summary>' + off.map(row).join('') + '</details>';
  }
  if(can){
    // Залепен за долния край; казва какво записва. Записан ден без промени (след запис, при отваряне, смяна на деня,
    // „Откажи“) — сив „Записано ✓ ЧЧ:ММ“; активен става само при промяна.
    var savedAt = grAttSavedLabel(), saved = savedAt !== null && !grAttDirty();
    h += '<div class="card" id="gr-att-save-box" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;position:sticky;bottom:0;z-index:20;box-shadow:0 -4px 12px rgba(0,0,0,.12);">';
    if(grAtt.needs_reason) h += '<label style="flex-basis:100%;font-size:13px;">Основание за корекцията * <span style="color:#64748b;">(денят е извън прозореца на обекта)</span><br><input id="gr-att-reason" style="width:100%;" maxlength="300"></label>';
    if(grAtt.late && !grAtt.needs_reason && !grAtt.daily) h += '<span style="font-size:12px;color:#92400e;flex-basis:100%;">Минал ден — ще бъде записан като „късно“.</span>';
    h += (grAttDirty() ? '<button class="btn gr-att-b" onclick="grAttReset()">Откажи</button>' : '') +
      (saved ? '<button class="btn gr-att-b" id="gr-att-save" data-saved="1" disabled style="flex:1;font-size:16px;background:#e2e8f0;color:#475569;border-color:#cbd5e1;">Записано ✓' + (savedAt ? ' ' + escVal(savedAt) : '') + '</button>'
        : '<button class="btn btn-green gr-att-b" id="gr-att-save" style="flex:1;font-size:16px;" onclick="grAttSave()">' +
          (miss ? 'Запиши — ' + miss + ' ' + (miss === 1 ? 'липсва' : 'липсват') : '✓ Всички дошли — запиши') + '</button>') + '</div>';
  }
  return h + '<div style="font-size:11px;color:#64748b;margin:4px 2px 12px;">Отклоненията влизат в „✎ Промени“ с основание „Дневна присъствена“. Обектът отбелязва днес и ' + (grAtt.back_days || GR_STORE_BACK_DAYS) + ' дни назад; след това — регионалният.</div>';
}
function grAttGo(n){
  var dates = grAttDates(), i = dates.indexOf(grAtt.date) + n;
  if(i < 0 || i >= dates.length) return;
  return grAttPick(dates[i]);
}
function grAttPick(d){
  if(!grAttLeaveOk()){ grRender(); return Promise.resolve(); }
  grAttDate = d;
  return grAttLoad().then(function(){ if(grView === 'att') grRender(); });
}
function grAttReset(){ grAttEdit = {}; grAttX = {}; grRender(); }
// „ЧЧ:ММ“ за сивия бутон: часът на току-що направения запис; иначе — на последния запис в базата
// (updated_at, иначе marked_at); '' — записан без час; null — денят не е отбелязан.
function grAttSavedLabel(){
  if(grAttSavedAt) return grAttSavedAt;
  var D = grAtt && grAtt.daily;
  if(!D) return null;
  var d = new Date(D.updated_at || D.marked_at || '');
  return isNaN(d.getTime()) ? '' : grPad(d.getHours()) + ':' + grPad(d.getMinutes());
}
// „M липсват“: хората на смяна по график, които не са в обекта (отсъствие, неуточнено, командировка).
function grAttMissing(){
  return ((grAtt && grAtt.people) || []).filter(function(p){ var s = grAttState(p).state; return p.on_shift && (s === 'absent' || s === 'unknown' || s === 'trip'); }).length;
}
// Нова отметка: същата като на сървъра → не е незаписана. Всяка промяна сваля „Записано ✓“.
function grAttSet(id, st){
  var p = grAttPerson(id);
  if(!p) return;
  var was = grAttServerState(p);
  if(was.state === st.state && (was.actual || null) === (st.actual || null) && (was.trip_store || null) === (st.trip_store || null) && (was.note || '') === (st.note || '')) delete grAttEdit[id];
  else grAttEdit[id] = st;
  grAttSavedAt = '';
}
function grAttYes(id){
  var p = grAttPerson(id);
  if(!p || !grAtt.can_mark || !p.on_shift) return;
  delete grAttX[id];
  grAttSet(id, { state: 'present', actual: null, trip_store: null, note: grAttState(p).note || '' });
  grRender();
}
function grAttNo(id){
  var p = grAttPerson(id);
  if(!p || !grAtt.can_mark || !p.on_shift) return;
  if(grAttX[id]) delete grAttX[id]; else grAttX[id] = true;
  grRender();
}
/* 23.12.2026: О, Н, С, Д, А в почивен / празничен ден без смяна в официалния (rest_ok от daily_get — тук графикът може да не е зареден) — отказ; записаното преди това (или същото по график) минава. */
function grAttRestNo(p, a){
  var was = grAttServerState(p);
  return grRestAbs(grAtt.date, a) && p.rest_ok !== true && !grAttSame(a, p.planned_letter) && !(was.state === 'absent' && was.actual === a);
}
function grAttRestShow(sid, box){
  var el = document.getElementById(box), s = document.getElementById(sid);
  if(el) el.innerHTML = grRestDocHtml(!!s && s.style.display !== 'none' && grRestDoc(grAtt.date, s.value));
}
// Б / О / ? от реда — без прозореца; бележката (ако има) остава.
function grAttQuick(id, r){
  var p = grAttPerson(id);
  if(!p || !grAtt.can_mark || !p.on_shift) return;
  if(grAttRestNo(p, r)){ toast(GR_REST_ABS_TXT, '#dc2626'); return; }
  var note = grAttState(p).note || '';
  delete grAttX[id];
  grAttSet(id, r === '?' ? { state: 'unknown', actual: null, trip_store: null, note: note } : { state: 'absent', actual: r, trip_store: null, note: note });
  grRender();
}
function grAttPerson(id){ return ((grAtt && grAtt.people) || []).filter(function(p){ return p.staff_id === id; })[0] || null; }
/* Изборът за човек — голям списък за телефона. „Готово“ само пази избора; записът е с „Запиши деня“. */
function grAttOpen(id){
  var p = grAttPerson(id);
  if(!p || !grAtt.can_mark) return;
  var st = grAttState(p), on = p.on_shift;
  var opt = function(val, lbl, extra){
    return '<label class="gr-att-opt" style="display:block;padding:10px 6px;border-bottom:1px solid #f1f5f9;font-size:15px;"><input type="radio" name="gr-att-st" value="' + val + '"' + (st.state === val ? ' checked' : '') + ' onchange="grAttOptShow()"> ' + lbl + (extra || '') + '</label>';
  };
  var sel = function(sid, list, cur){
    return '<select id="' + sid + '"' + (sid === 'gr-att-abs' ? ' onchange="grAttRestShow(\'gr-att-abs\',\'gr-att-rest\')"' : '') + ' style="margin-left:24px;margin-top:4px;font-size:15px;">' + list.map(function(x){
      var o = Array.isArray(x) ? x : [x, x];
      return '<option value="' + escAttrVal(o[0]) + '"' + (o[0] === cur ? ' selected' : '') + '>' + escVal(o[1]) + '</option>';
    }).join('') + '</select>';
  };
  var work = grAttWork().filter(function(l){ return !on || l !== p.planned_letter; });
  /* 22.12.2026: реално изработени часове — до смяната (друга смяна / дошъл без смяна); влизат само в работния график. */
  var hrsIn = '<br><input id="gr-att-hours" class="gr-att-hrs" inputmode="decimal" maxlength="5" placeholder="или часове, напр. 10,5" value="' + escAttrVal((st.state === 'other_shift' || st.state === 'extra') && GrafikEngine.isHours(st.actual) ? st.actual : '') + '" style="margin-left:24px;margin-top:4px;font-size:15px;width:160px;">';
  var h = '<div class="modal-bg open" id="gr-att-modal"><div class="modal"><h3>' + escVal(grAttName(p)) + '</h3>' +
    '<div style="font-size:13px;color:#64748b;margin-bottom:6px;">По график: <b>' + escVal(p.planned_letter || 'почивка') + '</b>' + (p.planned_legend ? ' · ' + escVal(p.planned_legend) : '') + '</div>';
  if(on){
    h += opt('present', '✓ Дошъл') + opt('absent', '✕ Не е дошъл — причина', '<br>' + sel('gr-att-abs', GR_ATT_ABSENT, st.state === 'absent' ? st.actual : 'Б')) +
      opt('unknown', '? Не е дошъл — причината още не е ясна') +
      opt('other_shift', '↔ Друга смяна', '<br>' + sel('gr-att-shift', work, st.state === 'other_shift' ? st.actual : work[0]) + hrsIn);
  } else {
    h += opt('off', 'Не е на смяна (както е по график)') + opt('extra', '+ Дошъл, без да е на смяна', '<br>' + sel('gr-att-shift', work, st.state === 'extra' ? st.actual : 'П') + hrsIn) +
      opt('absent', '✕ Друго отсъствие (напр. болничен в отпуска)', '<br>' + sel('gr-att-abs', GR_ATT_ABSENT, st.state === 'absent' ? st.actual : 'Б'));
  }
  h += opt('trip', 'К → командирован в друг обект', '<br>' + sel('gr-att-trip', [['', '— избери обект —']].concat((grAtt.trip_stores || []).map(function(n){ return [n, n]; })), st.trip_store || ''));
  h += '<div id="gr-att-rest"></div><label style="display:block;margin-top:8px;font-size:13px;">Бележка (по желание, напр. № на болничния)<br><input id="gr-att-note" style="width:100%;" maxlength="200" value="' + escAttrVal(st.note || '') + '"></label>' +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-att-modal\')">Откажи</button><button class="btn btn-green" id="gr-att-ok" onclick="grAttApply(\'' + escAttrVal(id) + '\')">Готово</button></div></div></div>';
  var old = document.getElementById('gr-att-modal');
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', h);
  grAttOptShow();
}
function grAttOptShow(){
  var r = document.querySelector('#gr-att-modal input[name="gr-att-st"]:checked'), s = r ? r.value : '';
  var show = function(id, on){ var el = document.getElementById(id); if(el) el.style.display = on ? '' : 'none'; };
  show('gr-att-abs', s === 'absent'); show('gr-att-shift', s === 'other_shift' || s === 'extra'); show('gr-att-hours', s === 'other_shift' || s === 'extra'); show('gr-att-trip', s === 'trip');
  grAttRestShow('gr-att-abs', 'gr-att-rest');
}
function grAttApply(id){
  var p = grAttPerson(id), r = document.querySelector('#gr-att-modal input[name="gr-att-st"]:checked');
  if(!p || !r) return;
  var s = r.value, st = { state: s, actual: null, trip_store: null, note: v('gr-att-note') };
  if(s === 'absent'){
    st.actual = v('gr-att-abs');
    if(grAttRestNo(p, st.actual)){ toast(GR_REST_ABS_TXT, '#dc2626'); return; }
  }
  if(s === 'other_shift' || s === 'extra'){
    var hrs = grHoursNorm(v('gr-att-hours'));                 // 22.12.2026: часовете (ако са попълнени) — вместо буквата
    if(hrs === ''){ toast(GR_HRS_BAD, '#dc2626'); return; }
    if(hrs && s === 'other_shift' && hrs === p.planned_letter){ toast('Това е смяната по график — „Дошъл“.', '#dc2626'); return; }
    st.actual = hrs || v('gr-att-shift');
  }
  if(s === 'trip'){ st.actual = 'К'; st.trip_store = v('gr-att-trip'); if(!st.trip_store){ toast('Избери обекта на командировката.', '#dc2626'); return; } }
  delete grAttX[id];
  grAttSet(id, st);
  closeModal('gr-att-modal');
  grRender();
}
function grAttSave(){
  if(!grAtt || !grAtt.can_mark) return;
  var payload = { store: grStore, month: grMonth, date: grAtt.date, marks: grAtt.people.map(function(p){
    var st = grAttState(p), m = { staff_id: p.staff_id, state: st.state };
    if(st.actual && st.state !== 'present' && st.state !== 'off' && st.state !== 'unknown') m.actual = st.actual;
    if(st.state === 'trip') m.trip_store = st.trip_store;
    if(st.note) m.note = st.note;
    return m;
  }) };
  if(grAtt.needs_reason){
    payload.correct_reason = v('gr-att-reason');
    if(payload.correct_reason.length < 3){ toast('Напиши основание за корекцията.', '#dc2626'); return; }
  }
  var btnEl = document.getElementById('gr-att-save');
  if(btnEl) btnEl.disabled = true;
  var store = grStore, month = grMonth;
  return grApi('daily_save', payload).then(function(res){
    if(store !== grStore || month !== grMonth) return;
    if(!res.ok){
      if(btnEl) btnEl.disabled = false;
      toast('Не е записано: ' + grErrText(res), '#dc2626');
      return;
    }
    var now = new Date(), p2 = function(n){ return (n < 10 ? '0' : '') + n; };
    grAtt = res.data; grAttEdit = {}; grAttX = {}; grAttSavedAt = p2(now.getHours()) + ':' + p2(now.getMinutes());
    toast('Денят е отбелязан.');
    return grChLoad().then(function(){ if(grView === 'att') grRender(); });
  });
}
/* Т.5 (Станислава, 03.12.2026): „Уточни“ не се стигаше — бутонът беше само на заключен ден, а обектът
   не избира ден извън прозореца (за офиса денят не е заключен никога). Сървърът дава неуточнените
   за месеца (unknown, само за който пише в обекта); картата води до деня и отваря „Уточни“. */
function grAttUnknownHtml(){
  var un = (grAtt && grAtt.unknown) || [];
  if(!un.length || !grAtt.can_resolve && !grAtt.can_mark) return '';
  return '<div class="card" id="gr-att-unknown" style="background:#fefce8;color:#854d0e;">⚠ Неуточнени отсъствия (' + un.length + ') — посочи причината:' +
    un.map(function(x){
      return '<div class="gr-att-unk" style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 0;border-top:1px solid #fde68a;">' +
        '<span>' + escVal(grAttDayLabel(x.date)) + ' · <b>' + escVal(x.name || '') + '</b></span>' +
        '<button class="btn-sm gr-att-unk-go" onclick="grAttUnknownGo(\'' + escAttrVal(x.date) + '\',\'' + escAttrVal(x.staff_id) + '\')">Уточни</button></div>';
    }).join('') + '</div>';
}
function grAttUnknownGo(date, id){
  var go = date === (grAtt && grAtt.date) ? Promise.resolve() : grAttPick(date);
  return go.then(function(){
    if(!grAtt || grAtt.date !== date) return;   // „Напусни без запис?“ — отказано
    if(!grAttPerson(id)){ toast('Човекът не е в графика за този ден.', '#dc2626'); return; }
    grAttResolveOpen(id);
  });
}
/* Решение 3: „неуточнено“ — причината и по-късно (само тя; друго — регионалният с корекция). */
function grAttResolveOpen(id){
  var p = grAttPerson(id);
  if(!p) return;
  var old = document.getElementById('gr-att-modal');
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-att-modal"><div class="modal"><h3>Уточни: ' + escVal(grAttName(p)) + '</h3>' +
    '<div style="font-size:13px;color:#64748b;">' + escVal(grAttDayLabel(grAtt.date)) + ' — отбелязан „не е дошъл, неуточнено“.</div>' +
    '<label style="display:block;margin:8px 0;font-size:13px;">Причина *<br><select id="gr-att-res-abs" onchange="grAttRestShow(\'gr-att-res-abs\',\'gr-att-res-rest\')" style="width:100%;font-size:15px;">' + GR_ATT_ABSENT.map(function(a){ return '<option value="' + escAttrVal(a[0]) + '">' + escVal(a[1]) + '</option>'; }).join('') + '</select></label><div id="gr-att-res-rest"></div>' +
    '<label style="display:block;margin:8px 0;font-size:13px;">Бележка (напр. № на болничния)<br><input id="gr-att-res-note" style="width:100%;" maxlength="200" value="' + escAttrVal((p.mark && p.mark.note) || '') + '"></label>' +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-att-modal\')">Откажи</button><button class="btn btn-green" id="gr-att-res-ok" onclick="grAttResolve(\'' + escAttrVal(id) + '\')">Запиши</button></div></div></div>');
  grAttRestShow('gr-att-res-abs', 'gr-att-res-rest');
}
function grAttResolve(id){
  var store = grStore, month = grMonth, pr = grAttPerson(id);
  if(pr && grAttRestNo(pr, v('gr-att-res-abs'))){ toast(GR_REST_ABS_TXT, '#dc2626'); return; }
  return grApi('daily_resolve', { store: store, month: month, date: grAtt.date, staff_id: id, actual: v('gr-att-res-abs'), note: v('gr-att-res-note') }).then(function(res){
    if(store !== grStore || month !== grMonth) return;
    if(!res.ok){ toast('Не е записано: ' + grErrText(res), '#dc2626'); return; }
    closeModal('gr-att-modal');
    grAtt = res.data; grAttEdit = {};
    toast('Причината е записана.');
    return grChLoad().then(function(){ if(grView === 'att') grRender(); });
  });
}

/* ─── Сигнал за нормата и ВТР чл. 19 (пакет 2Б, т.1, решения на Тенчо 28.11.2026) ─────────
   Изчислението е GrafikEngine.changeSignals (= presence, както „Проверка — реално“): прогноза за
   месеца — изминалите дни реално, оставащите по график. Показва разликата спрямо нормата и само
   нарушенията по ВТР, които идват от промените (тези от подадения план — не). Само предупреждение:
   нищо не спира записа. Д, А и С намаляват законовата норма (30.12.2026), вътрешната цел — не. */
function grSigBad(s){ return !!s && (s.diff !== 0 || s.warnings.length > 0); }
function grSigHtml(s, cls){
  if(!grSigBad(s)) return '';
  var parts = [];
  if(s.diff !== 0) parts.push('<span class="gr-sig-norm">месец: ' + (s.diff > 0 ? '+' : '−') + grHrsTxt(Math.abs(s.diff)) + ' ч. ' + (s.diff > 0 ? 'над' : 'под') + ' нормата</span>' +
    (s.da ? ' <span class="gr-sig-da" style="color:#64748b;">(Д / А не намаляват вътрешната цел)</span>' : ''));
  s.warnings.forEach(function(w){ parts.push('<span class="gr-sig-vtr">ВТР чл. 19: ' + escVal(w.text) + '</span>'); });
  return '<div class="' + cls + '" style="font-size:12px;color:#b45309;margin-top:3px;" title="Прогноза за месеца: изминалите дни — реално, оставащите — по график. Само предупреждение — записът минава.">⚠ ' + parts.join(' · ') + '</div>';
}
// „✅ Днес“: с незаписаните отметки — промените за деня са тези, които записът ще остави (както daily_save).
function grAttSignals(){
  var N = grAtt && grAtt.norm_ctx;
  if(!N || !grAtt.date) return {};
  var day = +String(grAtt.date).slice(8, 10);
  var ch = (N.changes || []).filter(function(c){ return c.day !== day; }), pairs = [], P = null;
  (grAtt.people || []).forEach(function(p){
    var a = grAttActual(grAttState(p), p.planned_letter);
    if(a) ch.push({ staff_id: p.staff_id, day: day, actual: a, planned_letter: p.planned_letter || '' });   // 22.12.2026: + planned_letter (реалните часове)
    /* Човек с 2 договора: отметката е една, сървърът я пренася и на втория (pairMark) — сигналът е по сбора (22.12.2026). */
    if(!p.pair_staff_id) return;
    pairs.push({ first: p.staff_id, second: p.pair_staff_id });
    var a2 = a ? GrafikEngine.pairActual(a, 1, P = P || GrafikEngine.prepare(N.setup || {})) : '', L2 = p.pair_planned_letter || '';
    if(a2 && !grAttSame(a2, L2)) ch.push({ staff_id: p.pair_staff_id, day: day, actual: a2, planned_letter: L2 });
  });
  try { return GrafikEngine.changeSignals(N.setup || {}, String(grAtt.date).slice(0, 7), N.rows || [], ch, pairs); } catch(e){ return {}; }
}
/* Двата договора на човека — ако и двата са в подадения график (снимката); иначе null. on — дните на втория в месеца. */
function grChPair(staffId){
  var s = grStaffById(staffId), m = s && grPairMate(s);
  if(!m || [s.id, m.id].some(function(id){ return !grChSnapRows().some(function(r){ return r.staff_id === id; }); })) return null;
  var a = grPairPart(s) === 1 ? s : m, b = a === s ? m : s;
  return { first: a.id, second: b.id, from: b.hired_on || '', to: b.left_on || '' };
}
// „✎ Промени“ → прозорецът „Промяна“: какво става с човека след тази промяна, преди „Запиши“.
function grChSigShow(){
  var rs = document.getElementById('gr-ch-rest'), rd = +v('gr-ch-day');
  if(rs) rs.innerHTML = grRestDocHtml(!!rd && grRestDoc(grMonth + '-' + grPad(rd), grChActual()));
  var el = document.getElementById('gr-ch-sig');
  if(!el) return;
  var staffId = v('gr-ch-staff'), day = +v('gr-ch-day'), actual = grChActual();
  if(!staffId || !day || !actual || !grData){ el.innerHTML = ''; return; }
  /* Човек с 2 договора (22.12.2026): какво ще остави записът и на другия договор — както changes_save (pairMirrorOf). */
  var pr = grChPair(staffId), mate = pr ? (pr.first === staffId ? pr.second : pr.first) : '', a2 = '', old = null, oldA = '';
  if(mate){
    var P = GrafikEngine.prepare(grData.setup || {}), part = pr.first === staffId ? 1 : 2, ms = grStaffById(mate), iso = grMonth + '-' + grPad(day);
    a2 = GrafikEngine.pairActual(actual, part, P);
    if(a2 && ((ms.hired_on && iso < ms.hired_on) || (ms.left_on && iso > ms.left_on) || grChSame(a2, grChPlanned(mate, day).letter))) a2 = '';
    old = (grChanges || []).filter(function(c){ return c.id === grChEditId; })[0] || null;
    oldA = old ? GrafikEngine.pairActual(old.actual, part, P) : '';
  }
  var ch = (grChanges || []).filter(function(c){
      if(mate && c.staff_id === mate && ((a2 && c.day === day) || (oldA && c.day === old.day && c.actual === oldA))) return false;
      return c.id !== grChEditId && !(c.staff_id === staffId && c.day === day);
    }).map(function(c){ return { staff_id: c.staff_id, day: c.day, actual: c.actual, planned_letter: c.planned_letter }; });
  if(!grChSame(actual, grChPlanned(staffId, day).letter)) ch.push({ staff_id: staffId, day: day, actual: actual, planned_letter: grChPlanned(staffId, day).letter });   // 22.12.2026: + planned_letter
  if(a2) ch.push({ staff_id: mate, day: day, actual: a2, planned_letter: grChPlanned(mate, day).letter });
  var own = grCut().own.rows, empOf = {};
  own.forEach(function(r){ if(r.emp) empOf[r.staff_id] = r.emp; });
  ch = ch.filter(function(c){ return !GrafikEngine.empOutDay(empOf[c.staff_id], grMonth + '-' + grPad(c.day)); });   // 29.12.2026: както редовете — без дните извън датите
  var s = null;
  try { s = GrafikEngine.changeSignals(grData.setup || {}, grMonth, own, ch, pr ? [pr] : [])[staffId] || null; } catch(e){ s = null; }
  el.innerHTML = !s ? '' : grSigBad(s) ? '<div style="font-size:12px;font-weight:600;color:#b45309;margin-top:4px;">След тази промяна (само предупреждение — записът минава):</div>' + grSigHtml(s, 'gr-ch-sig-msg')
    : '<div class="gr-ch-sig-ok" style="font-size:12px;color:#16a34a;margin-top:4px;">✓ След тази промяна — в нормата, без нови нарушения по ВТР чл. 19.</div>';
}

/* ─── Лист за подпис на дневната присъствена (пакет 2Б, т.2, решения на Тенчо 28.11.2026) ─────
   Ден — A4 портрет: служител, смяна по график, реално, подпис; горе кой и кога е отбелязал. В таблицата —
   само хората на смяна по график и тези с реално отклонение (дошъл без смяна, К, друга смяна…);
   почиващите — един ред „Почивка: …“ под таблицата, без подпис (поправка 30.11.2026 — една страница).
   Седмица (пон–нед около избрания ден, и през границата на месеца) — един лист A4 хоризонтално:
   по ден две подколони — „реално“ (графикът под него, дребно и сиво) и „подпис“; долу кой е
   отбелязал всеки ден. Данните — daily_range (всеки ден спрямо подадения график на своя месец).
   Ориентацията — от самия лист: size с !important, за да не я сменя друго @page в страницата
   (седмицата излизаше „Портрет“ на 2 страници, 28.11.2026). Именувана страница (page: …) НЕ помага —
   в DOM-а на портала първата страница не взема името ѝ (мерено в Edge 158, 30.11.2026). */
function grIsoAdd(iso, n){ var d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function grAttWeekFrom(iso){ var w = new Date(iso + 'T00:00:00Z').getUTCDay() || 7; return grIsoAdd(iso, 1 - w); }
function grIsoTxt(iso){ return iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4); }
function grAttPrintOpen(){
  if(!grAtt || !grAtt.date) return;
  var from = grAttWeekFrom(grAtt.date), to = grIsoAdd(from, 6);
  var old = document.getElementById('gr-attp-modal');
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-attp-modal"><div class="modal"><h3>🖨 Лист за подпис</h3>' +
    '<div style="font-size:13px;color:#64748b;margin-bottom:8px;">Дневна присъствена — ' + escVal(grStore) + '</div>' +
    '<div style="display:flex;flex-direction:column;gap:8px;">' +
      '<button class="btn gr-att-b" id="gr-attp-day" onclick="grAttPrint(false)">Ден — ' + escVal(grAttDayLabel(grAtt.date)) + '</button>' +
      '<button class="btn gr-att-b" id="gr-attp-week" onclick="grAttPrint(true)">Седмица — ' + escVal(from.slice(8, 10) + '.' + from.slice(5, 7) + ' – ' + grIsoTxt(to)) + '</button>' +
    '</div><div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-attp-modal\')">Откажи</button></div></div></div>');
}
function grAttPrint(week){
  if(!grAtt || !grAtt.date) return Promise.resolve();
  var from = week ? grAttWeekFrom(grAtt.date) : grAtt.date, days = week ? 7 : 1;
  return grApi('daily_range', { store: grStore, month: from.slice(0, 7), from: from, days: days }).then(function(res){
    if(!res.ok){ toast('Листът не се направи: ' + grErrText(res), '#dc2626'); return; }
    closeModal('gr-attp-modal');
    grAttPrintRender(res.data, week);
  });
}
// „Реално“ за листа: отметката, ако е в съгласие с „Промени“, иначе промяната (grAttServerState).
// Неотбелязан ден без промяна — празно (за попълване на ръка).
function grAttRealText(p, daily, short){
  if(!p.mark && !p.change){
    if(!daily) return '';
    return p.on_shift ? (short ? '✓' : 'дошъл') : (short ? '' : 'почивка');
  }
  var st = grAttServerState(p);
  if(st.state === 'present') return short ? '✓' : 'дошъл';
  if(st.state === 'off') return short ? '' : 'почивка';
  if(st.state === 'unknown') return short ? '?' : '? неуточнено';
  if(st.state === 'absent') return short ? (st.actual === 'Майч' ? 'М' : st.actual) : grAttAbsLabel(st.actual);
  if(st.state === 'trip') return 'К → ' + (st.trip_store || '?');
  if(st.state === 'other_shift') return short ? st.actual : grAttActTxt(st.actual) + ' (вместо ' + p.planned_letter + ')';
  if(st.state === 'extra') return short ? '+' + st.actual : '+ ' + grAttActTxt(st.actual) + ' (без смяна)';
  return '';
}
/* т.5б: човек с 2 договора е един ред в „Днес“ — буквите на двата договора („П + В“). */
function grAttPlanLetter(p){ return String(p.planned_letter || '') + (p.pair_planned_letter ? ' + ' + p.pair_planned_letter : ''); }
function grAttPlanText(p, short){
  if(!p.planned_letter) return 'почивка';
  return grAttPlanLetter(p) + (short ? '' : p.planned_legend ? ' · ' + p.planned_legend : p.planned_code ? ' · ' + p.planned_code + (p.pair_planned_code ? ' + ' + p.pair_planned_code : '') : '');
}
function grAttWhoText(x){
  if(!x.filed) return 'няма подаден график';
  var D = x.daily;
  if(!D) return 'денят не е отбелязан';
  var t = 'Отбелязано от ' + (D.marked_by_name || D.marked_by || '') + ' · ' + grFmtAt(D.marked_at) + (D.late ? ' (късно)' : '');
  if(D.updated_at) t += '; променено от ' + (D.updated_by_name || D.updated_by || '') + ' · ' + grFmtAt(D.updated_at);
  if(D.corrected_at) t += '; корекция от ' + (D.corrected_by_name || D.corrected_by || '') + ' · ' + grFmtAt(D.corrected_at) + ': ' + (D.correct_reason || '');
  return t;
}
// Хората от всички дни — подредени по сектор и име (както на екрана); за всеки — данните по дата.
function grAttPrintPeople(list){
  var by = {}, out = [];
  list.forEach(function(x){
    (x.people || []).forEach(function(p){
      if(!by[p.staff_id]){ by[p.staff_id] = { p: p, days: {} }; out.push(by[p.staff_id]); }
      by[p.staff_id].days[x.date] = p;
    });
  });
  out.sort(function(a, b){ return a.p.sector_order - b.p.sector_order || String(a.p.sector).localeCompare(String(b.p.sector), 'bg') || String(a.p.name).localeCompare(String(b.p.name), 'bg'); });
  return out;
}
var GR_ATTP_DOW = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
function grAttPrintRender(data, week){
  var wrap = document.getElementById('mod-print');
  if(!wrap) return;
  var list = data.list || [], ppl = grAttPrintPeople(list), ncol = week ? 2 + list.length * 2 : 5;
  // Правило 12: глобалните правила за таблиците важат и тук — white-space, долната рамка и box-sizing са изрични.
  var css = '@page{size:A4 ' + (week ? 'landscape' : 'portrait') + ' !important;margin:' + (week ? '8mm 10mm' : '10mm') + ' !important;}' +
    '#gra-wrap{font-family:Arial,sans-serif;color:#000;}' +
    '.gra-title{text-align:center;font-size:13px;font-weight:700;margin:1mm 0;}' +
    '.gra-sub{text-align:center;font-size:10px;margin-bottom:2mm;}' +
    '.gra-who{font-size:9px;margin-bottom:2mm;}' +
    '.gra-tbl{width:' + (week ? '277mm' : '190mm') + ';border-collapse:collapse;table-layout:fixed;font-size:' + (week ? '8px' : '10px') + ';}' +
    '.gra-tbl th,.gra-tbl td{box-sizing:border-box;border:1px solid #333;padding:1mm 0.8mm;white-space:normal;word-wrap:break-word;vertical-align:middle;}' +
    '.gra-tbl tr:last-child td{border-bottom:1px solid #333;}' +
    '.gra-tbl th{background:#f1f5f9;font-weight:700;text-align:center;}' +
    '.gra-tbl tr{page-break-inside:avoid;break-inside:avoid;}' +
    '.gra-tbl td.gra-sig{height:' + (week ? '7mm' : '9mm') + ';}' +
    '.gra-sec td{background:#f8fafc;font-weight:700;font-size:8px;text-transform:uppercase;}' +
    '.gra-real{font-weight:700;text-align:center;}' +
    '.gra-plan{display:block;font-size:6.5px;color:#64748b;font-weight:400;}' +
    '.gra-foot td{font-size:6.5px;vertical-align:top;}' +
    '.gra-rest{font-size:10px;margin-top:2mm;line-height:1.4;}' +
    '.gra-sign{display:flex;justify-content:space-between;gap:10mm;margin-top:6mm;font-size:9px;break-inside:avoid;}' +
    // #s-app{min-height:100vh} (index.html) при печат = цял лист → с отместването отгоре прелива с няколко px
    // в празна втора страница (мерено в Edge 158, 30.11.2026). Само за този печат, само в @media print.
    '@media print{#gra-page{padding:0 !important;}#s-app{min-height:0 !important;}}';
  var sec = '', rows = '';
  var secRow = function(p){
    if(p.sector === sec) return '';
    sec = p.sector;
    return '<tr class="gra-sec"><td colspan="' + ncol + '">' + escVal(p.sector) + '</td></tr>';
  };
  var head, cols, foot = '', title, sub, rest = '';
  if(week){
    var from = list.length ? list[0].date : data.from, to = list.length ? list[list.length - 1].date : data.from;
    title = 'ДНЕВНА ПРИСЪСТВЕНА — ЛИСТ ЗА ПОДПИС ЗА СЕДМИЦАТА';
    sub = 'Обект: <b>' + escVal(data.store) + '</b> · ' + escVal(from.slice(8, 10) + '.' + from.slice(5, 7) + ' – ' + grIsoTxt(to));
    cols = '<col style="width:6mm;"><col style="width:47mm;">' + list.map(function(){ return '<col style="width:18mm;"><col style="width:14mm;">'; }).join('');
    head = '<tr><th rowspan="2">№</th><th rowspan="2">Служител</th>' + list.map(function(x){
      var w = GR_ATTP_DOW[new Date(x.date + 'T00:00:00Z').getUTCDay()];
      return '<th colspan="2" class="gra-day">' + escVal(x.date.slice(8, 10) + '.' + x.date.slice(5, 7) + ' ' + w) + '</th>';
    }).join('') + '</tr><tr>' + list.map(function(){ return '<th>реално</th><th>подпис</th>'; }).join('') + '</tr>';
    ppl.forEach(function(e, i){
      rows += secRow(e.p) + '<tr class="gra-row"><td style="text-align:center;">' + (i + 1) + '</td><td>' + escVal(grAttName(e.p)) + '</td>' + list.map(function(x){
        var p = e.days[x.date];
        if(!p) return '<td class="gra-real" style="color:#94a3b8;">—</td><td class="gra-sig"></td>';
        return '<td class="gra-real">' + escVal(grAttRealText(p, x.daily, true)) + '<span class="gra-plan">' + escVal(grAttPlanText(p, true)) + '</span></td><td class="gra-sig"></td>';
      }).join('') + '</tr>';
    });
    foot = '<tr class="gra-foot"><td colspan="2" style="font-weight:700;">Отбелязано</td>' + list.map(function(x){ return '<td colspan="2" class="gra-who-day">' + escVal(grAttWhoText(x)) + '</td>'; }).join('') + '</tr>';
  } else {
    var x = list[0] || { date: data.from, filed: false, daily: null, people: [] };
    var w1 = GR_ATTP_DOW[new Date(x.date + 'T00:00:00Z').getUTCDay()];
    title = 'ДНЕВНА ПРИСЪСТВЕНА — ЛИСТ ЗА ПОДПИС';
    sub = 'Обект: <b>' + escVal(data.store) + '</b> · Дата: <b>' + escVal(grIsoTxt(x.date) + ' ' + w1) + '</b>';
    cols = '<col style="width:8mm;"><col style="width:62mm;"><col style="width:40mm;"><col style="width:40mm;"><col style="width:40mm;">';
    head = '<tr><th>№</th><th>Служител</th><th>Смяна по график</th><th>Реално</th><th>Подпис</th></tr>';
    // В таблицата: на смяна по график ИЛИ с отклонение (не „почивка“ по grAttServerState); почиващите — под нея.
    var off = [], n = 0;
    ppl.forEach(function(e){
      var p = e.days[x.date];
      if(!p.on_shift && grAttServerState(p).state === 'off'){ off.push(grAttName(p) + (p.planned_letter ? ' (' + p.planned_letter + ')' : '')); return; }
      n++;
      rows += secRow(p) + '<tr class="gra-row"><td style="text-align:center;">' + n + '</td><td>' + escVal(grAttName(p)) + '</td><td style="text-align:center;">' + escVal(grAttPlanText(p, false)) + '</td>' +
        '<td class="gra-real">' + escVal(grAttRealText(p, x.daily, false)) + '</td><td class="gra-sig"></td></tr>';
    });
    if(ppl.length && !n) rows = '<tr><td colspan="5" style="text-align:center;color:#64748b;">Няма хора на смяна.</td></tr>';
    if(off.length) rest = '<div class="gra-rest" id="gra-rest"><b>Почивка:</b> ' + escVal(off.join(', ')) + '</div>';
  }
  if(!ppl.length) rows = '<tr><td colspan="' + ncol + '" style="text-align:center;color:#64748b;">' + (list.some(function(x){ return x.filed; }) ? 'Няма служители в графика.' : 'Няма подаден график за ' + (week ? 'тези дни' : 'този ден') + '.') + '</td></tr>';
  wrap.innerHTML = '<style>' + css + '</style>' +
    '<div id="gra-page" style="padding:12px 12px 30px;">' +
      '<div class="no-print" style="display:flex;gap:8px;align-items:center;margin-bottom:10px;">' +
        '<b style="font-size:16px;">🖨 Лист за подпис</b><span style="flex:1"></span>' +
        '<button onclick="window.print()" style="border:none;border-radius:8px;padding:8px 16px;background:#16a34a;color:#fff;font-size:13px;font-weight:600;cursor:pointer;">🖨 Принтирай / Запази PDF</button>' +
        '<button onclick="showModule(\'grafik\')" style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 14px;background:#fff;font-size:13px;cursor:pointer;">← Назад</button>' +
      '</div>' +
      '<div id="gra-wrap" data-kind="' + (week ? 'week' : 'day') + '">' +
        '<div class="gra-title" id="gra-title">' + title + '</div>' +
        '<div class="gra-sub">' + sub + '</div>' +
        (week ? '' : '<div class="gra-who" id="gra-who">' + escVal(grAttWhoText(list[0] || { filed: false })) + '</div>') +
        '<table class="gra-tbl" id="gra-tbl"><colgroup>' + cols + '</colgroup><thead>' + head + '</thead><tbody>' + rows + foot + '</tbody></table>' + rest +
        '<div class="gra-sign"><div>Управител обект: ………………………… (подпис)</div><div>Проверил: ………………………… (регионален)</div></div>' +
      '</div>' +
    '</div>';
  grLogOut('print_daily');
  showModule('print');
}

/* ─── ПРИСЪСТВЕНА ФОРМА (П3, план одобрен 05.11.2026) ─────────────────
   = подаденият график (снимката) + „Промени“ — изчисленията са в GrafikEngine.presence.
   Печат (A4 хоризонтално, 1 лист до 43 реда — мерено в PDF) и Excel за ТРЗ по модела на графика.
   „Съставил“ — подалият графика (снимката: header.compiled_by; решение на Тенчо 20.11.2026 — до тогава
   беше влезлият). Само за подаден месец. */
var GR_PRESENCE_LEGEND = 'Оранжево = ден с отклонение от „Промени“. Легенда неявявания: О платен отпуск · М майчинство · Б болест · Д държавни задължения · А с разрешение на администрацията · С самоотлъчка · Н неплатен отпуск';
var GR_PRESENCE_COLS = [['О', 'Платен отпуск'], ['М', 'Майчинство'], ['Б', 'Болест'], ['Д', 'Изпълн. държ. задълж.'], ['А', 'С разреш. на админ.'], ['С', 'Самоотлъчка'], ['Н', 'Неплатен отпуск']];
function grPresenceButtons(){
  /* Пакет 1, т.3: „към днес“ — само за текущия месец (подаден / одобрен — бутоните са само тогава). */
  var today = grMonth === grThisMonth() ? '<button class="btn-sm" id="gr-pres-today" onclick="grPrintPresence(true)" title="Присъствената до днешната дата — за разписване">🖨 Присъствена към днес</button>' : '';
  return '<button class="btn-sm" onclick="grPrintPresence()" title="График + промени — A4 хоризонтално">🖨 Присъствена</button>' + today +
    '<button class="btn-sm" onclick="grExportPresence()" title="Присъствената форма — Excel за ТРЗ">📥 Присъствена Excel</button>';
}
/* own — собственият персонал както досега (ПРОВЕРКА под „Промени“); иначе — официалният състав (Д2). */
function grPresenceModel(upTo, own){
  if(!grData || !grFiled() || !grData.month_row || !grData.month_row.snapshot) return null;
  var snap = grData.month_row.snapshot, H = snap.header || {};
  var cut = grCut(), rows = own ? cut.own.rows : grOffRows(cut.own.rows, function(r){ return r.staff_id; }).concat(grCutGuests(cut, 'rows'));
  /* 29.12.2026: напуснал без нито един ден на работа в месеца — не е в присъствената. */
  rows = grFixApply(rows.filter(function(r){ return !(r.emp && r.emp.out); }), grCutAll(cut, 'fixes'));   // 18.12.2026: поправките на ТРЗ — планът; промяна от „Промени“ в същия ден печели (решение А)
  var ch = own ? cut.own.changes : grOffRows(cut.own.changes, function(c){ return c.staff_id; }).concat(grCutGuests(cut, 'changes'));
  var M0 = GrafikEngine.monthInfo(grMonth, (grData.setup || {}).extra_days);
  rows = own ? GrafikEngine.maternityLast(rows, function(r){ return grMatWholeRow(r.staff_id, r.codes, M0); })   // 11.12.2026: майчинството — най-отдолу (вътрешната проверка)
    : grAlphaSort(rows, function(r){ return r.full_name || r.short_name || ''; }, function(r){ return r.staff_id; });   // 18.12.2026: официалната — азбучно, и гостите, и майчинството
  var p = GrafikEngine.presence(grData.setup || {}, grMonth, rows, ch, upTo || 0);
  var M = p.month;
  return { p: p, M: M, missing: own ? [] : grOffMissing(), note: own ? '' : grOffNote(snap.rows || [], function(r){ return r.staff_id; }),
    header: { company: H.company_name || '', eik: H.company_eik || '', addr: H.company_addr || '', store: H.store_blank_name || grStore,
    compiledBy: H.compiled_by || (grData.month_row && grData.month_row.submitted_by_name) || '', monthText: GR_MONTHS[M.month - 1] + ' ' + M.year + ' г.', workDays: M.workDays, norm: M.norm, storeName: grStore, ym: grMonth } };
}
// Като Excel за ТРЗ: непознат код или буква без код — файлът не се прави, а се казва къде.
function grPresenceBlocked(m){
  var bad = (m.missing || []).slice();
  m.p.rows.forEach(function(r){ r.issues.forEach(function(t){ bad.push(r.name + ' — ' + t); }); });
  if(!bad.length) return false;
  toast('Присъствената не се прави: ' + bad.slice(0, 3).join('; ') + (bad.length > 3 ? ' и още ' + (bad.length - 3) : '') + '.', '#dc2626');
  return true;
}
/* 30.12.2026: „К“ не се отбелязва в присъствената — без оранжево, ако смяната е като по план; иначе бележката е с кода. */
function grPresenceChanged(c){ return !!c.change && !(c.trip && c.same); }
function grPresenceCell(c){ return typeof c.v === 'number' ? grHrsTxt(c.v) : (c.v || ''); }
/* asOf (пакет 1, т.3) — „към днес“: дните след днес са празни, надпис „към дд.мм.гггг“. */
function grPrintPresence(asOf){
  var now = new Date(), upTo = asOf && grMonth === grThisMonth() ? now.getDate() : 0;
  var asOfTxt = upTo ? grPad(now.getDate()) + '.' + grPad(now.getMonth() + 1) + '.' + now.getFullYear() : '';
  var m = grPresenceModel(upTo);
  if(!m || grPresenceBlocked(m)) return;
  var wrap = document.getElementById('mod-print');
  if(!wrap) return;
  var M = m.M, H = m.header, nd = M.days, dayCls = function(d){ return M.holiday[d] ? 'grq-hol' : M.dow[d] >= 6 ? 'grq-we' : ''; };
  var css = '@page{size:A4 landscape;margin:8mm 10mm;}' +
    '#grq-wrap{font-family:Arial,sans-serif;color:#000;}' +
    '.grq-head{display:flex;justify-content:space-between;gap:8mm;font-size:9px;margin-bottom:1.5mm;}' +
    '.grq-title{text-align:center;font-size:13px;font-weight:700;margin:1mm 0;}' +
    '.grq-tbl{width:277mm;border-collapse:collapse;table-layout:fixed;font-size:7px;}' +
    '.grq-tbl th,.grq-tbl td{box-sizing:border-box;border:1px solid #333;padding:0.15mm 0.2mm;white-space:normal;word-wrap:break-word;text-align:center;vertical-align:middle;overflow:hidden;}' +
    '.grq-tbl tr:last-child td{border-bottom:1px solid #333;}' +
    '.grq-tbl th{background:#f1f5f9;font-weight:700;}' +
    '.grq-tbl td.grq-name{text-align:left;}' +
    '.grq-we{background:#e2e8f0;}.grq-hol{background:#fecaca;}.grq-chg{background:' + GR_CH_FILL + ';}.grq-cut{background:#f8fafc;}' +
    '#grq-foot{break-inside:avoid;page-break-inside:avoid;font-size:7px;margin-top:2mm;}' +
    '@media print{.grq-tbl tr{page-break-inside:avoid;}#grq-page{padding:0 !important;}}';
  var cols = '<col style="width:5mm;"><col style="width:35mm;"><col style="width:24mm;">' + Array.apply(null, Array(nd)).map(function(){ return '<col style="width:5mm;">'; }).join('') +
    '<col style="width:6mm;"><col style="width:8mm;">' + GR_PRESENCE_COLS.map(function(){ return '<col style="width:4.5mm;">'; }).join('') + '<col style="width:8mm;">';
  var head = '<tr><th rowspan="2">№</th><th rowspan="2">Трите имена</th><th rowspan="2">Длъжност</th>';
  for(var d = 0; d < nd; d++) head += '<th class="' + dayCls(d) + '">' + (d + 1) + '</th>';
  head += '<th rowspan="2">дни</th><th rowspan="2">часове</th>' + GR_PRESENCE_COLS.map(function(c){ return '<th rowspan="2" title="' + escAttrVal(c[1]) + '">' + escVal(c[0]) + '</th>'; }).join('') +
    '<th rowspan="2">общо ч. вкл. отсъствия</th></tr><tr>';
  for(d = 0; d < nd; d++) head += '<th class="' + dayCls(d) + '">' + GR_DOW1[M.dow[d]] + '</th>';
  head += '</tr>';
  var body = m.p.rows.map(function(r, i){
    var h = '<tr class="grq-row"><td>' + (i + 1) + '</td><td class="grq-name">' + escVal(r.name) + '</td><td>' + escVal(r.title) + '</td>';
    r.cells.forEach(function(c, d){ h += '<td class="' + (c.cut ? 'grq-cut' : grPresenceChanged(c) ? 'grq-chg' : dayCls(d)) + '">' + escVal(grPresenceCell(c)) + '</td>'; });
    return h + '<td>' + r.days + '</td><td>' + grHrsTxt(r.hours) + '</td>' + GR_PRESENCE_COLS.map(function(c){ return '<td>' + r[c[0]] + '</td>'; }).join('') + '<td>' + grHrsTxt(r.total) + '</td></tr>';
  }).join('');
  var T = m.p.totals;
  body += '<tr class="grq-total"><td colspan="' + (3 + nd) + '" style="text-align:right;font-weight:700;">ВСИЧКО за обекта:</td><td>' + T.days + '</td><td>' + grHrsTxt(T.hours) + '</td>' +
    GR_PRESENCE_COLS.map(function(c){ return '<td>' + T[c[0]] + '</td>'; }).join('') + '<td>' + grHrsTxt(T.total) + '</td></tr>';
  wrap.innerHTML = '<style>' + css + '</style>' +
    '<div id="grq-page" style="padding:12px 12px 30px;">' +
      '<div class="no-print" style="display:flex;gap:8px;align-items:center;margin-bottom:10px;">' +
        '<b style="font-size:16px;">🖨 Присъствена форма</b><span style="flex:1"></span>' +
        '<button onclick="window.print()" style="border:none;border-radius:8px;padding:8px 16px;background:#16a34a;color:#fff;font-size:13px;font-weight:600;cursor:pointer;">🖨 Принтирай / Запази PDF</button>' +
        '<button onclick="showModule(\'grafik\')" style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 14px;background:#fff;font-size:13px;cursor:pointer;">← Назад</button>' +
      '</div>' +
      '<div id="grq-wrap">' +
        '<div class="grq-head"><div>Предприятие: <b>' + escVal(H.company) + '</b>, ЕИК ' + escVal(H.eik) + '<br>Адрес: ' + escVal(H.addr) + '<br>Обект: <b>' + escVal(H.store) + '</b></div>' +
          '<div style="text-align:right;" id="grq-made">Съставил: ' + escVal(H.compiledBy) + '<br>(име и фамилия)<br>………………………… (подпис)</div></div>' +
        '<div class="grq-title" id="grq-title">ПРИСЪСТВЕНА ФОРМА' + (asOfTxt ? ' <span id="grq-asof">— към ' + asOfTxt + '</span>' : '') + '</div>' +
        '<div style="text-align:center;font-size:10px;margin-bottom:2mm;">за месец ' + escVal(H.monthText) + ' · ' + H.workDays + ' раб. дни · ' + H.norm + ' часа</div>' +
        '<table class="grq-tbl" id="grq-tbl"><colgroup>' + cols + '</colgroup><thead>' + head + '</thead><tbody>' + body + '</tbody></table>' +
        (m.note ? '<div id="grq-official-note" style="font-size:8px;margin-top:1mm;">' + escVal(m.note) + '</div>' : '') +
        '<div id="grq-foot">' + escVal(GR_PRESENCE_LEGEND) + '</div>' +
      '</div>' +
    '</div>';
  grLogOut(upTo ? 'print_presence_today' : 'print_presence');
  showModule('print');
}
/* Excel за ТРЗ — като файла на графика: без защита, формулите в реда, празният ден е празна клетка. */
function grBuildPresenceWorkbook(m, ExcelJS){
  var M = m.M, H = m.header, nd = M.days;
  var wb = new ExcelJS.Workbook();
  var ws = wb.addWorksheet(H.ym.slice(5, 7) + '.' + H.ym.slice(0, 4), {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { left: 0.25, right: 0.25, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 }, printTitlesRow: '5:11' }
  });
  var D0 = 3, DL = D0 + nd - 1, cDays = DL + 1, cHrs = DL + 2, cL0 = DL + 3, cTot = cL0 + GR_PRESENCE_COLS.length;
  var C = function(i){ return grColName(i); }, thin = { style: 'thin' }, box = { top: thin, left: thin, bottom: thin, right: thin };
  ws.columns = [{ width: 4 }, { width: 30 }, { width: 22 }].concat(Array.apply(null, Array(nd)).map(function(){ return { width: 5.6 }; }))
    .concat([{ width: 7 }, { width: 8 }]).concat(GR_PRESENCE_COLS.map(function(){ return { width: 6 }; })).concat([{ width: 9 }]);
  var put = function(addr, v, st){ var c = ws.getCell(addr); c.value = v; if(st){ for(var k in st) c[k] = st[k]; } return c; };
  var bold = { font: { name: 'Arial', size: 9, bold: true } }, norm9 = { font: { name: 'Arial', size: 9 } };
  ws.mergeCells('A1:C2'); put('A1', 'Предприятие: ' + H.company + ', ЕИК ' + H.eik, { font: { name: 'Arial', size: 9, bold: true }, alignment: { wrapText: true, vertical: 'top' } });
  ws.mergeCells(C(D0) + '1:' + C(DL) + '2');
  put(C(D0) + '1', 'ПРИСЪСТВЕНА ФОРМА ' + H.workDays + ' раб.дни/ ' + H.norm + ' часа', { font: { name: 'Arial', size: 12, bold: true }, alignment: { horizontal: 'center', vertical: 'middle' } });
  ws.mergeCells(C(cDays) + '1:' + C(cTot) + '4');
  put(C(cDays) + '1', 'Съставил: ' + H.compiledBy + '\n(име и фамилия)\n………………… (подпис)', { font: { name: 'Arial', size: 9, bold: true }, alignment: { wrapText: true, vertical: 'top' } });
  ws.mergeCells('A3:C3'); put('A3', 'Адрес: ' + H.addr, norm9);
  ws.mergeCells('A4:C4'); put('A4', 'Обект: ' + H.store, bold);
  ws.mergeCells(C(D0) + '4:' + C(DL) + '4'); put(C(D0) + '4', 'за месец ' + H.monthText, { font: { name: 'Arial', size: 10, bold: true }, alignment: { horizontal: 'center' } });
  var hd = { font: { name: 'Arial', size: 8, bold: true }, alignment: { wrapText: true, horizontal: 'center', vertical: 'middle' },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: GR_FILL.head } }, border: box };
  [['A', '№'], ['B', 'Трите имена по документ за самоличност'], ['C', 'Длъжност']].forEach(function(x){ ws.mergeCells(x[0] + '5:' + x[0] + '11'); put(x[0] + '5', x[1], hd); });
  ws.mergeCells(C(D0) + '5:' + C(DL) + '6'); put(C(D0) + '5', 'Дни на месеца', hd);
  ws.mergeCells(C(cDays) + '5:' + C(cHrs) + '6'); put(C(cDays) + '5', 'Явявания на работа', hd);
  ws.mergeCells(C(cL0) + '5:' + C(cTot - 1) + '6'); put(C(cL0) + '5', 'Неявявания', hd);
  ws.mergeCells(C(cDays) + '7:' + C(cDays) + '11'); put(C(cDays) + '7', 'дни', hd);
  ws.mergeCells(C(cHrs) + '7:' + C(cHrs) + '11'); put(C(cHrs) + '7', 'часове', hd);
  GR_PRESENCE_COLS.forEach(function(x, i){ var col = C(cL0 + i); ws.mergeCells(col + '7:' + col + '10'); put(col + '7', x[1], hd); put(col + '11', x[0], hd); });
  ws.mergeCells(C(cTot) + '5:' + C(cTot) + '11'); put(C(cTot) + '5', 'общо часове вкл. отсъствия (по договора)', hd);
  for(var d = 0; d < nd; d++){
    var col = C(D0 + d), w = M.dow[d], dayFill = M.holiday[d] ? GR_FILL.holiday : (w >= 6 ? GR_FILL.weekend : GR_FILL.head);
    var dh = { font: { name: 'Arial', size: 8, bold: true }, alignment: { horizontal: 'center', vertical: 'middle' }, border: box, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: dayFill } } };
    ws.mergeCells(col + '7:' + col + '9'); put(col + '7', '', dh);
    put(col + '10', GR_DOW1[w], dh); put(col + '11', d + 1, dh);
  }
  var r0 = 12, num = { font: { name: 'Arial', size: 9 }, border: box, alignment: { horizontal: 'center', vertical: 'middle' } };
  m.p.rows.forEach(function(r, i){
    var row = r0 + i, rng = C(D0) + row + ':' + C(DL) + row, base = { font: { name: 'Arial', size: 9 }, border: box, alignment: { vertical: 'middle' } };
    put('A' + row, i + 1, base); put('B' + row, r.name, base);
    put('C' + row, r.title, { font: { name: 'Arial', size: 8 }, border: box, alignment: { vertical: 'middle', wrapText: true } });
    r.cells.forEach(function(c, d){
      var cell = ws.getCell(C(D0 + d) + row), w = M.dow[d];
      if(c.v !== '') cell.value = c.v;                 // празен ден — наистина празна клетка
      cell.font = { name: 'Arial', size: 8 }; cell.alignment = { horizontal: 'center', vertical: 'middle' }; cell.border = box;
      var f = grPresenceChanged(c) ? 'FF' + GR_CH_FILL.slice(1) : (M.holiday[d] ? GR_FILL.holiday : (w >= 6 ? GR_FILL.weekend : null));
      if(f) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: f } };
      if(grPresenceChanged(c)) cell.note = 'промяна: ' + (c.change.planned_letter || 'почивка') + ' → ' + (c.trip ? c.code : c.change.actual) + (c.change.reason ? ' (' + c.change.reason + ')' : '');
    });
    put(C(cDays) + row, { formula: 'COUNT(' + rng + ')', result: r.days }, num);
    put(C(cHrs) + row, { formula: 'SUM(' + rng + ')', result: r.hours }, num);
    GR_PRESENCE_COLS.forEach(function(x, j){ put(C(cL0 + j) + row, { formula: 'COUNTIF(' + rng + ',"' + x[0] + '")', result: r[x[0]] }, num); });
    put(C(cTot) + row, { formula: C(cHrs) + row + '+' + r.hpd + '*' + (r.absReg || 0), result: r.total }, num);   // О/Б/Н само в обикновен делник (10.12.2026)
  });
  var last = r0 + m.p.rows.length - 1, tr = last + 1, T = m.p.totals;
  var tot = { font: { name: 'Arial', size: 9, bold: true }, border: box, alignment: { horizontal: 'center', vertical: 'middle' } };
  var sum = function(col, v){ return { formula: m.p.rows.length ? 'SUM(' + col + r0 + ':' + col + last + ')' : '0', result: v }; };
  ws.mergeCells('A' + tr + ':' + C(DL) + tr); put('A' + tr, 'ВСИЧКО за обекта:', { font: { name: 'Arial', size: 9, bold: true }, border: box, alignment: { horizontal: 'right' } });
  put(C(cDays) + tr, sum(C(cDays), T.days), tot); put(C(cHrs) + tr, sum(C(cHrs), T.hours), tot);
  GR_PRESENCE_COLS.forEach(function(x, j){ put(C(cL0 + j) + tr, sum(C(cL0 + j), T[x[0]]), tot); });
  put(C(cTot) + tr, sum(C(cTot), T.total), tot);
  put('A' + (tr + 2), GR_PRESENCE_LEGEND, norm9);
  if(m.note) put('A' + (tr + 3), m.note, norm9);   // Д2: „N служител е официално в …“
  return wb;
}
function grPresenceFileName(m){ return 'Присъствена_' + String(m.header.storeName || '').replace(/[\\/:*?"<>|\s]+/g, '_') + '_' + m.header.ym + '.xlsx'; }
function grExportPresence(){
  var m = grPresenceModel();
  if(!m || grPresenceBlocked(m)) return;
  return grWithExcelJS().then(function(X){
    var wb = grBuildPresenceWorkbook(m, X);
    return wb.xlsx.writeBuffer().then(function(buf){ grDownload(buf, grPresenceFileName(m)); grLogOut('export_presence'); toast('📥 ' + grPresenceFileName(m)); });
  }).catch(function(e){ toast('Файлът не се направи: ' + (e && e.message ? e.message : e), '#dc2626'); });
}
/* ПРОВЕРКА L / M / N — реално (присъствената): реални часове, реално − норма, макс. дни в 7,
   правилата по ВТР чл. 19 върху реалните дни. Под „Промени“, сгъваемо. */
function grPresenceCheckHtml(){
  var m = grPresenceModel(0, true);
  if(!m) return '';
  var bad = m.p.rows.filter(function(r){ return (r.realDiff !== 0 && !r.under_norm) || r.maxIn7 > 5 || r.warnings.length || r.issues.length; }).length;
  // Пакет 2Б: кои нарушения идват от промените (⚠) и кои са били още в подадения план (сиви).
  var sig = {};
  try { var cs = grCut().own; sig = GrafikEngine.changeSignals(grData.setup || {}, grMonth, cs.rows, cs.changes); } catch(e){ sig = {}; }
  var h = '<details class="card" id="gr-real"' + (bad ? ' open' : '') + '><summary style="cursor:pointer;font-weight:600;">Проверка — реално (присъствената)' + (bad ? ' · <span style="color:#dc2626;">' + bad + ' за внимание</span>' : ' · всичко наред') + '</summary>' +
    '<div class="tbl-wrap"><table id="gr-real-tbl"><thead><tr><th style="text-align:left;">Служител</th><th>Реални часове</th><th>Реално − норма</th><th>Макс. дни в 7</th><th style="text-align:left;">ВТР чл. 19 (реално)</th></tr></thead><tbody>';
  m.p.rows.forEach(function(r){
    h += '<tr><td style="text-align:left;">' + escVal(r.name) + '</td><td>' + grHrsTxt(r.hours) + '</td>' +
      '<td class="gr-real-diff" style="' + (r.under_norm ? 'color:' + GR_UNORM_COLOR + ';font-weight:700;' : r.realDiff !== 0 ? 'color:#dc2626;font-weight:700;' : 'color:#16a34a;') + '"' + (r.under_norm ? ' title="' + escAttrVal(GrafikEngine.UNDER_NORM_TXT + ': ' + r.under_norm) + '"' : '') + '>' + (r.realDiff > 0 ? '+' : '') + grHrsTxt(r.realDiff) + '</td>' +
      '<td style="' + (r.maxIn7 > 5 ? 'color:#dc2626;font-weight:700;' : '') + '">' + r.maxIn7 + '</td>' +
      '<td style="text-align:left;font-size:11px;">' + (r.issues.length ? '<span class="gr-real-issue" style="color:#dc2626;font-weight:700;">' + escVal(r.issues.join('; ')) + '</span>' + (r.warnings.length ? '; ' : '') : '') +
        grRealWarnHtml(r, sig[r.staff_id]) + '</td></tr>';
  });
  return h + '</tbody></table></div></details>';
}

function grRealWarnHtml(r, s){
  if(!s) return escVal(r.warnings.map(function(w){ return w.text; }).join('; '));
  return s.warnings.map(function(w){ return '<span class="gr-real-new" style="color:#b45309;font-weight:600;" title="Идва от промените">⚠ ' + escVal(w.text) + '</span>'; })
    .concat(s.planned.map(function(w){ return '<span class="gr-real-plan" style="color:#94a3b8;" title="Било е и в подадения график">' + escVal(w.text) + ' (в плана)</span>'; })).join('; ');
}

/* ─── Персонал ─────────────────────────────────────────── */
function grStaffHtml(){
  var trz = grStaffTrz(), X = grStaffX();
  if(trz && !X.list) return '<div class="card">' + (X.listErr ? '<div id="gr-error" style="color:#dc2626;">' + escVal(X.listErr) + '</div>' : '⏳ Зареждане…') + '</div>';
  var list = ((trz ? X.list : grData.staff) || []).slice().sort(function(a, b){
    return (a.left_on ? 1 : 0) - (b.left_on ? 1 : 0) || (a.sort_order || 0) - (b.sort_order || 0) || String(a.short_name).localeCompare(String(b.short_name), 'bg');
  });
  var edit = grCanEditStaff(), egn = grCanEgn(), sal = grCanSalary();
  var secName = function(s){ if(!s.sector_id) return ''; if(!trz) return grSector(s); var q = (X.sectors || []).filter(function(k){ return k.id === s.sector_id; })[0]; return q ? q.name : ''; };
  var h = '<div class="card"><div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;"><b>Персонал — ' + escVal(grStore) + '</b><span style="color:#64748b;font-size:12px;">' + list.length + ' души</span><span style="flex:1"></span>' +
    (grCanAddSector() ? '<button class="btn-sm" onclick="grSectorOpen()" title="Нов сектор в списъка на магазина">➕ Сектор</button>' : '') +
    (egn ? '<label class="btn-sm" id="gr-egn-import" style="cursor:pointer;" title="Справката на ОМЕКС с ЕГН или Excel с колони „Три имена“, „Обект“, „ЕГН“ — всички обекти наведнъж">📥 Импорт на ЕГН от Excel (ТРЗ)<input type="file" id="gr-egn-file" accept=".xlsx" style="display:none;" onchange="grEgnFile(this)"></label>' : '') +
    (edit ? '<button class="btn btn-green" onclick="grStaffOpen(\'\')">➕ Нов служител</button>' : '') + '</div>' + grSectorTrackHtml(list) +
    (egn ? '<div style="font-size:12px;color:#64748b;margin-bottom:8px;">ЕГН виждат и въвеждат само admin и ТРЗ; на екрана — последните 4 цифри, пълното излиза само в „📤 Месечен отчет по хора (Excel)“. Двата договора на един човек — едно ЕГН, но отделна заплата.</div>' + (grEgnImp ? grEgnImpHtml() : '') : '') +
    (egn && X.egnErr ? '<div id="gr-egn-err" style="color:#dc2626;margin-bottom:6px;">ЕГН: ' + escVal(X.egnErr) + '</div>' : '') +
    (sal && X.salErr ? '<div id="gr-sal-err" style="color:#dc2626;margin-bottom:6px;">Заплати: ' + escVal(X.salErr) + '</div>' : '') +
    (sal && X.bonErr ? '<div id="gr-bon-err" style="color:#dc2626;margin-bottom:6px;">Бонуси: ' + escVal(X.bonErr) + '</div>' : '');
  /* tbl-compact е на обвивката (както навсякъде в портала): от 1200px тя сваля скрола и
     заглавието залепва под лентата (index.html, .tbl-compact thead th). Върху самата <table>
     вътре в .tbl-wrap заглавието залепваше на --nav-h ВЪТРЕ в кутията — върху първите редове. */
  h += '<div class="tbl-wrap tbl-compact tbl-auto" id="gr-staff-wrap"><table id="gr-staff"><thead><tr><th>Име в графика</th><th>Три имена</th><th>Длъжност</th><th>Позиция</th><th>Сектор</th><th>Ч./ден</th><th>Назначен</th><th>Напуснал</th>' + (egn ? '<th>ЕГН</th>' : '') + (sal ? '<th>Заплата (нето, €)</th><th>Мин. заплата</th><th>Корекции</th><th title="Нето, € — приети и начислени за избрания месец">' + escVal(grBonHead()) + '</th>' : '') + (edit ? '<th></th>' : '') + (grCanDocs() ? '<th title="Документи на персонала — договор, споразумение, прекратяване">📎</th>' : '') + '</tr></thead><tbody>';
  list.forEach(function(s){
    h += '<tr id="gr-st-' + escAttrVal(s.id) + '" style="' + (s.left_on ? 'color:#94a3b8;' : '') + '"><td>' + escVal(s.short_name) + grStaffPairTag(s) + (trz && s.official_store ? ' <span class="gr-st-off" style="color:#0f766e;font-size:11px;">📄 официално: ' + escVal(s.official_store) + '</span>' : grOffTag(s)) + '</td><td>' + escVal(s.full_name) + grUnormTag(s) + (s.first_shift_only === true ? ' <span class="gr-st-first" style="color:#7c3aed;font-size:11px;" title="„П“ в официалния е винаги първа смяна">① само първа смяна</span>' : '') + (!grInStoreHours(s) ? ' <span class="gr-st-out" style="color:#0369a1;font-size:11px;" title="Не влиза в човекочасовете на обекта">🧭 извън човекочасовете</span>' : '') + (s.maternity_from ? ' <span class="gr-st-mat" style="color:#7c3aed;font-size:11px;" title="Майчинство ' + escAttrVal(grMatPeriod(s)) + '">🍼 ' + escVal(grMatPeriod(s)) + '</span>' : '') + '</td><td>' + escVal(s.contract_title || '') + '</td><td>' + escVal(s.position || '') + '</td><td>' + escVal(secName(s)) + '</td><td>' + escVal(String(+s.hours_per_day || 8)) + '</td><td>' + (s.hired_on ? escVal(fmtDate(s.hired_on)) : '') + '</td><td style="white-space:nowrap;">' + (s.left_on ? escVal(fmtDate(s.left_on)) : '') + (trz ? ' <button class="btn-sm gr-st-left" onclick="grLeftOpen(\'' + escAttrVal(s.id) + '\')" title="Напуснал на — датата">✏️</button>' : '') + '</td>' + (egn ? grEgnTdHtml(s.id) : '') + (sal ? grSalTdsHtml(s.id) + grBonTdHtml(s.id) : '') +
      (edit ? '<td style="white-space:nowrap;"><button class="btn-sm" onclick="grStaffOpen(\'' + escAttrVal(s.id) + '\')">✏️</button>' + (grCanUnorm() && grPairPart(s) !== 2 ? ' ' + grUnormBtn(s.id) : '') + '</td>' : '') + (grCanDocs() ? grSdTdHtml(s) : '') + '</tr>';
  });
  if(!list.length) h += '<tr><td colspan="15" style="color:#64748b;padding:12px;">Няма въведен персонал.</td></tr>';
  return h + '</tbody></table></div></div>';
}
/* Секторите на магазина с „следи покритието“ (24.11.2026): отметката сменят admin и регионалният
   (grCanAddSector — както „➕ Сектор“; сървърът проверява същото), останалите я виждат без промяна.
   Броят хора — без напусналите.
   Т.7 (03.12.2026): 🔗 — общ сектор за веригата (списъкът е в Администрация → „📆 График“); отметката
   за общ е изключение само за този обект. Общ без хора се скрива за обекта („✕“), скритите са на
   отделен ред с „↺“. Собствените (сборните) — без 🔗 и без скриване. */
function grSectorTrackHtml(list){
  var secs = grSectors();
  if(!secs.length) return '';
  var can = grCanAddSector(), n = {}, hid = [];
  var td = today();   // както grafik-api (sectorStaffCounts): напуснал е само с left_on преди днес
  list.forEach(function(s){ if(s.sector_id && (!s.left_on || s.left_on >= td)) n[s.sector_id] = (n[s.sector_id] || 0) + 1; });
  var h = '<div id="gr-sec-track" style="display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;font-size:12px;margin:0 0 10px;">' +
    '<span style="color:#64748b;" title="Без отметка секторът не се брои в „Сектори без човек“ и в червените колони на графика">Следи покритието:</span>';
  secs.forEach(function(x){
    if(x.inactive) return;               // изключен общ — само за името на заварени редове
    if(x.hidden){ hid.push(x); return; }
    var on = x.track_coverage !== false;
    h += '<label style="display:inline-flex;gap:4px;align-items:center;' + (on ? '' : 'color:#94a3b8;') + (can ? 'cursor:pointer;' : '') + '">' +
      '<input type="checkbox" id="gr-sec-track-' + escAttrVal(x.id) + '"' + (on ? ' checked' : '') + (can ? ' onchange="grSectorTrack(\'' + escAttrVal(x.id) + '\', this.checked)"' : ' disabled') + '>' +
      (x.common ? '<span title="Общ сектор за веригата">🔗</span>' : '') + escVal(x.name) + ' <span style="color:#94a3b8;">(' + (n[x.id] || 0) + ')</span>' +
      (can && x.common && !n[x.id] ? ' <button class="btn-sm" id="gr-sec-hide-' + escAttrVal(x.id) + '" style="padding:0 4px;" title="Скрий за обекта — няма да се предлага във „Сектор“" onclick="event.preventDefault();grSectorHide(\'' + escAttrVal(x.id) + '\', true)">✕</button>' : '') +
      '</label>';
  });
  h += '</div>';
  if(hid.length) h += '<div id="gr-sec-hidden" style="font-size:12px;color:#94a3b8;margin:-6px 0 10px;">Скрити за обекта: ' + hid.map(function(x){
    return '<span style="white-space:nowrap;">' + escVal(x.name) + (can ? ' <button class="btn-sm" id="gr-sec-show-' + escAttrVal(x.id) + '" style="padding:0 4px;" title="Покажи отново" onclick="grSectorHide(\'' + escAttrVal(x.id) + '\', false)">↺</button>' : '') + '</span>';
  }).join(', ') + '</div>';
  return h;
}
function grSectorHide(id, on){
  var x = grSectorById(id);
  if(!x || !x.common || !grCanAddSector()) return;
  return grApi('sector_update', { store: grStore, id: id, hidden: !!on }).then(function(res){
    if(!res.ok){ toast('Не е записано: ' + grErrText(res), '#dc2626'); return; }
    x.hidden = !!(res.data.sector && res.data.sector.hidden);
    toast('„' + x.name + '“ — ' + (x.hidden ? 'скрит за обекта.' : 'отново се предлага.'));
    grRender();
  });
}
function grSectorTrack(id, on){
  var x = grSectorById(id);
  if(!x || !grCanAddSector()) return;
  return grApi('sector_update', { store: grStore, id: id, track_coverage: !!on }).then(function(res){
    if(!res.ok){ toast('Не е записано: ' + grErrText(res), '#dc2626'); grRender(); return; }   // отметката — обратно, както е в базата
    x.track_coverage = !(res.data.sector && res.data.sector.track_coverage === false);
    toast('„' + x.name + '“ — ' + (x.track_coverage ? 'покритието се следи.' : 'покритието не се следи.'));
    grRender();
  });
}
/* т.5: в списъка — с кого е двойката. */
function grStaffPairTag(s){
  var p = grPairPart(s), m = grPairMate(s);
  if(!p) return '';
  return ' <span class="gr-st-pair" style="color:#7c3aed;font-size:11px;" title="' + escAttrVal('Човек с 2 договора: ' + (p === 1 ? 'първи' : 'втори') + ' договор' + (m ? '; другият — ' + (m.short_name || '') + ' (' + (m.contract_title || '') + ', ' + grHrsTxt(+m.hours_per_day) + ' ч.)' : '; другият договор липсва')) + '">⚭ ' + (p === 1 ? '1-ви' : '2-ри') + ' договор</span>';
}
/* „Разрешено под нормата“ (решение на Тенчо 16.12.2026): слагат и махат admin, ТРЗ и регионалният — само за своите
   обекти; управителят само вижда. Регионалният / admin — в 👥 Персонал (⬇ до ✏️); ТРЗ (без Персонал) — от реда в
   графика (⬇ в „До нормата“). Сървърът (grafik-api, staff_under_norm) проверява същото и пише одит с причината. */
var GR_UNORM_MIN = 5;
function grCanUnorm(){
  if(!grMe) return false;
  if(grMe.kind === 'admin' || grMe.kind === 'trz') return true;
  return grMe.kind === 'regional' && grCanEditStaff();
}
function grUnormStaff(id){ var s = grStaffById(id); if(s) return s; var x = grCalcById(id); return x ? x.staff : null; }
function grUnormTag(s){
  if(!s || s.under_norm_ok !== true) return '';
  var t = GrafikEngine.UNDER_NORM_TXT + ': ' + (s.under_norm_reason || '') + (s.under_norm_set_by ? ' · ' + s.under_norm_set_by : '') + (s.under_norm_set_at ? ' · ' + fmtDate(String(s.under_norm_set_at).slice(0, 10)) : '');
  return ' <span class="gr-st-unorm" style="color:' + GR_UNORM_COLOR + ';font-size:11px;" title="' + escAttrVal(t) + '">⬇ ' + escVal(GrafikEngine.UNDER_NORM_TXT) + '</span>';
}
function grUnormBtn(id){
  return grCanUnorm() ? '<button class="btn-sm gr-unorm-btn" id="gr-unorm-btn-' + escAttrVal(id) + '" onclick="event.stopPropagation();grUnormOpen(\'' + escAttrVal(id) + '\')" title="Разрешено под нормата — сложи / махни">⬇</button>' : '';
}
function grUnormOpen(id){
  if(!grCanUnorm()) return;
  var s = grUnormStaff(id);
  if(!s) return;
  var on = s.under_norm_ok === true;
  var old = document.getElementById('gr-unorm-modal');
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-unorm-modal" data-portal-dirty="1"><div class="modal"><h3>⬇ Разрешено под нормата</h3>' +
    '<p style="font-size:13px;margin:4px 0 8px;"><b>' + escVal(s.full_name || s.short_name || '') + '</b> — ' + (on ? 'сега: <span style="color:' + GR_UNORM_COLOR + ';">разрешено</span> (' + escVal(s.under_norm_reason || '') + ')' : 'сега: няма изключение') + '</p>' +
    '<p style="font-size:12px;color:#64748b;margin:0 0 8px;">С изключението „📤 Подай“ не спира, когато човекът е под нормата (с колкото и да е часове); официалният е реално вписаното. Над нормата — както за всички.</p>' +
    '<label style="display:block;font-size:13px;">Причина * <span style="color:#64748b;font-size:11px;">(поне ' + GR_UNORM_MIN + ' знака; ' + (on ? 'защо се маха' : 'защо се разрешава') + ')</span><br><textarea id="gr-unorm-reason" rows="3" style="width:100%;"></textarea></label>' +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-unorm-modal\')">Откажи</button>' +
    (on ? '<button class="btn btn-red" id="gr-unorm-off" onclick="grUnormSave(\'' + escAttrVal(id) + '\', false)">Махни изключението</button>'
        : '<button class="btn btn-green" id="gr-unorm-on" onclick="grUnormSave(\'' + escAttrVal(id) + '\', true)">Разреши под нормата</button>') + '</div></div></div>');
}
function grUnormSave(id, ok){
  var el = document.getElementById('gr-unorm-reason'), reason = el ? String(el.value || '').trim() : '';
  if(reason.length < GR_UNORM_MIN){ toast('Напиши причина (поне ' + GR_UNORM_MIN + ' знака).', '#dc2626'); return; }
  var s = grUnormStaff(id);
  return grApi('staff_under_norm', { store: (s && s.store_name) || grStore, id: id, ok: ok, reason: reason }).then(function(res){
    if(!res.ok){ toast('Не е записано: ' + grErrText(res), '#dc2626'); return; }
    closeModal('gr-unorm-modal');
    toast(ok ? 'Разрешено под нормата.' : 'Изключението е махнато.');
    return grLoadMonth();
  });
}
/* ─── Поправки на ТРЗ в официалния график (решение на Тенчо 18.12.2026, вариант 1 + 3; сесия grafik-trz-korekcii) ───
   ТРЗ и admin слагат код (или почивка) в клетка на официалния — при „одобрен от регионалния“ и „одобрен“
   (grData.can_fix от grafik-api). Пази се в grafik_official_fixes на месеца на работния обект; работният и
   снимката не се пипат. Действа в: официалния изглед (кодът, сборовете, нормата), Excel за ТРЗ и печата
   (grExportModel), присъствената и нейния Excel (grPresenceModel; промяна от „Промени“ в същия ден печели —
   решение А), отчета по хора. Норма извън — предупреждение, не забрана (т.8; в Excel за ТРЗ — бележка, решение Б).
   Управителят и регионалният виждат маркировката и подсказката, без имейл (т.6). */
var GR_FIX_FILL = '#ccfbf1', GR_FIX_XL = 'FFCCFBF1';
function grFixCodes(setup, hpd, sunday, date){
  /* Поправка на ТРЗ (18.12.2026): кодовете, които могат да се сложат в клетка на официалния график за договора
     (hpd) и деня — както в „Смени и букви“: редовете за договора и вида ден (неделя — „Н“; договор без ред за
     неделя — тези за сезона), празничният код на датата (само 8 ч.) и отсъствията на ВТР за месеца. „К“ — не: командировката
     не излиза в официалния (решение на Тенчо 30.12.2026). Първият елемент е '' (почивка). Само кодове, които ВТР-то има към месеца. */
  var s = setup || {}, h8 = !hpd || +hpd === 8, kinds = {}, out = [''], lm = s.letter_map || [];
  (s.codes || []).forEach(function(c){ if(c && c.code) kinds[c.code] = c.kind || 'work'; });
  var add = function(c){ if(c && kinds[c] && out.indexOf(c) < 0) out.push(c); };
  var mine = function(l){ return h8 ? (l.hours_per_day === null || l.hours_per_day === undefined) : +l.hours_per_day === +hpd; };
  if(h8 && date) (s.day_codes || []).forEach(function(d){ if(d && d.day === date) add(d.code); });
  var dk = sunday ? 'Н' : (s.season || '');
  if(sunday && !lm.some(function(l){ return mine(l) && l.day_kind === 'Н'; })) dk = s.season || '';
  lm.forEach(function(l){ if(mine(l) && l.day_kind === dk && kinds[l.code] !== 'trip') add(l.code); });
  (s.codes || []).forEach(function(c){ if(c && kinds[c.code] === 'absence') add(c.code); });
  return out;
}
/* ─── Напуснал / назначен в подаден месец (решение на Тенчо 29.12.2026) — GrafikEngine.empCut ───
   own / guests: { rows, changes, fixes, hit } — копия без дните извън датите; снимката, „Промени“ и поправките на ТРЗ не се пипат.
   Само за официалните изходи; списъкът „✎ Промени“ и прозорецът за поправка показват записаното. */
function grCut(rows){
  var setup = (grData && grData.setup) || {}, one = function(rows, ch, fx, dates){ return GrafikEngine.empCut(setup, grMonth, { rows: rows, changes: ch, fixes: fx, dates: dates, hours_fill: true }); };
  /* В чернова нашите са от буквите, не оттук; гостите са подадени от работния си обект. */
  return { own: !grFiled() ? { rows: [], changes: grChanges || [], fixes: grFixesOwn(), hit: {} } : one(rows || grSnapRowsOf(grData.month_row), grChanges || [], grFixesOwn(), GrafikEngine.empDates(grData.staff)),
    guests: grOffGuests().map(function(g){ return one(g.rows || [], g.changes || [], g.fixes || [], g.emp || {}); }) };
}
/* Ден извън датите в официалния изглед — празен: без буква, промяна и код от поправка (както в Excel). */
function grEmpOut(x, d){ return !!(x && x.emp) && grOfficialOn() && GrafikEngine.empOutDay(x.emp, grCalc.month.dates[d]); }
function grCutAll(c, k){ return c.guests.reduce(function(a, g){ return a.concat(g[k] || []); }, c.own[k] || []); }
function grCutGuests(c, k){ return c.guests.reduce(function(a, g){ return a.concat(g[k] || []); }, []); }
/* Официалният изглед: засегнатият ред — от снимката (не наново: изравняването би разместило дните преди датата), преди
   поправките на ТРЗ. Работният изглед не се пипа — там смяната след датата си стои с предупреждение. */
function grCutOverlay(cut){
  if(!grCalc || !grFiled() || !grOfficialOn()) return;
  var by = {}, M = grCalc.month, P = GrafikEngine.prepare(grData.setup || {});
  cut.own.rows.forEach(function(r){ if(r.emp) by[r.staff_id] = r; });
  grCalc.rows.forEach(function(x){
    var r = by[x.staff.id];
    if(!r) return;
    var inn = function(c){ return !GrafikEngine.empOutDay(r.emp, M.dates[(c.day || c) - 1]); };
    x.codes = M.dates.map(function(d, i){ return r.codes[i] || ''; });
    ['changed', 'removed', 'added', 'notes'].forEach(function(k){ x[k] = (x[k] || []).filter(inn); });
    x.warnings = (x.warnings || []).filter(function(w){ return w.type !== 'after_leave' && w.type !== 'before_hire'; });
    x.absOff = r.abs_off || {};
    var T = GrafikEngine.officialTotals(P, M, x.codes, +x.staff.hours_per_day || 8);
    x.official = x.officialAll = T.hours; x.holidayHours = T.holHours; x.holidayDays = T.holDays;
    x.norm = r.norm; x.target = r.target; x.diff = r.diff; x.under_tol = x.under_norm ? 0 : GrafikEngine.underTol(T.hours, r.target);
    x.message = GrafikEngine.empTxt(r.emp, grMonth) + ' — ' + grHrsTxt(T.hours) + ' от ' + grHrsTxt(r.target) + ' ч. до датата';
    x.emp = r.emp;
  });
}
/* Лентата в официалния — ТРЗ, admin и регионалният: да не мине мълчаливо. Няма ли дни със смяна извън датите — няма я. */
function grEmpBannerHtml(){
  if(!grFiled() || !grOfficialOn() || !grMe || !(grMe.kind === 'trz' || grMe.kind === 'regional' || grMe.can_admin)) return '';
  var l = grCutAll(grCut(), 'rows').filter(function(r){ return r.emp && r.emp.days > 0; });
  if(!l.length) return '';
  return '<div class="card" id="gr-emp-box" style="border-left:4px solid #b45309;background:#fffbeb;color:#92400e;font-size:13px;">' + l.map(function(r){
    var out = GrafikEngine.empTxt(r.emp, grMonth), h = /назначен/.test(out), lf = /напуснал/.test(out), n = r.emp.days;
    return '<div class="gr-emp-line">👋 <b>' + escVal(r.full_name || r.short_name || '') + '</b> — ' + escVal(out) + ', ' + n + (n === 1 ? ' ден' : ' дни') + ' със смяна ' + (h && lf ? 'извън датите' : h ? 'преди това' : 'след това') + ' (не се ' + (n === 1 ? 'брои' : 'броят') + ')</div>';
  }).join('') + '</div>';
}
function grFixesOwn(){ return (grData && grData.fixes) || []; }
function grFixesAll(){
  var out = grFixesOwn().slice();
  grOffGuests().forEach(function(g){ (g.fixes || []).forEach(function(f){ out.push(f); }); });
  return out;
}
function grFixMapOf(list){ var m = {}; (list || []).forEach(function(f){ m[f.staff_id + '|' + f.day] = f; }); return m; }
/* Копие на редовете (снимка или подобни — с codes) с поправените кодове; r.fixed — поправките на реда.
   Без поправки — същият масив. Два договора — всеки ред по своя staff_id (т.10). */
function grFixApply(rows, list, idOf, q){ return GrafikEngine.fixApply(rows, list, idOf, q); }   // q: { P, M } — и целта (GrafikEngine.fixTarget, 30.12.2026)
function grFixWho(email){ var n = grData && grData.fix_names; return email ? ((n && n[String(email).toLowerCase()]) || email) : ''; }
/* Подсказката: стар → нов код, причина, кой, кога. cur — кодът от СЕГАШНАТА снимка: различен от prev_code →
   графикът е подаден наново (т.9, решение Г); нов код без работа → „денят вече не е работен“. */
function grFixTip(f, cur){
  var P = GrafikEngine.prepare((grData && grData.setup) || {}), nm = function(c){ return grOffCode(c) || 'почивка'; };
  var prev = f.prev_code || '', t = 'коригирано от ТРЗ: ' + nm(prev) + ' → ' + nm(f.code) + ' · ' + f.reason + ' · ' + grFixWho(f.updated_by || f.created_by) + (f.updated_at || f.created_at ? ' · ' + grFmtAt(f.updated_at || f.created_at) : '');
  if(typeof cur === 'string' && cur !== prev){
    var work = function(c){ var k = c ? P.codes[c] : null; return !!k && k.kind !== 'absence'; };
    t += ' · графикът е подаден наново: тогава ' + nm(prev) + ', сега ' + nm(cur) + (work(prev) && !work(cur) ? ' — денят вече не е работен' : '') + '; поправката важи';
  }
  return t;
}
function grFixSnapCode(sid, day){
  var s = grData && grData.month_row && grData.month_row.snapshot, r = s && (s.rows || []).filter(function(x){ return x.staff_id === sid; })[0];
  if(!r) grOffGuestRows().forEach(function(x){ if(x.staff_id === sid) r = x; });
  return r ? String((r.codes || [])[day - 1] || '') : null;
}
/* Остарелите поправки (решение на Тенчо 23.12.2026, вариант А — замества решение Г за ново подаване): grafik-api ги маха при
   „Подай“; ТРЗ и admin виждат списъка в лента над таблицата (fixes_removed). Само на екрана — не в писмата, Excel, печата и
   присъствената. „тогава … сега …“ в grFixTip остава за поправки отпреди правилото. */
function grFixAutoHtml(){
  var fr = grData && grData.fixes_removed, list = (fr && fr.rows) || [];
  if(!list.length || !grFiled() || !grMe || !(grMe.kind === 'trz' || grMe.can_admin)) return '';
  var names = {}, nm = function(c){ return grOffCode(c || '') || 'почивка'; };
  grSnapRowsOf(grData.month_row).forEach(function(r){ names[r.staff_id] = r.full_name || r.short_name; });
  var name = function(id){ var s = grStaffById(id) || {}; return s.full_name || s.short_name || names[id] || 'служител извън графика'; };
  var rows = list.map(function(r){ return { r: r, n: name(r.staff_id) }; }).sort(function(a, b){ return a.n.localeCompare(b.n, 'bg') || a.r.day - b.r.day; });
  return '<div class="card" id="gr-fixauto" style="border-left:4px solid #0f766e;background:#f0fdfa;font-size:13px;"><details id="gr-fixauto-d"><summary style="cursor:pointer;">🧹 ' + (fr.correction ? 'При записа на корекцията на ' : 'При подаването на ') + escVal(grFmtAt(fr.submitted_at).replace(/\.\d{4} /, ' ')) +
    ' порталът махна <b>' + list.length + (list.length === 1 ? ' поправка' : ' поправки') + '</b> на ТРЗ — вече не ' + (list.length === 1 ? 'отговаря' : 'отговарят') + ' на подадения график. <span class="btn-sm" style="display:inline-block;">Покажи / скрий</span></summary>' +
    '<div class="tbl-wrap" style="margin-top:8px;"><table id="gr-fixauto-tbl"><thead><tr><th>Служител</th><th>Ден</th><th>Тогава → поправка</th><th>Сега</th><th>Причина</th><th>Кой</th></tr></thead><tbody>' +
    rows.map(function(x){
      return '<tr><td>' + escVal(x.n) + '</td><td>' + escVal(grPad(x.r.day) + '.' + grMonth.slice(5, 7)) + '</td><td>' + escVal(nm(x.r.prev_code) + ' → ' + nm(x.r.code)) + '</td><td>' + escVal(nm(x.r.new_code)) + '</td>' +
        '<td style="white-space:normal;">' + escVal(x.r.reason || '') + '</td><td>' + escVal(grFixWho(x.r.updated_by || x.r.created_by)) + '</td></tr>';
    }).join('') + '</tbody></table></div></details></div>';
}
/* Триенето се е провалило след записа на снимката: графикът е подаден, „Подай“ още веднъж само довършва чистенето. */
var GR_FIX_RESUMED = '✔ Графикът вече е подаден; старите поправки на ТРЗ са махнати.';
function grFixPendHtml(){
  if(!grData || !grData.fixes_pending || !grFiled()) return '';
  return '<div class="card" id="gr-fixpend" style="border-left:4px solid #dc2626;color:#991b1b;">⚠ Графикът е подаден, но старите поправки на ТРЗ не са махнати. <button class="btn btn-green" id="gr-fixpend-btn" onclick="grFixPendGo()">📤 Подай още веднъж</button></div>';
}
function grFixPendGo(){
  if(!grData || grLocked()) return;
  return grApi('submit', { store: grStore, month: grMonth }).then(function(res){
    toast(res.ok ? GR_FIX_RESUMED : grErrText(res), res.ok ? undefined : '#dc2626');
    return grLoadMonth();
  });
}
/* ─── Отсъствие от ТРЗ в официалния, което го няма в работния (решение на Тенчо 25.12.2026) ─────────────
   Подаден месец: поправка с отсъствие или почивка в ден, в който работният има смяна → ъгълче в клетката (вижда го всеки) и лента
   над таблицата за този, който може да коригира работния (can_work_fix — обект, регионален, admin). „Приложи в работния“ минава
   през корекцията без връщане (grWfCheck и save_rows с work_fix); отказан ден се прескача и се казва защо. Само на екрана —
   писмата, Excel за ТРЗ, присъствената и печатът не минават оттук. */
var GR_TRZABS_COLOR = '#be185d';
var grTrzNo = {}, grTrzBusy = false;                       // отказите на сървъра: човек|ден → защо; до следващото зареждане на месеца
function grTrzKey(id, day){ return id + '|' + day; }
function grTrzAbsName(a){ return a.code ? grOffCode(a.code) : 'почивка'; }
function grTrzAbsTip(a){ var f = a.fix, at = f.updated_at || f.created_at; return 'ТРЗ: ' + grTrzAbsName(a) + ' — ' + (f.reason || '') + ' (' + grFixWho(f.updated_by || f.created_by) + (at ? ', ' + grFmtAt(at) : '') + ')'; }
function grTrzAbsMap(){
  var out = {};
  if(!grData || !grCalc || !grFiled() || grOfficialOn()) return out;
  var E = GrafikEngine, P = E.prepare(grData.setup || {});
  grFixesOwn().forEach(function(f){
    var s = grStaffById(f.staff_id), code = f.code || '';
    if(!s || (code && !E.isAbsCode(P, code))) return;                                 // работен код — не е отсъствие
    var mate = grPairMate(s), x = grCalcById(s.id), id = mate && x && grPairFollower(x) ? mate.id : s.id, k = id + '|' + f.day;
    if(!grCalcById(id) || (out[k] && out[k].fix.staff_id === id)) return;             // 2 договора — един ред; първият е водещ
    var r = grRows[id] || {}, L = (r.letters || [])[f.day - 1] || '', lk = (r.locked || {})[f.day] || '';
    var ch = (grChanges || []).filter(function(c){ return c.day === f.day && (c.staff_id === id || (mate && (c.staff_id === mate.id || c.staff_id === s.id))); })[0] || null;
    var v = ch ? (ch.actual === 'почивка' ? '' : ch.actual) : L || lk;                // „Промени“ вече показва реалното
    if(!(E.isWork(P, v) || E.isHours(v) || v === 'О4' || E.codeHours(P, v) > 0)) return;
    out[k] = { id: id, day: f.day, code: code, letter: E.fixLetter(P, code), fix: f, why: '' };
    out[k].why = grTrzWhy(out[k], ch, lk);
  });
  return out;
}
/* Защо денят не може да се приложи — '' значи може. Последната дума е на grWfCheck и на сървъра. */
function grTrzWhy(a, ch, lk){
  var iso = grMonth + '-' + grPad(a.day);
  if(ch) return 'има „Промяна“ — смени я в ✎ Промени';
  if(lk) return 'клетката е заключена 🔒';
  if(a.letter === null || (a.letter && grAllowedLetters().indexOf(a.letter) < 0)) return 'буква „' + grTrzAbsName(a) + '“ няма в работния';
  if(a.letter && grRestAbs(iso, a.letter)) return 'почивен ден — ' + a.letter + ' не се въвежда';
  if(a.letter && GrafikEngine.inMaternity(grStaffById(a.id), iso)) return 'в майчинство (👥 Персонал)';
  return grTrzNo[grTrzKey(a.id, a.day)] || '';
}
/* 8, 11–15, 18–20.01 */
function grTrzDays(days){
  var d = days.slice().sort(function(a, b){ return a - b; }), out = [];
  d.forEach(function(n){ var l = out[out.length - 1]; if(l && l[1] === n - 1) l[1] = n; else out.push([n, n]); });
  return out.map(function(p){ return p[0] === p[1] ? p[0] : p[0] + '–' + p[1]; }).join(', ') + '.' + grMonth.slice(5, 7);
}
/* „12.01 — има „Промяна“; 16.01 — …“ */
function grTrzWhyTxt(list){
  var by = {}, ks = [];
  list.forEach(function(a){ if(!by[a.why]){ by[a.why] = []; ks.push(a.why); } by[a.why].push(a.day); });
  return ks.map(function(w){ return grTrzDays(by[w]) + ' — ' + w; }).join('; ');
}
function grTrzOf(id){ var m = grTrzAbsMap(); return Object.keys(m).map(function(k){ return m[k]; }).filter(function(a){ return a.id === id; }).sort(function(a, b){ return a.day - b.day; }); }
function grTrzCan(){ return grWorkFixOn() && !!grMe && grMe.kind !== 'trz' && grMe.kind !== 'view'; }
function grTrzAbsHtml(){
  if(!grTrzCan()) return '';                               // телефонът няма лента (grMobileHtml)
  var m = grTrzAbsMap(), ids = [];
  Object.keys(m).forEach(function(k){ if(ids.indexOf(m[k].id) < 0) ids.push(m[k].id); });
  if(!ids.length) return '';
  var name = function(id){ var s = grStaffById(id) || {}; return s.full_name || s.short_name || ''; };
  ids.sort(function(a, b){ return name(a).localeCompare(name(b), 'bg'); });
  return '<div class="card" id="gr-trzabs" style="border-left:4px solid ' + GR_TRZABS_COLOR + ';background:#fdf2f8;font-size:13px;"><b>◥ ТРЗ отбелязаха отсъствие в официалния, което го няма в работния:</b>' +
    ids.map(function(id){
      var list = grTrzOf(id), by = {}, ks = [], no = list.filter(function(a){ return a.why; });
      list.forEach(function(a){ var n = grTrzAbsName(a); if(!by[n]){ by[n] = []; ks.push(n); } by[n].push(a); });
      return '<div class="gr-trzabs-row" data-id="' + escAttrVal(id) + '" style="margin-top:4px;"><b>' + escVal(name(id)) + '</b> ' + ks.map(function(n){
        var rs = by[n].map(function(a){ return a.fix.reason || ''; }).filter(function(r, i, l){ return r && l.indexOf(r) === i; });
        return escVal(grTrzDays(by[n].map(function(a){ return a.day; })) + ' — ' + n + (rs.length ? ' (' + rs.join('; ') + ')' : ''));
      }).join('; ') +
        (no.length < list.length ? ' <button class="btn-sm gr-trzabs-btn" title="Записва отсъствието в работния; официалният остава същият" onclick="grTrzApply(\'' + escAttrVal(id) + '\')">Приложи в работния</button>' : '') +
        (no.length ? '<div class="gr-trzabs-no" style="color:#9d174d;font-size:12px;">Не се прилага: ' + escVal(grTrzWhyTxt(no)) + '</div>' : '') + '</div>';
    }).join('') + '</div>';
}
/* Всички дни наведнъж; откаже ли проверката — ден по ден, за да се знае кой точно. Редът се пази и на сървъра (версия, одит). */
function grTrzApply(id){
  if(!grTrzCan() || grTrzBusy || grLocked()) return;
  var own = grData, no = [], done = [], stop = '';
  var other = function(){ return own !== grData || grLeaving || (!!grLoading && grLoading === grLoadSeq); };   // отворен е друг месец
  grSubmitting = true;
  return grFlush().then(function(saved){
    if(own !== grData || grLocked()) return;
    grTrzBusy = true;                                      // grLocked: докато пише, мрежата не приема нищо и тихо обновяване няма
    grSetSaveState('⏳ Записва…');
    if(!saved){ stop = 'първо графикът трябва да се запише'; return; }
    no = grTrzOf(id).filter(function(a){ return a.why; });
    var go = grTrzOf(id).filter(function(a){ return !a.why; });
    var one = function(list){                              // → true, ако са записани
      var good = grWfRow(grRows[id]), row = grWfRow(grRows[id]);
      list.forEach(function(a){ while(row.letters.length < a.day) row.letters.push(''); row.letters[a.day - 1] = a.letter; });
      grRows[id] = row;
      if(!grWfCheck()) return Promise.resolve('сменя официалния график');
      var L = row.letters.slice(0, grCalc.month.days);
      while(L.length && !L[L.length - 1]) L.pop();
      return grApi('save_rows', { store: own.gr_for.store, month: own.gr_for.month, work_fix: true, rows: [grWithVer({ staff_id: id, letters: L, locked: row.locked })] }).then(function(res){
        if(other()) return '';
        if(res.ok){ grVerSet([id], res.data.updated_at); grPairApplyDerived(res.data); grWfSaved([id], [{ staff_id: id, letters: L, locked: row.locked }], res.data); return true; }
        grRows[id] = good; grWfBase[id] = grWfRow(good);
        if(['official_changed', 'work_fix_change', 'work_fix_marked', 'rest_absence'].indexOf(res.data.reason) < 0) stop = grErrText(res);
        return res.data.reason === 'work_fix_marked' ? 'отбелязан в ✅ Днес — запиши го в ✎ Промени' : res.data.reason === 'work_fix_change' ? 'има „Промяна“ — смени я в ✎ Промени' : res.data.reason === 'official_changed' ? 'сменя официалния график' : grErrText(res);
      });
    };
    if(!go.length) return;
    return one(go).then(function(r){
      if(r === true){ done = go; return; }
      if(stop || other()) return;
      return go.reduce(function(p, a){
        return p.then(function(){
          if(stop || other()) return;
          return (go.length === 1 ? Promise.resolve(r) : one([a])).then(function(q){
            if(q === true) done.push(a); else if(q && !stop){ a.why = q; no.push(a); }
          });
        });
      }, Promise.resolve());
    });
  }).then(function(){ grTrzBusy = grSubmitting = false; }, function(e){ grTrzBusy = grSubmitting = false; throw e; }).then(function(){
    if(own !== grData || grLocked()) return;
    var s = grStaffById(id) || {}, nm = s.full_name || s.short_name || '';
    var t = (done.length ? '✔ Приложено в работния — ' + nm + ': ' + grTrzDays(done.map(function(a){ return a.day; })) + '. Официалният е същият.' : 'Нищо не е приложено — ' + nm + '.') +
      (no.length ? ' Прескочени: ' + grTrzWhyTxt(no) + '.' : '') + (stop ? ' Спряно: ' + stop : '');
    return grLoadMonth().then(function(){
      if(other() && grLoading) return;
      no.forEach(function(a){ grTrzNo[grTrzKey(id, a.day)] = a.why; });
      if(no.length && grView === 'grid') grRender();
      toast(t, no.length || stop || !done.length ? '#b45309' : undefined);
    });
  });
}
function grFixCan(){ return !!grData && grData.can_fix === true && !!grMe && (grMe.kind === 'trz' || !!grMe.can_admin); }
/* Официалният изглед: поправките върху изчисленото (grCalc) + сборовете от кодовете (GrafikEngine.officialTotals —
   същата функция като Excel и присъствената). Само подаден месец; редът се смята наново при всеки grRecalc. */
function grFixOverlay(list){
  if(!grCalc || !grFiled() || !grOfficialOn()) return;   // работният изглед — без поправките (т.4)
  if(!list || !list.length) return;
  var P = GrafikEngine.prepare(grData.setup || {}), M = grCalc.month, E = GrafikEngine;
  grCalc.rows.forEach(function(x){
    var mine = list.filter(function(f){ return f.staff_id === x.staff.id; });
    if(!mine.length) return;
    var hpd = +x.staff.hours_per_day || 8;
    var was = x.codes;
    x.codes = x.codes.slice();
    mine.forEach(function(f){ if(f.day <= M.days) x.codes[f.day - 1] = f.code || ''; });
    x.removed = (x.removed || []).filter(function(d){ return !mine.some(function(f){ return f.day === d; }); });
    x.target = E.fixTarget(P, M, was, x.codes, hpd, x.target);     // 30.12.2026: отсъствие от ТРЗ намалява нормата
    var T = E.officialTotals(P, M, x.codes, hpd);
    x.official = T.hours; x.holidayHours = T.holHours; x.holidayDays = T.holDays;
    x.diff = Math.round((T.hours - x.target) * 10) / 10;
    x.under_tol = x.under_norm ? 0 : E.underTol(T.hours, x.target);
    x.message = (x.diff === 0 ? 'OK' : x.under_tol ? 'под нормата с ' + (-x.diff) + ' ч. — приет (правило 3)' : x.diff < 0 ? 'не стигат ' + (-x.diff) + ' ч.' : 'над нормата с ' + x.diff + ' ч.') + ' · с поправка на ТРЗ';
    x.fixed = mine;
  });
}
function grFixOpen(sid, d){
  if(!grFixCan() || !grCalc) return;
  var x = grCalcById(sid);
  if(!x) return;
  var M = grCalc.month, day = d + 1, date = M.dates[d], hpd = +x.staff.hours_per_day || 8;
  var cur = grFixMapOf(grFixesOwn())[sid + '|' + day] || null, calc = grFixSnapCode(sid, day);
  var codes = grFixCodes(grData.setup || {}, hpd, M.dow[d] === 7, date), now = cur ? (cur.code || '') : (calc || '');
  var old = document.getElementById('gr-fix-modal');
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-fix-modal" data-portal-dirty="1"><div class="modal"><h3>✏️ Поправка в официалния график</h3>' +
    '<p style="font-size:13px;margin:4px 0;"><b>' + escVal(x.staff.full_name || x.staff.short_name || '') + '</b>' + (hpd !== 8 ? ' (' + escVal(grHrsTxt(hpd)) + ' ч.)' : '') + ' · ' + escVal(fmtDate(date)) + '</p>' +
    '<p style="font-size:12px;color:#64748b;margin:0 0 8px;" id="gr-fix-calc">По графика: <b>' + escVal(calc === null ? '—' : grOffCode(calc) || 'почивка') + '</b>' + (cur ? ' · сега поправено на <b>' + escVal(grOffCode(cur.code) || 'почивка') + '</b>' : '') + '. Работният график не се променя.</p>' +
    '<label style="display:block;font-size:13px;">Код <span style="color:#64748b;font-size:11px;">(за договора и деня — „Смени и букви“)</span><br><select id="gr-fix-code" style="width:100%;">' +
    codes.map(function(c){ return '<option value="' + escAttrVal(c) + '"' + (c === now ? ' selected' : '') + '>' + escVal(c === GrafikEngine.MATERNITY ? 'М — майчинство' : c || 'почивка') + '</option>'; }).join('') + '</select></label>' +
    '<label style="display:block;font-size:13px;margin-top:6px;">Причина *<br><textarea id="gr-fix-reason" rows="3" maxlength="300" style="width:100%;">' + escVal(cur ? cur.reason : '') + '</textarea></label>' +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-fix-modal\')">Откажи</button>' +
    (cur ? '<button class="btn btn-red" id="gr-fix-del" onclick="grFixDel(\'' + escAttrVal(cur.id) + '\')">↩ Върни изчисленото</button>' : '') +
    '<button class="btn btn-green" id="gr-fix-save" onclick="grFixSave(\'' + escAttrVal(sid) + '\',' + day + ')">💾 Запиши</button></div></div></div>');
}
/* След записа — месецът наново; извън нормата → предупреждение (т.8), записът остава. */
function grFixNormTxt(sid){
  var x = grCalcById(sid);
  if(!x || GrafikEngine.rowNormOk(x)) return '';
  return (x.staff.short_name || x.staff.full_name || '') + ': ' + grOffHrs(x.official, x.holidayHours) + ' вместо ' + grHrsTxt(x.target) + ' ч.';
}
function grFixNormWarn(sid){ var t = grFixNormTxt(sid); return t ? '⚠ ' + t + ' — извън нормата. Поправката е записана.' : ''; }
function grFixSave(sid, day){
  var sel = document.getElementById('gr-fix-code'), ta = document.getElementById('gr-fix-reason');
  var code = sel ? String(sel.value || '') : '', reason = ta ? String(ta.value || '').trim() : '';
  if(!reason){ toast('Напиши причина за поправката.', '#dc2626'); return; }
  return grApi('fix_set', { store: grStore, month: grMonth, staff_id: sid, day: day, code: code, reason: reason }).then(function(res){
    if(!res.ok){ toast('Не е записано: ' + grErrText(res), '#dc2626'); return; }
    closeModal('gr-fix-modal');
    return grLoadMonth().then(function(){ var w = grFixNormWarn(sid); toast(w || '✏️ Поправката е записана.', w ? '#b45309' : undefined); });
  });
}
function grFixDel(id){
  var f = grFixesOwn().filter(function(x){ return x.id === id; })[0];
  return grApi('fix_delete', { store: grStore, month: grMonth, id: id }).then(function(res){
    if(!res.ok){ toast('Не е махната: ' + grErrText(res), '#dc2626'); return; }
    closeModal('gr-fix-modal');
    return grLoadMonth().then(function(){ var w = f ? grFixNormWarn(f.staff_id) : ''; toast(w || '↩ Върнато изчисленото.', w ? '#b45309' : undefined); });
  });
}
/* ─── Масови поправки на ТРЗ (решение на Тенчо 24.12.2026) ─────────────────────────────────────
   Официалният, само ТРЗ и admin: клик избира (Shift — правоъгълник, Ctrl — добавя / маха, името — ред, денят — колона),
   двоен клик / Enter — модалът за една клетка. Лентата над таблицата и Delete работят върху целия избор, с една причина;
   записът е една заявка „всичко или нищо“ (fixes_bulk_set / fixes_bulk_delete). Изборът е по служител и ден, само за
   отворения обект и месец (key). На телефона мрежа няма — няма и избор. */
var GR_FIX_BULK_MAX = 500;
var grFixSel = { key: '', cells: {}, anc: null }, grFixBulk = null, grFixBusy = false, grFixNote = null;
function grFixOn(){ return grOfficialOn() && grFixCan() && !!grCalc && !grLocked(); }
function grFixSelMap(){ return grFixSel.key === grStore + '|' + grMonth ? grFixSel.cells : {}; }
function grFixSelList(){
  var m = grFixSelMap(), out = [];
  grVisible.forEach(function(s, r){ for(var d = 0; d < grCalc.month.days; d++) if(m[s.id + '|' + (d + 1)]) out.push({ staff_id: s.id, day: d + 1, r: r, d: d }); });
  return out;
}
/* Изборът като правоъгълник (за Ctrl+C); пръснати клетки или една — null. */
function grFixBox(){
  var l = grFixSelList(), b = null;
  if(l.length < 2) return null;
  l.forEach(function(c){ b = b ? { r0: Math.min(b.r0, c.r), r1: Math.max(b.r1, c.r), d0: Math.min(b.d0, c.d), d1: Math.max(b.d1, c.d), multi: true } : { r0: c.r, r1: c.r, d0: c.d, d1: c.d, multi: true }; });
  return (b.r1 - b.r0 + 1) * (b.d1 - b.d0 + 1) === l.length ? b : null;
}
function grFixRect(r0, d0, r1, d1){
  var m = {};
  for(var r = Math.min(r0, r1); r <= Math.max(r0, r1); r++) for(var d = Math.min(d0, d1); d <= Math.max(d0, d1); d++) if(grVisible[r]) m[grVisible[r].id + '|' + (d + 1)] = 1;
  return m;
}
/* Новият избор: anc — котвата за Shift, at — активната клетка. Прерисуват се само засегнатите редове и лентата. */
function grFixSelSet(cells, anc, at){
  var was = grFixSelMap(), hit = {}, k;
  for(k in was) hit[k.split('|')[0]] = 1;
  for(k in cells) hit[k.split('|')[0]] = 1;
  if(grVisible[grSel.r]) hit[grVisible[grSel.r].id] = 1;
  grFixSel = { key: grStore + '|' + grMonth, cells: cells, anc: anc && grVisible[anc.r] ? { s: grVisible[anc.r].id, d: anc.d } : null };
  if(at) grSel = { r: at.r, d: at.d };
  grAnc = null; grDrop = false; grEdit = '';
  if(grVisible[grSel.r]) hit[grVisible[grSel.r].id] = 1;
  var ctx = grRowCtx();
  grVisible.forEach(function(s, r){ var tr = hit[s.id] ? document.getElementById('gr-row-' + s.id) : null; if(tr) tr.outerHTML = grRowHtml(grOrder[r], r, ctx); });
  grPainted = { r0: grSel.r, r1: grSel.r };
  var bar = document.getElementById('gr-fixbar');
  if(bar) bar.outerHTML = grFixBarHtml();
  grFocusGrid();
}
/* Блокът (клетка, ред или колона) според клавишите: Ctrl — добавя го, а ако вече е целият избран — маха го. */
function grFixPick(block, anc, at, ev){
  if(!(ev && (ev.ctrlKey || ev.metaKey))) return grFixSelSet(block, anc, at);
  var was = grFixSelMap(), m = {}, k, all = true;
  for(k in was) m[k] = 1;
  for(k in block) if(!m[k]) all = false;
  for(k in block){ if(all) delete m[k]; else m[k] = 1; }
  grFixSelSet(m, anc, at);
}
/* Котвата е по служител — редовете могат да се разместят при обновяване. */
function grFixAnc(ev){
  var a = ev && ev.shiftKey && grFixSel.key === grStore + '|' + grMonth ? grFixSel.anc : null, out = null;
  if(a) grVisible.forEach(function(s, r){ if(s.id === a.s) out = { r: r, d: a.d }; });
  return out;
}
function grFixClick(r, d, ev){
  if(!grFixOn() || !grVisible[r]) return;
  var a = grFixAnc(ev), one = Object.keys(grFixSelMap());
  if(a) return grFixSelSet(grFixRect(a.r, a.d, r, d), a, { r: r, d: d });
  // Втори клик в същата клетка — без рендер: двойният клик пада върху елемента от втория (както в grSelect).
  if(!(ev && (ev.ctrlKey || ev.metaKey)) && one.length === 1 && one[0] === grVisible[r].id + '|' + (d + 1) && grSel.r === r && grSel.d === d){ grFocusGrid(); return; }
  grFixPick(grFixRect(r, d, r, d), { r: r, d: d }, { r: r, d: d }, ev);
}
function grFixDbl(sid, d, ev){ if(!(ev && (ev.ctrlKey || ev.metaKey || ev.shiftKey)) && !grLocked()) grFixOpen(sid, d); }
function grFixRow(r, ev){
  if(!grFixOn() || !grVisible[r]) return;
  var a = grFixAnc(ev), n = grCalc.month.days - 1;
  if(a) return grFixSelSet(grFixRect(a.r, 0, r, n), a, { r: r, d: 0 });
  grFixPick(grFixRect(r, 0, r, n), { r: r, d: 0 }, { r: r, d: 0 }, ev);
}
function grFixCol(d, ev){
  if(!grFixOn() || !grVisible.length) return;
  var a = grFixAnc(ev), n = grVisible.length - 1;
  if(a) return grFixSelSet(grFixRect(0, a.d, n, d), a, { r: 0, d: d });
  grFixPick(grFixRect(0, d, n, d), { r: 0, d: d }, { r: 0, d: d }, ev);
}
function grFixKey(e){
  var k = e.key;
  if((e.ctrlKey || e.metaKey) && !e.altKey && grCtrlKey(e) === 'a'){ e.preventDefault(); grFixSelSet(grFixRect(0, 0, grVisible.length - 1, grCalc.month.days - 1), { r: 0, d: 0 }, { r: 0, d: 0 }); return; }
  if(e.ctrlKey || e.metaKey || e.altKey) return;
  var nav = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0], Tab: [0, e.shiftKey ? -1 : 1] }[k];
  if(nav){
    e.preventDefault();
    var was = { r: grSel.r, d: grSel.d }, a = k === 'Tab' ? null : grFixAnc(e);
    if(a) grMoveClamp(nav[0], nav[1]); else grMove(nav[0], nav[1]);
    var at = grSel; grSel = was;                              // старият ред се прерисува в grFixSelSet
    grFixSelSet(a ? grFixRect(a.r, a.d, at.r, at.d) : grFixRect(at.r, at.d, at.r, at.d), a || at, at);
    grEnsureVisible(); return;
  }
  if(k === 'Escape'){ grFixSelSet({}, null, null); return; }
  if(k === 'Delete' || k === 'Backspace'){ e.preventDefault(); grFixBulkOpen('rest'); return; }
  if(k === 'Enter'){
    e.preventDefault();
    var l = grFixSelList();
    if(l.length === 1) grFixOpen(l[0].staff_id, l[0].d);
    else if(l.length) toast('Избрани са ' + grFixN(l.length) + ' — ползвай бутоните над таблицата. Enter е за една клетка.', '#b45309');
  }
}
function grFixN(n){ return n + (n === 1 ? ' клетка' : ' клетки'); }
/* Лентата — винаги в официалния за ТРЗ и admin; без избор (или преди одобрението на регионалния) — неактивна, не скрита. */
function grFixBarHtml(){
  if(!grOfficialOn() || !grMe || !(grMe.kind === 'trz' || grMe.can_admin)) return '';
  var can = grFixCan(), n = can ? grFixSelList().length : 0;
  var why = !can ? 'Поправките са възможни след одобрението на регионалния.' : !n ? 'Първо избери клетки: клик, Shift+клик (правоъгълник), Ctrl+клик (още една), името — целия ред, денят — колоната.' : '';
  var btn = function(id, call, txt, tip){
    return '<span title="' + escAttrVal(why || tip) + '"><button class="btn-sm" id="' + id + '" onclick="' + call + '"' + (why ? ' disabled style="opacity:.5;cursor:not-allowed;"' : '') + '>' + txt + '</button></span>';
  };
  return '<div class="card" id="gr-fixbar" style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:6px 10px;border-left:4px solid #0f766e;">' +
    btn('gr-fixb-rest', "grFixBulkOpen('rest')", '🛌 Направи почивка', 'Избраните клетки стават почивка, с една причина (Delete)') +
    btn('gr-fixb-code', "grFixBulkOpen('code')", '✏️ Смени кода', 'Един код за всички избрани клетки, с една причина') +
    btn('gr-fixb-back', 'grFixBulkBack()', '↩ Върни изчисленото', 'Маха поправките в избраните клетки') +
    '<b id="gr-fixb-n">' + (n ? 'Избрани: ' + grFixN(n) : can ? 'Няма избрани клетки' : '') + '</b>' +
    '<span style="font-size:12px;color:#64748b;">' + (can ? 'Клик — избор · Shift / Ctrl+клик — още · двоен клик или Enter — една клетка · Delete — почивка · Esc — без избор' : escVal(why)) + '</span></div>';
}
/* Хората извън нормата след масово действие: стоят над таблицата до ✕ или до следващото масово действие (toast-ът се
   скрива след 2,5 сек). Само за обекта и месеца, за които са. */
function grFixNoteHtml(){
  if(!grFixNote || grFixNote.key !== grStore + '|' + grMonth || !grFixOn()) return '';
  return '<div class="card" id="gr-fixnote" role="status" style="display:flex;gap:8px;align-items:flex-start;padding:6px 10px;border-left:4px solid #b45309;background:#fffbeb;color:#92400e;">' +
    '<span style="flex:1;">' + escVal(grFixNote.txt) + '</span><button class="btn-sm" id="gr-fixnote-x" title="Затвори" aria-label="Затвори" onclick="grFixNoteSet(\'\')">✕</button></div>';
}
function grFixNoteSet(txt){
  grFixNote = txt ? { key: grStore + '|' + grMonth, txt: txt } : null;
  var box = document.getElementById('gr-fixnote-box');
  if(box) box.innerHTML = grFixNoteHtml();
}
/* Кодовете, позволени за ВСИЧКИ клетки (без почивката — тя е с отделен бутон). block — клетките с различен списък от
   най-честия: те пречат, когато общ код няма. */
function grFixCommon(cells){
  var M = grCalc.month, S = grData.setup || {}, memo = {}, groups = {}, common = null, big = null, kinds = {};
  (S.codes || []).forEach(function(c){ kinds[c.code] = c.kind || 'work'; });
  cells.forEach(function(c){
    var x = grCalcById(c.staff_id), hpd = (x && +x.staff.hours_per_day) || 8, k = hpd + '|' + c.d;
    var l = memo[k] || (memo[k] = grFixCodes(S, hpd, M.dow[c.d] === 7, M.dates[c.d]).filter(function(y){ return !!y; })), g = l.join('|');
    (groups[g] = groups[g] || []).push(c);
    common = common ? common.filter(function(y){ return l.indexOf(y) >= 0; }) : l.slice();
  });
  for(var g in groups) if(big === null || groups[g].length > groups[big].length) big = g;
  return { codes: common || [], work: (common || []).some(function(c){ return kinds[c] === 'work'; }),
    block: cells.filter(function(c){ return groups[big].indexOf(c) < 0; }) };
}
/* „ИВАН — 02, 03; МАРИЯ — 02“: до 8 души. */
function grFixCellsTxt(cells){
  var by = {}, ids = [];
  cells.forEach(function(c){ if(!by[c.staff_id]){ by[c.staff_id] = []; ids.push(c.staff_id); } by[c.staff_id].push(grPad(c.day)); });
  return ids.slice(0, 8).map(function(id){ var s = grStaffById(id) || {}; return (s.short_name || s.full_name || 'служител') + ' — ' + by[id].join(', '); }).join('; ') + (ids.length > 8 ? ' и още ' + (ids.length - 8) + ' души' : '');
}
function grFixBulkModal(title, body, actions, dirty){
  var old = document.getElementById('gr-fixb-modal');
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-fixb-modal"' + (dirty ? ' data-portal-dirty="1"' : '') + '><div class="modal"><h3>' + title + '</h3>' + body +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-fixb-modal\');grFocusGrid()">' + (actions ? 'Откажи' : 'Затвори') + '</button>' + actions + '</div></div></div>');
}
function grFixBulkOpen(kind){
  if(!grFixOn() || grFixBusy) return;
  var cells = grFixSelList();
  if(!cells.length){ toast('Първо избери клетки.', '#b45309'); return; }
  if(cells.length > GR_FIX_BULK_MAX){ toast('Най-много ' + GR_FIX_BULK_MAX + ' клетки наведнъж — избрани са ' + cells.length + '.', '#dc2626'); return; }
  var title = kind === 'code' ? '✏️ Смени кода' : '🛌 Направи почивка', p = function(id, t){ return '<p id="' + id + '" style="font-size:13px;margin:4px 0;">' + escVal(t) + '</p>'; };
  var out = cells.filter(function(c){ return grFixSnapCode(c.staff_id, c.day) === null; });
  if(out.length) return grFixBulkModal(title, p('gr-fixb-none', 'Тези служители не са в подадения график — махни ги от избора: ' + grFixCellsTxt(out) + '.'), '');
  var cm = kind === 'code' ? grFixCommon(cells) : null;
  if(cm && !cm.codes.length) return grFixBulkModal(title, p('gr-fixb-none', 'Няма код, позволен за всички избрани клетки (друг договор или вид ден). Пречат: ' + grFixCellsTxt(cm.block) + '.'), '');
  grFixBulk = { kind: kind, store: grStore, month: grMonth, cells: cells };
  grFixBulkModal(title, '<p style="font-size:13px;margin:4px 0;"><b id="gr-fixb-cnt">' + grFixN(cells.length) + '</b> · ' + escVal(grFixCellsTxt(cells)) + '. Работният график не се променя.</p>' +
    (cm ? '<label style="display:block;font-size:13px;">Код * <span style="color:#64748b;font-size:11px;">(само позволените за всички избрани)</span><br><select id="gr-fixb-sel" style="width:100%;"><option value="">— избери —</option>' +
      cm.codes.map(function(c){ return '<option value="' + escAttrVal(c) + '">' + escVal(c === GrafikEngine.MATERNITY ? 'М — майчинство' : c) + '</option>'; }).join('') + '</select></label>' +
      (cm.work ? '' : p('gr-fixb-note', 'Общи са само отсъствията. За работен код пречат: ' + grFixCellsTxt(cm.block) + '.')) : '') +
    '<label style="display:block;font-size:13px;margin-top:6px;">Причина за всички *<br><textarea id="gr-fixb-reason" rows="3" maxlength="300" style="width:100%;"></textarea></label>' +
    '<p id="gr-fixb-err" style="font-size:13px;color:#dc2626;margin:4px 0;"></p>',
    '<button class="btn btn-green" id="gr-fixb-save" onclick="grFixBulkSave()">💾 Запиши</button>', true);
  var f = document.getElementById(cm ? 'gr-fixb-sel' : 'gr-fixb-reason');
  if(f) f.focus();
}
function grFixBulkSave(){
  var b = grFixBulk, sel = document.getElementById('gr-fixb-sel'), ta = document.getElementById('gr-fixb-reason'), reason = ta ? String(ta.value || '').trim() : '';
  if(!b || grFixBusy) return;
  if(b.kind === 'code' && !(sel && sel.value)){ toast('Избери код.', '#dc2626'); return; }
  if(!reason){ toast('Напиши причина за поправката.', '#dc2626'); return; }
  var code = b.kind === 'code' ? sel.value : '';
  return grFixBulkSend('fixes_bulk_set', { store: b.store, month: b.month, reason: reason, items: b.cells.map(function(c){ return { staff_id: c.staff_id, day: c.day, code: code }; }) }, b, function(d){
    var sk = +d.skipped || 0, n = +d.saved || 0;
    return n ? '✏️ ' + grFixN(n) + (n === 1 ? ' поправена' : ' поправени') + (sk ? ', ' + sk + (sk === 1 ? ' прескочена' : ' прескочени') + ' (вече така)' : '') : 'Нищо за поправяне — ' + grFixN(sk) + ' вече ' + (sk === 1 ? 'е' : 'са') + ' така';
  });
}
function grFixBulkBack(){
  if(!grFixOn() || grFixBusy) return;
  var fm = grFixMapOf(grFixesOwn()), all = grFixSelList(), cells = all.filter(function(c){ return !!fm[c.staff_id + '|' + c.day]; }), sk = all.length - cells.length;
  if(!all.length){ toast('Първо избери клетки.', '#b45309'); return; }
  if(!cells.length){ toast('В избраните клетки няма поправки.', '#b45309'); return; }
  if(cells.length > GR_FIX_BULK_MAX){ toast('Най-много ' + GR_FIX_BULK_MAX + ' поправки наведнъж — избрани са ' + cells.length + '.', '#dc2626'); return; }
  return grFixBulkSend('fixes_bulk_delete', { store: grStore, month: grMonth, ids: cells.map(function(c){ return fm[c.staff_id + '|' + c.day].id; }) }, { store: grStore, month: grMonth, cells: cells }, function(d){
    var n = +d.deleted || 0;
    return '↩ ' + grFixN(n) + (n === 1 ? ' върната' : ' върнати') + (sk ? ', ' + sk + (sk === 1 ? ' прескочена' : ' прескочени') + ' (без поправка)' : '');
  });
}
/* Отказ или паднал запис → червено и модалът остава; освен при 400 (нищо не е пипано) месецът се чете наново, за да се види истината. */
function grFixBulkSend(action, body, b, okTxt){
  var btn = document.getElementById('gr-fixb-save'), here = function(){ return grStore === b.store && grMonth === b.month && grView === 'grid'; };
  grFixBusy = true;
  if(btn) btn.disabled = true;
  return grApi(action, body).then(function(res){
    grFixBusy = false;
    if(btn) btn.disabled = false;
    if(!res.ok){
      var t = grErrText(res), er = document.getElementById('gr-fixb-err');
      if(er) er.textContent = t;
      toast((action === 'fixes_bulk_set' ? 'Не е записано: ' : 'Не са върнати: ') + t, '#dc2626');
      return res.status === 400 || !here() ? undefined : grLoadMonth();
    }
    closeModal('gr-fixb-modal');
    grFixNoteSet('');
    var msg = okTxt(res.data);
    if(!here()){ toast(msg + '.'); return; }
    return grLoadMonth().then(function(){
      var seen = {}, bad = [];
      b.cells.forEach(function(c){ if(seen[c.staff_id]) return; seen[c.staff_id] = 1; var w = here() ? grFixNormTxt(c.staff_id) : ''; if(w) bad.push(w); });
      if(bad.length) grFixNoteSet('⚠ Извън нормата след масовата поправка: ' + bad.slice(0, 5).join('; ') + (bad.length > 5 ? ' и още ' + (bad.length - 5) : ''));
      toast(msg + '.', bad.length ? '#b45309' : undefined);
    });
  });
}
/* Персоналът се пише от тези, които пишат графика (manager, регионален, admin). */
function grCanEditStaff(){
  if(!grMe) return false;
  return (grMe.stores || []).some(function(s){ return s.name === grStore && s.can_edit; });
}
var GR_LEFT_FILED_TXT = 'Месецът е подаден — дните след датата няма да се броят в официалния и отчета.';
/* ТРЗ (решение на Тенчо 29.12.2026): от „👥 Персонал“ слага / маха само „Напуснал на“; сървърът отказва всяко друго поле. */
function grLeftOpen(id){
  var s = grStaffTrz() ? ((grStaffX().list) || []).filter(function(x){ return x.id === id; })[0] : null;
  if(!s) return;
  grSalModal('gr-left-modal', '<h3>👋 Напуснал на</h3><p style="font-size:13px;margin:4px 0;"><b>' + escVal(s.full_name || s.short_name || '') + '</b> · ' + escVal(grStore) + '</p>' +
    '<label style="display:block;font-size:13px;">Последен ден на работа <span style="color:#64748b;font-size:11px;">(празно — не е напуснал)</span><br><input id="gr-left-date" type="date" style="width:100%;" value="' + escAttrVal(s.left_on || '') + '"></label>' +
    (s.pair_id ? '<p style="font-size:12px;color:#5b21b6;margin:6px 0 0;">⚭ Човек с 2 договора — датата важи и за двата реда.</p>' : '') +
    '<p id="gr-left-note" style="font-size:12px;color:#92400e;margin:6px 0 0;">В подаден месец дните след датата няма да се броят в официалния и отчета.</p>' +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-left-modal\')">Откажи</button><button class="btn btn-green" id="gr-left-save" onclick="grLeftSave(\'' + escAttrVal(id) + '\')">Запиши</button></div>');
}
function grLeftSave(id){
  var d = v('gr-left-date') || null, b = document.getElementById('gr-left-save'), s = (grStaffX().list || []).filter(function(x){ return x.id === id; })[0];
  if(!s || (b && b.disabled)) return;
  if(d && s.hired_on && d < s.hired_on){ toast('Напуснал е преди назначаването.', '#dc2626'); return; }
  if(b) b.disabled = true;
  return grApi('staff_save', { store: grStore, id: id, fields: { left_on: d } }).then(function(res){
    if(!res.ok){ if(b) b.disabled = false; toast('Не е записано: ' + grErrText(res), '#dc2626'); return; }
    closeModal('gr-left-modal');
    toast(d ? 'Напуснал на ' + fmtDate(d) + ' — записано.' : 'Датата на напускане е махната.');
    grData = null; grStX = null;                                   // официалният се зарежда наново с датата
    if(grView === 'staff') grRender();
  });
}
function grStaffOpen(id){
  if(!grCanEditStaff()) return;
  var s = id ? grStaffById(id) : null;
  if(id && !s) return;
  s = s || { short_name: '', full_name: '', contract_title: '', position: '', sector_id: null, hours_per_day: 8, hired_on: '', left_on: '', maternity_from: '', maternity_to: '', not_in_store_hours: false, note: '', sort_order: ((grData.staff || []).length + 1) * 10 };
  var old = document.getElementById('gr-staff-modal');
  if(old) old.parentNode.removeChild(old);
  var f = function(lbl, inner){ return '<label style="display:block;margin:6px 0;font-size:13px;">' + lbl + '<br>' + inner + '</label>'; };
  var inp = function(idx, val, type){ return '<input id="' + idx + '" type="' + (type || 'text') + '" value="' + escAttrVal(val == null ? '' : String(val)) + '" style="width:100%;">'; };
  var h = '<div class="modal-bg open" id="gr-staff-modal"><div class="modal"><h3>' + (id ? '✏️ Служител' : '➕ Нов служител') + '</h3>' +
    f('Име в графика *', inp('gr-sf-short', s.short_name)) +
    f('Три имена (по документ) *', inp('gr-sf-full', s.full_name)) +
    f('Длъжност по договор', inp('gr-sf-title', s.contract_title)) +
    f('Позиция в графика', '<select id="gr-sf-pos" style="width:100%;"><option value=""></option>' + grPositions(s.position).map(function(p){ return '<option' + (p === s.position ? ' selected' : '') + '>' + escVal(p) + '</option>'; }).join('') + '</select>') +
    f('Сектор', '<select id="gr-sf-sector" style="width:100%;"><option value="">— без сектор —</option>' + grSectors().filter(function(x){ return !x.hidden || x.id === s.sector_id; }).map(function(x){
      return '<option value="' + escAttrVal(x.id) + '"' + (x.id === s.sector_id ? ' selected' : '') + '>' + escVal(x.name) + '</option>';
    }).join('') + '</select>' + (s.sector && !s.sector_id ? '<span style="font-size:11px;color:#64748b;">в бланката: ' + escVal(s.sector) + '</span>' : '')) +
    grStaffPairHtml(s, id) + grStaffOfficialHtml(s, id) +
    f('Часове по договор на ден' + (grPairPart(s) ? ' <span style="color:#64748b;font-size:11px;">(сборът с другия договор — до 8)</span>' : ''), '<select id="gr-sf-hpd" style="width:100%;">' + grStaffHourOpts(s).map(function(n){ return '<option value="' + n + '"' + (+s.hours_per_day === n ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select>') +
    f('Назначен на', inp('gr-sf-hired', s.hired_on || '', 'date')) + (id ? '' : grStaffSalHtml()) +
    f('Напуснал на', inp('gr-sf-left', s.left_on || '', 'date')) + (id && grFiled() ? '<p id="gr-sf-left-note" style="font-size:12px;color:#92400e;margin:0 0 6px;">' + GR_LEFT_FILED_TXT + '</p>' : '') +
    f('Майчинство от – до <span style="color:#64748b;font-size:11px;">(„до“ може да е празно)</span>', '<span style="display:flex;gap:6px;">' + inp('gr-sf-mat-from', s.maternity_from || '', 'date') + inp('gr-sf-mat-to', s.maternity_to || '', 'date') + '</span>') +
    '<label style="display:flex;gap:6px;align-items:center;margin:6px 0;font-size:13px;"><input type="checkbox" id="gr-sf-out"' + (s.not_in_store_hours === true ? ' checked' : '') + (grMe && grMe.can_admin ? '' : ' disabled') + '> Не влиза в човекочасовете на обекта' +
      (grMe && grMe.can_admin ? '' : ' <span style="color:#64748b;font-size:11px;">(сменя само admin)</span>') + '</label>' +
    '<label style="display:flex;gap:6px;align-items:center;margin:6px 0;font-size:13px;"><input type="checkbox" id="gr-sf-first"' + (s.first_shift_only === true ? ' checked' : '') + '> Само първа смяна <span style="color:#64748b;font-size:11px;">(„П“ в официалния е винаги първа — управители и др.)</span></label>' +
    f('Бележка', inp('gr-sf-note', s.note)) +
    f('Ред в графика', inp('gr-sf-sort', s.sort_order || 0, 'number')) +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-staff-modal\')">Откажи</button><button class="btn btn-green" onclick="grStaffSave(\'' + escAttrVal(id || '') + '\')">Запиши</button></div></div></div>';
  document.body.insertAdjacentHTML('beforeend', h);
}
/* т.5: часовете — при двойка и по-малко от 4 (сборът до 8), вкл. сегашната стойност. */
function grStaffHourOpts(s){
  var o = grPairPart(s) ? [7, 6, 5, 4, 3, 2, 1] : [8, 7, 6, 5, 4];
  var cur = +s.hours_per_day;
  if(cur && o.indexOf(cur) < 0) o = o.concat([cur]).sort(function(a, b){ return b - a; });
  return o;
}
function grStaffPairHtml(s, id){
  if(!id) return '';
  var p = grPairPart(s), m = grPairMate(s);
  if(p) return '<div id="gr-sf-pair" style="margin:6px 0;padding:6px 8px;background:#f5f3ff;border-radius:6px;font-size:12px;">⚭ <b>Човек с 2 договора</b> — ' + (p === 1 ? 'това е първият (в мрежата се пише тук)' : 'това е вторият (следва първия)') +
    (m ? '; другият: ' + escVal(m.short_name || '') + ' — ' + escVal(m.contract_title || '') + ', ' + escVal(grHrsTxt(+m.hours_per_day)) + ' ч.' : '; другият договор липсва.') +
    ' Трите имена и „Напуснал на“ са общи за двата реда.' +
    '<div style="margin-top:4px;"><button class="btn-sm" id="gr-sf-unpair" onclick="grStaffUnpair(\'' + escAttrVal(id) + '\')" title="Двата реда остават като отделни служители">✂ Раздели</button></div></div>';
  if(s.left_on) return '';
  return '<div style="margin:6px 0;"><button class="btn-sm" id="gr-sf-second" onclick="grStaffSecondOpen(\'' + escAttrVal(id) + '\')" title="Втори договор в същия обект: два реда за ТРЗ, едно ВТР, сборът до 8 ч.">➕ Втори договор</button></div>';
}
function grStaffSecondOpen(id){
  var s = grStaffById(id);
  if(!grCanEditStaff() || !s || grPairPart(s)) return;
  closeModal('gr-staff-modal');
  var old = document.getElementById('gr-second-modal');
  if(old) old.parentNode.removeChild(old);
  var hrs = [7, 6, 5, 4, 3, 2, 1], h1 = +s.hours_per_day && +s.hours_per_day < 8 ? +s.hours_per_day : 4;
  var sel = function(idx, cur){ return '<select id="' + idx + '" style="width:100%;">' + hrs.map(function(n){ return '<option value="' + n + '"' + (n === cur ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select>'; };
  var f = function(lbl, inner){ return '<label style="display:block;margin:6px 0;font-size:13px;">' + lbl + '<br>' + inner + '</label>'; };
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-second-modal"><div class="modal"><h3>➕ Втори договор — ' + escVal(s.full_name || s.short_name || '') + '</h3>' +
    '<div style="font-size:12px;color:#475569;margin-bottom:6px;">Същият човек, същият обект: два реда за ТРЗ с пълното име и длъжността по договор, едно ВТР. В графика се пише един ред — П е сутрин по първия и следобед по втория договор; О / Б / НО — и на двата. Сборът на часовете — до 8.</div>' +
    f('Първи договор — ' + escVal(s.contract_title || 'длъжност') + ', часове на ден', sel('gr-sc-h1', h1)) +
    f('Втори договор — длъжност *', '<input id="gr-sc-title" type="text" style="width:100%;">') +
    f('Втори договор — часове на ден', sel('gr-sc-h2', Math.min(8 - h1, 7) || 4)) +
    f('Име в графика за втория договор * <span style="color:#64748b;font-size:11px;">(различно от „' + escVal(s.short_name || '') + '“, напр. „' + escVal((s.short_name || 'ИВАН') + ' (каса)') + '“)</span>', '<input id="gr-sc-short" type="text" style="width:100%;">') +
    f('Позиция в графика за втория договор', '<select id="gr-sc-pos" style="width:100%;"><option value="">— като първия —</option>' + grPositions('').map(function(p){ return '<option>' + escVal(p) + '</option>'; }).join('') + '</select>') +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-second-modal\')">Откажи</button><button class="btn btn-green" id="gr-sc-save" onclick="grStaffSecond(\'' + escAttrVal(id) + '\')">Запиши</button></div></div></div>');
}
function grStaffSecond(id){
  var v = function(k){ var e = document.getElementById(k); return e ? String(e.value).trim() : ''; };
  var h1 = +v('gr-sc-h1'), h2 = +v('gr-sc-h2');
  var fields = { contract_title: v('gr-sc-title'), short_name: v('gr-sc-short'), hours_per_day: h2 };
  if(v('gr-sc-pos')) fields.position = v('gr-sc-pos');
  if(!fields.contract_title || !fields.short_name){ toast('Длъжност и име в графика за втория договор са задължителни.', '#dc2626'); return; }
  if(h1 + h2 > 8){ toast('Сборът на часовете е ' + (h1 + h2) + ' — до 8.', '#dc2626'); return; }
  return grApi('staff_second', { store: grStore, id: id, fields: fields, hours_first: h1 }).then(function(res){
    if(!res.ok){ toast('Не е записан: ' + grErrText(res), '#dc2626'); return; }
    closeModal('gr-second-modal');
    toast('Вторият договор е добавен.');
    return grLoadMonth().then(function(){
      /* Отворена чернова: първият се записва пак, за да се сметне редът на втория (иначе „Подай“ го прави). */
      if(grCanEdit() && grData && grData.status === 'draft' && grSaved[id] && grCalcById(id)){ grDirty[id] = true; return grSaveNow(); }
    });
  });
}
function grStaffUnpair(id){
  var s = grStaffById(id), m = s ? grPairMate(s) : null;
  if(!grCanEditStaff() || !s || !grPairPart(s)) return;
  if(!confirm('Да се раздели „' + (s.short_name || '') + '“' + (m ? ' и „' + (m.short_name || '') + '“' : '') + '? Двата реда остават като отделни служители; вторият вече няма да следва първия.')) return;
  return grApi('staff_unpair', { store: grStore, id: id }).then(function(res){
    if(!res.ok){ toast('Не е разделено: ' + grErrText(res), '#dc2626'); return; }
    closeModal('gr-staff-modal');
    toast('Договорите са разделени.');
    return grLoadMonth();
  });
}
/* 27.12.2026: заплатата е само при „➕ Нов служител“ — после я сменя admin (✏️ до сумата в таблицата). */
function grStaffSalHtml(){
  if(!grCanSalary()) return '';
  return '<label style="display:block;margin:6px 0;font-size:13px;">' + (grMe.can_admin ? 'Заплата (нето, €)' : 'Предложение за заплата (нето, €)') + ' <span style="color:#64748b;font-size:11px;">(' + (grMe.can_admin ? 'записва се като потвърдена' : 'по желание; потвърждава admin, после не се сменя оттук') + '; от „Назначен на“ или от 1-во число на месеца)</span><br><input id="gr-sf-sal" type="text" inputmode="decimal" autocomplete="off" style="width:100%;"></label>' +
    '<label style="display:flex;gap:6px;align-items:center;margin:6px 0;font-size:13px;"><input type="checkbox" id="gr-sf-sal-min"> Мин. заплата</label>';
}
function grStaffSave(id){
  var v = function(k){ var e = document.getElementById(k); return e ? String(e.value).trim() : ''; };
  var fields = {
    short_name: v('gr-sf-short'), full_name: v('gr-sf-full'), contract_title: v('gr-sf-title') || null,
    position: v('gr-sf-pos') || null, sector_id: v('gr-sf-sector') || null, hours_per_day: +v('gr-sf-hpd') || 8,
    hired_on: v('gr-sf-hired') || null, left_on: v('gr-sf-left') || null,
    maternity_from: v('gr-sf-mat-from') || null, maternity_to: v('gr-sf-mat-to') || null, note: v('gr-sf-note') || null, sort_order: parseInt(v('gr-sf-sort'), 10) || 0
  };
  if(!fields.short_name || !fields.full_name){ toast('Име в графика и три имена са задължителни.', '#dc2626'); return; }
  if(fields.hired_on && fields.left_on && fields.left_on < fields.hired_on){ toast('Напуснал е преди назначаването.', '#dc2626'); return; }
  if(fields.maternity_to && !fields.maternity_from){ toast('Майчинство „до“ без „от“ — попълни началото.', '#dc2626'); return; }
  if(fields.maternity_from && fields.maternity_to && fields.maternity_to < fields.maternity_from){ toast('Майчинството свършва преди да започне.', '#dc2626'); return; }
  var fst = document.getElementById('gr-sf-first');
  if(fst) fields.first_shift_only = !!fst.checked;                    // 30.12.2026
  /* т.6: отметката се праща само от admin — сървърът отказва промяна от другите. */
  var out = document.getElementById('gr-sf-out');
  if(out && grMe && grMe.can_admin) fields.not_in_store_hours = !!out.checked;
  var payload = { store: grStore, fields: fields }, sm = document.getElementById('gr-sf-sal-min');
  if(id) payload.id = id;
  else if(v('gr-sf-sal') || (sm && sm.checked)){
    var am = grSalParse(v('gr-sf-sal'));
    if(am === null){ toast(v('gr-sf-sal') ? GR_SAL_BAD : 'Отметната е „Мин. заплата“ — въведи и сумата.', '#dc2626'); return; }
    payload.salary = { amount: am, min_wage: !!(sm && sm.checked) };
  }
  return grApi('staff_save', payload).then(function(res){
    if(!res.ok){ toast('Не е записан: ' + grErrText(res), '#dc2626'); return; }
    closeModal('gr-staff-modal');
    var nid = res.data.staff && res.data.staff.id;
    if(payload.salary && nid && res.data.salary_error !== false){
      grSalFail[nid] = payload.salary;
      toast('⚠ Служителят е добавен, но ЗАПЛАТАТА НЕ Е ЗАПИСАНА — „опитай пак“ е на реда му в „👥 Персонал“.', '#dc2626');
    } else toast(id ? 'Служителят е обновен.' : 'Служителят е добавен.');
    return grLoadMonth();
  });
}

/* ─── Нов сектор (admin / регионален) ──────────────────── */
function grSectorOpen(){
  if(!grCanAddSector()) return;
  var old = document.getElementById('gr-sector-modal');
  if(old) old.parentNode.removeChild(old);
  var have = grSectors().filter(function(x){ return !x.hidden; }).map(function(x){ return (x.common ? '🔗' : '') + escVal(x.name); }).join(', ') || 'няма';
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-sector-modal"><div class="modal"><h3>➕ Нов сектор — ' + escVal(grStore) + '</h3>' +
    '<div class="modal-sub" style="font-size:12px;">Сега: ' + have + '</div>' +
    '<div class="modal-sub" style="font-size:12px;color:#64748b;">🔗 — общ за веригата (списъкът е в Администрация). Тук добавяш сектор само за този обект — напр. сборен „Градина/Бои“.</div>' +
    '<label style="display:block;margin:6px 0;font-size:13px;">Име<br><input id="gr-sec-name" type="text" maxlength="60" style="width:100%;"></label>' +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-sector-modal\')">Откажи</button><button class="btn btn-green" onclick="grSectorSave()">Добави</button></div></div></div>');
}
function grSectorSave(){
  var el = document.getElementById('gr-sec-name');
  var name = el ? String(el.value).trim().replace(/\s+/g, ' ') : '';
  if(!name){ toast('Въведи име на сектора.', '#dc2626'); return; }
  var dup = grSectors().filter(function(x){ return x.name.toLowerCase() === name.toLowerCase(); })[0];
  if(dup){ toast('Секторът „' + dup.name + '“ вече го има' + (dup.inactive ? ' — изключен общ сектор; admin може да го включи отново.' : dup.hidden ? ' — скрит е за обекта, покажи го с ↺ при „Следи покритието“.' : '.'), '#dc2626'); return; }
  return grApi('sector_save', { store: grStore, name: name }).then(function(res){
    if(!res.ok){ toast('Не е добавен: ' + grErrText(res), '#dc2626'); return; }
    closeModal('gr-sector-modal');
    toast('Секторът „' + name + '“ е добавен.');
    return grLoadMonth();
  });
}

/* ─── 1д: файл за ТРЗ (Excel) и печат „График за явяване на работа“ ────────
   Модел (grExportModel) → два изхода от едни и същи данни: grBuildTrzWorkbook (ExcelJS,
   по образеца docs/grafik/график.xlsx) и grPrintGrafik (#mod-print, A4 хоризонтално).
   Подаден месец — от снимката при „Подай“ (замразени кодове и заглавка); чернова — от
   текущото изчисление, с „ЧЕРНОВА“. Магазинът не попълва нищо.
   Спира (без файл / печат) при: липсващи данни за дружеството; код извън ВТР за месеца;
   а за ПОДАДЕН месец — и при служител извън нормата или число без код.
   В черновата последните две се оцветяват червено с бележка (решение на Тенчо, 04.11.2026). */
var GR_EXCELJS_SRC = 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js';
var GR_DOW1 = ['', 'П', 'В', 'С', 'Ч', 'П', 'С', 'Н'];
var GR_FILL = { maternity: 'FFE5E7EB', weekend: 'FFE2E8F0', holiday: 'FFFECACA', trip: 'FFFED7AA', bad: 'FFFCA5A5', offRow: 'FFFEE2E2', head: 'FFF1F5F9' };

function grWithExcelJS(){
  if(window.ExcelJS) return Promise.resolve(window.ExcelJS);
  return new Promise(function(res, rej){
    var sc = document.createElement('script');
    sc.src = GR_EXCELJS_SRC;
    sc.onload = function(){ window.ExcelJS ? res(window.ExcelJS) : rej(new Error('ExcelJS не се зареди')); };
    sc.onerror = function(){ rej(new Error('ExcelJS не се зареди')); };
    document.head.appendChild(sc);
  });
}
/* Сваляне — отделно, за да се подменя в теста. */
function grDownload(buf, name){
  var blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); a.parentNode && a.parentNode.removeChild(a); }, 1000);
}
function grColName(n){ var s = ''; n++; while(n > 0){ var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
function grNum(x){ return Math.round(x * 10) / 10; }
function grHrsTxt(x){ return String(grNum(x)).replace('.', ','); }

/* Ред от снимката без нито един ден. Нормата — от снимката (r.norm, от 04.11.2026); в по-старите
   снимки я няма → работните дни на месеца × договора. */
function grSnapEmpty(r, hd, M){
  if((r.codes || []).some(function(c){ return !!c; }) || hd.length) return '';
  var norm = typeof r.norm === 'number' ? r.norm : M.workDays * (+r.hours_per_day || 8);
  return norm ? 'няма ред в графика за месеца (0 ч. вместо ' + grHrsTxt(norm) + ' ч.)' : '';
}
function grExportModel(){
  if(!grData || !grCalc) return null;
  var setup = grData.setup || {}, P = GrafikEngine.prepare(setup), M = GrafikEngine.monthInfo(grMonth, setup.extra_days);
  var mr = grData.month_row || null, snap = grFiled() && mr && mr.snapshot ? mr.snapshot : null;
  var draft = !snap, blocking = [];
  /* Заглавка — от снимката (подаден) или от setup (чернова). */
  var h = snap && snap.header ? snap.header : {};
  var company = snap ? { name: h.company_name, eik: h.company_eik, addr: h.company_addr } : (setup.company || {});
  var store = snap ? { blank_name: h.store_blank_name } : (setup.store || {});
  var approver = snap ? h.approver : setup.approver;
  var missing = (setup.missing || []).slice();
  if(!company.name && missing.indexOf('име на дружеството') < 0) missing.push('име на дружеството');
  if(!company.eik) missing.push('ЕИК на дружеството');
  if(!company.addr && missing.indexOf('адрес на дружеството') < 0) missing.push('адрес на дружеството');
  if(!store.blank_name && missing.indexOf('обект → дружество') < 0) missing.push('име на обекта за бланката');
  if(!approver && missing.indexOf('утвърдил / ВТР') < 0) missing.push('утвърдил');
  if(missing.length) blocking.push('Липсват данни за дружеството — админ: ' + missing.join(', ') + '.');
  /* Кодовете за формулите: всички работни за месеца + К (часовете на пълната смяна; при договор под 8 ч. формулата
     на реда го брои с часовете по договора — 17.12.2026). */
  var fcodes = [];
  (setup.codes || []).forEach(function(c){
    var k = P.codes[c.code];
    if(!k || k.kind === 'absence') return;
    var hrs = GrafikEngine.codeHours(P, c.code);
    if(hrs > 0) fcodes.push({ code: c.code, hours: hrs, kind: k.kind });
  });
  /* 23.12.2026: отпадналите часове — grDropOf. Нормата се мери по кодовете преди това — отсъствието не е грешка в графика.
     Стара снимка (без trz_days) — без промяна. */
  var chNeed = false;
  /* Редът от подадена снимка — и гостите (Д2: официално тук, подадени от работния си обект). */
  var fromSnap = function(r){
    // 10.12.2026: число с код е като буква — бележката важи само за ден без код („10,5“ → 10,5)
    var fxd = {}; (r.fixed || []).forEach(function(f){ fxd[f.day] = f; });   // 18.12.2026: денят с поправка на ТРЗ — без бележката за часове
    var hd = (r.notes || []).filter(function(n){ return n.type === 'hours' && !((r.codes || [])[n.day - 1]) && !fxd[n.day]; }).map(function(n){ return { day: n.day, hours: parseFloat(String(n.text).replace(',', '.')) || 0 }; });
    var dr = grDropOf(r.staff_id, r.codes, r.hours_per_day, r.trz_days);
    if(r.trz_days === true) chNeed = true;
    return { drop: dr ? dr.days : {}, name: r.full_name || r.short_name || '', title: r.contract_title || '', hpd: +r.hours_per_day || 8, codes: r.trz_days === true ? (r.codes || []).slice(0, M.days) : GrafikEngine.maternityShown(M, (r.codes || []).slice(0, M.days)),   // 11.12.2026: „Майч“ само в делник (и в стара снимка)
      mat: grMatWholeRow(r.staff_id, r.codes, M),
      target: +r.target || 0, hasTarget: r.target != null, diff: +r.diff || 0, hoursDays: hd, under_norm: typeof r.under_norm === 'string' ? r.under_norm : '',   // часовете — от кодовете (GrafikEngine.officialTotals), 10.12.2026
      empty: r.emp ? '' : grSnapEmpty(r, hd, M), emp: r.emp || null, snap: true, staff_id: r.staff_id, fixed: r.fixed || [] };
  };
  var cut = grCut(), fixAll = grCutAll(cut, 'fixes'), inDoc = function(r){ return !(r.emp && r.emp.out); };   // 18.12.2026: поправките на ТРЗ — върху снимката (и на гостите); 29.12: без ден на работа — не е в документа
  var src = (snap ? grFixApply(grOffRows(cut.own.rows, function(r){ return r.staff_id; }).filter(inDoc), fixAll, null, { P: P, M: M }).map(fromSnap) : grOffRows(grCalc.rows, function(x){ return x.staff.id; }).map(function(x){
    var L = (grRows[x.staff.id] || { letters: [] }).letters || [], hd = [];
    for(var d = 0; d < M.days; d++) if(GrafikEngine.isHours(L[d] || '') && !x.before[d] && !x.pairOut[d]) hd.push({ day: d + 1, hours: GrafikEngine.hoursVal(L[d]) });   // число с код — като буква; махнат ден (11.12.2026) — празен
    return { name: x.staff.full_name || x.staff.short_name || '', title: x.staff.contract_title || '', hpd: +x.staff.hours_per_day || 8,
      codes: x.codes.slice(0, M.days), target: x.target, diff: x.diff, hoursDays: hd, empty: grEmptyRow(x), snap: false, staff_id: x.staff.id, under_norm: x.under_norm || '', mat: GrafikEngine.maternityWhole(M, x.staff) };
  })).concat(grFixApply(grCutGuests(cut, 'rows').filter(inDoc), fixAll, null, { P: P, M: M }).map(fromSnap));
  src = grAlphaSort(src, function(r){ return r.name; }, function(r){ return r.staff_id; });   // 18.12.2026: азбучно — и гостите, и майчинството (maternityLast от 11.12 — само в „✎ Буквите“)
  grOffMissing().forEach(function(t){ blocking.push(t); });
  if(snap && chNeed && (grChErr || !grChanges)) blocking.push('Промените не са заредени — презареди графика (отсъствие в празник маха часовете).');
  var rows = src.map(function(r){
    var cell = {}, dd = Object.keys(r.drop || {}), T0 = GrafikEngine.officialTotals(P, M, r.codes, r.hpd);
    if(dd.length) r.codes = r.codes.map(function(c, i){ return r.drop[i + 1] ? '' : c; });
    /* Часовете, дните, О / Б / Н и „общо вкл. О/Б/Н“ — от ЕДНА функция (GrafikEngine.officialTotals, 10.12.2026): същото
       число като графика и присъствената; О / Б / Н с часове само в обикновен делник. */
    var T = GrafikEngine.officialTotals(P, M, r.codes, r.hpd);
    r.codes.forEach(function(c, i){
      if(!c) return;
      if(c === GrafikEngine.MATERNITY){ cell[i + 1] = { fill: GR_FILL.maternity, note: 'майчинство — не е работен ден, извън нормата' }; return; }   // т.3
      var k = P.codes[c];
      if(!k){ blocking.push(r.name + ': ' + (i + 1) + '-ви — код „' + c + '“ не е във ВТР за месеца.'); return; }
      if(k.kind === 'trip') cell[i + 1] = { fill: GR_FILL.trip, note: 'командировка — ' + grHrsTxt(GrafikEngine.codeHours(P, c, r.hpd)) + ' ч. (по договора)' };
    });
    (r.fixed || []).forEach(function(f){ if(f.day <= M.days) cell[f.day] = { fill: GR_FIX_XL, note: grFixTip(f, grFixSnapCode(r.staff_id, f.day)) }; });   // 18.12.2026
    dd.forEach(function(d){ cell[d] = { fill: GR_FILL.holiday, drop: true, note: 'отсъствие „' + grOffCode(r.drop[d]) + '“ от „Промени“ в празник — почивка, без часове' }; });
    r.hoursDays.forEach(function(x){
      if(r.snap) blocking.push(r.name + ': ' + x.day + '-ви — ' + grHrsTxt(x.hours) + ' ч. без код (няма смяна с толкова часа).');
      else cell[x.day] = { fill: GR_FILL.bad, note: grHrsTxt(x.hours) + ' ч. — няма смяна с толкова часа', text: grHrsTxt(x.hours) + ' ч.' };
    });
    // правило 3 (15.12.2026): до 3 ч. под нормата — не е „извън“ (и по diff, и по часовете от кодовете)
    var off = r.snap ? !GrafikEngine.normOk(r.diff) || (r.hasTarget && Math.abs(T0.hours - r.target) > 1e-9 && !GrafikEngine.underTol(T0.hours, r.target)) : !GrafikEngine.normOk(r.diff);   // снимката — и по часовете от кодовете (11.12.2026)
    // Разрешено под нормата (16.12.2026): под нормата — не е „извън“; бележка за ТРЗ. Над нормата — както за всички.
    var und = !r.empty && !!r.under_norm && r.hasTarget !== false && T0.hours < r.target;
    // 18.12.2026: ред с поправка на ТРЗ — нормата по кодовете след поправката; извън нея — бележка, не отказ (решение Б).
    var fixd = !!(r.fixed && r.fixed.length);
    if(fixd) off = r.hasTarget && !GrafikEngine.normOk(Math.round((T0.hours - r.target) * 10) / 10) && !GrafikEngine.underTol(T0.hours, r.target);
    if(und) off = false;
    /* 29.12.2026 (решение на Тенчо): напуснал / назначен — часовете до датата рядко са точно нормата: бележка, не спиране. */
    var empT = r.emp ? GrafikEngine.empTxt(r.emp, grMonth) : '', empOff = !!empT && !und && Math.abs(T0.hours - r.target) > 1e-9;
    if(r.emp) off = false;
    if(r.empty && r.snap) blocking.push(r.name + ': ' + r.empty + '.');
    if(off && r.snap && !fixd) blocking.push(r.name + ': ' + grOffHrs(T0.hours, T0.holHours) + ' вместо ' + grHrsTxt(r.target) + ' ч. — извън нормата.');
    return { name: r.name, title: r.title, hpd: r.hpd, codes: r.codes.map(grOffCode), cell: cell, days: T.days, hours: T.hours, holHours: T.holHours, o: T.o, b: T.b, n: T.n, absReg: T.absReg,
      under: [empT ? empT + (empOff ? ' — ' + grOffHrs(T0.hours, T0.holHours) + ' от ' + grHrsTxt(r.target) + ' ч. до датата' : '') : '', und ? grOffHrs(T0.hours, T0.holHours) + ' вместо ' + grHrsTxt(r.target) + ' ч. — под нормата по разрешение: ' + r.under_norm : '',
        dd.length ? 'отсъствие в празник (' + dd.map(function(d){ return grPad(+d) + '.' + grPad(M.month); }).join(', ') + ') — без ' + grHrsTxt(T0.hours - T.hours) + ' ч.' : ''].filter(Boolean).join('; '),
      total: T.total, off: r.empty ? r.empty : off ? (grOffHrs(T0.hours, T0.holHours) + ' вместо ' + grHrsTxt(r.target) + ' ч. — извън нормата' + (fixd ? ' (след поправка на ТРЗ)' : '')) : '', fixedN: fixd ? r.fixed.length : 0 };
  });
  // Подаденият — режимът от снимката (22.12.2026; grafik-api вече го подава като setup.season — тук е втората защита).
  var season = (snap && h.season) || setup.season || '', sl = (season === setup.season && setup.season_label) || season;
  /* Легендата — за ДВАТА сезона, както под графика в бланката (решение 05.11.2026): лятото и
     зимата поотделно (кодовете без сезон — и в двете), после отсъствията. */
  /* Код от другия сезон, ползван в месеца (изключение „⚠ извън сезона“ — Д4/Л за Монтана през зимата,
     02.12.2026), излиза и в списъка на сезона на месеца — ТРЗ го търси там. */
  var monthCh = String(season || '').charAt(0), usedCodes = {};
  rows.forEach(function(r){ (r.codes || []).forEach(function(c){ if(c) usedCodes[c] = 1; }); });
  var bySeason = function(ch){
    return (setup.codes || []).filter(function(c){
      var k = P.codes[c.code];
      return k && k.kind === 'work' && c.legend && (!c.seasons || !c.seasons.length || c.seasons.indexOf(ch) >= 0 || (ch === monthCh && !!usedCodes[c.code]));
    }).map(function(c){ return c.code + ' – ' + c.legend; });
  };
  /* Отсъствията (23.12.2026, ТРЗ): всички кодове от ВТР с kind = 'absence' и легенда, по sort_order — и неползваните
     в месеца, както в бланката. Код, който го няма в таблицата, не се измисля. */
  var absences = (setup.codes || []).filter(function(c){ return c.kind === 'absence' && c.legend; })
    .sort(function(a, b){ return (a.sort_order || 0) - (b.sort_order || 0); }).map(function(c){ return grOffCode(c.code) + ' – ' + c.legend; });
  var legend = [
    { title: GR_LEGEND_TITLE.Л, items: bySeason('Л') },
    { title: grLegendWinter(season), items: bySeason('З') },
    { title: '', items: absences }
  ];
  // Другите отсъствия от ВТР (Д, А, С — поправка на ТРЗ, 23.12.2026) — и те не са работен ден във формулата за човекодните.
  var absMore = (setup.codes || []).filter(function(c){ return c.kind === 'absence' && ['О', 'Б', 'Н', GrafikEngine.MATERNITY].indexOf(c.code) < 0; }).map(function(c){ return c.code; });
  fcodes = fcodes.filter(function(k){ return k.kind !== 'trip' || usedCodes[k.code]; });   // 30.12.2026: „К“ не излиза в официалния
  return { draft: draft, blocking: blocking, M: M, fcodes: fcodes, absMore: absMore, rows: rows, legend: legend,
    note: snap ? grOffNote(snap.rows || [], function(r){ return r.staff_id; }) : grOffNote(grCalc.rows, function(x){ return x.staff.id; }),
    header: { company: company.name || '', eik: company.eik || '', addr: company.addr || '', store: store.blank_name || '', approver: approver || '',
      compiledBy: snap ? (h.compiled_by || '') : '', monthText: GR_MONTHS[M.month - 1] + ' ' + M.year + ' г.', seasonLabel: sl, workDays: M.workDays, norm: M.norm,
      storeName: grStore, ym: grMonth } };
}
function grExportBlocked(m, what){
  var old = document.getElementById('gr-export-modal');
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-export-modal"><div class="modal"><h3>⛔ ' + escVal(what) + ' не може да се направи</h3>' +
    '<ul id="gr-export-issues" style="margin:6px 0 0 18px;font-size:13px;">' + m.blocking.map(function(t){ return '<li>' + escVal(t) + '</li>'; }).join('') + '</ul>' +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-export-modal\')">Затвори</button></div></div></div>');
}

/* Excel по образеца на ТРЗ. Без защита, без препратки към други листове; формулите са в
   реда на служителя; празните дни са наистина празни клетки. */
function grBuildTrzWorkbook(m, ExcelJS){
  var M = m.M, H = m.header, nd = M.days;
  var wb = new ExcelJS.Workbook();
  var ws = wb.addWorksheet(H.ym.slice(5, 7) + '.' + H.ym.slice(0, 4), {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { left: 0.25, right: 0.25, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 }, printTitlesRow: '5:11' }
  });
  var D0 = 3, DL = D0 + nd - 1, cDays = DL + 1, cHrs = DL + 2, cSig = DL + 3, cO = DL + 4, cB = DL + 5, cN = DL + 6, cTot = DL + 7;   // cTot — AO: общо вкл. О/Б/Н (по договора, 05.11.2026)
  var C = function(i){ return grColName(i); }, thin = { style: 'thin' }, box = { top: thin, left: thin, bottom: thin, right: thin };
  ws.columns = [{ width: 4 }, { width: 30 }, { width: 22 }].concat(Array.apply(null, Array(nd)).map(function(){ return { width: 5.6 }; }))
    .concat([{ width: 8 }, { width: 9 }, { width: 11 }, { width: 6 }, { width: 6 }, { width: 6 }, { width: 9 }]);
  var put = function(addr, v, st){ var c = ws.getCell(addr); c.value = v; if(st){ for(var k in st) c[k] = st[k]; } return c; };
  var bold = { font: { name: 'Arial', size: 9, bold: true } }, norm9 = { font: { name: 'Arial', size: 9 } };
  ws.mergeCells('A1:C2'); put('A1', 'Предприятие: ' + H.company + ', ЕИК ' + H.eik, { font: { name: 'Arial', size: 9, bold: true }, alignment: { wrapText: true, vertical: 'top' } });
  ws.mergeCells(C(D0) + '1:' + C(DL) + '2');
  put(C(D0) + '1', (m.draft ? 'ЧЕРНОВА — ' : '') + 'График за явяване на работа ' + H.workDays + ' раб.дни/ ' + H.norm + ' часа',
    { font: { name: 'Arial', size: 12, bold: true, color: { argb: m.draft ? 'FFDC2626' : 'FF000000' } }, alignment: { horizontal: 'center', vertical: 'middle' } });
  ws.mergeCells(C(cDays) + '1:' + C(cTot) + '4');
  put(C(cDays) + '1', 'Утвърдил: ' + H.approver, { font: { name: 'Arial', size: 9, bold: true }, alignment: { wrapText: true, vertical: 'top' } });
  ws.mergeCells('A3:C3'); put('A3', 'Адрес: ' + H.addr, norm9);
  ws.mergeCells('A4:C4'); put('A4', 'Обект: ' + H.store, bold);
  ws.mergeCells(C(D0) + '4:' + C(DL) + '4');
  put(C(D0) + '4', 'за месец ' + H.monthText + ' · ' + H.seasonLabel, { font: { name: 'Arial', size: 10, bold: true }, alignment: { horizontal: 'center' } });
  var hd = { font: { name: 'Arial', size: 8, bold: true }, alignment: { wrapText: true, horizontal: 'center', vertical: 'middle' },
    fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: GR_FILL.head } }, border: box };
  [['A', '№'], ['B', 'Трите имена по документ за самоличност'], ['C', 'Длъжност']].forEach(function(x){ ws.mergeCells(x[0] + '5:' + x[0] + '11'); put(x[0] + '5', x[1], hd); });
  ws.mergeCells(C(D0) + '5:' + C(DL) + '5'); put(C(D0) + '5', '', hd);
  ws.mergeCells(C(D0) + '6:' + C(DL) + '6'); put(C(D0) + '6', 'Дни на месеца', hd);
  ws.mergeCells(C(cDays) + '5:' + C(cHrs) + '6'); put(C(cDays) + '5', 'Явявания на работа', hd);
  ws.mergeCells(C(cDays) + '7:' + C(cDays) + '11'); put(C(cDays) + '7', 'всичко човекодни', hd);
  ws.mergeCells(C(cHrs) + '7:' + C(cHrs) + '11'); put(C(cHrs) + '7', 'всичко човекочасове', hd);
  ws.mergeCells(C(cSig) + '5:' + C(cSig) + '11'); put(C(cSig) + '5', 'ПОДПИС', hd);
  [[cO, 'отпуск (О) дни'], [cB, 'болничен (Б) дни'], [cN, 'неплатен (Н) дни'], [cTot, 'общо часове вкл. отсъствия (по договора)']].forEach(function(x){ ws.mergeCells(C(x[0]) + '5:' + C(x[0]) + '11'); put(C(x[0]) + '5', x[1], hd); });
  for(var d = 0; d < nd; d++){
    var col = C(D0 + d), w = M.dow[d], dayFill = M.holiday[d] ? GR_FILL.holiday : (w >= 6 ? GR_FILL.weekend : GR_FILL.head);
    var dh = { font: { name: 'Arial', size: 8, bold: true }, alignment: { horizontal: 'center', vertical: 'middle' }, border: box,
      fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: dayFill } } };
    ws.mergeCells(col + '7:' + col + '9'); put(col + '7', '', dh);
    put(col + '10', GR_DOW1[w], dh);
    put(col + '11', d + 1, dh);
  }
  var r0 = 12, rng;
  m.rows.forEach(function(r, i){
    var row = r0 + i, ex = row;
    rng = C(D0) + ex + ':' + C(DL) + ex;
    var base = { font: { name: 'Arial', size: 9 }, border: box, alignment: { vertical: 'middle' } };
    if(r.off) base.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GR_FILL.offRow } };
    put('A' + row, i + 1, base);
    var nc = put('B' + row, r.name, base); if(r.off) nc.note = r.off; else if(r.under) nc.note = r.under;   // 16.12.2026: под нормата по разрешение — бележка, без цвят
    put('C' + row, r.title, { font: { name: 'Arial', size: 8 }, border: box, alignment: { vertical: 'middle', wrapText: true }, fill: base.fill });
    for(var d = 0; d < nd; d++){
      var c = ws.getCell(C(D0 + d) + row), code = r.codes[d] || '', meta = r.cell[d + 1], w = M.dow[d];
      if(code) c.value = code;                       // празен ден — наистина празна клетка
      c.font = { name: 'Arial', size: 8 }; c.alignment = { horizontal: 'center', vertical: 'middle' }; c.border = box;
      var f = meta ? meta.fill : (M.holiday[d] ? GR_FILL.holiday : (w >= 6 ? GR_FILL.weekend : null));
      if(f) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: f } };
      if(meta && meta.note) c.note = meta.note;
    }
    // „К“ при договор под 8 ч. — с часовете по договора (17.12.2026, както GrafikEngine.codeHours)
    var hrsF = m.fcodes.map(function(k){ return 'COUNTIF(' + rng + ',"' + k.code + '")*' + (k.kind === 'trip' && r.hpd < 8 ? r.hpd : k.hours); }).join('+') || '0';
    var num = { font: { name: 'Arial', size: 9 }, border: box, alignment: { horizontal: 'center', vertical: 'middle' } };
    put(C(cDays) + row, { formula: 'COUNTIFS(' + rng + ',"?*",' + rng + ',"<>О",' + rng + ',"<>Б",' + rng + ',"<>Н",' + rng + ',"<>' + grOffCode(GrafikEngine.MATERNITY) + '"' + m.absMore.map(function(c){ return ',' + rng + ',"<>' + c + '"'; }).join('') + ')', result: r.days }, num);
    put(C(cHrs) + row, { formula: hrsF, result: r.hours }, num);
    put(C(cSig) + row, null, num);
    put(C(cO) + row, { formula: 'COUNTIF(' + rng + ',"О")', result: r.o }, num);
    put(C(cB) + row, { formula: 'COUNTIF(' + rng + ',"Б")', result: r.b }, num);
    put(C(cN) + row, { formula: 'COUNTIF(' + rng + ',"Н")', result: r.n }, num);
    put(C(cTot) + row, { formula: C(cHrs) + row + '+' + r.hpd + '*' + (r.absReg || 0), result: r.total }, num);   // О/Б/Н само в обикновен делник (10.12.2026)
  });
  var last = r0 + m.rows.length - 1, tr = last + 1, sum = function(col, key){
    var tot = m.rows.reduce(function(s, r){ return s + r[key]; }, 0);
    return { formula: m.rows.length ? 'SUM(' + col + r0 + ':' + col + last + ')' : '0', result: tot };
  };
  var tot = { font: { name: 'Arial', size: 9, bold: true }, border: box, alignment: { horizontal: 'center', vertical: 'middle' } };
  ws.mergeCells('A' + tr + ':' + C(DL) + tr); put('A' + tr, 'ВСИЧКО за обекта:', { font: { name: 'Arial', size: 9, bold: true }, border: box, alignment: { horizontal: 'right' } });
  put(C(cDays) + tr, sum(C(cDays), 'days'), tot); put(C(cHrs) + tr, sum(C(cHrs), 'hours'), tot); put(C(cSig) + tr, null, tot);
  put(C(cO) + tr, sum(C(cO), 'o'), tot); put(C(cB) + tr, sum(C(cB), 'b'), tot); put(C(cN) + tr, sum(C(cN), 'n'), tot); put(C(cTot) + tr, sum(C(cTot), 'total'), tot);
  if(m.note) put('A' + (tr + 1), m.note, norm9);   // Д2: „N служител е официално в …“ — между сбора и легендата
  /* Легендата — двата сезона, както в бланката (A82 лято, A94 зима, после отсъствията). */
  var lr = tr + 1;
  m.legend.forEach(function(g){
    lr++;
    if(g.title) put('A' + lr++, g.title, bold);
    g.items.forEach(function(t){ put('A' + lr++, t, norm9); });
  });
  put('A' + (lr + 1), 'Графиците се изготвят с междудневна почивка – не по-малко от 12 часа и междуседмична почивка – не по-малко от 36 часа.', norm9);
  return wb;
}
function grTrzFileName(m){
  var s = String(m.header.storeName || '').replace(/[\\/:*?"<>|\s]+/g, '_');
  return 'График_' + s + '_' + m.header.ym + (m.draft ? '_ЧЕРНОВА' : '') + '.xlsx';
}
function grExportTrz(){
  var m = grExportModel();
  if(!m) return;
  if(m.blocking.length){ grExportBlocked(m, 'Файлът за ТРЗ'); return; }
  return grWithExcelJS().then(function(X){
    var wb = grBuildTrzWorkbook(m, X);
    return wb.xlsx.writeBuffer().then(function(buf){
      grDownload(buf, grTrzFileName(m));
      grLogOut('export_trz');
      toast('📥 ' + grTrzFileName(m));
    });
  }).catch(function(e){ toast('Файлът не се направи: ' + (e && e.message ? e.message : e), '#dc2626'); });
}

/* Печат — в #mod-print (правило 12: глобалните правила за таблиците важат и тук, затова
   white-space, рамката на последния ред и box-sizing са зададени изрично). Ширините са в
   мм и се събират в 277 мм (A4 хоризонтално с 10 мм полета) при 31 дни. */
function grPrintCss(){
  return '@page{size:A4 landscape;margin:8mm 10mm;}' +
    '#grp-wrap{font-family:Arial,sans-serif;color:#000;}' +
    '.grp-head{display:flex;justify-content:space-between;gap:8mm;font-size:9px;margin-bottom:1.5mm;}' +
    '.grp-title{text-align:center;font-size:13px;font-weight:700;margin:1mm 0;}' +
    '.grp-tbl{width:277mm;border-collapse:collapse;table-layout:fixed;font-size:7px;}' +
    '.grp-tbl th,.grp-tbl td{box-sizing:border-box;border:1px solid #333;padding:0.15mm 0.2mm;white-space:normal;word-wrap:break-word;text-align:center;vertical-align:middle;overflow:hidden;}' +
    '.grp-tbl tr:last-child td{border-bottom:1px solid #333;}' +
    '.grp-tbl th{background:#f1f5f9;font-weight:700;}' +
    '.grp-tbl td.grp-name{text-align:left;}' +
    '.grp-we{background:#e2e8f0;}.grp-hol{background:#fecaca;}.grp-trip{background:#fed7aa;}.grp-fix{background:#ccfbf1;font-style:italic;}.grp-bad{background:#fca5a5;font-weight:700;}' +
    '.grp-off td{background:#fee2e2;}.grp-off-note{display:block;color:#b91c1c;font-size:6px;}.grp-under-note{display:block;color:#0369a1;font-size:6px;}' +
    /* Подписи + ВТР + легенда — един блок, който не се къса: Кърджали 11.2026 (41 реда) се
       събира на 1 лист (измерено — PDF от Edge); при повече редове блокът отива цял на втория. */
    '#grp-foot{break-inside:avoid;page-break-inside:avoid;}' +
    '.grp-sign{display:flex;justify-content:space-between;gap:10mm;margin-top:3mm;font-size:9px;}' +
    '.grp-legend{columns:3;column-gap:6mm;font-size:6.5px;line-height:1.2;margin-top:1.5mm;}' +
    '.grp-leg-title{font-weight:700;break-after:avoid;page-break-after:avoid;}' +
    '@media print{#grp-page{padding:0 !important;}}' +
    '.grp-draft{position:fixed;top:35%;left:18%;font-size:96px;font-weight:700;color:rgba(220,38,38,.16);transform:rotate(-22deg);pointer-events:none;z-index:5;}' +
    '@media print{.grp-tbl tr{page-break-inside:avoid;}}';
}
function grPrintGrafik(){
  var m = grExportModel();
  if(!m) return;
  if(m.blocking.length){ grExportBlocked(m, 'Печатът'); return; }
  var wrap = document.getElementById('mod-print');
  if(!wrap) return;
  var M = m.M, H = m.header, nd = M.days;
  var cols = '<col style="width:5mm;"><col style="width:38mm;"><col style="width:24mm;">' + Array.apply(null, Array(nd)).map(function(){ return '<col style="width:5mm;">'; }).join('') +
    '<col style="width:7mm;"><col style="width:8mm;"><col style="width:17mm;"><col style="width:5mm;"><col style="width:5mm;"><col style="width:5mm;"><col style="width:8mm;">';   // ПОДПИС между часовете и О — както AI–AO в бланката
  var head = '<tr><th rowspan="2">№</th><th rowspan="2">Трите имена</th><th rowspan="2">Длъжност</th>';
  for(var d = 0; d < nd; d++) head += '<th class="' + (M.holiday[d] ? 'grp-hol' : M.dow[d] >= 6 ? 'grp-we' : '') + '">' + (d + 1) + '</th>';
  head += '<th rowspan="2">чов.<br>дни</th><th rowspan="2">чов.<br>часове</th><th rowspan="2">Запознат / подпис</th><th rowspan="2">О</th><th rowspan="2">Б</th><th rowspan="2">Н</th><th rowspan="2">общо ч. вкл. отсъствия</th></tr><tr>';
  for(d = 0; d < nd; d++) head += '<th class="' + (M.holiday[d] ? 'grp-hol' : M.dow[d] >= 6 ? 'grp-we' : '') + '">' + GR_DOW1[M.dow[d]] + '</th>';
  head += '</tr>';
  var body = m.rows.map(function(r, i){
    var h = '<tr class="grp-row' + (r.off ? ' grp-off' : '') + '"><td>' + (i + 1) + '</td><td class="grp-name">' + escVal(r.name) +
      (r.off ? '<span class="grp-off-note">' + escVal(r.off) + '</span>' : r.under ? '<span class="grp-under-note">' + escVal(r.under) + '</span>' : '') + '</td><td>' + escVal(r.title) + '</td>';
    for(var d = 0; d < nd; d++){
      var meta = r.cell[d + 1], cls = meta ? (meta.drop ? 'grp-hol' : meta.fill === GR_FILL.trip ? 'grp-trip' : meta.fill === GR_FIX_XL ? 'grp-fix' : 'grp-bad') : (M.holiday[d] ? 'grp-hol' : M.dow[d] >= 6 ? 'grp-we' : '');
      h += '<td class="' + cls + '"' + (meta && meta.note ? ' title="' + escAttrVal(meta.note) + '"' : '') + '>' + escVal(r.codes[d] || (meta && meta.text) || '') + '</td>';
    }
    return h + '<td>' + r.days + '</td><td>' + grHrsTxt(r.hours) + '</td><td></td><td>' + r.o + '</td><td>' + r.b + '</td><td>' + r.n + '</td><td>' + grHrsTxt(r.total) + '</td></tr>';
  }).join('');
  var tot = function(k){ return m.rows.reduce(function(s, r){ return s + r[k]; }, 0); };
  body += '<tr class="grp-total"><td colspan="' + (3 + nd) + '" style="text-align:right;font-weight:700;">ВСИЧКО за обекта:</td><td>' + tot('days') + '</td><td>' + grHrsTxt(tot('hours')) +
    '</td><td></td><td>' + tot('o') + '</td><td>' + tot('b') + '</td><td>' + tot('n') + '</td><td>' + grHrsTxt(tot('total')) + '</td></tr>';
  wrap.innerHTML = '<style>' + grPrintCss() + '</style>' +
    '<div id="grp-page" style="padding:12px 12px 30px;">' +
      '<div class="no-print" style="display:flex;gap:8px;align-items:center;margin-bottom:10px;">' +
        '<b style="font-size:16px;">🖨 График за явяване на работа</b><span style="flex:1"></span>' +
        '<button onclick="window.print()" style="border:none;border-radius:8px;padding:8px 16px;background:#16a34a;color:#fff;font-size:13px;font-weight:600;cursor:pointer;">🖨 Принтирай / Запази PDF</button>' +
        '<button onclick="showModule(\'grafik\')" style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 14px;background:#fff;font-size:13px;cursor:pointer;">← Назад</button>' +
      '</div>' +
      '<div id="grp-wrap">' + (m.draft ? '<div class="grp-draft" id="grp-draft">ЧЕРНОВА</div>' : '') +
        '<div class="grp-head"><div>Предприятие: <b>' + escVal(H.company) + '</b>, ЕИК ' + escVal(H.eik) + '<br>Адрес: ' + escVal(H.addr) + '<br>Обект: <b>' + escVal(H.store) + '</b></div>' +
          '<div style="text-align:right;">Утвърдил: ' + escVal(H.approver) + '<br>подпис и печат: ………………</div></div>' +
        '<div class="grp-title" id="grp-title">' + (m.draft ? 'ЧЕРНОВА — ' : '') + 'ГРАФИК ЗА ЯВЯВАНЕ НА РАБОТА</div>' +
        '<div style="text-align:center;font-size:10px;margin-bottom:2mm;">за месец ' + escVal(H.monthText) + ' · ' + escVal(H.seasonLabel) + ' · ' + H.workDays + ' раб. дни · ' + H.norm + ' часа</div>' +
        '<table class="grp-tbl" id="grp-tbl"><colgroup>' + cols + '</colgroup><thead>' + head + '</thead><tbody>' + body + '</tbody></table>' +
        (m.note ? '<div id="grp-official-note" style="font-size:8px;margin-top:1mm;">' + escVal(m.note) + '</div>' : '') +
        '<div id="grp-foot">' +
          '<div class="grp-sign"><div id="grp-made">Изготвил: ' + (H.compiledBy ? escVal(H.compiledBy) + ' ' : '') + '………………………… (ръководител обект)</div>' +
            '<div id="grp-appr">Утвърдил: ' + escVal(H.approver) + ' ………………………… (управител)</div></div>' +
          '<div style="font-size:7px;margin-top:1mm;">ВТР, чл. 19, ал. 4. Графиците се изготвят с междудневна почивка – не по-малко от 12 часа и междуседмична почивка – не по-малко от 36 часа.</div>' +
          '<div class="grp-legend" id="grp-legend">' + m.legend.map(function(g){
            return (g.title ? '<div class="grp-leg-title">' + escVal(g.title) + '</div>' : '') + g.items.map(function(t){ return '<div>' + escVal(t) + '</div>'; }).join('');
          }).join('') + '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  grLogOut('print_grafik');
  showModule('print');
}

/* ─── Печат на РАБОТНИЯ график (22.12.2026, сесия grafik-pechat-raboten) ───────────
   „🖨 Печат“ печата това, което се гледа: работният изглед — буквите, официалният — grPrintGrafik (без промяна).
   Работният не е за ТРЗ: печата се и чернова, и с проблеми (grExportModel / blocking не се викат). */
function grPrintView(){ return grOfficialOn() ? grPrintGrafik() : grPrintWork(); }
/* Стойността на клетката — като `shown` в grRowHtml за работния изглед (отсъствие и реални часове от „Промени“,
   „Майч“, иначе буквата). Тестът ги сверява клетка по клетка с мрежата. */
function grWorkCellTxt(x, d, chMap){
  var L = ((grRows[x.staff.id] || {}).letters || [])[d] || '', dev = chMap[x.staff.id + '|' + (d + 1)];
  if(dev && GR_PER_KINDS.indexOf(dev.actual) >= 0) return grChAbsLetter(dev.actual);
  if(dev && GrafikEngine.isHours(dev.actual)) return dev.actual;
  if(grWorkCode(x, d) === GrafikEngine.MATERNITY) return L || GrafikEngine.MATERNITY;
  // Заключен код без буква: 🔒, както на екрана, а не празно (почивка).
  return L || (((grRows[x.staff.id] || {}).locked || {})[d + 1] ? '🔒' : '');
}
/* Мащаб на работния печат (решение на Тенчо 22.12.2026): височината на реда и шрифтът се смятат от броя редове
   (хора + заглавия на сектори), за да запълни таблицата листа. 194 мм = A4 хоризонтално без полетата (8 мм);
   10,6 мм — заглавието и редът под него; 1 мм резерва. Височините са вързани с grPrintWorkCss (line-height 1.1, padding 0.1 мм). */
var GRW_PAGE = 194, GRW_TOP = 10.6, GRW_SPARE = 1, GRW_W = 277, GRW_NAME_MAX = 60, GRW_SEC_MAX = 20, GRW_ROW_MAX = 12, GRW_PAD = 0.7;
var GRW_CELL_PT = [8, 12], GRW_NAME_PT = [9, 12], GRW_PT_MM = 25.4 / 72;
function grPrintWorkRowMm(pt){ return pt * GRW_PT_MM * 1.1 + 0.5; }
function grPrintWorkFit(rows, noteMm){
  var free = GRW_PAGE - GRW_TOP - GRW_SPARE - (noteMm || 0), h = free / (rows + 2), min = grPrintWorkRowMm(GRW_NAME_PT[0]);   // + 2 — заглавните редове
  var multi = h < min;
  if(multi) h = min;
  var name = Math.max(GRW_NAME_PT[0], Math.min(GRW_NAME_PT[1], (h - 0.5) / (GRW_PT_MM * 1.1)));
  var cell = GRW_CELL_PT[0] + (name - GRW_NAME_PT[0]) * (GRW_CELL_PT[1] - GRW_CELL_PT[0]) / (GRW_NAME_PT[1] - GRW_NAME_PT[0]);
  return { cell: Math.floor(cell * 10 + 0.001) / 10, name: Math.floor(name * 10 + 0.001) / 10, row: Math.floor(Math.min(h, GRW_ROW_MAX) * 100) / 100, multi: multi };
}
/* Ширина на текст в мм при Arial (jsdom и порталът не мерят лейаут) — ширините на буквите в хилядни от шрифта, + 2 % резерва. */
var GRW_EM = {};
('А667 Б656 В667 Г542 Д677 Е667 Ж923 З604 И719 Й719 К583 Л656 М833 Н722 О778 П719 Р667 С722 Т611 У635 Ф760 Х667 Ц740 Ч667 Ш917 Щ938 Ъ792 Ь656 Ю1010 Я722 ' +
 'а556 б573 в531 г365 д583 е556 ж669 з458 и559 й559 к438 л583 м688 н552 о556 п542 р556 с500 т458 у500 ф823 х500 ц573 ч521 ш802 щ823 ъ625 ь521 ю750 я542 ' +
 '.278 ,278 :278 -333 (333 )333 /278 +584').split(' ').forEach(function(p){ GRW_EM[p.charAt(0)] = +p.slice(1); });
function grTxtMm(t, pt){
  var em = 0;
  String(t).split('').forEach(function(c){ em += GRW_EM[c] || (c === ' ' ? 278 : /[\uD800-\uDFFF]/.test(c) ? 700 : /[0-9]/.test(c) ? 556 : c !== c.toLowerCase() ? 760 : 600); });
  return em * 1.02 / 1000 * pt * GRW_PT_MM;
}
/* Ширините и ЕДИН шрифт за цялата таблица (решение на Тенчо 23.12.2026): най-едрият, не над височината (fit), при който
   най-дългата стойност в месеца се събира в деня. Шрифтът на имената върви с него (9–12 pt), колоната им е точно
   колкото най-дългото — останалото е за дните. t: { names(pt), secs (null — по сектори), cells, n, days }. */
function grPrintWorkWidths(fit, t){
  var need = function(list, pt){ return list.reduce(function(m, x){ return Math.max(m, grTxtMm(x, pt)); }, 0) + GRW_PAD; };
  var ratio = (GRW_NAME_PT[1] - GRW_NAME_PT[0]) / (GRW_CELL_PT[1] - GRW_CELL_PT[0]);
  for(var p = Math.round(fit.cell * 10); ; p--){
    var cell = p / 10, name = Math.min(fit.name, Math.floor((GRW_NAME_PT[0] + (cell - GRW_CELL_PT[0]) * ratio) * 10 + 0.001) / 10), names = t.names(name);
    var nameW = need(names, name), fixed = [Math.max(5, need([String(t.n)], cell)), Math.max(20, Math.min(GRW_NAME_MAX, nameW))];
    if(t.secs) fixed.push(Math.max(12, Math.min(GRW_SEC_MAX, need(t.secs, cell))));
    var day = (GRW_W - fixed.reduce(function(a, b){ return a + b; }, 0)) / t.days;
    if(p <= GRW_CELL_PT[0] * 10 || (nameW <= GRW_NAME_MAX && need(t.cells, cell) <= day)) return { cell: cell, name: name, names: names, fixed: fixed, day: day };
  }
}
/* И при долната граница не се ли събира („Майч“) — по-тясно между буквите, шрифтът е същият. */
function grPrintWorkTight(t, pt, mm){
  var w = grTxtMm(t, pt);
  return w <= mm ? '' : ' style="letter-spacing:' + (Math.floor((mm - w) / String(t).length * 1000) / 1000) + 'mm;"';
}
function grPrintStatusTxt(){
  var m = grData.month_row || {}, by = function(n, at){ return (n ? ' от ' + n : '') + (at ? ' · ' + fmtDate(String(at).slice(0, 10)) : ''); };
  if(grData.status === 'approved') return 'одобрен' + by(m.approved_by_name, m.approved_at) + (grCorr() ? ' · корекция от ' + grCorrDay(grCorr().from) + ' — още не е записана' : grCorrSaved().length ? ' · коригиран · ' + fmtDate(String(grCorrSaved().slice(-1)[0].approved_at).slice(0, 10)) : '');
  if(grData.status === 'approved_regional') return 'одобрен от регионалния' + (m.regional_approved_by_name ? ' (' + m.regional_approved_by_name + ')' : '') + by('', m.regional_approved_at);
  if(grData.status === 'submitted') return 'подаден' + by(m.submitted_by_name, m.submitted_at);
  return 'чернова';
}
/* Правило 12: както grPrintCss — white-space, последната рамка и box-sizing са изрично; ширините се събират в 277 мм. */
function grPrintWorkCss(){
  return '@page{size:A4 landscape;margin:8mm 10mm;}' +
    '#grw-wrap{font-family:Arial,sans-serif;color:#000;width:277mm;}' +
    '.grw-title{text-align:center;font-size:14px;line-height:1.2;font-weight:700;margin:0 0 1mm;}' +
    '.grw-sub{text-align:center;font-size:10px;line-height:1.2;margin-bottom:2mm;}' +
    '.grw-tbl{width:277mm;border-collapse:collapse;table-layout:fixed;font-size:var(--grw-cell);line-height:1.1;}' +
    '.grw-tbl thead{display:table-header-group;}' +
    '.grw-tbl th,.grw-tbl td{box-sizing:border-box;height:var(--grw-row);border:1px solid #333;padding:0.1mm 0.2mm;white-space:normal;word-wrap:break-word;text-align:center;vertical-align:middle;overflow:hidden;}' +
    '.grw-tbl tr:last-child td{border-bottom:1px solid #333;}' +
    '.grw-tbl th{background:#f1f5f9;color:#000;font-size:var(--grw-cell);line-height:1.1;font-weight:700;}' +
    '.grw-tbl td.grw-name{text-align:left;font-size:var(--grw-name);}' +
    '.grw-tbl td.grw-secname{white-space:nowrap;font-size:var(--grw-cell);text-overflow:ellipsis;}' +
    '.grw-tbl tr.grw-sec td{text-align:left;font-weight:700;background:#e5e7eb;}' +
    '.grw-tbl .grw-we{background:#e2e8f0;}.grw-tbl .grw-hol{background:#fecaca;}.grw-tbl .grw-out{background:#d9d9d9;}.grw-tbl .grw-mat{background:#e5e7eb;}.grw-tbl td.grw-leaving{background:#bdd7ee;}' +
    '#grw-mat{font-size:9px;line-height:1.2;margin-top:2mm;}' +
    '@media print{html,body{background:#fff !important;}#grw-page{padding:0 !important;}#grw-wrap,.grw-tbl{-webkit-print-color-adjust:exact;print-color-adjust:exact;}.grw-tbl tr{page-break-inside:avoid;}.grw-tbl tr.grw-sec{page-break-after:avoid;break-after:avoid;}}';
}
function grPrintWork(){
  if(!grData || !grCalc) return;
  if(!grCommitEdit()) return;                               // непозната стойност в отворената клетка — съобщението е от там
  var wrap = document.getElementById('mod-print');
  if(!wrap) return;
  if(!grCalc.rows.length){ toast('Няма служители в графика за месеца.', '#dc2626'); return; }
  var M = grCalc.month, nd = M.days, setup = grData.setup || {}, chMap = grChMap(), grp = grGroupMode() === 'sector';
  /* Редът на екрана — всички хора, и от сгънатите сектори (сгъването е само на екрана). */
  var order = grOrderAll, dc = function(d){ return M.holiday[d] ? 'grw-hol' : M.dow[d] >= 6 ? 'grw-we' : ''; };
  var mat = grCalc.rows.filter(grMatFull), matTxt = mat.length ? 'В майчинство (' + mat.length + '): ' + mat.map(function(x){ return x.staff.short_name || x.staff.full_name || ''; }).join(', ') : '';
  var secN = 0, last = null;
  if(grp) order.forEach(function(ci){ var k = grGroupKey(grCalc.rows[ci]); if(k !== last){ secN++; last = k; } });
  var fit = grPrintWorkFit(order.length + secN, matTxt ? 2 + 2.9 * Math.ceil(grTxtMm(matTxt, 6.75) / GRW_W) : 0);   // 9px = 6,75pt
  /* Името — на един ред: не се ли събира в GRW_NAME_MAX, остават първото и последното. */
  var namesAt = function(pt){ return order.map(function(ci){
    var x = grCalc.rows[ci], s = x.staff, two = grPairSecond(x), hpd = +s.hours_per_day || 8, n = String(s.short_name || s.full_name || '').trim();
    var tag = two ? ' (' + grHrsTxt(hpd) + '+' + grHrsTxt(+two.staff.hours_per_day) + ' ч.)' : hpd !== 8 ? ' (' + grHrsTxt(hpd) + ' ч.)' : '', w = n.split(/\s+/);
    if(w.length > 2 && grTxtMm(n + tag, pt) + GRW_PAD > GRW_NAME_MAX) n = w[0] + ' ' + w[w.length - 1];
    return n + tag;
  }); };
  var secOf = function(s){ return s.sector_id ? grSector(s) : ''; }, cells = [String(nd)];   // и числото на деня в заглавието
  order.forEach(function(ci){ for(var d = 0; d < nd; d++) cells.push(grWorkCellTxt(grCalc.rows[ci], d, chMap)); });
  var W = grPrintWorkWidths(fit, { names: namesAt, secs: grp ? null : order.map(function(ci){ return secOf(grCalc.rows[ci].staff); }).concat('Сектор'), cells: cells, n: order.length, days: nd });
  var names = W.names, fixed = W.fixed, dayW = W.day;
  var col = function(w){ return '<col style="width:' + (Math.round(w * 1000) / 1000) + 'mm;">'; };
  var cols = fixed.map(col).join('') + new Array(nd + 1).join(col(dayW));
  var head = '<tr><th rowspan="2">№</th><th rowspan="2">Служител</th>' + (grp ? '' : '<th rowspan="2">Сектор</th>'), d;
  for(d = 0; d < nd; d++) head += '<th class="' + dc(d) + '">' + (d + 1) + '</th>';
  head += '</tr><tr>';
  for(d = 0; d < nd; d++) head += '<th class="' + dc(d) + '">' + GR_DOW1[M.dow[d]] + '</th>';
  head += '</tr>';
  var prev = null, body = order.map(function(ci, i){
    var x = grCalc.rows[ci], s = x.staff, h = '';
    if(grp){
      var sk = grGroupKey(x);
      if(sk !== prev){ h += '<tr class="grw-sec"><td colspan="' + (fixed.length + nd) + '">' + escVal(sk) + '</td></tr>'; prev = sk; }
    }
    var leaving = s.left_on && s.left_on >= M.start && s.left_on <= M.end;
    h += '<tr class="grw-row"><td>' + (i + 1) + '</td><td class="grw-name' + (leaving ? ' grw-leaving' : '') + '">' + escVal(names[i]) + '</td>' +
      (grp ? '' : '<td class="grw-secname">' + escVal(secOf(s)) + '</td>');
    for(var d = 0; d < nd; d++){
      var out = (s.hired_on && M.dates[d] < s.hired_on) || (s.left_on && M.dates[d] > s.left_on), t = grWorkCellTxt(x, d, chMap);
      h += '<td class="' + (grWorkCode(x, d) === GrafikEngine.MATERNITY ? 'grw-mat' : out ? 'grw-out' : dc(d)) + '"' + grPrintWorkTight(t, W.cell, dayW - GRW_PAD) + '>' + escVal(t) + '</td>';
    }
    return h + '</tr>';
  }).join('');
  var season = grSeasonLabel(setup);
  if(setup.season && setup.season !== season) season += ' (' + setup.season + ')';
  wrap.innerHTML = '<style>' + grPrintWorkCss() + '</style>' +
    '<div id="grw-page" style="padding:12px 12px 30px;">' +
      '<div class="no-print" style="display:flex;gap:8px;align-items:center;margin-bottom:10px;">' +
        '<b style="font-size:16px;">🖨 Работен график</b><span style="flex:1"></span>' +
        '<button onclick="window.print()" style="border:none;border-radius:8px;padding:8px 16px;background:#16a34a;color:#fff;font-size:13px;font-weight:600;cursor:pointer;">🖨 Принтирай / Запази PDF</button>' +
        '<button onclick="showModule(\'grafik\')" style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 14px;background:#fff;font-size:13px;cursor:pointer;">← Назад</button>' +
      '</div>' +
      '<div id="grw-wrap">' +
        '<div class="grw-title" id="grw-title">Работен график — не е за ТРЗ</div>' +
        '<div class="grw-sub" id="grw-sub">Обект: <b>' + escVal(grStore) + '</b> · ' + escVal(grMonthLabel(grMonth)) + ' · режим: ' + escVal(season) + ' · статус: <b>' + escVal(grPrintStatusTxt()) + '</b></div>' +
        '<table class="grw-tbl' + (fit.multi ? ' grw-multi' : '') + '" id="grw-tbl" style="--grw-cell:' + W.cell + 'pt;--grw-name:' + W.name + 'pt;--grw-row:' + fit.row + 'mm;"><colgroup>' + cols + '</colgroup><thead>' + head + '</thead><tbody>' + body + '</tbody></table>' +
        (matTxt ? '<div id="grw-mat">' + escVal(matTxt) + '</div>' : '') +
      '</div>' +
    '</div>';
  grLogOut('print_grafik');
  showModule('print');
}

/* ─── „🕐 Смени и букви“ (т.4, решение на Тенчо 02.12.2026, модел А) ─────────────────
   Буквите на мрежата (ЛД, ЗД, П, В, М…) → официалният код на ТРЗ, вътрешните часове и от–до, участие в
   изравняването и в подсказката 💡 — общо за фирмата и по магазин (магазинният ред бие общия). Пишат admin и
   ТРЗ, регионалният и „преглед“ само гледат. Всичко през grafik-api (shifts_get / letter_save / letter_delete /
   code_save); проверките (часове ≤ кода, код в сезона си) са там — тук са само за по-бърз отговор.
   Подадените графици не се променят — снимката им пази кодовете; новата стойност важи при следващото
   отваряне на чернова. */
var grShifts = null;           // shifts_get: { vtrs, codes, letters, stores, can_edit }
var grShiftsScope = '';        // '' — общо; име — магазин
var GR_DAY_KINDS = ['Л', 'З1', 'З2', 'Н'];
var GR_DK_LABEL = { 'Л': 'Лято', 'З1': 'Зима 1', 'З2': 'Зима 2', 'Н': 'Неделя' };
var GR_CODE_KIND = { work: 'работа', absence: 'отсъствие', trip: 'командировка' };
function grCanShifts(){ return !!grMe && (grMe.kind === 'admin' || grMe.kind === 'trz' || grMe.kind === 'regional' || grMe.kind === 'view'); }
function grShiftsShow(seq){
  seq = seq || ++grLoadSeq;
  var el = document.getElementById('mod-grafik');
  if(el) el.innerHTML = grTitle() + grToolbar() + '<div class="card" style="color:#94a3b8;">⏳ Зареждане...</div>';
  return Promise.all([grApi('shifts_get', {}), grRegimeLoad()]).then(function(all){
    var res = all[0];
    if(seq !== grLoadSeq) return;
    if(!res.ok){ if(el) el.innerHTML = grTitle() + grToolbar() + '<div class="card" id="gr-shifts-error" style="color:#dc2626;">' + escVal(grErrText(res)) + '</div>'; return; }
    grShifts = res.data;
    if(grShiftsScope && (grShifts.stores || []).indexOf(grShiftsScope) < 0) grShiftsScope = '';
    grRender();
  });
}
function grShTime(t){ return t ? String(t).slice(0, 5) : ''; }
function grShNum(n){ return n === null || n === undefined || n === '' ? '' : String(+n).replace('.', ','); }
function grShToday(){ return today(); }
function grShValid(r, at){ return (!r.valid_from || r.valid_from <= at) && (!r.valid_to || r.valid_to >= at); }
function grShCode(vtr, code, at){
  return ((grShifts && grShifts.codes) || []).filter(function(c){ return c.vtr_id === vtr && c.code === code && grShValid(c, at || grShToday()); })[0] || null;
}
function grShCodeText(c){
  if(!c) return '';
  return c.kind === 'work' ? grShNum(c.hours) + ' ч.' + (c.start_time ? ' · ' + grShTime(c.start_time) + '–' + grShTime(c.end_time) : '') : (GR_CODE_KIND[c.kind] || c.kind);
}
/* Подразбирането от grafik-engine.js (когато редът е без стойност) — за да се вижда какво важи.
   Празните map / byHpd (17.12.2026): от 1d4adc1a internalHours чете E.lettersFor(P, hpd) → без тях ред с
   hours_per_day ≠ 8 чупеше таба („Cannot read … '4'“). Празни → същите константи като преди. */
function grShDefHours(r){
  var x = GrafikEngine.internalHours({ season: r.day_kind === 'Н' ? 'З2' : r.day_kind, map: {}, byHpd: {} }, r.letter, r.hours_per_day ? +r.hours_per_day : 8, r.day_kind === 'Н' ? 7 : 1);
  return x || x === 0 ? x : null;
}
/* Кодът е за друг сезон от вида ден (неделя — без сезон) — както offSeason в grafik-api. Такъв ред има само
   като изключение за магазин (admin, с причина; решение на Тенчо 02.12.2026 — Монтана до 20:00 и зимата). */
function grShOffSeason(dk, c){ return !!(c && c.seasons && c.seasons.length && dk !== 'Н' && c.seasons.indexOf(String(dk || '').charAt(0)) < 0); }
function grShOsAllowed(store){ return !!(store && grMe && grMe.can_admin); }
function grShDefFlex(r){ return r.day_kind !== 'Н' && (r.letter === 'ЛД' || r.letter === 'ЗД') && !r.hours_per_day; }
function grShDefHint(r){ return GrafikEngine.HINT_LETTERS.indexOf(r.letter) >= 0; }
function grShKey(r){ return r.vtr_id + '|' + r.letter + '|' + r.day_kind + '|' + (r.hours_per_day ? +r.hours_per_day : ''); }
/* Редовете за обхвата: общо — общите; магазин — неговите + общите, които не бие (както grafik-api letterRows). */
function grShRows(){
  var at = grShToday(), all = (grShifts && grShifts.letters) || [];
  var gen = all.filter(function(r){ return !r.store_name; });
  if(!grShiftsScope) return gen.map(function(r){ return { r: r, own: false, live: grShValid(r, at) }; });
  var own = all.filter(function(r){ return r.store_name === grShiftsScope; });
  var hit = {};
  own.forEach(function(r){ if(grShValid(r, at)) hit[grShKey(r)] = 1; });
  return own.map(function(r){ return { r: r, own: true, live: grShValid(r, at) }; })
    .concat(gen.map(function(r){ return { r: r, own: false, live: grShValid(r, at), beaten: !!hit[grShKey(r)] }; }));
}
var GR_SH_LETTER_ORDER = ['ЛД', 'ЗД', 'П', 'В', 'М', 'К', 'О', 'О4', 'Б', 'НО'];
function grShSort(a, b){
  var la = GR_SH_LETTER_ORDER.indexOf(a.r.letter), lb = GR_SH_LETTER_ORDER.indexOf(b.r.letter);
  la = la < 0 ? 99 : la; lb = lb < 0 ? 99 : lb;
  return la - lb || String(a.r.letter).localeCompare(String(b.r.letter), 'bg') || (+a.r.hours_per_day || 0) - (+b.r.hours_per_day || 0) ||
    GR_DAY_KINDS.indexOf(a.r.day_kind) - GR_DAY_KINDS.indexOf(b.r.day_kind) || (a.own ? 0 : 1) - (b.own ? 0 : 1);
}
function grShYesNo(v, def){ return v === true ? 'да' : v === false ? 'не' : '<span style="color:#94a3b8;">' + (def ? 'да' : 'не') + '</span>'; }
function grShiftsHtml(){
  if(!grShifts) return '<div class="card" style="color:#94a3b8;">⏳</div>';
  var can = !!grShifts.can_edit, stores = grShifts.stores || [];
  var h = grRegimeHtml() + '<div class="card" id="gr-shifts">' +
    '<div style="font-size:12px;color:#64748b;margin-bottom:8px;">Буквите в графика → официалният код на ТРЗ, вътрешните часове и от–до. ' +
    '<b>Общо</b> важи за всички магазини; ред <b>за магазин</b> бие общия за същата буква, вид ден и договор. ' +
    'Вътрешните часове може да са повече от часовете на кода (ЛД 11 ч. върху Д5/З 10,5 ч.) — работният график брои вътрешните, официалният — кода. Кодът трябва да е за сезона на деня (изключение — само admin, за отделен магазин и с причина: <b>⚠ извън сезона</b>). ' +
    'Сивото е подразбирането (ред без стойност). Подадените графици не се променят — новото важи при следващото отваряне на чернова.' +
    (can ? '' : ' <b>Само преглед.</b>') + '</div>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:6px;">Обхват: <select class="fi" id="gr-sh-scope" style="flex:0 0 auto;" onchange="grShScope(this.value)">' +
      '<option value=""' + (grShiftsScope ? '' : ' selected') + '>Общо (всички магазини)</option>' +
      stores.map(function(n){ return '<option value="' + escAttrVal(n) + '"' + (n === grShiftsScope ? ' selected' : '') + '>' + escVal(n) + '</option>'; }).join('') + '</select>' +
      (can ? '<button class="btn-sm" id="gr-sh-add" onclick="grShEdit(\'\')">➕ Буква' + (grShiftsScope ? ' за ' + escVal(grShiftsScope) : ' (общо)') + '</button>' : '') + '</div>';
  var rows = grShRows().sort(grShSort).map(function(x){
    var r = x.r, c = grShCode(r.vtr_id, r.code, r.valid_from && r.valid_from > grShToday() ? r.valid_from : grShToday()), dh = grShDefHours(r);
    var ih = r.internal_hours !== null && r.internal_hours !== undefined ? grShNum(r.internal_hours) : (c && c.kind === 'absence' ? '<span style="color:#94a3b8;">по договора</span>' : '<span style="color:#94a3b8;">' + grShNum(dh) + '</span>');
    var it = r.internal_start ? grShTime(r.internal_start) + '–' + grShTime(r.internal_end) : '';
    var style = x.beaten || !x.live ? ' style="color:#94a3b8;"' : x.own ? ' style="background:#eff6ff;"' : '';
    var scope = x.own ? '🏬 ' + escVal(r.store_name) : x.beaten ? 'общ — <i>бит от магазина</i>' : 'общ';
    var btn = '';
    if(can){
      if(x.own || !grShiftsScope) btn = '<button class="btn-sm gr-sh-edit" onclick="grShEdit(\'' + escAttrVal(r.id) + '\')">✏️</button>';
      if(x.own) btn += ' <button class="btn-sm gr-sh-del" onclick="grShDelete(\'' + escAttrVal(r.id) + '\')" title="Махни реда на магазина — тогава важи общият">✕</button>';
      if(!x.own && grShiftsScope && !x.beaten && x.live) btn = '<button class="btn-sm gr-sh-over" onclick="grShOverride(\'' + escAttrVal(r.id) + '\')" title="Своя стойност за ' + escAttrVal(grShiftsScope) + '">➕ За магазина</button>';
    }
    return '<tr class="gr-sh-row" data-letter="' + escAttrVal(r.letter) + '" data-dk="' + escAttrVal(r.day_kind) + '" data-own="' + (x.own ? 1 : 0) + '"' + style + '>' +
      '<td><b>' + escVal(r.letter) + '</b></td><td>' + (r.hours_per_day ? grShNum(r.hours_per_day) + ' ч.' : '8 ч.') + '</td><td>' + escVal(GR_DK_LABEL[r.day_kind] || r.day_kind) + '</td>' +
      '<td>' + escVal(r.code) + (c ? ' <span style="font-size:11px;color:#64748b;">(' + escVal(grShCodeText(c)) + ')</span>' : ' <span style="color:#dc2626;font-size:11px;">няма такъв код днес</span>') +
        (grShOffSeason(r.day_kind, c) ? ' <span class="gr-sh-os" style="color:#b45309;font-weight:600;white-space:nowrap;" title="Кодът е за сезон ' + escAttrVal((c.seasons || []).join(', ')) + ' — изключение за магазина">⚠ извън сезона</span>' : '') + '</td>' +
      '<td class="gr-sh-ih">' + ih + '</td><td>' + escVal(it) + '</td><td>' + grShYesNo(r.flex, grShDefFlex(r)) + '</td><td>' + grShYesNo(r.in_hint, grShDefHint(r)) + '</td>' +
      '<td style="white-space:nowrap;">' + escVal(grAdmPeriod(r)) + '</td><td>' + scope + '</td><td style="white-space:nowrap;">' + btn + '</td></tr>';
  });
  h += '<p id="gr-sh-sun-note" style="font-size:12px;color:#64748b;margin:0 0 6px;">В неделя „П“, „В“, „М“, „К“ и 8 ч. излизат в официалния като Д6/3 (09:30–18:30), дори редът тук да е с Д6/2; ако никой не започва в 8:30 — един човек е на Д6/2.</p>';
  h += grAdmTable('gr-sh-letters', ['Буква', 'Договор', 'Вид ден', 'Код на ТРЗ', 'Вътр. ч.', 'Вътр. от–до', 'Изравн.', '💡', 'Валиден', 'Обхват', ''], rows);
  // Кодовете на ТРЗ.
  var codes = ((grShifts.codes || []).slice()).sort(function(a, b){ return (a.sort_order || 0) - (b.sort_order || 0) || String(a.code).localeCompare(String(b.code)) || String(a.valid_from || '').localeCompare(String(b.valid_from || '')); });
  h += '<div style="margin:16px 0 4px;font-weight:600;">🧾 Кодове на ТРЗ' + (can ? ' <button class="btn-sm" id="gr-sh-code-add" onclick="grShCodeEdit(\'\')">➕ Код</button>' : '') + '</div>' +
    '<div style="font-size:11px;color:#64748b;margin-bottom:4px;">Записан код не се променя (часове, от–до) — нова стойност е нов ред с „валиден от“, а на стария се слага „валиден до“.</div>' +
    grAdmTable('gr-sh-codes', ['Код', 'Вид', 'Часове', 'От–до', 'Сезон', 'Легенда', 'Валиден', ''], codes.map(function(c){
      var live = grShValid(c, grShToday());
      return '<tr class="gr-sh-code" data-code="' + escAttrVal(c.code) + '"' + (live ? '' : ' style="color:#94a3b8;"') + '><td><b>' + escVal(c.code) + '</b></td><td>' + escVal(GR_CODE_KIND[c.kind] || c.kind) + '</td><td>' + grShNum(c.hours) + '</td>' +
        '<td>' + (c.start_time ? escVal(grShTime(c.start_time) + '–' + grShTime(c.end_time)) : '') + '</td><td>' + escVal((c.seasons || []).join(', ') || 'всички') + '</td><td>' + escVal(c.legend || '') + '</td>' +
        '<td style="white-space:nowrap;">' + escVal(grAdmPeriod(c)) + '</td><td>' + (can ? '<button class="btn-sm" onclick="grShCodeEdit(\'' + escAttrVal(c.id) + '\')">✏️</button>' : '') + '</td></tr>';
    }));
  return h + '</div>';
}
/* ─── „📅 Режим по обекти“ (ВТР чл. 18, решение на Тенчо 22.12.2026) ─────────────────────────────
   Лято (май–октомври) е едно; през зимата режимът за всеки обект е по заповед за месеца — Зима I (до 19:30) или
   Зима II (до 19:00). Таблица обекти × месеци: удебелено — по заповед (основанието в подсказката), сиво — по
   подразбиране. Масов запис: месец + режим + обекти (или „всички от дружеството“) + основание. Пишат admin и ТРЗ
   (grafik-api regime_save / regime_clear); регионалният и „преглед“ само гледат. Подадените графици не се
   променят — снимката пази режима; новото важи за черновата и при следващото подаване. */
var grRegime = null;          // regime_list: { months, stores: [{ store, company_id, company, cells }], can_edit }
var grRegimeFrom = '';        // ГГГГ-ММ — първата колона; празно → текущият месец
var grRegimeErr = '';
var grRgSel = { month: '', regime: '', basis: '', stores: {} };
var GR_RG_COUNT = 6;
function grRegimeLoad(){
  if(!grRegimeFrom) grRegimeFrom = grShToday().slice(0, 7);
  return grApi('regime_list', { from: grRegimeFrom, count: GR_RG_COUNT }).then(function(res){
    if(!res.ok){ grRegime = null; grRegimeErr = grErrText(res); return; }
    grRegime = res.data; grRegimeErr = '';
    if(grRegime.months.indexOf(grRgSel.month) < 0) grRgSel.month = grRegime.months.filter(function(k){ return grRgAllowed(k).length > 1; })[0] || grRegime.months[0];
    grRgFixRegime();
  });
}
function grRgMonthText(k){ return GR_MONTHS[+k.slice(5, 7) - 1].slice(0, 3) + ' ' + k.slice(0, 4); }
/* Режимите за месеца (от първия обект с ВТР) — [{code, label}]; само те се записват. */
function grRgAllowed(k){
  var st = ((grRegime && grRegime.stores) || []).filter(function(x){ return x.cells[k] && x.cells[k].labels && x.cells[k].labels.length; })[0];
  return st ? st.cells[k].labels : [];
}
function grRgFixRegime(){
  var al = grRgAllowed(grRgSel.month).map(function(x){ return x.code; });
  if(al.indexOf(grRgSel.regime) < 0) grRgSel.regime = al[0] || '';
}
function grRgCompanies(){
  var seen = {}, out = [];
  ((grRegime && grRegime.stores) || []).forEach(function(x){ if(x.company_id && !seen[x.company_id]){ seen[x.company_id] = 1; out.push({ id: x.company_id, name: x.company || x.company_id }); } });
  return out.sort(function(a, b){ return String(a.name).localeCompare(String(b.name), 'bg'); });
}
/* Групи по дружество (всяко веднъж; без дружество — накрая), вътре — обектите по азбука. grafik-api ги връща само
   по азбука; заглавието на групата се слага при смяна на дружеството, затова редът тук е задължителен (22.12.2026). */
function grRgSorted(){
  return ((grRegime && grRegime.stores) || []).slice().sort(function(a, b){
    var ca = a.company || '', cb = b.company || '';
    if(!ca !== !cb) return ca ? -1 : 1;
    return ca.localeCompare(cb, 'bg') || String(a.store).localeCompare(String(b.store), 'bg');
  });
}
function grRegimeHtml(){
  if(grRegimeErr) return '<div class="card" id="gr-regime" style="color:#dc2626;">📅 Режим по обекти: ' + escVal(grRegimeErr) + '</div>';
  if(!grRegime) return '';
  var R = grRegime, can = !!R.can_edit, comps = grRgCompanies(), list = grRgSorted();
  var h = '<div class="card" id="gr-regime"><div style="font-weight:600;margin-bottom:4px;">📅 Режим по обекти</div>' +
    '<div style="font-size:12px;color:#64748b;margin-bottom:6px;">По ВТР чл. 18: лято (май–октомври) — до 20:00; зима (ноември–април) — <b>Зима I</b> (до 19:30) или <b>Зима II</b> (до 19:00) по заповед за обекта и месеца. ' +
    '<b>Удебеленото</b> е по заповед (основанието — при посочване), <span style="color:#94a3b8;">сивото</span> — по подразбиране. 📤 — подаден график: пази режима, с който е подаден; новото важи за черновата и при следващото подаване.' +
    (can ? '' : ' <b>Само преглед.</b>') + '</div>' +
    '<div style="display:flex;gap:6px;align-items:center;margin-bottom:6px;"><button class="btn-sm" id="gr-rg-prev" onclick="grRgShift(-1)">◀</button>' +
    '<span style="font-size:12px;">' + escVal(grRgMonthText(R.months[0]) + ' – ' + grRgMonthText(R.months[R.months.length - 1])) + '</span>' +
    '<button class="btn-sm" id="gr-rg-next" onclick="grRgShift(1)">▶</button></div>';
  var rows = [], last = null;
  list.forEach(function(x){
    if(x.company !== last){ last = x.company; rows.push('<tr class="gr-rg-co"><td colspan="' + (R.months.length + 1) + '" style="background:#f1f5f9;font-weight:600;font-size:12px;">' + escVal(x.company || 'без дружество') + '</td></tr>'); }
    rows.push('<tr class="gr-rg-row" data-store="' + escAttrVal(x.store) + '"><td>' + escVal(x.store) + '</td>' + R.months.map(function(k){
      var c = x.cells[k] || {}, ord = c.source === 'order', b = c.basis || {};
      var fs0 = c.filed && c.filed_season && c.filed_season !== c.season ? c.filed_season : '';   // подаден с друг режим
      var tip = (c.label || '—') + ' · ' + (ord ? 'по заповед: ' + (b.basis || '') + (b.set_by_name ? ' (' + b.set_by_name + (b.set_at ? ', ' + grFmtAt(b.set_at) : '') + ')' : '') : 'по подразбиране') +
        (c.filed ? ' · подаден' + (c.filed_season ? ' със ' + c.filed_season : '') + ' — пази режима от снимката до връщане' : '');
      var pick = can && c.labels && c.labels.length > 1 ? ' onclick="grRgPick(\'' + escAttrVal(x.store) + '\',\'' + k + '\')" style="cursor:pointer;' : ' style="';
      return '<td class="gr-rg-cell' + (ord ? ' gr-rg-ord' : ' gr-rg-def') + '" data-month="' + k + '" data-season="' + escAttrVal(c.season || '') + '" title="' + escAttrVal(tip) + '"' + pick +
        (ord ? 'font-weight:700;background:#eff6ff;' : 'color:#94a3b8;') + 'white-space:nowrap;">' + escVal(c.season || '—') + (ord ? '' : ' <span style="font-size:10px;">по подр.</span>') + (c.filed ? ' <span class="gr-rg-filed" style="font-size:11px;' + (fs0 ? 'color:#b45309;font-weight:600;' : '') + '">📤' + (fs0 ? ' подаден със ' + escVal(fs0) : '') + '</span>' : '') + '</td>';
    }).join('') + '</tr>');
  });
  h += grAdmTable('gr-rg-tbl', ['Обект'].concat(R.months.map(grRgMonthText)), rows);
  if(can){
    var al = grRgAllowed(grRgSel.month), nSel = Object.keys(grRgSel.stores).filter(function(n){ return grRgSel.stores[n]; }).length;
    h += '<div id="gr-rg-form" style="border:1px solid #e2e8f0;border-radius:6px;padding:8px;margin-top:8px;">' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:12px;">' +
      'Месец <select class="fi" id="gr-rg-month" style="flex:0 0 auto;" onchange="grRgSet(\'month\', this.value)">' + R.months.map(function(k){
        return '<option value="' + k + '"' + (k === grRgSel.month ? ' selected' : '') + '>' + escVal(grRgMonthText(k)) + '</option>'; }).join('') + '</select>' +
      'Режим <select class="fi" id="gr-rg-regime" style="flex:0 0 auto;" onchange="grRgSet(\'regime\', this.value)">' + al.map(function(x){
        return '<option value="' + escAttrVal(x.code) + '"' + (x.code === grRgSel.regime ? ' selected' : '') + '>' + escVal(x.label) + '</option>'; }).join('') + '</select>' +
      'Всички от <select class="fi" id="gr-rg-company" style="flex:0 0 auto;" onchange="grRgCompany(this.value)"><option value="">— дружество —</option>' + comps.map(function(c){
        return '<option value="' + escAttrVal(c.id) + '">' + escVal(c.name) + '</option>'; }).join('') + '</select>' +
      '<input class="fi" id="gr-rg-basis" maxlength="200" style="flex:1;min-width:200px;" placeholder="Основание * — напр. Заповед № 32 / 22.12.2026" value="' + escAttrVal(grRgSel.basis) + '" oninput="grRgSel.basis = this.value">' +
      '</div>' +
      (al.length < 2 ? '<div style="font-size:12px;color:#b45309;margin-top:4px;">' + escVal(grRgMonthText(grRgSel.month)) + ' е летен месец — режимът е един (Лято), заповед не се записва.</div>' : '') +
      '<div style="display:flex;gap:4px 12px;flex-wrap:wrap;margin:6px 0;font-size:12px;">' + list.map(function(x){
        return '<label style="white-space:nowrap;"><input type="checkbox" class="gr-rg-st" value="' + escAttrVal(x.store) + '"' + (grRgSel.stores[x.store] ? ' checked' : '') + ' onchange="grRgTick(this.value, this.checked)"> ' + escVal(x.store) + '</label>';
      }).join('') + '</div>' +
      '<div style="display:flex;gap:6px;align-items:center;"><button class="btn btn-green" id="gr-rg-save" onclick="grRegimeSave()"' + (al.length < 2 ? ' disabled' : '') + '>💾 Запиши за ' + nSel + ' обекта</button>' +
      '<button class="btn-sm" id="gr-rg-clear" onclick="grRegimeClear()" title="Маха заповедта за избраните обекти и месеца — важи подразбирането">↩ По подразбиране</button>' +
      '<button class="btn-sm" id="gr-rg-none" onclick="grRgSel.stores = {}; grRender();">Изчисти избора</button></div></div>';
  }
  return h + '</div>';
}
function grRgShift(d){
  var y = +grRegimeFrom.slice(0, 4), m = +grRegimeFrom.slice(5, 7) + d * GR_RG_COUNT;
  while(m < 1){ m += 12; y--; } while(m > 12){ m -= 12; y++; }
  grRegimeFrom = y + '-' + (m < 10 ? '0' : '') + m;
  return grRegimeLoad().then(function(){ grRender(); });
}
function grRgSet(k, val){ grRgSel[k] = val; if(k === 'month') grRgFixRegime(); grRender(); }
function grRgTick(store, on){ if(on) grRgSel.stores[store] = true; else delete grRgSel.stores[store]; grRender(); }
function grRgCompany(id){
  if(!id) return;
  ((grRegime && grRegime.stores) || []).forEach(function(x){ if(x.company_id === id) grRgSel.stores[x.store] = true; });
  grRender();
}
/* Клик по клетка: месецът и само този обект (режимът — текущият му). */
function grRgPick(store, k){
  var x = ((grRegime && grRegime.stores) || []).filter(function(s){ return s.store === store; })[0];
  grRgSel.month = k; grRgSel.stores = {}; grRgSel.stores[store] = true;
  grRgSel.regime = x && x.cells[k] ? x.cells[k].season || '' : '';
  grRgFixRegime(); grRender();
}
function grRgPicked(){ return Object.keys(grRgSel.stores).filter(function(n){ return grRgSel.stores[n]; }).sort(function(a, b){ return a.localeCompare(b, 'bg'); }); }
function grRgDone(res, what){
  if(!res.ok){ toast(grErrText(res), '#dc2626'); return; }
  var f = (res.data && res.data.filed) || [];
  toast(what + (f.length ? ' · подадени (не се променят до връщане): ' + f.join(', ') : ''), f.length ? '#b45309' : undefined);
  grRgSel.stores = {};
  return grRegimeLoad().then(function(){ grRender(); });
}
function grRegimeSave(){
  var st = grRgPicked(), basis = String(grRgSel.basis || '').trim();
  if(!st.length){ toast('Избери поне един обект.', '#dc2626'); return; }
  if(!grRgSel.regime){ toast('Избери режим.', '#dc2626'); return; }
  if(!basis){ toast('Основанието е задължително (напр. „Заповед № 32 / 22.12.2026“).', '#dc2626'); return; }
  return grApi('regime_save', { stores: st, month: grRgSel.month, regime: grRgSel.regime, basis: basis }).then(function(res){
    return grRgDone(res, 'Записано: ' + grRgSel.regime + ' за ' + grRgMonthText(grRgSel.month) + ' — ' + st.length + ' обекта');
  });
}
function grRegimeClear(){
  var st = grRgPicked();
  if(!st.length){ toast('Избери поне един обект.', '#dc2626'); return; }
  return grApi('regime_clear', { stores: st, month: grRgSel.month }).then(function(res){
    return grRgDone(res, 'По подразбиране за ' + grRgMonthText(grRgSel.month) + ': ' + (res.ok ? res.data.deleted : 0) + ' заповеди махнати');
  });
}
function grShScope(v){ grShiftsScope = v || ''; grRender(); }
function grShRow(id){ return ((grShifts && grShifts.letters) || []).filter(function(r){ return r.id === id; })[0] || null; }
function grShOverride(id){ var r = grShRow(id); if(r) grShEdit('', r); }
function grShTri(id, cur, def){
  return '<select class="fi" id="' + id + '"><option value=""' + (cur === null || cur === undefined ? ' selected' : '') + '>по подразбиране (' + (def ? 'да' : 'не') + ')</option>' +
    '<option value="1"' + (cur === true ? ' selected' : '') + '>да</option><option value="0"' + (cur === false ? ' selected' : '') + '>не</option></select>';
}
/* Формулярът за ред. id — редакция (само кодът, вътрешните, изравняване, 💡, „валиден до“); base — нов ред за магазина от общия. */
function grShEdit(id, base){
  if(!grShifts || !grShifts.can_edit) return;
  var r = id ? grShRow(id) : null, src = r || base || {};
  if(id && !r) return;
  var vtrs = grShifts.vtrs || [], vtr = src.vtr_id || (vtrs[0] && vtrs[0].id) || '';
  var store = r ? r.store_name || '' : grShiftsScope;
  var dis = id ? ' disabled' : '';
  var osOk = grShOsAllowed(store), osOn = osOk && grShOffSeason(src.day_kind, grShCode(vtr, src.code, src.valid_from && src.valid_from > grShToday() ? src.valid_from : grShToday()));
  var lbl = function(t, inp){ return '<label style="display:block;margin:6px 0;font-size:12px;">' + t + inp + '</label>'; };
  var f = (vtrs.length > 1 ? lbl('ВТР', '<select class="fi" id="gr-sh-f-vtr"' + dis + '>' + vtrs.map(function(x){ return '<option value="' + escAttrVal(x.id) + '"' + (x.id === vtr ? ' selected' : '') + '>' + escVal(x.name) + '</option>'; }).join('') + '</select>')
      : '<input type="hidden" id="gr-sh-f-vtr" value="' + escAttrVal(vtr) + '">') +
    '<div style="font-size:12px;margin:4px 0;">Обхват: <b id="gr-sh-f-scope">' + escVal(store || 'общо — всички магазини') + '</b></div>' +
    lbl('Буква *', '<input class="fi" id="gr-sh-f-letter" maxlength="7" placeholder="напр. ЗД или ЗД/1" value="' + escAttrVal(src.letter || '') + '"' + dis + '>') +
    lbl('Вид ден *', '<select class="fi" id="gr-sh-f-dk"' + dis + ' onchange="grShDkChange()">' + GR_DAY_KINDS.map(function(k){ return '<option value="' + k + '"' + (k === src.day_kind ? ' selected' : '') + '>' + escVal(GR_DK_LABEL[k]) + ' (' + k + ')</option>'; }).join('') + '</select>') +
    lbl('Договор (празно = 8 ч.)', '<input class="fi" id="gr-sh-f-hpd" inputmode="decimal" value="' + escAttrVal(grShNum(src.hours_per_day)) + '"' + dis + '>') +
    lbl('Код на ТРЗ * (само кодовете за сезона на деня)', '<select class="fi" id="gr-sh-f-code" onchange="grShIhWarn(\'' + escAttrVal(id || '') + '\')">' + grShCodeOpts(vtr, src.day_kind || GR_DAY_KINDS[0], src.code, osOn) + '</select>') +
    (osOk ? '<div style="border:1px solid #fcd34d;background:#fffbeb;border-radius:6px;padding:6px 8px;margin:6px 0;font-size:12px;">' +
      '<label><input type="checkbox" id="gr-sh-f-os"' + (osOn ? ' checked' : '') + ' onchange="grShDkChange()"> ⚠ извън сезона — код от другия сезон само за ' + escVal(store) + '</label>' +
      lbl('Причина * (влиза в одита)', '<input class="fi" id="gr-sh-f-osr" maxlength="200" placeholder="напр. работи до 20:00 и през зимата">') + '</div>' : '') +
    lbl('Вътрешни часове (празно = подразбирането; задължително за нова работна буква)', '<input class="fi" id="gr-sh-f-ih" inputmode="decimal" oninput="grShIhWarn(\'' + escAttrVal(id || '') + '\')" value="' + escAttrVal(grShNum(src.internal_hours)) + '">') +
    '<div id="gr-sh-f-ihw" style="color:#b45309;font-size:12px;margin:-2px 0 4px;"></div>' +
    '<div style="display:flex;gap:6px;">' + lbl('Вътрешно от', '<input class="fi" type="time" id="gr-sh-f-st" value="' + escAttrVal(grShTime(src.internal_start)) + '">') +
      lbl('до', '<input class="fi" type="time" id="gr-sh-f-en" value="' + escAttrVal(grShTime(src.internal_end)) + '">') + '</div>' +
    lbl('Изравняването мести ли кода', grShTri('gr-sh-f-flex', src.flex, grShDefFlex(src))) +
    lbl('В подсказката 💡', grShTri('gr-sh-f-hint', src.in_hint, grShDefHint(src))) +
    lbl('Валиден от', '<input class="fi" type="date" id="gr-sh-f-from" value="' + escAttrVal(r ? r.valid_from || '' : '') + '"' + dis + '>') +
    lbl('Валиден до', '<input class="fi" type="date" id="gr-sh-f-to" value="' + escAttrVal(r ? r.valid_to || '' : '') + '">');
  var old = document.getElementById('gr-sh-modal');
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-sh-modal"><div class="modal"><h3>' + (id ? '✏️ Буква ' + escVal(r.letter) : '➕ Буква') + '</h3>' + f +
    '<div id="gr-sh-f-err" style="color:#dc2626;font-size:12px;"></div>' +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-sh-modal\')">Отказ</button>' +
    '<button class="btn btn-green" id="gr-sh-save" onclick="grShSave(\'' + escAttrVal(id || '') + '\')">Запиши</button></div></div></div>');
  grShIhWarn(id || '');
}
/* Кодовете за избора: на ВТР-то, валидни днес и за сезона на вида ден (З1 / З2 → З; неделя — всички). */
function grShCodeOpts(vtr, dk, cur, all){
  var sea = dk === 'Н' || all ? '' : String(dk || '').charAt(0);
  return '<option value="">— избери —</option>' + ((grShifts && grShifts.codes) || []).filter(function(c){
    return c.vtr_id === vtr && grShValid(c, grShToday()) && (!sea || !c.seasons || !c.seasons.length || c.seasons.indexOf(sea) >= 0);
  }).map(function(c){
    return '<option value="' + escAttrVal(c.code) + '"' + (c.code === cur ? ' selected' : '') + '>' + escVal(c.code + ' — ' + grShCodeText(c) + (c.seasons && c.seasons.length ? ' · сезон ' + c.seasons.join(', ') : '')) + '</option>';
  }).join('');
}
function grShDkChange(){
  var sel = document.getElementById('gr-sh-f-code');
  var os = document.getElementById('gr-sh-f-os');
  if(sel) sel.innerHTML = grShCodeOpts(v('gr-sh-f-vtr'), v('gr-sh-f-dk'), sel.value, !!(os && os.checked));
  grShIhWarn('');
}
function grShNumIn(id){ var t = String(v(id) || '').trim().replace(',', '.'); return t === '' ? null : +t; }
function grShTriIn(id){ var t = v(id); return t === '1' ? true : t === '0' ? false : null; }
/* Вътрешните над часовете на кода — може (решение на Тенчо 09.12.2026: ЛД 11 ч. върху Д5/З 10,5 ч.);
   само предупреждение в модала и в съобщението след записа, записът не спира. '' — няма разлика. */
function grShIhWarnText(id){
  var r = id ? grShRow(id) : null, ih = grShNumIn('gr-sh-f-ih'), code = v('gr-sh-f-code') || '';
  var c = code ? grShCode(v('gr-sh-f-vtr'), code, (r ? r.valid_from : v('gr-sh-f-from')) || grShToday()) : null;
  if(!c || c.kind !== 'work' || c.hours === null || c.hours === undefined || ih === null || !(ih > +c.hours)) return '';
  return 'Работният график ще брои ' + grShNum(ih) + ' ч., официалният — ' + grShNum(+c.hours) + ' ч. по кода ' + code + '.';
}
function grShIhWarn(id){
  var el = document.getElementById('gr-sh-f-ihw');
  if(el) el.textContent = grShIhWarnText(id) ? '⚠ ' + grShIhWarnText(id) : '';
}
function grShSave(id){
  var err = document.getElementById('gr-sh-f-err');
  var say = function(t){ if(err) err.textContent = t; toast(t, '#dc2626'); };
  var f = { code: v('gr-sh-f-code') || '', internal_hours: grShNumIn('gr-sh-f-ih'), internal_start: v('gr-sh-f-st') || null, internal_end: v('gr-sh-f-en') || null,
    flex: grShTriIn('gr-sh-f-flex'), in_hint: grShTriIn('gr-sh-f-hint'), valid_to: v('gr-sh-f-to') || null };
  if(!f.code) return say('Избери код.');
  if(f.internal_hours !== null && !(f.internal_hours > 0 && f.internal_hours <= 12 && f.internal_hours * 2 === Math.round(f.internal_hours * 2))) return say('Вътрешни часове: от 0,5 до 12, през 0,5.');
  if(!!f.internal_start !== !!f.internal_end) return say('Вътрешно „от“ и „до“ — и двете или нито едно.');
  if(!id){
    f.vtr_id = v('gr-sh-f-vtr'); f.store_name = grShiftsScope || null;
    f.letter = String(v('gr-sh-f-letter') || '').trim().toUpperCase(); f.day_kind = v('gr-sh-f-dk');
    f.hours_per_day = grShNumIn('gr-sh-f-hpd'); f.valid_from = v('gr-sh-f-from') || null;
    if(!f.letter) return say('Попълни буквата.');
    if(f.valid_from && f.valid_to && f.valid_to < f.valid_from) return say('„До“ е преди „от“.');
  }
  var ihWarn = grShIhWarnText(id);
  var body = { id: id || null, fields: f }, osBox = document.getElementById('gr-sh-f-os');
  if(osBox && osBox.checked){
    var osR = grShRow(id), osStore = osR ? osR.store_name : grShiftsScope;
    var osC = grShCode(v('gr-sh-f-vtr'), f.code, (osR ? osR.valid_from : f.valid_from) || grShToday());
    if(grShOsAllowed(osStore) && grShOffSeason(v('gr-sh-f-dk'), osC)){
      var why = String(v('gr-sh-f-osr') || '').trim();
      if(why.length < 5) return say('Код извън сезона — напиши причина (поне 5 знака).');
      body.off_season = true; body.off_season_reason = why;
    }
  }
  return grApi('letter_save', body).then(function(res){
    if(!res.ok) return say('Не е записано: ' + grErrText(res));
    closeModal('gr-sh-modal');
    toast('✔ Записано. ' + (ihWarn ? '⚠ ' + ihWarn + ' ' : '') + 'Важи при следващото отваряне на чернова; подадените не се променят.', ihWarn ? '#d97706' : undefined);
    grWorkPFor = null;
    return grShiftsShow();
  });
}
function grShDelete(id){
  var r = grShRow(id);
  if(!r || !r.store_name || !confirm('Да махна реда за ' + r.store_name + ' (' + r.letter + ', ' + (GR_DK_LABEL[r.day_kind] || r.day_kind) + ')? Тогава важи общият.')) return;
  return grApi('letter_delete', { id: id }).then(function(res){
    if(!res.ok){ toast('Не е махнат: ' + grErrText(res), '#dc2626'); return; }
    toast('✔ Махнат — важи общият ред.');
    return grShiftsShow();
  });
}
/* Код на ТРЗ: нов (всичко) или записан (само „валиден до“, легенда, ред). */
function grShCodeEdit(id){
  if(!grShifts || !grShifts.can_edit) return;
  var c = id ? ((grShifts.codes || []).filter(function(x){ return x.id === id; })[0] || null) : null;
  if(id && !c) return;
  var dis = id ? ' disabled' : '', src = c || { kind: 'work' }, vtrs = grShifts.vtrs || [];
  var lbl = function(t, inp){ return '<label style="display:block;margin:6px 0;font-size:12px;">' + t + inp + '</label>'; };
  var f = (vtrs.length > 1 && !id ? lbl('ВТР', '<select class="fi" id="gr-shc-vtr">' + vtrs.map(function(x){ return '<option value="' + escAttrVal(x.id) + '">' + escVal(x.name) + '</option>'; }).join('') + '</select>')
      : '<input type="hidden" id="gr-shc-vtr" value="' + escAttrVal(src.vtr_id || (vtrs[0] && vtrs[0].id) || '') + '">') +
    lbl('Код *', '<input class="fi" id="gr-shc-code" maxlength="12" value="' + escAttrVal(src.code || '') + '"' + dis + '>') +
    lbl('Вид', '<select class="fi" id="gr-shc-kind"' + dis + '>' + ['work', 'absence', 'trip'].map(function(k){ return '<option value="' + k + '"' + (k === src.kind ? ' selected' : '') + '>' + escVal(GR_CODE_KIND[k]) + '</option>'; }).join('') + '</select>') +
    lbl('Часове (за работа)', '<input class="fi" id="gr-shc-hours" inputmode="decimal" value="' + escAttrVal(grShNum(src.hours)) + '"' + dis + '>') +
    '<div style="display:flex;gap:6px;">' + lbl('От', '<input class="fi" type="time" id="gr-shc-st" value="' + escAttrVal(grShTime(src.start_time)) + '"' + dis + '>') +
      lbl('до', '<input class="fi" type="time" id="gr-shc-en" value="' + escAttrVal(grShTime(src.end_time)) + '"' + dis + '>') + '</div>' +
    lbl('Сезон', '<select class="fi" id="gr-shc-seasons"' + dis + '>' + [['', 'всички'], ['Л', 'само лято'], ['З', 'само зима']].map(function(o){
      var cur = (src.seasons || []).join(''); return '<option value="' + o[0] + '"' + (o[0] === cur ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>') +
    lbl('Легенда', '<input class="fi" id="gr-shc-legend" value="' + escAttrVal(src.legend || '') + '">') +
    lbl('Ред', '<input class="fi" id="gr-shc-sort" inputmode="numeric" value="' + escAttrVal(src.sort_order === undefined || src.sort_order === null ? '' : String(src.sort_order)) + '">') +
    lbl('Валиден от', '<input class="fi" type="date" id="gr-shc-from" value="' + escAttrVal(src.valid_from || '') + '"' + dis + '>') +
    (id ? lbl('Валиден до', '<input class="fi" type="date" id="gr-shc-to" value="' + escAttrVal(src.valid_to || '') + '">') : '');
  var old = document.getElementById('gr-shc-modal');
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-shc-modal"><div class="modal"><h3>' + (id ? '✏️ Код ' + escVal(c.code) : '➕ Код на ТРЗ') + '</h3>' + f +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-shc-modal\')">Отказ</button>' +
    '<button class="btn btn-green" id="gr-shc-save" onclick="grShCodeSave(\'' + escAttrVal(id || '') + '\')">Запиши</button></div></div></div>');
}
function grShCodeSave(id){
  var sortT = String(v('gr-shc-sort') || '').trim(), f;
  if(id){
    f = { legend: v('gr-shc-legend') || null, valid_to: v('gr-shc-to') || null };
    if(sortT) f.sort_order = +sortT;
  } else {
    var kind = v('gr-shc-kind'), seas = v('gr-shc-seasons');
    f = { vtr_id: v('gr-shc-vtr'), code: String(v('gr-shc-code') || '').trim(), kind: kind, hours: kind === 'work' ? grShNumIn('gr-shc-hours') : null,
      start_time: kind === 'work' ? v('gr-shc-st') || null : null, end_time: kind === 'work' ? v('gr-shc-en') || null : null,
      seasons: seas ? [seas] : null, legend: v('gr-shc-legend') || null, valid_from: v('gr-shc-from') || null };
    if(sortT) f.sort_order = +sortT;
    if(!f.code){ toast('Попълни кода.', '#dc2626'); return; }
  }
  return grApi('code_save', { id: id || null, fields: f }).then(function(res){
    if(!res.ok){ toast('Не е записано: ' + grErrText(res), '#dc2626'); return; }
    closeModal('gr-shc-modal');
    toast('✔ Кодът е записан.');
    return grShiftsShow();
  });
}

/* ─── Администрация → „📆 График“ (етап 1е-3, 04.11.2026) ────────────────
   Само admin (и то от списъка beta — иначе grafik-api не отговаря); картата се
   вмъква от loadAdmin() (admin.js) в подтаб „График“; без права остава с текст. Всичко минава през
   grafik-api: списъците beta / ТРЗ (grafik_access — access_*), дружества, обект →
   дружество, ВТР и утвърдил, неработни дни (admin_*). Сървърът пази бял списък на
   полетата и одит; собственият имейл в списъците не се пипа (сървърът отказва). */
var grAdm = null;            // { access: [...], data: admin_get }
var GR_ADM_SPEC = {
  companies: { title: 'Дружество', fields: [
    { k: 'name', l: 'Име (както в бланката)', req: 1 }, { k: 'eik', l: 'ЕИК' }, { k: 'mol', l: 'МОЛ' }, { k: 'addr', l: 'Адрес (седалище)' }] },
  grafik_store_company: { title: 'Обект → дружество', fields: [
    { k: 'store_name', l: 'Обект', t: 'store', req: 1 }, { k: 'company_id', l: 'Дружество', t: 'company', req: 1 },
    { k: 'blank_name', l: 'Име на обекта за бланката', req: 1 }, { k: 'address', l: 'Адрес на обекта' },
    { k: 'valid_from', l: 'В сила от', t: 'date' }, { k: 'valid_to', l: 'В сила до', t: 'date' }] },
  grafik_company_terms: { title: 'ВТР и утвърдил', fields: [
    { k: 'company_id', l: 'Дружество', t: 'company', req: 1 }, { k: 'vtr_id', l: 'ВТР', t: 'vtr', req: 1 },
    { k: 'approver', l: 'Утвърдил (управител)', req: 1 }, { k: 'valid_from', l: 'В сила от', t: 'date' }, { k: 'valid_to', l: 'В сила до', t: 'date' }] },
  grafik_extra_days: { title: 'Неработен ден', fields: [
    { k: 'day', l: 'Дата', t: 'date', req: 1 }, { k: 'store_name', l: 'Обект (празно = всички)', t: 'store_opt' }, { k: 'note', l: 'Бележка' }] }
};
function grAdminLoad(){
  var box = document.getElementById('adm-sub-grafik');
  if(!box) return Promise.resolve();
  var card = document.getElementById('gr-admin-card');
  if(!card){ card = document.createElement('div'); card.className = 'card'; card.id = 'gr-admin-card'; box.appendChild(card); }
  card.innerHTML = '<div class="card-title">📆 График</div><div style="padding:12px;color:#94a3b8;font-size:12px;">⏳ Зареждане...</div>';
  return grApi('me', {}).then(function(me){
    /* Картата — за admin (роля „редакция“); само частта „ПИН-ове“ — за упълномощения да нулира (Теодор). */
    /* 27.12.2026: без права картата остава с текст; изтекла сесия или мрежа — своята грешка, не „нямаш права“. */
    if(!me.ok || !me.data || !(me.data.can_admin || me.data.can_reset_pin)){
      card.innerHTML = '<div class="card-title">📆 График</div><div id="gr-adm-norights" style="font-size:13px;color:#64748b;">' +
        (me.ok || me.status === 403 ? 'Нямаш права за администрация на графика.' : escVal(grErrText(me))) + '</div>';
      return;
    }
    grAdmEmail = String(me.data.email || '').toLowerCase();
    if(grNeedsPin(me.data)){ card.innerHTML = '<div class="card-title">📆 График</div>' + grPinFormHtml('adm', me.data.pin, '🔑 Въведи ПИН-а за графика, за да видиш тази карта.'); return; }
    var full = !!me.data.can_admin;
    return Promise.all([grApi('access_list', {}), full ? grApi('admin_get', {}) : Promise.resolve({ ok: true, data: null }),
      full ? grApi('common_sector_list', {}) : Promise.resolve({ ok: true, data: null }),
      full ? grApi('position_list', {}) : Promise.resolve({ ok: true, data: null }),
      full ? grApi('notify_extra_list', {}) : Promise.resolve({ ok: true, data: null })]).then(function(r){
      if(!r[0].ok || !r[1].ok){ card.innerHTML = '<div class="card-title">📆 График</div><div id="gr-adm-error" style="color:#dc2626;">' + escVal(grErrText(r[0].ok ? r[1] : r[0])) + '</div>'; return; }
      /* т.7: общите сектори — паднало четене не спира картата, секцията казва защо */
      grAdm = { access: r[0].data.rows || [], pins: r[0].data.pins || [], data: r[1].data, full: full,
        sectors: r[2].ok ? r[2].data : null, sectorsErr: r[2].ok ? '' : grErrText(r[2]),
        positions: r[3].ok ? r[3].data : null, positionsErr: r[3].ok ? '' : grErrText(r[3]),
        extra: r[4].ok ? r[4].data : null, extraErr: r[4].ok ? '' : grErrText(r[4]) };
      grAdminRender();
    });
  });
}
/* ПИН-ът на ред от списъка (по имейл): състояние + „↺ Нулирай“ (не за себе си). */
var GR_PIN_LABEL = { none: '— няма', set: '✔ зададен', locked: '⏳ заключен 15 мин', blocked: '🔒 заключен' };
function grAdmPinOf(email){
  var e = String(email || '').toLowerCase();
  return ((grAdm && grAdm.pins) || []).filter(function(p){ return p.email === e; })[0] || null;
}
function grAdmPinCell(a){
  var p = grAdmPinOf(a.email), st = p ? p.state : 'none';
  var self = String(a.email || '').toLowerCase() === grAdmEmail;
  return '<span class="gr-adm-pin" data-state="' + st + '"' + (st === 'blocked' || st === 'locked' ? ' style="color:#dc2626;"' : '') + '>' + escVal(GR_PIN_LABEL[st] || st) + '</span>' +
    (p && !self ? ' <button class="btn-sm" onclick="grAdmPinReset(\'' + escAttrVal(p.user_id) + '\')" title="Махни ПИН-а — при следващото отваряне човекът задава нов">↺ Нулирай</button>' : '');
}
function grAdmPinReset(uid){
  var p = ((grAdm && grAdm.pins) || []).filter(function(x){ return x.user_id === uid; })[0];
  if(!p || !confirm('Да нулирам ПИН-а за графика на ' + (p.email || 'този човек') + '? При следващото отваряне задава нов.')) return;
  return grApi('pin_reset', { user_id: uid }).then(function(res){
    if(!res.ok){ toast('ПИН-ът не е нулиран: ' + grErrText(res), '#dc2626'); return; }
    toast('✔ ПИН-ът на ' + (res.data.email || p.email) + ' е нулиран.');
    return grAdminLoad();
  });
}
/* „🔑 Смени моя ПИН“ — сегашният (брои се като опит) и новият два пъти. Полетата: в картата в
   Администрация — gr-pinch-*; в прозореца от таба „📆 График“ — gr-pinm-* (03.12.2026), за да не се
   смесят, ако и двете са в страницата. */
function grPinChangeHtml(pfx, noTitle){
  pfx = pfx || 'gr-pinch';
  var box = function(id, ph){ return '<input class="fi" type="password" inputmode="numeric" autocomplete="off" maxlength="6" id="' + id + '" placeholder="' + ph + '" style="max-width:120px;">'; };
  return (noTitle ? '' : '<div style="margin:12px 0 4px;font-weight:600;">🔑 Смени моя ПИН</div>') + '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;' + (noTitle ? 'margin-top:10px;' : '') + '">' +
    box(pfx + '-old', 'сегашен') + box(pfx + '-new', 'нов') + box(pfx + '-new2', 'нов още веднъж') +
    '<button class="btn-sm" onclick="grPinChange(\'' + pfx + '\')">Смени</button></div>';
}
function grPinChangeOpen(){
  var old = document.getElementById('gr-pin-modal');
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-pin-modal"><div class="modal"><h3>🔑 Смени моя ПИН</h3>' +
    '<div style="font-size:13px;color:#64748b;">ПИН-ът е от 4 до 6 цифри. Сегашният се брои като опит — 5 грешни заключват за 15 мин.</div>' +
    grPinChangeHtml('gr-pinm', true) +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-pin-modal\')">Затвори</button></div></div></div>');
  var f = document.getElementById('gr-pinm-old'); if(f && f.focus) f.focus();
}
function grPinChange(pfx){
  pfx = pfx || 'gr-pinch';
  var o = String(v(pfx + '-old') || '').trim(), n = String(v(pfx + '-new') || '').trim(), n2 = String(v(pfx + '-new2') || '').trim();
  if(!/^[0-9]{4,6}$/.test(o) || !/^[0-9]{4,6}$/.test(n)){ toast('ПИН-ът е от 4 до 6 цифри.', '#dc2626'); return; }
  if(n !== n2){ toast('Новите ПИН-ове не съвпадат.', '#dc2626'); return; }
  return grApi('pin_change', { old: o, pin: n }).then(function(res){
    [pfx + '-old', pfx + '-new', pfx + '-new2'].forEach(function(id){ var f = document.getElementById(id); if(f) f.value = ''; });
    if(!res.ok){ toast('ПИН-ът не е сменен: ' + grErrText(res), '#dc2626'); if(res.data && res.data.reason === 'pin_blocked'){ closeModal('gr-pin-modal'); grPinLock(); } return; }
    if(pfx === 'gr-pinm') closeModal('gr-pin-modal');
    toast('🔑 ПИН-ът е сменен.');
  });
}
/* „📜 Кой отваря“ (етап В) — grafik_audit, само admin; зарежда се при натискане. */
var GR_AUDIT_LABEL = {
  grafik_staff_pair: '⚭ втори договор', grafik_staff_unpair: '✂ раздели договорите', grafik_staff_official: '📄 официално на обект',
  grafik_unlock: '🔓 отключи', grafik_view_month: '👁 график', grafik_view_overview: '👁 обзор', grafik_view_staff: '👁 персонал', grafik_view_changes: '👁 промени', grafik_view_egn: '👁 ЕГН (маски)', grafik_egn_set: '🔐 ЕГН сменено', grafik_egn_import: '🔐 ЕГН импорт',
  grafik_view_salary: '👁 заплати', grafik_salary_set: '💶 заплата — записа / потвърди', grafik_salary_propose: '💶 предложи заплата', grafik_salary_move: '💶 заплатата мина с преместения',
  grafik_view_bonus: '👁 бонуси', grafik_bonus_propose: '💰 предложи бонус', grafik_bonus_withdraw: '💰 оттегли предложение за бонус', grafik_bonus_accept: '💰 прие бонус', grafik_bonus_reject: '💰 отказа бонус', grafik_bonus_grant: '💰 начисли бонус',
  grafik_print: '🖨 печат', grafik_print_presence: '🖨 присъствена', grafik_print_changes: '🖨 промени', grafik_export_trz: '📥 файл за ТРЗ', grafik_export_presence: '📥 присъствена',
  grafik_pin_set: '🔑 зададе ПИН', grafik_pin_fail: '✕ грешен ПИН', grafik_pin_change: '🔑 смени ПИН', grafik_pin_change_fail: '✕ грешен ПИН (смяна)', grafik_pin_reset: '↺ нулира ПИН',
  // Пакет 2А — „✅ Днес“
  grafik_view_daily: '👁 днес', grafik_daily_save: '✅ отбеляза деня', grafik_daily_correct: '✎ корекция на деня', grafik_daily_resolve: '✅ уточни отсъствие',
  // Т.4 — „Смени и букви“
  grafik_letter_create: '🕐 нова буква', grafik_letter_update: '🕐 смени буква', grafik_letter_delete: '🕐 махна буква на магазин',
  grafik_code_create: '🕐 нов код', grafik_code_update: '🕐 смени код',
  // 03.12.2026 — всички събития на grafik-api с етикет (tests/grafik-pin.test.js, т.11, сверява списъка)
  grafik_view_daily_range: '👁 лист за подпис', grafik_print_daily: '🖨 лист за подпис', grafik_print_presence_today: '🖨 присъствена към днес',
  grafik_view_docs: '👁 документи (списък)', grafik_doc_open: '📎 отвори документ', grafik_doc_upload: '📎 качи документ', grafik_doc_delete: '🗑 изтри документ',
  grafik_doc_apply: '📎 нанесе документ в графика', grafik_doc_propose: '📎 предложи на ТРЗ по документ', grafik_doc_accept: '📎 ТРЗ прие предложение', grafik_doc_reject: '📎 ТРЗ отказа предложение',
  grafik_doc_process: '📎 отбеляза документ „обработен“', grafik_doc_unprocess: '📎 върна документ „не е обработен“', grafik_doc_orphans_clean: '🧹 изчисти файлове без запис',
  grafik_view_sdocs: '👁 документи на персонала (списък)', grafik_sdoc_open: '📎 отвори документ на служител', grafik_sdoc_upload: '📎 качи документ на служител', grafik_sdoc_delete: '🗑 изтри документ на служител',
  grafik_sdoc_process: '📎 отбеляза документ на служител „обработен“', grafik_sdoc_unprocess: '📎 върна документ на служител „не е обработен“', grafik_sdoc_orphans_clean: '🧹 изчисти файлове без запис (персонал)',
  grafik_export_zip: '📦 ZIP с одобрените', grafik_export_summary: '📊 обобщение', grafik_report_people: '📤 отчет по хора',
  grafik_submit: '📤 подаде графика', grafik_approve_regional: '✔ одобри работния (стъпка 1)', grafik_approve: '✔✔ одобри официалния и присъствената (стъпка 2)', grafik_return: '↩ върна с коментар', grafik_reopen: '↩ върна в чернова', grafik_return_mail: '📧 писмо при връщане', grafik_submit_notify: '📧 известие до регионалния (подаден)', grafik_approve_regional_notify: '📧 известие до ТРЗ (одобрен от регионалния)', grafik_approve_trz_notify: '📧 известие до обекта (одобрен от ТРЗ)',
  grafik_change_create: '✎ нова промяна', grafik_change_update: '✎ смени промяна', grafik_change_delete: '✎ махна промяна',
  grafik_period_create: '📅 нов период на отсъствие', grafik_period_update: '📅 смени период на отсъствие', grafik_period_delete: '📅 махна период на отсъствие',
  grafik_change_trz: '🧾 отразено в ТРЗ', grafik_change_trz_undo: '🧾 махна „отразено в ТРЗ“',
  grafik_correction_open: '✏️ започна корекция на одобрен график', grafik_correction_save: '💾 записа корекция (официалният е сменен)', grafik_correction_submit: '✏️ подаде корекция на ТРЗ', grafik_correction_return: '↩ върна корекция с коментар',
  grafik_correction_approve: '✔✔ одобри корекция', grafik_correction_cancel: '✕ отказа корекция', grafik_correction_notify: '📧 известие за корекция',
  grafik_correction_info_notify: '📧 сведение до регионалния (корекция)', grafik_correction_approve_notify: '📧 известие до обекта (одобрена корекция)',
  grafik_work_fix: '✎ корекция в работния след подаване',
  grafik_official_fix_create: '✏️ поправка от ТРЗ', grafik_official_fix_update: '✏️ промени поправка от ТРЗ', grafik_official_fix_delete: '↩ махна поправка от ТРЗ',
  grafik_official_fixes_bulk: '✏️ масова поправка от ТРЗ',
  grafik_official_fixes_auto_removed: '🧹 при подаване — махнати остарели поправки на ТРЗ',
  grafik_staff_create: '👥 нов служител', grafik_staff_update: '👥 смени служител', grafik_staff_move: '👥 премести служител', grafik_staff_under_norm: '👥 разрешено под нормата',
  grafik_sector_create: '🗂 нов сектор', grafik_sector_update: '🗂 смени сектор', grafik_sector_store_update: '🗂 скри / покажи сектор',
  grafik_common_sector_create: '🗂 нов общ сектор', grafik_common_sector_update: '🗂 смени общ сектор',
  grafik_position_create: '🧑‍💼 нова длъжност', grafik_position_update: '🧑‍💼 смени длъжност', grafik_position_store: '🧑‍💼 длъжност за обект',
  grafik_admin_save: '⚙ запис в настройките', grafik_admin_delete: '⚙ махна от настройките',
  grafik_regime_set: '📅 режим по заповед', grafik_regime_clear: '📅 режим по подразбиране',
  grafik_access_add: '🔐 даде достъп', grafik_access_set: '🔐 смени достъп', grafik_access_remove: '🔐 махна достъп',
  grafik_notify_extra_add: '📨 добави получател на писмата', grafik_notify_extra_remove: '📨 махна получател на писмата'
};
function grAdmAuditHtml(){
  return '<div style="margin:16px 0 4px;font-weight:600;">📜 Кой отваря графика</div>' +
    '<div style="font-size:11px;color:#64748b;margin-bottom:4px;">Кой, кога, кой обект и месец — без съдържанието. Едно и също отваряне се записва веднъж на 10 мин. Пази се 2 години.</div>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">' +
      '<input class="fi" id="gr-aud-email" placeholder="имейл (по избор)" style="flex:2;min-width:160px;">' +
      '<input class="fi" id="gr-aud-store" placeholder="обект (по избор)" style="flex:1;min-width:120px;">' +
      '<select class="fi" id="gr-aud-days" style="flex:0 0 auto;"><option value="1">1 ден</option><option value="7">7 дни</option><option value="30" selected>30 дни</option><option value="90">90 дни</option></select>' +
      '<button class="btn-sm" onclick="grAdmAuditLoad()">Покажи</button></div><div id="gr-aud-out"></div>';
}
function grAdmAuditLoad(){
  var out = document.getElementById('gr-aud-out');
  if(!out) return;
  out.innerHTML = '<div style="color:#94a3b8;font-size:12px;padding:6px;">⏳</div>';
  return grApi('audit_list', { email: v('gr-aud-email') || '', store: v('gr-aud-store') || '', days: +v('gr-aud-days') || 30 }).then(function(res){
    if(!res.ok){ out.innerHTML = '<div style="color:#dc2626;">' + escVal(grErrText(res)) + '</div>'; return; }
    var rows = (res.data.rows || []).map(function(e){
      return '<tr' + (e.success === false ? ' style="color:#dc2626;"' : '') + '><td style="white-space:nowrap;">' + escVal(grFmtAt(e.at)) + '</td><td>' + escVal(e.user_email || '') + '</td><td>' + escVal(e.grafik_kind || '') + '</td>' +
        '<td>' + escVal(GR_AUDIT_LABEL[e.event] || e.event) + (e.success === false ? ' — отказ' : '') +
          (e.details && (e.event === 'grafik_regime_set' || e.event === 'grafik_regime_clear') && Array.isArray(e.details.stores) ? ' <span class="gr-aud-rg" style="color:#1d4ed8;">· ' +
            escVal((e.details.regime ? e.details.regime + ' — ' : '') + e.details.stores.join(', ') + (e.details.basis ? ' (' + e.details.basis + ')' : '')) + '</span>' : '') +   // 22.12.2026
          (e.details && e.event === 'grafik_official_fixes_bulk' ? ' <span class="gr-aud-fb" style="color:#0f766e;">· ' + escVal((e.details.op === 'delete' ? 'върнато изчисленото' : 'поправени') + ' — ' + grFixN(+e.details.count || 0) + (e.details.reason ? ' (' + e.details.reason + ')' : '')) + '</span>' : '') +   // 24.12.2026
          (e.details && e.details.off_season === true ? ' <span class="gr-aud-os" style="color:#b45309;">· ⚠ извън сезона: ' + escVal(e.details.off_season_reason || '') + '</span>' : '') +   // т.4, 02.12.2026
          '</td><td>' + escVal(e.store_name || '') + '</td><td>' + escVal(e.month || '') + '</td></tr>';
    });
    out.innerHTML = '<div style="font-size:11px;color:#64748b;margin:4px 0;">' + rows.length + ' записа за ' + res.data.days + ' дни' + (rows.length >= 1000 ? ' (първите 1000)' : '') + '</div>' +
      grAdmTable('gr-aud-tbl', ['Кога', 'Кой', 'Роля', 'Какво', 'Обект', 'Месец'], rows);
  });
}
function grAdmCompany(id){ var c = (grAdm.data.companies || []).filter(function(x){ return x.id === id; })[0]; return c ? c.name : '—'; }
function grAdmVtr(id){ var x = (grAdm.data.vtrs || []).filter(function(y){ return y.id === id; })[0]; return x ? x.name : '—'; }
function grAdmPeriod(r){ return (r.valid_from ? fmtDate(r.valid_from) : '…') + ' – ' + (r.valid_to ? fmtDate(r.valid_to) : '…'); }
function grAdmTable(id, head, rows){
  return '<div class="tbl-wrap"><table id="' + id + '"><thead><tr>' + head.map(function(t){ return '<th>' + t + '</th>'; }).join('') + '</tr></thead><tbody>' +
    (rows.length ? rows.join('') : '<tr><td colspan="' + head.length + '" style="color:#94a3b8;">няма</td></tr>') + '</tbody></table></div>';
}
function grAdmEditBtn(t, id){ return '<button class="btn-sm" onclick="grAdmEdit(\'' + t + '\',\'' + escAttrVal(id) + '\')">✏️</button>'; }
var grAdmEmail = '';   // своят имейл — без „✕ Махни“ (grafik-api access_remove го отказва; 20.11.2026)
function grAdminRender(){
  var card = document.getElementById('gr-admin-card');
  if(!card || !grAdm) return;
  var d = grAdm.data;
  /* Упълномощеният да нулира ПИН (без admin) — само списъкът с ПИН-овете и „Смени моя ПИН“. */
  if(!grAdm.full){
    card.innerHTML = '<div class="card-title">📆 График — ПИН-ове</div>' +
      '<div style="font-size:12px;color:#64748b;">Можеш да нулираш ПИН-а за графика на колега, който го е забравил или заключил. Всяко нулиране се записва в одита.</div>' +
      grAdmAccessHtml(true) + grPinChangeHtml();
    return;
  }
  var h = '<div class="card-title">📆 График</div>' +
    '<div style="font-size:12px;color:#64748b;">Работен график (в разработка). Всяка промяна минава през grafik-api и се записва в одита. Собствения си имейл не променяш оттук.</div>' +
    grAdmAccessHtml(false) +
    '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:8px;">' +
      '<input class="fi" id="gr-adm-email" placeholder="имейл" style="flex:2;min-width:180px;">' +
      '<select class="fi" id="gr-adm-role" style="flex:0 0 auto;">' + GR_ROLES.map(function(r){ return '<option value="' + r + '">' + escVal(GR_ROLE_LABEL[r]) + '</option>'; }).join('') + '</select>' +
      '<input class="fi" id="gr-adm-note" placeholder="бележка (по избор)" style="flex:2;min-width:140px;">' +
      '<button class="btn btn-green" onclick="grAdmAccessAdd()">➕ Добави</button></div>' +
    grAdmExtraHtml() +
    grPinChangeHtml() + grAdmAuditHtml();
  h += '<div style="margin:16px 0 4px;font-weight:600;">🏢 Дружества <button class="btn-sm" onclick="grAdmEdit(\'companies\')">➕ Дружество</button></div>' +
    grAdmTable('gr-adm-companies', ['Име', 'ЕИК', 'МОЛ', 'Адрес', ''], (d.companies || []).map(function(c){
      return '<tr><td>' + escVal(c.name || '') + '</td><td>' + escVal(c.eik || '') + '</td><td>' + escVal(c.mol || '') + '</td><td' + (c.addr ? '' : ' style="color:#dc2626;"') + '>' + escVal(c.addr || 'липсва') + '</td><td>' + grAdmEditBtn('companies', c.id) + '</td></tr>';
    }));
  h += '<div style="margin:16px 0 4px;font-weight:600;">🏬 Обект → дружество <button class="btn-sm" onclick="grAdmEdit(\'grafik_store_company\')">➕ Връзка</button></div>' +
    grAdmTable('gr-adm-store-company', ['Обект', 'Дружество', 'Име за бланката', 'Адрес', 'Период', ''], (d.grafik_store_company || []).slice().sort(function(a, b){
      return String(a.store_name).localeCompare(String(b.store_name), 'bg') || String(a.valid_from || '').localeCompare(String(b.valid_from || ''));
    }).map(function(s){
      return '<tr><td>' + escVal(s.store_name) + '</td><td>' + escVal(grAdmCompany(s.company_id)) + '</td><td>' + escVal(s.blank_name || '') + '</td><td>' + escVal(s.address || '') + '</td><td>' + escVal(grAdmPeriod(s)) + '</td><td>' + grAdmEditBtn('grafik_store_company', s.id) + '</td></tr>';
    }));
  h += '<div style="margin:16px 0 4px;font-weight:600;">📜 ВТР и утвърдил по дружество <button class="btn-sm" onclick="grAdmEdit(\'grafik_company_terms\')">➕ ВТР</button></div>' +
    grAdmTable('gr-adm-terms', ['Дружество', 'ВТР', 'Утвърдил', 'Период', ''], (d.grafik_company_terms || []).map(function(t){
      return '<tr><td>' + escVal(grAdmCompany(t.company_id)) + '</td><td>' + escVal(grAdmVtr(t.vtr_id)) + '</td><td>' + escVal(t.approver || '') + '</td><td>' + escVal(grAdmPeriod(t)) + '</td><td>' + grAdmEditBtn('grafik_company_terms', t.id) + '</td></tr>';
    }));
  h += '<div style="margin:16px 0 4px;font-weight:600;">📅 Допълнителни неработни дни <button class="btn-sm" onclick="grAdmEdit(\'grafik_extra_days\')">➕ Ден</button></div>' +
    grAdmTable('gr-adm-extra', ['Дата', 'Обект', 'Бележка', ''], (d.grafik_extra_days || []).slice().sort(function(a, b){ return String(a.day).localeCompare(String(b.day)); }).map(function(e){
      return '<tr><td>' + escVal(fmtDate(e.day)) + '</td><td>' + escVal(e.store_name || 'всички') + '</td><td>' + escVal(e.note || '') + '</td>' +
        '<td>' + grAdmEditBtn('grafik_extra_days', e.id) + ' <button class="btn-sm" onclick="grAdmExtraDelete(\'' + escAttrVal(e.id) + '\')">✕</button></td></tr>';
    }));
  h += grAdmSectorsHtml();
  h += grAdmPositionsHtml();
  card.innerHTML = h;
}
/* Длъжности (Станислава, 03.12.2026, т.1): общият списък за „Позиция в графика“. Името на длъжност, която
   някой има, не се сменя; изключване — само без хора; скриване за обект — само без хора там (сървърът
   проверява същото). „В дневните сборове“ — в чий ред се брои (едно ниво). */
function grAdmPositionsHtml(){
  var S = grAdm.positions;
  var h = '<div style="margin:16px 0 4px;font-weight:600;">🧑‍💼 Длъжности — общ списък за веригата <button class="btn-sm" id="gr-adm-pos-add" onclick="grAdmPositionEdit(\'\')">➕ Длъжност</button></div>';
  if(!S) return h + '<div id="gr-adm-pos-error" style="color:#dc2626;font-size:12px;">Списъкът не се зареди: ' + escVal(grAdm.positionsErr || '—') + '</div>';
  if(S.missing) return h + '<div id="gr-adm-pos-missing" style="color:#b45309;font-size:12px;">Списъкът още не е в базата (миграцията grafik_positions) — „Персонал“ ползва досегашните 7.</div>';
  var P = S.positions || [], cnt = S.counts || {}, ov = S.overrides || [];
  var nm = {}; P.forEach(function(p){ nm[p.id] = p.name; });
  return h + '<div style="font-size:12px;color:#64748b;">„В дневните сборове“ — в чий ред под графика се брои длъжността (празно — свой ред).</div>' +
    grAdmTable('gr-adm-positions', ['Ред', 'Длъжност', 'В дневните сборове', 'Хора', 'Скрита в', ''], P.map(function(p){
      var by = cnt[p.name] || {}, stores = Object.keys(by).sort(function(a, b){ return a.localeCompare(b, 'bg'); });
      var tot = stores.reduce(function(a, k){ return a + by[k]; }, 0);
      var hid = ov.filter(function(o){ return o.position_id === p.id && o.hidden; }).map(function(o){ return o.store_name; }).sort(function(a, b){ return a.localeCompare(b, 'bg'); });
      return '<tr id="gr-adm-pos-' + escAttrVal(p.id) + '" style="' + (p.active ? '' : 'color:#94a3b8;') + '"><td>' + escVal(String(p.sort_order)) + '</td><td>' + escVal(p.name) + (p.active ? '' : ' (изключена)') + '</td>' +
        '<td>' + escVal(p.daily_group_id ? '→ ' + (nm[p.daily_group_id] || '?') : '') + '</td>' +
        '<td title="' + escAttrVal(stores.map(function(k){ return k + ' ' + by[k]; }).join(', ')) + '">' + tot + '</td>' +
        '<td style="font-size:12px;">' + escVal(hid.join(', ')) + '</td>' +
        '<td><button class="btn-sm" onclick="grAdmPositionEdit(\'' + escAttrVal(p.id) + '\')">✏️</button></td></tr>';
    }));
}
function grAdmPosList(){ return (grAdm && grAdm.positions && grAdm.positions.positions) || []; }
function grAdmPositionEdit(id){
  var P = grAdmPosList(), S = grAdm.positions || {};
  var x = id ? P.filter(function(y){ return y.id === id; })[0] : null;
  if(id && !x) return;
  var maxOrd = P.reduce(function(a, y){ return Math.max(a, +y.sort_order || 0); }, 0);
  x = x || { id: '', name: '', sort_order: maxOrd + 10, daily_group_id: null, active: true };
  var groups = P.filter(function(y){ return y.active && !y.daily_group_id && y.id !== x.id; });
  var hid = (S.overrides || []).filter(function(o){ return o.position_id === x.id && o.hidden; }).map(function(o){ return o.store_name; });
  var stores = (S.stores || []).filter(function(n){ return hid.indexOf(n) < 0; }).sort(function(a, b){ return a.localeCompare(b, 'bg'); });
  var old = document.getElementById('gr-adm-pos-modal');
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-adm-pos-modal"><div class="modal"><h3>' + (id ? '✏️ Длъжност' : '➕ Длъжност') + '</h3>' +
    '<label style="display:block;margin:6px 0;font-size:13px;">Име <span style="color:#64748b;font-size:11px;">(не се сменя, ако някой я има)</span><br><input id="gr-adm-pos-name" type="text" maxlength="60" value="' + escAttrVal(x.name) + '" style="width:100%;"></label>' +
    '<label style="display:block;margin:6px 0;font-size:13px;">Ред<br><input id="gr-adm-pos-ord" type="number" value="' + escAttrVal(String(x.sort_order)) + '" style="width:100%;"></label>' +
    '<label style="display:block;margin:6px 0;font-size:13px;">В дневните сборове се брои в реда на<br><select id="gr-adm-pos-grp" style="width:100%;"><option value="">— свой ред —</option>' +
      groups.map(function(g){ return '<option value="' + escAttrVal(g.id) + '"' + (g.id === x.daily_group_id ? ' selected' : '') + '>' + escVal(g.name) + '</option>'; }).join('') + '</select></label>' +
    (id ? '<label style="display:flex;gap:6px;align-items:center;margin:6px 0;font-size:13px;"><input type="checkbox" id="gr-adm-pos-active"' + (x.active ? ' checked' : '') + '> Активна <span style="color:#64748b;font-size:11px;">(изключва се само без хора)</span></label>' +
      '<div style="margin:10px 0 4px;font-size:13px;font-weight:600;">Скрита за обект</div>' +
      '<div id="gr-adm-pos-hidden" style="font-size:13px;">' + (hid.length ? hid.sort(function(a, b){ return a.localeCompare(b, 'bg'); }).map(function(n){
        return '<span style="display:inline-block;margin:2px 6px 2px 0;">' + escVal(n) + ' <button class="btn-sm gr-adm-pos-unhide" onclick="grAdmPositionHide(\'' + escAttrVal(x.id) + '\',\'' + escAttrVal(n) + '\',false)" title="Върни за обекта">↺</button></span>';
      }).join('') : '<span style="color:#94a3b8;">— никъде</span>') + '</div>' +
      '<div style="display:flex;gap:6px;margin-top:4px;"><select id="gr-adm-pos-store" style="flex:1;">' + stores.map(function(n){ return '<option>' + escVal(n) + '</option>'; }).join('') + '</select>' +
      '<button class="btn-sm" id="gr-adm-pos-hide" onclick="grAdmPositionHide(\'' + escAttrVal(x.id) + '\',v(\'gr-adm-pos-store\'),true)">✕ Скрий</button></div>' : '') +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-adm-pos-modal\')">Откажи</button><button class="btn btn-green" id="gr-adm-pos-save" onclick="grAdmPositionSave(\'' + escAttrVal(id || '') + '\')">Запиши</button></div></div></div>');
}
function grAdmPositionSave(id){
  var cur = id ? grAdmPosList().filter(function(y){ return y.id === id; })[0] : null;
  var name = String(document.getElementById('gr-adm-pos-name').value || '').trim().replace(/\s+/g, ' ');
  var ord = Math.round(+document.getElementById('gr-adm-pos-ord').value);
  if(!name){ toast('Въведи име на длъжността.', '#dc2626'); return; }
  if(!isFinite(ord)){ toast('Редът е число.', '#dc2626'); return; }
  var body = { name: name, sort_order: ord, daily_group_id: v('gr-adm-pos-grp') || null };
  if(cur){
    body.id = id;
    var act = document.getElementById('gr-adm-pos-active');
    if(act) body.active = !!act.checked;
    /* само променените полета — иначе непроменено име пак минава през проверката „някой я има“ */
    if(body.name === cur.name) delete body.name;
    if(body.sort_order === cur.sort_order) delete body.sort_order;
    if(body.daily_group_id === (cur.daily_group_id || null)) delete body.daily_group_id;
    if(body.active === cur.active) delete body.active;
    if(Object.keys(body).length === 1){ closeModal('gr-adm-pos-modal'); return; }
  }
  return grApi('position_save', body).then(function(res){
    if(!res.ok){ toast('Не е записано: ' + grErrText(res), '#dc2626'); return; }
    closeModal('gr-adm-pos-modal');
    toast('Длъжността „' + res.data.position.name + '“ е записана.');
    return grAdminLoad();
  });
}
function grAdmPositionHide(id, store, hidden){
  if(!store) return;
  return grApi('position_store', { position_id: id, store: store, hidden: !!hidden }).then(function(res){
    if(!res.ok){ toast('Не е записано: ' + grErrText(res), '#dc2626'); return; }
    toast(hidden ? 'Скрита за ' + store + '.' : 'Върната за ' + store + '.');
    return grAdminLoad().then(function(){ grAdmPositionEdit(id); });
  });
}
/* т.7 (03.12.2026): общият списък със сектори за веригата — всеки обект го вижда сам. Обектът може
   да скрие общ сектор и да си добави собствен („👥 Персонал“); тук се виждат скритите и броят хора
   по обекти. Изключване — само без хора (сървърът проверява същото). */
function grAdmSectorsHtml(){
  var S = grAdm.sectors;
  var h = '<div style="margin:16px 0 4px;font-weight:600;">🗂 Сектори — общ списък за веригата <button class="btn-sm" id="gr-adm-sec-add" onclick="grAdmSectorEdit(\'\')">➕ Общ сектор</button></div>';
  if(!S) return h + '<div id="gr-adm-sec-error" style="color:#dc2626;font-size:12px;">Списъкът не се зареди: ' + escVal(grAdm.sectorsErr || '—') + '</div>';
  var cnt = S.counts || {}, ov = S.overrides || [];
  return h + '<div style="font-size:12px;color:#64748b;">Без отметка „Следи“ секторът не се брои в „Сектори без човек“. Обектът може да има изключение (в скоби).</div>' +
    grAdmTable('gr-adm-sectors', ['Ред', 'Сектор', 'Следи', 'Хора', 'Скрит в', ''], (S.sectors || []).map(function(x){
      var by = cnt[x.id] || {}, stores = Object.keys(by).sort(function(a, b){ return a.localeCompare(b, 'bg'); });
      var tot = stores.reduce(function(a, k){ return a + by[k]; }, 0);
      var mine = ov.filter(function(o){ return o.sector_id === x.id; });
      var hid = mine.filter(function(o){ return o.hidden; }).map(function(o){ return o.store_name; }).sort(function(a, b){ return a.localeCompare(b, 'bg'); });
      var exc = mine.filter(function(o){ return typeof o.track_coverage === 'boolean' && o.track_coverage !== (x.track_coverage !== false); })
        .map(function(o){ return o.store_name + (o.track_coverage ? ' ✓' : ' ✗'); });
      return '<tr id="gr-adm-sec-' + escAttrVal(x.id) + '" style="' + (x.active ? '' : 'color:#94a3b8;') + '"><td>' + escVal(String(x.sort_order)) + '</td><td>' + escVal(x.name) + (x.active ? '' : ' (изключен)') + '</td>' +
        '<td>' + (x.track_coverage !== false ? '✓' : '✗') + (exc.length ? ' <span style="color:#64748b;font-size:11px;">(' + escVal(exc.join(', ')) + ')</span>' : '') + '</td>' +
        '<td title="' + escAttrVal(stores.map(function(k){ return k + ' ' + by[k]; }).join(', ')) + '">' + tot + '</td>' +
        '<td style="font-size:12px;">' + escVal(hid.join(', ')) + '</td>' +
        '<td><button class="btn-sm" onclick="grAdmSectorEdit(\'' + escAttrVal(x.id) + '\')">✏️</button></td></tr>';
    }));
}
function grAdmSectorEdit(id){
  var S = (grAdm && grAdm.sectors && grAdm.sectors.sectors) || [];
  var x = id ? S.filter(function(y){ return y.id === id; })[0] : null;
  if(id && !x) return;
  var maxOrd = S.reduce(function(a, y){ return Math.max(a, +y.sort_order || 0); }, 0);
  x = x || { name: '', sort_order: maxOrd + 10, track_coverage: true, active: true };
  var old = document.getElementById('gr-adm-sec-modal');
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-adm-sec-modal"><div class="modal"><h3>' + (id ? '✏️ Общ сектор' : '➕ Общ сектор') + '</h3>' +
    '<label style="display:block;margin:6px 0;font-size:13px;">Име<br><input id="gr-adm-sec-name" type="text" maxlength="60" value="' + escAttrVal(x.name) + '" style="width:100%;"></label>' +
    '<label style="display:block;margin:6px 0;font-size:13px;">Ред<br><input id="gr-adm-sec-ord" type="number" value="' + escAttrVal(String(x.sort_order)) + '" style="width:100%;"></label>' +
    '<label style="display:flex;gap:6px;align-items:center;margin:6px 0;font-size:13px;"><input type="checkbox" id="gr-adm-sec-track"' + (x.track_coverage !== false ? ' checked' : '') + '> Следи покритието</label>' +
    (id ? '<label style="display:flex;gap:6px;align-items:center;margin:6px 0;font-size:13px;"><input type="checkbox" id="gr-adm-sec-active"' + (x.active ? ' checked' : '') + '> Активен <span style="color:#64748b;font-size:11px;">(изключва се само без хора)</span></label>' : '') +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-adm-sec-modal\')">Откажи</button><button class="btn btn-green" id="gr-adm-sec-save" onclick="grAdmSectorSave(\'' + escAttrVal(id || '') + '\')">Запиши</button></div></div></div>');
}
function grAdmSectorSave(id){
  var S = (grAdm && grAdm.sectors && grAdm.sectors.sectors) || [];
  var cur = id ? S.filter(function(y){ return y.id === id; })[0] : null;
  var name = String(document.getElementById('gr-adm-sec-name').value || '').trim().replace(/\s+/g, ' ');
  var ord = Math.round(+document.getElementById('gr-adm-sec-ord').value);
  if(!name){ toast('Въведи име на сектора.', '#dc2626'); return; }
  if(!isFinite(ord)){ toast('Редът е число.', '#dc2626'); return; }
  var body = { name: name, sort_order: ord, track_coverage: !!document.getElementById('gr-adm-sec-track').checked };
  if(cur){
    body.id = id;
    var act = document.getElementById('gr-adm-sec-active');
    if(act) body.active = !!act.checked;
    /* само променените полета — иначе „Име“ без промяна пак би минало през проверката за дубликат */
    if(body.name === cur.name) delete body.name;
    if(body.sort_order === cur.sort_order) delete body.sort_order;
    if(body.track_coverage === (cur.track_coverage !== false)) delete body.track_coverage;
    if(body.active === cur.active) delete body.active;
    if(Object.keys(body).length === 1){ closeModal('gr-adm-sec-modal'); return; }
  }
  return grApi('common_sector_save', body).then(function(res){
    if(!res.ok){ toast('Не е записано: ' + grErrText(res), '#dc2626'); return; }
    closeModal('gr-adm-sec-modal');
    toast('Общият сектор „' + res.data.sector.name + '“ е записан.');
    return grAdminLoad();
  });
}
/* Ролите (27.11.2026): една роля на имейл — „преглед“ (всички обекти, само четене), „ТРЗ“
   (подадените, одобрява), „редакция“ (пише по правата си в портала). Ролята в графика има
   предимство пред портала. „beta“ (преди миграцията grafik_access_roles) = редакция. */
var GR_ROLES = ['view', 'trz', 'edit'];
var GR_ROLE_LABEL = { view: '👁 Преглед', trz: '🧾 ТРЗ', edit: '✏️ Редакция' };
var GR_ROLE_HINT = { view: 'всички обекти и месеци, само четене (и черновите, и персонала)', trz: 'само подадените графици, одобрява, без редакция', edit: 'пише по правата си в портала (admin — всичко, регионален — своите, ръководител — своя)' };
function grAdmRole(a){ return a.list === 'beta' ? 'edit' : a.list; }
function grAdmAccessHtml(readOnly){
  var rows = grAdm.access.slice().sort(function(a, b){
    return GR_ROLES.indexOf(grAdmRole(a)) - GR_ROLES.indexOf(grAdmRole(b)) || String(a.email).localeCompare(String(b.email));
  }).map(function(a){
    var self = String(a.email || '').toLowerCase() === grAdmEmail, role = grAdmRole(a);
    var label = escVal(GR_ROLE_LABEL[role] || role);
    if(readOnly) return '<tr data-email="' + escAttrVal(a.email) + '"><td>' + escVal(a.email) + '</td><td>' + label + '</td><td>' + grAdmPinCell(a) + '</td></tr>';
    var sel = self ? '<span title="Собствената си роля не сменяш оттук">' + label + '</span>'
      : '<select class="fi gr-adm-role-sel" style="padding:2px 4px;" onchange="grAdmAccessSet(\'' + escAttrVal(a.id) + '\',this.value)">' +
        GR_ROLES.map(function(r){ return '<option value="' + r + '"' + (r === role ? ' selected' : '') + '>' + escVal(GR_ROLE_LABEL[r]) + '</option>'; }).join('') + '</select>' +
        /* Може да нулира ПИН-а на други (решение 27.11.2026: Теодор, въпреки че е „Преглед“). Admin с „Редакция“ го може и без отметката. */
        ' <label style="font-size:11px;white-space:nowrap;" title="Може да нулира ПИН-а за графика на другите"><input type="checkbox" class="gr-adm-reset-cb"' + (a.can_reset_pin ? ' checked' : '') +
        ' onchange="grAdmResetFlag(\'' + escAttrVal(a.id) + '\',this.checked)"> нулира ПИН</label>';
    return '<tr data-email="' + escAttrVal(a.email) + '"><td>' + escVal(a.email) + '</td><td>' + sel + '</td><td>' + grAdmPinCell(a) + '</td><td>' + escVal(a.note || '') + '</td><td style="font-size:11px;color:#64748b;">' + escVal(a.created_by || '') + (a.created_at ? ' · ' + escVal(grFmtAt(a.created_at)) : '') + '</td>' +
      '<td>' + (self ? '<span style="font-size:11px;color:#94a3b8;" title="Собствения си имейл не променяш оттук">ти</span>'
        : '<button class="btn-sm" onclick="grAdmAccessRemove(\'' + escAttrVal(a.id) + '\')">✕ Махни</button>') + '</td></tr>';
  });
  return '<div style="margin:10px 0 4px;font-weight:600;">👥 Кой вижда таба „График“ и с каква роля</div>' +
    (readOnly ? '' : '<div style="font-size:11px;color:#64748b;margin-bottom:4px;">' + GR_ROLES.map(function(r){ return '<b>' + escVal(GR_ROLE_LABEL[r]) + '</b> — ' + escVal(GR_ROLE_HINT[r]); }).join(' · ') +
    '. Ролята в графика има предимство пред портала: admin с „Преглед“ не пише.</div>') +
    grAdmTable('gr-adm-access', readOnly ? ['Имейл', 'Роля', 'ПИН'] : ['Имейл', 'Роля', 'ПИН', 'Бележка', 'Добавен', ''], rows);
}
function grAdmResetFlag(id, on){
  return grApi('access_set', { id: id, can_reset_pin: !!on }).then(function(res){
    if(!res.ok) toast('Не е сменено: ' + grErrText(res), '#dc2626');
    return grAdminLoad();
  });
}
function grAdmAccessAdd(){
  var email = String(v('gr-adm-email') || '').trim().toLowerCase(), role = v('gr-adm-role'), note = v('gr-adm-note');
  if(!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email)){ toast('Невалиден имейл.', '#dc2626'); return; }
  return grApi('access_add', { role: role, email: email, note: note }).then(function(res){
    if(!res.ok){ toast('Не е добавен: ' + grErrText(res), '#dc2626'); return; }
    toast('✔ ' + email + ' — ' + (GR_ROLE_LABEL[role] || role) + '.');
    return grAdminLoad();
  });
}
function grAdmAccessSet(id, role){
  var a = ((grAdm && grAdm.access) || []).filter(function(x){ return x.id === id; })[0];
  if(!a) return;
  return grApi('access_set', { id: id, role: role }).then(function(res){
    if(!res.ok){ toast('Ролята не е сменена: ' + grErrText(res), '#dc2626'); return grAdminLoad(); }
    toast('✔ ' + a.email + ' — ' + (GR_ROLE_LABEL[role] || role) + '.');
    return grAdminLoad();
  });
}
function grAdmAccessRemove(id){
  var a = ((grAdm && grAdm.access) || []).filter(function(x){ return x.id === id; })[0];
  if(!a || !confirm('Да махна ' + a.email + ' (' + (GR_ROLE_LABEL[grAdmRole(a)] || a.list) + ') — без достъп до „График“?')) return;
  return grApi('access_remove', { id: id }).then(function(res){
    if(!res.ok){ toast('Не е махнат: ' + grErrText(res), '#dc2626'); return; }
    toast('✔ ' + a.email + ' е махнат.');
    return grAdminLoad();
  });
}
/* „📨 Кой получава писмата за обекта“ (23.12.2026): допълнителни получатели към писмата при подаване и при
   одобрение от ТРЗ (grafik_notify_extra). Ред = имейл + обектите му; не дава право в графика. Само admin. */
function grAdmExtraHtml(){
  var h = '<div id="gr-adm-extra-mail"><div style="margin:16px 0 4px;font-weight:600;">📨 Кой получава писмата за обекта</div>';
  if(!grAdm.extra) return h + '<div id="gr-adm-extra-err" style="color:#dc2626;font-size:12px;">Списъкът не е зареден: ' + escVal(grAdm.extraErr || '') + '</div></div>';
  h += '<div style="font-size:11px;color:#64748b;margin-bottom:4px;">Освен регионалния и управителя: тези хора получават писмата „подаден“ и „одобрен от ТРЗ“ за изброените обекти. Не дава право в графика.</div>';
  var by = {}, order = [];
  (grAdm.extra.rows || []).forEach(function(r){ if(!by[r.email]){ by[r.email] = []; order.push(r.email); } by[r.email].push(r); });
  h += grAdmTable('gr-adm-extra-tbl', ['Имейл', 'Обекти', ''], order.map(function(e){
    var rs = by[e];
    return '<tr data-email="' + escAttrVal(e) + '"><td>' + escVal(e) + (rs[0].name ? '<div style="font-size:11px;color:#64748b;">' + escVal(rs[0].name) + '</div>' : '') +
      (rs[0].active ? '' : '<div class="gr-adm-extra-off" style="font-size:11px;color:#dc2626;">няма активен акаунт — не получава</div>') + '</td><td>' +
      rs.map(function(r){
        return '<span style="display:inline-block;white-space:nowrap;margin:2px 6px 2px 0;">' + escVal(r.store_name) +
          ' <button class="btn-sm" title="Махни само този обект" onclick="grAdmExtraMailRemove(\'' + escAttrVal(r.id) + '\')">✕</button></span>';
      }).join('') + '</td><td><button class="btn-sm" onclick="grAdmExtraMailRemove(\'' + rs.map(function(r){ return escAttrVal(r.id); }).join(',') + '\')">✕ Махни</button></td></tr>';
  }));
  return h + '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:8px;">' +
    '<input class="fi" id="gr-adm-extra-email" placeholder="имейл на активен потребител" style="flex:2;min-width:180px;">' +
    '<button class="btn btn-green" onclick="grAdmExtraMailAdd()">➕ Добави получател</button></div>' +
    '<div id="gr-adm-extra-stores" style="display:flex;flex-wrap:wrap;gap:4px 12px;margin-top:6px;font-size:12px;">' +
    ((grAdm.data && grAdm.data.stores) || []).map(function(n){
      return '<label style="white-space:nowrap;"><input type="checkbox" class="gr-adm-extra-cb" value="' + escAttrVal(n) + '"> ' + escVal(n) + '</label>';
    }).join('') + '</div></div>';
}
function grAdmExtraMailAdd(){
  var email = String(v('gr-adm-extra-email') || '').trim().toLowerCase();
  var stores = Array.prototype.slice.call(document.querySelectorAll('.gr-adm-extra-cb')).filter(function(c){ return c.checked; }).map(function(c){ return c.value; });
  if(!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email)){ toast('Невалиден имейл.', '#dc2626'); return; }
  if(!stores.length){ toast('Избери поне един обект.', '#dc2626'); return; }
  return grApi('notify_extra_add', { email: email, stores: stores }).then(function(res){
    if(!res.ok){ toast('Не е добавен: ' + grErrText(res), '#dc2626'); return; }
    toast('✔ ' + email + ' ще получава писмата за ' + (res.data.added || stores).join(', ') + '.');
    return grAdminLoad();
  });
}
function grAdmExtraMailRemove(idList){
  var ids = String(idList).split(',');
  var rs = ((grAdm && grAdm.extra && grAdm.extra.rows) || []).filter(function(r){ return ids.indexOf(r.id) >= 0; });
  if(!rs.length || !confirm('Да спра писмата до ' + rs[0].email + ' за ' + rs.map(function(r){ return r.store_name; }).join(', ') + '?')) return;
  return grApi('notify_extra_remove', { ids: ids }).then(function(res){
    if(!res.ok){ toast('Не е махнат: ' + grErrText(res), '#dc2626'); return; }
    toast('✔ ' + rs[0].email + ' — махнат за ' + rs.map(function(r){ return r.store_name; }).join(', ') + '.');
    return grAdminLoad();
  });
}
function grAdmExtraDelete(id){
  if(!confirm('Да махна неработния ден?')) return;
  return grApi('admin_delete', { table: 'grafik_extra_days', id: id }).then(function(res){
    if(!res.ok){ toast('Не е махнат: ' + grErrText(res), '#dc2626'); return; }
    return grAdminLoad();
  });
}
/* Един формуляр за четирите таблици (GR_ADM_SPEC); празно поле → null. */
function grAdmEdit(table, id){
  var spec = GR_ADM_SPEC[table];
  if(!spec || !grAdm) return;
  var row = id ? ((grAdm.data[table] || []).filter(function(x){ return x.id === id; })[0] || {}) : {};
  var opts = function(list, cur, empty){
    return (empty ? '<option value="">' + empty + '</option>' : '') + list.map(function(o){ return '<option value="' + escAttrVal(o.v) + '"' + (o.v === cur ? ' selected' : '') + '>' + escVal(o.l) + '</option>'; }).join('');
  };
  var stores = (grAdm.data.stores || []).map(function(n){ return { v: n, l: n }; });
  var companies = (grAdm.data.companies || []).map(function(c){ return { v: c.id, l: c.name }; });
  var vtrs = (grAdm.data.vtrs || []).map(function(c){ return { v: c.id, l: c.name }; });
  var f = spec.fields.map(function(x){
    var cur = row[x.k] == null ? '' : String(row[x.k]), fid = 'gr-adm-f-' + x.k, inp;
    if(x.t === 'store') inp = '<select class="fi" id="' + fid + '">' + opts(stores, cur, '— избери —') + '</select>';
    else if(x.t === 'store_opt') inp = '<select class="fi" id="' + fid + '">' + opts(stores, cur, 'всички обекти') + '</select>';
    else if(x.t === 'company') inp = '<select class="fi" id="' + fid + '">' + opts(companies, cur, '— избери —') + '</select>';
    else if(x.t === 'vtr') inp = '<select class="fi" id="' + fid + '">' + opts(vtrs, cur, '— избери —') + '</select>';
    else inp = '<input class="fi" id="' + fid + '" type="' + (x.t === 'date' ? 'date' : 'text') + '" value="' + escAttrVal(cur) + '">';
    return '<label style="display:block;margin:6px 0;font-size:12px;">' + escVal(x.l) + (x.req ? ' *' : '') + inp + '</label>';
  }).join('');
  var old = document.getElementById('gr-adm-modal');
  if(old) old.parentNode.removeChild(old);
  document.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="gr-adm-modal"><div class="modal"><h3>' + (id ? '✏️ ' : '➕ ') + escVal(spec.title) + '</h3>' + f +
    '<div class="modal-actions"><button class="btn" onclick="closeModal(\'gr-adm-modal\')">Отказ</button>' +
    '<button class="btn btn-green" onclick="grAdmSave(\'' + table + '\',\'' + escAttrVal(id || '') + '\')">Запиши</button></div></div></div>');
}
function grAdmSave(table, id){
  var spec = GR_ADM_SPEC[table], fields = {}, miss = [];
  spec.fields.forEach(function(x){
    var val = String(v('gr-adm-f-' + x.k) || '').trim();
    if(x.req && !val) miss.push(x.l);
    fields[x.k] = val || null;
  });
  if(miss.length){ toast('Попълни: ' + miss.join(', ') + '.', '#dc2626'); return; }
  if(fields.eik && !/^\d{9}(\d{4})?$/.test(fields.eik)){ toast('ЕИК е 9 или 13 цифри.', '#dc2626'); return; }
  if(fields.valid_from && fields.valid_to && fields.valid_to < fields.valid_from){ toast('„До“ е преди „от“.', '#dc2626'); return; }
  return grApi('admin_save', { table: table, id: id || null, fields: fields }).then(function(res){
    if(!res.ok){ toast('Не е записано: ' + grErrText(res), '#dc2626'); return; }
    closeModal('gr-adm-modal');
    toast('✔ Записано.');
    return grAdminLoad();
  });
}

/* ─── „📎 Документи“ (25.12.2026, решение на Тенчо; сесия grafik-dokumenti-1) ───────────────────────────
   Отсъствията за месеца (Б / О / НО, поредни дни на един човек = един ред) и документът към тях. Качват и трият само
   обектът и admin; „Виж“ — и регионалният на обекта, и ТРЗ. Истинската проверка е в grafik-api (canDocRead / canDocWrite);
   всяко отваряне се пише в grafik_audit. Пътят е като в Каса (kasa-docs.js): doc_upload_url → PUT на подписан адрес →
   doc_register; проверката на вида и размера е същата (kasaDocCheck / kasaDocMime). */
var GR_DOC_KIND = { 'Б': ['bolnichen', 'Болничен', 'Б'], 'О': ['otpusk', 'Отпуск', 'О'], 'Н': ['drugo', 'НО', 'НО'] };
var GR_DOC_TYPE_TXT = { bolnichen: 'болничен', otpusk: 'отпуск', drugo: 'НО / друго' };
var grDocs = null;            // { store, month, rows, err, loading } — отговорът на doc_list
var grDocsList = [];          // показаните редове (индексът е в бутоните)
var grDocBusy = {};           // ключът на реда → качва се / записва се
var grDocUp = null;           // името на файла, който се качва; НЕ се чисти от grPinLock — качването продължава и под заключения екран
var grDocsFilter = 'all';     // 'all' | 'no' | 'yes' | 'open' (необработени) | 'prop' (предложенията — ТРЗ и admin)
var grDocForm = null;         // формата: { store, month, staff_id, doc_type, from, to, file, free, busy }
var grDocFree = {};           // id на документа → избраните смени за освободените дни
var grDocRej = null;          // { id, text } — отворен отказ
/* Admin, който е и регионален, е kind „regional“ — за документите остава admin навсякъде (25.12.2026; canDocAdmin в grafik-api). */
function grDocsAdmin(){ return !!grMe && (grMe.kind === 'admin' || (grMe.kind === 'regional' && !!currentUser && currentUser.role === 'admin')); }
function grCanDocs(){
  if(!grMe) return false;
  if(grDocsAdmin() || grMe.kind === 'trz') return true;
  if(grMe.kind !== 'manager' && grMe.kind !== 'regional') return false;
  return (grMe.stores || []).some(function(x){ return x.name === grStore && x.can_edit; });   // регионалният — само своите обекти
}
function grDocsCanWrite(){ return grCanDocs() && (grDocsAdmin() || grMe.kind === 'manager'); }
/* Отсъствията за месеца — GrafikEngine.docsAbs, същото правило като броячите в „🏬 Обекти“ (grafik-api doc_summary). */
function grDocsAbs(){
  var rows = Object.keys(grRows).map(function(id){ return { staff_id: id, letters: grRows[id].letters, locked: grRows[id].locked }; }), mr = grData.month_row;
  var q = grPeoplePresence({ setup: grData.setup, filed: grFiled(), snapshot: mr && mr.snapshot, changes: grChanges || [], fixes: grData.fixes || [], staff: grData.staff, rows: rows }, grMonth);
  return GrafikEngine.docsAbs(q, grData.staff, grMonth);
}
function grDocFits(a, d){ return GrafikEngine.docFits(a, d); }

/* Качен, но незаписан файл (doc_register падна) — червен маркер в реда, не „има документ“. sessionStorage, не localStorage:
   името на файла може да носи лични данни. */
var GR_DOC_PEND = 'grDocPending';
function grDocPendAll(){ try { var a = JSON.parse(sessionStorage.getItem(GR_DOC_PEND) || '[]'); return Array.isArray(a) ? a : []; } catch(e){ return []; } }
function grDocPendSet(path, p){
  var a = grDocPendAll().filter(function(x){ return x.path !== path; });
  if(p) a.push(p);
  try { sessionStorage.setItem(GR_DOC_PEND, JSON.stringify(a)); } catch(e){}
}
function grDocPend(){ var me = (grMe && grMe.email) || ''; return grDocPendAll().filter(function(x){ return x.email === me && x.store === grStore && x.month === grMonth; }); }

function grDocsEnsure(force){
  if(!grCanDocs() || !grData) return Promise.resolve();
  if(!force && grDocs && grDocs.store === grStore && grDocs.month === grMonth) return Promise.resolve();
  var q = grDocs = { store: grStore, month: grMonth, rows: [], loading: true };
  return grApi('doc_list', { store: q.store, month: q.month }).then(function(res){
    if(q !== grDocs) return;
    q.loading = false;
    if(res.ok){ q.rows = res.data.documents || []; q.can_apply = res.data.can_apply; q.can_review = res.data.can_review; q.can_process = res.data.can_process; q.can_delete_done = res.data.can_delete_done; q.orphans = +res.data.orphans || 0; } else q.err = grErrText(res);
    grDocsShow();
  });
}
function grDocsShow(){ if(grView === 'docs' && grData && !grLocked()) grRender(); }
/* ── Етап 2: документът срещу графика. Едно правило с grafik-api (GrafikEngine.docPlan); решава сървърът. ── */
function grDocsStoreOk(){ return !!grDocs && grDocs.store === grStore && grDocs.month === grMonth; }
function grDocCanReview(){ return grDocsStoreOk() && !!grDocs.can_review; }
/* По статуса, не по can_fix: admin, който е и регионален, приема предложения навсякъде (canFixMonth + docAccess на сървъра). */
function grDocCanAccept(){ return grDocCanReview() && !!grData && (grData.status === 'approved_regional' || grData.status === 'approved'); }
function grDocCanApply(){ return grDocsCanWrite() && grDocsStoreOk() && (grFiled() ? typeof grDocs.can_apply === 'boolean' : !!grDocs.can_apply); }
function grDocPlan(d){
  var s = grStaffById(d.staff_id), mate = s ? grPairMate(s) : null, setup = grData && grData.setup;
  if(!setup || !s) return null;
  var two = mate ? (grPairPart(s) === 1 ? [s, mate] : [mate, s]) : [s], ids = two.map(function(x){ return x.id; }), filed = grFiled(), rows;
  if(filed) rows = grFixApply(grChSnapRows(), grFixesOwn()).filter(function(r){ return ids.indexOf(r.staff_id) >= 0; }).map(function(r){ return { staff_id: r.staff_id, vals: r.codes || [] }; });
  else rows = [{ staff_id: ids[0], vals: (grRows[ids[0]] || {}).letters || [] }];
  return GrafikEngine.docPlan({ setup: setup, ym: grMonth, type: d.doc_type, from: d.date_from, to: d.date_to, filed: filed, rows: rows, changes: filed ? grChanges || [] : [],
    others: ((grDocs && grDocs.rows) || []).filter(function(x){ return x.id !== d.id && ids.indexOf(x.staff_id) >= 0 && x.doc_type === d.doc_type; }) });
}
function grDocCellKey(c){ return c.staff_id + '|' + c.day; }
function grDocChosen(plan, free){ return plan.drop.filter(function(c){ return typeof free[grDocCellKey(c)] === 'string'; }); }
function grDocBody(plan, free, apply){
  return { apply: apply, key: GrafikEngine.docKey(plan), free: apply ? grDocChosen(plan, free).map(function(c){ return { staff_id: c.staff_id, day: c.day, value: free[grDocCellKey(c)] }; }) : [] };
}
function grDocPlanText(p){ return GrafikEngine.docNote(p.letter, p.set, p.drop, p.other, grMonth, p.none); }
/* ТРЗ виждат последното подаване и на върнат месец — там предложението го нанася обектът. */
function grDocOpen4Trz(){ return grFiled() && !(grData && grData.reopened); }
/* Кои дни спира проверката („16: О“ → 16.01). */
function grDocErr(res, month){
  var d = [];
  ((res.data && res.data.errors) || []).forEach(function(e){ (e.cells || []).forEach(function(c){ var n = parseInt(c, 10); if(n) d.push({ day: n }); }); });
  return grErrText(res) + (d.length ? ' Дни: ' + GrafikEngine.docDays(d, month || grMonth) + '.' : '');
}
/* Смените за освободения ден: в черновата — буквите, в подадения — официалните кодове за договора и деня. */
function grDocShifts(c){
  var setup = grData.setup, P = GrafikEngine.prepare(setup), iso = grMonth + '-' + grPad(c.day), out;
  if(!grFiled()) out = grAllowedLetters().map(function(L){ return [L, L]; }).filter(function(x){ return GrafikEngine.docWork(P, x[0], false); });
  else {
    var r = grChSnapRows().filter(function(x){ return x.staff_id === c.staff_id; })[0], t = {};
    (setup.codes || []).forEach(function(k){ t[k.code] = k.start_time && k.end_time ? ' (' + String(k.start_time).slice(0, 5) + '–' + String(k.end_time).slice(0, 5) + ')' : ''; });
    out = grFixCodes(setup, (r && +r.hours_per_day) || 8, new Date(iso + 'T00:00:00Z').getUTCDay() === 0, iso).filter(function(k){ return GrafikEngine.docWork(P, k, true); }).map(function(k){ return [k, k + (t[k] || '')]; });
  }
  return out.concat([['', 'почивка']]);
}
function grDocFreeHtml(plan, free, id){
  return plan.drop.map(function(c){
    var v = free[grDocCellKey(c)], s = grStaffById(c.staff_id) || {};
    return '<div class="gr-doc-drop" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:4px;font-size:13px;"><b>− ' + grPad(c.day) + '.' + grMonth.slice(5, 7) + '</b>' +
      (grFiled() && grPairPart(s) ? '<span style="color:#64748b;">' + escVal(s.contract_title || '') + '</span>' : '') + '<span>в графика е ' + escVal(plan.letter) + ', в документа — не. Смяна:</span>' +
      '<select class="gr-doc-free" data-k="' + escAttrVal(grDocCellKey(c)) + '" onchange="grDocSetFree(\'' + escAttrVal(id) + '\',this)"><option value="?">— избери —</option>' +
      grDocShifts(c).map(function(o){ return '<option value="=' + escAttrVal(o[0]) + '"' + (v === o[0] ? ' selected' : '') + '>' + escVal(o[1]) + '</option>'; }).join('') + '</select></div>';
  }).join('');
}
function grDocSetFree(id, el){
  var f = id ? (grDocFree[id] = grDocFree[id] || {}) : grDocForm && grDocForm.free;
  if(!f) return;
  if(el.value === '?') delete f[el.getAttribute('data-k')]; else f[el.getAttribute('data-k')] = el.value.slice(1);
  grDocsShow();
}
/* Какво ще стане: „Нанеси Б на 05–09.01, − 10.01“. */
function grDocDo(plan, free){
  var ch = grDocChosen(plan, free), t = [];
  if(plan.set.length) t.push(plan.letter + ' на ' + GrafikEngine.docDays(plan.set, grMonth));
  if(ch.length) t.push('− ' + GrafikEngine.docDays(ch, grMonth));
  return t.length ? (grFiled() ? 'Предложи на ТРЗ: ' : 'Нанеси ') + t.join(', ') : '';
}
function grDocNew(){ grDocForm = { store: grStore, month: grMonth, staff_id: '', doc_type: 'bolnichen', from: '', to: '', file: null, free: {} }; grDocsShow(); }
function grDocPick(i){
  var a = grDocsList[i];
  if(!a) return;
  grDocForm = { store: grStore, month: grMonth, staff_id: a.staff_id, doc_type: GR_DOC_KIND[a.v][0], from: a.date_from, to: a.date_to, file: null, free: {} };
  grDocsShow();
  var el = document.getElementById('gr-doc-form'); if(el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
}
function grDocFormClose(){ if(grDocForm && grDocForm.busy) return; grDocForm = null; grDocsShow(); }
function grDocFormSet(k, v){ if(!grDocForm || grDocForm.busy || grDocForm.done) return; grDocForm[k] = v; grDocForm.free = {}; grDocOtherLoad(); grDocsShow(); }
/* Документ през два съседни месеца (решение на Тенчо 30.12.2026; напр. отпуск 31.12 – 10.01): записват се два документа — по един за
   месец, с копие на файла; всеки минава през правата и проверките на своя месец. cur — частта в отворения месец, oth — в другия. */
function grDocSplit(f){
  var a = f.from.slice(0, 7), b = f.to.slice(0, 7), last = function(m){ return m + '-' + grPad(GrafikEngine.monthInfo(m, []).days); };
  if(a === b) return { cur: { from: f.from, to: f.to }, oth: null };
  return f.month === a ? { cur: { from: f.from, to: last(a) }, oth: { month: b, from: b + '-01', to: f.to } } : { cur: { from: b + '-01', to: f.to }, oth: { month: a, from: f.from, to: last(a) } };
}
/* Сравнението за другия месец идва от сървъра (doc_plan) — графикът му не е зареден. Стар отговор се пуска. */
function grDocOtherLoad(force){
  var f = grDocForm, sp = f && !grDocFormMiss(f) ? grDocSplit(f) : null;
  if(!f || f.done) return Promise.resolve();
  if(!sp || !sp.oth){ f.other = null; return Promise.resolve(); }
  var q = { store: f.store, month: sp.oth.month, staff_id: f.staff_id, doc_type: f.doc_type, date_from: sp.oth.from, date_to: sp.oth.to }, key = JSON.stringify(q);
  if(!force && f.other && f.other.key === key && !f.other.err) return Promise.resolve();
  var o = f.other = { key: key };
  return grApi('doc_plan', q).then(function(res){
    if(grDocForm !== f || f.other !== o) return;
    if(res.ok){ o.plan = res.data.plan; o.filed = res.data.filed; o.status = res.data.status; o.can_apply = res.data.can_apply; } else o.err = grErrText(res);
    grDocsShow();
  });
}
function grDocOtherTodo(o, m){ return o.can_apply && o.plan.set.length ? (o.filed ? 'Предложи на ТРЗ: ' : 'Нанеси ') + o.plan.letter + ' на ' + GrafikEngine.docDays(o.plan.set, m) : ''; }
function grDocFile(input){
  var f = input.files && input.files[0], bad = f && kasaDocCheck(f);
  if(!f || !grDocForm || grDocForm.busy) return;
  if(bad){ input.value = ''; toast('❌ „' + f.name + '“ — ' + bad + '. Нищо не е записано.', '#dc2626'); return; }
  grDocForm.file = f; grDocsShow();
}
/* Липсва нещо → текст; иначе ''. */
function grDocFormMiss(f){
  var okD = function(d){ return /^\d{4}-\d{2}-\d{2}$/.test(d); };
  if(!f.staff_id) return 'Избери човек.';
  if(!f.from || !f.to) return 'Попълни датите от документа.';
  if(!okD(f.from) || !okD(f.to)) return 'Попълни датите от документа.';
  if(f.from > f.to) return '„От“ е след „до“.';
  var a = f.from.slice(0, 7), b = f.to.slice(0, 7);
  if((a !== grMonth && b !== grMonth) || (a !== b && grShiftMonth(a, 1) !== b)) return 'Поне една от датите е в ' + grMonthLabel(grMonth) + ', а документът е в най-много два съседни месеца.';
  return '';
}
function grDocFormHtml(){
  var f = grDocForm;
  if(!f || f.store !== grStore || f.month !== grMonth || !grDocsCanWrite()) return '';
  var M = grCalc.month, dis = f.busy || f.done ? ' disabled' : '', nx = grShiftMonth(grMonth, 1), lim = ' min="' + grShiftMonth(grMonth, -1) + '-01" max="' + nx + '-' + grPad(GrafikEngine.monthInfo(nx, []).days) + '"';
  var staff = grData.staff.filter(function(s){ return (grPairPart(s) !== 2 || !grPairMate(s)) && GrafikEngine.inMonth(M, s); }).sort(function(a, b){ return String(a.full_name || a.short_name).localeCompare(String(b.full_name || b.short_name), 'bg'); });
  var h = '<div id="gr-doc-form" data-portal-dirty="1" style="border:2px solid #2563eb;border-radius:8px;padding:10px;margin-bottom:10px;"><b>📎 Документ</b>' +
    '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:6px;">' +
    '<select id="gr-doc-staff" style="flex:1;min-width:180px;" onchange="grDocFormSet(\'staff_id\',this.value)"' + dis + '><option value="">— човек —</option>' + staff.map(function(s){ return '<option value="' + escAttrVal(s.id) + '"' + (s.id === f.staff_id ? ' selected' : '') + '>' + escVal(s.full_name || s.short_name) + '</option>'; }).join('') + '</select>' +
    '<select id="gr-doc-type" onchange="grDocFormSet(\'doc_type\',this.value)"' + dis + '>' + [['bolnichen', 'болничен'], ['otpusk', 'отпуск'], ['drugo', 'друго (НО)']].map(function(t){ return '<option value="' + t[0] + '"' + (t[0] === f.doc_type ? ' selected' : '') + '>' + t[1] + '</option>'; }).join('') + '</select>' +
    '<label>от <input type="date" id="gr-doc-from" value="' + escAttrVal(f.from) + '"' + lim + ' onchange="grDocFormSet(\'from\',this.value)"' + dis + '></label>' +
    '<label>до <input type="date" id="gr-doc-to" value="' + escAttrVal(f.to) + '"' + lim + ' onchange="grDocFormSet(\'to\',this.value)"' + dis + '></label></div>' +
    '<div style="margin-top:6px;"><input type="file" id="gr-doc-in" accept="image/*,application/pdf" onchange="grDocFile(this)"' + dis + '>' + (f.file ? ' <span id="gr-doc-fname">📄 ' + escVal(f.file.name) + '</span>' : '') + '</div>';
  var miss = grDocFormMiss(f), sp = miss ? null : grDocSplit(f), plan = miss ? null : grDocPlan({ staff_id: f.staff_id, doc_type: f.doc_type, date_from: sp.cur.from, date_to: sp.cur.to }), b = [];
  var btn = function(id, txt, apply, on, main){ return '<button class="btn-sm" id="' + id + '"' + (main ? ' style="font-weight:600;"' : '') + ' onclick="grDocSend(' + apply + ')"' + (on && f.file && !f.busy && !grDocUp && (!sp || !sp.oth || f.done || (f.other && f.other.plan)) ? '' : ' disabled') + '>' + escVal(txt) + '</button>'; };
  if(!plan) h += '<div id="gr-doc-miss" style="color:#b45309;margin-top:6px;">' + escVal(miss || 'Човекът не е в персонала.') + '</div>';
  else if(sp.oth){
    var o = f.other || {}, canC = grDocCanApply(), t1 = canC ? grDocDo(plan, f.free) : '', t2 = !f.done && o.plan ? grDocOtherTodo(o, sp.oth.month) : '', diffC = plan.set.length + plan.drop.length + plan.other.length + (plan.none ? 1 : 0);
    var part = function(id, m, ok, txt){ return '<div id="' + id + '" style="margin-top:4px;color:' + (ok ? '#16a34a' : '#b45309') + ';"><b>' + escVal(grMonthLabel(m)) + ':</b> ' + escVal(txt) + '</div>'; };
    var say = function(pl, m, filed, d){ return d ? '⚠ графикът не съвпада: ' + GrafikEngine.docNote(pl.letter, pl.set, pl.drop, pl.other, m, pl.none) + (filed && pl.set.length ? ' — отива като предложение до ТРЗ' : '') : '✔ съвпада с документа'; };
    var od = o.plan ? o.plan.set.length + o.plan.drop.length + o.plan.other.length + (o.plan.none ? 1 : 0) : 0;
    h += '<div id="gr-doc-two" style="margin-top:6px;font-size:13px;color:#1e3a8a;">ℹ Документът е през два месеца — записва се по веднъж във всеки, с копие на файла.</div>' +
      part('gr-doc-cur', grMonth, !diffC, say(plan, grMonth, grFiled(), diffC)) + (canC ? grDocFreeHtml(plan, f.free, '') : '') +
      (f.done ? part('gr-doc-oth', sp.oth.month, !f.warn, f.warn || '✔ записан — остава ' + grMonthLabel(grMonth)) : o.err ? part('gr-doc-oth', sp.oth.month, false, '❌ сравнението не се зареди: ' + o.err)
        : !o.plan ? part('gr-doc-oth', sp.oth.month, false, '⏳ сравнява се…') : part('gr-doc-oth', sp.oth.month, !od, say(o.plan, sp.oth.month, o.filed, od)));
    if(o.err) b.push('<button class="btn-sm" id="gr-doc-oth-again" onclick="grDocOtherLoad(true);grDocsShow()">🔄 Опитай пак</button>');
    if(t1 || t2) b.push(btn('gr-doc-apply', [t1, t2].filter(Boolean).join(' · ') + ' и качи', true, true, true));
    b.push(btn('gr-doc-keep', t1 || t2 ? 'Качи без промяна в графика' : 'Качи', false, true, !(t1 || t2)));
  }
  else if(!plan.set.length && !plan.drop.length){
    h += '<div id="gr-doc-cmp" style="margin-top:6px;color:' + (plan.other.length || plan.none ? '#b45309' : '#16a34a') + ';">' + escVal(plan.other.length || plan.none ? '⚠ Графикът не съвпада: ' + grDocPlanText(plan) + ' — не се сменя оттук.' : '✔ Графикът съвпада с документа — само се прикачва.') + '</div>';
    b.push(btn('gr-doc-save', 'Качи', false, true, true));
  } else {
    var todo = grDocDo(plan, f.free), can = grDocCanApply();
    h += '<div id="gr-doc-cmp" style="margin-top:6px;color:#b45309;">⚠ Графикът не съвпада с документа: ' + escVal(grDocPlanText(plan)) + '. Почивните дни остават почивка.' + (grFiled() ? ' Графикът е ' + GR_STAMP_TXT[grData.status] + ' — промяната отива като предложение до ТРЗ.' : '') + '</div>' +
      grRestDocHtml(!grFiled() && plan.set.some(function(c){ return grRestDoc(grMonth + '-' + grPad(c.day), plan.letter); })) + (can ? grDocFreeHtml(plan, f.free, '') : '<div id="gr-doc-ro" style="font-size:13px;">Графикът на този обект го променя обектът — документът се качва с бележка.</div>');
    if(can) b.push(btn('gr-doc-apply', (todo || 'Избери смяна за освободения ден') + (todo ? ' и качи' : ''), true, !!todo, true));
    b.push(btn('gr-doc-keep', 'Качи без промяна в графика', false, true));
  }
  return h + '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">' + b.join('') + '<button class="btn-sm" id="gr-doc-cancel" onclick="grDocFormClose()"' + dis + '>Отказ</button>' + (f.busy ? '<span>⏳ Качва се…</span>' : grDocUp ? '<span id="gr-doc-upwait">⏳ „' + escVal(grDocUp) + '“ още се качва — изчакай.</span>' : '') + '</div></div>';
}
/* Изтекъл ПИН (26.12.2026, сесия grafik-dokumenti-3): започнатото качване е едно — второ не тръгва, докато то не свърши; качен, но
   незаписан файл се довършва с „🔁 Запиши пак“, не с ново качване. */
var GR_DOC_PIN_TXT = 'Въведи ПИН и опитай пак.';
function grPinLocked(){ return !!grMe && grMe.unlocked === false; }
function grDocSend(apply){
  var f = grDocForm;
  if(!f || f.busy || grDocUp || !f.file || grDocFormMiss(f)) return Promise.resolve();
  if(grDocPend().some(function(p){ return p.staff_id === f.staff_id && p.doc_type === f.doc_type && p.file_name === f.file.name && p.size === f.file.size; })){
    toast('„' + f.file.name + '“ вече е качен, но не е записан — натисни „🔁 Запиши пак“.', '#dc2626'); return Promise.resolve();
  }
  var file = f.file, mime = kasaDocMime(file), own = grData, sp = grDocSplit(f), o = f.other;
  if(sp.oth && !f.done && !(o && o.plan)) return Promise.resolve();
  var one = function(month, x){ return { store: f.store, month: month, staff_id: f.staff_id, date_from: x.from, date_to: x.to, doc_type: f.doc_type, file_name: file.name }; };
  var cur = one(f.month, sp.cur), parts = [cur];                                 // другият месец е първи: падне ли, формата остава цяла
  if(sp.oth && !f.done){ parts.unshift(one(sp.oth.month, sp.oth)); parts[0].part = true; }
  var where = function(p){ return sp.oth ? ' за ' + grMonthLabel(p.month) : ''; };
  var fail = function(p, t){ toast('❌ „' + file.name + '“ не е качен' + where(p) + ': ' + t + (f.done ? (f.warn ? ' ' + f.warn : ' ' + grMonthLabel(sp.oth.month) + ' е записан — остава само този месец.') : ' Нищо не е записано.'), '#dc2626'); };
  var noPin = function(){ grDocUp = null; toast('🔒 „' + file.name + '“ не е качен. ' + GR_DOC_PIN_TXT, '#dc2626'); };
  var end = function(){ f.busy = false; grDocUp = null; delete grDocBusy.form; grDocsShow(); };
  f.busy = true; grDocBusy.form = 1; grDocsShow();          // grUnsaved: без тихо обновяване и нова версия, докато се качва
  var urls = [];
  /* Адресите — първо за всички части: сървърът проверява и двата месеца, преди да е качено нещо. */
  var sign = function(k){
    if(k === parts.length) return Promise.resolve(true);
    var p = parts[k], q = { size: file.size, mime: mime }; for(var x in p) if(x !== 'email' && x !== 'part') q[x] = p[x];
    return grApi('doc_upload_url', q, noPin).then(function(res){
      if(grPinLocked()){ noPin(); return false; }            // заключен, докато чакахме адреса — файлът още не е тръгнал
      if(!res.ok){ fail(p, grDocErr(res, p.month)); end(); return Promise.all([grDocStale(res), sp.oth ? grDocOtherLoad(true) : null]).then(function(){ return false; }); }
      urls[k] = res.data; return sign(k + 1);
    });
  };
  var put = function(k){
    var p = parts[k];
    return fetch(urls[k].upload_url, { method: 'PUT', headers: { 'Content-Type': mime, 'x-upsert': 'false' }, body: file }).then(function(r){ return r.ok ? '' : 'грешка ' + r.status; }, function(){ return 'няма връзка'; }).then(function(err){
      if(err){ fail(p, err + '.'); return end(); }
      p.path = urls[k].path; p.size = file.size;
      grDocPendSet(p.path, p);                             // ПРЕДИ doc_register: заключи ли се ПИН-ът, маркерът остава
      return grDocRegister(p).then(function(dead){
        if(k < parts.length - 1){
          if(dead) return Promise.resolve(grDocOtherLoad(true)).then(end);
          if(grPinLocked()) return;
          f.done = p.month; f.warn = p.warn || '';
          return put(k + 1);
        }
        if(!dead && grDocForm === f) grDocForm = null;
        end();
        if(f.warn) toast(f.warn, '#dc2626');               // казаното за другия месец не се скрива от последното съобщение
      });
    });
  };
  return grFlush().then(function(saved){                    // сравнението е със записания график
    if(!saved || own !== grData){ fail(cur, 'първо графикът трябва да се запише.'); return end(); }
    parts.forEach(function(p){
      p.plan = p === cur ? grDocBody(grDocPlan(p), f.free, apply && (!sp.oth || grDocCanApply())) : { apply: apply && !!o.can_apply && o.plan.set.length > 0, key: GrafikEngine.docKey(o.plan), free: [] };
      p.email = (grMe && grMe.email) || '';
    });
    grDocUp = file.name;
    return sign(0).then(function(ok){ if(ok) return put(0); });
  });
}
/* Графикът е друг, отколкото е на екрана → зарежда се наново, формата остава. */
function grDocStale(res){ return res.data && res.data.reason === 'plan_changed' ? grDocsAfter() : Promise.resolve(); }
function grDocsAfter(){ return grPinLocked() ? Promise.resolve() : grFlush().then(function(saved){ return saved ? grLoadMonth() : null; }).then(function(){ return grDocsEnsure(true); }); }   // незаписан ред в мрежата не се губи
/* „Нанеси“ / „Предложи“ за вече качен документ. */
function grDocApply(id){
  var d = grDocsRow(id), plan = d && grDocPlan(d);
  if(!plan || grDocBusy[id]) return Promise.resolve();
  var own = grData;
  grDocBusy[id] = 1; grDocsShow();
  return grFlush().then(function(saved){
    if(!saved || own !== grData){ toast('Първо графикът трябва да се запише.', '#dc2626'); return; }
    return grApi('doc_apply', { document_id: id, plan: grDocBody(grDocPlan(d), grDocFree[id] || {}, true) }).then(function(res){
      if(res.ok){ delete grDocFree[id]; toast(grFiled() ? '📨 Предложено на ТРЗ.' : '✅ Нанесено в графика.'); }
      else toast('Графикът НЕ е променен: ' + grDocErr(res), '#dc2626');
      return grDocsAfter();
    });
  }).then(function(){ delete grDocBusy[id]; grDocsShow(); });
}
function grDocsRow(id){ return ((grDocs && grDocs.rows) || []).filter(function(x){ return x.id === id; })[0] || null; }
function grDocRejOpen(id){ grDocRej = grDocRej && grDocRej.id === id ? null : { id: id, text: '' }; grDocsShow(); }
function grDocReview(id, yes){
  var d = grDocsRow(id), plan = d && grDocPlan(d), reason = yes ? '' : ((grDocRej && grDocRej.id === id && grDocRej.text) || '').trim();
  if(!d || !plan || grDocBusy[id]) return Promise.resolve();
  if(!yes && !reason){ toast('Напиши причина за отказа.', '#dc2626'); return Promise.resolve(); }
  grDocBusy[id] = 1; grDocsShow();
  return grApi('doc_review', yes ? { document_id: id, decision: 'accept', key: GrafikEngine.docKey(GrafikEngine.docItems(plan, d.applied_days)) } : { document_id: id, decision: 'reject', reason: reason }).then(function(res){
    if(res.ok){ if(!yes) grDocRej = null; toast(yes ? '✅ Прието — поправките са в официалния.' : 'Отказано — обектът вижда причината.'); }
    else toast((yes ? 'НЕ е прието: ' : 'НЕ е отказано: ') + grErrText(res), '#dc2626');
    return grDocsAfter();
  }).then(function(){ delete grDocBusy[id]; grDocsShow(); });
}
/* Редът под документа: чака ТРЗ / прието / отказано / не съвпада. */
function grDocStateHtml(d){
  var plan = grDocPlan(d);
  if(!plan) return d.mismatch_note ? '<div class="gr-doc-state" style="color:#b45309;font-size:13px;">⚠ ' + escVal(d.mismatch_note) + '</div>' : '';
  var id = escAttrVal(d.id), busy = grDocBusy[d.id] ? ' disabled' : '', diff = plan.set.length + plan.drop.length + plan.other.length + (plan.none ? 1 : 0), who = d.reviewed_by ? ' · ' + d.reviewed_by + (d.reviewed_at ? ' · ' + grFmtAt(d.reviewed_at) : '') : '';
  var box = function(col, t, more){ return '<div class="gr-doc-state" data-st="' + escAttrVal(d.apply_state || '') + '" style="margin-top:4px;font-size:13px;color:' + col + ';">' + escVal(t) + (more || '') + '</div>'; };
  if(grFiled() && !grDocOpen4Trz() && d.apply_state === 'pending_trz') return box('#64748b', 'графикът е върнат в чернова — промяната я нанася обектът');
  if(grFiled() && d.apply_state === 'pending_trz'){
    var items = GrafikEngine.docItems(plan, d.applied_days), t = items.map(function(c){ return c.now === (plan.letter === 'НО' ? 'Н' : plan.letter) ? '' : grPad(c.day) + '.' + grMonth.slice(5, 7) + ' → ' + (c.now || 'почивка'); }).filter(Boolean);
    var txt = '⏳ чака ТРЗ: ' + (items.length ? (plan.set.length ? plan.letter + ' на ' + GrafikEngine.docDays(plan.set, grMonth) : '') + (plan.set.length && t.length ? '; ' : '') + t.join(', ') : 'официалният вече съвпада'), rv = '';
    if(grDocCanReview()){
      rv = '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:4px;"><button class="btn-sm gr-doc-accept" onclick="grDocReview(\'' + id + '\',true)"' + (grDocCanAccept() ? busy : ' disabled title="Приеми — след одобрението на регионалния"') + '>✔ Приеми</button>' +
        '<button class="btn-sm gr-doc-reject" onclick="grDocRejOpen(\'' + id + '\')"' + busy + '>✕ Откажи</button>' + (grDocCanAccept() ? '' : '<span class="gr-doc-wait">Приеми — след одобрението на регионалния</span>') + '</div>';
      if(grDocRej && grDocRej.id === d.id) rv += '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px;"><input class="gr-doc-reason" maxlength="300" placeholder="Причина (задължителна)" style="flex:1;min-width:160px;" value="' + escAttrVal(grDocRej.text) + '" oninput="grDocRej.text=this.value"><button class="btn-sm gr-doc-reject-go" onclick="grDocReview(\'' + id + '\',false)"' + busy + '>Потвърди отказа</button></div>';
    }
    return box('#1d4ed8', txt, (d.mismatch_note ? '<div style="color:#b45309;">⚠ графикът не съвпада: ' + escVal(d.mismatch_note) + '</div>' : '') + rv);
  }
  var ok = d.apply_state === 'rejected' ? box('#dc2626', '✕ отказано от ТРЗ: ' + (d.reject_reason || '') + who) : grFiled() && d.apply_state === 'accepted' && !plan.set.length ? box('#16a34a', '✔ прието от ТРЗ' + who) : '';
  /* Отказът важи за това подаване — после обектът може да предложи пак (както doc_apply). */
  if(grFiled() && d.apply_state === 'rejected' && !(Date.parse((grData.month_row || {}).submitted_at || '') > Date.parse(d.reviewed_at || ''))) return ok;
  if(!diff) return ok;
  /* Обработен документ обектът не предлага и не нанася наново (doc_apply отказва) — admin може. */
  var free = grDocFree[d.id] || {}, todo = grDocDo(plan, free), can = grDocCanApply() && (!d.processed_at || !!grDocs.can_delete_done) && plan.set.length + plan.drop.length > 0;
  var failed = !grFiled() && !d.apply_state && /НЕ е променен/.test(d.mismatch_note || '');
  return ok + box(failed ? '#dc2626' : '#b45309', failed ? '❌ документът е качен, графикът НЕ е променен — опитай пак: ' + grDocPlanText(plan) : '⚠ графикът не съвпада: ' + grDocPlanText(plan),
    can ? grDocFreeHtml(plan, free, d.id) + '<div style="margin-top:4px;"><button class="btn-sm gr-doc-do" onclick="grDocApply(\'' + id + '\')"' + (todo ? busy : ' disabled') + '>' + escVal(todo || 'Избери смяна за освободения ден') + '</button></div>' : '');
}
/* „✔ Обработен“ / „↩ Не е обработен“ — ТРЗ и admin; решава сървърът (doc_process). */
function grDocProcess(id, done){
  if(grDocBusy[id]) return Promise.resolve();
  grDocBusy[id] = 1; grDocsShow();
  return grApi('doc_process', { document_id: id, done: done }).then(function(res){
    if(res.ok) toast(done ? '✔ Документът е обработен.' : '↩ Документът е необработен.'); else toast('НЕ е записано: ' + grErrText(res), '#dc2626');
    return grDocsEnsure(true);
  }).then(function(){ delete grDocBusy[id]; grDocsShow(); });
}
function grDocOrphansClean(){
  if(!grDocsStoreOk() || !grDocs.orphans || grDocBusy.orphans || !confirm('Да се изтрият ли ' + grDocs.orphans + ' файла без запис? Файловете се махат окончателно.')) return Promise.resolve();
  grDocBusy.orphans = 1;
  return grApi('doc_orphans_clean', { store: grDocs.store, month: grDocs.month }).then(function(res){
    if(res.ok) toast('🧹 Изтрити файлове без запис: ' + res.data.deleted + '.'); else toast('Файловете НЕ са изчистени: ' + grErrText(res), '#dc2626');
    return grDocsEnsure(true);
  }).then(function(){ delete grDocBusy.orphans; grDocsShow(); });
}
function grDocsReload(){ var p = grDocsEnsure(true); grDocsShow(); return p; }
function grDocsSetFilter(v){ grDocsFilter = v; grDocsShow(); }

function grDocProcBtn(d){
  if(!grDocs || !grDocs.can_process) return '';
  var id = escAttrVal(d.id), wait = d.apply_state === 'pending_trz', dis = grDocBusy[d.id] ? ' disabled' : '';
  return d.processed_at ? '<button class="btn-sm gr-doc-undone" onclick="grDocProcess(\'' + id + '\',false)"' + dis + '>↩ Не е обработен</button>'
    : '<button class="btn-sm gr-doc-done-btn" onclick="grDocProcess(\'' + id + '\',true)"' + (wait ? ' disabled title="чака ТРЗ — първо „Приеми“ или „Откажи“"' : dis) + '>✔ Обработен</button>';
}
function grDocLineHtml(d, w){
  var done = !!d.processed_at;
  return '<div class="gr-doc-file" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px;font-size:13px;">' +
    '<span style="flex:1;min-width:140px;overflow-wrap:anywhere;">📄 ' + escVal(d.file_name || 'документ') + ' <span style="color:#64748b;font-size:12px;">' + escVal((d.uploaded_by || '') + (d.uploaded_at ? ' · ' + grFmtAt(d.uploaded_at) : '')) + '</span>' + (d.span ? ' <span class="gr-doc-span" style="color:#1e3a8a;font-size:12px;">целият период: ' + escVal(fmtDate(d.span.from) + ' – ' + fmtDate(d.span.to)) + '</span>' : '') + '</span>' +
    '<button class="btn-sm gr-doc-view" onclick="grDocOpen(\'' + escAttrVal(d.id) + '\')">Виж</button>' +
    grDocProcBtn(d) + (w ? done && !grDocs.can_delete_done ? '<button class="btn-sm gr-doc-del" disabled title="обработен от ТРЗ">Изтрий</button><span class="gr-doc-del-why" style="color:#64748b;font-size:12px;">обработен от ТРЗ</span>'
      : '<button class="btn-sm gr-doc-del" style="color:#dc2626;" onclick="grDocDelete(\'' + escAttrVal(d.id) + '\')">Изтрий</button>' : '') + '</div>' +
    (done ? '<div class="gr-doc-done" style="margin-top:4px;font-size:13px;color:#16a34a;"' + (d.processed_by ? ' title="' + escAttrVal(d.processed_by) + '"' : '') + '>✔ обработен от ТРЗ · ' + escVal(grFmtAt(d.processed_at).slice(0, 10)) + '</div>' : '') + grDocStateHtml(d);
}
function grDocPendHtml(p){
  return '<div class="gr-doc-pend" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px;padding:6px 8px;border:1px solid #dc2626;border-radius:7px;background:#fee2e2;color:#991b1b;font-size:13px;">' +
    '<span style="flex:1;min-width:140px;overflow-wrap:anywhere;">❌ „' + escVal(p.file_name) + '“ не е записан — опитай пак</span>' +
    '<button class="btn-sm gr-doc-retry" onclick="grDocRetry(\'' + escAttrVal(p.path) + '\')"' + (grDocBusy[p.path] ? ' disabled' : '') + '>🔁 Запиши пак</button></div>';
}
function grDocsHtml(){
  if(!grCanDocs()) return '<div class="card" id="gr-docs">Нямаш достъп до документите на този обект.</div>';
  var ready = !!grDocs && grDocs.store === grStore && grDocs.month === grMonth && !grDocs.loading, bad = ready && grDocs.err, w = grDocsCanWrite();
  var docs = ready && !bad ? grDocs.rows : [], pend = grDocPend(), used = {};
  grDocsList = grDocsAbs();
  grDocsList.forEach(function(a){
    a.docs = docs.filter(function(d){ return grDocFits(a, d); }); a.pend = pend.filter(function(p){ return grDocFits(a, p); });
    a.docs.forEach(function(d){ used[d.id] = 1; }); a.pend.forEach(function(p){ used[p.path] = 1; });
  });
  var sum = GrafikEngine.docSummary(grDocsList, docs), n = { all: grDocsList.length, no: sum.no, yes: grDocsList.length - sum.no, open: sum.open };   // същите числа като в „🏬 Обекти“
  var isOpen = function(d){ return !d.processed_at; };
  var props = grDocOpen4Trz() ? docs.filter(function(d){ return d.apply_state === 'pending_trz'; }) : [], prop = grDocsFilter === 'prop' && grDocCanReview();
  n.prop = props.length;
  var h = '<div class="card" id="gr-docs"><div class="card-title">📎 Документи към отсъствията — ' + escVal(grStore + ', ' + grMonthLabel(grMonth)) + '</div>' +
    '<div id="gr-docs-bar" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;">' + [['all', 'Всички'], ['no', '⚠ Без документ'], ['yes', '✔ С документ'], ['open', '⏳ Необработени']].concat(ready && !bad && grDocCanReview() ? [['prop', '📨 Предложения']] : []).map(function(f){
      return '<button class="filter-btn' + (grDocsFilter === f[0] ? ' active' : '') + '" data-f="' + f[0] + '" onclick="grDocsSetFilter(\'' + f[0] + '\')">' + f[1] + (bad ? '' : '<span class="gr-doc-n"> (' + (ready ? n[f[0]] : '…') + ')</span>') + '</button>';
    }).join('') + '<button class="btn-sm" id="gr-docs-reload" onclick="grDocsReload()">🔄 Обнови</button>' + (w && ready && !bad ? '<button class="btn-sm" id="gr-doc-new" onclick="grDocNew()">+ Нов документ</button>' : '') + '</div>';
  if(grChErr) h += '<div style="color:#dc2626;margin-bottom:6px;">⚠ „Промени“ не се заредиха — отсъствията може да не са всички. Презареди.</div>';
  if(!ready) return h + '<div style="color:#94a3b8;">⏳ Зареждане...</div></div>';
  if(bad) return h + '<div id="gr-docs-err" style="color:#dc2626;">Документите не се заредиха: ' + escVal(grDocs.err) + '</div></div>';
  var line = function(d){
    var s = grStaffById(d.staff_id);
    return '<div style="margin-top:6px;">' + escVal((s && (s.full_name || s.short_name)) || '—') + ' · ' + escVal(fmtDate(d.date_from) + ' – ' + fmtDate(d.date_to) + ' · ' + (GR_DOC_TYPE_TXT[d.doc_type] || '')) + (d.path ? grDocPendHtml(d) : grDocLineHtml(d, w)) + '</div>';
  };
  if(grDocs.orphans) h += '<div id="gr-docs-orphans" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:8px;color:#b45309;font-size:13px;"><span>⚠ файлове без запис: ' + grDocs.orphans + ' (качени преди повече от денонощие, не са към никой документ)</span><button class="btn-sm" id="gr-docs-clean" onclick="grDocOrphansClean()">Изчисти</button></div>';
  h += grDocFormHtml();
  if(prop) return h + '<div id="gr-docs-props">' + (props.length ? props.map(line).join('') : '<div style="color:#64748b;padding:8px 0;">Няма предложения, които чакат.</div>') + '</div></div>';
  var shown = 0;
  grDocsList.forEach(function(a, i){
    var has = a.docs.length > 0;
    if(grDocsFilter === 'no' ? has : grDocsFilter === 'yes' ? !has : grDocsFilter === 'open' ? !a.docs.some(isOpen) : false) return;
    shown++;
    var k = GR_DOC_KIND[a.v];
    h += '<div class="gr-doc-row" data-key="' + escAttrVal(a.key) + '" data-days="' + a.days + '" style="padding:8px 0;border-top:1px solid #e2e8f0;">' +
      '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;"><b style="min-width:150px;flex:1;">' + escVal(a.name) + '</b>' +
      '<span>' + (a.from === a.to ? grPad(a.from) : grPad(a.from) + '–' + grPad(a.to)) + '.' + grMonth.slice(5, 7) + ' · ' + escVal(grDaysWord(a.days)) + '</span>' +
      '<span style="background:' + (a.v === 'Б' ? GR_GRID_FILL.b : GR_GRID_FILL.o) + ';border-radius:5px;padding:1px 7px;">' + escVal(k[1]) + '</span>' +
      '<span class="gr-doc-st" style="font-weight:600;color:' + (has ? '#16a34a' : '#b45309') + ';">' + (has ? '✔ има документ' : a.pend.length ? '' : '⚠ без документ') + '</span>' +
      (w ? '<button class="btn-sm gr-doc-up" onclick="grDocPick(' + i + ')">Качи</button>' : '') + '</div>' +
      a.pend.map(grDocPendHtml).join('') + a.docs.map(function(d){ return grDocLineHtml(d, w); }).join('') + '</div>';
  });
  if(!shown) h += '<div id="gr-docs-empty" style="color:#64748b;padding:8px 0;">' + (grDocsList.length ? 'Няма отсъствия за този филтър.' : 'Няма отсъствия (Б, О, НО) за месеца.') + '</div>';
  /* Графикът е сменен след качването: документът остава видим (и може да се изтрие), вместо да изчезне. */
  var rest = docs.filter(function(d){ return !used[d.id] && (grDocsFilter !== 'open' || isOpen(d)); }), restP = pend.filter(function(p){ return !used[p.path]; });
  if(rest.length || restP.length){
    h += '<div id="gr-docs-rest" style="margin-top:10px;padding-top:8px;border-top:2px solid #e2e8f0;"><b>Документи без отсъствие в графика</b>';
    h += rest.concat(restP).map(line).join('');
    h += '</div>';
  }
  return h + '</div>';
}
function grDocRegister(p){
  var noPin = function(){ grDocUp = null; toast('🔒 „' + p.file_name + '“ не е записан. ' + GR_DOC_PIN_TXT + ' Файлът чака с „🔁 Запиши пак“.', '#dc2626'); };
  if(grPinLocked() || p.email !== ((grMe && grMe.email) || '')){ noPin(); return Promise.resolve(false); }   // заключен, докато се качваше: маркерът остава
  return grApi('doc_register', { path: p.path, store: p.store, month: p.month, staff_id: p.staff_id, date_from: p.date_from, date_to: p.date_to, doc_type: p.doc_type, file_name: p.file_name, plan: p.plan }, noPin).then(function(res){
    if(res.ok || (res.data && res.data.reason === 'already_registered')){
      grDocPendSet(p.path, null);
      var err = res.ok && res.data.apply_error, ap = !!p.plan && p.plan.apply;
      if(p.part && p.month !== grMonth){ if(err) p.warn = '❌ ' + grMonthLabel(p.month) + ': файлът е качен, графикът НЕ е променен — отвори месеца и опитай пак: ' + err; return false; }
      if(err) toast('❌ „' + p.file_name + '“ е качен, графикът НЕ е променен — опитай пак: ' + err, '#dc2626');
      else toast('✅ „' + p.file_name + '“ е записан.' + (!res.ok || !ap ? '' : (res.data.document || {}).apply_state === 'pending_trz' ? ' Предложението чака ТРЗ.' : (res.data.document || {}).apply_state === 'applied' ? ' Графикът е променен.' : ''));
      return (ap ? grDocsAfter() : grDocsEnsure(true)).then(function(){ return false; });
    }
    /* Отказът е окончателен (правата, файлът, периодът) — повторът няма да помогне; иначе маркерът остава. */
    var dead = res.status === 400 || res.status === 403 || res.status === 404 || res.status === 409;
    if(dead) grDocPendSet(p.path, null);                     // файла го маха сървърът (docOrphan)
    if(p.part && p.month !== grMonth && !dead){ p.warn = '❌ ' + grMonthLabel(p.month) + ': „' + p.file_name + '“ НЕ е записан — отвори месеца и натисни „🔁 Запиши пак“.'; return false; }
    toast('❌ „' + p.file_name + '“ НЕ е записан' + (p.part ? ' за ' + grMonthLabel(p.month) : '') + ': ' + grErrText(res) + (dead ? ' Качи го пак.' : ' Натисни „🔁 Запиши пак“.'), '#dc2626');
    return grDocStale(res).then(function(){ return dead; });
  });
}
function grDocRetry(path){
  var p = grDocPendAll().filter(function(x){ return x.path === path; })[0];
  if(!p || grDocBusy[path]) return Promise.resolve();
  grDocBusy[path] = 1; grDocsShow();
  return grDocRegister(p).then(function(){ delete grDocBusy[path]; grDocsShow(); });
}
/* Разделът се отваря при самия клик (после телефонът го блокира), адресът идва от сървъра — 300 сек. */
function grDocOpen(id){
  var win = null; try { win = window.open('', '_blank'); } catch(e){}
  var shut = function(){ if(win && !win.closed) try { win.close(); } catch(e){} };
  return grApi('doc_url', { document_id: id }, function(){ shut(); toast('🔒 Документът не се отвори. ' + GR_DOC_PIN_TXT, '#dc2626'); }).then(function(res){
    if(!res.ok){ shut(); toast('Документът не се отвори: ' + grErrText(res), '#dc2626'); return; }
    if(win && !win.closed) win.location.href = res.data.url; else window.open(res.data.url, '_blank');
  });
}
function grDocDelete(id){
  var d = ((grDocs && grDocs.rows) || []).filter(function(x){ return x.id === id; })[0];
  if(!d || !confirm('Да се изтрие ли „' + (d.file_name || 'документ') + '“? Файлът се маха окончателно.')) return Promise.resolve();
  return grApi('doc_delete', { document_id: id }).then(function(res){
    if(res.ok) toast(res.data.file_left ? '⚠ Документът е изтрит, но файлът му остана — ТРЗ или admin го чистят от „файлове без запис“ след денонощие.' : '🗑 Документът е изтрит.', res.data.file_left ? '#d97706' : undefined); else toast('Документът НЕ е изтрит: ' + grErrText(res), '#dc2626');
    return grDocsReload();
  });
}

/* ─── „📎“ в „👥 Персонал“: документи на персонала (решения на Тенчо 30.12.2026; сесия grafik-dokumenti-personal) ─────
   Договор, споразумение, прекратяване — към човека, не към отсъствие. Виждат и качват управителят и регионалният (своите
   обекти), ТРЗ и admin; същият кръг като grCanDocs. Трие качилият до обработване, ТРЗ и admin — винаги; решава grafik-api
   (sdoc_*). ТРЗ намира новите от „🏬 Обекти“, без избран месец. „Напуснал на“ не се слага само — бутон след „Прекратяване“. */
var GR_SD_TYPE = { dogovor: 'Трудов договор', sporazumenie: 'Допълнително споразумение', prekratyavane: 'Прекратяване', drugo: 'Друго' };
var grSdOpen = null;          // { id, store } — човекът в отворения прозорец
var grSdForm = null;          // { type, date, note, file, path, busy }; path — качен, но незаписан файл
var grSdBox = null;           // { done, rows, count, err, loading, orphans }
var grSdNew = null;           // { n, err } — броят на необработените
function grSdAll(){ return !!grMe && (grMe.kind === 'trz' || grDocsAdmin()); }
function grSdDocs(s){
  var m = grSdMate(s), l = grStaffX().sd || [];
  return l.filter(function(d){ return d.staff_id === s.id || (!!m && d.staff_id === m.id); });
}
function grSdStaff(id){ return ((grStaffTrz() ? grStaffX().list : grData && grData.staff) || []).filter(function(x){ return x.id === id; })[0] || null; }
function grSdMate(s){ return s.pair_id ? ((grStaffTrz() ? grStaffX().list : grData && grData.staff) || []).filter(function(x){ return x.id !== s.id && x.pair_id === s.pair_id; })[0] || null : null; }
function grSdTdHtml(s){
  var X = grStaffX(), td = '<td class="gr-st-sd" style="white-space:nowrap;">';
  if(!X.sd) return td + (X.sdErr ? '<span style="color:#dc2626;" title="' + escAttrVal(X.sdErr) + '">⚠</span>' : '<span style="color:#94a3b8;">⏳</span>') + '</td>';
  return td + '<button class="btn-sm gr-sd-btn" onclick="grSdShow(\'' + escAttrVal(s.id) + '\')" title="Документи на служителя">📎 ' + grSdDocs(s).length + '</button></td>';
}
/* Клик по фона → същото затваряне като бутона (въпрос при незаписан документ); общият слушател (shared.js) само маха „open“.
   _mouseDownOnBg: влачене от полето навън не е клик по фона. */
function grSdBg(idx, close){
  var m = document.getElementById(idx);
  if(m) m.onclick = function(e){ if(e.target !== m || !_mouseDownOnBg) return; e.stopPropagation(); close(); };
}
function grSdShow(id){
  if(!grCanDocs() || !grSdStaff(id) || (grSdForm && grSdForm.busy)) return;
  grSdOpen = { id: id, store: grStore }; grSdForm = null;
  grSalModal('gr-sd-modal', '<div id="gr-sd-body"></div>', 'width:680px;');
  grSdBg('gr-sd-modal', grSdClose);
  grSdDraw();
}
function grSdClose(){
  if(grSdForm && grSdForm.busy){ toast('Файлът още се качва — изчакай.', '#d97706'); return; }
  if(grSdForm && (grSdForm.file || grSdForm.note) && !confirm('Документът не е записан. Да се затвори ли?')) return;
  grSdForm = null; grSdOpen = null; closeModal('gr-sd-modal');
}
function grSdDraw(){
  var b = document.getElementById('gr-sd-body'), s = grSdOpen && grSdOpen.store === grStore ? grSdStaff(grSdOpen.id) : null, X = grStaffX();
  if(!b || !s) return;
  var m = document.getElementById('gr-sd-modal');            // маркерът е на самия прозорец — затворен, отпада (portalHasUnsaved)
  if(grSdForm) m.setAttribute('data-portal-dirty', '1'); else m.removeAttribute('data-portal-dirty');
  var docs = X.sd ? grSdDocs(s) : null;
  var h = '<h3>📎 Документи — ' + escVal(s.full_name || s.short_name || '') + '</h3><div class="modal-sub" style="font-size:12px;">' + escVal(grStore) + ' · всяко отваряне и качване се записва</div>';
  if(X.sdErr) h += '<div id="gr-sd-err" style="color:#dc2626;margin:6px 0;">Документите не се заредиха: ' + escVal(X.sdErr) + '</div>';
  if(docs) h += '<div id="gr-sd-list">' + (docs.length ? docs.map(function(d){ return grSdLineHtml(d, s); }).join('') : '<div style="color:#64748b;padding:8px 0;">Няма качени документи.</div>') + '</div>' + grSdLeftHtml(s, docs);
  else if(!X.sdErr) h += '<div style="color:#94a3b8;">⏳ Зареждане…</div>';
  b.innerHTML = h + (grSdForm ? grSdFormHtml() : '<div class="modal-actions"><button class="btn" onclick="grSdClose()">Затвори</button><button class="btn btn-green" id="gr-sd-new" onclick="grSdFormNew()">📎 Качи</button></div>');
}
function grSdDateTxt(d){ return (d.doc_type === 'prekratyavane' ? 'последен ден ' : 'от ') + fmtDate(d.doc_date); }
function grSdDoneHtml(d){ return d.processed_at ? '<span class="gr-sd-done" style="color:#16a34a;font-size:12px;" title="' + escAttrVal(d.processed_by || '') + '">✔ обработен · ' + escVal(grFmtAt(d.processed_at).slice(0, 10)) + '</span>' : '<span class="gr-sd-wait" style="color:#1d4ed8;font-size:12px;">⏳ чака ТРЗ</span>'; }
function grSdBtnsHtml(d){
  var id = escAttrVal(d.id);
  return '<button class="btn-sm gr-sd-view" onclick="grSdUrl(\'' + id + '\')">Виж</button> ' +
    (grSdAll() ? '<button class="btn-sm gr-sd-proc" onclick="grSdProcess(\'' + id + '\', ' + !d.processed_at + ')">' + (d.processed_at ? '↩ Не е обработен' : '✔ Обработен') + '</button> ' : '') +
    (d.can_delete ? '<button class="btn-sm gr-sd-del" style="color:#dc2626;" onclick="grSdDelete(\'' + id + '\')">Изтрий</button>' : '');
}
function grSdLineHtml(d, s){
  var o = d.staff_id === s.id ? s : grSdMate(s), part = o && s.pair_id ? grPairPart(o) || o.pair_part : 0;
  return '<div class="gr-sd-doc" data-id="' + escAttrVal(d.id) + '" style="padding:8px 0;border-top:1px solid #e2e8f0;font-size:13px;"><div><b>' + escVal(GR_SD_TYPE[d.doc_type] || d.doc_type) + '</b> · ' + escVal(grSdDateTxt(d)) + (part ? ' <span style="color:#7c3aed;font-size:11px;">⚭ ' + (+part === 1 ? '1-ви' : '2-ри') + ' договор</span>' : '') + ' ' + grSdDoneHtml(d) + '</div>' +
    '<div style="color:#64748b;font-size:12px;overflow-wrap:anywhere;">📄 ' + escVal(d.file_name || 'документ') + ' · ' + escVal(d.uploaded_by || '') + ' · ' + escVal(grFmtAt(d.uploaded_at)) + '</div>' + (d.note ? '<div style="overflow-wrap:anywhere;">' + escVal(d.note) + '</div>' : '') +
    '<div style="margin-top:4px;">' + grSdBtnsHtml(d) + '</div></div>';
}
/* „Сложи „Напуснал на““ — по последното качено прекратяване; записът е през staff_save, с правата на полето. */
function grSdLast(docs){ return docs.filter(function(d){ return d.doc_type === 'prekratyavane'; }).sort(function(a, b){ return a.uploaded_at < b.uploaded_at ? 1 : -1; })[0] || null; }
function grSdLeftHtml(s, docs){
  var d = grSdLast(docs), box = function(t){ return '<div id="gr-sd-left" style="margin:8px 0;padding:8px;border:1px solid #f59e0b;border-radius:7px;background:#fffbeb;font-size:13px;">' + t + '</div>'; };
  if(!d || s.left_on === d.doc_date || !(grStaffTrz() || grCanEditStaff())) return '';
  if(s.pair_id) return box('⚭ Човек с 2 договора — „Напуснал на“ важи и за двата. Ако напуска изцяло, сложи датата от реда му.');
  if(s.hired_on && d.doc_date < s.hired_on) return box('⚠ Датата в прекратяването (' + escVal(fmtDate(d.doc_date)) + ') е преди „Назначен на“ — провери я.');
  return box('„Напуснал на“ ' + (s.left_on ? 'сега е ' + escVal(fmtDate(s.left_on)) + '.' : 'не е сложено.') + ' <button class="btn-sm" id="gr-sd-left-btn" onclick="grSdLeft()">Сложи „Напуснал на“ ' + escVal(fmtDate(d.doc_date)) + '</button>' +
    '<div style="font-size:12px;color:#92400e;margin-top:4px;">В подаден месец дните след датата няма да се броят в официалния и отчета.</div>');
}
function grSdLeft(){
  var s = grSdOpen && grSdOpen.store === grStore ? grSdStaff(grSdOpen.id) : null, d = s && grSdLast(grSdDocs(s)), b = document.getElementById('gr-sd-left-btn');
  if(!d || !b || b.disabled) return Promise.resolve();
  if(grSdForm && grSdForm.busy) return Promise.resolve();
  b.disabled = true;
  return grApi('staff_save', { store: grStore, id: s.id, fields: { left_on: d.doc_date } }).then(function(res){
    if(!res.ok){ b.disabled = false; toast('Не е записано: ' + grErrText(res), '#dc2626'); return; }
    toast('Напуснал на ' + fmtDate(d.doc_date) + ' — записано.');
    s.left_on = d.doc_date; grSdDraw();
    if(grStaffTrz()){ grData = null; grStX = null; if(grView === 'staff') grRender(); return; }
    return grLoadMonth();
  });
}
function grSdFormNew(){ grSdForm = { type: '', date: '', note: '', file: null, path: '', busy: false }; grSdDraw(); }
function grSdFormOff(){ if(grSdForm && grSdForm.busy) return; grSdForm = null; grSdDraw(); }
function grSdSet(k, val){
  if(!grSdForm || grSdForm.busy) return;
  grSdForm[k] = val;
  if(k === 'type') grSdDraw(); else grSdMissShow();
}
function grSdFile(input){
  var f = input.files && input.files[0], bad = f && kasaDocCheck(f);
  if(!f || !grSdForm || grSdForm.busy) return;
  if(bad){ input.value = ''; toast('❌ „' + f.name + '“ — ' + bad + '. Нищо не е записано.', '#dc2626'); return; }
  grSdForm.file = f; grSdForm.path = ''; grSdDraw();
}
function grSdMiss(f){ return !f.type ? 'Избери вид.' : !/^\d{4}-\d{2}-\d{2}$/.test(f.date) ? 'Сложи датата.' : !f.file ? 'Избери файл.' : ''; }
function grSdMissShow(){
  var m = document.getElementById('gr-sd-miss'), b = document.getElementById('gr-sd-save'), t = grSdMiss(grSdForm);
  if(m) m.textContent = t; if(b) b.disabled = !!t || grSdForm.busy;
}
function grSdFormHtml(){
  var f = grSdForm, dis = f.busy ? ' disabled' : '', t = grSdMiss(f);
  return '<div id="gr-sd-form" style="border:2px solid #2563eb;border-radius:8px;padding:10px;margin-top:10px;font-size:13px;">' +
    '<label style="display:block;margin:6px 0;">Вид *<br><select id="gr-sd-type" style="width:100%;" onchange="grSdSet(\'type\', this.value)"' + dis + '><option value="">— избери —</option>' + Object.keys(GR_SD_TYPE).map(function(k){ return '<option value="' + k + '"' + (f.type === k ? ' selected' : '') + '>' + GR_SD_TYPE[k] + (k === 'prekratyavane' ? ' (заповед / споразумение)' : '') + '</option>'; }).join('') + '</select></label>' +
    '<label style="display:block;margin:6px 0;"><span id="gr-sd-date-lbl">' + (f.type === 'prekratyavane' ? 'Последен ден на работа *' : 'В сила от *') + '</span><br><input id="gr-sd-date" type="date" style="width:100%;" value="' + escAttrVal(f.date) + '" onchange="grSdSet(\'date\', this.value)"' + dis + '></label>' +
    '<label style="display:block;margin:6px 0;">Бележка<br><input id="gr-sd-note" type="text" maxlength="500" style="width:100%;" value="' + escAttrVal(f.note) + '" oninput="grSdSet(\'note\', this.value)"' + dis + '></label>' +
    '<label class="btn-sm" style="cursor:pointer;">📎 ' + (f.file ? 'Смени файла' : 'Избери файл') + '<input id="gr-sd-in" type="file" accept="image/jpeg,image/png,application/pdf" style="display:none;" onchange="grSdFile(this)"' + dis + '></label> <span id="gr-sd-fname" style="overflow-wrap:anywhere;">' + (f.file ? escVal(f.file.name) : 'JPG, PNG или PDF, до 15 MB') + '</span>' +
    (f.path ? '<div id="gr-sd-pend" style="color:#dc2626;margin-top:6px;">❌ Файлът е качен, но НЕ е записан — натисни „🔁 Запиши пак“.</div>' : '') +
    '<div id="gr-sd-miss" style="color:#b45309;margin-top:6px;">' + t + '</div>' +
    '<div class="modal-actions"><button class="btn" id="gr-sd-cancel" onclick="grSdFormOff()"' + dis + '>Откажи</button><button class="btn btn-green" id="gr-sd-save" onclick="grSdSend()"' + (t || f.busy ? ' disabled' : '') + '>' + (f.busy ? '⏳ Качва се…' : f.path ? '🔁 Запиши пак' : 'Запиши') + '</button></div></div>';
}
/* sdoc_upload_url → PUT на подписан адрес → sdoc_register. Падне ли само последното, пътят остава във формата: повторът не качва втори файл. */
function grSdSend(){
  var f = grSdForm, o = grSdOpen;
  if(!f || !o || f.busy || grSdMiss(f)) return Promise.resolve();
  var file = f.file, mime = kasaDocMime(file), q = { store: o.store, staff_id: o.id, doc_type: f.type, doc_date: f.date, note: f.note, file_name: file.name };
  var noPin = function(){ delete grDocBusy.sdoc; toast('🔒 „' + file.name + '“ не е записан. ' + GR_DOC_PIN_TXT, '#dc2626'); };
  var end = function(){ f.busy = false; delete grDocBusy.sdoc; if(grSdOpen === o) grSdDraw(); };
  var fail = function(t){ toast('❌ „' + file.name + '“ НЕ е записан: ' + t, '#dc2626'); end(); };
  var plus = function(x){ var r = {}, k; for(k in q) r[k] = q[k]; for(k in x) r[k] = x[k]; return r; };
  f.busy = true; grDocBusy.sdoc = 1; grSdDraw();            // grUnsaved: без тихо обновяване, докато се качва
  var reg = function(){
    return grApi('sdoc_register', plus({ path: f.path }), noPin).then(function(res){
      if(!res.ok && !(res.data && res.data.reason === 'already_registered')){
        if(res.status >= 400 && res.status < 500 && res.status !== 401) f.path = '';   // отказът е окончателен, файла го маха сървърът
        return fail(grErrText(res));
      }
      toast('✅ „' + file.name + '“ е записан.');
      if(grSdForm === f) grSdForm = null;
      end();
      return grSdReload();
    });
  };
  if(f.path) return reg();
  return grApi('sdoc_upload_url', plus({ size: file.size, mime: mime }), noPin).then(function(res){
    if(grPinLocked()) return noPin();
    if(!res.ok) return fail(grErrText(res));
    return fetch(res.data.upload_url, { method: 'PUT', headers: { 'Content-Type': mime, 'x-upsert': 'false' }, body: file }).then(function(r){ return r.ok ? '' : 'грешка ' + r.status + '.'; }, function(){ return 'няма връзка.'; }).then(function(err){
      if(grPinLocked()) return noPin();
      if(err) return fail(err);
      f.path = res.data.path;
      return reg();
    });
  });
}
/* След промяна: списъкът на показания обект, отвореният прозорец и „нови“ за ТРЗ. */
function grSdReload(){
  var x = grView === 'staff' ? grStX : null;
  return Promise.all([x ? grStaffSd(x).then(function(){ grStaffDraw(x); }) : null, grSdBox ? grSdBoxLoad() : null, grView === 'overview' ? grSdCount() : null]);
}
function grSdUrl(id){
  var win = null; try { win = window.open('', '_blank'); } catch(e){}
  var shut = function(){ if(win && !win.closed) try { win.close(); } catch(e){} };
  return grApi('sdoc_url', { document_id: id }, function(){ shut(); toast('🔒 Документът не се отвори. ' + GR_DOC_PIN_TXT, '#dc2626'); }).then(function(res){
    if(!res.ok){ shut(); toast('Документът не се отвори: ' + grErrText(res), '#dc2626'); return; }
    if(win && !win.closed) win.location.href = res.data.url; else window.open(res.data.url, '_blank');
  });
}
function grSdFind(id){ return (grSdBox && grSdBox.rows || []).concat(grStaffX().sd || []).filter(function(d){ return d.id === id; })[0] || null; }
function grSdProcess(id, done){
  return grApi('sdoc_process', { document_id: id, done: !!done }).then(function(res){
    if(res.ok) toast(done ? '✔ Документът е обработен.' : '↩ Документът пак чака ТРЗ.'); else toast('Не е записано: ' + grErrText(res), '#dc2626');
    return grSdReload();
  });
}
function grSdDelete(id){
  var d = grSdFind(id);
  if(!d || !confirm('Да се изтрие ли „' + (d.file_name || 'документ') + '“? Файлът се маха окончателно.')) return Promise.resolve();
  return grApi('sdoc_delete', { document_id: id }).then(function(res){
    if(res.ok) toast(res.data.file_left ? '⚠ Документът е изтрит, но файлът му остана — чисти се от „файлове без запис“ след денонощие.' : '🗑 Документът е изтрит.', res.data.file_left ? '#d97706' : undefined); else toast('Документът НЕ е изтрит: ' + grErrText(res), '#dc2626');
    return grSdReload();
  });
}
/* ── „🏬 Обекти“: новите от всички обекти — ТРЗ и admin, без избран месец. ── */
function grSdBoxTxt(){ return '📎 Документи на персонала' + (!grSdNew ? '' : grSdNew.err ? ' (⚠)' : ' (' + (grSdNew.n ? '⏳ ' : '') + grSdNew.n + ' нови)'); }
function grSdCount(){
  if(!grSdAll()) return Promise.resolve();
  return grApi('sdoc_count', { auto: true }).then(function(res){
    grSdNew = res.ok ? { n: +res.data.open || 0 } : { err: grErrText(res) };
    var b = document.getElementById('gr-sd-box');
    if(b){ b.textContent = grSdBoxTxt(); if(grSdNew.err) b.title = 'Броят не се зареди: ' + grSdNew.err; }
  });
}
function grSdBoxOpen(done){
  if(!grSdAll()) return;
  if(!grSdBox){ grSalModal('gr-sd-box-modal', '<div id="gr-sd-box-body"></div>', 'width:1100px;'); grSdBg('gr-sd-box-modal', grSdBoxClose); }
  grSdBox = { done: !!done, rows: null, orphans: grSdBox ? grSdBox.orphans : 0 };
  return grSdBoxLoad().then(function(){
    var q = grSdBox;
    if(!q || q.orphans) return;
    return grApi('sdoc_orphans', { auto: true }).then(function(res){ if(q === grSdBox && res.ok && res.data.orphans){ q.orphans = res.data.orphans; grSdBoxDraw(); } });
  });
}
function grSdBoxClose(){ grSdBox = null; closeModal('gr-sd-box-modal'); }
function grSdBoxLoad(){
  var q = grSdBox;
  grSdBoxDraw();
  return grApi('sdoc_inbox', { done: q.done }).then(function(res){
    if(q !== grSdBox) return;
    if(res.ok){ q.rows = res.data.documents || []; q.count = +res.data.count || q.rows.length; q.err = ''; } else q.err = grErrText(res);
    grSdBoxDraw();
  });
}
function grSdBoxDraw(){
  var b = document.getElementById('gr-sd-box-body'), q = grSdBox;
  if(!b || !q) return;
  var f = function(done, t){ return '<button class="filter-btn' + (q.done === done ? ' active' : '') + '" onclick="grSdBoxOpen(' + done + ')">' + t + '</button> '; };
  var h = '<h3>📎 Документи на персонала — всички обекти</h3><div style="margin-bottom:8px;">' + f(false, '⏳ Нови') + f(true, '✔ Обработени') + '</div>';
  if(q.orphans) h += '<div id="gr-sd-orphans" style="color:#b45309;font-size:13px;margin-bottom:8px;">⚠ файлове без запис: ' + q.orphans + ' (качени преди повече от денонощие) <button class="btn-sm" id="gr-sd-clean" onclick="grSdClean()">Изчисти</button></div>';
  if(q.err) h += '<div style="color:#dc2626;">Документите не се заредиха: ' + escVal(q.err) + '</div>';
  else if(!q.rows) h += '<div style="color:#94a3b8;">⏳ Зареждане…</div>';
  else if(!q.rows.length) h += '<div style="color:#64748b;padding:8px 0;">' + (q.done ? 'Няма обработени документи.' : 'Няма нови документи.') + '</div>';
  else h += '<div class="tbl-wrap"><table id="gr-sd-tbl"><thead><tr><th>Обект</th><th>Служител</th><th>Вид</th><th>Дата</th><th>Бележка</th><th>Качен</th><th></th></tr></thead><tbody>' + q.rows.map(function(d){
    return '<tr data-id="' + escAttrVal(d.id) + '"><td>' + escVal(d.store_name) + '</td><td>' + escVal(d.staff_name || '—') + '</td><td>' + escVal(GR_SD_TYPE[d.doc_type] || d.doc_type) + '</td><td style="white-space:nowrap;">' + escVal(grSdDateTxt(d)) + '</td><td style="overflow-wrap:anywhere;">' + escVal(d.note || '') + '</td><td style="font-size:12px;">' + escVal(d.uploaded_by || '') + ' · ' + escVal(grFmtAt(d.uploaded_at)) + '</td><td>' + grSdBtnsHtml(d) + '</td></tr>';
  }).join('') + '</tbody></table></div>' + (q.count > q.rows.length ? '<div id="gr-sd-more" style="color:#b45309;font-size:12px;">Показани са последните ' + q.rows.length + ' от ' + q.count + '; останалите — от „👥 Персонал“ на обекта.</div>' : '');
  b.innerHTML = h + '<div class="modal-actions"><button class="btn" onclick="grSdBoxClose()">Затвори</button></div>';
}
function grSdClean(){
  if(!confirm('Файловете без запис се изтриват окончателно. Да продължа ли?')) return Promise.resolve();
  return grApi('sdoc_orphans_clean', {}).then(function(res){
    if(res.ok){ toast('🧹 Изчистени: ' + res.data.deleted); if(grSdBox) grSdBox.orphans = 0; } else toast('Не е изчистено: ' + grErrText(res), '#dc2626');
    grSdBoxDraw();
  });
}
