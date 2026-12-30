// КОПИЕ на grafik-engine.js от корена — не се редактира тук; пише го tools/grafik-engine-copy.js.
var module = { exports: {} };
/* grafik-engine.js — Работен график: изчисленията (етап 1б, 02.11.2026).
   Без DOM, без мрежа, без глобални имена освен GrafikEngine — за да може по-късно
   да се ползва и от grafik-api (claude/open/02-11-grafik-engine-es-module.md).
   Еталон: бланката Работен_график_*_v70.xlsx (Настройки, _авто, ПРОВЕРКА,
   ГРАФИК ЗА ЯВЯВАНЕ). Тест: tests/grafik-engine.test.js.

   Входът за месеца е `setup` от grafik-api (load_month → setup): season
   (Л / З1 / З2), codes [{code,hours,kind}], letter_map [{letter,day_kind,code}],
   extra_days [{day}]. Нищо не е твърдо в кода освен правилата от бланката:
   празниците, ходовете на изравняването и вътрешните часове по буква. */
(function (root) {
  'use strict';
  var E = {};

  /* ── Дати ─────────────────────────────────────────────────────────────── */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }
  function toUtc(s) { return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)); }
  function fromUtc(t) { var d = new Date(t); return ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); }
  function addDays(s, n) { return fromUtc(toUtc(s) + n * 86400000); }
  // 1 = понеделник … 7 = неделя (WEEKDAY(…,2) в Excel)
  function dow(s) { var w = new Date(toUtc(s)).getUTCDay(); return w === 0 ? 7 : w; }
  E.dow = dow;
  // „08:00“ / „08:00:00“ → минути от полунощ; празно → null.
  E.toMin = function (t) {
    if (!t || typeof t !== 'string') return null;
    var m = t.match(/^(\d{1,2}):(\d{2})/);
    return m ? +m[1] * 60 + +m[2] : null;
  };

  // Православен Великден — формулата от Настройки!E2 (юлиански + 13 дни, 1900–2099).
  E.orthodoxEaster = function (y) {
    var a = (19 * (y % 19) + 15) % 30;
    var b = (2 * (y % 4) + 4 * (y % 7) - a + 34) % 7;
    var n = a + b + 114;
    var month = Math.floor(n / 31), day = (n % 31) + 1;
    return addDays(ymd(y, month, day), 13);
  };

  // Празниците на годината (Настройки!F2:F25): официалните дати и „ползваният
  // ден“ — при празник в събота/неделя (или зает от предходния) се взема
  // следващият работен ден: IF(AND(делник, d>prev), d, WORKDAY(MAX(d,prev),1)).
  E.holidays = function (y) {
    var easter = E.orthodoxEaster(y);
    var list = [
      [ymd(y, 1, 1), 'Нова година'], [ymd(y, 3, 3), 'Освобождение'],
      [addDays(easter, -2), 'Велики петък'], [addDays(easter, 1), 'Велики понеделник'],
      [ymd(y, 5, 1), 'Ден на труда'], [ymd(y, 5, 6), 'Гергьовден'], [ymd(y, 5, 24), '24 май'],
      [ymd(y, 9, 6), 'Съединение'], [ymd(y, 9, 22), 'Независимост'],
      [ymd(y, 12, 24), 'Бъдни вечер'], [ymd(y, 12, 25), 'Коледа'], [ymd(y, 12, 26), 'Коледа 2']
    ];
    var prev = null, out = [];
    for (var i = 0; i < list.length; i++) {
      var d = list[i][0], used;
      if (dow(d) < 6 && (prev === null || d > prev)) used = d;
      else {
        used = (prev !== null && prev > d) ? prev : d;
        do { used = addDays(used, 1); } while (dow(used) > 5);
      }
      out.push({ date: d, name: list[i][1], used: used });
      prev = used;
    }
    return out;
  };

  // Неработните дати (NETWORKDAYS(…, Настройки!F2:F30)): официалните + ползваните + допълнителните.
  E.nonWorking = function (y, extraDays) {
    var set = {}, h = E.holidays(y);
    for (var i = 0; i < h.length; i++) { set[h[i].date] = h[i].name; set[h[i].used] = h[i].name; }
    (extraDays || []).forEach(function (e) { var d = typeof e === 'string' ? e : e.day; if (d) set[d] = (e && e.note) || 'неработен ден'; });
    return set;
  };

  // Месецът: дни, ден от седмицата, празник, работни дни, норма (работни дни × 8).
  E.monthInfo = function (ym, extraDays) {
    var y = +ym.slice(0, 4), m = +ym.slice(5, 7);
    var days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    var nw = E.nonWorking(y, extraDays);
    // Ръчно въведените почивни дни (grafik_extra_days; сървърът вече е оставил само общите и тези на обекта).
    // Решение на Тенчо 22.12.2026: те намаляват и ВЪТРЕШНАТА норма (computeRow → wdAll), официалните празници — не.
    var ex = {};
    (extraDays || []).forEach(function (e) { var d = typeof e === 'string' ? e : e && e.day; if (d) ex[d] = true; });
    var dates = [], dws = [], hol = [], extra = [], work = 0;
    for (var d = 1; d <= days; d++) {
      var s = ymd(y, m, d), w = dow(s);
      dates.push(s); dws.push(w); hol.push(nw[s] || ''); extra.push(!!ex[s]);
      if (w <= 5 && !nw[s]) work++;
    }
    var intWork = 0;                                                // делниците без ръчните почивни (вътрешната норма)
    for (d = 0; d < days; d++) if (dws[d] <= 5 && !extra[d]) intWork++;
    return { year: y, month: m, ym: ymd(y, m, 1).slice(0, 7), start: dates[0], end: dates[days - 1], days: days,
      dates: dates, dow: dws, holiday: hol, extra: extra, workDays: work, norm: work * 8, intWorkDays: intWork };
  };

  /* ── Букви и кодове ───────────────────────────────────────────────────── */
  E.WORK_LETTERS = ['ЛД', 'ЗД', 'П', 'В', 'М', 'К'];          // „смяна“ за проверките (бланката)
  // Т.4 (02.12.2026): буквите отпреди екрана „Смени и букви“ — за тях важат константите тук, докато
  // в grafik_letter_map няма стойност. Нова буква (извън списъка) е смяна, ако кодът ѝ е работен / командировка.
  E.KNOWN_LETTERS = E.WORK_LETTERS.concat(['О', 'О4', 'Б', 'НО']);
  E.isWork = function (P, L) { return !!L && (E.WORK_LETTERS.indexOf(L) >= 0 || !!(P && P.extraWork && P.extraWork[L])); };
  /* Т.5 (02.12.2026) — човек с 2 договора (едно дружество, едно ВТР, 2 реда за ТРЗ, норма по договор):
     два реда в grafik_staff с общ pair_id; буквата за деня е на първия (pair_part 1), вторият (pair_part 2)
     я получава оттук. П → П на първия (Д5/1) + В на втория (Д5/2); отсъствието — на двата реда.
     Решение на Тенчо 17.12.2026 (вместо отговор от ТРЗ; отменя „само П, О, Б, НО“ от 02.12): в работния график —
     всяка буква и всяко число, както при всички. В ОФИЦИАЛНИЯ (разпределението е избор на чата — „както ние решим“,
     Тенчо): всеки работен ден влиза при ВСЕКИ от двата договора с обикновената смяна по неговия договор — както П:
     на първия — кодът на „П“ за договора му (Д5/1), на втория — „В“ (Д5/2). „К“ / буква-командировка — „К“ на двата
     реда (в официалния остава командировка, всеки ред — с часовете на договора си, E.codeHours). Отсъствията — както
     досега (О / Б / НО на двата). Изравняване и правила 1–3 / „разрешено под нормата“ — по всеки договор отделно.
     Часовете над официалните остават само в работния (вътрешните): денят на човека = вътрешните на буквата при
     сбора на договорите (E.internalHours при hpd1 + hpd2), разделен между двата реда по договорите (4 + 4 → наполовина;
     E.pairDaySplit) — така и двата реда стигат вътрешната си цел заедно с човека.
     🔒 при двойка — още не. Същото като PAIR_SPLIT / pairLetter в grafik-api. */
  E.PAIR_SPLIT = { '': '', 'П': 'В', 'О': 'О', 'Б': 'Б', 'НО': 'НО' };
  E.PAIR_MAX = 8;
  E.pairPart = function (staff) {
    var n = staff && staff.pair_id ? +staff.pair_part : 0;
    return n === 1 || n === 2 ? n : 0;
  };
  E.pairOk = function (L) { return Object.prototype.hasOwnProperty.call(E.PAIR_SPLIT, L || ''); };
  E.isTrip = function (P, L) { return L === 'К' || !!(P && P.extraWork && P.extraWork[L] === 'trip'); };
  /* О4 = „4 ч. работа + 4 ч. отпуск“ (бланката на ТРЗ, Раднево 11.2026; 02-11-grafik-o4-full-time). При 2 договора
     (решение на Тенчо 17.12.2026): първият — О4 по договора си (Д5/1, както при всички), вторият — „О“ (отпуск;
     целта му пада като при „О“), не Д5/2. Същото като PAIR_HALF в grafik-api. */
  E.PAIR_HALF = { 'О4': 'О' };
  // Буквата на втория договор за деня (17.12.2026): старите (П, О, Б, НО) — както досега; командировка — същата;
  // О4 — „О“ (E.PAIR_HALF); всяка друга стойност (работна буква, число) — работен ден → „В“.
  E.pairLetter = function (L, P) {
    if (E.pairOk(L)) return E.PAIR_SPLIT[L || ''];
    if (Object.prototype.hasOwnProperty.call(E.PAIR_HALF, L)) return E.PAIR_HALF[L];
    return E.isTrip(P, L) ? L : 'В';
  };
  E.pairLetters = function (letters, P) {
    return (letters || []).map(function (L) { return E.pairLetter(L, P); });
  };
  // Новото (17.12.2026) — работен ден на първия с буква / число извън П, О, Б, НО.
  E.pairNew = function (L) { return !!L && !E.pairOk(L) && !Object.prototype.hasOwnProperty.call(E.PAIR_HALF, L); };   // О4 — по старому (своят код и вътрешни)
  // Денят на човека с нова буква / число L1 (на първия) → [първи, втори] точно по договорите (без закръгляне — ЗД/1
  // 10,5 при 4 + 4 → 5,25 + 5,25; иначе единият ред излиза под вътрешната цел, а другият — над; сборът — точно).
  E.pairDaySplit = function (P, L1, h1, h2, w) {
    var all = E.internalHours(P, L1, h1 + h2, w), a = h1 + h2 > 0 ? all * h1 / (h1 + h2) : 0;
    return [a, all - a];
  };
  // Договорът на другия ред; без него — до сбора 8 ч. (E.PAIR_MAX).
  E.mateHpd = function (staff, mate) {
    if (mate && mate.hours_per_day) return +mate.hours_per_day;
    var h = staff && staff.hours_per_day ? +staff.hours_per_day : 8;
    return E.PAIR_MAX - h > 0 ? E.PAIR_MAX - h : h;
  };
  // Вътрешните часове на деня за реда (с двойката, 17.12.2026). mate — другият ред (staff) или null;
  // L1 — при втория ред: буквата на първия за деня (без нея — по своята буква, командировка — договорът).
  E.rowDayInternal = function (P, staff, mate, L, lockedCode, w, L1) {
    var hpd = staff && staff.hours_per_day ? +staff.hours_per_day : 8, part = E.pairPart(staff);
    if (lockedCode === E.MATERNITY) return 0;
    if (part === 1 && E.pairNew(L)) return E.pairDaySplit(P, L, hpd, E.mateHpd(staff, mate), w)[0];
    if (part === 2 && E.pairNew(L1)) return E.pairDaySplit(P, L1, E.mateHpd(staff, mate), hpd, w)[1];
    if (part === 2 && L && E.isTrip(P, L)) return hpd;
    return E.dayInternal(P, hpd, L, lockedCode, w);
  };
  // Число в клетката (колона BD): толкова часа в работния график. От 16.12.2026 (решение на Тенчо — работният
  // график е свободен) — всяко число 0,5 … 24 със стъпка 0,5 (0 и над 24 — не). В официалния: кодът със същите
  // часове (E.hoursCode), иначе обикновената смяна по договора (E.ordinaryCode). Дотогава — 1–12 и до 11,5.
  E.HOURS_RE = /^(?:[1-9]|1\d|2[0-4]|\d,5|1\d,5|2[0-3],5)$/;
  E.isHours = function (v) { return typeof v === 'string' && E.HOURS_RE.test(v); };
  E.hoursVal = function (v) { return E.isHours(v) ? +v.replace(',', '.') : 0; };
  E.dayKind = function (season, w) { return w === 7 ? 'Н' : season; };

  // Подготовка на setup → бързи справочници.
  E.prepare = function (setup) {
    var map = {}, codes = {};
    // Общите редове (hours_per_day NULL) — за 8-часов договор; редовете с договор — само за него
    // (grafik_letter_map.hours_per_day, миграция 20261102095558). Без връщане към общите.
    var byHpd = {};
    // Т.4: вътрешните часове от екрана (по договор: '8' — общите), flex и in_hint по буква.
    var ih = {}, flexOf = {}, hintOf = {};
    (setup.letter_map || []).forEach(function (r) {
      var hk = r.hours_per_day === null || r.hours_per_day === undefined ? '8' : String(+r.hours_per_day);
      if (hk === '8') map[r.letter + '|' + r.day_kind] = r.code;
      else (byHpd[hk] = byHpd[hk] || {})[r.letter + '|' + r.day_kind] = r.code;
      if (r.internal_hours !== null && r.internal_hours !== undefined) (ih[hk] = ih[hk] || {})[r.letter + '|' + r.day_kind] = +r.internal_hours;
      if (hk === '8' && typeof r.flex === 'boolean') flexOf[r.letter + '|' + r.day_kind] = r.flex;
      if (typeof r.in_hint === 'boolean') hintOf[r.letter] = hintOf[r.letter] === false ? false : r.in_hint;
    });
    (setup.codes || []).forEach(function (c) {
      codes[c.code] = { hours: c.hours === null || c.hours === undefined ? null : +c.hours, kind: c.kind || 'work',
        start: E.toMin(c.start_time), end: E.toMin(c.end_time), seasons: Array.isArray(c.seasons) && c.seasons.length ? c.seasons : null };
    });
    /* Число → код (10.12.2026, app_settings.grafik_hours_codes през setup.hours_codes): редовете по реда си;
       остава само ред, чийто код е работен, със същите часове и за сезона на месеца. Няма настройка → няма код
       (числото спира „Подай“, както до 10.12). */
    var hoursCodes = [];
    (setup.hours_codes || []).forEach(function (r) {
      var k = r && r.code ? codes[r.code] : null, h = r ? +r.hours : NaN;
      if (!k || k.kind !== 'work' || !(h > 0) || k.hours !== h) return;
      if (k.seasons && !(setup.season && k.seasons.indexOf(String(setup.season).charAt(0)) >= 0)) return;
      hoursCodes.push({ hours: h, code: r.code, days: Array.isArray(r.days) && r.days.length ? r.days : null });
    });
    // Нова буква (извън E.KNOWN_LETTERS) с работен код / командировка → смяна ('work' / 'trip').
    var extraWork = {};
    (setup.letter_map || []).forEach(function (r) {
      var k = codes[r.code];
      if (E.KNOWN_LETTERS.indexOf(r.letter) < 0 && k && (k.kind === 'work' || k.kind === 'trip')) extraWork[r.letter] = extraWork[r.letter] === 'work' ? 'work' : k.kind;
    });
    // Подсказката 💡: старите букви без изключените (in_hint = false) + новите с in_hint = true.
    var hint = E.HINT_LETTERS.filter(function (L) { return hintOf[L] !== false; });
    Object.keys(hintOf).sort().forEach(function (L) { if (hintOf[L] === true && hint.indexOf(L) < 0) hint.push(L); });
    /* 16.12.2026 (grafik-raboten-dopalnenia, решение на Тенчо): буква без ред за сезона на месеца (ЗД/1 в Зима 2) —
       вътрешните ѝ от общ ред в ДРУГ сезон (делник — от делничен вид ден, неделя — от „Н“): internal_hours, иначе
       часовете на кода. anySeason[буква] = {wd: {ih, code}, su: {ih, code}} — първият ред по реда на letter_map. */
    var anySeason = {};
    (setup.letter_map || []).forEach(function (r) {
      if (!(r.hours_per_day === null || r.hours_per_day === undefined)) return;
      var side = r.day_kind === 'Н' ? 'su' : 'wd', o = (anySeason[r.letter] = anySeason[r.letter] || {});
      var cur = o[side] = o[side] || {};
      if (cur.ih === undefined && r.internal_hours !== null && r.internal_hours !== undefined) cur.ih = +r.internal_hours;
      if (cur.code === undefined && r.code) cur.code = r.code;
    });
    // 30.12.2026 (Б): неделята при 8 ч. — един код за „П“ / „В“ / „М“ / 8 — до затваряне (E.sundayRule).
    var filedR = setup.filed_rules || null, sun = filedR && !filedR.on ? null : E.sundayRule(map, codes);
    if (sun) {
      ['П|Н', 'В|Н', 'М|Н'].forEach(function (k) { if (map[k] === sun.open || map[k] === sun.close) map[k] = sun.close; });
      hoursCodes.forEach(function (r) { if (r.code === sun.open || r.code === sun.close) r.code = sun.close; });
    }
    var dayCodes = {};                                  // само кодове, които настройката има (иначе — по сезона)
    (setup.day_codes || []).forEach(function (d) { if (d && d.day && d.code && codes[d.code]) dayCodes[d.day] = d.code; });
    var season = setup.season;
    var full = map['ЛД|' + season] || null;            // пълна дневна смяна за сезона
    var first = map['П|' + season] || null;            // първа смяна 8 ч.
    var fullH = full && codes[full] ? codes[full].hours : null;
    // Междинната зимна (Д4/З, 10 ч.) — ход само в З1, където пълната е Д5/З. Т.4: ЗД със същия код
    // като пълната (магазин с ЗД = Д5/З) — няма междинна; ЗД с flex = false — също.
    var mid = season === 'З1' ? (map['ЗД|З1'] || null) : null;
    if (mid === full || flexOf['ЗД|' + season] === false) mid = null;
    // Т.4: още стъпала за изравняването — буквите с flex = true за сезона (Д-код, не 8 ч.).
    var extra = [];
    Object.keys(flexOf).forEach(function (k) {
      var c = map[k], kk = c && codes[c];
      if (flexOf[k] === true && k.split('|')[1] === season && c && c.charAt(0) === 'Д' && kk && kk.hours && kk.hours !== 8 &&
        c !== full && c !== mid && extra.indexOf(c) < 0) extra.push(c);
    });
    return {
      season: season, map: map, byHpd: byHpd, codes: codes, full: full, first: first, fullHours: fullH,
      mid: mid, extra: extra, fullFlex: flexOf['ЛД|' + season] !== false,
      sunFull: map['ЛД|Н'] || null, sunFirst: map['П|Н'] || null,
      sun: sun, filed: filedR,                                       // 30.12.2026
      dayCodes: dayCodes, ih: ih, extraWork: extraWork, hint: hint, hoursCodes: hoursCodes, anySeason: anySeason
    };
  };
  /* Празнични смени по дата (01.12.2026, setup.day_codes от grafik-api ← app_settings.grafik_day_codes):
     на тези дати работната буква (ЛД, ЗД, П, В, М) → кодът на деня (А1 24.12, А2 25.12, А3 31.12),
     само при 8-часов договор — по-късите пазят своя код (временно, до отговор от ТРЗ). К, отсъствията
     число — празничният код, ако часовете съвпадат (10.12.2026, E.hoursCode). Кодът не започва с „Д“ → изравняването не го мести. */
  E.DAY_CODE_LETTERS = ['ЛД', 'ЗД', 'П', 'В', 'М'];

  // Буквите за договора: 8 ч. (или без договор) → общите; иначе само редовете за
  // този договор; няма такива → null (computeRow предупреждава, код не се поставя).
  E.lettersFor = function (P, hpd) {
    if (!hpd || +hpd === 8) return P.map;
    return P.byHpd[String(+hpd)] || null;
  };
  E.dayCode = function (P, letter, date, hpd) {
    if (!date || !P.dayCodes || !P.dayCodes[date] || (hpd && +hpd !== 8)) return '';
    return E.DAY_CODE_LETTERS.indexOf(letter) >= 0 || (P.extraWork && P.extraWork[letter] === 'work') ? P.dayCodes[date] : '';
  };
  // Числото → първият ред от таблицата с тези часове за вида ден (Л / З1 / З2 / Н); няма → ''. Не зависи от договора.
  // Празничната смяна първа (решение на Тенчо 10.12.2026): на дата от grafik_day_codes число със същите часове
  // като кода на деня → този код (7 на 24.12 → А1, 7 на 25.12 → А2, 6 на 31.12 → А3); иначе — таблицата.
  // hpd (17.12.2026, решение на Тенчо — Враца, Цветислава 4 ч.: „9“ в неделя даваше Д6/1, 9 ч.): при договор под 8 ч.
  // таблицата (и празничният код) — само когато часовете на кода ≤ договора; иначе '' → обикновената смяна по договора
  // (E.officialCode → E.ordinaryCode, 4 ч. → Д5/1). При 8 ч. / без hpd — както досега. Същото като hoursCode в grafik-api.
  E.hoursCode = function (P, v, w, date, hpd) {
    if (!E.isHours(v) || !P) return '';
    var h = E.hoursVal(v), dk = E.dayKind(P.season, w);
    if (hpd && +hpd < 8 && h > +hpd) return '';
    var dc = date && P.dayCodes ? P.dayCodes[date] : '', dk0 = dc ? P.codes[dc] : null;
    if (dk0 && dk0.kind === 'work' && dk0.hours === h) return dc;
    if (!P.hoursCodes) return '';
    for (var i = 0; i < P.hoursCodes.length; i++) {
      var r = P.hoursCodes[i];
      if (r.hours === h && (!r.days || r.days.indexOf(dk) >= 0)) return r.code;
    }
    return '';
  };
  // „N ч. на дд.мм — няма смяна с толкова часа“ — един текст за мрежата, „Подай“ и grafik-api.
  E.hoursMsg = function (v, date) { return v + ' ч. на ' + date.slice(8, 10) + '.' + date.slice(5, 7) + ' — няма смяна с толкова часа'; };
  // Законовият код на буквата / числото за договора и деня (strict) — '' няма. Подсказката 💡 и проверките на
  // „Смени“ ползват него; официалният — E.officialCode (с обикновената смяна по договора).
  E.translate = function (P, letter, w, hpd, date) {
    if (!letter) return '';
    if (E.isHours(letter)) return E.hoursCode(P, letter, w, date, hpd);
    var dc = E.dayCode(P, letter, date, hpd);
    if (dc) return dc;
    var m = E.lettersFor(P, hpd);
    return m ? (m[letter + '|' + E.dayKind(P.season, w)] || '') : '';
  };
  /* Работният график е свободен (решение на Тенчо 16.12.2026; отменя grafik-chisla от 11.12 — „число без код →
     грешка, „Подай“ спира“ — и „буквата няма код за този ден“ за работна буква). Работен ден (число или работна
     буква), за който няма законов код за договора и вида ден, влиза в ОФИЦИАЛНИЯ с обикновената смяна по договора:
     буквата „П“ за договора и вида ден (8 ч.: делник Д1/З, неделя Д6/2; 4 ч.: Д5/1 — без ред за неделя → този за
     сезона); на дата с празнична смяна при 8 ч. — А1 / А2 / А3, както досега. После — изравняване, правила 1–3,
     „разрешено под нормата“ — без промяна. Договор без букви (lettersFor → null) → '' (както досега).
     „К“ и новите букви-командировки ('trip') — от 30.12.2026 също (E.tripCode); дотогава оставаха „К“.
     Същото като ordinaryCode в grafik-api. */
  E.ordinaryCode = function (P, hpd, w, date) {
    var dc = E.dayCode(P, 'П', date, hpd);
    if (dc) return dc;
    var m = E.lettersFor(P, hpd);
    return m ? (m['П|' + E.dayKind(P.season, w)] || m['П|' + P.season] || '') : '';
  };
  // Двойка (17.12.2026): работен ден на първия с нова буква / число → кодът на „П“ за договора (командировка — своя).
  E.pairOfficialCode = function (P, letter, w, hpd, date) {
    return E.officialCode(P, E.isTrip(P, letter) ? letter : 'П', w, hpd, date);
  };
  /* Командировка (отговор на Ваня от ТРЗ, решение на Тенчо 30.12.2026; отменя „К остава К“ от 16–17.12): „К“ не излиза в
     официалния и в присъствената — денят е присъствен, с обикновената смяна по договора („П“: Д1/З, лятото Д1/Л, неделя
     Д6/2, 4 ч. — Д5/1; празничните А1–А3), при втория договор — „В“ (Д5/2). part2 — редът е вторият договор. */
  E.tripCode = function (P, w, hpd, date, part2) {
    var m = part2 ? E.lettersFor(P, hpd) : null;
    return (m && (m['В|' + E.dayKind(P.season, w)] || m['В|' + P.season])) || E.ordinaryCode(P, hpd, w, date);
  };
  E.officialCode = function (P, letter, w, hpd, date, part) {
    if (letter && E.isTrip(P, letter)) return E.tripCode(P, w, hpd, date, part === 2);
    var c = E.translate(P, letter, w, hpd, date);
    if (c || !letter || !(E.isHours(letter) || E.isWork(P, letter))) return c;
    return E.ordinaryCode(P, hpd, w, date);
  };
  /* Снимката не казва кой е вторият договор: под 8 ч., само със следобедния код („В“) и без сутрешния („П“). */
  E.secondRow = function (P, codes, hpd) {
    var m = hpd < 8 ? E.lettersFor(P, hpd) : null, a = m && m['П|' + P.season], b = m && m['В|' + P.season];
    return !!a && !!b && a !== b && (codes || []).indexOf(b) >= 0 && (codes || []).indexOf(a) < 0;
  };

  // Официалните часове на код. Отсъствия → 0. К (командировка) — часовете по договора, и при 8 ч. (ТРЗ, 30.12.2026;
  // дотогава — пълната смяна на сезона); от същия ден „К“ не излиза като код (E.tripCode) — тук е само за заварен.
  // Вътрешните часове на „К“ — без промяна (internal_hours, E.innerCodeHours).
  E.codeHours = function (P, code, hpd) {
    if (!code) return 0;
    var c = P.codes[code];
    if (!c) return 0;
    if (c.kind === 'trip') return +hpd || 8;
    if (c.kind === 'absence') return 0;
    return c.hours || 0;
  };
  // Часовете на код за РАБОТНИЯ график: командировката — пълната смяна на сезона, както досега.
  E.innerCodeHours = function (P, code) { var c = code && P.codes[code]; return c && c.kind === 'trip' ? P.fullHours || 0 : E.codeHours(P, code); };
  E.isAbsence = function (P, code) { var c = P.codes[code]; return !!(c && c.kind === 'absence'); };

  // Вътрешните часове по буква — работният график (решение на Тенчо 09.12.2026, „като бланката на обектите“):
  // ЛД / ЗД / ЗД/1 / П / В / М — стойността от „Смени“ (grafik_letter_map.internal_hours за буквата, вида ден
  // и договора), иначе константите: ЛД 11 · ЗД / ЗД/1 10 (в неделя 9) · П / В / М — договорът (8 ч. → 8).
  // К — 11; О4 — 4; число 1–12 — толкова часа. Отсъствията (О, Б, НО) — 0 тук; от 22.12.2026 „О“ се добавя по
  // договора в сбора на реда (E.computeRow), а целта (intTarget) не пада за О / Б / НО — като Excel-а на обектите.
  // w (ден от седмицата) — за вида ден. На празник — пак по буквата (не по А1 / А2 / А3).
  // Само стойността от екрана „Смени“ (без константите) — или undefined.
  E.internalSet = function (P, letter, hpd, w) {
    var hk = !hpd || +hpd === 8 ? '8' : String(+hpd), t = P && P.ih && P.ih[hk];
    return t && w && letter ? t[letter + '|' + E.dayKind(P.season, w)] : undefined;
  };
  E.internalHours = function (P, letter, hpd, w) {
    if (!letter) return 0;
    if (E.isHours(letter)) return E.hoursVal(letter);
    // „К“ — internal_hours на „К“ за договора, иначе на общия ред (както при 8 ч.), иначе 11 (16.12.2026).
    if (letter === 'К') { var vk = E.internalSet(P, 'К', hpd, w); if (vk === undefined) vk = E.internalSet(P, 'К', 8, w); return vk !== undefined ? vk : 11; }
    if (letter === 'О4') return 4;
    var v0 = E.internalSet(P, letter, hpd, w);
    if (v0 !== undefined) return v0;
    /* 16.12.2026 (работният — свободен): работна буква без ред за договора (ЗД/1, ЛД при 4 ч.) — вътрешните ѝ както
       при 8 ч. (internal_hours от общите редове, иначе константите долу), иначе часовете на кода ѝ в общите редове
       (ЗД/1 → 10,5; в неделя 9). П / В / М — пак договорът. */
    var mH = E.lettersFor(P, hpd), dkH = E.dayKind(P.season, w);
    if (w && hpd && +hpd !== 8 && letter !== 'П' && letter !== 'В' && letter !== 'М' && E.isWork(P, letter) && !(mH && mH[letter + '|' + dkH])) {
      var v8 = E.internalHours(P, letter, 8, w), c8 = P.map[letter + '|' + dkH];
      return v8 || (c8 ? E.innerCodeHours(P, c8) : 0);
    }
    // 16.12.2026 (grafik-raboten-dopalnenia): буква без ред за сезона (ЗД/1 в Зима 2) — от общ ред в друг сезон.
    var asn = w && P.anySeason && P.anySeason[letter] && P.anySeason[letter][w === 7 ? 'su' : 'wd'];
    if (asn && letter !== 'П' && letter !== 'В' && letter !== 'М' && E.isWork(P, letter) && !P.map[letter + '|' + dkH]) {
      if (asn.ih !== undefined) return asn.ih;
      if (asn.code && E.innerCodeHours(P, asn.code) > 0) return E.innerCodeHours(P, asn.code);
    }
    switch (letter) {
      case 'ЛД': return 11;
      case 'ЗД': case 'ЗД/1': return w === 7 ? 9 : 10;
      case 'П': case 'В': case 'М': return hpd ? +hpd : 8;
      default: return 0;
    }
  };

  /* ── Изравняване до нормата ───────────────────────────────────────────── */
  // Възможните ходове за един ден (делта в часове, нов код). Само Д-кодове,
  // само незаключени дни; реда на ходовете решава при равенство.
  /* Празничната смяна на датата си (А1 24.12, А2 25.12, А3 31.12): по-къс Д-код от ВТР, който е за сезона на месеца и
     пада ИЗЦЯЛО в рамката ѝ. ОТ 11.12.2026 НЕ СЕ ПОЛЗВА от изравняването (решение на Тенчо — празничните смени не се
     съкращават, както в одобрения график на ТРЗ, Кърджали 12.2026; отменя решението от 10.12.2026 „А1 → Д8 / Д5/1,
     А2 → Д5/2, А3 → Д5/1“). Функцията остава само за справка. */
  function dayCodeMoves(P, code, date) {
    var k = P.codes[code], out = [];
    if (!k || k.kind !== 'work' || !(k.hours > 0) || k.start === null || k.end === null) return out;
    var sc = String(P.season || '').charAt(0);
    Object.keys(P.codes).forEach(function (c) {
      var z = P.codes[c];
      if (c === code || c.charAt(0) !== 'Д' || z.kind !== 'work' || !(z.hours > 0) || z.hours >= k.hours) return;
      if (z.start === null || z.end === null || z.start < k.start || z.end > k.end) return;
      if (z.seasons && z.seasons.indexOf(sc) < 0) return;
      out.push([z.hours - k.hours, c]);
    });
    return out.sort(function (a, b) { return b[0] - a[0]; });
  }
  E.dayCodeMoves = dayCodeMoves;
  function moves(P, code, w, date) {
    var h = P.codes[code] ? P.codes[code].hours : null, out = [];
    // 11.12.2026: празничната смяна (А1 / А2 / А3 на датата си) няма ходове — остава цяла (одобреният график на ТРЗ,
    // Кърджали 12.2026). Кодът ѝ не започва с „Д“, но проверката е изрична, за да не зависи от името.
    if (code && date && P.dayCodes && P.dayCodes[date] === code) return out;
    if (!code || code.charAt(0) !== 'Д') return out;
    if (w === 7) {
      if (h === 8 && P.sunFull && code !== P.sunFull) out.push([+1, P.sunFull]);     // Д6/2, Д6/3 → Д6/1
      if (code === P.sunFull && P.sunFirst) out.push([-1, P.sunFirst]);               // Д6/1 → Д6/2
      return out;
    }
    // Т.4: стъпалата — пълната, междинната и новите flex кодове, по часове отгоре надолу. Със
    // заварените данни: З1 — Д5/З, Д4/З; З2 / Л — само пълната (ходовете и редът им — както досега).
    if (!P.full) return out;
    var T = [];
    [P.fullFlex === false ? null : P.full, P.mid].concat(P.extra || []).forEach(function (c) { if (c && T.indexOf(c) < 0 && P.codes[c]) T.push(c); });
    T.sort(function (a, b) { return P.codes[b].hours - P.codes[a].hours; });
    if (h === 8) {
      T.forEach(function (c) { out.push([P.codes[c].hours - 8, c]); });              // 8 ч. → пълна / Д4/З
      return out;
    }
    var at = T.indexOf(code);
    if (at < 0 || (code === P.full && !P.first)) return out;
    for (var i = 0; i < at; i++) out.push([P.codes[T[i]].hours - h, T[i]]);             // нагоре (Д4/З → Д5/З)
    if (P.first) out.push([8 - h, P.first]);                                          // → Д1
    for (i = at + 1; i < T.length; i++) out.push([P.codes[T[i]].hours - h, T[i]]);      // надолу (Д5/З → Д4/З)
    return out;
  }
  E.moves = moves;

  // Точна комбинация с най-малко сменени дни; при равенство — най-ранните дати.
  // Делтите са в половин часове (цели числа). Връща [[ден, нов код], …] или null.
  // upTo (т.3 В2, 09.12.2026): обхват need … upTo — първата постижима сума, като се тръгне от need към upTo.
  // Без upTo — точно need (както досега; еталонът v70). От 11.12.2026 computeRow вика без upTo (точно нормата).
  // dates (по избор, 11.12.2026): датите на дните — празничната смяна на датата си няма ходове (moves).
  E.balance = function (P, codes, dws, locked, need, upTo, dates) {
    var unit = Math.round(need * 2);
    if (Math.abs(need * 2 - unit) > 1e-9) return null;
    var uEnd = typeof upTo === 'number' ? Math.round(upTo * 2) : unit, uStep = uEnd >= unit ? 1 : -1;
    if (unit === 0) return [];
    var n = codes.length, opts = [];
    for (var i = 0; i < n; i++) {
      opts.push(locked && locked[i + 1] ? [] : moves(P, codes[i], dws[i], dates && dates[i]).map(function (o) { return [Math.round(o[0] * 2), o[1]]; }));
    }
    var INF = 1e9, OFF = 0, maxAbs = 0;
    opts.forEach(function (o) { var m = 0; o.forEach(function (x) { m = Math.max(m, Math.abs(x[0])); }); maxAbs += m; });
    if ((unit * uEnd <= 0 ? 0 : Math.min(Math.abs(unit), Math.abs(uEnd))) > maxAbs) return null;
    OFF = maxAbs;
    var W = 2 * maxAbs + 1;
    // best[i][s] — най-малко смени в дните i..n-1, за да се събере s.
    var best = [];
    for (i = 0; i <= n; i++) { best.push(new Array(W)); for (var s = 0; s < W; s++) best[i][s] = INF; }
    best[n][OFF] = 0;
    for (i = n - 1; i >= 0; i--) {
      for (s = 0; s < W; s++) {
        var v = best[i + 1][s];
        for (var k = 0; k < opts[i].length; k++) {
          var t = s - opts[i][k][0];
          if (t >= 0 && t < W && best[i + 1][t] + 1 < v) v = best[i + 1][t] + 1;
        }
        best[i][s] = v;
      }
    }
    var reach = function (u) { return u + OFF >= 0 && u + OFF < W && best[0][u + OFF] < INF; };
    while (!reach(unit) && unit !== uEnd) unit += uStep;
    if (!reach(unit)) return null;
    // Отпред назад: смени деня, щом това пази минимума — така сменените дни са възможно най-ранните.
    var out = [], rem = unit;
    for (i = 0; i < n; i++) {
      var want = best[i][rem + OFF], done = false;
      for (k = 0; k < opts[i].length && !done; k++) {
        var r2 = rem - opts[i][k][0];
        if (r2 + OFF >= 0 && r2 + OFF < W && best[i + 1][r2 + OFF] === want - 1) { out.push([i + 1, opts[i][k][1]]); rem = r2; done = true; }
      }
    }
    return out;
  };

  /* ── Правило 3 (решение на Тенчо 15.12.2026, по одобрения график на ТРЗ за Кърджали 12.2026 — 6 души със 159 и
     159,5 при норма 160): когато изравняването НЕ намира точно нормата, официалният се приема с най-близката сума
     ПОД нормата, ако разликата е до 1 ч. включително (target − 1 ≤ official < target). Над нормата — никога (решение
     11.12: без извънреден труд). Над 1 ч. — както досега: недостижимо, „Подай“ спира.
       • точно = target винаги е с предимство пред толеранса;
       • в толеранса — най-близкият до нормата (−0,5 преди −1); при еднаква сума — досегашният ред на ходовете (E.balance);
       • с правило 2 (махане на цели дни): точното — на която и да е стъпка — бие толеранса (решение на Тенчо 15.12.2026,
         след проверката върху черновите); точно няма никъде → на всяка стъпка се търси толеранс и се спира на ПЪРВАТА
         стъпка, която го дава. „По-близо е по-добре“ (−0,5 преди −1) и „спира на първата стъпка с толеранс“ — избор на
         чата, 15.12.2026. Кодът — в E.computeRow (search / exact / tolOnly).
     Работи в половин часове (както E.balance), затова в толеранса са само −0,5 и −1. Договор под 8 ч. под
     нормата (без изравняване) — същото правило върху сумата му; над нормата — като при 8 ч. (16.12.2026). Сървърът (grafik-api, submitIssues / snapshotOffNorm) приема
     същия обхват по diff от снимката. */
  /* 23.12.2026 (ТРЗ, потвърдено от Тенчо; сесия grafik-trz-pravila-norma): прагът е 3 ч. (дотогава 1 ч.; горе „1 ч.“ е старото).
     Над нормата — никога. Старият праг остава само за месец, подаден преди правилото (opts.oldTrz). Същото като normOkDiff
     в grafik-api. */
  E.TOL_UNDER = 3;
  E.TOL_UNDER_OLD = 1;
  E.TOL_TXT = 'до ' + E.TOL_UNDER + ' ч. под нормата — както ТРЗ (правило 3, 23.12.2026)';
  // official спрямо target в толеранса → с колко часа е под нормата (0,5 / 1); иначе 0 (вкл. точно и над нормата).
  E.underTol = function (official, target, tol) {
    var d = Math.round((target - official) * 2) / 2;
    return d > 0 && d <= (tol || E.TOL_UNDER) ? d : 0;
  };
  // Същото по готова разлика (diff = official − target) — за снимки и места без official / target поотделно.
  E.diffInTol = function (diff) { return typeof diff === 'number' && diff < 0 && diff >= -E.TOL_UNDER; };
  // „На нормата“ по законовата: точно или в толеранса.
  E.normOk = function (diff) { return diff === 0 || E.diffInTol(diff); };
  /* Изключение „разрешено под нормата“ (решение на Тенчо 16.12.2026, grafik_staff.under_norm_ok + under_norm_reason):
     човекът може да е ПОД законовата норма с колкото и да е часове — „Подай“ не спира, официалният = реално вписаното
     (без изравняване нагоре). Над нормата — както за всички. computeRow връща under_norm — причината (или '');
     снимката при „Подай“ носи същото поле, записано от сървъра (grafik-api, underNormAllows). */
  E.underNormOk = function (staff) { return !!staff && staff.under_norm_ok === true; };
  E.underNormReason = function (staff) { return String((staff && staff.under_norm_reason) || '').trim() || '—'; };
  E.UNDER_NORM_TXT = 'разрешено под нормата';
  // „На нормата“ за ред (computeRow / ред от снимка): точно, в толеранса или под нормата по разрешение.
  E.rowNormOk = function (x) { return !!x && (E.normOk(x.diff) || (!!x.under_norm && typeof x.diff === 'number' && x.diff < 0)); };

  /* ── Майчинство (т.3, решение на Тенчо 02.12.2026) ───────────────────────
     staff.maternity_from – maternity_to (вкл.; без „до“ — без край). Дните в периода: заключен код
     „Майч“ (не е код на ВТР → 0 ч., не е човекоден), извън нормата и изравняването; буква в такъв
     ден е грешка (спира „Подай“). Същото като inMaternity в grafik-api. */
  E.MATERNITY = 'Майч';
  E.inMaternity = function (staff, date) {
    var f = staff && staff.maternity_from ? String(staff.maternity_from).slice(0, 10) : '';
    var t = staff && staff.maternity_to ? String(staff.maternity_to).slice(0, 10) : '';
    return !!f && date >= f && !(t && date > t);
  };
  // Заключените кодове + „Майч“ в дните на майчинство (то бие ръчното заключване).
  E.withMaternity = function (M, staff, locked) {
    var out = {}, k;
    for (k in (locked || {})) if (Object.prototype.hasOwnProperty.call(locked, k)) out[k] = locked[k];
    if (!staff || !staff.maternity_from) return out;
    for (var i = 0; i < M.days; i++) if (E.inMaternity(staff, M.dates[i])) out[i + 1] = E.MATERNITY;
    return out;
  };
  /* 11.12.2026 (решение на Тенчо): кодът „Майч“ стои САМО в делник (пон–пет, вкл. делничен празник); събота и
     неделя в периода — празни. Периодът (inMaternity / withMaternity) не се мени: денят пак е заключен, буква в
     него пак е грешка, нормата — същата (събота / неделя не влизат в нея). matCode — кодът на деня в майчинство;
     maternityShown — същото върху вече готови кодове (снимка, подадена преди правилото). */
  E.matCode = function (M, i) { return M.dow[i] <= 5 ? E.MATERNITY : ''; };
  E.maternityShown = function (M, codes) {
    return (codes || []).map(function (c, i) { return c === E.MATERNITY && M.dow[i] > 5 ? '' : c; });
  };
  /* Целият месец в майчинство (дните на работа; поне един) — такъв човек е най-отдолу в графика, печата, Excel и
     присъствената (11.12.2026). Без данни за човека (ред от снимка на гост) — по кодовете: само „Майч“ и празни. */
  E.maternityWhole = function (M, staff) {
    if (!staff || !staff.maternity_from) return false;
    var n = 0;
    for (var i = 0; i < M.days; i++) {
      if ((staff.hired_on && M.dates[i] < String(staff.hired_on).slice(0, 10)) || (staff.left_on && M.dates[i] > String(staff.left_on).slice(0, 10))) continue;
      if (!E.inMaternity(staff, M.dates[i])) return false;
      n++;
    }
    return n > 0;
  };
  E.maternityCodesOnly = function (codes) {
    var any = false;
    for (var i = 0; i < (codes || []).length; i++) { if (codes[i] === E.MATERNITY) any = true; else if (codes[i]) return false; }
    return any;
  };
  // Стабилно: първо останалите в реда си, после майчинството в реда си.
  E.maternityLast = function (list, isMat) {
    var a = [], b = [];
    (list || []).forEach(function (x) { (isMat(x) ? b : a).push(x); });
    return a.concat(b);
  };

  /* ── Часовете на официалния — ЕДНА функция (решение на Тенчо 10.12.2026) ─────────────
     Сборът за месеца = нормата, ВКЛ. часовете на празник; празничните — само пояснение (за ТРЗ, за плащане).
     codes — кодовете по дни (отсъствие — О / Б / Н, от 30.12.2026 и Д / А / С; „Майч“ и непознат код — нищо). Ползват я computeRow,
     присъствената (E.presence), „График за явяване“ / Excel за ТРЗ и отчетът по хора — едно и също число.
       hours    — всички часове (вкл. на празник);  holHours / holDays — от тях на празник;
       days     — дни с работен код;  o / b / n — дни отсъствие (всички);
       absReg   — дни О / Б / Н / Д / А / С в ОБИКНОВЕН делник (не събота / неделя / празник — правилото за нормата, 09.12.2026);
       total    — „общо ч. вкл. отсъствията“ = hours + договор × absReg.
     30.12.2026 (отговор на Ваня от ТРЗ, решение на Тенчо): всички отсъствия намаляват часовата норма на официалния в
     законоустановените работни дни — и Д, А, С, както О / Б / Н. Вътрешната цел (работният) — без промяна. */
  E.NORM_ABS = ['О', 'Б', 'Н', 'Д', 'А', 'С'];
  E.isRegularDay = function (M, i) { return M.dow[i] <= 5 && !M.holiday[i]; };
  E.officialTotals = function (P, M, codes, hpd) {
    var t = { days: 0, hours: 0, holHours: 0, holDays: 0, o: 0, b: 0, n: 0, absReg: 0, total: 0 };
    hpd = +hpd || 8;
    for (var i = 0; i < M.days; i++) {
      var c = (codes && codes[i]) || '', k = c ? P.codes[c] : null;
      if (!k) continue;
      if (k.kind === 'absence') {
        if (c === 'О') t.o++; else if (c === 'Б') t.b++; else if (c === 'Н') t.n++;
        if (E.NORM_ABS.indexOf(c) >= 0 && E.isRegularDay(M, i)) t.absReg++;
        continue;
      }
      var h = E.codeHours(P, c, hpd);
      t.days++; t.hours += h;
      if (M.holiday[i] && h > 0) { t.holHours += h; t.holDays++; }
    }
    t.total = t.hours + hpd * t.absReg;
    return t;
  };

  /* ── Правило 2 (решение на Тенчо 11.12.2026): кои дни се махат, когато официалният е над нормата ──
     Кандидатите по ред (дни 1..31): (а) дните с празничен код по P.dayCodes, по дата; (б) неделите,
     (в) съботите, (г) останалите делници — от края на месеца назад. Само дни с работен код (часове > 0);
     не заключени (вкл. майчинство), не отсъствия. (а) — както ТРЗ (Кърджали 12.2026); (б)–(г) — избор на чата. */
  E.removeOrder = function (P, M, codes, locked) {
    var a = [], b = [], c = [], g = [];
    for (var i = 0; i < M.days; i++) {
      var k = codes[i] ? P.codes[codes[i]] : null;
      if (!k || k.kind === 'absence' || !(E.codeHours(P, codes[i]) > 0) || (locked && locked[i + 1])) continue;
      if (P.dayCodes && P.dayCodes[M.dates[i]] === codes[i]) a.push(i + 1);         // празничният код на датата си
      else if (M.dow[i] === 7) b.unshift(i + 1);
      else if (M.dow[i] === 6) c.unshift(i + 1);
      else g.unshift(i + 1);
    }
    return a.concat(b, c, g);
  };

  /* ── Над нормата с по-малко от цял ден (решение на Тенчо 23.12.2026, по ТРЗ — Кърджали 01.2027, 160,5 при норма 160) ──
     Вместо да се маха цял ден: дълъг ден (Д5/З, Д4/З, Д4/Л — Д-код над 8 ч., не в неделя) → 8-часовата ВТОРА смяна за
     сезона (кодът на „В“: Д3/З, Д2/З, Д2/Л), за да остане покритието вечер — един по един, докато сборът стане ≤ нормата.
     Кой ден: седмицата (пон–нед) с най-много дълги дни, при равенство — последната; в нея — най-късният ден. Почивката
     до съседните дни ≥ 12 ч. (E.restOk); не стане ли в тази седмица — следващата по ред. Не пипа заключените и
     празничните (А1–А3).
     Неделята (допълнение на Тенчо 23.12.2026, по поправките на ТРЗ за Търговище 01.2027) — за фина настройка: Д6/1 (9 ч.) → Д6/2
     (−1) или Д6/2 / Д6/3 → Д6/1 (+1), от последната неделя назад. От всички съчетания (първите k дълги дни + неделите) —
     сборът, НАЙ-БЛИЗКО до нормата в [норма − 3, норма]; при равенство — най-малко сменени дни, после повече дълги дни.
     Връща [[ден, код], …] или null (няма такъв сбор) → правило 2, както досега. */
  E.swapLong = function (P, M, codes, locked, over, to8) {
    var B = to8 || P.map['В|' + P.season], kb = B ? P.codes[B] : null;
    if (!kb || kb.kind !== 'work' || kb.hours !== 8) return null;
    var cs = codes.slice(), out = [], left = over, sums = [over];
    var weekOf = function (j) { return j - (M.dow[j] - 1); };
    var isLong = function (j) {
      var k = cs[j] ? P.codes[cs[j]] : null;
      return !!k && k.kind === 'work' && cs[j].charAt(0) === 'Д' && k.hours > 8 && M.dow[j] !== 7 && !(locked && locked[j + 1]);
    };
    for (;;) {
      var cnt = {}, best = -1, i;
      for (i = 0; i < M.days; i++) if (isLong(i)) cnt[weekOf(i)] = (cnt[weekOf(i)] || 0) + 1;
      for (i = 0; i < M.days; i++) {
        if (!isLong(i) || !E.restOk(P, i > 0 ? cs[i - 1] : '', B) || !E.restOk(P, B, cs[i + 1] || '')) continue;
        if (best < 0 || cnt[weekOf(i)] >= cnt[weekOf(best)]) best = i;   // ≥ — последната седмица и най-късният ден в нея
      }
      if (best < 0) break;
      left -= P.codes[cs[best]].hours - 8;
      cs[best] = B; out.push([best + 1, B]); sums.push(left);
      if (left <= -E.TOL_UNDER) break;                              // повече дълги дни няма да помогнат (неделята — само ±1)
    }
    // Неделите: надолу и нагоре, от последната назад.
    var sun = function (cc, up) {
      var r = [];
      for (var d = M.days - 1; d >= 0; d--) {
        var k = cc[d] ? P.codes[cc[d]] : null;
        if (M.dow[d] !== 7 || !k || k.kind !== 'work' || (locked && locked[d + 1])) continue;
        var to = up ? (k.hours === 8 ? P.sunFull : null) : cc[d] === P.sunFull ? P.sunFirst : null;
        if (!to || to === cc[d] || cc[d].charAt(0) !== 'Д' || !P.codes[to] || P.codes[to].hours - k.hours !== (up ? 1 : -1)) continue;
        if (E.restOk(P, d > 0 ? cc[d - 1] : '', to) && E.restOk(P, to, cc[d + 1] || '')) r.push([d + 1, to]);
      }
      return r;
    };
    var win = null;
    sums.forEach(function (rest, k) {                               // rest > 0 — още над нормата; < 0 — под нея
      var cc = codes.slice(), lst = out.slice(0, k);
      lst.forEach(function (x) { cc[x[0] - 1] = x[1]; });
      var up = rest < 0, av = sun(cc, up), m = Math.min(av.length, up ? Math.floor(-rest + 1e-9) : Math.ceil(rest - 1e-9));
      var gap = up ? -rest - m : m - rest;                          // колко остава под нормата
      if (gap < -1e-9 || gap > E.TOL_UNDER + 1e-9) return;
      if (!win || gap < win.gap - 1e-9 || (Math.abs(gap - win.gap) < 1e-9 && k + m <= win.n)) win = { gap: gap, n: k + m, sol: lst.concat(av.slice(0, m)) };
    });
    return win ? win.sol : null;
  };

  // Ходовете на E.balance: дълъг ден (не неделя), свален до първата смяна → втората, ако почивката до съседните дни стига.
  E.toSecond = function (P, M, codes, sol) {
    var B = P.map['В|' + P.season], kb = B ? P.codes[B] : null, kf = P.codes[P.first], cs = codes.slice();
    if (!kb || !kf || kb.kind !== 'work' || kb.hours !== kf.hours) return sol;
    sol.forEach(function (x) { cs[x[0] - 1] = x[1]; });
    return sol.map(function (x) {
      var i = x[0] - 1;
      if (x[1] !== P.first || M.dow[i] === 7 || !(E.codeHours(P, codes[i]) > kf.hours)) return x;
      if (!E.restOk(P, i > 0 ? cs[i - 1] : '', B) || !E.restOk(P, B, cs[i + 1] || '')) return x;
      cs[i] = B;
      return [x[0], B];
    });
  };

  /* ── Отсъствията в ОФИЦИАЛНИЯ (решение на Тенчо 23.12.2026, по ТРЗ; отменя „Майч и в делничен празник“ от 11.12) ──
     Всяко отсъствие (kind 'absence' + „Майч“) стои само в официален работен ден: в официален празник, събота и неделя
     клетката е празна (почивка). Изключение — събота / неделя, която за човека Е официално работна (има работен код),
     а отсъствието е от „Промени“. Работният график, целта и вътрешните часове — без промяна: computeRow пази скритите
     в absOff {ден: код}, снимката — в abs_off. Ръчният почивен ден (M.extra) също е почивка (M.holiday го носи). */
  E.isAbsCode = function (P, c) { return c === E.MATERNITY || E.isAbsence(P, c); };
  E.absRest = function (M, i) { return !!M.holiday[i] || M.dow[i] > 5; };

  /* ── Официалният при договор под 8 ч. — по часовете (решение на Тенчо 22.12.2026, сесия grafik-oficialen-po-chasove) ──
     В работния график може да се пише всичко; важни са часовете. Официалният трябва да излезе по закон. Досега (17.12,
     вариант А) — по един ден по договора за всеки работен ден от работния; човек, който работи малко, но дълги дни,
     излизаше под нормата (Раднево 01.2027, 4 + 4: 16 дни ЗД, 153 ч. → 16 × 4 = 64 на договор срещу 80).
     Брой официални работни дни на договор = min(работните дни за човека — target / договора, т.е. обикновените делници
     в периода на работа без отсъствията в тях; floor(вътрешните часове на договора / договора)). Вътрешните — сборът по
     буквите на реда (при 4 + 4 — половината), БЕЗ „О = договорът“ от 22.12 (иначе отпускът се брои два пъти).
     Първо — дните от работния (както досега); не стигат → добавя се обикновената смяна по договора (първи / без двойка —
     „П“, втори — „В“) в свободен делник: пон–пет, празна буква, без код, не празник, не ден от grafik_extra_days, не
     заключен (вкл. майчинство), в периода на работа. Ред: седмицата (пон–нед) с най-малко официални дни, в нея — най-
     ранният ден. Официалният остава законен: денят се пропуска, ако седмицата ще стане с над 5 работни дни или ще се
     получат 7 поредни (тогава — следващият свободен делник). Седмица / поредица, започнала в предходния месец — само по
     дните от този месец (известно ограничение, прието 22.12.2026). Никога над нормата (правило 2 не се пипа).
     Не при: договор 8 ч., „разрешено под нормата“, opts.noHoursFill — подаден / одобрен месец, чиято снимка е строена преди
     правилото (grHoursFillOn в grafik.js; таблицата на подаден месец се смята наново, а Excel / присъствената четат
     снимката — claude/open/22-12-grafik-filed-grid-not-snapshot.md).
     Поправките на ТРЗ печелят (наслагват се след това). Работният график (буквите, вътрешните, ВТР чл. 19) — не се пипа:
     E.workedCode не вижда добавените дни. Връща [[индекс, код], …] по реда на добавяне. */
  E.HOURS_FILL_WEEK = 5;
  E.HOURS_FILL_RUN = 7;
  E.hoursFill = function (P, M, staff, letters, locked, codes, o) {
    var hpd = o.hpd, out = [];
    if (!(hpd < 8) || !(o.target > 0) || E.underNormOk(staff)) return out;
    var n = Math.min(Math.round(o.target / hpd), Math.floor(o.workInt / hpd + 1e-9));
    var work = [], have = 0, hours = E.officialTotals(P, M, codes, hpd).hours, L0 = o.part === 2 ? 'В' : 'П';
    for (var i = 0; i < M.days; i++) { work.push(E.codeHours(P, codes[i], hpd) > 0); if (work[i]) have++; }
    var weekOf = function (j) { return j - (M.dow[j] - 1); };     // индексът на понеделника (може и < 0)
    while (have < n) {
      var cnt = {}, best = -1, bestCnt = 0, bestCode = '', bestH = 0;
      for (i = 0; i < M.days; i++) if (work[i]) cnt[weekOf(i)] = (cnt[weekOf(i)] || 0) + 1;
      for (i = 0; i < M.days; i++) {
        if (work[i] || codes[i] || (letters && letters[i]) || (locked && locked[i + 1]) || M.dow[i] > 5 || M.holiday[i] ||
          (M.extra && M.extra[i]) || M.dates[i] < o.lo || M.dates[i] > o.hi) continue;
        var c = cnt[weekOf(i)] || 0;
        if (c + 1 > E.HOURS_FILL_WEEK) continue;
        var run = 1, j;
        for (j = i - 1; j >= 0 && work[j]; j--) run++;
        for (j = i + 1; j < M.days && work[j]; j++) run++;
        if (run >= E.HOURS_FILL_RUN) continue;
        var code = E.officialCode(P, L0, M.dow[i], hpd, M.dates[i]), h = E.codeHours(P, code, hpd);
        if (!(h > 0) || hours + h > o.target + 1e-9) continue;
        if (best < 0 || c < bestCnt) { best = i; bestCnt = c; bestCode = code; bestH = h; }
      }
      if (best < 0) break;
      out.push([best, bestCode]); work[best] = true; have++; hours += bestH;
    }
    return out;
  };

  /* ── Смените по режима (решение на Тенчо 23.12.2026, сесия grafik-smeni-po-rezhim; ВТР чл. 18–19) ─────────
     1) Цял ден: „ЗД“ и „ЗД/1“ са едно и също — кодът и вътрешните часове са в grafik_letter_map по вида ден (З1 → Д5/З 10,5;
        З2 → Д4/З 10; Л → Д4/Л 11; неделя — Д6/1 9). Щом ЗД е със същия код като ЛД, в Зима 1 няма междинна стъпка Д4/З и в
        изравняването (E.prepare, mid) — ТРЗ я върна като „неприложима смяна за работния режим“ (Кърджали 01.2027).
        Месец, подаден ПРЕДИ това, остава по старата карта: E.oldDaySetup връща редовете отпреди 23.12.2026. Новите
        снимки носят regime_shifts: true на всеки ред (grSnapshot) — E.regimeShifts.
        Числото „10“ → Д4/З само в Зима 2 (grafik_hours_codes); в Зима 1 е без код → E.ordinaryCode. За старите месеци —
        пак и в Зима 1 (E.oldDaySetup).
     2) 8-часовите (E.splitShifts, долу): „М“ — първа, „В“ — втора (картата); „П“ — порталът дели. */
  E.OLD_DAY_ROWS = [['ЗД', 'З1', 'Д4/З'], ['ЗД', 'З2', 'Д4/З'], ['ЗД', 'Л', 'Д4/Л'], ['ЗД/1', 'З1', 'Д5/З', 10.5, '08:00', '19:30']];
  E.regimeShifts = function (snapRows) { return (snapRows || []).some(function (r) { return !!r && r.regime_shifts === true; }); };
  E.oldDaySetup = function (setup) {
    if (!setup || !setup.letter_map) return setup;
    var mine = function (r) {                                       // само общите редове в делник; редът на магазина — не
      return (r.letter === 'ЗД' || r.letter === 'ЗД/1') && r.day_kind !== 'Н' && !r.store && (r.hours_per_day === null || r.hours_per_day === undefined);
    };
    var had = {}, own = {}, out = {}, k;
    setup.letter_map.forEach(function (r) {
      if (mine(r)) had[r.letter] = true;
      else if (r.store && (r.hours_per_day === null || r.hours_per_day === undefined)) own[r.letter + '|' + r.day_kind] = true;
    });
    for (k in setup) if (Object.prototype.hasOwnProperty.call(setup, k)) out[k] = setup[k];
    out.letter_map = setup.letter_map.filter(function (r) { return !mine(r); });
    E.OLD_DAY_ROWS.forEach(function (o) {
      if (!had[o[0]] || own[o[0] + '|' + o[1]]) return;
      var r = { letter: o[0], day_kind: o[1], code: o[2], hours_per_day: null };
      if (o[3]) { r.internal_hours = o[3]; r.internal_start = o[4]; r.internal_end = o[5]; }
      out.letter_map.push(r);
    });
    if (setup.hours_codes) out.hours_codes = setup.hours_codes.map(function (r) {
      return r && +r.hours === 10 && r.code === 'Д4/З' && Array.isArray(r.days) && r.days.join() === 'З2' ? { hours: 10, code: 'Д4/З', days: ['З1', 'З2'] } : r;
    });
    return out;
  };
  /* „П“ при договор 8 ч. (не на празник / почивен ден): всеки ден хората с „П“ се делят наполовина — първа (кодът на „П“) /
     втора (кодът на „В“ за вида ден); неделята също — Д6/2 / Д6/3 (допълнение на Тенчо 23.12.2026, по поправките на ТРЗ);
     при нечетен брой повече са първа. По седмици пон–нед: който е бил първа, следващата седмица е втора, и обратно; без история — по реда в графика. Когато половината не излиза само с
     ротацията (отпуски, нечетен брой), местят се първо тези с най-много дни в другата смяна до началото на седмицата.
     Почивка ≥ 12 ч. по часовете на кодовете: след втора, свършила късно → пак втора; втора не се слага пред ден, който започва
     рано. СЛЕД изравняването и само за ден, останал с кода на „П“ — затова часовете и нормата не мърдат (8 = 8). Заключен
     (🔒), махнат и увеличен до цял ден — не участват.
     list: [{id, hpd, letters, locked, x}] (x — computeRow; сменят се x.codes и x.before);
     o.snap (подаден месец): {id: codes} — смяната е от снимката, не се дели наново; o.state — от предходния месец (седмицата
     през границата); o.last: {id: код на последния ден от него}. Връща състоянието {id: {wk, n1, n2, last, s, sum, bal}}. */
  E.REST_MIN = 12 * 60;
  // Стига ли почивката между два поредни дни; непознат час — не пречи.
  E.restOk = function (P, c1, c2) {
    var a = P.codes[c1], b = P.codes[c2];
    return !a || !b || a.kind === 'absence' || b.kind === 'absence' || a.end === null || b.start === null || 1440 + b.start - a.end >= E.REST_MIN;
  };
  E.splitShifts = function (P, M, list, o) {
    o = o || {};
    var st = o.state || {};
    var pairOf = function (dk) {                                    // [първа, втора] за вида ден; няма втора със същите часове → null
      var a = P.map['П|' + dk], b = P.map['В|' + dk], ka = P.codes[a], kb = P.codes[b];
      return !ka || !kb || a === b || ka.kind !== 'work' || kb.kind !== 'work' || ka.hours !== kb.hours ? null : [a, b];
    };
    var wdP = pairOf(P.season), suP = pairOf('Н'), abAt = function (i) { return M.dow[i] === 7 ? suP : wdP; };
    var elig = function (q, i) {
      return !fzAt(q, i) && !q.first && q.hpd === 8 && (q.letters || [])[i] === 'П' && !(q.locked && q.locked[i + 1]) && !M.holiday[i] && !!abAt(i) && q.x.codes[i] === abAt(i)[0];
    };
    // Замразен ден (E.frozenFor): смяната му е решена — брои се в половината и в ротацията, не се мести.
    var fzAt = function (q, i) { return !!q.x.frozen && q.x.frozen[i + 1] !== undefined; };
    var eligFz = function (q, i) { return fzAt(q, i) && !q.first && q.hpd === 8 && (q.letters || [])[i] === 'П' && !(q.locked && q.locked[i + 1]) && !M.holiday[i] && !!abAt(i) && abAt(i).indexOf(q.x.codes[i]) >= 0; };
    var restOk = function (c1, c2) { return E.restOk(P, c1, c2); };
    for (var i = 0; i < M.days; i++) {
      var day = list.filter(function (q) { return elig(q, i) || eligFz(q, i); }), second = {}, wk = Math.floor((toUtc(M.dates[i]) / 86400000 + 3) / 7);
      if (!day.length) continue;
      var A = abAt(i)[0], B = abAt(i)[1];
      day.forEach(function (q) {
        var h = st[q.id] = st[q.id] || { wk: null, n1: 0, n2: 0, last: 0, s: 0, sum: 0, bal: 0, want: 0 };
        if (h.wk === wk) return;
        if (h.wk !== null) h.s = h.n1 > h.n2 ? 1 : h.n2 > h.n1 ? 2 : h.last;   // смяната от последната му седмица с „П“
        h.wk = wk; h.n1 = 0; h.n2 = 0; h.bal = h.sum; h.want = h.s ? 3 - h.s : 0;
      });
      day.forEach(function (q) { if (fzAt(q, i) && q.x.codes[i] === B) second[q.id] = true; });
      if (o.snap) day.forEach(function (q) { if ((o.snap[q.id] || [])[i] === B) second[q.id] = true; });
      else {
        var need = Math.ceil(day.length / 2), free = [];
        day.forEach(function (q) {
          if (fzAt(q, i)) { if (!second[q.id]) need--; return; }
          var prev = i > 0 ? E.workedCode(q.x, i - 1) : (o.last || {})[q.id] || '';
          var next = i + 1 < M.days && !elig(q, i + 1) ? E.workedCode(q.x, i + 1) : '';
          if (!restOk(prev, A)) second[q.id] = true;                // остава на смяната от предишния ден
          else if (!restOk(B, next)) need--;                       // първа — утре започва рано
          else free.push(q);
        });
        var rank = function (q) { var w = st[q.id].want; return w === 1 ? 0 : w === 2 ? 2 : 1; };
        var pos = free.slice();
        free.sort(function (a, b) { return rank(a) - rank(b) || st[a.id].bal - st[b.id].bal || pos.indexOf(a) - pos.indexOf(b); });
        free.forEach(function (q, j) { if (j >= Math.max(0, need)) second[q.id] = true; });
      }
      day.forEach(function (q) {
        var h = st[q.id], two = !!second[q.id];
        if (two) { h.n2++; h.last = 2; h.sum--; q.x.codes[i] = B; q.x.before[i] = B; } else { h.n1++; h.last = 1; h.sum++; }
        if (!h.want) h.want = h.last;                               // първата му седмица — остава на смяната от първия ден
      });
    }
    return st;
  };

  /* ── Неделя до затваряне (допълнение на Тенчо 23.12.2026, по поправките на ТРЗ — Кърджали, Раднево, Търговище 01.2027: „не се покрива
     работното време на магазина“) ── Всяка неделя с хора на работа — поне един до затваряне (краят на Д6/1, 18:30: Д6/1 или Д6/3).
     Остане ли без (само Д6/2 след изравняването и делението) — един човек минава на Д6/3 (часовете са същите). Кой: първо „П“ и
     числата, после смален до 8 ч. цял ден, накрая „М“ (избрана първа смяна); при равенство — който е местен най-малко през месеца,
     после по реда в графика. Почивка ≥ 12 ч.; не заключен. Няма ли код за втора смяна в неделя — Д6/1, ако нормата го позволява.
     Командирован (30.12.2026) — не е в обекта: не покрива и не се мести.
     Извън човекочасовете на обекта или официално на друг обект (няма го в Excel за ТРЗ) — не покрива и не се мести. snap (подаден
     месец) — смяната на всеки е от снимката, без да се смята покритието (промяна на друг човек след подаването не я мести).
     Старите месеци — без. */
  E.coverSunday = function (P, M, list, snap) {
    var A = P.sunFirst, F = P.sunFull, B = P.map['В|Н'], kA = P.codes[A], kB = P.codes[B], kF = P.codes[F], n = {};
    if (!kA || !kF || kF.end === null) return;
    if (!kB || kB.kind !== 'work' || kB.hours !== kA.hours || kB.end === null || kB.end < kF.end) { B = F; kB = kF; }
    var add = kB.hours - kA.hours;
    for (var i = 0; i < M.days; i++) {
      if (M.dow[i] !== 7) continue;
      var on = list.filter(function (q) { var k = P.codes[q.x.codes[i]]; var s = (q.r && q.r.staff) || {}; return !!k && k.kind === 'work' && k.hours > 0 && !E.isTrip(P, (q.letters || [])[i]) && (!!snap || !(s.not_in_store_hours === true || (s.official_store && s.official_store !== s.store_name))); });
      if (!on.length || !snap && on.some(function (q) { var k = P.codes[q.x.codes[i]]; return (P.dayCodes && P.dayCodes[M.dates[i]] === q.x.codes[i]) || k.end === null || k.end >= kF.end; })) continue;
      var cand = on.filter(function (q) {
        if (q.x.codes[i] !== A || (q.locked && q.locked[i + 1]) || (q.x.frozen && q.x.frozen[i + 1] !== undefined) || (add && !(q.x.official + add <= q.x.target))) return false;
        if (snap) return (snap[q.id] || [])[i] === B;
        return E.restOk(P, i > 0 ? E.workedCode(q.x, i - 1) : '', B) && E.restOk(P, B, i + 1 < M.days ? E.workedCode(q.x, i + 1) : '');
      });
      var rank = function (q) { var L = (q.letters || [])[i]; return L === 'М' ? 2 : q.x.before[i] === A ? 0 : 1; };
      var pos = cand.slice();
      cand.sort(function (a, b) { return rank(a) - rank(b) || (n[a.id] || 0) - (n[b.id] || 0) || pos.indexOf(a) - pos.indexOf(b); });
      (snap ? cand : cand.slice(0, 1)).forEach(function (w) {
        var x = w.x;
        n[w.id] = (n[w.id] || 0) + 1;
        var was = x.changed.filter(function (c) { return c.day === i + 1; })[0];
        if (was) was.to = B; else if (add) x.changed.push({ day: i + 1, from: A, to: B }); else x.before[i] = B;
        x.codes[i] = B;
        if (add) {
          x.changed.sort(function (a, b) { return a.day - b.day; });
          E.resum(P, M, x, w.hpd);
        }
      });
    }
  };

  /* ── Правилата от 30.12.2026 (решения на Тенчо по поправките на ТРЗ за 01.2027; сесия grafik-pravila-trz) ──────────────
     А) Скъсен дълъг ден → винаги втората 8-часова смяна (Д3/З), и когато е махнат цял ден (E.toSecond в computeRow).
     Б) Неделя, договор 8 ч.: всички работни букви с 8 ч. („П“, „В“, „М“, числото 8, „К“) → до затваряне,
        Д6/3 (P.sun). Никой не започва с отварянето → един човек на Д6/2 (E.openSunday).
     Г) staff.first_shift_only: „П“ = първа смяна, без деленето (E.splitShifts); скъсеният му дълъг ден — също първа.
     Д) До 56 ч. официални часове на седмица пон–нед (E.weekLimit); не става ли — x.weekOver, „Подай“ спира.
     Подаден месец — само ако снимката му е по тях (trz_week на реда). Тя носи и отметката (first_shift), и часовете
     от предходния месец (week_prev), за да не зависи таблицата от смени след подаването. */
  E.weekRules = function (snapRows) { return (snapRows || []).some(function (r) { return !!r && r.trz_week === true; }); };
  E.filedRules = function (setup, snapRows) {
    var out = {}, k, f = { on: E.weekRules(snapRows), first: {}, pre: {} };
    for (k in setup) if (Object.prototype.hasOwnProperty.call(setup, k)) out[k] = setup[k];
    (snapRows || []).forEach(function (r) {
      if (!r) return;
      if (r.first_shift === true) f.first[r.staff_id] = true;
      if (typeof r.week_prev === 'number') f.pre[r.staff_id] = r.week_prev;
    });
    out.filed_rules = f;
    return out;
  };
  // Кодовете на „П“ и „В“ в неделя → един и същ; {open — по-ранният, close — по-късният}.
  E.sundayRule = function (map, codes) {
    var a = map['П|Н'], b = map['В|Н'], ka = codes[a], kb = codes[b];
    if (!ka || !kb || a === b || ka.kind !== 'work' || kb.kind !== 'work' || ka.hours !== kb.hours || ka.end === null || kb.end === null) return null;
    var late = kb.end >= ka.end;
    return { open: late ? a : b, close: late ? b : a };
  };
  E.firstOnly = function (P, staff) { return !!staff && (P.filed ? P.filed.first[staff.id] === true : staff.first_shift_only === true); };

  // Сборът на реда след смяна на кодове извън computeRow (E.coverSunday, E.weekLimit).
  E.resum = function (P, M, x, hpd) {
    var t = E.officialTotals(P, M, x.codes, hpd);
    x.official = t.hours; x.officialAll = t.hours; x.diff = Math.round((t.hours - x.target) * 2) / 2;
    x.holidayHours = t.holHours; x.holidayDays = t.holDays;
    if (x.diff === 0) x.under_norm = '';
    x.under_tol = x.under_norm ? 0 : E.underTol(x.official, x.target);
    x.message = x.diff === 0 ? 'OK' : x.under_norm ? E.UNDER_NORM_TXT + ': ' + x.under_norm : 'под нормата с ' + (-x.diff) + ' ч.' + (x.under_tol ? ' — приет (правило 3)' : '');
  };

  /* Д) Най-много E.WEEK_MAX официални часа на календарна седмица. Ходовете са тези на изравняването (moves): дълъг ↔ къс ден, неделя
     ±1 ч. — дните на работа и почивка не се пипат. Търси се най-малкият брой смени със същия месечен сбор; няма ли — до 3 ч. под нормата
     (правило 3), никога над нея. Първата седмица брои и официалните часове от предходния месец, когато го има. Заключен, замразен
     и ден в командировка не се мести.
     x.weekOver: [{from, to (индекси), hours, soft}]. soft — само предупреждение: пречат часове, които вече не се менят (от предходния месец или
     отработени дни при „Корекция“). */
  E.WEEK_MAX = 56;
  E.weekLimit = function (P, M, list) {
    if (P.filed && !P.filed.on) return;
    var n = M.days, wk = function (i) { return Math.floor((i + M.dow[0] - 1) / 7); };
    list.forEach(function (it) {
      var x = it.x, cs = x.codes, pre = 0, i, w, sum = [], froz = [];
      if (it.hpd < 8) return;
      if (P.filed) pre = P.filed.pre[it.id] || 0;
      else if (it.pc) for (i = it.pc.length - (M.dow[0] - 1); i < it.pc.length; i++) pre += E.codeHours(it.PP, it.pc[i], it.hpd);
      x.weekPrev = pre;
      var isFz = function (j) { return !!x.frozen && x.frozen[j + 1] !== undefined; };
      for (i = 0; i < n; i++) {
        w = wk(i);
        if (sum[w] === undefined) { sum[w] = w === 0 ? pre : 0; froz[w] = false; }
        sum[w] += E.codeHours(P, cs[i], it.hpd);
        if (isFz(i)) froz[w] = true;
      }
      var over = function (s) { return s > E.WEEK_MAX + 1e-9; };
      if (!sum.some(over)) return;
      // За всяка седмица: промяна в половин часове → [брой смени, [[ден, код], …]] с най-малко смени.
      var better = function (o, d, v) { if (!o[d] || v[0] < o[d][0]) o[d] = v; };
      var opts = sum.map(function (s, w1) {
        var st = { 0: [0, []] };
        for (var d = 0; d < n; d++) {
          if (wk(d) !== w1 || isFz(d) || (it.locked && it.locked[d + 1]) || E.isTrip(P, (it.letters || [])[d])) continue;
          var mv = moves(P, cs[d], M.dow[d], M.dates[d]), nx = {};
          Object.keys(st).forEach(function (k) {
            better(nx, k, st[k]);
            mv.forEach(function (m) { better(nx, +k + Math.round(m[0] * 2), [st[k][0] + 1, st[k][1].concat([[d, m[1]]])]); });
          });
          st = nx;
        }
        return st;
      });
      var solve = function (caps) {
        var all = { 0: [0, []] };
        opts.forEach(function (st, w1) {
          var nx = {};
          Object.keys(st).forEach(function (b) {
            if (sum[w1] + b / 2 > caps[w1] + 1e-9) return;
            Object.keys(all).forEach(function (a) { better(nx, +a + +b, [all[a][0] + st[b][0], all[a][1].concat(st[b][1])]); });
          });
          all = nx;
        });
        if (all[0]) return all[0][1];
        for (var q = -1; q >= -2 * E.TOL_UNDER; q--) if (all[q] && (x.under_norm || E.normOk(x.diff + q / 2))) return all[q][1];
        return null;
      };
      var caps = sum.map(function () { return E.WEEK_MAX; }), sol = solve(caps), soft = {};
      if (!sol && pre > 0 && over(sum[0])) {                          // вече отработеното в предходния месец — колкото може по-ниско
        for (var c = E.WEEK_MAX + 0.5; !sol && c <= sum[0] + 1e-9; c += 0.5) { caps[0] = c; sol = solve(caps); }
        soft[0] = !over(sum[0] - pre);
      }
      if (!sol && froz.some(Boolean)) {                               // „Корекция“: отработен ден в седмицата
        froz.forEach(function (f, w1) { if (f && over(sum[w1])) { caps[w1] = sum[w1]; soft[w1] = true; } });
        sol = solve(caps);
      }
      if (sol) {
        var B = E.firstOnly(P, it.r && it.r.staff) ? P.first : P.map['В|' + P.season] || P.first;
        sol.forEach(function (m) {
          var d = m[0], to = m[1], from = cs[d];
          if (to === P.first && M.dow[d] !== 7 && E.codeHours(P, from) > 8 && E.codeHours(P, B) === 8 &&
            E.restOk(P, d > 0 ? cs[d - 1] : '', B) && E.restOk(P, B, cs[d + 1] || '')) to = B;
          cs[d] = to;
          x.changed = x.changed.filter(function (z) { return z.day !== d + 1; });
          if (x.before[d] !== to) x.changed.push({ day: d + 1, from: x.before[d], to: to });
        });
        x.changed.sort(function (a, b) { return a.day - b.day; });
        if (sol.length) E.resum(P, M, x, it.hpd);
      }
      var now = [pre];
      for (i = 0; i < n; i++) { w = wk(i); now[w] = (now[w] || 0) + E.codeHours(P, cs[i], it.hpd); }
      now.forEach(function (s, w1) {
        if (over(s)) x.weekOver.push({ from: Math.max(0, w1 * 7 - M.dow[0] + 1), to: Math.min(n - 1, w1 * 7 - M.dow[0] + 7), hours: s, soft: !!soft[w1] });
      });
    });
  };
  E.weekMsg = function (M, o) {
    return String(o.hours).replace('.', ',') + ' официални ч. в седмицата ' + ddmm(M.dates[o.from]) + '–' + ddmm(M.dates[o.to]) + ' — най-много ' + E.WEEK_MAX + '. Махни или премести смяна от нея.';
  };

  /* Б) Неделя с хора на работа, в която никой не започва с отварянето (началото на Д6/1) → един на по-ранната смяна (Д6/2). Първо „М“ и „само първа
     смяна“, после „П“ и числата, накрая „В“; при равенство — който е местен най-малко. Кой не се брои и не се мести — както в E.coverSunday. Подаден месец — по снимката. */
  E.openSunday = function (P, M, list, snap) {
    var S = P.sun, F = P.codes[P.sunFull], kO = S && P.codes[S.open], cnt = {};
    if (!S || !F || F.start === null || !kO || kO.start === null || kO.start > F.start) return;
    var put = function (x, j) {
      var was = x.changed.filter(function (c) { return c.day === j + 1; })[0];
      if (was) was.to = S.open; else x.before[j] = S.open;
      x.codes[j] = S.open;
    };
    for (var i = 0; i < M.days; i++) {
      if (M.dow[i] !== 7) continue;
      if (snap) {
        list.forEach(function (q) { if (q.x.codes[i] === S.close && (snap[q.id] || [])[i] === S.open) put(q.x, i); });
        continue;
      }
      if (P.dayCodes && P.dayCodes[M.dates[i]]) continue;
      var on = list.filter(function (q) {
        var k = P.codes[q.x.codes[i]], s = (q.r && q.r.staff) || {};
        return !!k && k.kind === 'work' && k.hours > 0 && !E.isTrip(P, (q.letters || [])[i]) && s.not_in_store_hours !== true && !(s.official_store && s.official_store !== s.store_name);
      });
      if (!on.length || on.some(function (q) { var k = P.codes[q.x.codes[i]]; return k.start === null || k.start <= F.start; })) continue;
      var cand = on.filter(function (q) {
        // Затварянето остава покрито (23.12.2026): сам човек или единственият до 18:30 не се мести.
        return on.some(function (o) { var k = P.codes[o.x.codes[i]]; return o !== q && k.end !== null && k.end >= F.end; }) &&
          q.x.codes[i] === S.close && !(q.locked && q.locked[i + 1]) && !(q.x.frozen && q.x.frozen[i + 1] !== undefined) &&
          E.restOk(P, i > 0 ? E.workedCode(q.x, i - 1) : '', S.open) && E.restOk(P, S.open, i + 1 < M.days ? E.workedCode(q.x, i + 1) : '');
      });
      var rank = function (q) { var L = (q.letters || [])[i]; return L === 'М' || E.firstOnly(P, q.r && q.r.staff) ? 0 : L === 'В' ? 2 : 1; };
      var pos = cand.slice();
      cand.sort(function (a, b) { return rank(a) - rank(b) || (cnt[a.id] || 0) - (cnt[b.id] || 0) || pos.indexOf(a) - pos.indexOf(b); });
      if (!cand.length) continue;
      cnt[cand[0].id] = (cnt[cand[0].id] || 0) + 1;
      put(cand[0].x, i);
    }
  };

  /* ── Един служител за месеца ─────────────────────────────────────────── */
  // staff: {hours_per_day, hired_on, left_on, maternity_from, maternity_to}; letters: масив до 31; locked: {"5":"Д1/З"}
  // mate (по избор, 17.12.2026) — другият ред на човек с 2 договора; mateLetters — при втория: буквите на първия
  // (за дела му във вътрешните часове, E.rowDayInternal).
  // opts (по избор, 22.12.2026): { noHoursFill: true } — без E.hoursFill (подаден преди правилото, виж там).
  // { oldTrz: true } (23.12.2026) — месец, подаден преди правилата на ТРЗ: прагът 1 ч., без E.swapLong, отсъствията и
  // неделята — както бяха; { oldDays: true } — подаден само с правилото за нормата: без отсъствията и неделята.
  E.computeRow = function (P, M, staff, letters, locked, mate, mateLetters, opts) {
    var hpd = staff && staff.hours_per_day ? +staff.hours_per_day : 8, pairP = E.pairPart(staff);
    var codes = [], internal = 0, oInt = 0, abs = 0, any = false, notes = [], warn = [];
    locked = E.withMaternity(M, staff, locked);
    var fz = opts && opts.frozen && staff ? opts.frozen[staff.id] || null : null;   // 29.12.2026: замразените дни (E.frozenFor)
    var noLetters = !E.lettersFor(P, hpd);
    // Нормата е само за дните на работа: назначен / напуснал в месеца → работните дни от
    // hired_on до left_on (вкл.) × договора; отсъствията извън тях не я намаляват (04.11.2026).
    var lo = staff && staff.hired_on && staff.hired_on > M.start ? staff.hired_on : M.start;
    var hi = staff && staff.left_on && staff.left_on < M.end ? staff.left_on : M.end;
    var wd = 0, absIn = 0, noDays = 0;
    // Т.3, вариант В (решение на Тенчо 09.12.2026, временно до ТРЗ): делниците в периода на работа,
    // ВКЛ. празниците (декември 2026: 23) — за вътрешната цел; отсъствията на празник (за законовата цел).
    // 22.12.2026 (решение на Тенчо): БЕЗ ръчно въведените почивни дни (M.extra) — те намаляват и вътрешната цел;
    // делник, който е и празник, и почивен (1.01.2027), също се вади. Отсъствие / Б / НО в такъв ден — нищо.
    var wdAll = 0, hasHol = false, hold = {};                         // hold (30.12.2026): дните в командировка
    /* 22.12.2026 (сесия grafik-otvoreni-dva-dogovora): два договора, единият само за част от месеца (hired_on / left_on). Буквите
       са на човека; ден, в който ТОЗИ договор не е назначен, а другият е, не е негов — без код, часове и предупреждение
       (дотогава целта беше 40, а часовете — 80). Ден извън двата договора — както при един (предупреждение, „Подай“ спира). */
    var pairOut = {}, onAt = function (s, iso) { return !(s.hired_on && iso < s.hired_on) && !(s.left_on && iso > s.left_on); };
    if (pairP && mate) M.dates.forEach(function (iso, j) { if (!onAt(staff, iso) && onAt(mate, iso)) pairOut[j] = true; });
    for (var i = 0; i < M.days; i++) {
      var L = (letters && letters[i]) || '';
      var mat = locked[i + 1] === E.MATERNITY;
      if (mat) {                                                    // майчинство: без норма, без часове
        codes.push(E.matCode(M, i));                                // 11.12.2026: събота / неделя — празно
        if (L) warn.push({ day: i + 1, type: 'maternity', text: '„' + L + '“ в майчинство — махни буквата' });
        continue;
      }
      if (L || locked[i + 1]) any = true;
      if (pairOut[i]) { codes.push(''); continue; }
      // ЛД в неделя е грешка (бланката: червено + ПРОВЕРКА „ЛД в неделя“; неделята е ЗД) — не се
      // превежда тихо към Д6/1: кодът остава празен, докато не се смени буквата (05.11.2026).
      var sunLd = L === 'ЛД' && M.dow[i] === 7;
      var trip = !!L && E.isTrip(P, L);
      if (trip) hold[i + 1] = 'К';
      var dc = sunLd ? '' : E.dayCode(P, trip ? 'П' : L, M.dates[i], hpd);           // празнична смяна (А1 / А2 / А3)
      // Вътрешните (работният график, 09.12.2026) — по буквата, вкл. на празник; заключен код без буква — по кода.
      // 17.12.2026: двойката — денят на човека се дели между двата реда (E.rowDayInternal).
      internal += pairP ? E.rowDayInternal(P, staff, mate, L, locked[i + 1], M.dow[i], mateLetters ? mateLetters[i] || '' : '') : L ? E.internalHours(P, L, hpd, M.dow[i]) : locked[i + 1] ? E.innerCodeHours(P, locked[i + 1]) : 0;
      // 22.12.2026 (решение на Тенчо — работният като Excel-а на обектите): „О“ = договорът (8 ч. → 8), всеки ден с
      // буквата, както COUNTIF в бланката; Б и НО — 0 ч. НО се брои отделно (колоната „НО“). Само в сбора на реда —
      // E.internalHours(„О“) остава 0, за да не влиза отпускът в 12 ч. / 56 ч. на седмица (E.dayInternal).
      // Двойката: „О“ на втория ред, изведено от „О4“ на първия — не (в Excel-а О4 = 4 ч. общо, вече при първия).
      if (L === 'О' && !(pairP === 2 && mateLetters && mateLetters[i] === 'О4')) { internal += hpd; oInt += hpd; }
      if (L === 'НО') noDays++;
      var c = locked[i + 1] ? locked[i + 1] : sunLd ? '' : pairP === 1 && E.pairNew(L) ? E.pairOfficialCode(P, L, M.dow[i], hpd, M.dates[i]) : E.officialCode(P, L, M.dow[i], hpd, M.dates[i], pairP);   // 16.12.2026: + обикновената смяна; 17.12: двойката — по договора
      codes.push(c);
      if (M.holiday[i]) hasHol = true;
      var emp = M.dates[i] >= lo && M.dates[i] <= hi;
      if (emp && M.dow[i] <= 5 && !M.holiday[i]) wd++;
      var xd = !!(M.extra && M.extra[i]);
      if (emp && M.dow[i] <= 5 && !xd) wdAll++;
      // Отсъствие намалява нормата САМО в работен ден (решение на Тенчо 09.12.2026): законовата — в обикновен
      // делник (absIn); в събота / неделя — нищо. Вътрешната — от 22.12.2026 не (като Excel-а, виж intTarget).
      // Замразен ден: целта е по кода му в снимката, не по буквата (ТРЗ — отпуск с поправка, приложен в работния след подаването).
      if (E.isAbsence(P, fz && fz[i + 1] !== undefined ? fz[i + 1] : c)) { abs++; if (emp && M.dow[i] <= 5 && !M.holiday[i]) absIn++; }
      if (sunLd) warn.push({ day: i + 1, type: 'sunday_ld', text: 'ЛД в неделя — ползвай ЗД' });
      // Число без код (10.12.2026) — от 16.12.2026 само ако и обикновената смяна по договора липсва (договор без букви).
      if (E.isHours(L) && !c) {
        notes.push({ day: i + 1, type: 'hours', text: L + ' ч. — няма смяна с толкова часа' });
        warn.push({ day: i + 1, type: 'hours_nocode', text: E.hoursMsg(L, M.dates[i]) });
      }
      if (E.isWork(P, L)) {
        // Празничната смяна (А1 / А2) е планирана от ТРЗ → без „смяна на празник“ (01.12.2026).
        if (M.holiday[i] && !(dc && c === dc)) warn.push({ day: i + 1, type: 'holiday', text: 'смяна на празник (' + M.holiday[i] + ')' });
        if (staff && staff.hired_on && M.dates[i] < staff.hired_on) warn.push({ day: i + 1, type: 'before_hire', text: 'смяна преди назначаване' });
        if (staff && staff.left_on && M.dates[i] > staff.left_on) warn.push({ day: i + 1, type: 'after_leave', text: 'смяна след напускане' });
      }
      if (L && !E.isHours(L) && !c && !locked[i + 1] && !sunLd) {
        if (!noLetters) warn.push({ day: i + 1, type: 'unknown', text: 'буквата „' + L + '“ няма код за този ден' });
        else warn.push({ day: i + 1, type: 'no_contract', text: 'няма букви за договор ' + hpd + ' ч.' });
      }
    }
    // Законовата цел — обикновените работни дни (без празниците); отсъствието на празник не я намалява.
    var target = any ? wd * hpd - hpd * absIn : 0;
    // Решение на Тенчо 10.12.2026 (заменя В2 от 09.12): официалният = ТОЧНО законовата норма, ВКЛ. часовете на
    // празник (декември 2026: 20 × 8 = 160 общо, не 160 + празничните). Празничните часове се смятат СЛЕД
    // изравняването (пояснение за ТРЗ).
    // Решение на Тенчо 11.12.2026 (правило 1), както в одобрения график на ТРЗ, Кърджали 12.2026: празничните
    // смени (А1 / А2 / А3 на датата си) НЕ се съкращават — изравняването работи само в другите дни (moves). Отменя
    // „изравняването сваля и празничните дни“ от 10.12.2026. Обикновените кодове на празник (26.12 / 28.12) —
    // с обикновените ходове, както досега.
    var before = codes.slice(), changed = [], removed = [], added = [], reachable = true, guard = locked;
    /* Замразен ден: кодът е от одобрения официален, каквато и да е сметката; влиза в нормата, но нито едно правило не го мести
       (guard — като заключен, вкл. празните). before — кодът по буквата (E.workedCode); еднакви часове (П → първа / втора) — самият код. */
    if (fz) {
      guard = {};
      Object.keys(locked).forEach(function (d) { guard[d] = locked[d]; });
      for (i = 0; i < M.days; i++) {
        if (fz[i + 1] === undefined) continue;
        var own = codes[i], keep = fz[i + 1], hw = E.codeHours(P, own, hpd), hk = E.codeHours(P, keep, hpd);
        guard[i + 1] = guard[i + 1] || E.FROZEN; codes[i] = keep;
        if (own === keep || (hw > 0 && hw === hk)) { before[i] = keep; continue; }
        if (hw > 0 && !keep) removed.push(i + 1);
        if (!own && hk > 0) { added.push(i + 1); changed.push({ day: i + 1, from: '', to: keep, added: true }); }
        else if (hw > 0 || hk > 0) changed.push({ day: i + 1, from: own, to: keep });
      }
    }
    /* Командировка (30.12.2026): денят е точно по договора — никое правило не го удължава, не го мести и не го маха. */
    if (Object.keys(hold).length) {
      var g0 = guard;
      guard = {};
      [hold, g0].forEach(function (o) { Object.keys(o).forEach(function (d) { guard[d] = o[d]; }); });
    }
    var oldTrz = !!(opts && opts.oldTrz), tolH = oldTrz ? E.TOL_UNDER_OLD : E.TOL_UNDER, oldDays = oldTrz || !!(opts && opts.oldDays);
    // 22.12.2026: договор под 8 ч. — официалният по часовете (E.hoursFill); вътрешните без „О = договорът“ (уточнение 2).
    if (!(opts && opts.noHoursFill)) {
      E.hoursFill(P, M, staff, letters, guard, codes, { hpd: hpd, part: pairP, lo: lo, hi: hi, target: target, workInt: internal - oInt })
        .forEach(function (a) { codes[a[0]] = a[1]; added.push(a[0] + 1); changed.push({ day: a[0] + 1, from: '', to: a[1], added: true }); });
      added.sort(function (a, b) { return a - b; });
      changed.sort(function (a, b) { return a.day - b.day; });
    }
    var offH = function () { return E.officialTotals(P, M, codes, hpd).hours; };
    var off = offH();
    var unOk = E.underNormOk(staff) && off < target;                // разрешено под нормата (16.12.2026): без изравняване нагоре
    // Договор под 8 ч. (решение на Тенчо 16.12.2026, Враца 12.2026 — 4 ч., 23 дни, 92 / 80): НАД нормата — същото
    // търсене като при 8 ч. (точно навсякъде, вкл. стъпките на правило 2, после толерансът на правило 3); ходове
    // (moves) — само ако кодовете му ги имат (буквите за 4 ч. — Д5/1, Д5/2 — нямат), иначе само махане на дни.
    // ПОД нормата — както досега: само проверка (правило 3 / недостижимо).
    if (Math.abs(off - target) > 1e-9 && (hpd >= 8 || off > target) && !unOk) {
      // Правило 2 (решение на Тенчо 11.12.2026, заменя решение А от 11.12 — „Подай“ спира, управителят маха дни):
      // над нормата и без точна комбинация → в ОФИЦИАЛНИТЕ кодове се махат цели работни дни един по един, докато
      // изравняването (същото E.balance върху останалите дни) намери точно нормата. Ред (E.removeOrder):
      // (а) дните с празничен код (P.dayCodes — 24, 25, 31.12), по дата — така прави ТРЗ в одобрения график на
      // Кърджали 12.2026; (б) неделите, (в) съботите, (г) делниците — от края на месеца назад. (б)–(г) е избор
      // на чата (във файла на ТРЗ няма еднозначно правило за тях). Не се махат заключени дни, отсъствия, майчинство.
      // Работният график (буквите, вътрешните часове) не се пипа. Няма точна и след всички → правило 3 (долу).
      // Смяна извън периода на работа (преди назначаване / след напускане) → правилото НЕ се прилага (иначе маха
      // дните на работа, а грешните остават); първо се поправя тя — както досега, „Подай“ спира (избор на Code, 11.12.2026).
      var outWork = codes.some(function (c0, j) { return E.codeHours(P, c0) > 0 && (M.dates[j] < lo || M.dates[j] > hi); });
      // Един проход: без махане, после правило 2 стъпка по стъпка; спира на първата стъпка, на която fn намира решение.
      var search = function (fn) {
        var s0 = fn(codes, target - off);
        if (s0) return { sol: s0, rm: [] };
        if (!(off > target) || outWork) return null;
        var cand = E.removeOrder(P, M, codes, guard), trial = codes.slice(), r = [];
        for (var q = 0; q < cand.length; q++) {
          trial[cand[q] - 1] = '';
          r.push(cand[q]);
          var sq = fn(trial, target - E.officialTotals(P, M, trial, hpd).hours);
          if (sq) return { sol: sq, rm: r.slice() };
        }
        return null;
      };
      var exact = function (cs, need) { return E.balance(P, cs, M.dow, guard, need, undefined, M.dates); };
      var tolOnly = function (cs, need) { return E.balance(P, cs, M.dow, guard, need - 0.5, need - tolH, M.dates); };
      // Правило 3 (решение на Тенчо 15.12.2026): ТОЧНОТО НАВСЯКЪДЕ ПЪРВО — целият проход (вкл. всички стъпки на правило 2)
      // търси точно; само ако точно няма никъде — същият проход с толеранса до 1 ч. под нормата (спира на първата
      // стъпка с толеранс; в нея −0,5 преди −1). Иначе ред, който досега излизаше точно с махане на ден, би излязъл
      // −0,5 без махане (проверено върху черновите за 12.2026 — 3 реда; решение на Тенчо 15.12.2026, не „дословно“).
      // 23.12.2026 (ТРЗ): над нормата с по-малко от цял ден — първо дълъг ден → втората 8-часова (E.swapLong), после махане на
      // ден. Точното без махане на ден (с обикновените ходове) остава пред сбор под нормата (решението от 15.12.2026).
      var over = off - target, found = null, firstO = E.firstOnly(P, staff), rules30 = !oldTrz && !(P.filed && !P.filed.on);
      if (!oldTrz && hpd >= 8 && over > 0 && over < hpd && !outWork) {
        var sw = E.swapLong(P, M, codes, guard, over, firstO ? P.first : '');
        if (sw) {
          var swSum = sw.reduce(function (a, x) { return a + E.codeHours(P, codes[x[0] - 1]) - E.codeHours(P, x[1]); }, 0);
          var ex0 = Math.abs(swSum - over) < 1e-9 ? null : exact(codes, -over);
          if (ex0 && !firstO) ex0 = E.toSecond(P, M, codes, ex0);              // и тук дългият ден става втора смяна (същите 8 ч.)
          found = { sol: ex0 || sw, rm: [] };
        }
      }
      found = found || search(exact) || search(tolOnly);
      var sol = found ? found.sol : null, rm = found ? found.rm : [];
      if (sol) {
        rm.forEach(function (d) { changed.push({ day: d, from: codes[d - 1], to: '' }); removed.push(d); codes[d - 1] = ''; });
        if (rules30 && !firstO && !outWork) sol = E.toSecond(P, M, codes, sol);   // 30.12.2026 (А): и след махнат ден скъсеният е втора смяна
        sol.forEach(function (x) { changed.push({ day: x[0], from: codes[x[0] - 1], to: x[1] }); codes[x[0] - 1] = x[1]; });
        changed.sort(function (a, b) { return a.day - b.day; });
        removed.sort(function (a, b) { return a - b; });
        off = offH();
      } else reachable = false;
    } else if (Math.abs(off - target) > 1e-9 && !E.underTol(off, target, tolH) && !unOk) reachable = false;   // договор под 8 ч. под нормата — само проверка (правило 3 — и тук)
    var tot = E.officialTotals(P, M, codes, hpd), holHours = tot.holHours, holDays = tot.holDays;
    var diff = Math.round((off - target) * 2) / 2;                  // всички часове (вкл. на празник) − нормата
    var underTol = E.underTol(off, target, tolH);                   // правило 3: 0 < x ≤ 3 (старите — 1) → приет под нормата; иначе 0
    // Вътрешно — работният график, сякаш празниците са обикновени дни: на празник кодът по договора (не А1 / А2 / А3),
    // цел = всички делници × договора (от 22.12.2026 без „− отсъствията“), и същото изравняване върху целия месец (само за числото —
    // кодовете остават законовите). Месец без празници → точно законовото (еталонът v70 не мърда).
    // Празен празник сред отсъствие (09.12.2026): в работния изглед празен официален празник (делник, в периода
    // на работа), чиито най-близки дни с код от двете страни са едно и също отсъствие (Б / НО / О / Майч) — или
    // от едната страна е краят / началото на месеца — се брои като това отсъствие (иначе Б целия месец = −24 💡).
    // Прескачат се само празните празници и празните събота / неделя; празен обикновен делник прекъсва.
    var intFill = {}, nFill = 0;
    var sideCode = function (i0, st) {
      for (var j = i0 + st; j >= 0 && j < M.days; j += st) {
        if (pairOut[j]) return null;                                // краят на този договор — като края на месеца
        if (before[j] || (letters && letters[j])) return before[j] || '';   // буква без код — не е отсъствие
        if (!M.holiday[j] && M.dow[j] <= 5) return '';
      }
      return null;                                                  // краят / началото на месеца
    };
    for (i = 0; i < M.days && any && hasHol; i++) {
      if (!M.holiday[i] || M.dow[i] > 5 || (M.extra && M.extra[i]) || before[i] || (letters && letters[i]) || M.dates[i] < lo || M.dates[i] > hi) continue;   // почивният (22.12.2026) — като събота / неделя
      var lf = sideCode(i, -1), rt = sideCode(i, 1), fc = lf !== null ? lf : rt;
      if (!fc || (lf !== null && rt !== null && lf !== rt)) continue;
      if (!(E.isAbsence(P, fc) || fc === E.MATERNITY)) continue;
      intFill[i + 1] = fc;
      // 22.12.2026 (като Excel-а): попълненият празник — като буквата до него: О → + договора в часовете,
      // Б / НО → 0 ч. (целта не пада), Майч → извън нормата (целта пада, както досега).
      if (fc === E.MATERNITY) nFill++; else if (fc === 'О') internal += hpd;
    }
    // Вътрешните часове = сумата по буквите (internal), без изравняване (решение на Тенчо 09.12.2026): колона
    // „Часове“ и „До нормата“ са едно и също число. Целта (22.12.2026, решение на Тенчо — като Excel-а на обектите,
    // NETWORKDAYS × 8): ВСИЧКИ делници в периода на работа × договора, вкл. празниците, без ръчните почивни дни и
    // майчинството — О / Б / НО НЕ я свалят (О влиза в часовете; Б и НО — 0 ч., човекът излиза под целта).
    // Официалният (target / diff, по наредбата) — без промяна.
    var intTarget = any ? hpd * (wdAll - nFill) : 0, intHours = internal;
    var intDiff = any ? Math.round((intHours - intTarget) * 2) / 2 : 0;
    // 23.12.2026 (ТРЗ): отсъствие в почивен / празничен ден — само в работния. Най-накрая: вътрешната цел (intFill) гледа before.
    var absOff = {};
    if (!oldDays) codes.forEach(function (c, j) { if (c && !(fz && fz[j + 1] !== undefined) && E.absRest(M, j) && E.isAbsCode(P, c)) { absOff[j + 1] = c; codes[j] = ''; } });
    var manDays = codes.filter(function (c) { var k = P.codes[c]; return !!(c && k && k.kind !== 'absence'); }).length;
    return {
      codes: codes, before: before, changed: changed, internal: internal, frozen: fz,
      weekOver: [], weekPrev: 0,                                     // 30.12.2026 (E.weekLimit)
      absOff: absOff,                                                // 23.12.2026: отсъствията в почивен / празничен ден — само в работния
      pairOut: pairOut,                                              // 22.12.2026: дните (индекс) само на другия договор
      removed: removed,                                              // 11.12.2026 (правило 2): махнатите дни — и в changed с to: ''
      added: added,                                                  // 22.12.2026 (E.hoursFill): добавените дни — и в changed с from: '', added: true
      official: off,                                                 // 10.12.2026: всички часове, вкл. на празник (= target)
      officialAll: off, holidayHours: holHours, holidayDays: holDays, // празничните — част от official (пояснение)
      target: target, diff: diff, reachable: diff === 0 || underTol ? true : reachable,
      under_tol: unOk ? 0 : underTol,
      under_norm: unOk && diff < 0 ? E.underNormReason(staff) : '',   // 16.12.2026: причината за „разрешено под нормата“ (или '')
      // Решение на Тенчо 16.12.2026: изключението покрива и вътрешната цел (работния график) — под нея: причината (или '').
      under_norm_int: E.underNormOk(staff) && intDiff < 0 ? E.underNormReason(staff) : '',                                           // 15.12.2026 (правило 3): с колко часа под нормата е приет официалният (0 — точно / извън)
      intDiff: intDiff, intTarget: intTarget, intHours: intHours, normInternal: wdAll * hpd, intFill: intFill,                   // т.3 В: вътрешна цел (декември 2026: 23 × 8 = 184)
      message: diff === 0 ? 'OK' : unOk && diff < 0 ? E.UNDER_NORM_TXT + ': ' + E.underNormReason(staff) : underTol ? 'под нормата с ' + (-diff) + ' ч. — приет (правило 3)' : diff < 0 ? 'не стигат ' + (-diff) + ' ч.' : 'над нормата с ' + diff + ' ч.',
      absences: abs, manDays: manDays, notes: notes, warnings: warn,
      workDays: wd, norm: wd * hpd,                                  // норма на човека (дните на работа)
      // 22.12.2026: = intTarget (като Excel-а — Б / НО не свалят прага; дотогава — нормата без дните Б / НО).
      internalNorm: intTarget,
      noDays: noDays                                                 // 22.12.2026: дните „НО“ (колоната „НО“ в Excel-а)
    };
  };

  /* ── Подсказка, когато изравняването не стига (11.11.2026) ──────────────
     Най-малката промяна в БУКВИТЕ, след която нормата е постижима: една, после две, три,
     четири еднакви — добави или махни. „Смени ЛД с П“ няма: при изравняването всички работни
     букви в делник имат един и същ обхват (8 ч. → пълната смяна), в неделя — също един, тоест
     смяната на буквата не мести нищо (проверено 11.11.2026 върху настройката за ноември). Проверката е самият computeRow — същите граници на
     изравняването (moves) и същите правила. Нищо не се записва; връща предложението или null.
     Ден: за „добави“ — първите празни дни в назначението (делник преди събота и неделя, без
     празници); за „махни“ — последните дни с тази буква (незаключени).
     24.12.2026 (решение на Тенчо): „добави“ не прави 7 поредни работни дни — такъв ден се прескача (tail — буквите от края
     на предходния месец, последната = последният му ден; без него се броят само дните на месеца). Не стигат ли дните заради
     това → { kind: 'part', count, letter, fit } — колко може да се добавят; без days, защото не е предложение за прилагане.
     „махни“ не маха всички смени на ред с цел > 0 (празният ред е с разлика 0, но не е изравнен). */
  E.HINT_LETTERS = ['П', 'ЛД', 'ЗД', 'В', 'М'];
  E.HINT_ABSENT = ['Б', 'О', 'НО', 'О4'];                          // 22.12.2026: отсъствие за 💡 (+ майчинството)
  E.letterRange = function (P, letter, w, hpd, date) {
    if (letter === 'ЛД' && w === 7) return null;                    // ЛД в неделя — грешка (computeRow)
    var code = E.translate(P, letter, w, hpd, date);
    if (!code) return null;
    var h = E.codeHours(P, code, hpd), lo = h, hi = h;
    if (hpd >= 8) moves(P, code, w, date).forEach(function (m) { lo = Math.min(lo, h + m[0]); hi = Math.max(hi, h + m[0]); });
    return [lo, hi];
  };
  E.normHint = function (P, M, staff, letters, locked, mate, mode, tail) {
    var ik = mode === 'internal' ? 'intDiff' : 'diff';               // т.3 В: в работния изглед — вътрешната цел
    // т.3 (09.12.2026): вътрешната цел е МИНИМУМ — на или над нея е наред; законовата — точно (всички часове, вкл. на празник, 10.12.2026)
    // правило 3 (15.12.2026): законовата — точно или до 3 ч. под нея (E.normOk) → без 💡
    var okD = function (r) { return ik === 'intDiff' ? r.intDiff >= 0 || !!r.under_norm_int : E.rowNormOk(r); };   // + разрешено под нормата (16.12.2026)
    locked = locked || {};
    if (E.pairPart(staff) === 2) return null;                       // т.5: вторият следва първия — 💡 е там
    var hpd = staff && staff.hours_per_day ? +staff.hours_per_day : 8;
    var base = [];
    for (var i = 0; i < M.days; i++) base.push((letters && letters[i]) || '');
    var pair = E.pairPart(staff) === 1 && mate ? mate : null;      // т.5: и вторият договор трябва да стигне нормата
    var both = function (arr) { return okD(E.computeRow(P, M, staff, arr, locked, pair)) && (!pair || okD(E.computeRow(P, M, pair, E.pairLetters(arr, P), {}, staff, arr))); };
    if (both(base)) return null;
    var tgt = E.computeRow(P, M, staff, base, locked, pair)[ik === 'intDiff' ? 'intTarget' : 'target'];
    locked = E.withMaternity(M, staff, locked);                     // т.3: дните на майчинство не са свободни
    var lo = staff && staff.hired_on && staff.hired_on > M.start ? staff.hired_on : M.start;
    var hi = staff && staff.left_on && staff.left_on < M.end ? staff.left_on : M.end;
    var free = [];
    for (i = 0; i < M.days; i++) if (!base[i] && !locked[i + 1] && M.dates[i] >= lo && M.dates[i] <= hi && (!M.holiday[i] || (ik === 'intDiff' && M.dow[i] <= 5 && !(M.extra && M.extra[i])))) free.push(i);   // ръчният почивен — не (22.12.2026)
    /* 22.12.2026 (решение на Тенчо): 💡 не предлага смяна в ден, в който човекът е в отсъствие. Денят с буквата
       (Б / О / НО / О4) и майчинството и досега не са свободни; тук — и празният ден ВЪТРЕ в отсъствие: най-близкият
       ден с буква / заключен код от ДВЕТЕ страни е отсъствие (напр. събота и неделя между два дни Б). Краят на месеца
       не стига — празните дни след последното отсъствие остават свободни. */
    var absAt = function (j) { return E.HINT_ABSENT.indexOf(base[j]) >= 0 || (!base[j] && locked[j + 1] === E.MATERNITY); };
    var near = function (j, st) { for (var q = j + st; q >= 0 && q < M.days; q += st) if (base[q] || locked[q + 1]) return q; return -1; };
    free = free.filter(function (d) { var l = near(d, -1), r = near(d, 1); return !(l >= 0 && r >= 0 && absAt(l) && absAt(r)); });
    free.sort(function (a, b) { return (M.dow[a] >= 6 ? 1 : 0) - (M.dow[b] >= 6 ? 1 : 0) || a - b; });
    var lastOf = function (Y) {                                   // последните дни с буквата, от края
      var out = [];
      for (var j = M.days - 1; j >= 0; j--) if (base[j] === Y && !locked[j + 1]) out.push(j);
      return out;
    };
    var solves = function (edits) {
      var arr = base.slice();
      for (var k = 0; k < edits.length; k++) {
        var e = edits[k];
        if (e.to && !E.translate(P, e.to, M.dow[e.i], hpd, M.dates[e.i])) return false;   // буквата няма код за деня / договора
        if (e.to === 'ЛД' && M.dow[e.i] === 7) return false;                 // ЛД в неделя — грешка
        arr[e.i] = e.to;
      }
      return both(arr);
    };
    /* Работен ден — както в „Ритъмът“ (и О4, и „свободните часове“) + празен ден със заключен код за смяна. */
    var works = function (L) { return E.isWork(P, L) || L === 'О4' || E.isHours(L); };
    var busy = base.map(function (L, j) { var k = !L && P.codes[locked[j + 1]]; return works(L) || !!(k && k.kind !== 'absence'); });
    var run0 = 0;                                                   // работните дни в края на предходния месец
    for (i = (tail || []).length - 1; i >= 0 && works(tail[i]); i--) run0++;
    var seventh = function (on, d) {                                // d е работен → става ли поредица от 7 и повече
      var c = 1, q;
      for (q = d - 1; q >= 0 && on[q]; q--) c++;
      if (q < 0) c += run0;
      for (q = d + 1; q < M.days && on[q]; q++) c++;
      return c >= 7;
    };
    /* Най-много колко от дните cand може да се добавят към on без 7 поредни. Състояние: дължината на поредицата (до 7) и има ли
       в нея добавен ден — готовите 7 поредни на човека не са грешка на подсказката, само не се удължават. */
    var most = function (on, cand) {
      var may = {}, st = {};
      cand.forEach(function (d) { may[d] = 1; });
      st[Math.min(run0, 7) + '|0'] = 0;
      for (var j = 0; j < M.days; j++) {
        var nx = {}, put = function (k, v) { if (!(nx[k] >= v)) nx[k] = v; };
        Object.keys(st).forEach(function (k) {
          var len = Math.min(+k.split('|')[0] + 1, 7), had = k.split('|')[1] === '1', v = st[k];
          if (on[j]) { if (!(had && len >= 7)) put(len + '|' + (had ? 1 : 0), v); return; }
          put('0|0', v);
          if (may[j] && len < 7) put(len + '|1', v + 1);
        });
        st = nx;
      }
      return Object.keys(st).reduce(function (m, k) { return Math.max(m, st[k]); }, 0);
    };
    /* Първите n подходящи дни по реда на cand: пропуска се ден, който прави 7 поредни или не оставя място за останалите. */
    var pick = function (cand, n) {
      if (most(busy, cand) < n) return null;
      var on = busy.slice(), out = [];
      for (var j = 0; j < cand.length && out.length < n; j++) {
        if (seventh(on, cand[j])) continue;
        on[cand[j]] = true;
        if (most(on, cand.slice(j + 1)) >= n - out.length - 1) out.push(cand[j]); else on[cand[j]] = false;
      }
      return out;
    };
    var fits = function (X) { return free.filter(function (d) { return !!E.translate(P, X, M.dow[d], hpd, M.dates[d]) && !(X === 'ЛД' && M.dow[d] === 7); }); };
    var HL = P.hint || E.HINT_LETTERS;                               // т.4: in_hint от екрана
    if (E.pairPart(staff)) HL = HL.filter(function (Y) { return !!E.PAIR_SPLIT[Y]; });   // т.5: двойка — 💡 предлага само П (нарочно и след 17.12.2026: П е обикновената смяна по договорите)
    var present = HL.filter(function (Y) { return base.indexOf(Y) >= 0; }), b, Y, ds;
    for (var n = 1; n <= 4; n++) {
      // добави n еднакви
      for (var a = 0; a < HL.length; a++) {
        var X = HL[a], ok = fits(X), last = '';
        for (var s = 0; s + n <= ok.length && s < 8; s++) {
          var days = pick(ok.slice(s), n);
          if (!days) break;                                        // от по-късно начало няма да са повече
          if (days.join() === last) continue;                      // началният ден е прескочен — същите дни
          last = days.join();
          if (solves(days.map(function (d) { return { i: d, to: X }; }))) return { kind: 'add', count: n, letter: X, days: days.map(function (d) { return d + 1; }),
            // работният изглед (09.12.2026): часовете на буквата (без изравняване); законовият — обхватът на изравняването
            range: ik === 'intDiff' ? [E.internalHours(P, X, hpd, M.dow[days[0]]), E.internalHours(P, X, hpd, M.dow[days[0]])] : E.letterRange(P, X, M.dow[days[0]], hpd, M.dates[days[0]]) };
        }
      }
      // махни n еднакви (последните)
      for (b = 0; b < present.length; b++) {
        Y = present[b]; ds = lastOf(Y).slice(0, n);
        if (ds.length === n && !(tgt > 0 && busy.filter(Boolean).length <= n) && solves(ds.map(function (d) { return { i: d, to: '' }; }))) return { kind: 'remove', count: n, from: Y, days: ds.map(function (d) { return d + 1; }) };
      }
    }
    /* Няма пълно предложение: и с всички възможни дни часовете не стигат → причината са 7-те поредни. */
    var X0 = HL[0], cand = X0 ? fits(X0) : [], top = most(busy, cand);
    if (X0 && top < cand.length) {
      var fit = pick(cand, top), all = base.slice();
      fit.forEach(function (d) { all[d] = X0; });
      var short = function (r) { return !okD(r) && r[ik] < 0; };
      var r1 = E.computeRow(P, M, staff, all, locked, pair), r2 = pair ? E.computeRow(P, M, pair, E.pairLetters(all, P), {}, staff, all) : null;
      // двойка в работния — по сбора на двата договора, както го приема екранът (grPairSum)
      if (r2 && ik === 'intDiff' ? (short(r1) || short(r2)) && r1.intDiff + r2.intDiff < 0 : short(r1) || (r2 && short(r2)))
        return { kind: 'part', count: top, letter: X0, fit: fit.map(function (d) { return d + 1; }).sort(function (p, q) { return p - q; }) };
    }
    return null;
  };

  /* ── Обяснение към подсказката (01.12.2026) ─────────────────────────────
     Когато изравняването НЕ стига (reachable = false), а причината е броят дни: нормата в дни
     (target / договора) срещу работните дни на реда. Над нормата с повече дни → „махни“ (всеки
     ден е поне 8 ч. — ЛД / ЗД се свалят до 8, не под); под нормата с по-малко дни → „добави“.
     Плюс неработните делници в месеца (празниците, които смаляват нормата) и смените на празник.
     Нищо не се записва; null, ако редът е на нормата. dir = null → само празниците. */
  E.normExplain = function (P, M, staff, letters, locked, mode, mate) {
    var hpd = staff && staff.hours_per_day ? +staff.hours_per_day : 8;
    var base = [];
    for (var i = 0; i < M.days; i++) base.push((letters && letters[i]) || '');
    var r = E.computeRow(P, M, staff, base, locked || {}, mate || null);
    var inner = mode === 'internal';                                // т.3 В: вътрешната цел, без изравняване
    var dif = inner ? r.intDiff : r.diff, tg = inner ? r.intTarget : r.target;
    if (dif === 0 || (inner && dif > 0)) return null;               // вътрешната цел е минимум (09.12.2026)
    if (!inner && E.diffInTol(dif)) return null;                    // правило 3 (15.12.2026): до 3 ч. под законовата — наред
    if (!inner && r.under_norm) return null;                        // разрешено под нормата (16.12.2026) — наред
    if (inner && r.under_norm_int) return null;                     // …и вътрешната цел (решение на Тенчо 16.12.2026)
    // законово (10.12.2026) и вътрешно — всички дни, вкл. на празник
    var normDays = Math.round(tg / hpd), days = r.manDays, dir = null, need = 0;
    if ((inner || !r.reachable) && dif > 0 && days > normDays) { dir = 'remove'; need = days - normDays; }
    else if ((inner || !r.reachable) && dif < 0 && days < normDays) { dir = 'add'; need = normDays - days; }
    var used = E.WORK_LETTERS.concat(Object.keys(P.extraWork || {}).sort()).filter(function (Y) { return base.indexOf(Y) >= 0; });
    var flex = hpd >= 8 ? ['ЛД', 'ЗД'].filter(function (Y) { return base.indexOf(Y) >= 0; }) : [];
    var hol = [], onHol = [];
    for (i = 0; i < M.days && !inner; i++) {                       // вътрешно празниците са работни — без бележката
      if (M.holiday[i] && M.dow[i] <= 5) hol.push(i + 1);
      if (M.holiday[i] && E.isWork(P, base[i])) onHol.push({ day: i + 1, letter: base[i] });
    }
    return { hpd: hpd, target: tg, normDays: normDays, days: days, letters: used, dir: dir, need: need,
      flexFloor: dir === 'remove' ? flex : [], holidays: hol, onHoliday: onHol };
  };

  /* ── Почивки и седмични часове (ВТР чл. 19, от 01.11.2026; ТЦД 3 / ТЦД 4 / Темакс Юг) ──
     смяна до 12 ч.; работна седмица до 56 ч.; междудневна почивка ≥ 12 ч.; междуседмична ≥ 36 ч.
     От 04.11.2026 кодовете имат начало/край (grafik_vtr_codes.start_time / end_time — рамката
     на смяната; hours са нетните часове и не се сверяват с нея). По часовник:
       - междудневна почивка: от края на смяната до началото на следващата, ≥ 12 ч.;
       - междуседмична: във всеки 7 поредни дни поне една непрекъсната почивка ≥ 36 ч.
     Ден без часове (число без код, „К“, отпаднал код; число С код — по кода, 10.12.2026) → за 7-те дни, които го съдържат,
     остава проверката по дни (7 поредни работни дни = няма 36 ч.), а 12-те часа не се смятат.
     Отсъствия (О, Б, Н) и празен ден = почивка. „Свободните часове“ са работен ден с тези часове. */
  function dayInfo(P, code, letter, hpd) {
    // Число с код (10.12.2026) — като буква: часовете и рамката на кода; число без код — толкова часа, без рамка.
    var k = code ? P.codes[code] : null;
    var hrs = k ? E.codeHours(P, code, hpd) : E.hoursVal(letter);   // hpd: „К“ под 8 ч. — по договора (17.12.2026)
    var worked = !!(k && k.kind !== 'absence') || E.isHours(letter);
    // „К“ (30.12.2026): кодът е само за официалния — действителният час на командировката не се знае, както досега.
    var timed = worked && !!k && k.start !== null && k.end !== null && k.end > k.start && !(letter && E.isTrip(P, letter));
    return { worked: worked, hours: hrs, shift: E.codeHours(P, code, hpd), start: timed ? k.start : null, end: timed ? k.end : null };
  }
  function hm(min) { var m = ((min % 1440) + 1440) % 1440; return pad(Math.floor(m / 60)) + ':' + pad(m % 60); }
  function hrsTxt(min) { return String(Math.round(min / 30) / 2).replace('.', ','); }
  function ddmm(s) { return s.slice(8, 10) + '.' + s.slice(5, 7); }
  /* Вътрешните часове на един ден — същото като сбора в computeRow (буквата; заключен код без буква — кодът;
     майчинство — 0). За проверките на работния график (16.12.2026, grafik-raboten-dopalnenia). */
  E.dayInternal = function (P, hpd, L, lockedCode, w) {
    if (lockedCode === E.MATERNITY) return 0;
    return L ? E.internalHours(P, L, hpd, w) : lockedCode ? E.innerCodeHours(P, lockedCode) : 0;
  };
  // days: [{date, worked, hours, shift, own, ih}] — own = денят е от текущия месец; ih — вътрешните часове на деня.
  // known: дали дните преди месеца са известни (иначе първата седмица е „непълна“).
  E.restWarnings = function (days, M, knownBefore) {
    var warn = [], i, first = null;   // first — индексът на първия ден от месеца в days
    for (i = 0; i < days.length; i++) if (days[i].own) { first = i; break; }
    // 1а) Междудневна почивка ≥ 12 ч. — между две смени в поредни дни, и двете с часове.
    for (i = 0; i + 1 < days.length; i++) {
      var a = days[i], b = days[i + 1];
      if (!b.own || !a.worked || !b.worked || a.start === null || b.start === null) continue;
      var gap = 1440 + b.start - a.end;
      if (gap < 12 * 60) warn.push({ day: +b.date.slice(8, 10), type: 'daily_rest',
        text: 'почивка ' + hrsTxt(gap) + ' ч. между смените (' + ddmm(a.date) + ' ' + hm(a.end) + ' → ' + ddmm(b.date) + ' ' + hm(b.start) + ') — под 12 ч.' });
    }
    // 1б) Междуседмична почивка ≥ 36 ч. във всеки 7 поредни дни. Заетото време: смените с часове
    //     точно, работен ден без часове — цял ден. Почивка = празнина между заетите отрязъци;
    //     празнината преди първата / след последната известна смяна е неограничена.
    //     Почивката „принадлежи“ на 7-те дни, ако е ≥ 36 ч. И поне 24 ч. от нея (цяло денонощие)
    //     са в тези 7 дни. Само „застъпва“ е малко: 7 работни дни пон–нед минаваха, защото
    //     почивката до 08:00 в понеделник застъпва прозореца с 8 ч. „Изцяло вътре“ е много:
    //     „6 дни + свободна неделя“ (Сб 19:30 → Пн 08:00) се реже в края на седмицата и гърми
    //     фалшиво. При смени 08:00–20:00 правилото съвпада със „свободен ден на всеки 7“.
    var busy = [];
    days.forEach(function (x, k) {
      if (!x.worked) return;
      if (x.start !== null) busy.push([k * 1440 + x.start, k * 1440 + x.end]);
      else busy.push([k * 1440, (k + 1) * 1440]);
    });
    var gaps = [], prevEnd = -Infinity;
    busy.forEach(function (bz) { gaps.push([prevEnd, bz[0]]); prevEnd = bz[1]; });
    gaps.push([prevEnd, Infinity]);
    var bad = [];                                   // [начален ден на прозореца, режим, най-дългата почивка]
    for (var w = 0; first !== null && w + 7 <= days.length; w++) {
      if (w + 6 < first) continue;                  // прозорецът трябва да докосва месеца
      var win = days.slice(w, w + 7);
      var untimed = win.some(function (x) { return x.worked && x.start === null; });
      if (untimed) {
        if (win.every(function (x) { return x.worked; })) bad.push([w, 'day', 0]);
        continue;
      }
      var ws = w * 1440, we = (w + 7) * 1440, best = 0;
      var okRest = false;
      gaps.forEach(function (g) {
        var inside = Math.min(g[1], we) - Math.max(g[0], ws);
        if (inside <= 0) return;
        var len = g[1] - g[0];
        if (isFinite(len)) best = Math.max(best, len);
        if (len >= 36 * 60 && inside >= 24 * 60) okRest = true;
      });
      if (!okRest) bad.push([w, 'clock', best]);
    }
    // Съседните прозорци със същия режим → едно предупреждение за целия отрязък.
    for (i = 0; i < bad.length; i++) {
      var j = i;
      while (j + 1 < bad.length && bad[j + 1][0] === bad[j][0] + 1 && bad[j + 1][1] === bad[i][1]) j++;
      var from = bad[i][0], to = bad[j][0] + 6, dIn = Math.max(from, first), txt;
      if (bad[i][1] === 'day') txt = (to - from + 1) + ' поредни работни дни (' + ddmm(days[from].date) + '–' + ddmm(days[to].date) + ') — няма 36 ч. седмична почивка';
      else {
        var longest = Infinity;
        for (var q = i; q <= j; q++) longest = Math.min(longest, bad[q][2]);
        txt = 'няма непрекъсната почивка ≥ 36 ч. в 7 поредни дни (' + ddmm(days[from].date) + '–' + ddmm(days[to].date) + ') — най-дългата е ' + hrsTxt(longest) + ' ч.';
      }
      warn.push({ day: +days[dIn].date.slice(8, 10), type: 'no_weekly_rest', text: txt });
      i = j;
    }
    // 2) Календарни седмици пон–нед, които докосват месеца.
    var byDate = {};
    days.forEach(function (d) { byDate[d.date] = d; });
    var d0 = M.start;
    while (dow(d0) !== 1) d0 = addDays(d0, -1);
    for (var wk = d0; wk <= M.end; wk = addDays(wk, 7)) {
      var sum = 0, missing = false;
      for (var k = 0; k < 7; k++) {
        var dd = addDays(wk, k), x = byDate[dd];
        if (x) sum += x.hours;
        else if (dd < M.start ? !knownBefore : true) missing = true;
      }
      if (sum > 56 + 1e-9) {
        var dIn = wk < M.start ? M.start : wk;
        warn.push({ day: +dIn.slice(8, 10), type: 'week_over_56',
          text: (Math.round(sum * 2) / 2) + ' ч. в седмицата ' + ddmm(wk) + '–' + ddmm(addDays(wk, 6)) + ' (пон–нед) — над 56 ч.' + (missing ? ' (непълна седмица)' : '') });
      }
    }
    // 3) Смяна над 12 ч. — по часовете на ОФИЦИАЛНИЯ код. От 16.12.2026 числото в работния може да е до 24, но без
    // законов код то влиза с обикновената смяна по договора — тук се проверява тя (claude/open/16-12-grafik-k-obiknovena-smyana.md).
    days.forEach(function (x) {
      if (x.own && x.shift > 12 + 1e-9) warn.push({ day: +x.date.slice(8, 10), type: 'shift_over_12', text: 'смяна ' + x.shift + ' ч. — над 12 ч.' });
    });
    /* 4) Работният график (решение на Тенчо 16.12.2026, grafik-raboten-dopalnenia): същите граници по ВЪТРЕШНИТЕ часове
       (числото / internal_hours на буквата) — над 12 ч. на ден, над 56 ч. в седмица пон–нед. Само предупреждение, НЕ
       спира „Подай“; официалните (1–3) — без промяна. Само ако официалната проверка за същия ден / седмица мълчи. */
    days.forEach(function (x) {
      if (x.own && typeof x.ih === 'number' && x.ih > 12 + 1e-9 && !(x.shift > 12 + 1e-9))
        warn.push({ day: +x.date.slice(8, 10), type: 'int_shift_over_12', text: 'работен график: ' + String(x.ih).replace('.', ',') + ' ч. на ' + ddmm(x.date) + ' — над 12 ч.' });
    });
    if (days.some(function (x) { return typeof x.ih === 'number'; })) {
      for (var wk2 = d0; wk2 <= M.end; wk2 = addDays(wk2, 7)) {
        var isum = 0, osum = 0, miss2 = false;
        for (var k2 = 0; k2 < 7; k2++) {
          var dd2 = addDays(wk2, k2), x2 = byDate[dd2];
          if (x2) { isum += typeof x2.ih === 'number' ? x2.ih : 0; osum += x2.hours; }
          else if (dd2 < M.start ? !knownBefore : true) miss2 = true;
        }
        if (isum > 56 + 1e-9 && !(osum > 56 + 1e-9)) {
          var dIn2 = wk2 < M.start ? M.start : wk2;
          warn.push({ day: +dIn2.slice(8, 10), type: 'int_week_over_56',
            text: 'работен график: ' + String(Math.round(isum * 2) / 2).replace('.', ',') + ' ч. в седмицата ' + ddmm(wk2) + '–' + ddmm(addDays(wk2, 6)) + ' (пон–нед) — над 56 ч.' + (miss2 ? ' (непълна седмица)' : '') });
        }
      }
    }
    return warn;
  };

  // Кой е в графика за месеца: не е напуснал преди първия ден и не е назначен след последния.
  /* ── Отпуски по фирмената политика (етап В, 24.11.2026) ───────────────────
     „Основен файл в 1.0“ — позволените периоди за платен отпуск. Решения на Тенчо 23.11.2026:
     всяко „О“ = 1 ден, без значение от деня от седмицата; поредните — почивните дни между О НЕ
     прекъсват серията, прекъсва я само работна смяна (работна буква или свободни часове).
     Нищо от това не спира „Подай“ — само предупреждение. Числата са в app_settings
     (grafik_leave_policy), тук са само резервните стойности. */
  E.LEAVE_POLICY = { summer_months: [5, 6, 7, 8], max_consecutive: 5, max_total: 7, probation_months: 6 };
  E.leavePolicy = function (raw) {
    var p = {}, d = E.LEAVE_POLICY, v = raw && typeof raw === 'object' ? raw : {};
    var int = function (x, def) { var n = +x; return isFinite(n) && n >= 0 && Math.floor(n) === n ? n : def; };
    var sm = Array.isArray(v.summer_months) ? v.summer_months.map(Number).filter(function (m) { return m >= 1 && m <= 12 && Math.floor(m) === m; }) : null;
    p.summer_months = sm && sm.length ? sm : d.summer_months.slice();
    p.max_consecutive = int(v.max_consecutive, d.max_consecutive);
    p.max_total = int(v.max_total, d.max_total);
    p.probation_months = int(v.probation_months, d.probation_months);
    return p;
  };
  // „Назначен на“ + N месеца (31.08 + 6 → 28.02 / 29.02 — краят на месеца, ако денят го няма).
  E.addMonths = function (s, n) {
    var y = +s.slice(0, 4), m = +s.slice(5, 7) - 1 + n, d = +s.slice(8, 10);
    y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
    var last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return ymd(y, m + 1, Math.min(d, last));
  };
  // Т.3 (03.12.2026): буква извън известните (нова от „Смени и букви“) — смяна; прекъсва серията „О“.
  // Тук няма настройката на месеца; нова буква за отсъствие няма (както activeInMonth в grafik-api).
  function isWorkCell(L) { return E.WORK_LETTERS.indexOf(L) >= 0 || E.isHours(L) || (!!L && E.KNOWN_LETTERS.indexOf(L) < 0); }
  function fmtDays(days) { return days.map(function (s) { return ddmm(s); }).join(', '); }
  // policy — E.leavePolicy(...); M — monthInfo на отворения месец; staff — {hired_on};
  // letters — буквите на човека за месеца; before — [{ym, letters}] за летните месеци от
  // годината ПРЕДИ този (липсващ месец — просто го няма: нито О, нито прекъсване).
  // Връща [{type, day, days:[номер на ден в месеца], text}] — days са дните за оцветяване.
  E.leaveWarnings = function (policy, M, staff, letters, before) {
    var P = policy || E.leavePolicy(null), out = [], L = letters || [];
    var summer = P.summer_months.indexOf(M.month) >= 0;
    var curO = [];
    for (var i = 0; i < M.days; i++) if (L[i] === 'О') curO.push(i + 1);
    if (!curO.length) return out;
    if (summer) {
      // Хронологично: летните месеци преди този + този.
      var seq = [];
      (before || []).slice().sort(function (a, b) { return a.ym < b.ym ? -1 : 1; }).forEach(function (b) {
        if (!b || !b.ym || b.ym.slice(0, 4) !== String(M.year) || b.ym >= M.ym) return;
        if (P.summer_months.indexOf(+b.ym.slice(5, 7)) < 0) return;
        var bm = E.monthInfo(b.ym, []);
        for (var k = 0; k < bm.days; k++) seq.push({ date: bm.dates[k], L: (b.letters || [])[k] || '', cur: false, day: k + 1 });
      });
      for (var j = 0; j < M.days; j++) seq.push({ date: M.dates[j], L: L[j] || '', cur: true, day: j + 1 });
      // 1) Общо за лятото: дните на текущия месец след позволения брой.
      var n = 0, over = [];
      seq.forEach(function (x) { if (x.L === 'О') { n++; if (x.cur && n > P.max_total) over.push(x); } });
      if (over.length) {
        out.push({ type: 'leave_total', day: over[0].day, days: over.map(function (x) { return x.day; }),
          text: 'О общо за лятото: ' + n + ' дни (позволени ' + P.max_total + ') — над лимита: ' + fmtDays(over.map(function (x) { return x.date; })) });
      }
      // 2) Поредни: серия О, прекъсната само от работна смяна.
      var run = [];
      var flush = function () {
        if (run.length > P.max_consecutive && run.some(function (x) { return x.cur; })) {
          var cd = run.filter(function (x) { return x.cur; });
          out.push({ type: 'leave_series', day: cd[0].day, days: cd.map(function (x) { return x.day; }),
            text: run.length + ' поредни дни О (' + ddmm(run[0].date) + '–' + ddmm(run[run.length - 1].date) + ') — позволени ' + P.max_consecutive });
        }
        run = [];
      };
      seq.forEach(function (x) { if (x.L === 'О') run.push(x); else if (isWorkCell(x.L)) flush(); });
      flush();
    }
    // 3) Първите N месеца от „Назначен на“ — само предупреждение (ВТР чл. 22: след 4 месеца стаж).
    if (staff && staff.hired_on && P.probation_months > 0) {
      var until = E.addMonths(String(staff.hired_on).slice(0, 10), P.probation_months);
      var early = curO.filter(function (d) { return M.dates[d - 1] < until; });
      if (early.length) {
        out.push({ type: 'leave_probation', day: early[0], days: early,
          text: 'О в първите ' + P.probation_months + ' месеца от назначаването (до ' + ddmm(addDays(until, -1)) + '): ' + fmtDays(early.map(function (d) { return M.dates[d - 1]; })) });
      }
    }
    return out.sort(function (a, b) { return a.day - b.day; });
  };

  E.inMonth = function (M, staff) {
    return !(staff.left_on && staff.left_on < M.start) && !(staff.hired_on && staff.hired_on > M.end);
  };

  // Кодът на деня за ВТР чл. 19 (почивки, 56 ч.): махнатият по правило 2 ден (11.12.2026) е махнат само в официалния —
  // човекът го работи по работния график, затова проверките го броят с кода преди махането (избор на Code, 11.12.2026).
  // 22.12.2026: добавеният по часовете ден (E.hoursFill) е само в официалния — за ВТР чл. 19 на работния не е работен.
  E.workedCode = function (x, i) { return (x.removed && x.removed.indexOf(i + 1) >= 0) || (x.added && x.added.indexOf(i + 1) >= 0) ? x.before[i] : x.codes[i]; };
  // Целият месец на обекта. rows: [{staff, letters, locked}] → редовете + сборовете.
  // prev (по избор): {setup, ym, rows: {staff_id: {letters, locked}}} — предходният месец,
  // за седмицата и поредните дни през границата. Без него първата седмица е „непълна“.
  // opts (по избор, 22.12.2026): { noHoursFill: true } — без E.hoursFill (към computeRow; grHoursFillOn в grafik.js);
  // { snap: {staff_id: codes} } (23.12.2026) — подаден месец: първа / втора за „П“ — от снимката (E.splitShifts). prev.snap — същото;
  // opts.oldTrz / prev.old_trz (23.12.2026) — месецът е подаден преди правилата на ТРЗ (виж computeRow).
  // prev.shifts_only — месецът почва в понеделник: предходният е само за ротацията, без проверките по чл. 19 през границата.
  E.computeMonth = function (setup, ym, rows, prev, opts) {
    var P = E.prepare(setup), M = E.monthInfo(ym, setup.extra_days);
    var out = [], tot = { manDays: 0, manHours: 0, offNorm: 0, o: 0, b: 0, n: 0 }, notes = [];
    var PP = prev && prev.setup ? E.prepare(prev.setup) : null, PM = PP ? E.monthInfo(prev.ym, prev.setup.extra_days) : null;
    var firstMon = M.start; while (dow(firstMon) !== 1) firstMon = addDays(firstMon, -1);
    if (firstMon < M.start && !PP) {
      notes.push('Седмицата ' + ddmm(firstMon) + '–' + ddmm(addDays(firstMon, 6)) + ' е непълна — няма данни за предходния месец; проверките за 56 ч. и за поредните дни ползват само дните от този месец.');
    }
    var firstOf = {}, secondOf = {}, pairDays = {};                 // т.5: двойките — първият / вторият ред по pair_id
    rows.forEach(function (r) { if (E.pairPart(r.staff) === 1 && E.inMonth(M, r.staff)) firstOf[r.staff.pair_id] = r; });
    rows.forEach(function (r) { if (E.pairPart(r.staff) === 2 && E.inMonth(M, r.staff)) secondOf[r.staff.pair_id] = r; });
    var list = [], pList = [], pLast = {};
    rows.forEach(function (r) {
      if (!E.inMonth(M, r.staff)) return;
      var part = E.pairPart(r.staff), mate1 = part === 2 ? firstOf[r.staff.pair_id] : null;
      if (mate1) r = { staff: r.staff, letters: E.pairLetters(mate1.letters, P), locked: {} };   // вторият — само от първия
      var mateS = part === 1 ? (secondOf[r.staff.pair_id] || {}).staff || null : part === 2 && mate1 ? mate1.staff : null;
      var x = E.computeRow(P, M, r.staff, r.letters, r.locked, mateS, mate1 ? mate1.letters || [] : null, opts);
      var hpd0 = r.staff && r.staff.hours_per_day ? +r.staff.hours_per_day : 8, sid = r.staff ? r.staff.id : undefined;
      var it = { id: sid, hpd: hpd0, letters: r.letters, locked: r.locked, x: x, r: r, part: part, mate1: mate1, mateS: mateS, first: E.firstOnly(P, r.staff), PP: PP };
      if (PP) {
        it.pr = (prev.rows && r.staff && prev.rows[sid]) || { letters: [], locked: {} };
        it.px = E.computeRow(PP, PM, r.staff, it.pr.letters, it.pr.locked, null, null, { oldTrz: prev.old_trz === true, oldDays: prev.old_days === true, frozen: prev.frozen || null });
        pList.push({ id: sid, hpd: hpd0, letters: it.pr.letters, locked: it.pr.locked, x: it.px, first: E.firstOnly(PP, r.staff) });
      }
      list.push(it);
    });
    // 30.12.2026 (Д): преди деленето — местят се само часове. Предходният месец — както е подаден (снимката), черновата — по същото правило.
    if (PP && prev.old_trz !== true) E.weekLimit(PP, PM, pList);
    if (PP) list.forEach(function (it) { it.pc = ((prev.snap && prev.snap[it.id]) || it.px.codes).slice(0, PM.days); });
    if (!(opts && opts.oldTrz)) E.weekLimit(P, M, list);
    // 23.12.2026: „П“ → първа / втора — върху целия обект, преди проверките за почивките (E.splitShifts).
    var shiftSt = PP ? E.splitShifts(PP, PM, pList, { snap: prev.snap }) : {};
    pList.forEach(function (q) { pLast[q.id] = E.workedCode(q.x, PM.days - 1); });
    E.splitShifts(P, M, list, { snap: opts && opts.snap, state: shiftSt, last: pLast });
    if (!(opts && (opts.oldTrz || opts.oldDays))) { E.coverSunday(P, M, list, opts && opts.snap); E.openSunday(P, M, list, opts && opts.snap); }   // 23.12.2026; 30.12.2026
    if (prev && prev.shifts_only) PP = null;
    list.forEach(function (it) {
      var r = it.r, x = it.x, part = it.part, mate1 = it.mate1, mateS = it.mateS;
      var mL = mate1 ? mate1.letters || [] : [], pmL = PP && mate1 && prev.rows && prev.rows[mate1.staff.id] ? prev.rows[mate1.staff.id].letters || [] : [];
      x.staff = r.staff;
      if (part) x.pair = { id: r.staff.pair_id, part: part, letters: (r.letters || []).slice() };
      // 17.12.2026: „само П, О, Б, НО“ (pair_letter) отпада — решение на Тенчо.
      var days = [], hpdR = r.staff && r.staff.hours_per_day ? +r.staff.hours_per_day : 8, lkR = E.withMaternity(M, r.staff, r.locked);
      if (PP) {
        var pr = it.pr, px = it.px, plk = E.withMaternity(PM, r.staff, pr.locked);
        for (var p = 0; p < PM.days; p++) {
          var pi = dayInfo(PP, E.workedCode(px, p), (pr.letters || [])[p] || '', hpdR);
          days.push({ date: PM.dates[p], worked: pi.worked, hours: pi.hours, shift: pi.shift, start: pi.start, end: pi.end, own: false,
            ih: E.rowDayInternal(PP, r.staff, mateS, (pr.letters || [])[p] || '', plk[p + 1], PM.dow[p], pmL[p] || '') });
        }
      }
      for (var d = 0; d < M.days; d++) {
        var di = dayInfo(P, E.workedCode(x, d), x.pairOut[d] ? '' : (r.letters || [])[d] || '', hpdR);
        days.push({ date: M.dates[d], worked: di.worked, hours: di.hours, shift: di.shift, start: di.start, end: di.end, own: true,
          ih: E.rowDayInternal(P, r.staff, mateS, (r.letters || [])[d] || '', lkR[d + 1], M.dow[d], mL[d] || '') });
      }
      if (part) (pairDays[r.staff.pair_id] = pairDays[r.staff.pair_id] || {})[part] = { x: x, days: days };
      else E.restWarnings(days, M, !!PP).forEach(function (w) { x.warnings.push(w); });
      // 30.12.2026 (Д): официална седмица над 56 ч. — и меката (вече отработени часове), която не спира „Подай“.
      x.weekOver.forEach(function (w) { x.warnings.push({ day: w.from + 1, type: 'off_week_over_56', soft: w.soft, text: 'официален: ' + E.weekMsg(M, w) }); });
      x.warnings.sort(function (a, b) { return a.day - b.day; });
      out.push(x);
      // Т.6 (02.12.2026): „Не влиза в човекочасовете на обекта“ — редът остава (нормата, ТРЗ), сборът — не.
      if (!(r.staff && r.staff.not_in_store_hours === true)) { tot.manDays += x.manDays; tot.manHours += x.official; }
      if (!E.rowNormOk(x)) tot.offNorm++;                         // правило 3: до 3 ч. под нормата — не е „извън“
      x.codes.forEach(function (c) { if (c === 'О') tot.o++; else if (c === 'Б') tot.b++; else if (c === 'Н') tot.n++; });
    });
    // Т.5: ВТР чл. 19 върху СБОРА на двата договора (един човек) — предупрежденията са на първия ред;
    // ред без двойка в месеца (другият е извън месеца) — сам.
    Object.keys(pairDays).forEach(function (pid) {
      var a = pairDays[pid][1], b = pairDays[pid][2];
      var host = a || b, days = a && b ? E.pairDays(a.days, b.days) : host.days;
      E.restWarnings(days, M, !!PP).forEach(function (w) { host.x.warnings.push(w); });
      host.x.warnings.sort(function (p1, p2) { return p1.day - p2.day; });
    });
    return { month: M, rows: out, totals: tot, notes: notes };
  };
  // Денят на човек с 2 договора: работил — ако е работил по някой от тях; часове — сборът; от — най-ранното
  // начало, до — най-късният край (без начало/край на някой от работните → без часовник за деня).
  E.pairDays = function (da, db) {
    return da.map(function (a, i) {
      var b = db[i] || { worked: false, hours: 0, shift: 0, start: null, end: null };
      var w = a.worked || b.worked;
      var untimed = (a.worked && a.start === null) || (b.worked && b.start === null);
      var st = null, en = null;
      if (w && !untimed) {
        st = Math.min(a.worked ? a.start : Infinity, b.worked ? b.start : Infinity);
        en = Math.max(a.worked ? a.end : -Infinity, b.worked ? b.end : -Infinity);
      }
      return { date: a.date, worked: w, hours: a.hours + b.hours, shift: a.shift + b.shift, start: st, end: en, own: a.own,
        ih: typeof a.ih === 'number' || typeof b.ih === 'number' ? (a.ih || 0) + (b.ih || 0) : undefined };
    });
  };

  /* ── ПРИСЪСТВЕНА ФОРМА (П3, план одобрен 05.11.2026) ─────────────────────
     = подаденият график (кодовете от снимката, след изравняването) + „Промени“.
     Ден с промяна: работна буква → код по сезона, неделята и договора → часовете на кода
     (без изравняване — както бланката); неявяване → буквата (Майч → „М“); почивка → празно.
     Ден без промяна: празно → празно; О / Б / Н → буквата; иначе часовете на кода.
     „К“ (30.12.2026) → присъствен ден по договора (E.tripCode); клетката носи trip: true — за отчета по хора.
     Колоните: AI дни (с часове), AJ часове, О, М, Б, Д, А, С, Н, AR = AJ + договор × (О + Б + Н + Д + А + С
     само в обикновен делник — не в събота / неделя / празник; E.officialTotals, 11.12.2026).
     ПРОВЕРКА L/M/N: реално (AR, вкл. часовете на празник) − законовата норма, макс. дни в 7,
     и правилата по ВТР чл. 19 върху реалните дни. */
  E.PRESENCE_ABSENCE = { 'О': 'О', 'Б': 'Б', 'Н': 'Н', 'Д': 'Д', 'А': 'А', 'С': 'С', 'Майч': 'М', 'почивка': '' };
  E.PRESENCE_LETTERS = ['О', 'М', 'Б', 'Д', 'А', 'С', 'Н'];
  /* Решение на Тенчо 18.12.2026: отсъствие (Б, О, Н… — PRESENCE_ABSENCE) в ден без код в ОФИЦИАЛНИЯ (напр. работен
     „9“, махнат по правило 2; Албена, Козлодуй, 20.12) остава само в работния график. В официалния изглед,
     присъствената (и Excel), „Промени за подпис“ денят е почивка. code — официалният код на деня (снимката); planned —
     буквата по работния график (промяната я пази в planned_letter). Само когато денят е РАБОТЕН в работния: почивка и в двата
     (празно, напр. делничен празник или събота) или отсъствие и по план — както досега (отсъствието се брои). */
  E.ABS_PLAN = ['О', 'Б', 'НО', 'Н', 'Д', 'А', 'С', 'Майч'];
  E.absOffDay = function (code, actual, planned) {
    return !code && typeof actual === 'string' && Object.prototype.hasOwnProperty.call(E.PRESENCE_ABSENCE, actual) &&
      typeof planned === 'string' && !!planned && E.ABS_PLAN.indexOf(planned) < 0;
  };
  /* 23.12.2026 (ТРЗ): същото + отсъствие от „Промени“ в официален празник, или в събота / неделя без официален работен код.
     neu — месецът е по новите правила (чернова или снимка с trz_days); i — денят от 0. Едно правило за изгледа, телефона,
     „Промени за подпис“ и присъствената (вкл. Excel и отчета по хора). */
  E.absHidden = function (M, i, code, actual, planned, neu) {
    if (E.absOffDay(code, actual, planned)) return true;
    return !!neu && typeof actual === 'string' && actual !== 'почивка' && Object.prototype.hasOwnProperty.call(E.PRESENCE_ABSENCE, actual) &&
      (!!M.holiday[i] || (M.dow[i] > 5 && !code));
  };
  /* Реално изработени часове (решение на Тенчо 22.12.2026, сесия grafik-realni-chasove): промяна в „Промени“ / „Днес“ с
     число (HOURS_RE) влияе САМО на работния график — в работния изглед денят е с толкова часа, както число в клетката
     („Часове“, „До нормата“). Официалният изглед, Excel за ТРЗ, присъствената (E.presence) и „Промени за подпис“ —
     по плана. Същото като isRealHours в grafik-api. */
  /* Подаден месец: празник с официален работен код + отсъствие от „Промени“ → денят е почивка и в Excel за ТРЗ (часовете
     отпадат), а редът е в „Промени за подпис“ (решение на Тенчо 23.12.2026). „почивка“ (размяна) не е отсъствие. */
  E.absDrop = function (P, M, i, code, actual, neu) {
    return !!neu && !!M.holiday[i] && !!code && !!P.codes[code] && !E.isAbsCode(P, code) &&
      typeof actual === 'string' && actual !== 'почивка' && Object.prototype.hasOwnProperty.call(E.PRESENCE_ABSENCE, actual);
  };
  E.isRealHoursChange = function (c) { return !!c && E.isHours(c.actual); };
  /* „Реално“ на единия договор → какво записва сървърът на другия ('' — нищо); като pairMirrorOf / pairMark в grafik-api:
     отсъствие / почивка — същото; реални часове — само на първия; работна буква / „К“ — от първия към втория. */
  E.pairActual = function (actual, part, P) {
    if (!actual || E.isHours(actual)) return '';
    if (Object.prototype.hasOwnProperty.call(E.PRESENCE_ABSENCE, actual)) return actual;
    return part === 1 ? E.pairLetter(actual, P) : '';
  };
  // Буквите на реда с реалните часове на мястото на плана (копие; другите промени — не).
  E.realHoursLetters = function (letters, staffId, changes) {
    var out = (letters || []).slice();
    (changes || []).forEach(function (c) {
      if (c.staff_id !== staffId || !E.isRealHoursChange(c) || !(c.day >= 1)) return;
      while (out.length < c.day) out.push('');
      out[c.day - 1] = c.actual;
    });
    return out;
  };
  /* С колко реалните часове местят вътрешните часове на деня (решение на Тенчо 22.12.2026: сигналът „до нормата“ в
     „Днес“ / „Промени“ — както „Часове“ / „До нормата“ в мрежата; отчетът по хора — E.realWorkDeltas): N − вътрешните
     часове на планираната буква (planned_letter на промяната; празно — 0). Не е реални часове → 0. */
  E.realHoursDelta = function (P, M, c, hpd) {
    if (!E.isRealHoursChange(c) || !(c.day >= 1)) return 0;
    var L = typeof c.planned_letter === 'string' ? c.planned_letter : '';
    return E.hoursVal(c.actual) - (L ? E.internalHours(P, L, hpd || 8, M.dow[c.day - 1]) : 0);
  };
  // Сборът за един човек в месеца.
  E.realHoursSum = function (setup, ym, staffId, hpd, changes) {
    var P = null, M = null, s = 0;
    (changes || []).forEach(function (c) {
      if (c.staff_id !== staffId || !E.isRealHoursChange(c)) return;
      if (!P) { P = E.prepare(setup || {}); M = E.monthInfo(ym, (setup || {}).extra_days); }
      s += E.realHoursDelta(P, M, c, hpd);
    });
    return Math.round(s * 2) / 2;
  };
  /* „Вътрешни реално (ч.)“ в отчета по хора (решение на Тенчо 24.12.2026; по него се плаща): с колко реално отработеното
     се различава от вътрешните часове по план, по staff_id. Само дните с ред в „Промени“ / „Днес“:
     реално (отсъствие / „почивка“ — 0; буква — вътрешните ѝ часове; число — числото; „К“ — командировката) − план
     (planned_letter, както в computeRow). Ден без ред — по плана (0 разлика).
     Платеният отпуск се брои (решение на Тенчо 24.12.2026 — както „Общо заработени часове“ в стария Excel на обектите):
     „О“ — договорът (8 ч. → 8), „О4“ — 4 ч., еднакво по план и от „Днес“ / „Промени“; Б, НО, С, Д, А, Майч — 0.
     pairs: [{first, second, from, to}] — човек с 2 договора: денят се дели между двата реда както в мрежата
     (E.rowDayInternal) — числото е за човека, сборът на двата реда е числото. Ден извън втория договор — целият на първия.
     oPlan — снимката е с hours_fill (22.12.2026; и черновата): плановата „О“ вече носи договора; в по-старите е 0 ч. (целта
     е намалена) → тук се добавя по договора за всеки ден „О“ от rows[].codes (снимката БЕЗ поправките на ТРЗ) без ред.
     trz (решение на Тенчо 25.12.2026, заради заплатите): { fixes: [{staff_id, day, code}], letters: {staff_id: [букви при подаването]},
     was: [{staff_id, day, was}] }. Ден без ред, с поправка на ТРЗ — отсъствие или почивка → както същото отсъствие от „Днес“;
     работен код — не се брои. Редът печели. Планът е буквата при подаването (както int_hours в снимката) — и когато
     „Приложи в работния“ или корекция я е сменила преди реда (was). */
  E.realWorkDeltas = function (setup, ym, rows, changes, pairs, oPlan, trz) {
    var out = {}, P = E.prepare(setup || {}), M = E.monthInfo(ym, (setup || {}).extra_days), hpd = {}, by = {}, paired = {};
    (rows || []).forEach(function (r) { hpd[r.staff_id] = +r.hours_per_day || 8; });
    (changes || []).forEach(function (c) { if (c.day >= 1 && c.day <= M.days) by[c.staff_id + '|' + c.day] = c; });
    var sub = (trz && trz.letters) || {}, was = {}, all = (changes || []).slice();
    ((trz && trz.was) || []).forEach(function (c) { was[c.staff_id + '|' + c.day] = c.was || ''; });
    ((trz && trz.fixes) || []).forEach(function (f) {
      var k = f.staff_id + '|' + f.day, code = f.code || '';
      if (by[k] || !hpd[f.staff_id] || !sub[f.staff_id] || !(f.day >= 1 && f.day <= M.days)) return;
      if (code && code !== 'О4' && !Object.prototype.hasOwnProperty.call(E.PRESENCE_ABSENCE, code)) return;   // работен код — само в официалния
      all.push(by[k] = { staff_id: f.staff_id, day: f.day, actual: code || 'почивка', planned_letter: sub[f.staff_id][f.day - 1] || '', trz: true });
    });
    var isAbs = function (a) { return Object.prototype.hasOwnProperty.call(E.PRESENCE_ABSENCE, a); };
    var pl = function (c) {
      var w0 = c && was[c.staff_id + '|' + c.day];
      return w0 !== undefined && c ? w0 : c && typeof c.planned_letter === 'string' ? c.planned_letter : '';
    };
    var plan = function (s, mate, L, w, L1) {
      return E.rowDayInternal(P, s, mate, L, '', w, L1) + (oPlan && L === 'О' && L1 !== 'О4' ? s.hours_per_day : 0);
    };
    var real = function (s, mate, a, w, L1) {
      if (a === 'О') return L1 === 'О4' ? 0 : s.hours_per_day;       // „О“ на втория от „О4“ на първия — вече при първия (4 ч.)
      return !a || isAbs(a) ? 0 : E.rowDayInternal(P, s, mate, a, '', w, L1);
    };
    var add = function (id, n) { out[id] = (out[id] || 0) + n; }, done = {}, firstOf = {};
    (pairs || []).forEach(function (p) {
      if (!hpd[p.first] || !hpd[p.second]) return;                   // само единият е в снимката — като обикновен ред
      paired[p.first] = paired[p.second] = true; firstOf[p.second] = p.first;
      var a = { hours_per_day: hpd[p.first], pair_id: 'p', pair_part: 1 }, b = { hours_per_day: hpd[p.second], pair_id: 'p', pair_part: 2 };
      for (var d = 1; d <= M.days; d++) {
        var c1 = by[p.first + '|' + d], c2 = by[p.second + '|' + d], w = M.dow[d - 1], iso = M.dates[d - 1];
        if (c2 && c2.trz && c1 && c1.actual && !isAbs(c1.actual)) c2 = null;             // работният ред на първия е за човека — печели
        if (!c1 && !c2) continue;
        var on2 = !(p.from && iso < p.from) && !(p.to && iso > p.to), L1 = c1 || !c2.trz ? pl(c1) : (sub[p.first] || [])[d - 1] || '';
        if (c1) add(p.first, real(on2 ? a : { hours_per_day: a.hours_per_day }, b, c1.actual, w, '') - plan(a, b, L1, w, ''));
        if (!on2) continue;
        // Вторият без свой ред следва първия (числото и смяна със същото „В“ не се записват на него).
        var L2 = c2 ? pl(c2) : E.pairLetter(L1, P), work1 = !!c1 && !!c1.actual && !isAbs(c1.actual);
        if (c2 || work1) done[p.second + '|' + d] = true;
        if (c2 || work1) add(p.second, real(b, a, c2 ? c2.actual : E.pairLetter(c1.actual, P), w, work1 ? c1.actual : '') - plan(b, a, L2, w, L1));
      }
    });
    all.forEach(function (c) {
      if (paired[c.staff_id] || by[c.staff_id + '|' + c.day] !== c) return;
      var s = { hours_per_day: hpd[c.staff_id] || 8 }, w = M.dow[c.day - 1];
      add(c.staff_id, real(s, null, c.actual, w, '') - plan(s, null, pl(c), w, ''));
    });
    if (!oPlan) {
      var codesOf = {};
      (rows || []).forEach(function (r) { codesOf[r.staff_id] = r.codes || []; });
      (rows || []).forEach(function (r) {
        var f = firstOf[r.staff_id];
        codesOf[r.staff_id].forEach(function (c, i) {
          var k = r.staff_id + '|' + (i + 1);
          if (c === 'О' && i < M.days && !by[k] && !done[k] && !(f && codesOf[f][i] !== 'О')) add(r.staff_id, hpd[r.staff_id]);
        });
      });
    }
    Object.keys(out).forEach(function (k) { out[k] = Math.round(out[k] * 100) / 100; });
    return out;
  };
  // Полетата на работния изглед (вътрешните часове и целта) — само те идват от сметката с реалните часове.
  E.WORK_FIELDS = ['internal', 'intHours', 'intTarget', 'intDiff', 'intFill', 'under_norm_int', 'noDays'];
  // calc — computeMonth по плана (официалните полета остават); rows — входът му. Връща броя редове с реални часове.
  E.applyRealHours = function (setup, ym, rows, prev, calc, changes) {
    var has = {};
    (changes || []).forEach(function (c) { if (E.isRealHoursChange(c)) has[c.staff_id] = true; });
    if (!Object.keys(has).length || !calc) return 0;
    var real = E.computeMonth(setup, ym, (rows || []).map(function (r) {
      return { staff: r.staff, letters: E.realHoursLetters(r.letters, r.staff && r.staff.id, changes), locked: r.locked };
    }), prev, { noHoursFill: true });                              // 22.12.2026: реалните часове не местят официалния (E.hoursFill) — оттук идват само WORK_FIELDS
    var by = {}, n = 0;
    real.rows.forEach(function (y) { by[y.staff.id] = y; });
    calc.rows.forEach(function (x) {
      var y = by[x.staff.id];
      if (!y) return;
      E.WORK_FIELDS.forEach(function (k) { x[k] = y[k]; });
      if (has[x.staff.id]) { x.realHours = true; n++; }
    });
    return n;
  };
  // snapRows: снимката на подадения месец [{staff_id, full_name, contract_title, hours_per_day, codes, norm}];
  // changes: [{staff_id, day, actual, reason}].
  /* upTo (пакет 1, т.3, 27.11.2026) — „към днес“: само дните 1..upTo; след тях клетките са празни
     (cut) и не влизат в сборовете; „реално спрямо нормата“ няма смисъл за част от месеца → null. */
  E.presence = function (setup, ym, snapRows, changes, upTo) {
    var P = E.prepare(setup), M = E.monthInfo(ym, setup.extra_days);
    var byKey = {};
    (changes || []).forEach(function (c) { byKey[c.staff_id + '|' + c.day] = c; });
    var tot = { days: 0, hours: 0, total: 0 };
    E.PRESENCE_LETTERS.forEach(function (l) { tot[l] = 0; });
    var rows = (snapRows || []).map(function (sr) {
      var hpd = +sr.hours_per_day || 8, cells = [], days = [], issues = [], neu = sr.trz_days === true, absHid = {};
      var dd = function (d) { return ('0' + (d + 1)).slice(-2) + '.' + ('0' + M.month).slice(-2); };
      for (var d = 0; d < M.days; d++) {
        if (upTo && d >= upTo) { cells.push({ v: '', code: '', change: null, cut: true }); continue; }
        var ch = byKey[sr.staff_id + '|' + (d + 1)], code = ((sr.codes || [])[d]) || '', v;
        if (!neu && code === E.MATERNITY && M.dow[d] > 5) code = '';   // 11.12.2026: „М“ само в делник (стара снимка); в новата може да е само поправка на ТРЗ
        if (ch && E.isRealHoursChange(ch)) ch = null;                // 22.12.2026: реалните часове — само в работния; тук денят е по плана (и скритото отсъствие пак се брои, 23.12.2026)
        if (neu && !ch && sr.abs_off && sr.abs_off[d + 1]) absHid[d] = sr.abs_off[d + 1];
        if (ch && (sr.codes || []).length > d && E.absHidden(M, d, code, ch.actual, ch.planned_letter, neu)) {
          if (!E.absOffDay(code, ch.actual, ch.planned_letter)) absHid[d] = ch.actual;
          if (!E.isAbsCode(P, code)) code = '';                      // празник с работен код + отсъствие → почивка; поправка на ТРЗ с отсъствие — остава
          ch = null;
        }
        if (ch) {
          if (ch.actual in E.PRESENCE_ABSENCE) { v = E.PRESENCE_ABSENCE[ch.actual]; code = E.NORM_ABS.indexOf(ch.actual) >= 0 ? ch.actual : ''; }
          else {
            // Без код (напр. М при договор, за който буквата няма код): „М?“ — да не се брои като майчинство.
            code = E.officialCode(P, ch.actual, M.dow[d], hpd, M.dates[d], E.secondRow(P, sr.codes, hpd) ? 2 : 0);   // 16.12.2026: + обикновената смяна по договора
            if (code && P.codes[code]) v = E.codeHours(P, code, hpd);   // 17.12.2026: „К“ под 8 ч. — по договора
            else { v = ch.actual + '?'; issues.push(dd(d) + ': „' + ch.actual + '“ няма код за договор ' + hpd + ' ч.'); }
          }
        } else if (!code) v = '';
        else if (code === 'О' || code === 'Б' || code === 'Н') v = code;
        else if (code === E.MATERNITY) v = 'М';                    // т.3: майчинство от „👥 Персонал“
        // 23.12.2026: другите отсъствия от ВТР (Д, А, С — поправка на ТРЗ) — с буквата си, не „0“ часа.
        else if (E.isAbsence(P, code)) v = Object.prototype.hasOwnProperty.call(E.PRESENCE_ABSENCE, code) ? E.PRESENCE_ABSENCE[code] : code;
        else if (P.codes[code]) v = E.codeHours(P, code, hpd);
        else { v = code + '?'; issues.push(dd(d) + ': кодът „' + code + '“ липсва в настройката на ВТР'); }
        cells.push({ v: v, code: code, change: ch || null });
        if (ch && typeof v === 'number' && E.isTrip(P, ch.actual)) { cells[d].trip = true; cells[d].same = code === (((sr.codes || [])[d]) || ''); }   // same — официалният е като по план: няма промяна за подпис
        var di = dayInfo(P, typeof v === 'number' ? code : '', '', hpd);
        days.push({ date: M.dates[d], worked: di.worked, hours: di.hours, shift: di.shift, start: di.start, end: di.end, own: true });
      }
      // Часовете — от E.officialTotals (същата функция като графика, „График за явяване“ и Excel за ТРЗ, 10.12.2026):
      // клетка с часове → кодът ѝ; О / Б / Н / Д / А / С → буквата; иначе (М, „X?“, почивка) — нищо.
      var ot = E.officialTotals(P, M, cells.map(function (c) {
        return typeof c.v === 'number' ? c.code : E.NORM_ABS.indexOf(c.v) >= 0 ? c.v : '';
      }), hpd);
      var r = { staff_id: sr.staff_id, name: sr.full_name || sr.short_name || '', title: sr.contract_title || '', hpd: hpd, cells: cells,
        days: ot.days, hours: ot.hours, changes: cells.filter(function (c) { return c.change; }).length, issues: issues };
      E.PRESENCE_LETTERS.forEach(function (l) { r[l] = cells.filter(function (c) { return c.v === l; }).length; });
      // „общо ч. вкл. отсъствията“ — О / Б / Н / Д / А / С с часове само в обикновен делник (не събота / неделя / празник, 10.12.2026).
      r.total = ot.total; r.absReg = ot.absReg;
      var norm = typeof sr.norm === 'number' ? sr.norm : M.workDays * hpd;
      // Отсъствие намалява нормата само в работен ден (09.12.2026): законовата — в обикновен делник (absReg),
      // вътрешната — в делник, вкл. делничен празник (absWd); в събота / неделя — нищо.
      var absWd = 0;
      // 23.12.2026: скритото в официалния отсъствие (absHid) — пак намалява вътрешната цел (работният е без промяна).
      cells.forEach(function (c, j) { var a = c.cut ? '' : absHid[j] || c.v; if ((a === 'О' || a === 'Б' || a === 'Н') && M.dow[j] <= 5 && !(M.extra && M.extra[j])) absWd++; });   // почивният — не (22.12.2026, както в computeRow)
      r.holHours = ot.holHours; r.holDays = ot.holDays;              // пояснение — част от hours (за ТРЗ, за плащане)
      // 10.12.2026 (заменя В2): всички часове, вкл. на празник, + О / Б / Н в обикновен делник срещу нормата.
      r.realDiff = upTo ? null : r.days ? Math.round((r.total - norm) * 2) / 2 : 0;
      // Разрешено под нормата (16.12.2026): причината от снимката (записана от сървъра) — само когато е под нормата.
      r.under_norm = typeof sr.under_norm === 'string' && sr.under_norm && typeof r.realDiff === 'number' && r.realDiff < 0 ? sr.under_norm : '';
      // Вътрешно (сигналите в „Днес“ / „Промени“): всички часове срещу вътрешната цел; стара снимка без нея — законовата.
      var normI = typeof sr.norm_internal === 'number' ? sr.norm_internal : null;
      // 30.12.2026: официалните Д / А / С и „К“ не местят вътрешния сигнал — Д / А / С не намаляват целта (и без norm_internal, „Днес“),
      // командировката от „Промени“ е пълната смяна на сезона (под 8 ч. — договорът), както дотогава.
      // dacReg — от същата функция като r.total (код, който го няма във ВТР, не е влязъл и там).
      var tripH = 0, dacReg = E.officialTotals(P, M, cells.map(function (c) { return c.v === 'Д' || c.v === 'А' || c.v === 'С' ? c.v : ''; }), hpd).absReg;
      cells.forEach(function (c) { if (c.trip && hpd >= 8) tripH += (P.fullHours || 0) - c.v; });
      r.intDiff = upTo ? null : !r.days ? 0 : Math.round((normI === null ? r.total - hpd * dacReg + tripH - norm : r.hours + tripH - (normI - hpd * absWd)) * 2) / 2;
      // …и вътрешната цел (решение на Тенчо 16.12.2026) — за сигнала в „✅ Днес“ / „Промяна“ (E.changeSignals).
      r.under_norm_int = typeof sr.under_norm === 'string' && sr.under_norm && typeof r.intDiff === 'number' && r.intDiff < 0 ? sr.under_norm : '';
      var mx = 0;
      for (var w = 0; w + 7 <= M.days; w++) { var n7 = 0; for (var k = w; k < w + 7; k++) if (typeof cells[k].v === 'number') n7++; if (n7 > mx) mx = n7; }
      r.maxIn7 = mx;
      r.warnings = E.restWarnings(days, M, false).filter(function (x) { return x.type !== 'shift_over_12'; });
      tot.days += r.days; tot.hours += r.hours; tot.total += r.total;
      E.PRESENCE_LETTERS.forEach(function (l) { tot[l] += r[l]; });
      return r;
    });
    return { month: M, rows: rows, totals: tot, upTo: upTo || 0 };
  };

  /* ── СИГНАЛ ЗА НОРМАТА (пакет 2Б, т.1, решение на Тенчо 28.11.2026) ─────────
     Същото изчисление като „Проверка — реално“ (presence за целия месец): изминалите дни — реално,
     оставащите — по график, тоест прогноза за месеца. По човек:
       diff     — реално − вътрешната цел (Д, А и С не я намаляват; законовата — да, от 30.12.2026);
       warnings — само нарушенията по ВТР чл. 19, които ги НЯМА в подадения график (идват от промените);
       planned  — тези, които са били и в плана (за „Проверка — реално“ — сиви);
       da       — дни Д / А в месеца (бележката към сигнала).
     pairs (по избор, 22.12.2026, решение на Тенчо): [{first, second, from, to}] — човек с 2 договора: diff на двата реда е
       СБОРЪТ, както „До нормата“ в мрежата; from / to — назначението на втория. Без pairs — по договор. Отчетът по хора
       не минава оттук (E.realWorkDeltas — по договор).
     Само предупреждение — нищо не спира записа. */
  /* С колко реалните часове местят деня на ЧОВЕКА: N − планът на двата договора заедно (не N − 4 на първия). О / Б / НО в
     делник: присъствената е намалила нормата с договора — връща се. Ден извън втория — само делът на първия (като мрежата). */
  E.pairRealDelta = function (P, M, c, h1, h2, on2) {
    var a = { hours_per_day: h1, pair_id: 'p', pair_part: 1 }, b = { hours_per_day: h2, pair_id: 'p', pair_part: 2 }, d = c.day - 1, w = M.dow[d];
    var part = function (s, mate, L, L1) {
      var abs = L === 'О' || L === 'Б' || L === 'НО';
      return abs ? (w <= 5 && !(M.extra && M.extra[d]) ? s.hours_per_day : 0) : E.rowDayInternal(P, s, mate, L, '', w, L1);
    };
    var day = function (L) { return part(a, b, L, '') + (on2 ? part(b, a, E.pairLetter(L, P), L) : 0); };
    return day(c.actual) - day(typeof c.planned_letter === 'string' ? c.planned_letter : '');
  };
  E.changeSignals = function (setup, ym, snapRows, changes, pairs) {
    var real = E.presence(setup, ym, snapRows, changes, 0), plan = E.presence(setup, ym, snapRows, [], 0), out = {};
    var base = {};                                                  // редът преди реалните часове — за сбора на двойката
    real.rows.forEach(function (r, i) {
      base[r.staff_id] = { diff: r.intDiff, hpd: r.hpd, under: (snapRows[i] || {}).under_norm };
      // 22.12.2026: реалните часове (присъствената ги прескача) — в сигнала, както „До нормата“ в мрежата.
      var sr = (snapRows || [])[i] || {}, rh = E.realHoursSum(setup, ym, r.staff_id, r.hpd, changes);
      if (rh && typeof r.intDiff === 'number') {
        r.intDiff = Math.round((r.intDiff + rh) * 2) / 2;
        r.under_norm_int = typeof sr.under_norm === 'string' && sr.under_norm && r.intDiff < 0 ? sr.under_norm : '';
      }
      var was = {};
      plan.rows[i].warnings.forEach(function (w) { was[w.type + '|' + w.text] = true; });
      out[r.staff_id] = {
        diff: r.under_norm_int ? 0 : r.intDiff,                   // т.3 В: спрямо вътрешната цел; под нея по разрешение (16.12.2026) — без сигнал
        under_norm: r.under_norm_int,
        warnings: r.warnings.filter(function (w) { return !was[w.type + '|' + w.text]; }),
        planned: r.warnings.filter(function (w) { return !!was[w.type + '|' + w.text]; }),
        da: r['Д'] + r['А'], issues: r.issues
      };
    });
    (pairs || []).forEach(function (p) {
      var a = base[p.first], b = base[p.second];
      if (!a || !b || typeof a.diff !== 'number' || typeof b.diff !== 'number') return;
      var P = E.prepare(setup || {}), M = real.month, d = a.diff + b.diff;
      (changes || []).forEach(function (c) {
        if (c.staff_id !== p.first || !E.isRealHoursChange(c) || !(c.day >= 1)) return;
        var iso = M.dates[c.day - 1];
        d += E.pairRealDelta(P, M, c, a.hpd, b.hpd, !(p.from && iso < p.from) && !(p.to && iso > p.to));
      });
      d = Math.round(d * 2) / 2;
      var un = d < 0 && a.under && b.under ? String(a.under) : '';   // разрешено под нормата — и двата (както мрежата)
      [p.first, p.second].forEach(function (id) { out[id].diff = un ? 0 : d; out[id].under_norm = un; });
    });
    return out;
  };

  /* ── Корекция в работния на подаден / одобрен месец, без връщане (решение на Тенчо 23.12.2026, сесия
     grafik-korekcia-bez-vrashtane) ── Буквата може да се смени, ако ОФИЦИАЛНИЯТ остава същият. Едно правило за браузъра и за
     grafik-api (supabase/functions/grafik-api/grafik-engine.js е копие на този файл — tools/grafik-engine-copy.js).
     Официалният е снимката + поправките на ТРЗ. Месецът се смята два пъти — с буквите преди и след — с правилата, по които е
     подаден (E.filedOpts, E.oldDaySetup). Денят е сменен само ако сметнатото след е различно И от сметнатото преди, И от
     снимката: месец, подаден по стари правила или преди смяна в „Смени и букви“, не изглежда променен заради новия двигател.
     Ден с поправка на ТРЗ — кодът е на ТРЗ, буквата под него не го мести. Часовете следват кодовете; нормата (target) се мести и
     без код (отсъствие под поправка) — затова се сверява отделно (day: 0).
     Решение на Тенчо 25.12.2026 (отсъствие от ТРЗ → работния, сесия grafik-bolnichen-trz-otsastvie): ден, в който буквата е
     точно поправката на ТРЗ — О / Б / НО или почивка — се сравнява с буквата при подаването (E.fixCover; was — корекциите дотук),
     и преди, и след: официалният за деня е поправката, а останалите дни — снимката. Върната на подадената буква — винаги минава. Без това отпускът сваля нормата и изравняването мести другите дни само в сметката.
     При 2 договора — само ако поправката е и на двата. Официалният изглед се смята от буквите при подаването (grafik.js, grCompute).
     o: { setup, ym, staff, before, after ({id: {letters, locked}}), snapshot, fixes, was ([{staff_id, day, was}]) } → [{staff_id, day, from, to}]; [] = същият. */
  // Одобрена корекция: дните преди from в снимката са замразени (E.frozenFor), не са сметка върху целия месец. 0 — няма такава.
  E.corrFrom = function (snapshot) { var c = (snapshot || {}).corrections || []; return c.length ? +c[c.length - 1].from || 0 : 0; };
  // Цялата снимка като замразени дни — официалният на коригиран месец се показва точно както е одобрен.
  E.frozenSnap = function (snapshot, days) {
    var o = {};
    ((snapshot || {}).rows || []).forEach(function (r) { var f = o[r.staff_id] = {}; for (var d = 1; d <= days; d++) f[d] = (r.codes || [])[d - 1] || ''; });
    return o;
  };
  E.filedOpts = function (snapshot) {
    var s = snapshot || {}, rows = s.rows || [], snap = {}, has = function (k) { return rows.some(function (r) { return !!r && r[k] === true; }); };
    rows.forEach(function (r) { if (r) snap[r.staff_id] = r.codes || []; });
    var o = { noHoursFill: s.hours_fill !== true, oldTrz: !has('trz_rules'), oldDays: !has('trz_days'), snap: snap }, from = E.corrFrom(s);
    if (from) { o.frozen = {}; rows.forEach(function (r) { var f = o.frozen[r.staff_id] = {}; for (var d = 1; d < from; d++) f[d] = (r.codes || [])[d - 1] || ''; }); }
    return o;
  };
  // Буквата в работния, която отговаря на поправка на ТРЗ: отсъствие (Н → НО) или '' (почивка); null — работен код, майчинство.
  E.fixLetter = function (P, code) {
    if (!code) return '';
    return code === E.MATERNITY || !E.isAbsence(P, code) ? null : code === 'Н' ? 'НО' : code;
  };
  E.fixCover = function (P, o) {
    var B = {}, A = {}, fx = {}, was = {}, staff = o.staff || [], cp = function (r) { return { letters: ((r || {}).letters || []).slice(), locked: (r || {}).locked || {} }; };
    (o.fixes || []).forEach(function (f) { fx[f.staff_id + '|' + f.day] = E.fixLetter(P, f.code); });
    (o.was || []).forEach(function (c) { was[c.staff_id + '|' + c.day] = c.was || ''; });
    staff.forEach(function (s) { B[s.id] = cp((o.before || {})[s.id]); A[s.id] = cp((o.after || {})[s.id]); });
    var get = function (src, id, i) { return src[id].letters[i] || ''; };
    var put = function (src, id, i, v) { while (src[id].letters.length <= i) src[id].letters.push(''); src[id].letters[i] = v; };
    staff.forEach(function (s) {
      var part = E.pairPart(s), mate = part ? staff.filter(function (m) { return m.pair_id === s.pair_id && m.id !== s.id; })[0] : null;
      if (part === 2 && mate) return;                               // вторият следва първия
      var ids = [s.id].concat(mate ? [mate.id] : []);
      for (var i = 0; i < Math.max(B[s.id].letters.length, A[s.id].letters.length); i++) {
        var k = '|' + (i + 1), lb = get(B, s.id, i), la = get(A, s.id, i);
        var sub = ids.map(function (id) { return was[id + k] !== undefined ? was[id + k] : get(B, id, i); });   // буквите при подаването
        var on = function (L) { return ids.every(function (id) { return fx[id + k] === L; }); };
        var cb = on(lb), ca = on(la) || (la !== lb && la === sub[0]);                 // върната на подадената — официалният е същият
        if (cb || (ca && la !== lb && la === sub[0])) ids.forEach(function (id, n) { put(B, id, i, sub[n]); });
        if (ca) ids.forEach(function (id, n) { put(A, id, i, sub[n]); });
      }
    });
    return { before: B, after: A };
  };
  /* ── Корекция на одобрен месец (решение на Тенчо 29.12.2026, вариант Б; сесия grafik-korekcia) ─────────────────────
     Дните преди o.from са отработени: официалният им код остава от одобрената снимка (E.frozenFor → opts.frozen на computeMonth).
     Човек, чиито букви от o.from нататък не са пипани, пази целия си стар ред — иначе делението на „П“ и изравняването го местят
     заради другите. Напуснал / назначен: ден извън датите е празен; ако старият му ред има код там или друга норма — ред само до
     o.from. Човек, който го няма в снимката — без код преди o.from.
     o: { setup, ym, from (ден), staff, before (буквите при отваряне), after (сега): {id: {letters, locked}}, snapshot }
     → {staff_id: {ден: код}}. */
  E.FROZEN = '\u2744';
  E.corrTouched = function (a, b, from) {
    var la = (a || {}).letters || [], lb = (b || {}).letters || [], ka = (a || {}).locked || {}, kb = (b || {}).locked || {};
    for (var d = from; d <= 31; d++) if ((la[d - 1] || '') !== (lb[d - 1] || '') || (ka[d] || '') !== (kb[d] || '')) return true;
    return false;
  };
  E.frozenFor = function (o) {
    var P = E.prepare(o.setup || {}), M = E.monthInfo(o.ym, (o.setup || {}).extra_days), snap = {}, out = {}, moved = {};
    (((o.snapshot || {}).rows) || []).forEach(function (r) { snap[r.staff_id] = r; });
    (o.staff || []).forEach(function (s) {
      var r = snap[s.id], hpd = +s.hours_per_day || 8, t = E.corrTouched((o.before || {})[s.id], (o.after || {})[s.id], o.from), wd = 0;
      if (!r) t = true;
      else {
        for (var i = 0; i < M.days; i++) {
          var out1 = E.empOutDay(s, M.dates[i]), c = (r.codes || [])[i] || '';
          if (c && out1) t = true;
          if (i + 1 >= o.from && (c === E.MATERNITY) !== (E.inMaternity(s, M.dates[i]) && M.dow[i] <= 5 && !(E.absRest(M, i) && !c)) && !out1) t = true;
          if (!out1 && !E.inMaternity(s, M.dates[i]) && M.dow[i] <= 5 && !M.holiday[i]) wd++;
        }
        if ((typeof r.norm === 'number' && r.norm !== wd * hpd) || (+r.hours_per_day || 8) !== hpd) t = true;
      }
      moved[s.id] = t;
    });
    (o.staff || []).forEach(function (s) {                          // двата договора — заедно
      if (E.pairPart(s) && (o.staff || []).some(function (m) { return m.pair_id === s.pair_id && moved[m.id]; })) moved[s.id] = true;
    });
    (o.staff || []).forEach(function (s) {
      var f = out[s.id] = {}, codes = (snap[s.id] || {}).codes || [];
      for (var d = 1; d <= M.days; d++) {
        if (E.empOutDay(s, M.dates[d - 1])) f[d] = '';
        else if (d < o.from || !moved[s.id]) f[d] = codes[d - 1] || '';
      }
    });
    return out;
  };
  E.workFixDiff = function (o) {
    var opts = E.filedOpts(o.snapshot), out = [], fixed = {};
    var setup = E.setupFor(o.setup, true, (o.snapshot || {}).rows);
    (o.fixes || []).forEach(function (f) { fixed[f.staff_id + '|' + f.day] = true; });
    var calc = function (src) {
      var by = {};
      E.computeMonth(setup, o.ym, (o.staff || []).map(function (s) {
        var r = (src || {})[s.id] || {};
        return { staff: s, letters: r.letters || [], locked: r.locked || {} };
      }), null, opts).rows.forEach(function (x) { by[x.staff.id] = x; });
      return by;
    };
    var cov = E.fixCover(E.prepare(setup), o), A = calc(cov.before), B = calc(cov.after), from = E.corrFrom(o.snapshot);
    // Коригиран месец: ден преди корекцията се сменя само през „✎ Промени“ — кодът му е от стария график, не от буквата.
    if (from) (o.staff || []).forEach(function (s) {
      var a = ((o.before || {})[s.id] || {}).letters || [], b = ((o.after || {})[s.id] || {}).letters || [];
      for (var d = 1; d < from; d++) if ((a[d - 1] || '') !== (b[d - 1] || '')) out.push({ staff_id: s.id, day: d, from: (opts.snap[s.id] || [])[d - 1] || '', to: (opts.snap[s.id] || [])[d - 1] || '' });
    });
    Object.keys(B).forEach(function (id) {
      var a = A[id], b = B[id], s = opts.snap[id] || a.codes;
      b.codes.forEach(function (c, i) {
        if (c !== a.codes[i] && c !== (s[i] || '') && !fixed[id + '|' + (i + 1)]) out.push({ staff_id: id, day: i + 1, from: s[i] || '', to: c });
      });
      if (a.target !== b.target) out.push({ staff_id: id, day: 0, from: a.target, to: b.target });
    });
    return out;
  };

  /* „📎 Документи“ с дати (решение на Тенчо 25.12.2026, сесия grafik-dokumenti-2) — ЕДНО правило за панела и за grafik-api.
     Документът важи само за дните със смяна в периода: почивката остава почивка, същият код — без промяна.
     o: { setup, ym, type, from, to (дати), filed, rows: [{ staff_id, vals }], changes, others: [{ date_from, date_to }] }
       vals — буквите на работния (чернова) или официалните кодове с поправките на ТРЗ (filed; двата договора — два реда);
       changes — „Промени“ на подадения: ден, който вече е със същото отсъствие там, е същият; others — другите документи на
       човека от този вид: дните им не са „в повече“.
     → { letter, set — за нанасяне, drop — същият код извън документа (само в отсъствието, което го застъпва), other — друго
         отсъствие в периода: не се сменя, само се казва }; всяко — [{ staff_id, day, was, now? }]. none — в периода няма нито смяна,
         нито отсъствие (празен ред, човек извън подадения график, само почивки): това НЕ е „съвпада“. */
  E.DOC_LETTER = { bolnichen: 'Б', otpusk: 'О', drugo: 'НО' };
  E.docWork = function (P, v, filed) {
    if (!v) return false;
    return filed ? !E.isAbsCode(P, v) : E.isWork(P, v) || E.isHours(v);
  };
  E.docPlan = function (o) {
    var P = E.prepare(o.setup), M = E.monthInfo(o.ym, o.setup.extra_days), letter = E.DOC_LETTER[o.type];
    var code = o.filed && letter === 'НО' ? 'Н' : letter, from = +o.from.slice(8, 10), to = +o.to.slice(8, 10);
    var out = { letter: letter, set: [], drop: [], other: [], none: true }, ch = {};
    (o.changes || []).forEach(function (c) { ch[c.staff_id + '|' + c.day] = c.actual; });
    var covered = function (d) { return (o.others || []).some(function (x) { return +x.date_from.slice(8, 10) <= d && d <= +x.date_to.slice(8, 10); }); };
    (o.rows || []).forEach(function (r) {
      var val = function (d) { return (r.vals || [])[d - 1] || ''; }, cell = function (d) { return { staff_id: r.staff_id, day: d, was: val(d) }; };
      var act = function (d) { return o.filed ? ch[r.staff_id + '|' + d] : undefined; };
      var same = function (d) { var a = act(d); return val(d) === code || a === letter || (a === 'Н' && letter === 'НО'); };
      var off = function (d) { return !val(d) && (M.dow[d - 1] > 5 || !!M.holiday[d - 1] || !!(M.extra && M.extra[d - 1])); };
      var run = [], hit = false, d, c;
      var close = function () {
        if (hit) run.forEach(function (x) { if ((x < from || x > to) && val(x) === code && act(x) === undefined && !covered(x)) out.drop.push(cell(x)); });
        run = []; hit = false;
      };
      for (d = 1; d <= M.days; d++) {
        if (d >= from && d <= to && (same(d) || val(d))) out.none = false;
        if (same(d)) { run.push(d); if (d >= from && d <= to) hit = true; }
        else if (!off(d)) close();
        if (d < from || d > to || same(d) || !val(d)) continue;
        c = cell(d);
        if (E.docWork(P, c.was, o.filed)) { c.now = code; out.set.push(c); } else out.other.push(c);
      }
      close();
    });
    return out;
  };
  /* Предложението, което ТРЗ приемат СЕГА: дните за нанасяне по днешния официален + освободените с избраната от обекта смяна. */
  E.docItems = function (plan, chosen) {
    var by = {};
    (chosen || []).forEach(function (c) { by[c.staff_id + '|' + c.day] = c.now; });
    return plan.set.concat(plan.drop.filter(function (c) { return typeof by[c.staff_id + '|' + c.day] === 'string'; })
      .map(function (c) { return { staff_id: c.staff_id, day: c.day, was: c.was, now: by[c.staff_id + '|' + c.day] }; }));
  };
  // Подпис на показаното: сървърът отказва, ако междувременно графикът е друг.
  E.docKey = function (plan) {
    var one = function (l) { return l.map(function (c) { return c.staff_id + ':' + c.day + ':' + c.was + ':' + (c.now === undefined ? '' : c.now); }).sort().join(','); };
    return Array.isArray(plan) ? one(plan) : [one(plan.set), one(plan.drop), one(plan.other)].join('|');
  };
  // 5–8, 11 → „05–08, 11.01“; денят е веднъж и при два договора.
  E.docDays = function (cells, ym) {
    var d = cells.map(function (c) { return c.day; }).filter(function (x, i, a) { return a.indexOf(x) === i; }).sort(function (a, b) { return a - b; }), out = [];
    d.forEach(function (n) { var l = out[out.length - 1]; if (l && l[1] === n - 1) l[1] = n; else out.push([n, n]); });
    return out.map(function (p) { return p[0] === p[1] ? pad(p[0]) : pad(p[0]) + '–' + pad(p[1]); }).join(', ') + '.' + ym.slice(5, 7);
  };
  E.docNote = function (letter, set, drop, other, ym, none) {
    var t = none ? ['няма смени в периода на документа'] : [];
    if (set.length) t.push('+ ' + letter + ' на ' + E.docDays(set, ym));
    if (drop.length) t.push('− ' + E.docDays(drop, ym));
    if (other.length) t.push('друго отсъствие на ' + E.docDays(other, ym));
    return t.join('; ');
  };

  /* ── Отсъствията за „📎 Документи“ (26.12.2026, сесия grafik-dokumenti-3; дотогава — в grafik.js) — ЕДНО правило за отчета по
     хора, панела и броячите в „🏬 Обекти“ (grafik-api doc_summary). ── */
  // „Цял ден“ по режима: подаден — само ако снимката му е строена с него (regime_shifts), иначе картата отпреди.
  E.setupFor = function (setup, filed, snapRows) { return filed ? E.filedRules(E.regimeShifts(snapRows) ? setup || {} : E.oldDaySetup(setup || {}), snapRows) : setup || {}; };
  // Копие на редовете с поправките на ТРЗ; r.fixed — поправките на реда. Без поправки — същият масив.
  /* Поправка на ТРЗ с отсъствие намалява нормата, а отсъствие, сменено с работа / почивка, я връща — в обикновен делник, както
     при отсъствие по график (решение на Тенчо 30.12.2026; дотогава целта оставаше по буквите → „извън нормата“). Майчинство,
     махнато от поправка, не я вдига — денят пак е извън нормата. Връща новата цел. */
  E.fixTarget = function (P, M, was, now, hpd, target) {
    var n = 0;
    if (typeof target !== 'number') return target;
    for (var i = 0; i < M.days; i++) {
      if (!E.isRegularDay(M, i)) continue;
      var a = (was || [])[i] || '', b = (now || [])[i] || '';
      if (a === b) continue;
      if (E.isAbsCode(P, b) && !E.isAbsCode(P, a)) n--;
      else if (E.isAbsence(P, a) && a !== E.MATERNITY && !E.isAbsCode(P, b)) n++;
    }
    return Math.max(0, target + n * hpd);
  };
  // q (30.12.2026): { P, M } — и целта на поправения ред (E.fixTarget).
  E.fixApply = function (rows, list, idOf, q) {
    idOf = idOf || function(r){ return r.staff_id; };
    if(!list || !list.length) return rows;
    return (rows || []).map(function(r){
      var id = idOf(r), mine = list.filter(function(f){ return f.staff_id === id; });
      if(!mine.length) return r;
      var o = {}; for(var k in r) if(Object.prototype.hasOwnProperty.call(r, k)) o[k] = r[k];
      o.codes = (r.codes || []).slice();
      mine.forEach(function(f){ while(o.codes.length < f.day) o.codes.push(''); o.codes[f.day - 1] = f.code || ''; });
      o.fixed = mine;
      if(q && typeof r.target === 'number') o.target = E.fixTarget(q.P, q.M, r.codes, o.codes, +r.hours_per_day || 8, r.target);
      return o;
    });
  };
  /* ── Напуснал / назначен в ПОДАДЕН месец (решение на Тенчо 29.12.2026) ─────────────────────────────────────────────
     Датата от „👥 Персонал“ важи веднага и след подаването: дните преди hired_on и след left_on не се броят — кодовете, нормата,
     вътрешните часове и цел, отсъствията, „Промени“ и поправките на ТРЗ. ЕДНО място за официалния изглед, Excel за ТРЗ, печата,
     присъствената, „Промени за подпис“, отчета по хора и броячите на документите. Снимката и поправките не се пипат — връщат се копия.
     o: { rows (редовете на снимката), changes, fixes, dates: {staff_id: {hired_on, left_on, …}}, letters / locked: {staff_id: буквите при
     подаването} (по избор — за вътрешните часове), pairs, hours_fill }. Ред без ден извън датите — същият обект.
     Засегнатият ред носи emp: { hired_on, left_on, days — дните със смяна извън датите (с поправките на ТРЗ), out — нито един ден
     на работа в месеца }. Вътрешните часове без букви не се знаят → полето отпада (празно, не грешно число). */
  E.empOutDay = function (dt, iso) { return !!dt && ((!!dt.hired_on && iso < String(dt.hired_on).slice(0, 10)) || (!!dt.left_on && iso > String(dt.left_on).slice(0, 10))); };
  E.empCut = function (setup, ym, o) {
    var P = E.prepare(setup || {}), M = E.monthInfo(ym, (setup || {}).extra_days), dates = o.dates || {}, hit = {}, first = {}, byId = {};
    var out = function (id, d) { return E.empOutDay(dates[id], M.dates[d - 1]); };
    (o.pairs || []).forEach(function (p) { first[p.second] = p.first; });
    (o.rows || []).forEach(function (r) { byId[r.staff_id] = r; });
    var letOf = function (id) { var l = (o.letters || {})[id], f = first[id] && (o.letters || {})[first[id]]; return l || (f ? E.pairLetters(f, P) : undefined); };   // вторият следва първия
    var rows = (o.rows || []).map(function (r) {
      var id = r.staff_id, dt = dates[id], hpd = +r.hours_per_day || 8, any = false, days = 0, coded = false, segCode = { h: false, l: false }, i;
      if (!dt || !(E.empOutDay(dt, M.start) || E.empOutDay(dt, M.end))) return r;
      var wd = 0, wdAll = 0, abs = 0, absAll = 0, L = letOf(id), codes = (r.codes || []).slice(), fx = {};
      (o.fixes || []).forEach(function (f) { if (f.staff_id === id) fx[f.day] = f.code || ''; });
      for (i = 0; i < M.days; i++) {
        var c = codes[i] || '';
        if (out(id, i + 1)) {
          var now = fx[i + 1] === undefined ? c : fx[i + 1], k = now ? P.codes[now] : null;
          if (k && k.kind !== 'absence') days++;
          if (c || now) coded = true;
          if (c) segCode[dt.hired_on && M.dates[i] < String(dt.hired_on).slice(0, 10) ? 'h' : 'l'] = true;
          if (L && L[i]) any = true;
          if (codes.length > i) codes[i] = '';
          continue;
        }
        if (c === E.MATERNITY || M.dow[i] > 5) continue;
        var a = c && E.isAbsence(P, c);
        if (!M.holiday[i]) { wd++; if (a) abs++; }
        if (!(M.extra && M.extra[i])) { wdAll++; if (a) absAll++; }
      }
      var was = typeof r.norm === 'number' ? r.norm : M.workDays * hpd, norm = Math.min(was, wd * hpd);
      /* Вътрешните часове до датата: буквите (и на първия договор — от тях се дели денят) без дните извън датите. */
      var fid = first[id], sib = fid || Object.keys(first).filter(function (q) { return first[q] === id; })[0], pr = !!(sib && byId[sib]);
      var me = { hours_per_day: hpd, maternity_from: dt.maternity_from, maternity_to: dt.maternity_to }, mate = null, L1 = fid && pr ? letOf(fid) || [] : null, lk = (o.locked || {})[id] || {};
      if (pr) { me.pair_id = 'p'; me.pair_part = fid ? 2 : 1; mate = { hours_per_day: +byId[sib].hours_per_day || 8, pair_id: 'p', pair_part: fid ? 1 : 2 }; }
      var intOf = function (skip) {
        var a = [], b = L1 ? [] : null, k = {}, s = 0;
        for (var j = 0; j < M.days; j++) {
          var no = skip(M.dates[j]);
          a.push(no ? '' : L[j] || ''); if (b) b.push(no ? '' : L1[j] || ''); if (!no && lk[j + 1]) k[j + 1] = lk[j + 1];
          if (!o.hours_fill) s += E.rowDayInternal(P, me, mate, a[j], k[j + 1], M.dow[j], b ? b[j] : '');
        }
        return o.hours_fill ? E.computeRow(P, M, me, a, k, mate, b).intHours : s;   // както в мрежата, вкл. отпуска, който попълва празник
      };
      var hasInt = !!L && typeof r.int_hours === 'number', same = function (n) { return Math.abs(n - r.int_hours) < 0.01; };
      var inside = hasInt ? intOf(function (iso) { return E.empOutDay(dt, iso); }) : 0;
      /* Подаден вече с тези дати → същият ред. Вторият договор: буквите са огледало за целия месец — самите те не значат нищо. */
      if (!coded && was <= norm && (!any || fid || (hasInt && same(inside)))) return r;
      var x = {}, T = E.officialTotals(P, M, codes, hpd);
      for (var key in r) if (Object.prototype.hasOwnProperty.call(r, key)) x[key] = r[key];
      x.codes = codes; x.norm = norm; x.target = Math.max(0, norm - hpd * abs);
      x.official = T.hours; x.holiday_hours = T.holHours; x.holiday_days = T.holDays; x.man_days = T.days;
      x.diff = Math.round((T.hours - x.target) * 2) / 2;
      x.notes = (r.notes || []).filter(function (n) { return !out(id, n.day); });
      if (r.abs_off) { x.abs_off = {}; Object.keys(r.abs_off).forEach(function (d) { if (!out(id, +d)) x.abs_off[d] = r.abs_off[d]; }); }
      if (typeof r.norm_internal === 'number') x.norm_internal = Math.min(r.norm_internal, wdAll * hpd);
      if (typeof r.int_target === 'number') x.int_target = Math.min(r.int_target, hpd * (wdAll - (o.hours_fill ? 0 : absAll)));   // преди 22.12.2026 отсъствието сваля и вътрешната цел
      if (typeof r.int_hours === 'number') {
        if (!L) delete x.int_hours; else {
          /* Какво е било вътре при подаването: целият месец или вече без дните на една от двете дати (вторият, назначен по-късно). */
          var bare = codes.length && (r.codes || []).some(function (c) { return !!c; }), hOnly = { hired_on: dt.hired_on }, lOnly = { left_on: dt.left_on };
          var base = [null, hOnly, lOnly].map(function (q) { return intOf(function (iso) { return E.empOutDay(q, iso); }); }), hit0 = base.filter(same);
          var from = hit0.length ? hit0[0] : bare && dt.hired_on && !segCode.h ? base[1] : bare && dt.left_on && !segCode.l ? base[2] : base[0], minus = Math.max(0, from - inside);
          x.int_hours = Math.max(0, Math.round((r.int_hours - minus) * 100) / 100);
        }
      }
      x.emp = { hired_on: dt.hired_on || null, left_on: dt.left_on || null, days: days, out: !norm && !codes.some(function (c) { return !!c; }) };
      hit[id] = true;
      return x;
    });
    var keep = function (c) { return !hit[c.staff_id] || !out(c.staff_id, c.day); }, some = Object.keys(hit).length > 0;
    return { rows: some ? rows : o.rows || [], changes: some && o.changes ? o.changes.filter(keep) : o.changes, fixes: some && o.fixes ? o.fixes.filter(keep) : o.fixes, hit: hit };
  };
  // „напуснал на 15.01“ / „назначен на 05.01“ (другата година — изписана) — в лентата, бележките и отчета.
  E.empTxt = function (emp, ym) {
    var M = E.monthInfo(ym), f = function (d) { d = String(d).slice(0, 10); return d.slice(8, 10) + '.' + d.slice(5, 7) + (d.slice(0, 4) === ym.slice(0, 4) ? '' : '.' + d.slice(0, 4)); }, t = [];
    if (!emp) return '';
    if (emp.hired_on && emp.hired_on > M.start) t.push('назначен на ' + f(emp.hired_on));
    if (emp.left_on && emp.left_on < M.end) t.push('напуснал на ' + f(emp.left_on));
    return t.join(', ');
  };
  E.empDates = function (staff) { var o = {}; (staff || []).forEach(function (s) { o[s.id] = s; }); return o; };
  /* Дните на хората в обекта (кодовете + „Промени“ + поправките на ТРЗ). st: { setup, filed, snapshot, changes, fixes, staff, rows };
     подаден — и emp ({staff_id: дати}; без него — от staff), letters / locked / pairs за вътрешните часове (E.empCut). */
  E.peoplePresence = function (st, ym) {
    var setup = E.setupFor(st.setup, st.filed, (st.snapshot && st.snapshot.rows) || []), snapRows, changes = [], draft = !st.filed, cut = null;
    if(st.filed){
      cut = E.empCut(setup, ym, { rows: (st.snapshot && st.snapshot.rows) || [], changes: st.changes || [], fixes: st.fixes || [], dates: st.emp || E.empDates(st.staff),
        letters: st.letters, locked: st.locked, pairs: st.pairs, hours_fill: !!(st.snapshot && st.snapshot.hours_fill) });   // 29.12.2026
      snapRows = E.fixApply(cut.rows, cut.fixes, null, { P: E.prepare(setup), M: E.monthInfo(ym, setup.extra_days) });   // 18.12.2026: поправките на ТРЗ
      changes = cut.changes;
    } else {
      var staff = (st.staff || []).slice().sort(function(a, b){ return (a.sort_order || 0) - (b.sort_order || 0) || String(a.short_name || '').localeCompare(String(b.short_name || ''), 'bg'); });
      var lr = {}; (st.rows || []).forEach(function(r){ lr[r.staff_id] = r; });
      var calc = E.computeMonth(setup, ym, staff.map(function(x){ var r = lr[x.id] || {}; return { staff: x, letters: r.letters || [], locked: r.locked || {} }; }), null);
      /* Без ВТР (логистичните складове) няма кодове и Б / О / НО не стигат до официалния — отсъствието е буквата, само в работен ден. */
      var PM = setup.no_vtr ? E.monthInfo(ym, setup.extra_days) : null;
      if (PM) calc.rows.forEach(function (x) {
        var L = (lr[x.staff.id] || {}).letters || [];
        x.codes = PM.dates.map(function (dt, i) {
          var c = L[i] === 'НО' ? 'Н' : L[i], off = PM.dow[i] > 5 || PM.holiday[i] || (PM.extra && PM.extra[i]);
          return !x.codes[i] && !off && (c === 'Б' || c === 'О' || c === 'Н') && !E.inMaternity(x.staff, dt) ? c : x.codes[i] || '';
        });
      });
      snapRows = calc.rows.map(function(x){
        return { staff_id: x.staff.id, full_name: x.staff.full_name, short_name: x.staff.short_name, contract_title: x.staff.contract_title || '',
          hours_per_day: +x.staff.hours_per_day || 8, codes: x.codes, official: x.official, target: x.target, diff: x.diff, norm: x.norm, internal: x.internal,
          int_hours: x.intHours, int_target: x.intTarget, official_store: x.staff.official_store || null, not_in_store_hours: x.staff.not_in_store_hours === true,
          under_norm: x.under_norm || '', trz_rules: true, trz_days: true, abs_off: x.absOff || {} };
      });
    }
    /* Командировка по график („К“ в работния, 30.12.2026): в официалния е обикновен присъствен ден — клетката се отбелязва тук, за
       отчета по хора. st.trips ({staff_id: [дни]}, от grafik-api) — подаден месец; чернова — от буквите. Ред в „Промени“ печели. */
    var pr = E.presence(setup, ym, snapRows, changes, 0), TP = E.prepare(setup), trips = st.trips || {};
    if (draft) { trips = {}; calc.rows.forEach(function (x) {
      var L = x.pair ? x.pair.letters : (lr[x.staff.id] || {}).letters || [], t = trips[x.staff.id] = [];
      L.forEach(function (l, i) { if (l && E.isTrip(TP, l)) t.push(i + 1); });
    }); }
    pr.rows.forEach(function (r) {
      (trips[r.staff_id] || []).forEach(function (d) { var c = r.cells[d - 1]; if (c && !c.change && typeof c.v === 'number') c.trip = true; });
    });
    return { setup: setup, snapRows: snapRows, changes: changes, draft: draft, planRows: cut ? cut.rows : snapRows, fixes: cut ? cut.fixes : [], pr: pr };
  };
  E.DOC_KIND = { 'Б': 'bolnichen', 'О': 'otpusk', 'Н': 'drugo' };
  /* q — E.peoplePresence; staff — персоналът (за двата договора: един човек, документът е към първия). → { key, staff_id, ids, name,
     v, from, to, days, date_from, date_to }. Почивка в събота / неделя / празник между два еднакви дни не къса периода. */
  E.docsAbs = function (q, staff, ym) {
    var M = q.pr.month, byId = {}, st = {}, done = {}, out = [];
    q.pr.rows.forEach(function (r) { byId[r.staff_id] = r; });
    (staff || []).forEach(function (s) { st[s.id] = s; });
    q.pr.rows.forEach(function (r) {
      if (done[r.staff_id]) return;
      var s = st[r.staff_id], mate = s && E.pairPart(s) ? staff.filter(function (x) { return x.pair_id === s.pair_id && x.id !== s.id; })[0] : null, r2 = mate ? byId[mate.id] : null, cur = null;
      if (r2 && E.pairPart(s) === 2) { var t = r; r = r2; r2 = t; }
      var ids = [r.staff_id]; if (r2) ids.push(r2.staff_id);
      ids.forEach(function (id) { done[id] = 1; });
      for (var d = 0; d < M.days; d++) {
        var v = r.cells[d].v, v2 = r2 ? r2.cells[d].v : '';
        if (!E.DOC_KIND[v] && E.DOC_KIND[v2]) v = v2;
        if (E.DOC_KIND[v]) {
          if (cur && cur.v === v) { cur.to = d + 1; cur.days++; }
          else { cur = { staff_id: ids[0], ids: ids, name: r.name, v: v, from: d + 1, to: d + 1, days: 1 }; out.push(cur); }
        } else if (!(v === '' && !v2 && (M.dow[d] > 5 || M.holiday[d] || (M.extra && M.extra[d])))) cur = null;
      }
    });
    out.forEach(function (a) { a.key = a.staff_id + '|' + a.v + '|' + a.from + '|' + a.to; a.date_from = ym + '-' + pad(a.from); a.date_to = ym + '-' + pad(a.to); });
    return out.sort(function (a, b) { return String(a.name).localeCompare(String(b.name), 'bg') || a.from - b.from; });
  };
  // Документът е към отсъствието: същият човек и вид, периодите се застъпват (графикът може да е сменен след качването).
  E.docFits = function (a, d) { return a.ids.indexOf(d.staff_id) >= 0 && E.DOC_KIND[a.v] === d.doc_type && d.date_from <= a.date_to && d.date_to >= a.date_from; };
  // Броячите: no — отсъствия без документ; open / done — документи (и тези без отсъствие, и чакащите ТРЗ — необработени).
  E.docSummary = function (abs, docs) {
    var done = (docs || []).filter(function (d) { return !!d.processed_at; }).length;
    return { abs: abs.length, no: abs.filter(function (a) { return !(docs || []).some(function (d) { return E.docFits(a, d); }); }).length, open: (docs || []).length - done, done: done };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = E;
  else root.GrafikEngine = E;
})(this);

export default module.exports;
