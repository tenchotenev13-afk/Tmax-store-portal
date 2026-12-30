// Работен график, етап 1б — изчисленията (grafik-engine.js) срещу еталона.
// node tests/grafik-engine.test.js <root>
//
// Еталонът е обезличен (tests/fixtures/grafik-etalon.json) — бланката v70,
// преизчислена в Excel за месеца; setup-ите са от живата база. Сравнението е
// ПО СЛУЖИТЕЛ: официални часове, цел, разлика, вътрешни часове. Кодовете ден
// по ден — само там, където изравняване не е нужно (Тенчо, 02.11.2026).
// Празниците, Великден, работните дни и нормите 2026–2030 — срещу
// tests/fixtures/grafik-holidays-excel.json (пак от самата бланка).
'use strict';
var fs = require('fs');
var path = require('path');

var ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
var E = require(path.join(ROOT, 'grafik-engine.js'));
var ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));
var HX = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-holidays-excel.json'), 'utf8'));

var ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('✅ ' + name); }
  else { fail++; console.log('❌ ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}
function clone(o) { return JSON.parse(JSON.stringify(o)); }
function caseBy(key) { return ET.cases.filter(function (c) { return c.key === key; })[0]; }
// Бланката превежда ЛД в неделя към Д6/1 (и само го оцветява), а порталът от 05.11.2026 го спира
// (код няма, предупреждение sunday_ld). За сверката с бланката тези клетки се заключват на Д6/1 —
// точно каквото прави тя; самото правило се проверява отделно (раздел 1б).
var SUN_LD = {};
function rowsOf(c) {
  SUN_LD[c.key] = [];
  return c.staff.map(function (s) {
    var lk = {};
    (s.letters || []).forEach(function (v, i) {
      if (v === 'ЛД' && E.dow(c.ym + '-' + (i < 9 ? '0' : '') + (i + 1)) === 7) { lk[i + 1] = 'Д6/1'; SUN_LD[c.key].push(s.tag + ':' + (i + 1)); }
    });
    return { staff: { id: s.id, tag: s.tag, hired_on: s.hired_on, left_on: s.left_on, hours_per_day: 8 }, letters: s.letters, locked: lk, expect: s.expected };
  });
}
/* ── 1. Еталонът, по служител ─────────────────────────────────────────── */
/* rule2 (11.12.2026, правило 2 — над нормата без точна комбинация → порталът маха цели дни, както ТРЗ): редовете,
   за които Excel не стига нормата, а порталът я стига с махане — изрично изброени, сверени отделно (не с бланката). */
function compareCase(key, setup, rule2, opts) {
  var c = caseBy(key);
  rule2 = rule2 || [];
  var rows = rowsOf(c);
  // Бланката е отпреди правилата от 30.12.2026 (втора смяна, до 56 ч. на седмица) — сверява се, както се смята подаден преди тях месец.
  var res = E.computeMonth(E.filedRules(setup, []), c.ym, rows, null, opts);
  var M = res.month;
  check(key + ': работни дни ' + c.workDays + ', норма ' + c.norm, M.workDays === c.workDays && M.norm === c.norm, M.workDays + '/' + M.norm);
  check(key + ': в графика ' + c.totals.inGrid, res.rows.length === c.totals.inGrid, res.rows.length);
  var P0 = E.prepare(setup), bad = [], reachedWhereExcelNot = [], codeBad = [], onNorm = 0, cmpCodes = 0, r2 = [], r2Days = 0, r2Hours = 0;
  res.rows.forEach(function (r) {
    var s = c.staff.filter(function (x) { return x.id === r.staff.id; })[0], e = s.expected;
    if (!e) { bad.push(r.staff.id + ' няма го в Excel'); return; }
    if (r.removed.length) {                                       // правило 2: Excel не стига, порталът маха дни
      r2.push(r.staff.id);
      if (!(r.diff === 0 && e.diff !== 0 && r.target === e.target)) bad.push(r.staff.id + ': правило 2, но разлика ' + r.diff + ' / Excel ' + e.diff);
      r2Days += r.removed.length; r2Hours += r.official - e.official;
      return;
    }
    if (r.diff === 0) onNorm++;
    if (r.diff === 0 && e.diff !== 0) reachedWhereExcelNot.push(r.staff.id + ' (Excel ' + e.diff + ', сменени ' + r.changed.length + ')');
    // „Вътрешни“ (internal) вече не се сверяват с колона BE на бланката: от 09.12.2026 са по буквите (ЛД 11, О — 0,
    // отсъствията намаляват целта; решение на Тенчо) — проверени отделно в 12ж.
    if (r.official !== e.official || r.target !== e.target || r.diff !== e.diff) {
      bad.push(r.staff.id + ': офиц ' + r.official + '/' + e.official + ' цел ' + r.target + '/' + e.target + ' разлика ' + r.diff + '/' + e.diff);
    }
    if (!r.changed.length && e.diff === 0) {
      cmpCodes++;
      // 23.12.2026 (E.splitShifts): „П“ е и втора смяна (Д3/З / Д2/Л, в неделя Д6/3) — бланката пише всички „П“ като първа.
      var d = r.codes.filter(function (x, i) { return (s.letters[i] === 'П' && x === P0.map['В|' + E.dayKind(P0.season, M.dow[i])] ? P0.map['П|' + E.dayKind(P0.season, M.dow[i])] : x) !== e.codes[i]; });
      if (d.length) codeBad.push(r.staff.id);
    }
  });
  check(key + ': офиц. часове, цел, разлика и вътрешни часове — по всеки служител', !bad.length, bad.join(' | '));
  check(key + ': портът НЕ постига нормата там, където Excel не я постига', !reachedWhereExcelNot.length, reachedWhereExcelNot.join(', '));
  check(key + ': правило 2 (11.12.2026) — точно при ' + (rule2.join(', ') || 'никого'), r2.join() === rule2.join(), r2.join());
  check(key + ': на нормата ' + c.totals.onNorm + (rule2.length ? ' (+ ' + rule2.length + ' по правило 2)' : ''), onNorm === c.totals.onNorm, onNorm);
  check(key + ': кодове ден по ден (' + cmpCodes + ' души без изравняване)', cmpCodes > 0 && !codeBad.length, codeBad.join(', '));
  check(key + ': човекодни ' + c.totals.manDays + ', човекочасове ' + c.totals.manHours + (rule2.length ? ' (без махнатите по правило 2: −' + r2Days + ' дни, ' + r2Hours + ' ч.)' : ''),
    res.totals.manDays + r2Days === c.totals.manDays && res.totals.manHours - r2Hours === c.totals.manHours, res.totals.manDays + ' / ' + res.totals.manHours);
  check(key + ': О ' + c.totals.o + ', Б ' + c.totals.b, res.totals.o === c.totals.o && res.totals.b === c.totals.b, res.totals.o + ' / ' + res.totals.b);
  return res;
}

var kNov = compareCase('kardzhali-2026-11', ET.setups['2026-11']);
// С новите правила: само двама с над 56 ч. в седмица се местят — единият със същия сбор, другият с 1 ч. под нормата (правило 3).
(function () {
  var now = E.computeMonth(ET.setups['2026-11'], '2026-11', rowsOf(caseBy('kardzhali-2026-11'))), d = [];
  now.rows.forEach(function (r, i) { var n = function (l) { return l.map(function (c) { return c === 'Д6/3' ? 'Д6/2' : c; }).join(); }; if (n(r.codes) !== n(kNov.rows[i].codes)) d.push(r.staff.id + ':' + r.diff); });
  check('Кърджали 11.2026 по правилата от 30.12: сменени само S06 (0) и S08 (−1), никой над 56', d.join() === 'S06:0,S08:-1' && now.rows.every(function (r) { return !r.weekOver.length; }), d.join());
})();
var pav = kNov.rows.filter(function (r) { return r.staff.tag === 'acc-128'; })[0];
check('Кърджали 11.2026: 41 в графика, 40 точно на нормата си (разлика 0)', kNov.rows.length === 41 && kNov.rows.filter(function (r) { return r.diff === 0; }).length === 40);
check('Кърджали 11.2026: случаят −128 ч. е маркиран, кодовете не са пипнати',
  pav && pav.diff === -128 && !pav.reachable && !pav.changed.length && JSON.stringify(pav.codes) === JSON.stringify(pav.before), pav && pav.diff);
check('Кърджали 11.2026: човекодни 618, човекочасове 5680', kNov.totals.manDays === 618 && kNov.totals.manHours === 5680);

// Октомври 2026: ТЕСТОВИ ДАННИ, НЕ РЕАЛЕН ГРАФИК (остатък от стара бланка — виж note във fixture-а).
// Остава като изчислителен случай за стария ВТР и лятото; не е импортиран в портала.
// 11.12.2026: S36 — Excel 177 / 176 (+1); по правило 2 порталът маха 29 и 30.10 (неделя Д4/Л, после делник) → 176.
// 23.12.2026 (ТРЗ): това е старото правило (oldTrz — месец, подаден преди него); по новото Д4/Л → Д2/Л: 174, без махане.
var kOct = compareCase('kardzhali-2026-10', ET.setups['2026-10'], ['S36'], { oldTrz: true });
(function () {
  var s = E.computeMonth(ET.setups['2026-10'], '2026-10', rowsOf(caseBy('kardzhali-2026-10'))).rows.filter(function (r) { return r.staff.id === 'S36'; })[0];
  check('kardzhali-2026-10: S36 по правилото от 23.12.2026 — един Д4/Л → Д2/Л, 174 / 176, нищо махнато',
    s.official === 174 && !s.removed.length && s.changed.length === 1 && s.changed[0].from === 'Д4/Л' && s.changed[0].to === 'Д2/Л' && s.reachable, JSON.stringify([s.official, s.changed]));
})();
(function () {
  var s36 = kOct.rows.filter(function (r) { return r.staff.id === 'S36'; })[0];
  check('kardzhali-2026-10: S36 — махнати 29 и 30.10, 176 / 176, буквите (работният график) не са пипнати',
    s36 && s36.removed.join() === '29,30' && s36.official === 176 && s36.codes[28] === '' && s36.codes[29] === '' && !!s36.before[28] && !!s36.before[29], s36 && JSON.stringify([s36.removed, s36.official]));
})();

// О4 → Д5/1 (къс ден 4 ч., целта не се намалява) — от базата след миграция 20261102095558,
// както в бланката. Раднево се сравнява с живите букви, без замяна.
var rNov = compareCase('radnevo-2026-11', ET.setups['2026-11']);
['acc-3a', 'acc-3b'].forEach(function (t) {
  var r = rNov.rows.filter(function (x) { return x.staff.tag === t; })[0];
  check('Раднево 11.2026: ' + t + ' −3 ч., в прага от 23.12.2026 (3 ч.), без смени', r && r.diff === -3 && r.reachable && r.under_tol === 3 && !r.changed.length, r && r.diff);
});
check('Раднево 11.2026: 15 в графика, 13 на нормата, 261 човекодни, 2370 ч.', rNov.rows.length === 15 && rNov.rows.filter(function (r) { return r.diff === 0; }).length === 13 &&
  rNov.totals.manDays === 261 && rNov.totals.manHours === 2370, rNov.totals.manDays + '/' + rNov.totals.manHours);
(function () {
  var c = caseBy('radnevo-2026-11'), withO4 = 0, bad = [];
  rNov.rows.forEach(function (r) {
    var L = c.staff.filter(function (s) { return s.id === r.staff.id; })[0].letters;
    L.forEach(function (v, i) { if (v === 'О4') { withO4++; if (r.codes[i] !== 'Д5/1') bad.push(r.staff.id + ':' + (i + 1)); } });
    if (r.warnings.some(function (w) { return /О4/.test(w.text); })) bad.push(r.staff.id + ' предупреждение за О4');
  });
  check('Раднево: 11-те О4 при 8 ч. → Д5/1, без предупреждение', withO4 === 11 && !bad.length, withO4 + ' ' + bad.join(' '));
})();

/* ── 2. Празници, Великден, норми 2026–2030 срещу Excel ───────────────── */
Object.keys(HX.years).forEach(function (y) {
  var X = HX.years[y], h = E.holidays(+y);
  check(y + ': Великден ' + X.easter, E.orthodoxEaster(+y) === X.easter, E.orthodoxEaster(+y));
  var mine = h.map(function (x) { return x.date; }).concat(h.map(function (x) { return x.used; }));
  check(y + ': празниците и ползваните дни (F2:F25)', JSON.stringify(mine) === JSON.stringify(X.F), mine.join(','));
  var bad = [];
  X.months.forEach(function (m, i) {
    var M = E.monthInfo(y + '-' + (i < 9 ? '0' : '') + (i + 1), []);
    if (M.workDays !== m.workDays || M.norm !== m.norm) bad.push((i + 1) + ': ' + M.workDays + '/' + m.workDays);
  });
  check(y + ': работни дни и норма за 12-те месеца', !bad.length, bad.join(' '));
});
check('2027: Великден 2.05.2027', E.orthodoxEaster(2027) === '2027-05-02');
var may27 = E.monthInfo('2027-05', []);
check('2027-05: 1 май (събота) → ползван 4 май (3 май е Велики понеделник); норма 136',
  may27.holiday[3] !== '' && may27.holiday[2] !== '' && may27.norm === 136, may27.norm);
check('2027-01-01 е петък', E.dow('2027-01-01') === 5);
check('допълнителен неработен ден маха работен ден от нормата',
  E.monthInfo('2026-11', [{ day: '2026-11-16' }]).norm === 160 && E.monthInfo('2026-11', []).norm === 168);

/* ── 3. Непълен работен ден — буквите по договор ─────────────────────── */
var S11 = ET.setups['2026-11'], P11 = E.prepare(S11), M11 = E.monthInfo('2026-11', []);
function workdayLetters(letter, except) {
  var L = new Array(M11.days).fill('');
  for (var i = 0; i < M11.days; i++) if (M11.dow[i] <= 5 && !M11.holiday[i] && (except || []).indexOf(i + 1) < 0) L[i] = letter;
  return L;
}
var four = { hours_per_day: 4 };
var r4 = E.computeRow(P11, M11, four, workdayLetters('П'), {});
check('4 ч. договор: 21 × П → 21 × Д5/1 = 84 ч. = цел 84, разлика 0 (ред 37 от образеца)', r4.official === 84 && r4.target === 84 && r4.diff === 0 &&
  r4.codes.filter(function (c) { return c === 'Д5/1'; }).length === 21, r4.official + '/' + r4.target);
var r4b = E.computeRow(P11, M11, four, workdayLetters('В'), {});
check('4 ч. договор: 21 × В → Д5/2 = 84 ч. (ред 38)', r4b.official === 84 && r4b.diff === 0 && r4b.codes[1] === 'Д5/2', r4b.official);
var Pl4 = E.prepare(ET.setups['2026-10']), Ml4 = E.monthInfo('2026-10', []), lv = new Array(31).fill(''); lv[0] = 'П'; lv[1] = 'В';
var rl4 = E.computeRow(Pl4, Ml4, four, lv, {});
check('4 ч. договор през лятото: П → Д5/1, В → Д5/2', rl4.codes[0] === 'Д5/1' && rl4.codes[1] === 'Д5/2', rl4.codes.slice(0, 2).join());
var lO = workdayLetters('П'); lO[1] = 'О';                                       // 2.11 — понеделник
var r4o = E.computeRow(P11, M11, four, lO, {});
check('4 ч. договор: О вади 4 ч. от целта (84 → 80), 20 × Д5/1 = 80', r4o.target === 80 && r4o.official === 80 && r4o.diff === 0, r4o.target + '/' + r4o.official);
check('4 ч. договор: вътрешните часове — 20 П × 4 (договорът) + О × 4 (договорът) = 84 (22.12.2026, работният като Excel-а: О / Б / НО не свалят целта) ', r4o.internal === 84 && r4o.intHours === 84 && r4o.intTarget === 84 && r4o.intDiff === 0, r4o.internal);
var lO4 = workdayLetters('П'); lO4[1] = 'О4';
var r4o4 = E.computeRow(P11, M11, four, lO4, {});
check('4 ч. договор: О4 → Д5/1 (къс ден), целта не се намалява', r4o4.codes[1] === 'Д5/1' && r4o4.target === 84 && r4o4.diff === 0, r4o4.codes[1] + ' ' + r4o4.target);
var lSun = workdayLetters('П'); lSun[0] = 'П';                                   // 1.11 — неделя
var r4sun = E.computeRow(P11, M11, four, lSun, {});
// 16.12.2026 (grafik-raboten-svoboden): без 4-часов неделен код → обикновената смяна по договора (Д5/1), без
// предупреждение; над нормата (88 / 84) → правило 2 маха неделята (кратки договори, 16.12). Дотогава — празно + 'unknown'.
check('4 ч. договор: П в неделя → обикновената смяна Д5/1 (без „няма код“); над нормата → махната по правило 2', r4sun.before[0] === 'Д5/1' &&
  !r4sun.warnings.some(function (w) { return w.type === 'unknown'; }) && r4sun.official === 84 && r4sun.removed.join() === '1', r4sun.before[0] + ' ' + r4sun.official);
var lB = workdayLetters('П'); lB[0] = 'Б';
check('4 ч. договор: Б в неделя → почивка в официалния (23.12.2026), пази се в absOff за работния', (function () { var x = E.computeRow(P11, M11, four, lB, {}); return x.codes[0] === '' && x.absOff[1] === 'Б'; })());
var r4short = E.computeRow(P11, M11, four, workdayLetters('П', [3]), {});
check('4 ч. договор: −4 ч. → само маркира', r4short.diff === -4 && !r4short.reachable && !r4short.changed.length, r4short.diff);
// Изравняване при договор под 8 ч. — не. Ако някой ден договорът има 8-часов код с ход
// (тук: изкуствено П → Д1/З за 4 ч.), пак не се пипа.
var Sx = clone(S11); Sx.letter_map.forEach(function (l) { if (+l.hours_per_day === 4 && l.letter === 'П') l.code = 'Д1/З'; });
var tenP = new Array(30).fill(''); [1, 2, 3, 4, 5, 8, 9, 10, 11, 12].forEach(function (d) { tenP[d] = 'П'; });
var r4p = E.computeRow(E.prepare(Sx), M11, four, tenP, {});
check('договор 4 ч. с 8-часови кодове (80/84): НЕ се изравнява (+2 +2 би стигнало), само маркира', r4p.diff === -4 && !r4p.changed.length && !r4p.reachable, r4p.diff + ' ' + JSON.stringify(r4p.changed));
// Договор без нито един ред (6 ч.) — НЕ пада към общите букви.
var six = E.computeRow(P11, M11, { hours_per_day: 6 }, workdayLetters('П'), {});
check('6 ч. договор (без редове): кодове не се поставят', six.codes.every(function (c) { return c === ''; }) && six.official === 0, six.codes.filter(Boolean).join());
check('6 ч. договор: всеки ден с буква — „няма букви за договор 6 ч.“', six.warnings.filter(function (w) { return w.type === 'no_contract' && w.text === 'няма букви за договор 6 ч.'; }).length === 21,
  six.warnings.filter(function (w) { return w.type === 'no_contract'; }).length);
check('6 ч. договор: целта е по договора (21 × 6 = 126), разликата се вижда', six.target === 126 && six.diff === -126, six.target);
var lk6 = {}; lk6[2] = 'Д8';
var six2 = E.computeRow(P11, M11, { hours_per_day: 6 }, workdayLetters('П'), lk6);
check('6 ч. договор: ръчно заключен код се приема и без предупреждение за деня', six2.codes[1] === 'Д8' && !six2.warnings.some(function (w) { return w.day === 2; }), six2.codes[1]);
var lkAll = {}; workdayLetters('x').forEach(function (v, i) { if (v) lkAll[i + 1] = 'Д1/З'; });
var rLk = E.computeRow(P11, M11, { hours_per_day: 8 }, [], lkAll);
check('ред само със заключени кодове (без букви) има цел — 21 × Д1/З = 168 = цел', rLk.target === 168 && rLk.official === 168 && rLk.diff === 0, rLk.target + '/' + rLk.official);
check('8 ч. договор: общите букви (П → Д1/З)', E.computeRow(P11, M11, { hours_per_day: 8 }, workdayLetters('П'), {}).codes[1] === 'Д1/З');

/* ── 3б. К — командировка ─────────────────────────────────────────────── */
var kL = new Array(30).fill(''); kL[1] = 'К'; kL[0] = 'К';                  // пн 2.11 и нд 1.11
var rk = E.computeRow(P11, M11, { hours_per_day: 8 }, kL, {});
check('К → обикновената смяна по договора: Д1/З в делник, Д6/3 в неделя, 16 ч. (30.12.2026)', rk.codes[1] === 'Д1/З' && rk.codes[0] === 'Д6/3' && rk.official === 16, rk.codes[1] + ' ' + rk.official);
check('К е човекоден, не е отсъствие', rk.manDays === 2 && rk.absences === 0 && rk.target === 168, rk.manDays + '/' + rk.absences);
var Pl = E.prepare(ET.setups['2026-10']), Ml = E.monthInfo('2026-10', []), kl = new Array(31).fill(''); kl[0] = 'К';
check('К през лятото (Л) → Д1/Л, 8 ч.', E.computeRow(Pl, Ml, { hours_per_day: 8 }, kl, {}).official === 8 && E.computeRow(Pl, Ml, { hours_per_day: 8 }, kl, {}).codes[0] === 'Д1/Л');

/* ── 4. „Свободни часове“ (0,5–24) ─────────────────────────────────────
   16.12.2026 (grafik-raboten-svoboden, решение на Тенчо): числото без код за деня влиза в официалния с
   обикновената смяна по договора (тук 8 ч., делник → Д1/З). Дотогава: без код, бележка „ръчен код“, не е човекоден. */
var base = new Array(30).fill('');
var withNum = base.slice(); withNum[1] = 'П'; withNum[2] = '9';
var onlyP = base.slice(); onlyP[1] = 'П';
var rn = E.computeRow(P11, M11, { hours_per_day: 8 }, withNum, {});
var rp = E.computeRow(P11, M11, { hours_per_day: 8 }, onlyP, {});
check('числото 9 → +9 вътрешни часа', rn.internal === rp.internal + 9, rn.internal + ' / ' + rp.internal);
check('числото 9 (без код в таблицата) → официален Д1/З (+8), целта — същата', rn.target === rp.target && rn.before[2] === 'Д1/З' && rn.official === rp.official + 8, rn.before[2] + ' ' + rn.official + '/' + rp.official);
check('числото 9 → без бележка „ръчен код“ и без „няма смяна“', !rn.notes.length && !rn.warnings.some(function (w) { return w.type === 'hours_nocode'; }));
check('числото е човекоден', rn.manDays === rp.manDays + 1);

/* ── 5. Изравняването ─────────────────────────────────────────────────── */
// Синтетичен месец 11.2026 (З1): делниците П (Д1/З, 8 ч.), неделите П (Д6/2).
function synth(mod) {
  var L = new Array(30).fill('');
  for (var i = 0; i < 30; i++) if (M11.dow[i] <= 5 || M11.dow[i] === 7) L[i] = 'П';
  (mod || []).forEach(function (m) { L[m[0] - 1] = m[1]; });
  return L;
}
function sum(codes) { return codes.reduce(function (s, c) { return s + E.codeHours(P11, c); }, 0); }
// Празник на делник няма през 11.2026 → 21 делника × 8 = 168 + 5 недели × 8 = 40 → 208. Махаме недели и дни до близо 168.
var L1 = synth([[1, ''], [8, ''], [15, ''], [22, ''], [29, ''], [2, 'О']]);   // без неделите, 1 О → цел 160, офиц 160
var a = E.computeRow(P11, M11, { hours_per_day: 8 }, L1, {});
check('синтетичен: точно на нормата → без смени', a.diff === 0 && a.changed.length === 0, a.diff);
var L2 = L1.slice(); L2[2] = '';                                               // −8 → нужни +8
var b = E.computeRow(P11, M11, { hours_per_day: 8 }, L2, {});
check('+8 ч.: най-малко смени (4 × Д1/З → Д4/З по +2), най-ранните дни', b.diff === 0 && b.changed.length === 4 &&
  b.changed.every(function (x) { return x.from === 'Д1/З' && x.to === 'Д4/З'; }) && b.changed[0].day === 4, JSON.stringify(b.changed));
var L3 = L1.slice(); L3[29] = 'ЛД';                                            // 30.11 (пн) ЛД → Д5/З = +2.5
var c3 = E.computeRow(P11, M11, { hours_per_day: 8 }, L3, {});
check('ЛД вместо П (+2.5 над нормата) → дългият ден става втора смяна (Д3/З, 23.12.2026), точно на нормата',
  c3.diff === 0 && c3.changed.length === 1 && c3.changed[0].day === 30 && c3.changed[0].to === 'Д3/З', JSON.stringify(c3.changed));
// Смесено: −1.5 = −1 (Д6/1→Д6/2) + −0.5 (Д5/З→Д4/З) — нагоре и надолу в един месец.
var L4 = L1.slice(); L4[0] = 'ЗД'; L4[2] = 'ЛД'; L4[3] = '';                   // нд 1.11 ЗД → Д6/1 (+9), вт 3.11 ЛД (+10.5 вм. 8), ср 4.11 празно (−8)
var d4 = E.computeRow(P11, M11, { hours_per_day: 8 }, L4, {});
check('смесено +9 +2.5 −8 = +3.5 → изравнено с 2 хода (−1 и −2.5 или подобни), точно 0', d4.diff === 0 && d4.changed.length === 2, JSON.stringify(d4.changed) + ' diff ' + d4.diff);
check('детерминистично — същият вход, същите смени', JSON.stringify(E.computeRow(P11, M11, { hours_per_day: 8 }, L4, {}).changed) === JSON.stringify(d4.changed));
check('сборът на часовете след изравняването = целта', sum(d4.codes) === d4.target, sum(d4.codes) + '/' + d4.target);
var lk = {}; lk[4] = 'Д1/З';
var c5 = E.computeRow(P11, M11, { hours_per_day: 8 }, L2, lk);
check('заключен ден не се пипа — изравнява се на следващите (без 4-ти)', c5.codes[3] === 'Д1/З' && c5.diff === 0 && c5.changed.length === 4 && !c5.changed.some(function (x) { return x.day === 4; }) && c5.changed[0].day === 5, JSON.stringify(c5.changed));
var L6 = L1.slice(); L6[3] = '9';                                              // празно с 9 свободни часа: −8 официално
var r6 = E.computeRow(P11, M11, { hours_per_day: 8 }, L6, {});
check('ден със „свободни часове“ (9) → Д1/З в официалния, нормата — точно, вътрешните +1 (16.12.2026)', r6.before[3] === 'Д1/З' && r6.diff === 0 && r6.internal === a.internal + 1, r6.before[3] + ' ' + r6.diff);
// Непостижимо: +0.5 с само 8-часови делници и без Д4/З / Д5/З → няма точна комбинация.
var L7 = L1.slice();
var P7 = E.prepare(S11); P7.mid = null;                                        // без междинната — само +2.5
var r7 = E.balance(P7, E.computeRow(P11, M11, { hours_per_day: 8 }, L7, {}).codes, M11.dow, {}, 0.5);
check('няма точна комбинация → null (кодовете не се пипат)', r7 === null);
check('целта е 0 за служител без нито един ден', E.computeRow(P11, M11, { hours_per_day: 8 }, [], {}).target === 0);

/* ── 6. Предупреждения ────────────────────────────────────────────────── */
var w = synth([]);
var rw = E.computeRow(P11, M11, { hours_per_day: 8, hired_on: '2026-11-10', left_on: '2026-11-25' }, w, {});
check('„6 работни дни в 7“ вече НЕ е предупреждение (ВТР чл. 19)', !rw.warnings.some(function (x) { return x.type === 'over5'; }));

/* ── 6б. Почивки и седмични часове (ВТР чл. 19 от 01.11.2026) ─────────── */
// Ноември 2026: 1.11 = неделя, 2.11 = понеделник. Седмици пон–нед: 26.10–1.11, 2–8, 9–15, 16–22, 23–29, 30.11–6.12.
function monthRows(letters, hpd) { return [{ staff: { id: 'x', hours_per_day: hpd || 8 }, letters: letters, locked: {} }]; }
function warnsOf(letters, prev) { return E.computeMonth(S11, '2026-11', monthRows(letters), prev).rows[0].warnings; }
function L30(map) { var a = new Array(30).fill(''); Object.keys(map).forEach(function (d) { a[+d - 1] = map[d]; }); return a; }
function onDays(from, to, letter) { var m = {}; for (var d = from; d <= to; d++) m[d] = letter; return m; }
var only = function (ws, t) { return ws.filter(function (x) { return x.type === t; }); };

var w7 = warnsOf(L30(onDays(2, 8, 'П')));                                       // пон 2 – нед 8: точно 7
// Кодовете имат начало/край (миграция 20261104073847) → седмичната почивка се мери по часовник.
check('точно 7 поредни работни дни (с часове) → „няма непрекъсната почивка ≥ 36 ч.“, най-дългата 16,5 ч. (сб 17:00 → нд 09:30 — сам в неделя затваря, 23.12.2026)',
  only(w7, 'no_weekly_rest').length === 1 && only(w7, 'no_weekly_rest')[0].day === 2 &&
  /^няма непрекъсната почивка ≥ 36 ч\. в 7 поредни дни \(02\.11–08\.11\) — най-дългата е 16,5 ч\.$/.test(only(w7, 'no_weekly_rest')[0].text),
  JSON.stringify(only(w7, 'no_weekly_rest')));
var w6 = warnsOf(L30(onDays(2, 7, 'П')));                                       // 6 дни, после свободна неделя
check('6 поредни работни дни → без предупреждение', !only(w6, 'no_weekly_rest').length);
var w10 = warnsOf(L30(onDays(2, 11, 'П')));
check('10 поредни → ЕДНО предупреждение за целия отрязък (02.11–11.11)', only(w10, 'no_weekly_rest').length === 1 && /\(02\.11–11\.11\)/.test(only(w10, 'no_weekly_rest')[0].text), JSON.stringify(only(w10, 'no_weekly_rest')));
var wAbs = warnsOf(L30(Object.assign(onDays(2, 11, 'П'), { 5: 'О' })));
check('отсъствие (О) по средата = почивка → няма поредица от 7', !only(wAbs, 'no_weekly_rest').length);
var wB = warnsOf(L30(Object.assign(onDays(2, 11, 'П'), { 5: 'Б', 9: 'НО' })));
check('Б и НО също са почивка', !only(wB, 'no_weekly_rest').length);
var wH = warnsOf(L30(Object.assign(onDays(2, 7, 'П'), { 8: '6' })));              // 6 смени + 6 свободни часа в неделя
// 16.12.2026: „6“ в неделя → обикновената смяна (Д6/2, с начало и край) → проверката по часовник, не по дни.
check('„свободни часове“ в 7-те дни → по часовника на обикновената смяна: „няма непрекъсната почивка ≥ 36 ч.“', only(wH, 'no_weekly_rest').length === 1 &&
  /^няма непрекъсната почивка ≥ 36 ч\. в 7 поредни дни \(02\.11–08\.11\)/.test(only(wH, 'no_weekly_rest')[0].text), JSON.stringify(only(wH, 'no_weekly_rest')));
var wK = warnsOf(L30(Object.assign(onDays(2, 7, 'П'), { 8: 'К' })));
check('„К“ (без часове) в 7-те дни → също по дни', only(wK, 'no_weekly_rest').length === 1 && /^7 поредни работни дни/.test(only(wK, 'no_weekly_rest')[0].text));

/* ── По часовник: граничните случаи (ВТР чл. 19) ── */
var S10 = ET.setups['2026-10'];                      // октомври = Л: ЛД → Д4/Л 08:00–20:00
function warnsOct(map) { var a = new Array(31).fill(''); Object.keys(map).forEach(function (d) { a[+d - 1] = map[d]; }); return E.computeMonth(S10, '2026-10', [{ staff: { id: 'x', hours_per_day: 8 }, letters: a, locked: {} }]).rows[0].warnings; }
// 5.10 пон … 10.10 съб ЛД (08–20), 11.10 нд свободна, 12.10 пон ЛД 08:00.
var o20 = warnsOct(Object.assign(onDays(5, 10, 'ЛД'), onDays(12, 17, 'ЛД')));
check('20:00 → 08:00 на другия ден = точно 12 ч. → без „под 12 ч.“', !only(o20, 'daily_rest').length, JSON.stringify(only(o20, 'daily_rest')));
check('20:00 → свободен ден → 08:00 = точно 36 ч. → без „няма 36 ч.“', !only(o20, 'no_weekly_rest').length, JSON.stringify(only(o20, 'no_weekly_rest')));
// Ноември (З1): ЛД → Д5/З 08:00–19:30; пон–съб работа, неделя свободна, цял месец.
var nWk = {}; for (var dd = 2; dd <= 28; dd++) if (M11.dow[dd - 1] !== 7) nWk[dd] = 'ЛД';
var n195 = warnsOf(L30(nWk));
check('19:30 → свободен ден → 08:00 = 36,5 ч. → без „няма 36 ч.“ (6 дни + свободна неделя)', !only(n195, 'no_weekly_rest').length, JSON.stringify(only(n195, 'no_weekly_rest')));
check('…и 19:30 → 08:00 = 12,5 ч. → без „под 12 ч.“', !only(n195, 'daily_rest').length);
// Под 12 и под 36: изкуствени кодове — Т22 12:00–22:00, Т06 06:00–14:00.
var SX = clone(S11);
SX.codes.push({ code: 'Т22', hours: 9, kind: 'work', start_time: '12:00:00', end_time: '22:00:00' }, { code: 'Т06', hours: 7, kind: 'work', start_time: '06:00:00', end_time: '14:00:00' });
SX.letter_map = SX.letter_map.filter(function (l) { return !((l.letter === 'В' || l.letter === 'П') && (l.hours_per_day === null || l.hours_per_day === undefined)); });
['З1', 'Н'].forEach(function (k) { SX.letter_map.push({ letter: 'В', day_kind: k, code: 'Т22', hours_per_day: null }, { letter: 'П', day_kind: k, code: 'Т06', hours_per_day: null }); });
function warnsX(map) { return E.computeMonth(SX, '2026-11', monthRows(L30(map))).rows[0].warnings; }
var x10 = warnsX({ 2: 'В', 3: 'П' });                // пон 22:00 → вт 06:00 = 8 ч.
check('22:00 → 06:00 = 8 ч. → „почивка 8 ч. между смените (02.11 22:00 → 03.11 06:00) — под 12 ч.“ на 3-ти',
  only(x10, 'daily_rest').length === 1 && only(x10, 'daily_rest')[0].day === 3 &&
  /^почивка 8 ч\. между смените \(02\.11 22:00 → 03\.11 06:00\) — под 12 ч\.$/.test(only(x10, 'daily_rest')[0].text), JSON.stringify(only(x10, 'daily_rest')));
var x32 = warnsX(Object.assign(onDays(2, 6, 'П'), { 7: 'В', 9: 'П', 10: 'П', 11: 'П', 12: 'П', 13: 'П' }));   // сб 22:00 → нд свободна → пон 06:00 = 32 ч.
check('свободен ден, но 22:00 → 06:00 = 32 ч. → под 36 ч. → „няма непрекъсната почивка ≥ 36 ч.“', only(x32, 'no_weekly_rest').length === 1 &&
  /^няма непрекъсната почивка ≥ 36 ч\./.test(only(x32, 'no_weekly_rest')[0].text), JSON.stringify(only(x32, 'no_weekly_rest')));
check('…и по дни това НЕ би се хванало (има свободен ден) — затова е по часовник', !/поредни работни дни/.test((only(x32, 'no_weekly_rest')[0] || {}).text || ''));
var x36 = warnsX(Object.assign(onDays(2, 6, 'П'), { 7: 'П', 9: 'П', 10: 'П', 11: 'П', 12: 'П', 13: 'П' }));  // сб 14:00 → пон 06:00 = 40 ч.
check('сб 14:00 → свободна нд → пон 06:00 = 40 ч. → OK', !only(x36, 'no_weekly_rest').length, JSON.stringify(only(x36, 'no_weekly_rest')));
// Т2030 12:00–20:30 (буква ЗД) — за почивки между 11 и 12 ч. и между 35 и 36 ч.
var SY = clone(SX);
SY.codes.push({ code: 'Т2030', hours: 8, kind: 'work', start_time: '12:00:00', end_time: '20:30:00' });
SY.letter_map = SY.letter_map.filter(function (l) { return !(l.letter === 'ЗД' && (l.hours_per_day === null || l.hours_per_day === undefined)); });
['З1', 'Н'].forEach(function (k) { SY.letter_map.push({ letter: 'ЗД', day_kind: k, code: 'Т2030', hours_per_day: null }); });
function warnsY(map) { return E.computeMonth(SY, '2026-11', monthRows(L30(map))).rows[0].warnings; }
var y115 = warnsY({ 2: 'ЗД', 3: 'ЛД' });            // пон 20:30 → вт 08:00 (Д5/З) = 11,5 ч.
check('20:30 → 08:00 = 11,5 ч. → „под 12 ч.“', only(y115, 'daily_rest').length === 1 && /^почивка 11,5 ч\./.test(only(y115, 'daily_rest')[0].text), JSON.stringify(only(y115, 'daily_rest')));
var y355 = warnsY(Object.assign(onDays(2, 6, 'ЛД'), { 7: 'ЗД', 9: 'ЛД', 10: 'ЛД', 11: 'ЛД', 12: 'ЛД', 13: 'ЛД' }));   // сб 20:30 → нд → пон 08:00 = 35,5 ч.
check('20:30 → свободен ден → 08:00 = 35,5 ч. → под 36 ч.', only(y355, 'no_weekly_rest').length === 1 && /^няма непрекъсната почивка ≥ 36 ч\./.test(only(y355, 'no_weekly_rest')[0].text), JSON.stringify(only(y355, 'no_weekly_rest')));
// „К“ (без часове) е зает цял ден: нд 8 К, пон 9 свободен, вт 10 – нд 15 работа → почивката е само пон (нд 24:00 → вт 08:00 = 32 ч.).
var kBusy = warnsOf(L30(Object.assign(onDays(2, 7, 'ЛД'), { 8: 'К' }, onDays(10, 14, 'ЛД'), { 15: 'ЗД' })));
check('ден „К“ е зает цял ден — почивката не „минава“ през него (пон 9 = 32 ч. → под 36)',
  only(kBusy, 'no_weekly_rest').some(function (w) { return /^няма непрекъсната почивка ≥ 36 ч\..*\(09\.11–/.test(w.text); }), JSON.stringify(only(kBusy, 'no_weekly_rest')));

// 56 ч.: 6 × Д5/З (10.5) = 63 ч.
var w63 = warnsOf(L30(onDays(2, 7, 'ЛД')));
check('6 × Д5/З = 63 ч. в седмицата → „над 56 ч.“', only(w63, 'week_over_56').length === 1 &&
  /^63 ч\. в седмицата 02\.11–08\.11 \(пон–нед\) — над 56 ч\.$/.test(only(w63, 'week_over_56')[0].text), JSON.stringify(only(w63, 'week_over_56')));
check('…и 6 дни без 7-и → без „поредни дни“', !only(w63, 'no_weekly_rest').length);
var w56 = warnsOf(L30(onDays(2, 6, 'ЛД')));                                       // 5 × 10.5 = 52.5
check('52.5 ч. → без предупреждение', !only(w56, 'week_over_56').length);
var w56b = warnsOf(L30({ 2: 'П', 3: 'П', 4: 'П', 5: 'П', 6: 'П', 7: 'П', 8: '8' }));   // 6 × 8 + 8 свободни = 56
check('точно 56 ч. (6 × 8 + 8 свободни часа) → НЕ е над 56', !only(w56b, 'week_over_56').length);
var w57 = warnsOf(L30({ 2: 'П', 3: 'П', 4: 'П', 5: 'П', 6: 'П', 7: 'П', 8: '9' }));   // 57
// 16.12.2026: „9“ в неделя → Д6/2 (8 ч.) в официалния — проверките на ВТР чл. 19 са по официалния → 56, не 57.
check('„9“ в неделя (6 × 8 + обикновената смяна 8) → 56 ч., НЕ е над 56 (16.12.2026)', !only(w57, 'week_over_56').length);

// Седмица през границата на месеца: 26.10–1.11.
var nov1 = L30({ 1: 'ЗД' });                                                     // нд 1.11 ЗД → Д6/1 = 9 ч.
var octL = new Array(31).fill(''); [25, 26, 27, 28, 29, 30].forEach(function (d) { octL[d] = 'ЛД'; });  // 26–31.10, Л: Д4/Л = 11 ч.
var PREV = { setup: ET.setups['2026-10'], ym: '2026-10', rows: { x: { letters: octL, locked: {} } } };
var wb = warnsOf(nov1, PREV);
check('седмица 26.10–1.11 с октомври от базата: 6 × 11 + 9 = 75 ч. → над 56', only(wb, 'week_over_56').length === 1 &&
  /^75 ч\. в седмицата 26\.10–01\.11/.test(only(wb, 'week_over_56')[0].text) && !/непълна/.test(only(wb, 'week_over_56')[0].text), JSON.stringify(only(wb, 'week_over_56')));
check('…и 7 поредни дни през границата (26.10–1.11) → предупреждение с ден 1-ви', only(wb, 'no_weekly_rest').length === 1 &&
  only(wb, 'no_weekly_rest')[0].day === 1 && /\(26\.10–01\.11\)/.test(only(wb, 'no_weekly_rest')[0].text), JSON.stringify(only(wb, 'no_weekly_rest')));
var wnp = warnsOf(nov1);
check('без октомври: 9 ч. → без „над 56“, без „поредни“', !only(wnp, 'week_over_56').length && !only(wnp, 'no_weekly_rest').length);
var cm = E.computeMonth(S11, '2026-11', monthRows(nov1));
check('без октомври: бележка за месеца „непълна седмица“', cm.notes.length === 1 && /^Седмицата 26\.10–01\.11 е непълна/.test(cm.notes[0]), cm.notes.join());
check('с октомври: без бележка', E.computeMonth(S11, '2026-11', monthRows(nov1), PREV).notes.length === 0);
var octOnly = new Array(31).fill(''); [18, 19, 20, 21, 22, 23, 24].forEach(function (d) { octOnly[d] = 'П'; });   // 19–25.10 — изцяло в октомври
check('поредица изцяло в предходния месец — не се отчита в ноември', !only(warnsOf(L30({}), { setup: ET.setups['2026-10'], ym: '2026-10', rows: { x: { letters: octOnly, locked: {} } } }), 'no_weekly_rest').length);
// Последната седмица (30.11–6.12) излиза в декември — над 56 само ако вече е над.
var wEnd = warnsOf(L30({ 30: 'ЛД' }));
check('последната седмица (през декември) с 10.5 ч. → нищо', !only(wEnd, 'week_over_56').length);

// Смяна над 12 ч.: в ВТР няма такъв код — проверка с изкуствен код от 13 ч.
var S13 = clone(S11); S13.codes.push({ code: 'Т13', hours: 13, kind: 'work' }); S13.letter_map.push({ letter: 'П', day_kind: 'З1', code: 'Т13', hours_per_day: null });
S13.letter_map = S13.letter_map.filter(function (l) { return !(l.letter === 'П' && l.day_kind === 'З1' && l.code !== 'Т13' && (l.hours_per_day === null || l.hours_per_day === undefined)); });
var w13 = E.computeMonth(S13, '2026-11', monthRows(L30({ 2: 'П' }))).rows[0].warnings;
check('смяна 13 ч. → „над 12 ч.“ с дата', only(w13, 'shift_over_12').length === 1 && only(w13, 'shift_over_12')[0].day === 2);
check('Д4/Л (11 ч.) и свободни 12 ч. → НЕ са над 12', !only(E.computeMonth(ET.setups['2026-10'], '2026-10', monthRows(new Array(31).fill('').map(function (v, i) { return i === 5 ? 'ЛД' : i === 6 ? '12' : ''; }))).rows[0].warnings, 'shift_over_12').length);
// Декември 2026: 1.12 = вторник → седмицата 30.11–06.12 има 6 дни в декември. Без ноември → „непълна“.
var D31 = function (map) { var a = new Array(31).fill(''); Object.keys(map).forEach(function (d) { a[+d - 1] = map[d]; }); return a; };
var dec = E.computeMonth(S11, '2026-12', [{ staff: { id: 'x', hours_per_day: 8 }, letters: D31(Object.assign(onDays(1, 5, 'ЛД'), { 6: 'ЗД', 24: 'П' })), locked: {} }]).rows[0].warnings;
var dw = only(dec, 'week_over_56');
check('декември без ноември: 5 × 10.5 + 9 (нд) = 61.5 ч. в седмицата 30.11–06.12 → „над 56 ч. (непълна седмица)“',
  dw.length === 1 && /^61\.5 ч\. в седмицата 30\.11–06\.12 \(пон–нед\) — над 56 ч\. \(непълна седмица\)$/.test(dw[0].text) && dw[0].day === 1, JSON.stringify(dw));
check('предупрежденията са подредени по ден (седмицата от 1-ви преди празника на 24-ти)', dec.length >= 2 &&
  dec.every(function (w, i) { return !i || dec[i - 1].day <= w.day; }) && dec[0].type === 'week_over_56' && dec[dec.length - 1].type === 'holiday', JSON.stringify(dec.map(function (w) { return w.day + ':' + w.type; })));
var S12 = clone(S11); S12.codes.push({ code: 'Т12', hours: 12, kind: 'work' });
S12.letter_map = S12.letter_map.filter(function (l) { return !(l.letter === 'П' && l.day_kind === 'З1' && (l.hours_per_day === null || l.hours_per_day === undefined)); });
S12.letter_map.push({ letter: 'П', day_kind: 'З1', code: 'Т12', hours_per_day: null });
check('смяна точно 12 ч. → НЕ е над 12', !only(E.computeMonth(S12, '2026-11', monthRows(L30({ 2: 'П' }))).rows[0].warnings, 'shift_over_12').length);
check('смяна преди назначаване', rw.warnings.some(function (x) { return x.type === 'before_hire' && x.day === 2; }));
check('смяна след напускане', rw.warnings.some(function (x) { return x.type === 'after_leave' && x.day === 26; }));
var dec = E.monthInfo('2026-12', []), Pd = E.prepare(S11);
var wd = new Array(31).fill(''); wd[23] = 'П';
check('смяна на празник (24.12.2026)', E.computeRow(Pd, dec, { hours_per_day: 8 }, wd, {}).warnings.some(function (x) { return x.type === 'holiday' && x.day === 24; }));
check('кой е в графика: напуснал преди месеца — не; назначен след него — не; в месеца — да',
  !E.inMonth(M11, { left_on: '2026-10-31' }) && !E.inMonth(M11, { hired_on: '2026-12-01' }) && E.inMonth(M11, { left_on: '2026-11-01', hired_on: '2026-11-30' }));

/* ── 9. Назначен / напуснал в месеца — нормата е за дните на работа (04.11.2026) ── */
// Ноември 2026: 21 работни дни, 168 ч. От 16.11 (пон) до 30.11 — 11 работни дни.
function wkLetters(M, from, to, letter) { var a = new Array(M.days).fill(''); for (var d = from; d <= to; d++) if (M.dow[d - 1] <= 5 && !M.holiday[d - 1]) a[d - 1] = letter || 'П'; return a; }
var h16 = E.computeRow(P11, M11, { hours_per_day: 8, hired_on: '2026-11-16' }, wkLetters(M11, 16, 30), {});
check('назначен 16.11, работи всеки работен ден → 11 дни, норма и цел 88 ч., разлика 0 (досега 168 → −80)',
  h16.workDays === 11 && h16.norm === 88 && h16.target === 88 && h16.official === 88 && h16.diff === 0, JSON.stringify([h16.workDays, h16.target, h16.diff]));
var l13 = E.computeRow(P11, M11, { hours_per_day: 8, left_on: '2026-11-13' }, wkLetters(M11, 1, 13), {});
check('напуснал 13.11 (петък), денят на напускане се брои → 10 дни, цел 80 ч., разлика 0', l13.workDays === 10 && l13.target === 80 && l13.diff === 0, JSON.stringify([l13.workDays, l13.target]));
var h4 = E.computeRow(P11, M11, { hours_per_day: 4, hired_on: '2026-11-16' }, wkLetters(M11, 16, 30), {});
check('договор 4 ч., назначен 16.11 → цел 44 ч.', h4.norm === 44 && h4.target === 44 && h4.diff === 0, JSON.stringify([h4.target, h4.diff]));
var bd = E.computeRow(P11, M11, { hours_per_day: 8, hired_on: '2026-11-01', left_on: '2026-11-30' }, wkLetters(M11, 1, 30), {});
check('граници: назначен на 1-ви, напуснал на 30-ти → целият месец, 168 ч.', bd.workDays === 21 && bd.target === 168 && bd.diff === 0, JSON.stringify([bd.workDays, bd.target]));
var oBefore = wkLetters(M11, 16, 30); oBefore[9] = 'О';                       // 10.11 — преди назначаването
var ob = E.computeRow(P11, M11, { hours_per_day: 8, hired_on: '2026-11-16' }, oBefore, {});
check('отсъствие ПРЕДИ назначаването не намалява целта (88, не 80)', ob.target === 88, ob.target);
var oIn = wkLetters(M11, 16, 30); oIn[16] = 'О';                              // 17.11 — на работа
var oi = E.computeRow(P11, M11, { hours_per_day: 8, hired_on: '2026-11-16' }, oIn, {});
check('отсъствие в дните на работа намалява целта: 88 − 8 = 80, разлика 0', oi.target === 80 && oi.diff === 0, JSON.stringify([oi.target, oi.diff]));
var e0 = E.computeRow(P11, M11, { hours_per_day: 8, hired_on: '2026-11-16' }, [], {});
check('без нито един ден: цел 0 (бланката), но нормата на човека е 88', e0.target === 0 && e0.norm === 88, JSON.stringify([e0.target, e0.norm]));
var sun = E.computeRow(P11, M11, { hours_per_day: 8, hired_on: '2026-11-29' }, [], {});
check('назначен 29.11 (неделя) → само 30.11 е работен: норма 8', sun.workDays === 1 && sun.norm === 8, sun.workDays);
// Декември 2026: 24 (чт) и 25 (пт) — празници, 26 (сб) → ползван 28 (пн). От 21.12: 21, 22, 23, 29, 30, 31 = 6 дни.
var M12 = E.monthInfo('2026-12', []);
var d21 = E.computeRow(P11, M12, { hours_per_day: 8, hired_on: '2026-12-21' }, wkLetters(M12, 21, 31), {});
check('назначен 21.12 → празниците и ползваният 28.12 не са работни: 6 дни, 48 ч.', d21.workDays === 6 && d21.target === 48 && d21.diff === 0, JSON.stringify([d21.workDays, d21.target, d21.diff]));
var full = E.computeRow(P11, M11, { hours_per_day: 8 }, wkLetters(M11, 1, 30), {});
check('без дати — норма = работните дни на месеца × договора (както досега)', full.workDays === M11.workDays && full.norm === M11.norm && full.target === 168, full.target);

/* ── 10. ЛД в неделя — грешка, не тих превод (05.11.2026) ─────────────── */
check('еталонът: ЛД в неделя — Кърджали 11.2026 няма, Раднево 11.2026 — точно един (29.11)',
  SUN_LD['kardzhali-2026-11'].length === 0 && SUN_LD['radnevo-2026-11'].length === 1 && /:29$/.test(SUN_LD['radnevo-2026-11'][0]), JSON.stringify(SUN_LD));
(function () {
  var c = caseBy('radnevo-2026-11'), tag = SUN_LD['radnevo-2026-11'][0].split(':')[0];
  var s = c.staff.filter(function (x) { return x.tag === tag; })[0];
  var r = E.computeRow(P11, M11, { hours_per_day: 8 }, s.letters, {});
  var w = r.warnings.filter(function (x) { return x.type === 'sunday_ld'; });
  check('без заключване: 29.11 (нд) ЛД → без код, предупреждение „ЛД в неделя — ползвай ЗД“, без „няма код“',
    r.codes[28] === '' && w.length === 1 && w[0].day === 29 && w[0].text === 'ЛД в неделя — ползвай ЗД' && !r.warnings.some(function (x) { return x.type === 'unknown'; }), JSON.stringify(w));
  check('…и часовете на неделята (Д6/1, 9 ч.) не се броят: разлика ' + s.expected.diff + ' → ' + (s.expected.diff - 9), r.diff === s.expected.diff - 9, r.diff);
})();
var sl = L30({ 8: 'ЛД' }), slR = E.computeRow(P11, M11, { hours_per_day: 8 }, sl, {});
check('синтетично: нд 8.11 ЛД → празен код, едно предупреждение', slR.codes[7] === '' && slR.warnings.filter(function (x) { return x.type === 'sunday_ld' && x.day === 8; }).length === 1);
var zd8 = E.computeRow(P11, M11, { hours_per_day: 8 }, L30({ 8: 'ЗД' }), {});
check('ЗД в неделя → Д6/1, без предупреждение', zd8.codes[7] === 'Д6/1' && !zd8.warnings.some(function (x) { return x.type === 'sunday_ld'; }));
check('ЛД в делник → както досега (Д5/З)', E.computeRow(P11, M11, { hours_per_day: 8 }, L30({ 9: 'ЛД' }), {}).codes[8] === 'Д5/З');
var slL = E.computeRow(P11, M11, { hours_per_day: 8 }, sl, { 8: 'Д6/2' });
check('заключен код на ЛД/неделя → кодът е заключеният, предупреждението остава (буквата е грешна)', slL.codes[7] === 'Д6/2' && slL.warnings.some(function (x) { return x.type === 'sunday_ld'; }));
// Прагът за „Вътр.“ — от 22.12.2026 = вътрешната цел (като Excel-а: Б / НО не го свалят); НО — отделно като брой дни.
var inN = E.computeRow(P11, M11, { hours_per_day: 8 }, L30({ 2: 'Б', 3: 'НО', 4: 'О', 7: 'Б' }), {});
check('internalNorm = intTarget = 168 — Б / НО / О не го свалят (22.12.2026, работният като Excel-а: О / Б / НО не свалят целта) ; НО — 1 ден; часове: О 8, Б / НО 0', inN.internalNorm === 168 && inN.intTarget === 168 && inN.noDays === 1 && inN.internal === 8, JSON.stringify([inN.internalNorm, inN.intTarget, inN.noDays, inN.internal]));
check('internalNorm при назначен 16.11 — само дните на работа: 11 × 8 = 88 (Б на 17.11 не го сваля, 22.12.2026)',
  E.computeRow(P11, M11, { hours_per_day: 8, hired_on: '2026-11-16' }, L30({ 10: 'Б', 17: 'Б' }), {}).internalNorm === 88);

/* ── 11. ПРИСЪСТВЕНА ФОРМА = подаден график + „Промени“ (П3, 05.11.2026) ── */
// Ноември 2026 (З1): 1.11 нд. Иван — П всеки делник (Д1/З, 168 ч.); О на 16.11, К на 20.11; Петя (4 ч.) — П всеки делник (Д5/1).
var pv = wkLetters(M11, 1, 30); pv[15] = 'О'; pv[19] = 'К';
var pvR = E.computeRow(P11, M11, { hours_per_day: 8 }, pv, {});
var p4R = E.computeRow(P11, M11, { hours_per_day: 4 }, wkLetters(M11, 1, 30), {});
var pvCodes = pvR.codes.slice(); pvCodes[22] = 'Д7';                                   // отпаднал код в снимката (23.11)
var SNAP = [{ staff_id: 'i', full_name: 'Иван', hours_per_day: 8, codes: pvCodes, norm: 168 }, { staff_id: 'p', full_name: 'Петя', hours_per_day: 4, codes: p4R.codes, norm: 84 }];
var CH = [
  { staff_id: 'i', day: 2, actual: 'Б' }, { staff_id: 'i', day: 3, actual: 'ЛД' }, { staff_id: 'i', day: 8, actual: 'ЗД' }, { staff_id: 'i', day: 4, actual: 'почивка' },
  { staff_id: 'i', day: 5, actual: 'Майч' }, { staff_id: 'i', day: 6, actual: 'Д' }, { staff_id: 'i', day: 9, actual: 'А' }, { staff_id: 'i', day: 10, actual: 'С' },
  { staff_id: 'i', day: 11, actual: 'Н' }, { staff_id: 'i', day: 12, actual: 'О' }, { staff_id: 'i', day: 16, actual: 'П' },
  { staff_id: 'p', day: 2, actual: 'В' }, { staff_id: 'p', day: 3, actual: 'ЛД' }
];
var PR = E.presence(S11, '2026-11', SNAP, CH), pi = PR.rows[0], pp = PR.rows[1];
var cv = function (r, d) { return r.cells[d - 1].v; };
check('присъствена: без промяна — часовете на кода (2-ри по график Д1/З = 8 → тук е с промяна; 13.11 = 8), празно, О от графика',
  cv(pi, 13) === 8 && cv(pi, 1) === '' && cv(pi, 17) === 8 && cv(pi, 7) === '', [cv(pi, 13), cv(pi, 1), cv(pi, 7)].join());
check('промяна: Б → „Б“; ЛД → Д5/З = 10.5; ЗД в неделя → Д6/1 = 9; почивка → празно', cv(pi, 2) === 'Б' && cv(pi, 3) === 10.5 && cv(pi, 8) === 9 && cv(pi, 4) === '');
check('промяна: Майч → „М“; Д, А, С, Н, О — буквите', cv(pi, 5) === 'М' && cv(pi, 6) === 'Д' && cv(pi, 9) === 'А' && cv(pi, 10) === 'С' && cv(pi, 11) === 'Н' && cv(pi, 12) === 'О');
check('промяна в ден О по график (16.11 → П) → 8 ч.; О от графика намалява', cv(pi, 16) === 8 && pvR.codes[15] === 'О');
check('К (командировка) от графика → часовете по договора (8), 30.12.2026', cv(pi, 20) === 8);
check('отпаднал код в снимката (Д7) → „Д7?“, не число, и проблем (печатът и Excel-ът спират)', cv(pi, 23) === 'Д7?' && pi.issues.some(function (t) { return t === '23.11: кодът „Д7“ липсва в настройката на ВТР'; }), JSON.stringify(pi.issues));
check('ден с промяна е отбелязан (за оранжевото), без промяна — не', !!pi.cells[1].change && !pi.cells[12].change && pi.changes === 11);
var ivNum = pi.cells.filter(function (c) { return typeof c.v === 'number'; });
check('AI дни / AJ часове — само числовите клетки', pi.days === ivNum.length && pi.hours === ivNum.reduce(function (s, c) { return s + c.v; }, 0), pi.days + ' / ' + pi.hours);
check('О, М, Б, Д, А, С, Н — броят на буквите', pi['О'] === 1 && pi['М'] === 1 && pi['Б'] === 1 && pi['Д'] === 1 && pi['А'] === 1 && pi['С'] === 1 && pi['Н'] === 1,
  E.PRESENCE_LETTERS.map(function (l) { return l + pi[l]; }).join(' '));
check('AR = AJ + договор × (О + Б + Н)', pi.total === pi.hours + 8 * 3 && pp.total === pp.hours + 4 * (pp['О'] + pp['Б'] + pp['Н']), pi.total);
check('реално − норма = AJ − (норма − договор × (О + Б + Н))', pi.realDiff === Math.round((pi.hours - (168 - 8 * 3)) * 2) / 2, pi.realDiff);
check('договор 4 ч.: В като промяна → по договора Д5/2 = 4 (не 8)', cv(pp, 2) === 4 && pp.cells[1].code === 'Д5/2', cv(pp, 2));
// 16.12.2026 (grafik-raboten-svoboden): ЛД без ред за 4 ч. → обикновената смяна по договора (Д5/1 = 4), без проблем.
check('договор 4 ч.: ЛД без код за договора → обикновената смяна Д5/1 = 4, без проблем (сървърът я приема)', cv(pp, 3) === 4 && pp.cells[2].code === 'Д5/1' && !pp.issues.length, JSON.stringify(pp.issues));
// Работната буква М (смяна) без код за договора НЕ е майчинство. 16.12.2026 (grafik-raboten-svoboden): вече не „М?“ —
// обикновената смяна по договора (Д5/1 = 4), без проблем; колоната М — само майчинството.
var mx = E.presence(S11, '2026-11', [{ staff_id: 'q', hours_per_day: 4, codes: p4R.codes, norm: 84 }], [{ staff_id: 'q', day: 2, actual: 'М' }, { staff_id: 'q', day: 3, actual: 'Майч' }]).rows[0];
check('смяна М без код при 4 ч. → обикновената Д5/1 = 4, без проблем; майчинството (3.11) → „М“; колоната М = 1', mx.cells[1].v === 4 && mx.cells[1].code === 'Д5/1' && mx.cells[2].v === 'М' && mx['М'] === 1 && mx.issues.length === 0, mx['М'] + ' ' + JSON.stringify(mx.issues));
check('без проблем → issues е празен', E.presence(S11, '2026-11', [{ staff_id: 'q', hours_per_day: 4, codes: p4R.codes, norm: 84 }], []).rows[0].issues.length === 0);
check('сборът „ВСИЧКО“', PR.totals.days === pi.days + pp.days && PR.totals.hours === pi.hours + pp.hours && PR.totals.total === pi.total + pp.total && PR.totals['О'] === pi['О'] + pp['О']);
// Макс. дни в 7 и ВТР върху реалните дни: 7 поредни дни с часове → 7 и предупреждение.
var seven = E.presence(S11, '2026-11', [{ staff_id: 'z', full_name: 'З', hours_per_day: 8, codes: wkLetters(M11, 1, 30).map(function (l) { return l ? 'Д1/З' : ''; }), norm: 168 }],
  [{ staff_id: 'z', day: 7, actual: 'П' }, { staff_id: 'z', day: 8, actual: 'ЗД' }]).rows[0];
check('реално: 2–8.11 без почивен (промени в сб и нд) → макс. дни в 7 = 7 и „няма 36 ч.“', seven.maxIn7 === 7 && seven.warnings.some(function (w) { return w.type === 'no_weekly_rest'; }), seven.maxIn7 + ' ' + JSON.stringify(seven.warnings));
check('без дни с часове → реално − норма = 0 (както ПРОВЕРКА M при AI = 0)', E.presence(S11, '2026-11', [{ staff_id: 'e', hours_per_day: 8, codes: new Array(30).fill('Б'), norm: 168 }], []).rows[0].realDiff === 0);
check('снимка без norm (стара) → норма = работни дни × договор', E.presence(S11, '2026-11', [{ staff_id: 'e', hours_per_day: 8, codes: E.computeRow(P11, M11, { hours_per_day: 8 }, wkLetters(M11, 1, 30), {}).codes }], []).rows[0].realDiff === 0);


/* ── 12. Подсказка как да се стигне нормата (11.11.2026) ── */
// Примерите са намерени с търсене върху ноемврийската настройка; проверката е самият computeRow.
var HS = { hours_per_day: 8 };
var applyHint = function (letters, h) { var a = letters.slice(); h.days.forEach(function (d) { a[d - 1] = h.kind === 'add' ? h.letter : ''; }); return a; };
var H1 = ',,П,,,В,,ЗД,М,М,,П,ЛД,ЛД,,,ЛД,М,В,,ЗД,П,,,М,П,,,ЗД,'.split(',');
var h1 = E.normHint(P11, M11, HS, H1, {});
check('подсказка: не стигат 28,5 ч. → „добави една П“ на първия празен делник (2.11), обхват 8–10,5 ч.',
  E.computeRow(P11, M11, HS, H1, {}).diff === -28.5 && !E.computeRow(P11, M11, HS, H1, {}).reachable &&
  h1 && h1.kind === 'add' && h1.count === 1 && h1.letter === 'П' && h1.days.join() === '2' && h1.range.join() === '8,10.5', JSON.stringify(h1));
check('…и с нея изравняването стига нормата (разлика 0)', E.computeRow(P11, M11, HS, applyHint(H1, h1), {}).diff === 0);
var H3 = ',В,ЗД,,ЗД,,,,П,,,ЛД,В,,,,ЛД,П,,В,В,ЗД,П,,В,,,ЗД,,'.split(',');
var h3 = E.normHint(P11, M11, HS, H3, {});
check('не стигат 44 ч. → „добави две П“ (една не стига; с прага от 3 ч., 23.12.2026)', h3 && h3.kind === 'add' && h3.count === 2 && h3.letter === 'П' &&
  E.normOk(E.computeRow(P11, M11, HS, applyHint(H3, h3), {}).diff) && !E.normOk(E.computeRow(P11, M11, HS, applyHint(H3, { kind: 'add', letter: 'П', days: [4] }), {}).diff), JSON.stringify(h3));
var HR = 'П,М,В,М,,,М,,,ЛД,В,ЛД,,П,,,,П,ЛД,ЛД,ЗД,М,ЛД,М,П,П,В,М,В,ЛД'.split(',');
var hr = E.normHint(P11, M11, HS, HR, {});
// 11.12.2026 (правило 2): над нормата без точна комбинация → порталът сам маха цели дни в официалния — тук неделята 29.11
// (Д6/3, последната неделя), после изравняването → 0. Подсказка „махни“ няма — махането е автоматично.
var rHR = E.computeRow(P11, M11, HS, HR, {});
check('25 ч. в повече → правило 2: махната неделя 29.11, разлика 0, без 💡 „махни“', rHR.diff === 0 && rHR.reachable && rHR.removed.join() === '29' &&
  rHR.codes[28] === '' && hr === null && E.normExplain(P11, M11, HS, HR, {}) === null, JSON.stringify([rHR.diff, rHR.removed, hr]));
check('на нормата → без подсказка', E.normHint(P11, M11, HS, wkLetters(M11, 1, 30), {}) === null);
// Заключен празен ден не се предлага; назначен от 3.11 — 2.11 не е в назначението.
var lk = {}; lk['2'] = 'Д1/З';
var hl = E.normHint(P11, M11, HS, H1, lk);
check('заключен ден (2.11) не се предлага', !hl || hl.days.indexOf(2) < 0, JSON.stringify(hl));
var hh = E.normHint(P11, M11, { hours_per_day: 8, hired_on: '2026-11-03' }, H1, {});
check('назначен от 3.11 → предложеният ден е в назначението', !hh || hh.days.every(function (d) { return M11.dates[d - 1] >= '2026-11-03'; }), JSON.stringify(hh));
// Назначен от 10.11, почти празен месец: дните преди назначаването НЕ се предлагат (иначе 2–5.11 „решават“ —
// часовете им се броят, а нормата е само за дните на работа).
var HH = ',,,,,,,,,,,М,П,ЗД,М,ЛД,В,,ЛД,,,,,П,,,,,,'.split(',');
var hh10 = E.normHint(P11, M11, { hours_per_day: 8, hired_on: '2026-11-10' }, HH, {});
// До 24.12.2026 — 10, 11, 18, 20: 10–17.11 ставаха 8 поредни работни дни.
check('назначен от 10.11: „добави четири П“ на 10, 20, 23, 25.11 — не преди назначаването и без 7 поредни', hh10 && hh10.kind === 'add' && hh10.count === 4 && hh10.days.join() === '10,20,23,25', JSON.stringify(hh10));
// Делниците — преди съботите и неделите.
var hw = E.normHint(P11, M11, HS, H3, {});
check('предложените дни са делници (празни делници има)', hw.days.every(function (d) { return M11.dow[d - 1] <= 5; }), hw.days.join());
// Договор 4 ч. (без изравняване): един ден по-малко → добави една П на 4 ч.
var w4 = wkLetters(M11, 1, 30); var drop = w4.indexOf('П'); w4[drop] = '';
var h4 = E.normHint(P11, M11, { hours_per_day: 4 }, w4, {});
check('договор 4 ч.: не стигат 4 ч. → „добави една П“ (4 ч.) на освободения ден', h4 && h4.kind === 'add' && h4.count === 1 && h4.letter === 'П' && h4.range.join() === '4,4' && h4.days.join() === String(drop + 1), JSON.stringify(h4));
// ЛД не се предлага в неделя; обхватите — от изравняването.
check('обхват: П и ЛД в делник 8–10,5 ч. (изравняването сваля и ЛД до Д1), П / ЗД в неделя 8–9 ч.',
  E.letterRange(P11, 'П', 1, 8).join() === '8,10.5' && E.letterRange(P11, 'ЛД', 1, 8).join() === '8,10.5' && E.letterRange(P11, 'ЗД', 7, 8).join() === '8,9' && E.letterRange(P11, 'ЛД', 7, 8) === null);
var onlySun = new Array(30).fill(''); [1, 8, 15, 22, 29].forEach(function (d) { onlySun[d - 1] = 'ЗД'; });
var hs = E.normHint(P11, M11, HS, onlySun, {});
check('подсказка с „добави“ никога не слага ЛД в неделя', !hs || hs.kind !== 'add' || hs.letter !== 'ЛД' || hs.days.every(function (d) { return M11.dow[d - 1] !== 7; }));

/* ── 12а-В. Т.3 вариант В: месец без празници (еталонът) — вътрешната цел е точно законовата. */
var eqAll = ET.cases.every(function (c) { var P0 = E.prepare(ET.setups[c.ym]), M0 = E.monthInfo(c.ym, []); return rowsOf(c).every(function (r) { var x = E.computeRow(P0, M0, r.staff, r.letters, r.locked); return (x.intTarget === x.norm || (x.intTarget === 0 && x.target === 0)) && x.intHours === x.internal && x.holidayHours === 0 && x.normInternal === x.norm; }); });
check('12а В: еталонът (без празници) — вътрешната цел = нормата на човека (делници × договора; от 22.12.2026 отсъствията не я свалят), вътрешните часове = колона „Часове“ (internal), за всеки ред и месец', eqAll);

/* ── 12б. Обяснение „дни срещу нормата“ (01.12.2026) — декември, Кърджали (реалните редове към 30.11.2026,
   без имена): само П (20 дни, П на 25.12) и П + 4 ЛД. Нормата: 20 делника × 8 = 160 ч. (24, 25, 28.12 почивни).
   Сезонът на декември е З1 — като ноември, затова настройката е P11. */
var M12 = E.monthInfo('2026-12', []);
var KL = ',П,П,П,,,П,П,П,П,П,,,П,П,П,П,П,,,П,П,П,,П,,,,П,П,П'.split(',');
var KA = ',П,П,П,ЛД,,,П,П,П,П,ЛД,,,,П,П,П,ЛД,,,П,П,П,,ЛД,,П,,П,П'.split(',');
var with1 = function (a, d, L) { a = a.slice(); a[d - 1] = L; return a; };
check('12б: декември — 20 работни дни, норма 160 ч.', M12.workDays === 20 && M12.norm === 160);
check('12б: двата реални реда са на нормата → без обяснение', E.normExplain(P11, M12, HS, KL, {}) === null && E.normExplain(P11, M12, HS, KA, {}) === null);
/* Т.3, вариант В (09.12.2026, временно до ТРЗ): законовата норма (160) — само обикновените дни; смените на
   24, 25, 28.12 са „работа на празник“ — отделно, извън сравнението и извън изравняването. Вътрешната цел
   (работният график) — всички делници: 23 × 8 = 184. */
var allP = M12.dow.map(function (w) { return w <= 5 ? 'П' : ''; });
var rP = E.computeRow(P11, M12, HS, allP, {});
/* 10.12.2026 (заменя В / В2): официалният = ТОЧНО нормата, ВКЛ. празничните часове. Само П всеки делник = 23 × 8 = 184,
   П (8 ч.) не слиза под 8. 11.12.2026 (правило 2): порталът маха цели дни — тук (P11, без празнични кодове) делниците
   от края: 31, 30, 29.12 → 160; празничните 24 / 25 / 28.12 остават (24 ч. от сбора); работният график — 184/184. */
check('12б (11.12): само П всеки делник (и 24, 25, 28.12) → 184 срещу 160 → правило 2 маха 29, 30, 31.12 → 160 (вкл. 24 ч. празник); вътрешно 184/184',
  rP.official === 160 && rP.target === 160 && rP.diff === 0 && rP.reachable === true && rP.holidayHours === 24 && rP.holidayDays === 3 && rP.removed.join() === '29,30,31' &&
  rP.changed.map(function (c) { return c.day + ':' + c.from + '>' + c.to; }).join() === '29:Д1/З>,30:Д1/З>,31:Д1/З>' &&
  rP.message === 'OK' && rP.internal === 184 && rP.internalNorm === 184 && rP.intDiff === 0 && rP.normInternal === 184, JSON.stringify(rP).slice(0, 300));
check('12б В: двата реални реда — вътрешно по буквите, без изравняване (09.12.2026): 20 П = 160 → −24; 16 П + 4 ЛД × 11 = 172 → −12; цел 184',
  E.computeRow(P11, M12, HS, KL, {}).intHours === 160 && E.computeRow(P11, M12, HS, KL, {}).intDiff === -24 &&
  E.computeRow(P11, M12, HS, KA, {}).intHours === 172 && E.computeRow(P11, M12, HS, KA, {}).intDiff === -12 && E.computeRow(P11, M12, HS, KL, {}).intTarget === 184 &&
  E.computeRow(P11, M12, HS, KL, {}).diff === 0 && E.computeRow(P11, M12, HS, KA, {}).diff === 0,
  JSON.stringify([E.computeRow(P11, M12, HS, KL, {}).intHours, E.computeRow(P11, M12, HS, KA, {}).intHours]));
var K17 = with1(with1(with1(KL, 29, ''), 30, ''), 31, ''), r17 = E.computeRow(P11, M12, HS, K17, {}), x17 = E.normExplain(P11, M12, HS, K17, {}, 'internal');
check('12б В: 17 дни (16 обикновени) — законово 160 стига (16 × 10), вътрешно 17 П = 136 → −48 → „добави“ 6 (по буквите, без изравняване); 💡 — не (над 4 букви); норма 23 дни, без празниците в обяснението',
  r17.diff === 0 && r17.intDiff === -48 && E.normExplain(P11, M12, HS, K17, {}) === null && x17 && x17.dir === 'add' && x17.need === 6 && x17.normDays === 23 && x17.target === 184 && x17.holidays.length === 0 &&
  E.normHint(P11, M12, HS, K17, {}, null, 'internal') === null && E.normHint(P11, M12, HS, K17, {}) === null,
  JSON.stringify([r17.diff, r17.intDiff, x17]));
/* 11.12.2026: без заключване правило 2 маха само (обяснение няма); обяснението „махни“ остава, когато махането не може —
   тук делниците са заключени (🔒 Д1/З), съботата е свободна. */
var lkWd = {}; M12.dow.forEach(function (w, j) { if (w <= 5) lkWd[j + 1] = 'Д1/З'; });
check('12б (11.12): само П + събота 5.12, без заключване → правило 2 маха 5.12 и 29–31.12, без обяснение',
  E.normExplain(P11, M12, HS, with1(allP, 5, 'П'), {}) === null && E.computeRow(P11, M12, HS, with1(allP, 5, 'П'), {}).removed.join() === '5,29,30,31',
  JSON.stringify(E.computeRow(P11, M12, HS, with1(allP, 5, 'П'), {}).removed));
var xl = E.normExplain(P11, M12, HS, with1(allP, 5, 'П'), lkWd);
check('12б (10.12): само П + събота 5.12, делниците 🔒 → законово „махни“ 4 — 24 дни (вкл. празничните) срещу 20, почивни 24/25/28, смените на празник',
  xl && xl.dir === 'remove' && xl.need === 4 && xl.days === 24 && xl.normDays === 20 && xl.target === 160 && xl.letters.join() === 'П' &&
  xl.flexFloor.length === 0 && xl.holidays.join() === '24,25,28' && xl.onHoliday.map(function (o) { return o.letter + o.day; }).join() === 'П24,П25,П28', JSON.stringify(xl));
var xa = E.normExplain(P11, M12, HS, with1(allP, 5, 'ЛД'), lkWd);
check('12б (10.12): + ЛД в събота, делниците 🔒 → „ЛД не може под 8“, махни 4; празничните часове са в сбора (24 ч.); махане не става (rm = [])',
  E.computeRow(P11, M12, HS, with1(allP, 5, 'ЛД'), lkWd).reachable === false && E.computeRow(P11, M12, HS, with1(allP, 5, 'ЛД'), lkWd).holidayHours === 24 &&
  E.computeRow(P11, M12, HS, with1(allP, 5, 'ЛД'), lkWd).removed.length === 0 && E.computeRow(P11, M12, HS, with1(allP, 5, 'ЛД'), lkWd).codes[4] === 'Д5/З' &&
  xa && xa.dir === 'remove' && xa.need === 4 && xa.flexFloor.join() === 'ЛД', JSON.stringify(xa));
var x2 = E.normExplain(P11, M12, HS, with1(with1(allP, 5, 'П'), 12, 'П'), lkWd);
check('12б (10.12): + 2 съботи, делниците 🔒 → махни 5', x2 && x2.dir === 'remove' && x2.need === 5 && x2.days === 25, JSON.stringify(x2));
var oh = with1(allP, 24, 'О');
var rO = E.computeRow(P11, M12, HS, oh, {});
check('12б (11.12): отпуск на 24.12 (празник) — целта остава 160 (О на празник не я намалява), 22 × 8 = 176 → правило 2 маха 30, 31.12 → 160; вътрешната — 184 (22.12.2026: О не я сваля, а е + 8 ч. в часовете) → 0',
  rO.target === 160 && rO.official === 160 && rO.diff === 0 && rO.removed.join() === '30,31' && rO.holidayHours === 16 && rO.intDiff === 0 && rO.intTarget === 184 && rO.internalNorm === 184 && rO.internal === 184, JSON.stringify([rO.target, rO.diff, rO.removed, rO.holidayHours, rO.internal, rO.internalNorm]));
var h15 = { hours_per_day: 8, hired_on: '2026-12-15' }, rH = E.computeRow(P11, M12, h15, allP, {});
/* 11.12.2026: смени преди назначаването (1–14.12) → правило 2 НЕ се прилага (иначе маха всички дни на работа, а грешните
   остават) — както досега: над нормата, недостижимо, „Подай“ спира, докато смените преди назначаването не се махнат. */
check('12б В: назначен на 15.12 — 10 обикновени дни (80); на празник 24, 25 и 28.12; вътрешно 13 делника × 8 = 104; смени преди назначаването → без правило 2',
  rH.target === 80 && rH.normInternal === 104 && rH.holidayDays === 3 && rH.diff === 104 && rH.reachable === false && rH.removed.length === 0 && rH.changed.length === 0,
  JSON.stringify([rH.target, rH.normInternal, rH.holidayDays, rH.diff, rH.removed]));
var rH15 = E.computeRow(P11, M12, h15, allP.map(function (v, j) { return j < 14 ? '' : v; }), {});
check('12б (11.12): назначен на 15.12, смени само от 15.12 — 13 делника = 104 → правило 2 маха 29, 30, 31.12 → 80',
  rH15.diff === 0 && rH15.official === 80 && rH15.removed.join() === '29,30,31', JSON.stringify([rH15.official, rH15.diff, rH15.removed]));
var allPm1 = with1(allP, 1, ''), rM1 = E.computeRow(P11, M12, HS, allPm1, {});
check('12б (11.12): без 01.12 — 22 × 8 = 176 (вкл. 24 ч. празник) → +16, П не слиза под 8 → правило 2 маха 30, 31.12 → 160', rM1.diff === 0 && rM1.official === 160 && rM1.reachable === true && rM1.holidayHours === 24 && rM1.removed.join() === '30,31' && rM1.changed.length === 2,
  JSON.stringify([rM1.official, rM1.diff, rM1.changed]));
var lkWd1 = clone(lkWd); delete lkWd1[1];
check('12б (11.12): без 01.12, делниците 🔒 — недостижимо, нищо не се сменя и не се маха (както досега)', (function () { var x = E.computeRow(P11, M12, HS, allPm1, lkWd1); return x.diff === 16 && x.reachable === false && x.changed.length === 0 && x.removed.length === 0; })());
// Обикновен код на празник (26.12 / 28.12, тук и 24 / 25.12 без празнични кодове — P11) се сваля като всеки друг ден:
// 17 обикновени П (136) + ЛД на 24, 25 и 28.12 (3 × 10,5) = 167,5 → −7,5: трите ЛД → Д1/З (П не слиза) → 160, от тях 24 пр.
var hl3 = allP.slice(); hl3[0] = ''; hl3[1] = ''; hl3[2] = ''; [24, 25, 28].forEach(function (d) { hl3[d - 1] = 'ЛД'; });
var rH3 = E.computeRow(P11, M12, HS, hl3, {});
check('12б (10.12): ЛД на празник (Д5/З) — сваля се като всеки друг ден (23.12.2026: до втората смяна Д3/З): 167,5 → 160, празник 24 ч.; сменените дни — 24, 25, 28',
  rH3.diff === 0 && rH3.official === 160 && rH3.holidayHours === 24 && rH3.changed.map(function (c) { return c.day + ':' + c.from + '>' + c.to; }).join() === '24:Д5/З>Д3/З,25:Д5/З>Д3/З,28:Д5/З>Д3/З',
  JSON.stringify([rH3.official, rH3.diff, rH3.changed]));
var lk17 = {}; [2, 3, 4, 7, 8, 9, 10, 11, 14, 15, 16, 17, 18, 21, 22, 23, 29].forEach(function (d) { lk17[d] = 'Д1/З'; });
var noHol = allPm1.slice(); [24, 25, 28].forEach(function (d) { noHol[d - 1] = ''; });
var rNh = E.computeRow(P11, M12, HS, noHol, lk17);
check('12б: 17 дни 🔒 + 30 и 31.12, без работа на празник — 152, макс. +5 → 157: до 23.12.2026 недостижимо (oldTrz), сега −3 се приема', rNh.reachable === true && rNh.diff === -3 && rNh.under_tol === 3 && rNh.holidayHours === 0 &&
  (function () { var x = E.computeRow(P11, M12, HS, noHol, lk17, null, null, { oldTrz: true }); return x.reachable === false && x.diff === -8 && x.changed.length === 0; })(), JSON.stringify([rNh.reachable, rNh.diff, rNh.official]));
var lk18 = JSON.parse(JSON.stringify(lk17)); lk18[30] = 'Д1/З';
var qU = (function () { var a = noHol.slice(); a[24] = 'П'; a[30] = ''; return E.computeRow(P11, M12, HS, a, lk18); })();
check('12б (10.12): 18 дни 🔒 = 144 + 25.12 П (8) = 152 → −8 (25.12 стига до +2,5) — недостижимо; часовете на празник са в сбора',
  qU.diff === -8 && qU.reachable === false && qU.official === 152 && qU.holidayHours === 8, JSON.stringify([qU.diff, qU.official, qU.holidayHours, qU.reachable]));
var xU = (function () { var a = noHol.slice(); a[24] = 'П'; a[30] = ''; return E.normExplain(P11, M12, HS, a, lk18); })();
check('12б: …обяснението брои и деня на празник: 19 работни дни (18 + 25.12) срещу 20 → „добави 1“', xU && xU.dir === 'add' && xU.days === 19 && xU.need === 1 && xU.normDays === 20, JSON.stringify(xU));
var h22 = { hours_per_day: 8, hired_on: '2026-12-22' }, L22 = new Array(31).fill(''); [22, 23, 29, 30, 31].forEach(function (d) { L22[d - 1] = 'П'; });
var r22 = E.computeRow(P11, M12, h22, L22, {}), n22 = E.normHint(P11, M12, h22, L22, {}, null, 'internal');
check('12б В: назначен на 22.12, П на 22, 23, 29–31 — законово 40/40; вътрешно 5 П = 40 срещу 8 делника = 64 → −24; 💡 добави три П на празниците 24, 25 и 28.12 — другите делници са заети',
  r22.diff === 0 && r22.intTarget === 64 && r22.intDiff === -24 && n22 && n22.kind === 'add' && n22.count === 3 && n22.days.join() === '24,25,28' && E.normHint(P11, M12, h22, L22, {}) === null, JSON.stringify([r22.diff, r22.intTarget, r22.intDiff, n22]));
var r4 = E.computeRow(P11, M12, { hours_per_day: 4 }, allP, {});
// 16.12.2026 (решение на Тенчо, Враца 12.2026): договор под 8 ч. над нормата — правило 2 (махане на цели дни) и тук.
check('12б (16.12): договор 4 ч. — цел 20 × 4 = 80, по график 23 × 4 = 92 (вкл. 12 ч. празник) → правило 2 маха 31, 30, 29 → 80 / 80; вътрешна цел 23 × 4 = 92 (работният не се пипа)',
  r4.target === 80 && r4.official === 80 && r4.diff === 0 && r4.reachable === true && r4.removed.join() === '29,30,31' && r4.holidayHours === 12 && r4.internal === 92 && r4.normInternal === 92 && r4.internalNorm === 92, JSON.stringify([r4.target, r4.official, r4.removed, r4.holidayHours, r4.internal, r4.internalNorm]));
check('12б: 1 ден по-малко → изравняването стига (П / ЛД нагоре до 10,5 ч.) → без обяснение',
  E.normExplain(P11, M12, HS, with1(KL, 31, ''), {}) === null && E.normExplain(P11, M12, HS, with1(KA, 31, ''), {}) === null);
var k4 = wkLetters(M12, 1, 31); k4[30] = '';
var x4 = E.normExplain(P11, M12, { hours_per_day: 4 }, k4, {});
check('12б: договор 4 ч., 1 ден по-малко → „добави“ 1, норма 20 × 4 = 80, без „ЛД под 8“', x4 && x4.dir === 'add' && x4.need === 1 && x4.target === 80 && x4.normDays === 20 && x4.days === 19 && x4.flexFloor.length === 0, JSON.stringify(x4));

/* ── 12в. Празнични смени по дата (01.12.2026, setup.day_codes): А1 24.12 7 ч., А2 25.12 7 ч., А3 31.12 6 ч.
   11.12.2026 (правило 1): не се съкращават — изравняването не ги пипа (moves → []); правило 2 ги маха цели, първи.
   Временните решения на Тенчо до отговор от ТРЗ: часовете на 24 / 25.12 — в нормата; нормата на 31.12 — 8 ч.;
   договор под 8 ч. — своят код; ЛД на 24.12 → А1. */
var SA = JSON.parse(JSON.stringify(S11));
SA.codes = SA.codes.concat([{ code: 'А1', hours: 7, kind: 'work', start_time: '08:00:00', end_time: '16:00:00' },
  { code: 'А2', hours: 7, kind: 'work', start_time: '09:00:00', end_time: '17:00:00' }, { code: 'А3', hours: 6, kind: 'work', start_time: '08:00:00', end_time: '15:00:00' }]);
SA.day_codes = [{ day: '2026-12-24', code: 'А1' }, { day: '2026-12-25', code: 'А2' }, { day: '2026-12-31', code: 'А3' }, { day: '2026-12-30', code: 'НЯМА' }];
var PA = E.prepare(SA);
check('12в: непознат код в day_codes (НЯМА на 30.12) се пропуска', JSON.stringify(PA.dayCodes) === JSON.stringify({ '2026-12-24': 'А1', '2026-12-25': 'А2', '2026-12-31': 'А3' }), JSON.stringify(PA.dayCodes));
check('12в: превод — ЛД / ЗД / П / В / М на 24.12 → А1; К, О, свободни часове — както досега; друга дата — по сезона',
  ['ЛД', 'ЗД', 'П', 'В', 'М'].every(function (l) { return E.translate(PA, l, 4, 8, '2026-12-24') === 'А1'; }) &&
  E.translate(PA, 'К', 4, 8, '2026-12-24') === 'К' && E.translate(PA, 'О', 4, 8, '2026-12-24') === 'О' && E.translate(PA, '5', 4, 8, '2026-12-24') === '' &&
  E.translate(PA, 'П', 3, 8, '2026-12-23') === 'Д1/З' && E.translate(PA, 'П', 4, 8) === 'Д1/З');
check('12в: договор 4 ч. на 24.12 — своят код, не А1', E.translate(PA, 'П', 4, 4, '2026-12-24') === E.translate(PA, 'П', 4, 4));
check('12в: без day_codes в setup — нищо не се сменя (P11)', E.translate(P11, 'П', 4, 8, '2026-12-24') === 'Д1/З');
var rL = E.computeRow(PA, M12, HS, KL, {}), rA = E.computeRow(PA, M12, HS, KA, {});
/* 11.12.2026 (правило 1, отменя 10.12): празничната смяна на датата си НЕ се сваля — moves() не дава ходове за нея.
   E.dayCodeMoves остава (по-късите смени в рамката — само за справка), но изравняването не я вика. */
check('12в (11.12): празничната смяна на датата си — без ходове (не се съкращава); dayCodeMoves остава само за справка',
  E.moves(PA, 'А1', 4, '2026-12-24').length === 0 && E.moves(PA, 'А2', 5, '2026-12-25').length === 0 && E.moves(PA, 'А3', 4, '2026-12-31').length === 0 &&
  JSON.stringify(E.dayCodeMoves(PA, 'А1')) === '[[-1,"Д8"],[-3,"Д5/1"]]',
  JSON.stringify([E.moves(PA, 'А1', 4, '2026-12-24'), E.moves(PA, 'А3', 4, '2026-12-31')]));
/* Ред 1 (само П, 20 дни: А2 7 + А3 6 + 18 × 8 = 157): +3 не се стъпва (П нагоре — само +2 / +2,5), а А3 вече не слиза
   до Д5/1 (правило 1). До 15.12.2026 — −3, недостижимо. Правило 3 (решение на Тенчо 15.12.2026): точно няма → най-близкото
   под нормата до 1 ч. — +2,5 (2.12 П → Д5/З) → 159,5, приет (под_толеранс 0,5); 159 (+2) — не, 159,5 е по-близо. */
check('12в (15.12, правило 3): ред 1 (само П, 20 дни: А2 7 + А3 6 + 18 × 8 = 157) → 159,5 (не 159), приет; А2 и А3 остават цели; 7 ч. празник',
  rL.codes[24] === 'А2' && rL.codes[30] === 'А3' && rL.diff === -0.5 && rL.under_tol === 0.5 && rL.reachable === true && rL.official === 159.5 && rL.holidayHours === 7 &&
  rL.changed.length === 1 && rL.changed[0].day === 2 && rL.changed[0].to === 'Д5/З' && !rL.removed.length,
  rL.codes.join(' ') + ' ' + rL.diff);
check('12в (23.12.2026): ред 2 — над нормата с 7 ч.: три Д5/З → Д3/З (12, 19, 26.12) → 159,5; А1 на 24.12 остава цял, нищо не се маха',
  rA.codes[23] === 'А1' && !rA.removed.length && rA.official === 159.5 && rA.under_tol === 0.5 && rA.changed.map(function (c) { return c.day + c.to; }).join() === '12Д3/З,19Д3/З,26Д3/З', JSON.stringify(rA.changed));
rA = E.computeRow(PA, M12, HS, KA, {}, null, null, { oldTrz: true });
check('12в (11.12, старото правило — oldTrz): ред 2 (П + ЛД) — 24.12 А1, 25.12 П → А2, … над нормата → правило 2 маха 24.12 (А1, празничният код първи); 160, празник 2 дни (26.12 ЛД 10,5 + 28.12 П 8)',
  rA.codes[23] === '' && rA.removed.join() === '24' && rA.diff === 0 && rA.official === 160 && rA.holidayDays === 2 && rA.holidayHours === 18.5,
  JSON.stringify([rA.diff, rA.holidayDays, rA.holidayHours, rA.changed]));
check('12в: вътрешните часове на празничния ден — по буквата, не по А2 / А3 (09.12.2026): ред 1 — 20 П = 160', rL.internal === 160, rL.internal);
var rL17 = E.computeRow(PA, M12, HS, with1(with1(with1(KL, 29, ''), 30, ''), 31, ''), {});
check('12в В: вътрешно, без изход (17 дни) — 25.12 се брои по договора (П 8), не А2 (7): 17 × 8 = 136 → −48', rL17.intHours === 136 && rL17.intDiff === -48 && rL17.codes[24] === 'А2', JSON.stringify([rL17.intHours, rL17.intDiff]));
check('12в В: работният график — празниците като обикновени дни (П на 25.12 = 8, не А2 7), без изравняване: 160 срещу 23 × 8 = 184 → −24', rL.intHours === 160 && rL.intTarget === 184 && rL.intDiff === -24, JSON.stringify([rL.intHours, rL.intTarget, rL.intDiff]));
check('12б В: договор 4 ч., само П — работният график по кода на договора: 23 × 4 = 92 срещу 92 → 0', r4.intHours === 92 && r4.intTarget === 92 && r4.intDiff === 0, JSON.stringify([r4.intHours, r4.intTarget, r4.intDiff]));
check('12в: без „смяна на празник“ на 25.12 (А2), с — на 26.12 при ЛД (Стоянова)', !rL.warnings.some(function (w) { return w.type === 'holiday'; }) &&
  rA.warnings.some(function (w) { return w.type === 'holiday' && w.day === 26; }) && !rA.warnings.some(function (w) { return w.type === 'holiday' && w.day === 24; }), JSON.stringify(rA.warnings));
var ldOn24 = with1(KL, 24, 'ЛД');
check('12в: ЛД на 24.12 → А1 (решение 01.12.2026; преди изравняването)', E.computeRow(PA, M12, HS, ldOn24, {}).before[23] === 'А1');
var lk24 = {}; lk24['24'] = 'Д1/З';
check('12в: заключен ден (🔒 Д1/З на 24.12) остава заключеният код', E.computeRow(PA, M12, HS, with1(KL, 24, 'П'), lk24).codes[23] === 'Д1/З');
// 11.12.2026: П на 24.12 → 21 дни, А1 7 + А2 7 + А3 6 + 18 × 8 = 164 → над с 4; П не слиза под 8, А1 / А2 не се съкращават
// (правило 1) → правило 2: маха 24.12 (157, +3 не става), после 25.12 (150) → изравняването +10 = 4 × Д5/З; 160, празник 0.
var rL24 = E.computeRow(PA, M12, HS, with1(KL, 24, 'П'), {});
check('12в (11.12): А1 / А2 не се свалят — правило 2 маха 24 и 25.12 (по дата), после 4 × Д5/З; 160, празник 0',
  rL24.changed.map(function (c) { return c.day + ':' + c.from + '>' + c.to; }).join() === '2:Д1/З>Д5/З,3:Д1/З>Д5/З,4:Д1/З>Д5/З,7:Д1/З>Д5/З,24:А1>,25:А2>' &&
  rL24.removed.join() === '24,25' && rL24.official === 160 && rL24.diff === 0 && rL24.holidayHours === 0 && rL24.codes[30] === 'А3',
  JSON.stringify(rL24.changed));
check('12в (10.12): заключена празнична смяна (🔒 А1 на 24.12) не се мести', (function () { var x = E.computeRow(PA, M12, HS, with1(KL, 24, 'П'), { 24: 'А1' }); return x.codes[23] === 'А1' && !x.changed.some(function (c) { return c.day === 24; }); })());
// Присъствената: „П“ по график на 31.12 (А3, 6 ч.) и промяна „П“ на 30.12 → Д1/З 8 ч.
var cA3 = rL.codes.slice(); cA3[30] = 'А3';
var pr = E.presence(SA, '2026-12', [{ staff_id: 'q', hours_per_day: 8, codes: cA3, norm: 160 }], [{ staff_id: 'q', day: 30, actual: 'П' }]).rows[0];
check('12в: присъствената — промяна „П“ на 30.12 → Д1/З 8 ч.; А3 по график на 31.12 → 6 ч.', pr.cells[29].v === 8 && pr.cells[30].v === 6 && pr.cells[30].code === 'А3', pr.cells[29].v + ' ' + pr.cells[30].v);
var prL = E.presence(SA, '2026-12', [{ staff_id: 'q', hours_per_day: 8, codes: rL.codes, norm: 160 }], []).rows[0];
check('12в (15.12): присъствената по график = графика — 159,5 ч. (вкл. 7 пр.; правило 3), 31.12 А3 6 ч. (не се съкращава), разлика −0,5', prL.hours === 159.5 && prL.holHours === 7 && prL.cells[30].v === 6 && prL.realDiff === -0.5 && prL.total === 159.5,
  JSON.stringify([prL.hours, prL.holHours, prL.realDiff]));
var pr2 = E.presence(SA, '2026-12', [{ staff_id: 'q', hours_per_day: 8, codes: rL.codes, norm: 160 }], [{ staff_id: 'q', day: 24, actual: 'ЛД' }]).rows[0];
check('12в: присъствената — промяна „ЛД“ на 24.12 → А1 (7 ч.), не Д5/З', pr2.cells[23].code === 'А1' && pr2.cells[23].v === 7, pr2.cells[23].code);
/* Т.3 В — присъствената и сигналите: работата на празник е отделно; законовата разлика (отчетът по хора) — без нея;
   вътрешната (сигналите в „Днес“ / „Промени“) — срещу norm_internal от снимката; стара снимка без него — законовата. */
/* Присъствената върви по официалния план (снимката). Тук планът е редът „само П“ БЕЗ правило 2 (делниците 🔒 — 184, както
   до 11.12.2026), за да остане проверено смятането ѝ; с правило 2 — отделно, долу (махнатите дни са почивка в плана). */
var cP = E.computeRow(P11, M12, HS, allP, lkWd).codes, srP = { staff_id: 'q', hours_per_day: 8, codes: cP, norm: 160, norm_internal: 184 };
var pP = E.presence(S11, '2026-12', [srP], []).rows[0];
check('12в (10.12): присъствената, план П всеки делник (184) — от тях 24 ч. на празник (3 дни); законово +24 (празничните са в нормата), вътрешно 0', pP.hours === 184 && pP.holHours === 24 && pP.holDays === 3 && pP.realDiff === 24 && pP.intDiff === 0,
  JSON.stringify([pP.hours, pP.holHours, pP.holDays, pP.realDiff, pP.intDiff]));
var pR2 = E.presence(S11, '2026-12', [{ staff_id: 'q', hours_per_day: 8, codes: rP.codes, norm: 160, norm_internal: 184 }], []).rows[0];
check('12в (11.12): присъствената по плана след правило 2 (29–31.12 махнати) — 160, законово 0; махнатите дни — без часове',
  pR2.hours === 160 && pR2.realDiff === 0 && !pR2.cells[28].v && !pR2.cells[28].code && !pR2.cells[30].v && pR2.cells[27].v === 8, JSON.stringify([pR2.hours, pR2.realDiff, pR2.cells[28], pR2.cells[30]]));
var pO = E.presence(S11, '2026-12', [srP], [{ staff_id: 'q', day: 24, actual: 'О' }]).rows[0];
check('12в (10.12): отпуск на 24.12 по промяна — О на празник без часове: общо 176 (не 184), законово +16, вътрешно 0 (184 − 8)', pO.hours === 176 && pO.holHours === 16 && pO.total === 176 && pO.realDiff === 16 && pO.intDiff === 0, JSON.stringify([pO.hours, pO.holHours, pO.total, pO.realDiff, pO.intDiff]));
var pX = E.presence(S11, '2026-12', [srP], [{ staff_id: 'q', day: 24, actual: '' }]).rows[0];
var sX = E.changeSignals(S11, '2026-12', [srP], [{ staff_id: 'q', day: 24, actual: '' }]);
check('12в (10.12): не е дошъл на 24.12 (без отсъствие) — законово +16, вътрешно −8; сигналът — вътрешният (−8)', pX.realDiff === 16 && pX.intDiff === -8 && sX.q.diff === -8, JSON.stringify([pX.realDiff, pX.intDiff, sX.q.diff]));
var pOld = E.presence(S11, '2026-12', [{ staff_id: 'q', hours_per_day: 8, codes: cP, norm: 160 }], [{ staff_id: 'q', day: 24, actual: '' }]).rows[0];
check('12в: стара снимка без norm_internal — вътрешната = законовата', pOld.intDiff === pOld.realDiff && pOld.realDiff === 16, JSON.stringify([pOld.realDiff, pOld.intDiff]));
/* „общо ч. вкл. О/Б/Н“ (10.12.2026): О / Б / Н с часове само в обикновен делник — не в събота / неделя / празник. */
var cO = rL.codes.slice(); cO[4] = 'О'; cO[5] = 'О'; cO[23] = 'О'; cO[1] = 'О';   // 05.12 сб, 06.12 нд, 24.12 празник, 02.12 ср
var tO = E.officialTotals(PA, M12, cO, 8);
check('12в (10.12): officialTotals — 4 × О (сб, нд, 24.12, ср): дни О 4, с часове само сряда → absReg 1, total = часове + 8',
  tO.o === 4 && tO.absReg === 1 && tO.total === tO.hours + 8, JSON.stringify(tO));
var pO2 = E.presence(SA, '2026-12', [{ staff_id: 'q', hours_per_day: 8, codes: cO, norm: 160 }], []).rows[0];
check('12в (10.12): присъствената — същото число: общо = часове + 8 × 1, О = 4', pO2['О'] === 4 && pO2.total === pO2.hours + 8 && pO2.total === tO.total && pO2.hours === tO.hours, JSON.stringify([pO2['О'], pO2.hours, pO2.total, tO.total]));
var pN = E.presence(S11, '2026-11', [{ staff_id: 'q', hours_per_day: 8, codes: E.computeRow(P11, M11, HS, M11.dow.map(function (w) { return w <= 5 ? 'П' : ''; }), {}).codes, norm: 168, norm_internal: 168 }], [{ staff_id: 'q', day: 3, actual: '' }]).rows[0];
check('12в В: ноември (без празници) — вътрешна = законова, празник 0', pN.holHours === 0 && pN.intDiff === pN.realDiff && pN.realDiff === -8, JSON.stringify([pN.holHours, pN.realDiff, pN.intDiff]));
// Подсказка: „добави“ на 31.12 → обхват 6 ч. (А3), не 8–10,5.
check('12в (11.12): обхват на П на 31.12 — А3 6 ч., не се съкращава → [6, 6]', JSON.stringify(E.letterRange(PA, 'П', 4, 8, '2026-12-31')) === '[6,6]', JSON.stringify(E.letterRange(PA, 'П', 4, 8, '2026-12-31')));
// Назначен на 30.12, П на 30.12 → норма 16, по график 8. Единственият свободен ден е 31.12: „добави П“ там →
// А3 6 ч. + изравняване на 30.12 (+2) = 16. Обхватът в подсказката трябва да е 6 ч. (датата стига до letterRange).
var h31 = E.normHint(PA, M12, { hours_per_day: 8, hired_on: '2026-12-30' }, with1(new Array(31).fill(''), 30, 'П'), {});
check('12в (11.12): подсказка „добави П“ на 31.12 — обхват 6 ч. (А3, цяла), не 8–10,5', h31 && h31.kind === 'add' && h31.days.join() === '31' && JSON.stringify(h31.range) === '[6,6]', JSON.stringify(h31));

/* ── 12г. Майчинство (т.3, решение на Тенчо 02.12.2026) ─────────────────────────────
   staff.maternity_from – maternity_to (вкл.; без „до“ — без край): код „Майч“, извън нормата и
   изравняването; буква в такъв ден — предупреждение „maternity“ (спира „Подай“); присъствената — „М“.
   Ноември 2026: 2–6 и 9–13 са 10 делника преди 16-и. */
check('12г: inMaternity — границите включително, без край, без период',
  E.inMaternity({ maternity_from: '2026-11-10', maternity_to: '2026-11-20' }, '2026-11-10') && E.inMaternity({ maternity_from: '2026-11-10', maternity_to: '2026-11-20' }, '2026-11-20') &&
  !E.inMaternity({ maternity_from: '2026-11-10', maternity_to: '2026-11-20' }, '2026-11-09') && !E.inMaternity({ maternity_from: '2026-11-10', maternity_to: '2026-11-20' }, '2026-11-21') &&
  E.inMaternity({ maternity_from: '2026-11-10', maternity_to: null }, '2027-06-01') && !E.inMaternity({}, '2026-11-15') && !E.inMaternity({ maternity_to: '2026-11-20' }, '2026-11-15'));
var mFull = E.computeRow(P11, M11, { hours_per_day: 8, maternity_from: '2026-10-01' }, [], {});
// 11.12.2026: „Майч“ само в делник (вкл. делничен празник); събота / неделя — празно.
check('12г: целият месец — „Майч“ в делниците, празно в събота / неделя, норма 0, цел 0, разлика 0, 0 човекодни',
  mFull.codes.every(function (c, i) { return c === (M11.dow[i] <= 5 ? 'Майч' : ''); }) && mFull.norm === 0 && mFull.target === 0 && mFull.diff === 0 && mFull.manDays === 0 && mFull.internal === 0, JSON.stringify([mFull.norm, mFull.target, mFull.diff]));
var mHalfL = L30(onDays(2, 13, 'П')); [7, 8].forEach(function (d) { mHalfL[d - 1] = ''; });
var mHalf = E.computeRow(P11, M11, { hours_per_day: 8, maternity_from: '2026-11-16', maternity_to: '2026-11-30' }, mHalfL, {});
check('12г: от 16-и — норма 10 делника × 8 = 80, 10 × П → на нормата; 16–30 „Майч“ в делниците, събота / неделя празни',
  mHalf.norm === 80 && mHalf.target === 80 && mHalf.diff === 0 && mHalf.codes.slice(15).every(function (c, j) { return c === (M11.dow[15 + j] <= 5 ? 'Майч' : ''); }) && mHalf.codes[1] === 'Д1/З', JSON.stringify([mHalf.norm, mHalf.target, mHalf.diff]));
var mBad = E.computeRow(P11, M11, { hours_per_day: 8, maternity_from: '2026-11-16' }, (function () { var a = mHalfL.slice(); a[16] = 'П'; return a; })(), {});
check('12г: П в ден на майчинство (17.11) — предупреждение „maternity“, кодът остава „Майч“, часовете не се броят',
  mBad.codes[16] === 'Майч' && mBad.warnings.some(function (w) { return w.type === 'maternity' && w.day === 17; }) && mBad.official === 80 && mBad.internal === 80, JSON.stringify(mBad.warnings));
var lkM = {}; lkM['20'] = 'Д1/З';
check('12г: заключен код в ден на майчинство — майчинството бие', E.computeRow(P11, M11, { hours_per_day: 8, maternity_from: '2026-11-16' }, mHalfL, lkM).codes[19] === 'Майч');
// 6 × П = 48 срещу 80 — изравняването (П до 10,5) не стига; свободните делници са 10–13 и 16–30, но 16–30 са майчинство.
var mHint = E.normHint(P11, M11, { hours_per_day: 8, maternity_from: '2026-11-16' }, (function () { var a = mHalfL.slice(); [9, 10, 11, 12].forEach(function (i) { a[i] = ''; }); return a; })(), {});
check('12г: подсказка „добави П“ — само в свободни дни ПРЕДИ майчинството (10–13.11), не в 16–30', mHint && mHint.kind === 'add' && mHint.days.length > 0 && mHint.days.every(function (d) { return d >= 10 && d <= 13; }), JSON.stringify(mHint));
// Майчинство до 15.11: свободните делници ПРЕДИ него (2–13) не са свободни — иначе те са първите кандидати
// (делниците първо, по реда) и прозорецът от 8 опита се изчерпва в тях → без подсказка. 8 × П (16–25) = 64 срещу 88.
var mEarlyL = new Array(30).fill(''); [16, 17, 18, 19, 20, 23, 24, 25].forEach(function (d) { mEarlyL[d - 1] = 'П'; });
var mEarly = E.normHint(P11, M11, { hours_per_day: 8, maternity_from: '2026-10-01', maternity_to: '2026-11-15' }, mEarlyL, {});
check('12г: майчинство до 15.11 — подсказката предлага дни СЛЕД него (26, 27, 30.11)', mEarly && mEarly.kind === 'add' && mEarly.days.every(function (d) { return d >= 26; }), JSON.stringify(mEarly));
var mUp = E.computeRow(P11, M11, { hours_per_day: 8, maternity_from: '2026-11-16' }, (function () { var a = mHalfL.slice(); a[12] = ''; return a; })(), {});
check('12г: изравняването не пипа дните на майчинство', !mUp.changed.some(function (c) { return c.day >= 16; }), JSON.stringify(mUp.changed));
var mPr = E.presence(S11, '2026-11', [{ staff_id: 'm', hours_per_day: 8, codes: mHalf.codes, norm: 80 }], []).rows[0];
check('12г: присъствената — „Майч“ → „М“ (11 делника от 16 до 30.11), 80 ч., реално спрямо нормата 0', mPr.cells[16].v === 'М' && mPr.cells[20].v === '' && mPr['М'] === 11 && mPr.hours === 80 && mPr.realDiff === 0, JSON.stringify([mPr['М'], mPr.hours, mPr.realDiff]));
var mPr2 = E.presence(S11, '2026-11', [{ staff_id: 'm', hours_per_day: 8, codes: mHalf.codes, norm: 80 }], [{ staff_id: 'm', day: 20, actual: 'Б' }]).rows[0];
check('12г: присъствената — промяна в ден на майчинство (Б на 20.11) бие „М“', mPr2.cells[19].v === 'Б' && mPr2['М'] === 10, JSON.stringify([mPr2.cells[19].v, mPr2['М']]));
var mMonth = E.computeMonth(S11, '2026-11', [{ staff: { id: 'mm', hours_per_day: 8, maternity_from: '2026-09-01' }, letters: [], locked: {} }]);
check('12г: computeMonth — целият месец в майчинство не е „извън нормата“', mMonth.totals.offNorm === 0 && mMonth.rows.length === 1);
/* ── 12м. Майчинство само в делник + най-отдолу (11.12.2026, сесия grafik-drebni-1112) ─────────────
   Декември 2026: 24 (чт), 25 (пт) и 28 (пн, ползван за 26-и) — делнични празници → „Майч“; 26 / 27 (сб / нд) и
   всички събота / неделя — празни. Периодът не се мени: нормата и „общо ч. вкл. О/Б/Н“ — същите числа. */
var MD12 = E.monthInfo('2026-12', S11.extra_days), PD12 = E.prepare(S11);
var mDec = E.computeRow(PD12, MD12, { hours_per_day: 8, maternity_from: '2026-09-01' }, [], {});
check('12м (23.12.2026): целият декември — „Майч“ в 20-те работни дни; празно в празник (24, 25, 28.12), събота и неделя',
  mDec.codes.filter(function (c) { return c === 'Майч'; }).length === 20 && mDec.codes[23] === '' && mDec.codes[24] === '' && mDec.codes[27] === '' && mDec.absOff[24] === 'Майч' &&
  mDec.codes[25] === '' && mDec.codes[26] === '' && mDec.codes[4] === '' && mDec.codes[5] === '', JSON.stringify(mDec.codes));
check('12м: целият декември — норма / цел / вътрешна цел 0, разлика 0', mDec.norm === 0 && mDec.target === 0 && mDec.intTarget === 0 && mDec.diff === 0 && mDec.intDiff === 0,
  JSON.stringify([mDec.norm, mDec.target, mDec.intTarget, mDec.diff, mDec.intDiff]));
// Майчинство от 14.12; П в 1–4 и 7–11.12 (9 делника) → нормата = 9 × 8 = 72, вкл. „общо ч. вкл. О/Б/Н“.
var mDecL = new Array(31).fill(''); [1, 2, 3, 4, 7, 8, 9, 10, 11].forEach(function (d) { mDecL[d - 1] = 'П'; });
var mDecH = E.computeRow(PD12, MD12, { hours_per_day: 8, maternity_from: '2026-12-14' }, mDecL, {});
var mDecT = E.officialTotals(PD12, MD12, mDecH.codes, 8);
check('12м: от 14.12 — норма 72, цел 72, вътрешна цел 72, общо вкл. О/Б/Н 72, разлика 0 (събота / неделя не пипат числата)',
  mDecH.norm === 72 && mDecH.target === 72 && mDecH.intTarget === 72 && mDecT.total === 72 && mDecH.diff === 0 && mDecH.codes[18] === '' && mDecH.codes[17] === 'Майч',
  JSON.stringify([mDecH.norm, mDecH.target, mDecH.intTarget, mDecT.total, mDecH.diff]));
var mDecBad = E.computeRow(PD12, MD12, { hours_per_day: 8, maternity_from: '2026-12-14' }, (function () { var a = mDecL.slice(); a[18] = 'П'; return a; })(), {});
check('12м: буква в събота в периода (19.12) — пак предупреждение „maternity“, кодът празен', mDecBad.codes[18] === '' &&
  mDecBad.warnings.some(function (w) { return w.type === 'maternity' && w.day === 19; }) && mDecBad.official === 72, JSON.stringify(mDecBad.warnings));
// Снимка, подадена преди правилото („Майч“ всеки ден) — присъствената пак е без „М“ в събота / неделя.
var mOld = E.presence(S11, '2026-12', [{ staff_id: 'o', hours_per_day: 8, codes: new Array(31).fill('Майч'), norm: 0 }], []).rows[0];
check('12м: присъствената от стара снимка — „М“ само в 23-те делника', mOld['М'] === 23 && mOld.cells[4].v === '' && mOld.cells[23].v === 'М' && mOld.total === 0,
  JSON.stringify([mOld['М'], mOld.cells[4].v, mOld.total]));
check('12м: maternityShown — „Майч“ в събота / неделя → празно, другото не се пипа',
  JSON.stringify(E.maternityShown(MD12, ['Майч', 'Д1/З', 'Майч', 'Майч', 'Майч', 'Майч'])) === JSON.stringify(['Майч', 'Д1/З', 'Майч', 'Майч', '', '']));
check('12м: maternityWhole — целият месец / назначен в периода / до 31.12 / напуснал в периода — да; част от месеца / без период — не',
  E.maternityWhole(MD12, { maternity_from: '2026-09-01' }) && E.maternityWhole(MD12, { hired_on: '2026-12-10', maternity_from: '2026-12-10' }) &&
  E.maternityWhole(MD12, { maternity_from: '2026-11-01', maternity_to: '2026-12-31' }) && !E.maternityWhole(MD12, { maternity_from: '2026-12-14' }) &&
  !E.maternityWhole(MD12, { maternity_from: '2026-09-01', maternity_to: '2026-12-30' }) && !E.maternityWhole(MD12, {}) &&
  E.maternityWhole(MD12, { left_on: '2026-12-10', maternity_from: '2026-12-01' }));
check('12м: maternityCodesOnly — само „Майч“ и празни (поне едно „Майч“)', E.maternityCodesOnly(['Майч', '', 'Майч']) && !E.maternityCodesOnly(['Майч', 'Д1/З']) && !E.maternityCodesOnly(['', '']));
check('12м: maternityLast — стабилно: останалите в реда си, после майчинството в реда си',
  JSON.stringify(E.maternityLast([1, 2, 3, 4, 5], function (x) { return x === 2 || x === 4; })) === JSON.stringify([1, 3, 5, 2, 4]));

// ── Етап В (24.11.2026): отпуските по фирмената политика ────────────────────
console.log('\n=== В. Отпуски: лято (поредни / общо), първите 6 месеца ===');
var LP = E.leavePolicy(null);
check('В: настройката по подразбиране — май–август, 5 поредни, 7 общо, 6 месеца', JSON.stringify(LP) === JSON.stringify({ summer_months: [5, 6, 7, 8], max_consecutive: 5, max_total: 7, probation_months: 6 }), JSON.stringify(LP));
check('В: настройката от app_settings бие подразбирането; боклук → подразбирането',
  JSON.stringify(E.leavePolicy({ summer_months: [6, 7], max_consecutive: 3, max_total: 10, probation_months: 4 })) === JSON.stringify({ summer_months: [6, 7], max_consecutive: 3, max_total: 10, probation_months: 4 }) &&
  JSON.stringify(E.leavePolicy({ summer_months: [], max_consecutive: 'x', max_total: -1, probation_months: 2.5 })) === JSON.stringify(LP) &&
  JSON.stringify(E.leavePolicy({ max_total: 0 })) === JSON.stringify({ summer_months: [5, 6, 7, 8], max_consecutive: 5, max_total: 0, probation_months: 6 }));
check('В: addMonths — 31.08 + 6 → 28.02 / 29.02 (високосна), 15.05 + 6 → 15.11', E.addMonths('2026-08-31', 6) === '2027-02-28' && E.addMonths('2027-08-31', 6) === '2028-02-29' && E.addMonths('2026-05-15', 6) === '2026-11-15' && E.addMonths('2026-11-30', 3) === '2027-02-28');
var MJ = E.monthInfo('2026-06', []), MN = E.monthInfo('2026-11', []);   // юни 2026: 1.06 е понеделник
var Lw = function (days, map) { var a = new Array(days).fill(''); Object.keys(map).forEach(function (d) { a[+d - 1] = map[d]; }); return a; };
var lv = function (M, L, before, staff, pol) { return E.leaveWarnings(pol || LP, M, staff || {}, L, before || []); };
// Като истински график: в делниците без О — П (работна смяна), иначе празните дни не прекъсват серията.
var Lp = function (ym, map) { var mi = E.monthInfo(ym, []), a = mi.dow.map(function (w) { return w <= 5 ? 'П' : ''; }); Object.keys(map).forEach(function (d) { a[+d - 1] = map[d]; }); return a; };
var ty = function (ws) { return ws.map(function (w) { return w.type; }).join(); };
check('В: (предпоставка) 1.06.2026 е понеделник, 6–7.06 — събота / неделя', MJ.dow[0] === 1 && MJ.dow[5] === 6 && MJ.dow[6] === 7);
check('В: юни, 5 поредни О (пон–пет) — точно на лимита, без предупреждение', lv(MJ, Lw(30, { 1: 'О', 2: 'О', 3: 'О', 4: 'О', 5: 'О' })).length === 0);
var w6 = lv(MJ, Lw(30, { 1: 'О', 2: 'О', 3: 'О', 4: 'О', 5: 'О', 6: 'О' }));
check('В: 6 поредни О → leave_series „6 поредни дни О (01.06–06.06) — позволени 5“, дните 1–6', ty(w6) === 'leave_series' && w6[0].text === '6 поредни дни О (01.06–06.06) — позволени 5' && w6[0].days.join() === '1,2,3,4,5,6' && w6[0].day === 1, JSON.stringify(w6));
var wWe = lv(MJ, Lw(30, { 1: 'О', 2: 'О', 3: 'О', 4: 'О', 5: 'О', 8: 'О' }));
check('В: почивните дни между О НЕ прекъсват (пон–пет + следващия пон = 6)', ty(wWe) === 'leave_series' && /^6 поредни дни О \(01\.06–08\.06\)/.test(wWe[0].text), JSON.stringify(wWe));
check('В: работна смяна прекъсва (О×3, П, О×3)', lv(MJ, Lw(30, { 1: 'О', 2: 'О', 3: 'О', 4: 'П', 5: 'О', 8: 'О', 9: 'О' })).length === 0);
check('В: т.3 — нова работна буква (ДЛ/1, от „Смени и букви“) прекъсва (О×3, ДЛ/1, О×3)', lv(MJ, Lw(30, { 1: 'О', 2: 'О', 3: 'О', 4: 'ДЛ/1', 5: 'О', 8: 'О', 9: 'О' })).length === 0);
check('В: свободни часове прекъсват (О×3, „6“, О×3)', lv(MJ, Lw(30, { 1: 'О', 2: 'О', 3: 'О', 4: '6', 5: 'О', 8: 'О', 9: 'О' })).length === 0);
check('В: Б не прекъсва и не се брои (О О Б О О О О → 6 О)', /^6 поредни дни О/.test((lv(MJ, Lw(30, { 1: 'О', 2: 'О', 3: 'Б', 4: 'О', 5: 'О', 8: 'О', 9: 'О' }))[0] || {}).text || ''));
var May = Lw(31, { 28: 'О', 29: 'О', 30: 'О', 31: 'О' });
var wX = lv(MJ, Lw(30, { 1: 'О', 2: 'О' }), [{ ym: '2026-05', letters: May }]);
check('В: серия през границата 28.05–02.06 (4 + 2) → 6; оцветяват се само дните на юни', ty(wX) === 'leave_series' && /^6 поредни дни О \(28\.05–02\.06\)/.test(wX[0].text) && wX[0].days.join() === '1,2', JSON.stringify(wX));
check('В: серия само в май (6 О) не се показва в юни', lv(MJ, Lw(30, { 15: 'О' }), [{ ym: '2026-05', letters: Lp('2026-05', { 4: 'О', 5: 'О', 6: 'О', 7: 'О', 8: 'О', 11: 'О' }) }]).filter(function (w) { return w.type === 'leave_series'; }).length === 0);
// Общо за лятото: 5 в май (на отделни дни) + 2 в юни = 7 — на лимита; трети в юни → 8.
var May5 = Lp('2026-05', { 4: 'О', 11: 'О', 18: 'О', 25: 'О', 27: 'О' });
check('В: общо 7 (5 в май + 2 в юни) — на лимита, без предупреждение', lv(MJ, Lp('2026-06', { 10: 'О', 17: 'О' }), [{ ym: '2026-05', letters: May5 }]).length === 0);
var wT = lv(MJ, Lp('2026-06', { 10: 'О', 17: 'О', 24: 'О' }), [{ ym: '2026-05', letters: May5 }]);
check('В: общо 8 → leave_total, „над лимита: 24.06“, оцветен само 24-ти', ty(wT) === 'leave_total' && wT[0].text === 'О общо за лятото: 8 дни (позволени 7) — над лимита: 24.06' && wT[0].days.join() === '24', JSON.stringify(wT));
check('В: О в събота / неделя също се брои (всяко О = 1 ден)', lv(MJ, Lw(30, { 6: 'О', 7: 'О', 13: 'О' }), [{ ym: '2026-05', letters: May5 }]).some(function (w) { return w.type === 'leave_total' && w.days.join() === '13'; }));
check('В: месеци от друга година, извън лятото и от бъдещето — не се броят',
  lv(MJ, Lw(30, { 10: 'О', 17: 'О', 24: 'О' }), [{ ym: '2025-05', letters: May5 }, { ym: '2026-04', letters: Lw(30, { 1: 'О', 2: 'О', 3: 'О', 6: 'О', 7: 'О' }) }, { ym: '2026-07', letters: Lw(31, { 1: 'О', 2: 'О', 3: 'О', 6: 'О', 7: 'О' }) }]).length === 0);
check('В: ноември — правилата за лятото не важат (10 поредни О — нищо)', lv(MN, Lw(30, { 2: 'О', 3: 'О', 4: 'О', 5: 'О', 6: 'О', 9: 'О', 10: 'О', 11: 'О', 12: 'О', 13: 'О' })).length === 0);
// Първите 6 месеца: назначен 15.05.2026 → до 14.11 включително.
var wP = lv(MN, Lw(30, { 13: 'О', 14: 'О', 16: 'О' }), [], { hired_on: '2026-05-15' });
check('В: първите 6 месеца (назначен 15.05) — О на 13 и 14.11 да, 16.11 не; текстът „до 14.11“', ty(wP) === 'leave_probation' && wP[0].days.join() === '13,14' && wP[0].text === 'О в първите 6 месеца от назначаването (до 14.11): 13.11, 14.11', JSON.stringify(wP));
check('В: назначен преди повече от 6 месеца / без дата — нищо', lv(MN, Lw(30, { 13: 'О' }), [], { hired_on: '2026-05-13' }).length === 0 && lv(MN, Lw(30, { 13: 'О' }), [], {}).length === 0);
var wAll = lv(MJ, Lw(30, { 1: 'О', 2: 'О', 3: 'О', 4: 'О', 5: 'О', 8: 'О' }), [{ ym: '2026-05', letters: Lw(31, { 4: 'О', 11: 'О' }) }], { hired_on: '2026-03-01' });
check('В: трите наведнъж — подредени по ден (поредни, общо, първите 6 месеца)', ty(wAll).split(',').sort().join() === 'leave_probation,leave_series,leave_total' && wAll.every(function (w, i) { return !i || wAll[i - 1].day <= w.day; }), ty(wAll));
check('В: настройка с 3 поредни → 4 О е над лимита', ty(lv(MJ, Lw(30, { 1: 'О', 2: 'О', 3: 'О', 4: 'О' }), [], {}, E.leavePolicy({ max_consecutive: 3 }))) === 'leave_series');
check('В: без нито едно О в месеца — нищо (и без да чете предишните)', lv(MJ, Lw(30, { 1: 'П' }), [{ ym: '2026-05', letters: Lw(31, { 1: 'О', 4: 'О', 5: 'О', 6: 'О', 7: 'О', 8: 'О', 11: 'О', 12: 'О' }) }]).length === 0);


/* ── 12д. Т.4 — буквите от „Смени и букви“ (02.12.2026): NULL = константите; стойност — от реда ── */
(function () {
  // Настройка като grafik-api за магазин: общите редове, магазинният — на мястото на общия (letterRows).
  function withRows(mod) {
    var S = clone(S11);
    S.letter_map = S.letter_map.filter(function (r) { return !mod.some(function (m) { return m.letter === r.letter && m.day_kind === r.day_kind && (m.hours_per_day || null) === (r.hours_per_day || null); }); }).concat(mod);
    return S;
  }
  var P0 = E.prepare(S11);
  check('т.4: заварената настройка — непроменени стъпала (З1: Д5/З и Д4/З), подсказката и думите', P0.full === 'Д5/З' && P0.mid === 'Д4/З' && P0.extra.length === 0 && P0.fullFlex === true &&
    P0.hint.join() === E.HINT_LETTERS.join() && Object.keys(P0.extraWork).length === 0, JSON.stringify([P0.full, P0.mid, P0.extra, P0.hint]));
  check('т.4: вътрешни часове без стойност — константите (09.12.2026: ЛД 11 / ЗД 10, в неделя 9 / П 8 / К 11 / О4 4 / О 0)', E.internalHours(P0, 'ЛД', 8, 1) === 11 && E.internalHours(P0, 'ЗД', 8, 1) === 10 && E.internalHours(P0, 'ЗД', 8, 7) === 9 &&
    E.internalHours(P0, 'ЗД/1', 8, 7) === 9 && E.internalHours(P0, 'П', 8, 1) === 8 && E.internalHours(P0, 'К', 8, 1) === 11 && E.internalHours(P0, 'О4', 8, 1) === 4 && E.internalHours(P0, 'О', 8, 1) === 0 && E.internalHours(P0, '7', 8, 1) === 7);

  // Станислава (Враца …): ЗД = Д5/З, 10,5 ч., 08:00–19:30.
  var SV = withRows([{ letter: 'ЗД', day_kind: 'З1', code: 'Д5/З', hours_per_day: null, internal_hours: 10.5, internal_start: '08:00', internal_end: '19:30', store: true }]);
  var PV = E.prepare(SV);
  check('т.4 Враца: ЗД в З1 → Д5/З, вътрешни 10,5', E.translate(PV, 'ЗД', 1, 8) === 'Д5/З' && E.internalHours(PV, 'ЗД', 8, 1) === 10.5);
  check('т.4 Враца: ЗД в неделя — общият ред (Д6/1, вътрешни 9 по константата за неделя)', E.translate(PV, 'ЗД', 7, 8) === 'Д6/1' && E.internalHours(PV, 'ЗД', 8, 7) === 9);
  check('т.4 Враца: ЗД = пълната → без междинна; 8 ч. се вдига само до Д5/З', PV.mid === null && JSON.stringify(E.moves(PV, 'Д1/З', 1)) === JSON.stringify([[2.5, 'Д5/З']]), JSON.stringify(E.moves(PV, 'Д1/З', 1)));
  var rowV = E.computeRow(PV, M11, { hours_per_day: 8 }, workdayLetters('ЗД'), {});
  check('т.4 Враца: ред само ЗД — кодовете Д5/З / Д3/З (30.12: скъсеният ден е втора смяна), вътрешните по 10,5', rowV.codes.every(function (c) { return !c || c === 'Д5/З' || c === 'Д3/З'; }) &&
    rowV.internal === 10.5 * rowV.codes.filter(Boolean).length, JSON.stringify([rowV.internal, rowV.codes.filter(Boolean).length]));

  // flex: ЗД с flex = false → без междинна; нова буква с flex = true и Д4/З → стъпало.
  var PF = E.prepare(withRows([{ letter: 'ЗД', day_kind: 'З1', code: 'Д4/З', hours_per_day: null, flex: false }]));
  check('т.4 flex=false на ЗД: няма междинна (8 ч. → само пълната)', PF.mid === null && E.moves(PF, 'Д1/З', 1).length === 1);
  var SX4 = withRows([{ letter: 'ЗД', day_kind: 'З1', code: 'Д5/З', hours_per_day: null, internal_hours: 10.5 }]);
  SX4.letter_map.push({ letter: 'ДЗ', day_kind: 'З1', code: 'Д4/З', hours_per_day: null, internal_hours: 10, flex: true });
  var PX = E.prepare(SX4);
  check('т.4 flex=true на нова буква: Д4/З пак е стъпало, редът — както заварения (нагоре, Д1, надолу)',
    PX.extra.join() === 'Д4/З' && JSON.stringify(E.moves(PX, 'Д1/З', 1)) === JSON.stringify(E.moves(P0, 'Д1/З', 1)) &&
    JSON.stringify(E.moves(PX, 'Д4/З', 1)) === JSON.stringify(E.moves(P0, 'Д4/З', 1)) && JSON.stringify(E.moves(PX, 'Д5/З', 1)) === JSON.stringify(E.moves(P0, 'Д5/З', 1)),
    JSON.stringify([E.moves(PX, 'Д1/З', 1), E.moves(PX, 'Д4/З', 1), E.moves(PX, 'Д5/З', 1)]));
  check('т.4 flex=true на 8-часов код — не е стъпало', E.prepare(withRows([{ letter: 'В', day_kind: 'З1', code: 'Д3/З', hours_per_day: null, flex: true }])).extra.length === 0);
  check('т.4 flex=false на ЛД: пълната не е цел за 8 ч.', JSON.stringify(E.moves(E.prepare(withRows([{ letter: 'ЛД', day_kind: 'З1', code: 'Д5/З', hours_per_day: null, flex: false }])), 'Д1/З', 1)) === JSON.stringify([[2, 'Д4/З']]));

  // Нова буква: смяна (празник, „Подай“), празничен код, подсказка.
  var SN = clone(S11);
  SN.letter_map.push({ letter: 'ДЗ', day_kind: 'З1', code: 'Д4/З', hours_per_day: null, internal_hours: 10, in_hint: true });
  SN.letter_map.push({ letter: 'КМ', day_kind: 'З1', code: 'К', hours_per_day: null, internal_hours: 10 });
  var PN = E.prepare(SN);
  check('т.4 нова буква: работен код → смяна, командировка → смяна (trip); старите О4 / О — не', E.isWork(PN, 'ДЗ') && E.isWork(PN, 'КМ') && PN.extraWork.КМ === 'trip' && !E.isWork(PN, 'О4') && !E.isWork(PN, 'О') && !E.isWork(PN, ''));
  check('т.4 нова буква: вътрешните от реда (10), преводът — Д4/З', E.internalHours(PN, 'ДЗ', 8, 2) === 10 && E.translate(PN, 'ДЗ', 2, 8) === 'Д4/З');
  check('т.4 нова буква без часове — 0 (сървърът не допуска такава)', E.internalHours(E.prepare((function () { var S = clone(S11); S.letter_map.push({ letter: 'ЯЯ', day_kind: 'З1', code: 'Д4/З', hours_per_day: null }); return S; })()), 'ЯЯ', 8, 2) === 0);
  check('т.4 in_hint=true → в подсказката след старите', PN.hint.join() === E.HINT_LETTERS.concat(['ДЗ']).join(), PN.hint.join());
  check('т.4 in_hint=false на П → П извън подсказката', E.prepare(withRows([{ letter: 'П', day_kind: 'З1', code: 'Д1/З', hours_per_day: null, in_hint: false }])).hint.indexOf('П') < 0);
  var SD = clone(S11); SD.letter_map.push({ letter: 'ДЗ', day_kind: 'З1', code: 'Д4/З', hours_per_day: null, internal_hours: 10 });
  SD.codes = SD.codes.concat([{ code: 'А1', hours: 7, kind: 'work', start_time: '08:00', end_time: '16:00' }]); SD.day_codes = [{ day: '2026-11-10', code: 'А1' }];
  var PD = E.prepare(SD);
  check('т.4 нова работна буква на празнична дата → кодът на деня; командировка — не', E.translate(PD, 'ДЗ', 2, 8, '2026-11-10') === 'А1' && E.dayCode(PN, 'КМ', '2026-11-10', 8) === '');
  var Lh = L30({}); Lh[16] = 'ДЗ';
  var Mh = E.monthInfo('2026-11', []); Mh.holiday[16] = 'тест';
  check('т.4 нова буква на празник → предупреждение „смяна на празник“', E.computeRow(PN, Mh, { hours_per_day: 8 }, Lh, {}).warnings.some(function (w) { return w.type === 'holiday' && w.day === 17; }));

  // Затягане след мутантите (02.12.2026).
  var SS = clone(S11); SS.letter_map.push({ letter: 'ДЛ', day_kind: 'Л', code: 'Д4/Л', hours_per_day: null, internal_hours: 11, flex: true });
  check('т.4 flex=true за друг сезон (Л) — не е стъпало в З1', E.prepare(SS).extra.length === 0);
  var SH = clone(S11); SH.letter_map.push({ letter: 'ДЛ', day_kind: 'З1', code: 'Д4/Л', hours_per_day: null, internal_hours: 11, flex: true });
  var mh = E.moves(E.prepare(SH), 'Д1/З', 1).map(function (m) { return m[1]; }).join();
  check('т.4 стъпалата — по часове отгоре надолу (11 ч. преди Д5/З и Д4/З)', mh === 'Д4/Л,Д5/З,Д4/З', mh);
  var SF = clone(S11); SF.letter_map = SF.letter_map.filter(function (r) { return !(r.letter === 'ЛД' && r.day_kind === 'З1'); });
  check('т.4 без пълна смяна за сезона — без ходове (както досега, и при междинна)', E.prepare(SF).mid === 'Д4/З' && E.moves(E.prepare(SF), 'Д1/З', 1).length === 0);
  var SDk = clone(SD); SDk.letter_map.push({ letter: 'КМ', day_kind: 'З1', code: 'К', hours_per_day: null, internal_hours: 10 });
  check('т.4 нова буква с командировка на празнична дата — без празничния код', E.dayCode(E.prepare(SDk), 'КМ', '2026-11-10', 8) === '' && E.translate(E.prepare(SDk), 'КМ', 2, 8, '2026-11-10') === 'К');
  var SO = clone(S11);
  SO.letter_map = SO.letter_map.map(function (r) { var x = clone(r); if (E.HINT_LETTERS.indexOf(x.letter) >= 0) x.in_hint = false; return x; });
  SO.letter_map.push({ letter: 'ДЗ', day_kind: 'З1', code: 'Д1/З', hours_per_day: null, internal_hours: 8, in_hint: true });
  var PO = E.prepare(SO), Lo = workdayLetters('ЛД');          // 15 × ЛД (Д5/З, 157,5 ч.) — нагоре няма накъде, не стигат 10,5
  for (var q = 0, kept = 0; q < Lo.length; q++) if (Lo[q]) { if (kept < 15) kept++; else Lo[q] = ''; }
  var ho = E.normHint(PO, M11, { hours_per_day: 8 }, Lo, {});
  check('т.4 подсказката ползва буквите от екрана (само ДЗ) — „добави ДЗ“', !!ho && ho.kind === 'add' && ho.letter === 'ДЗ', JSON.stringify(ho));

  // 4-часов договор: вътрешните от реда за договора, не от 8-часовия.
  var S4 = withRows([{ letter: 'П', day_kind: 'З1', code: 'Д5/1', hours_per_day: 4, internal_hours: 3.5 }]);
  var P4 = E.prepare(S4);
  check('т.4 договор 4 ч.: П → вътрешни 3,5 от реда за 4 ч.; при 8 ч. — пак 8', E.internalHours(P4, 'П', 4, 1) === 3.5 && E.internalHours(P4, 'П', 8, 1) === 8);
})();


// ── 13. Т.5 — човек с 2 договора (02.12.2026) ───────────────────────────────────────────────
(function () {
  console.log('\n── 13. Т.5: човек с 2 договора');
  check('т.5 PAIR_SPLIT: П → В, О / Б / НО — същите, празно — празно', JSON.stringify(E.PAIR_SPLIT) === JSON.stringify({ '': '', 'П': 'В', 'О': 'О', 'Б': 'Б', 'НО': 'НО' }));
  // 17.12.2026 (решение на Тенчо): „само П, О, Б, НО“ отпада — всяка работна буква / число → В на втория, К → К.
  check('т.5 pairLetters (17.12): ЛД / ЗД / В / 9 → В, К → К', E.pairLetters(['П', 'ЛД', 'О', 'ЗД', 'В', '9', '', 'НО', 'Б', 'К']).join() === 'В,В,О,В,В,В,,НО,Б,К');
  check('т.5 pairPart: 1 / 2 / текст „2“ / без pair_id / 3 → 0', E.pairPart({ pair_id: 'p', pair_part: 1 }) === 1 && E.pairPart({ pair_id: 'p', pair_part: '2' }) === 2 &&
    E.pairPart({ pair_part: 1 }) === 0 && E.pairPart({ pair_id: 'p', pair_part: 3 }) === 0 && E.pairPart(null) === 0);
  var A = { id: 'a', hours_per_day: 4, pair_id: 'p', pair_part: 1, full_name: 'Иван Петров', contract_title: 'Склад' };
  var B = { id: 'b', hours_per_day: 4, pair_id: 'p', pair_part: 2, full_name: 'Иван Петров', contract_title: 'Каса' };
  var C = { id: 'c', hours_per_day: 8 };
  var La = workdayLetters('П');                                       // 21 делника × П
  var res = E.computeMonth(S11, '2026-11', [{ staff: A, letters: La, locked: {} }, { staff: B, letters: ['П', 'ЛД'], locked: { '3': 'Д1/З' } }, { staff: C, letters: La, locked: {} }]);
  var ra = res.rows[0], rb = res.rows[1], rc = res.rows[2];
  check('т.5 първият: П → Д5/1, 21 × 4 = 84 ч., норма 84, разлика 0', ra.codes[1] === 'Д5/1' && ra.official === 84 && ra.target === 84 && ra.diff === 0, ra.official + '/' + ra.target);
  check('т.5 вторият: буквите — от първия (своите и 🔒 се пренебрегват): П → В → Д5/2, 84 ч., разлика 0',
    rb.codes[1] === 'Д5/2' && rb.codes[0] === '' && rb.codes[2] === 'Д5/2' && rb.official === 84 && rb.diff === 0 && rb.pair.letters[1] === 'В', rb.codes.slice(0, 3).join() + ' ' + rb.official);
  check('т.5 x.pair: id и част', ra.pair.id === 'p' && ra.pair.part === 1 && rb.pair.part === 2 && !rc.pair);
  check('т.5 сборовете: човекочасове = 84 + 84 + 168', res.totals.manHours === 84 + 84 + 168, res.totals.manHours);
  // Отсъствие — и на двата: нормата на всеки пада с неговия договор.
  var Lo = La.slice(); Lo[1] = 'О';
  var ro = E.computeMonth(S11, '2026-11', [{ staff: A, letters: Lo, locked: {} }, { staff: B, letters: [], locked: {} }]);
  check('т.5 О на първия → О и на втория; нормата на всеки 84 − 4 = 80', ro.rows[0].codes[1] === 'О' && ro.rows[1].codes[1] === 'О' && ro.rows[0].target === 80 && ro.rows[1].target === 80 && ro.rows[1].diff === 0,
    ro.rows[1].codes[1] + ' ' + ro.rows[0].target + '/' + ro.rows[1].target);
  // 17.12.2026: ЛД / ЗД на първия — без pair_letter; официално П + В по договорите (Д5/1 + Д5/2), както П.
  var Ll = La.slice(); Ll[1] = 'ЛД'; Ll[2] = 'ЗД';
  var rl = E.computeMonth(S11, '2026-11', [{ staff: A, letters: Ll, locked: {} }, { staff: B, letters: [], locked: {} }]);
  var pw = rl.rows[0].warnings.filter(function (w) { return w.type === 'pair_letter'; });
  check('т.5 ЛД / ЗД на първия (17.12) → без „не става“; първият Д5/1, вторият Д5/2 в тези дни, двата 84 / 84',
    pw.length === 0 && rl.rows[0].codes[1] === 'Д5/1' && rl.rows[0].codes[2] === 'Д5/1' && rl.rows[1].codes[1] === 'Д5/2' && rl.rows[1].codes[2] === 'Д5/2' && rl.rows[0].diff === 0 && rl.rows[1].diff === 0, JSON.stringify([pw, rl.rows[0].codes.slice(0, 3), rl.rows[1].codes.slice(0, 3)]));
  check('т.5 обикновеният ред с ЛД — без pair_letter', !E.computeMonth(S11, '2026-11', [{ staff: C, letters: Ll, locked: {} }]).rows[0].warnings.some(function (w) { return w.type === 'pair_letter'; }));
  // ВТР чл. 19 върху сбора: 7 поредни дни П — 08–12 + 13–17 = 08–17, всеки ден → няма 36 ч.; на първия ред, не на втория.
  var S7 = clone(S11);                                               // неделя при 4 ч. — няма ред в ноември; тук — за теста
  S7.letter_map = S7.letter_map.concat([{ letter: 'П', day_kind: 'Н', code: 'Д5/1', hours_per_day: 4 }, { letter: 'В', day_kind: 'Н', code: 'Д5/2', hours_per_day: 4 }]);
  var L7 = L30(onDays(2, 8, 'П'));
  var r7 = E.computeMonth(S7, '2026-11', [{ staff: A, letters: L7, locked: {} }, { staff: B, letters: [], locked: {} }]);
  var wa = r7.rows[0].warnings.filter(function (w) { return w.type === 'no_weekly_rest'; }), wb = r7.rows[1].warnings.filter(function (w) { return w.type === 'no_weekly_rest' || w.type === 'daily_rest' || w.type === 'week_over_56'; });
  check('т.5 чл. 19: 7 поредни дни — на първия ред (веднъж), вторият — без', wa.length === 1 && wb.length === 0, JSON.stringify([wa, wb]));
  // Сборът над 56 ч. в седмицата — само сборът го показва (поотделно 28 ч.).
  var S56 = clone(S11);
  S56.codes = S56.codes.map(function (c) { var x = clone(c); if (x.code === 'Д5/1' || x.code === 'Д5/2') x.hours = 6; return x; });
  var r56 = E.computeMonth(S56, '2026-11', [{ staff: A, letters: L30(onDays(2, 6, 'П')), locked: {} }, { staff: B, letters: [], locked: {} }]);
  var r56s = E.computeMonth(S56, '2026-11', [{ staff: { id: 'x', hours_per_day: 4 }, letters: L30(onDays(2, 6, 'П')), locked: {} }]);
  check('т.5 чл. 19: 5 × (6 + 6) = 60 ч. в седмицата → „над 56 ч.“ на първия; сам човек с 5 × 6 = 30 — не',
    r56.rows[0].warnings.some(function (w) { return w.type === 'week_over_56' && /^60 ч\./.test(w.text); }) && !r56s.rows[0].warnings.some(function (w) { return w.type === 'week_over_56'; }),
    JSON.stringify(r56.rows[0].warnings.map(function (w) { return w.type + ':' + w.text; })));
  // pairDays: часовникът на деня.
  var dA = [{ date: 'd', worked: true, hours: 4, shift: 4, start: 480, end: 720, own: true }], dB = [{ date: 'd', worked: true, hours: 4, shift: 4, start: 780, end: 1020, own: true }];
  var pd = E.pairDays(dA, dB)[0];
  check('т.5 pairDays: 08–12 + 13–17 → 08–17, 8 ч.', pd.worked && pd.start === 480 && pd.end === 1020 && pd.hours === 8 && pd.shift === 8, JSON.stringify(pd));
  var pd2 = E.pairDays([{ date: 'd', worked: false, hours: 0, shift: 0, start: null, end: null, own: true }], dB)[0];
  check('т.5 pairDays: само вторият → неговият часовник', pd2.worked && pd2.start === 780 && pd2.end === 1020 && pd2.hours === 4, JSON.stringify(pd2));
  var pd3 = E.pairDays(dA, [{ date: 'd', worked: true, hours: 4, shift: 4, start: null, end: null, own: true }])[0];
  check('т.5 pairDays: без часовник на някой от работните → без часовник за деня', pd3.worked && pd3.start === null && pd3.end === null && pd3.hours === 8);
  var pd4 = E.pairDays([{ date: 'd', worked: false, hours: 0, shift: 0, start: null, end: null, own: false }], [])[0];
  check('т.5 pairDays: почивка + липсващ втори → почивка', !pd4.worked && pd4.start === null && pd4.hours === 0 && pd4.own === false);
  // Вторият извън месеца (назначен след него) — първият сам, с обикновените проверки.
  var Bout = clone(B); Bout.hired_on = '2026-12-05';
  var rout = E.computeMonth(S7, '2026-11', [{ staff: A, letters: L7, locked: {} }, { staff: Bout, letters: [], locked: {} }]);
  check('т.5 вторият извън месеца → само първият, чл. 19 — както досега', rout.rows.length === 1 && rout.rows[0].warnings.some(function (w) { return w.type === 'no_weekly_rest'; }));
  // Вторият без първия в месеца — буквите си остават неговите.
  var Aout = clone(A); Aout.left_on = '2026-10-31';
  var rno = E.computeMonth(S11, '2026-11', [{ staff: Aout, letters: La, locked: {} }, { staff: B, letters: L30({ 3: 'В' }), locked: {} }]);
  check('т.5 първият извън месеца → вторият със своите букви (не с тези на първия)', rno.rows.length === 1 && rno.rows[0].codes[1] === '' && rno.rows[0].codes[2] === 'Д5/2', rno.rows[0].codes.slice(0, 3).join());
  // 💡: при двойка — само П; решението — вярно и за двата.
  var Lh = La.slice(); Lh[1] = '';                                    // 20 × П → по 80 ч. при норма 84
  var h = E.normHint(P11, M11, A, Lh, {}, B);
  check('т.5 💡 на първия: „добави 1 П“ (и двата стигат 84)', !!h && h.kind === 'add' && h.letter === 'П' && h.count === 1, JSON.stringify(h));
  var Lx = La.concat([]); Lx[6] = 'П'; Lx[13] = 'П';                 // + 2 съботи П (7 и 14.11) → 92 ч.
  var hx = E.normHint(P11, M11, A, Lx, {}, B);
  // 16.12.2026: двойка 4 + 4 над нормата → правило 2 маха едни и същи дни и в двата договора (съботите 14, 7) → без 💡.
  var rx = E.computeMonth(S11, '2026-11', [{ staff: A, letters: Lx, locked: {} }, { staff: B, letters: [], locked: {} }]).rows;
  check('т.5 „над нормата“ (16.12): правило 2 — и двата договора 84 / 84, махнати 7 и 14 и в двата; 💡 няма',
    hx === null && rx.length === 2 && rx.every(function (x) { return x.official === 84 && x.diff === 0 && x.removed.join() === '7,14'; }), JSON.stringify([hx, rx.map(function (x) { return [x.official, x.removed]; })]));
  check('т.5 💡 на втория — няма (той следва първия)', E.normHint(P11, M11, B, Lh, {}, A) === null);
  check('т.5 💡 когато и двата са в нормата — няма', E.normHint(P11, M11, A, La, {}, B) === null);
  var Pz = E.prepare(S11); Pz.hint = ['ЛД', 'ЗД', 'П'];
  var hz = E.normHint(Pz, M11, A, Lh, {}, B);
  check('т.5 💡 при двойка не предлага ЛД / ЗД, дори да са в списъка', !!hz && hz.letter === 'П', JSON.stringify(hz));
  var Pv = E.prepare(S11); Pv.hint = ['В', 'П'];                     // В стига за първия сам, но не е буква за двойка
  var hv = E.normHint(Pv, M11, A, Lh, {});
  check('т.5 💡 при двойка без mate също не предлага В (само П)', !!hv && hv.letter === 'П', JSON.stringify(hv));
  var Lk = La.slice(); Lk[1] = ''; Lk[2] = '';                         // 3-ти — 🔒 Д5/1 само на първия: той 80, вторият 76
  var hk = E.normHint(P11, M11, A, Lk, { 3: 'Д5/1' }, B);
  check('т.5 💡 гледа и втория: „добави 1 П“ стига за първия, не и за втория → не го предлага', !(hk && hk.kind === 'add' && hk.count === 1), JSON.stringify(hk));
  check('т.5 💡 без ограничение от втория същият ред би получил „добави 1 П“', JSON.stringify(E.normHint(P11, M11, A, Lk, { 3: 'Д5/1' })).indexOf('"count":1') >= 0);
  check('т.5 💡 без mate (стар извикващ) — както преди, по реда', !!E.normHint(P11, M11, A, Lh, {}) && E.normHint(P11, M11, A, Lh, {}).letter === 'П');
})();
/* ── 12г. Празен празник сред отсъствие (09.12.2026, решение на Тенчо): в работния изглед празен официален
   празник (делник), чиито най-близки дни с код от двете страни са едно и също отсъствие — или краят / началото
   на месеца от едната — се брои като това отсъствие за вътрешната цел. Законовото — без промяна.
   Като редовете на Кърджали, декември 2026 (Б и НО целия месец, събота / неделя празни): преди — −24 💡. */
(function () {
  var Md = E.monthInfo('2026-12', []), S8 = { hours_per_day: 8 };
  var wkd = function (M, ltr, from, to) { var a = []; for (var i = 0; i < M.days; i++) a.push(M.dow[i] <= 5 && !M.holiday[i] && i + 1 >= (from || 1) && i + 1 <= (to || 31) ? ltr : ''); return a; };
  var after = function (base, from, ltr) { return base.map(function (v, j) { return j + 1 >= from && Md.dow[j] <= 5 && !Md.holiday[j] ? ltr : v; }); };
  var rB = E.computeRow(PA, Md, S8, wkd(Md, 'Б'), {});
  check('12г: Б целия месец (Кърджали) — 22.12.2026 като Excel-а: цел 184, 0 ч. → −184; 24 / 25 / 28.12 като Б', rB.intDiff === -184 && rB.intTarget === 184 && JSON.stringify(rB.intFill) === JSON.stringify({ 24: 'Б', 25: 'Б', 28: 'Б' }), JSON.stringify([rB.intDiff, rB.intTarget, rB.intFill]));
  check('12г: Б целия месец — законовото не мърда (цел 0, разлика 0, кодовете на празниците празни)', rB.target === 0 && rB.diff === 0 && rB.official === 0 && rB.codes[23] === '' && rB.codes[24] === '' && rB.codes[27] === '' && rB.holidayHours === 0 && rB.normInternal === 184, JSON.stringify([rB.target, rB.diff, rB.codes.slice(22, 29)]));
  var rN = E.computeRow(PA, Md, S8, wkd(Md, 'НО'), {});
  check('12г: НО целия месец — 22.12.2026: −184, НО 20 дни', rN.intDiff === -184 && rN.noDays === 20 && Object.keys(rN.intFill).join() === '24,25,28', JSON.stringify([rN.intDiff, rN.noDays, rN.intFill]));
  var rO = E.computeRow(PA, Md, S8, wkd(Md, 'О'), {});
  check('12г: О целия месец — вътрешно 0 (20 О + 3 попълнени празника = 23 × 8 = 184), законово 0', rO.intDiff === 0 && rO.diff === 0 && Object.keys(rO.intFill).length === 3, JSON.stringify([rO.intDiff, rO.diff, rO.intFill]));
  // Разни отсъствия от двете страни (Б до 23-ти, О от 29-ти) — не се попълва; 22.12.2026: О 3 × 8 = 24 срещу 184 → −160.
  var rMix = E.computeRow(PA, Md, S8, after(wkd(Md, 'Б', 1, 23), 29, 'О'), {});
  check('12г: Б преди, О след празниците — не се попълва (−160)', Object.keys(rMix.intFill).length === 0 && rMix.intDiff === -160, JSON.stringify([rMix.intFill, rMix.intDiff]));
  // Работа от едната страна (П от 29-ти) — не се попълва.
  var rP2 = E.computeRow(PA, Md, S8, after(wkd(Md, 'Б', 1, 23), 29, 'П'), {});
  check('12г: Б преди, П след — не се попълва', Object.keys(rP2.intFill).length === 0, JSON.stringify(rP2.intFill));
  // Празен обикновен делник прекъсва (29–31 без буква) — краят на месеца не се стига.
  var rE = E.computeRow(PA, Md, S8, wkd(Md, 'Б', 1, 23), {});
  check('12г: празен обикновен делник след празниците прекъсва — не се попълва', Object.keys(rE.intFill).length === 0, JSON.stringify(rE.intFill));
  // Буква на празника — той не се пипа, а е код между съседите: 25 (П | Б) — не; 28 (П през 26–27 | Б) — не.
  var Lh = wkd(Md, 'Б'); Lh[23] = 'П'; var rH2 = E.computeRow(PA, Md, S8, Lh, {});
  check('12г: П на 24.12 — нищо не се попълва (съседът е работа)', Object.keys(rH2.intFill).length === 0, JSON.stringify(rH2.intFill));
  // Заключен код на празника — също код: 24 (Б | О) и 28 (О | Б) не се попълват.
  var rK = E.computeRow(PA, Md, S8, wkd(Md, 'Б'), { 25: 'О' });
  check('12г: заключен О на 25.12 — 24 и 28 не се попълват', Object.keys(rK.intFill).length === 0, JSON.stringify(rK.intFill));
  // Началото на месеца: 1.1.2027 (петък) — празник, след него събота / неделя празни, от 4-ти Б.
  var Mj = E.monthInfo('2027-01', []), rJ = E.computeRow(P11, Mj, S8, wkd(Mj, 'Б'), {});
  check('12г: началото на месеца — 1.1.2027 до Б → като Б; 22.12.2026: −168 (21 делника × 8, Б — 0 ч.)', rJ.intFill[1] === 'Б' && rJ.intDiff === -168 && rJ.diff === 0, JSON.stringify([rJ.intFill, rJ.intDiff]));
  var rJ2 = E.computeRow(P11, Mj, S8, wkd(Mj, 'П'), {});
  check('12г: началото на месеца, П след — не се попълва', Object.keys(rJ2.intFill).length === 0, JSON.stringify(rJ2.intFill));
  // Извън периода на работа — не се попълва (назначен от 29.12 с Б).
  var rHi = E.computeRow(PA, Md, { hours_per_day: 8, hired_on: '2026-12-29' }, wkd(Md, 'Б', 29, 31), {});
  check('12г: празниците преди назначаването — не се попълват; 22.12.2026: Б 29–31 → −24', Object.keys(rHi.intFill).length === 0 && rHi.intDiff === -24, JSON.stringify([rHi.intFill, rHi.intDiff]));
  var rHj = E.computeRow(P11, Mj, { hours_per_day: 8, hired_on: '2027-01-04' }, wkd(Mj, 'Б'), {});
  check('12г: 1.1.2027 преди назначаването (от 4-ти, Б) — не се попълва; 22.12.2026: −160', Object.keys(rHj.intFill).length === 0 && rHj.intDiff === -160, JSON.stringify([rHj.intFill, rHj.intDiff]));
  // Майчинство целия месец — и преди беше 0; остава 0.
  var rMat = E.computeRow(PA, Md, { hours_per_day: 8, maternity_from: '2026-10-01' }, [], {});
  check('12г: майчинство целия месец — 0', rMat.intDiff === 0 && rMat.diff === 0, JSON.stringify([rMat.intDiff, rMat.diff]));
  // Майчинство до 23.12, Б 29–31 → съседите са различни (Майч | Б): не се попълва.
  var rM2 = E.computeRow(PA, Md, { hours_per_day: 8, maternity_from: '2026-10-01', maternity_to: '2026-12-23' }, wkd(Md, 'Б', 29, 31), {});
  check('12г: Майч преди, Б след — не се попълва', Object.keys(rM2.intFill).length === 0, JSON.stringify([rM2.intDiff, rM2.intFill]));
  // Майчинство до 23.12 и „Майч“ заключено 29–31 + Б в един ден (за да има ред) → празниците като Майч, вътрешно 0.
  var Lm = new Array(31).fill(''); Lm[0] = 'Б';
  var rM3 = E.computeRow(PA, Md, { hours_per_day: 8, maternity_from: '2026-12-02', maternity_to: '2026-12-23' }, Lm, { 29: 'Майч', 30: 'Майч', 31: 'Майч' });
  check('12г: Майч от двете страни — празниците като Майч (извън целта); 22.12.2026: остава Б на 1.12 → цел 8, −8', rM3.intDiff === -8 && rM3.intTarget === 8 && JSON.stringify(rM3.intFill) === JSON.stringify({ 24: 'Майч', 25: 'Майч', 28: 'Майч' }), JSON.stringify([rM3.intDiff, rM3.intFill, rM3.intTarget]));
  // 💡 в работния изглед — 22.12.2026: следва новата цел; ако предложи нещо, не пипа дните с Б (те не са свободни).
  var hB = E.normHint(PA, Md, S8, wkd(Md, 'Б'), {}, null, 'internal'), bDays = wkd(Md, 'Б').map(function (v, j) { return v ? j + 1 : 0; }).filter(Boolean);
  check('12г: 💡 (вътрешно) за Б целия месец — без дните с Б', !hB || !(hB.days || []).some(function (d) { return bDays.indexOf(d) >= 0; }), JSON.stringify(hB));
  // Само П в делниците (празниците празни) — без попълване, числата като досега.
  var rReg = E.computeRow(PA, Md, S8, wkd(Md, 'П'), {});
  check('12г: само П в делниците — без попълване (празниците остават работни, вътрешно 20 П = 160 → −24, без изравняване)', Object.keys(rReg.intFill).length === 0 && rReg.intTarget === 184 && rReg.intDiff === -24, JSON.stringify([rReg.intFill, rReg.intTarget, rReg.intDiff]));
})();
/* ── 12д. Отсъствие в почивен ден (09.12.2026, решение на Тенчо): Б / НО / О в събота / неделя или в официален
   празник НЕ намалява нормата; законовата — само в обикновен делник, вътрешната — в делник (вкл. делничен празник).
   Майч е извън нормата изобщо; Д / А / С (само в присъствената) не я намаляват никъде. Преди: Б всеки ден → цел −56. */
(function () {
  var Md = E.monthInfo('2026-12', []), S8 = { hours_per_day: 8 };
  var wkd = function (ltr) { var a = []; for (var i = 0; i < Md.days; i++) a.push(Md.dow[i] <= 5 && !Md.holiday[i] ? ltr : ''); return a; };
  var all = new Array(31).fill('Б'), rA = E.computeRow(PA, Md, S8, all, {});
  check('12д: Б всеки ден (вкл. събота / неделя и празниците) — цел 0, разлика 0; вътрешно (22.12.2026) 184 / −184', rA.target === 0 && rA.diff === 0 && rA.intTarget === 184 && rA.intDiff === -184 && rA.internalNorm === 184,
    JSON.stringify([rA.target, rA.diff, rA.intTarget, rA.intDiff, rA.internalNorm]));
  var allN = new Array(31).fill('НО'), rAN = E.computeRow(PA, Md, S8, allN, {});
  var allO = new Array(31).fill('О'), rAO = E.computeRow(PA, Md, S8, allO, {});
  check('12д: НО / О всеки ден — законово 0 / 0; вътрешно (22.12.2026, като COUNTIF в Excel-а) НО −184, О 31 × 8 − 184 = +64', rAN.target === 0 && rAN.diff === 0 && rAN.intDiff === -184 && rAN.noDays === 31 && rAO.target === 0 && rAO.diff === 0 && rAO.intDiff === 64,
    JSON.stringify([rAN.target, rAN.diff, rAN.intDiff, rAO.target, rAO.diff, rAO.intDiff]));
  // П във всички обикновени делници + О в събота 5.12 и в неделя 6.12 — целта остава 160 (не 144), разлика 0.
  var Lsat = wkd('П'); Lsat[4] = 'О'; Lsat[5] = 'О';
  var rS = E.computeRow(PA, Md, S8, Lsat, {}), rS0 = E.computeRow(PA, Md, S8, wkd('П'), {});
  check('12д: О в събота и неделя — законовата цел 160 (не 144), разлика 0; вътрешната цел — като без тях, часовете + 16 (22.12.2026)', rS.target === 160 && rS.diff === 0 && rS.intTarget === rS0.intTarget && rS.intDiff === rS0.intDiff + 16 && rS.internalNorm === rS0.internalNorm,
    JSON.stringify([rS.target, rS.diff, rS.intTarget, rS0.intTarget]));
  // Б в събота 26.12 (празник в почивен ден) — нищо не намалява.
  var L26 = wkd('П'); L26[25] = 'Б'; var r26 = E.computeRow(PA, Md, S8, L26, {});
  check('12д: Б на 26.12 (празник в събота) — нито законовата, нито вътрешната цел не падат', r26.target === 160 && r26.intTarget === rS0.intTarget && r26.internalNorm === rS0.internalNorm, JSON.stringify([r26.target, r26.intTarget, r26.internalNorm]));
  // Б в делничен празник 24.12 — законовата 160 (празникът не е в нея), вътрешната — −8, „Вътр.“ праг — −8.
  var L24 = wkd('П'); L24[23] = 'Б'; var r24 = E.computeRow(PA, Md, S8, L24, {});
  check('12д: Б на 24.12 (делничен празник) — законова 160, вътрешна 184 (22.12.2026 — Б не я сваля)', r24.target === 160 && r24.intTarget === 184 && r24.internalNorm === 184, JSON.stringify([r24.target, r24.intTarget, r24.internalNorm]));
  // Б в обикновен делник — както досега: и двете цели −8.
  var L1 = wkd('П'); L1[0] = 'Б'; var r1 = E.computeRow(PA, Md, S8, L1, {});
  check('12д: Б на 1.12 (обикновен делник) — законова 152, вътрешна 184 (22.12.2026 — Б не я сваля)', r1.target === 152 && r1.intTarget === 184 && r1.internalNorm === 184, JSON.stringify([r1.target, r1.intTarget, r1.internalNorm]));
  // Присъствената: същото правило. Снимка — П в делниците (без празниците), О в събота 5.12.
  var cP = rS0.codes.slice(), cO = cP.slice(); cO[4] = 'О';
  var sr = function (codes) { return [{ staff_id: 'q', hours_per_day: 8, codes: codes, norm: 160, norm_internal: 184 }]; };
  var p0 = E.presence(SA, '2026-12', sr(cP), []).rows[0], pS = E.presence(SA, '2026-12', sr(cO), []).rows[0];
  check('12д: присъствената — О в събота не мести нито законовата, нито вътрешната разлика', pS.realDiff === p0.realDiff && pS.intDiff === p0.intDiff && pS['О'] === 1,
    JSON.stringify([p0.realDiff, pS.realDiff, p0.intDiff, pS.intDiff]));
  var pB = E.presence(SA, '2026-12', sr(cP), [{ staff_id: 'q', day: 6, actual: 'Б' }, { staff_id: 'q', day: 26, actual: 'Б' }]).rows[0];
  check('12д: присъствената — Б по промяна в неделя 6.12 и на 26.12 (събота) — разликите не мърдат', pB.realDiff === p0.realDiff && pB.intDiff === p0.intDiff, JSON.stringify([pB.realDiff, pB.intDiff]));
  var pW = E.presence(SA, '2026-12', sr(cP), [{ staff_id: 'q', day: 1, actual: 'Б' }]).rows[0];
  var lost = p0.hours - pW.hours;
  check('12д: присъствената — Б по промяна в делник 1.12: нормата −8 (и двете), часовете — минус смяната на деня', lost > 0 && pW.realDiff === p0.realDiff - lost + 8 && pW.intDiff === p0.intDiff - lost + 8, JSON.stringify([lost, pW.realDiff, pW.intDiff]));
  var pH = E.presence(SA, '2026-12', sr(cP), [{ staff_id: 'q', day: 24, actual: 'О' }]).rows[0];
  check('12д: присъствената — О на 24.12 (делничен празник): законово без промяна, вътрешно +8 (по-ниска цел)', pH.realDiff === p0.realDiff && pH.intDiff === p0.intDiff + 8, JSON.stringify([p0.realDiff, pH.realDiff, p0.intDiff, pH.intDiff]));
  var pD = E.presence(SA, '2026-12', sr(cP), [{ staff_id: 'q', day: 5, actual: 'Д' }, { staff_id: 'q', day: 2, actual: 'А' }]).rows[0];
  check('12д: присъствената — Д в събота / А в делник не намаляват нормата (А маха 8 ч. работа)', pD.realDiff === p0.realDiff - 8 && pD['Д'] === 1 && pD['А'] === 1, JSON.stringify([pD.realDiff, p0.realDiff]));
})();
/* ── 12е. Корекция на т.3 (решение на Тенчо 09.12.2026) ─────────────────────────────────────────────
   Работният график: вътрешната цел е МИНИМУМ — на или над нея е наред (без 💡 и без обяснение).
   Официалната проверка — от 10.12.2026 точно нормата с всички часове, вкл. на празник (В2 е заменен).
   Присъствената — същото правило за „реално − норма“: всички часове + О / Б / Н в обикновен делник − нормата. */
(function () {
  var aP = M12.dow.map(function (w) { return w <= 5 ? 'П' : ''; }), aS = aP.slice(); aS[4] = 'П';     // + събота 5.12
  var rS = E.computeRow(PA, M12, HS, aS, {});
  check('12е (11.12): + събота 5.12 — вътрешно 24 П = 192 → +8 (над минимума): normHint / normExplain в работния изглед — null; законово — правило 2 маха сам (24, 25, 31.12, после 5.12), без 💡',
    rS.intDiff === 8 && E.normHint(PA, M12, HS, aS, {}, null, 'internal') === null && E.normExplain(PA, M12, HS, aS, {}, 'internal') === null &&
    rS.diff === 0 && rS.removed.join() === '5,24,25,31' && E.normHint(PA, M12, HS, aS, {}) === null && E.normExplain(PA, M12, HS, aS, {}) === null,
    JSON.stringify([rS.intDiff, rS.diff, rS.removed]));
  var aU = aP.slice(); [0, 1, 2, 3, 6, 7, 8, 9].forEach(function (j) { aU[j] = ''; });                // 8 делника по-малко — изравняването не стига
  var rU = E.computeRow(PA, M12, HS, aU, {});
  var xU8 = E.normExplain(PA, M12, HS, aU, {}, 'internal');
  check('12е: 8 делника по-малко (15 П = 120 < 184) — под вътрешния минимум → обяснението в работния изглед: „добави“ 8', rU.intDiff === -64 && xU8 && xU8.dir === 'add' && xU8.need === 8, JSON.stringify([rU.intDiff, xU8]));
  // Присъствената: план с П всеки делник (24, 25 → А1 / А2, 28.12 → Д1/З, 31.12 → А3) — 158 обикновени + 22 на празник = 180.
  // Тук се проверява присъствената, не изравняването: делниците 🔒 (без правило 2 — планът остава 180, както преди 11.12).
  var lkW = {}; M12.dow.forEach(function (w, j) { if (w <= 5) lkW[j + 1] = PA.dayCodes[M12.dates[j]] || 'Д1/З'; });
  var c0 = E.computeRow(PA, M12, HS, aP, lkW).codes;
  var snap = function (codes) { return [{ staff_id: 'q', hours_per_day: 8, codes: codes, norm: 160, norm_internal: 184 }]; };
  var q0 = E.presence(SA, '2026-12', snap(c0), []).rows[0];
  check('12е (10.12): присъствената, П всеки делник — 180 (вкл. 22 пр.), „реално − норма“ +20', q0.hours === 180 && q0.holHours === 22 && q0.realDiff === 20, JSON.stringify([q0.hours, q0.holHours, q0.realDiff]));
  var q1 = E.presence(SA, '2026-12', snap(c0), [{ staff_id: 'q', day: 2, actual: 'почивка' }]).rows[0];
  check('12е (10.12): присъствената — почивка на 2.12: 172 (вкл. 22 пр.) → +12 (при В2 беше 0)', q1.realDiff === 12 && q1.hours === 172, JSON.stringify([q1.hours, q1.holHours, q1.realDiff]));
  var q2 = E.presence(SA, '2026-12', snap(c0), [{ staff_id: 'q', day: 5, actual: 'П' }]).rows[0];
  check('12е (10.12): присъствената — работа в събота 5.12: всички − нормата = +28', q2.realDiff === q2.hours - 160 && q2.realDiff === 28, JSON.stringify([q2.hours, q2.holHours, q2.realDiff]));
  var cN = c0.slice(); [23, 24, 27].forEach(function (j) { cN[j] = ''; });
  var q3 = E.presence(SA, '2026-12', snap(cN), [{ staff_id: 'q', day: 2, actual: 'почивка' }, { staff_id: 'q', day: 25, actual: 'П' }]).rows[0];
  check('12е (10.12): присъствената — 150 обикновени + 7 на 25.12 = 157 → −3 (всички − нормата)', q3.realDiff === -3 && q3.hours === 157 && q3.holHours === 7, JSON.stringify([q3.hours, q3.holHours, q3.realDiff]));
  // balance с обхват: без upTo — точно need (еталонът); с upTo — първата постижима отгоре.
  var bc = ['Д1/З', 'Д1/З'], bw = [1, 2];
  check('12е: balance — точно +3 не става (стъпки 2 / 2,5), с обхват 3 → 0 намира +2,5 (първото отгоре надолу)',
    E.balance(P11, bc, bw, {}, 3) === null && (function () { var x = E.balance(P11, bc, bw, {}, 3, 0); var h = x.reduce(function (t, m) { return t + E.codeHours(P11, m[1]) - 8; }, 0); return h === 2.5 && x.length === 1; })(),
    JSON.stringify(E.balance(P11, bc, bw, {}, 3, 0)));
})();
/* ── 12ж. Вътрешните часове от „Смени“ (решение на Тенчо 09.12.2026: ЛД = 11 ч., 08:00–20:00, за всички обекти):
   ден с буква, чиято internal_hours се различава от часовете на кода, влиза във вътрешните с нея и изравняването
   не го мести; официалното — без промяна. Стойност = часовете на кода (Монтана: ЛД 11 = Д4/Л) — както досега.
   Буквите — реален ред от Кърджали за 12.2026 (15 ЛД, ЗД в неделите 13 и 20, П на 31.12 = А3), без имена. */
(function () {
  var KL = ['', 'ЛД', 'ЛД', 'ЛД', '', '', 'ЛД', 'ЛД', 'ЛД', '', '', 'ЛД', 'ЗД', '', '', 'ЛД', 'ЛД', '', '', 'ЗД', 'ЛД', '', '', 'ЛД', 'ЛД', 'ЛД', '', '', 'ЛД', 'ЛД', 'П'];
  var st = { hours_per_day: 8 }, Md = E.monthInfo('2026-12', []);
  var withIh = function (S, rows) { var x = clone(S); rows.forEach(function (o) {
    x.letter_map = x.letter_map.filter(function (l) { return !(l.letter === o.letter && l.day_kind === o.day_kind && l.hours_per_day == null); }); x.letter_map.push(o); }); return x; };
  var SK = withIh(SA, [{ letter: 'ЛД', day_kind: 'З1', code: 'Д5/З', hours_per_day: null, internal_hours: 11 }]);
  var r0 = E.computeRow(PA, Md, st, KL, {}), r1 = E.computeRow(E.prepare(SK), Md, st, KL, {});
  check('12ж: Кърджали 12.2026 без internal_hours — по константите: 15 ЛД × 11 + 2 ЗД в неделя × 9 + П 31.12 × 8 = 191, цел 184', r0.intHours === 191 && r0.intTarget === 184, JSON.stringify([r0.intHours, r0.intTarget]));
  check('12ж: Кърджали ЛД|З1 = 11 → вътрешно 191 (празниците — по буквата: П на 31.12 = 8, не А3 6), цел 184, +7',
    r1.intHours === 191 && r1.intTarget === 184 && r1.intDiff === 7 && r1.internal === r1.intHours, JSON.stringify([r1.intHours, r1.intTarget, r1.intDiff]));
  check('12ж: официалното не мърда — кодове, разлика 0 (на нормата: 160 вкл. 24,5 пр.), целта; 30.12: ЛД → Д3/З, А3 на 31.12 остава цяла',
    JSON.stringify(r1.codes) === JSON.stringify(r0.codes) && r1.diff === 0 && r0.diff === 0 && r1.official === r0.official && r1.official === 160 &&
    r1.holidayHours === r0.holidayHours && r1.holidayHours === 24.5 && r1.target === r0.target && r1.codes[1] === 'Д3/З' && r1.codes[30] === 'А3' && !r1.removed.length,
    JSON.stringify([r1.diff, r1.official, r1.holidayHours]));
  // Монтана: ЛД → Д4/Л с internal 11 (= часовете на кода) — точно както без стойността.
  var SM = withIh(SA, [{ letter: 'ЛД', day_kind: 'З1', code: 'Д4/Л', hours_per_day: null }]);
  var SM11 = withIh(SA, [{ letter: 'ЛД', day_kind: 'З1', code: 'Д4/Л', hours_per_day: null, internal_hours: 11 }]);
  var m0 = E.computeRow(E.prepare(SM), Md, st, KL, {}), m1 = E.computeRow(E.prepare(SM11), Md, st, KL, {});
  check('12ж: Монтана (ЛД → Д4/Л, internal 11) — същият резултат като без стойността',
    m1.intHours === m0.intHours && m1.intDiff === m0.intDiff && m1.diff === m0.diff && JSON.stringify(m1.codes) === JSON.stringify(m0.codes) && m1.intDiff === 7,
    JSON.stringify([m0.intHours, m1.intHours, m1.intDiff]));
  // А3 на 31.12 (празнична смяна) — без промяна: ЛД там остава 6, не 11.
  var L31 = new Array(31).fill(''); L31[30] = 'ЛД';
  var a3 = E.computeRow(E.prepare(SK), Md, st, L31, {});
  check('12ж: ЛД на 31.12 (А3) — вътрешно 11 по буквата (09.12.2026), официално А3', a3.intHours === 11 && a3.codes[30] === 'А3', JSON.stringify([a3.intHours, a3.codes[30]]));
  // Празник: ЛД на 24.12 — вътрешно е обикновен ден (кодът по договора Д5/З 10,5) → 11; официално А1.
  var L24 = new Array(31).fill(''); L24[23] = 'ЛД';
  var h24 = E.computeRow(E.prepare(SK), Md, st, L24, {}), h24o = E.computeRow(PA, Md, st, L24, {});
  check('12ж: ЛД на 24.12 — вътрешно 11 (със и без стойност в „Смени“); официално А1 и +пр. — същите', h24.intHours === 11 && h24o.intHours === 11 &&
    h24.codes[23] === 'А1' && h24.holidayHours === h24o.holidayHours, JSON.stringify([h24o.intHours, h24.intHours, h24.codes[23]]));
  // Месец без празници (ноември): вътрешното следва стойността, официалното — изравнено както досега.
  var SKn = withIh(S11, [{ letter: 'ЛД', day_kind: 'З1', code: 'Д5/З', hours_per_day: null, internal_hours: 11 }]);
  var Ln = new Array(30).fill(''); for (var d = 0; d < 30; d++) if (M11.dow[d] <= 4) Ln[d] = 'ЛД';
  var nL = Ln.filter(Boolean).length, n0 = E.computeRow(P11, M11, st, Ln, {}), n1 = E.computeRow(E.prepare(SKn), M11, st, Ln, {});
  check('12ж: ноември (без празници), ' + nL + ' ЛД → вътрешно ' + (nL * 11) + ', официално — както досега',
    n1.intHours === nL * 11 && n1.official === n0.official && n1.diff === n0.diff && JSON.stringify(n1.codes) === JSON.stringify(n0.codes),
    JSON.stringify([n0.intHours, n1.intHours, n1.official, n1.diff]));
  // ЗД в неделя с internal 9 (= Д6/1 9) — без промяна.
  var Sz = withIh(SA, [{ letter: 'ЗД', day_kind: 'Н', code: 'Д6/1', hours_per_day: null, internal_hours: 9 }]);
  var z1 = E.computeRow(E.prepare(Sz), Md, st, KL, {});
  check('12ж: ЗД|Н internal 9 (= Д6/1) — без промяна (181,5)', z1.intHours === r0.intHours && z1.intDiff === r0.intDiff, z1.intHours);
  // Договор 4 ч.: стойността на общите (8 ч.) редове не важи за буква С ред за 4 ч. От 16.12.2026 (grafik-raboten-svoboden)
  // ЛД при 4 ч. няма ред → вътрешните ѝ както при 8 ч. (тук 11 и със стойността, и по константата) — затова пак равни.
  var f4 = E.computeRow(E.prepare(SK), Md, { hours_per_day: 4 }, KL, {}), f40 = E.computeRow(PA, Md, { hours_per_day: 4 }, KL, {});
  check('12ж: договор 4 ч. — без промяна (стойността е за 8 ч.)', f4.intHours === f40.intHours, JSON.stringify([f40.intHours, f4.intHours]));
  // „Вътр.“ (колоната BE) — без промяна в правилото: 13 ЛД × 11 + А1 / А2 на 24 / 25.12 (7 + 7) + 2 ЗД в неделя
  // по константата (10, fixture-ът няма ЗД|Н) + А3 6 на 31.12 = 183.
  check('12ж: „Часове“ (internal) = intHours: 15 ЛД × 11 (и на 24 / 25.12) + 2 ЗД × 9 + П 8 = 191', r1.internal === 15 * 11 + 2 * 9 + 8 && r1.internal === r1.intHours, r1.internal);
})();
console.log('\n' + ok + ' успешни, ' + fail + ' неуспешни');
process.exit(fail ? 1 : 0);
