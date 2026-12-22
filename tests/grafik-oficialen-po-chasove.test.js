/* Работен график — официалният при договор под 8 ч. се строи по ЧАСОВЕТЕ (решение на Тенчо 22.12.2026, сесия
   grafik-oficialen-po-chasove; повод: Раднево 01.2027, 4 + 4, 16 дни по ~10 ч. → официално 64 / 80 на договор).
   В работния може да се пише всичко; важни са часовете. Официалният трябва да излезе по закон:
   брой официални дни на договор = min(работните дни за човека, floor(вътрешните часове на договора / договора));
   първо дните от работния, после — свободни делници (GrafikEngine.hoursFill). Не в празник, почивен ден (extra_days),
   отсъствие, майчинство, извън периода на работа; не над 5 дни в седмица (пон–нед) и не 7 поредни; никога над нормата.
   Чернова / върнат — да; подаден — само ако снимката е строена с правилото (hours_fill). 8 ч. — без промяна.
   Данни: setup на Враца 12.2026 (tests/fixtures/grafik-vratsa-2026-12.json, обезличено; 01.12 — вторник;
   празници 24, 25, 26 (събота), 28.12; 20 обикновени делника).
   Мутации (22.12.2026): 12 от 15 убити. Три оцеляват — равностойни, проверките остават изрични в E.hoursFill (решение на
   Тенчо 22.12): (1) „без min с работните дни“ — пазачът „никога над нормата“ (hours + h > target) дава същото, докато всеки
   добавен код е с часовете на договора; без двата пада (§6 „таванът е нормата“). (2) „без extra_days“ — E.monthInfo слага
   почивните дни и в M.holiday, проверката за празник ги хваща. (3) „без заключените“ — заключен ден (вкл. майчинство „Майч“)
   винаги има код, а ден с код не е свободен.
   node tests/grafik-oficialen-po-chasove.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));

(async () => {
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: { id: 'u-mgr', email: 'mgr@temax.bg', display_name: 'Управител', role: 'store', store_name: 'Враца' }, data: {}, globals: { currentSession: 'sess.sig' } });
  const w = h.w, E = w.GrafikEngine;
  const YM = '2026-12', M = E.monthInfo(YM, F.setup.extra_days), P = E.prepare(F.setup);
  const reg = []; for (let i = 0; i < M.days; i++) if (M.dow[i] <= 5 && !M.holiday[i]) reg.push(i);
  const holWd = []; for (let i = 0; i < M.days; i++) if (M.dow[i] <= 5 && M.holiday[i]) holWd.push(i);
  const mk = (id, hpd, extra) => Object.assign({ id, short_name: 'С' + id, full_name: 'Служител ' + id, contract_title: 'продавач', sort_order: 1, hours_per_day: hpd, hired_on: '2026-01-01',
    left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false }, extra || {});
  const A = mk('a', 4, { pair_id: 'p', pair_part: 1, contract_title: 'склад' }), B = mk('b', 4, { pair_id: 'p', pair_part: 2, contract_title: 'шофьор' });
  const empty = () => new Array(M.days).fill('');
  const pairRows = (LA, opts) => E.computeMonth(F.setup, YM, [{ staff: A, letters: LA, locked: {} }, { staff: B, letters: [], locked: {} }], null, opts).rows;
  const one = (s, L, setup, opts) => E.computeMonth(setup || F.setup, YM, [{ staff: s, letters: L, locked: {} }], null, opts).rows[0];
  const weekOf = i => i - (M.dow[i] - 1);
  // Законност на официалния: седмица (пон–нед, в месеца) ≤ 5 работни дни, никога 7 поредни.
  const legal = x => {
    const wk = {}; let run = 0, maxRun = 0;
    for (let i = 0; i < M.days; i++) {
      const wd = E.codeHours(P, x.codes[i], +x.staff.hours_per_day) > 0;
      if (wd) wk[weekOf(i)] = (wk[weekOf(i)] || 0) + 1;
      run = wd ? run + 1 : 0; maxRun = Math.max(maxRun, run);
    }
    return { maxWeek: Math.max.apply(null, Object.values(wk).concat([0])), maxRun };
  };
  const load = (rows, extra) => {
    w.grMonth = YM; w.grStore = 'Враца';
    w.grData = Object.assign({ setup: F.setup, staff: rows.map(r => r.s), rows: rows.map(r => ({ staff_id: r.s.id, letters: r.L.slice(), locked: {} })) }, extra || {});
    w.grRows = {}; rows.forEach(r => { w.grRows[r.s.id] = { letters: r.L.slice(), locked: {} }; });
    w.grSaved = {}; rows.forEach(r => { w.grSaved[r.s.id] = 1; });
    w.grPrev = null; w.grChanges = null; w.grRecalc();
  };
  ok('данни: 20 обикновени делника, празници в делник 24, 25, 28.12', reg.length === 20 && holWd.map(i => i + 1).join() === '24,25,28', reg.length + ' / ' + holWd.map(i => i + 1));

  // 16 работни дни (всеки пети делник — празен) по 10 ч. → 160 вътрешни (по 80 на договор).
  const L160 = empty(); reg.forEach((i, k) => { if (k % 5 !== 4) L160[i] = '10'; });
  const work16 = reg.filter((i, k) => k % 5 !== 4), free4 = reg.filter((i, k) => k % 5 === 4);

  section('1. 4 + 4, 16 дни × 10 ч., 160 вътрешни → официално 20 дни × 4 = 80 / 80 на договор');
  const [a1, b1] = pairRows(L160);
  ok('вътрешните — по 80 на договор (сбор 160)', a1.internal === 80 && b1.internal === 80, a1.internal + ' / ' + b1.internal);
  ok('официалният — 80 / 80 и на двата, diff 0', [a1, b1].every(x => x.official === 80 && x.target === 80 && x.diff === 0 && E.rowNormOk(x)), [a1, b1].map(x => x.official + '/' + x.target).join(' · '));
  ok('добавени са точно 4-те свободни делника — едни и същи на двата договора', a1.added.join() === free4.map(i => i + 1).join() && b1.added.join() === a1.added.join(), a1.added + ' / ' + b1.added);
  ok('…първият — Д5/1 („П“ за 4 ч.), вторият — Д5/2 („В“); в changed с added: true', a1.added.every(d => a1.codes[d - 1] === 'Д5/1' && b1.codes[d - 1] === 'Д5/2') && a1.changed.filter(c => c.added).length === 4 && a1.changed.every(c => !c.added || c.from === ''));
  ok('работният не е пипнат: before — без добавените, буквите — празни', a1.added.every(d => !a1.before[d - 1] && !L160[d - 1]));
  ok('ВТР чл. 19 на работния не вижда добавения ден (E.workedCode → празно)', a1.added.every(d => E.workedCode(a1, d - 1) === '') && E.workedCode(a1, work16[0]) === 'Д5/1');
  await guard('grRecalc чернова 160', () => load([{ s: A, L: L160 }, { s: B, L: E.pairLetters(L160, P) }]));
  let iss = [];
  await guard('grSubmitIssues 160', () => { iss = w.grSubmitIssues(); });
  ok('„Подай“ — без грешка за двойката', !iss.some(t => /Служител [ab]/.test(t)), iss.join(' | '));
  const snap160 = w.grSnapshot();
  ok('снимката при „Подай“ носи добавените дни и hours_fill: true', snap160.hours_fill === true && snap160.rows.every(r => r.official === 80 && free4.every(i => !!r.codes[i])), JSON.stringify(snap160.rows.map(r => r.official)));

  section('2. Същото със 153 вътрешни → 19 дни × 4 = 76 / 80, остава предупреждение');
  const L153 = L160.slice(); L153[work16[work16.length - 1]] = '3';
  const [a2, b2] = pairRows(L153);
  ok('вътрешните 76,5 на договор → floor(76,5 / 4) = 19 дни', a2.internal === 76.5 && b2.internal === 76.5, a2.internal);
  ok('официалният 76 / 80 на двата (16 + 3 добавени), не стигат 4 ч.', [a2, b2].every(x => x.official === 76 && x.target === 80 && x.diff === -4 && x.added.length === 3 && !E.rowNormOk(x)), [a2, b2].map(x => x.official + ' +' + x.added).join(' · '));
  ok('двата договора — едни и същи добавени дни', a2.added.join() === b2.added.join());
  await guard('grRecalc чернова 153', () => load([{ s: A, L: L153 }, { s: B, L: E.pairLetters(L153, P) }]));
  await guard('grSubmitIssues 153', () => { iss = w.grSubmitIssues(); });
  ok('„Подай“ спира: „76 … вместо 80 ч.“ за двата реда', iss.filter(t => /Служител [ab].*76.*вместо 80/.test(t)).length === 2, iss.join(' | '));

  section('3. Къде НЕ се добавя: празник, почивен ден, отсъствие, майчинство, след напускане, събота / неделя');
  // Много часове в малко дни (9 × 12 = 108 → 27 дни, таванът 20) — правилото иска всеки възможен ден.
  const few = () => { const L = empty(); reg.slice(0, 9).forEach(i => { L[i] = '12'; }); return L; };
  const xh = one(mk('h', 4), few());
  ok('празник: нито един добавен ден на 24, 25, 28.12; 80 / 80', xh.added.every(d => !M.holiday[d - 1]) && xh.official === 80 && xh.diff === 0, xh.added.join());
  ok('…и никога събота / неделя', xh.added.every(d => M.dow[d - 1] <= 5));
  const setX = Object.assign({}, F.setup, { extra_days: (F.setup.extra_days || []).concat([{ day: '2026-12-29', note: 'почивен' }]) });
  const xx = one(mk('x', 4), few(), setX);
  ok('почивен ден (grafik_extra_days 29.12) — не се добавя', xx.added.indexOf(29) < 0 && xx.added.length > 0, xx.added.join());
  // Отсъствие: седмицата 07–11.12 — Б (Б не е код с часове → седмицата е с 0 дни и е първа по реда).
  const LB = few(); for (let d = 7; d <= 11; d++) LB[d - 1] = 'Б';
  const LB2 = empty(); reg.slice(10, 19).forEach(i => { LB2[i] = '12'; }); for (let d = 7; d <= 11; d++) LB2[d - 1] = 'Б';
  const xb = one(mk('bb', 4), LB2);
  ok('отсъствие Б (07–11.12): нито ден там, нито съботата / неделята до него; 60 / 60', xb.added.every(d => d < 7 || d > 13) && xb.target === 60 && xb.official === 60, xb.added.join() + ' ' + xb.official + '/' + xb.target);
  // Отсъствия без официален код (Д, А, С, Н — буквата е там, кодът е празен) — денят не е свободен.
  const LD = few(); [[10, 'Д'], [11, 'А'], [14, 'С'], [15, 'Н']].forEach(([d, v]) => { LD[d - 1] = v; });
  const xd = one(mk('dd', 4), LD);
  ok('отсъствие с буква без код (Д 10, А 11, С 14, Н 15.12): нито ден там', [10, 11, 14, 15].every(d => xd.added.indexOf(d) < 0) && !xd.codes[9] && xd.added.length > 0, xd.added.join());
  const xm = one(mk('m', 4, { maternity_from: '2026-12-14', maternity_to: '2026-12-18' }), few());
  ok('майчинство (14–18.12): нито ден там', xm.added.every(d => d < 14 || d > 18) && xm.added.length > 0, xm.added.join());
  const xl = one(mk('l', 4, { left_on: '2026-12-18' }), few());
  ok('напуснал на 18.12: нито ден след това', xl.added.every(d => d <= 18) && xl.added.length > 0, xl.added.join());
  const xhire = one(mk('hh', 4, { hired_on: '2026-12-10' }), (() => { const L = empty(); reg.filter(i => i >= 9).slice(0, 6).forEach(i => { L[i] = '12'; }); return L; })());
  ok('назначен на 10.12: нито ден преди това', xhire.added.every(d => d >= 10) && xhire.added.length > 0, xhire.added.join());

  section('3б. Уточнения 1 и 2: таванът е нормата (без отсъствията); вътрешните — без „О = договорът“');
  // 5 делника „О“ + 10 делника по 5 ч.: вътрешните 50 (+ 5 × 4 за „О“ в сбора на реда = 70) → по часовете 50 / 4 = 12 дни.
  const LOv = empty(); reg.slice(0, 5).forEach(i => { LOv[i] = 'О'; }); reg.slice(5, 15).forEach(i => { LOv[i] = '5'; });
  const xo2 = one(mk('ov2', 4), LOv);
  ok('сборът на реда — 70 (с „О“), целта 80 − 5 × 4 = 60', xo2.internal === 70 && xo2.target === 60, xo2.internal + ' / ' + xo2.target);
  ok('официалният: floor(50 / 4) = 12 дни → 10 + 2 добавени = 48 / 60 (не 60 — отпускът не се брои два пъти)', xo2.added.length === 2 && xo2.official === 48, xo2.added.length + ' ' + xo2.official);
  ok('…никога в ден „О“', xo2.added.every(d => LOv[d - 1] === ''));

  section('4. Официалният остава законен: ≤ 5 дни в седмица (пон–нед), никога 7 поредни');
  // 03–06.12 (чет–нед) и 07–08.12 (пон–вт) — 6 поредни × 15 ч. = 90 → 22 дни → таванът 20: трябват 14, законни са точно 14.
  // Сряда 09.12 би дала 7 поредни → прескача се; 02.12 — също (02–08 = 7); 01.12 — да, но седмицата 30.11–06.12 става 5 → 02.12 и по нея не.
  const L57 = empty(); [3, 4, 5, 6, 7, 8].forEach(d => { L57[d - 1] = '15'; });
  const x57 = one(mk('r', 4), L57), lg = legal(x57);
  ok('седмица ≤ 5 работни дни и ≤ 6 поредни в официалния', lg.maxWeek <= 5 && lg.maxRun <= 6, JSON.stringify(lg) + ' +' + x57.added);
  ok('09.12 (7-ми пореден) — не; от 01–02.12 — само 01.12', x57.added.indexOf(9) < 0 && x57.added.filter(d => d <= 2).join() === '1', x57.added.join());
  ok('…а по-късен свободен делник от същата седмица — да (10.12 / 11.12)', x57.added.indexOf(10) >= 0 || x57.added.indexOf(11) >= 0, x57.added.join());
  ok('6 × 15 = 90 → таванът 20 дни: 6 + 14 добавени, 80 / 80', x57.added.length === 14 && x57.official === 80, x57.added.length + ' ' + x57.official);

  // Самата функция пази закона и когато нормата би позволила повече (target / вътрешни без таван): седмицата 14–20.12
  // с работени събота и неделя → най-много 3 делника в нея; поредицата — най-много 6.
  const cWk = empty(); cWk[18] = 'Д5/1'; cWk[19] = 'Д5/1';
  const lW = empty(); lW[18] = '12'; lW[19] = '12';
  const fW = E.hoursFill(P, M, mk('fw', 4), lW, {}, cWk.slice(), { hpd: 4, part: 0, lo: M.start, hi: M.end, target: 500, workInt: 500 });
  const cWk2 = cWk.slice(); fW.forEach(a => { cWk2[a[0]] = a[1]; });
  const lgW = legal({ codes: cWk2, staff: { hours_per_day: 4 } });
  ok('E.hoursFill без таван: всяка седмица ≤ 5, поредица ≤ 6; в 14–20.12 — 3 делника + събота и неделя', lgW.maxWeek === 5 && lgW.maxRun <= 6 && fW.filter(a => a[0] >= 13 && a[0] <= 17).length === 3, JSON.stringify(lgW) + ' ' + fW.map(a => a[0] + 1).sort((p, q) => p - q));

  section('5. Подреждане: първо седмицата с най-малко дни, в нея — най-ранният ден');
  const xo = one(mk('o', 4), (() => { const L = empty(); reg.slice(0, 4).forEach(i => { L[i] = '12'; }); return L; })());   // 48 ч. → 12 дни: 4 + 8
  const firstAdds = xo.added.slice();
  ok('48 ч. → 12 дни (4 + 8 добавени), 48 / 80', xo.added.length === 8 && xo.official === 48, xo.added.join());
  const order = E.hoursFill(P, M, mk('o', 4), (() => { const L = empty(); reg.slice(0, 4).forEach(i => { L[i] = '12'; }); return L; })(), {}, xo.before.slice(), { hpd: 4, part: 0, lo: M.start, hi: M.end, target: 80, workInt: 48 }).map(a => a[0] + 1);
  ok('редът на добавяне: първо празните седмици (най-ранният им делник — 07, 14, 21, 29.12), после пак по брой: 08, 15, 22, 30', order.join() === '7,14,21,29,8,15,22,30', order.join());
  ok('…E.hoursFill и computeRow дават едни и същи дни', order.slice().sort((p, q) => p - q).join() === firstAdds.join());

  section('6. Договор 8 ч. — без промяна; над нормата — без промяна; „разрешено под нормата“ — без добавяне');
  const L8 = empty(); reg.slice(0, 16).forEach(i => { L8[i] = 'ЗД'; });
  const x8 = one(mk('e', 8), L8), x8n = one(mk('e', 8), L8, null, { noHoursFill: true });
  ok('8 ч.: added празно, кодовете — същите като без правилото', !x8.added.length && x8.codes.join() === x8n.codes.join() && x8.official === x8n.official, x8.official + ' / ' + x8n.official);
  const Lover = empty(); reg.forEach(i => { Lover[i] = '10'; }); Lover[5] = '10'; Lover[6] = '10';   // 20 делника + събота и неделя → над нормата
  const xov = one(mk('ov', 4), Lover);
  const xovN = one(mk('ov', 4), Lover, null, { noHoursFill: true });
  ok('4 ч. над нормата: нищо добавено, правило 2 — както без правилото (80 / 80)', !xov.added.length && xov.official === 80 && xov.codes.join() === xovN.codes.join() && xov.removed.join() === xovN.removed.join(), xov.official + ' rm ' + xov.removed);
  const xu = one(mk('u', 4, { under_norm_ok: true, under_norm_reason: 'по решение' }), few());
  ok('„разрешено под нормата“: нищо добавено', !xu.added.length && xu.official === 36, xu.official);
  // Работил и в събота / неделя (5, 6, 12, 13.12) + 6 делника, всичко по 12 ч. = 120 → 30 дни по часовете, но таванът е 20 дни
  // (нормата): 10 от работния + 10 добавени = 80 / 80, нищо не се маха — не „добави повече, после махни по правило 2“.
  const LWe = empty(); [5, 6, 12, 13].forEach(d => { LWe[d - 1] = '12'; }); reg.slice(0, 6).forEach(i => { LWe[i] = '12'; });
  const xwe = one(mk('we', 4), LWe);
  ok('таванът е нормата: работил и в събота / неделя → 10 добавени, 80 / 80, без махане', xwe.added.length === 10 && xwe.official === 80 && !xwe.removed.length, xwe.added.length + ' ' + xwe.official + ' rm ' + xwe.removed);

  section('7. Подаден месец: без hours_fill в снимката — без промяна; с hours_fill — като снимката');
  const subm = snap => ({ status: 'submitted', month_row: { status: 'submitted', snapshot: snap } });
  await guard('grRecalc подаден преди правилото', () => load([{ s: A, L: L160 }, { s: B, L: E.pairLetters(L160, P) }], subm({ rows: [], work_days: 20, norm: 160 })));
  ok('подаден преди правилото (снимка без hours_fill): 64 / 80, нищо добавено — както досега', w.grCalc.rows.every(x => !x.added.length && x.official === 64), w.grCalc.rows.map(x => x.official).join());
  await guard('grRecalc подаден след правилото', () => load([{ s: A, L: L160 }, { s: B, L: E.pairLetters(L160, P) }], subm(snap160)));
  ok('подаден със снимка hours_fill: 80 / 80 — същото като снимката (Excel, присъствената)', w.grCalc.rows.every(x => x.official === 80 && x.added.join() === free4.map(i => i + 1).join()), w.grCalc.rows.map(x => x.official).join());
  await guard('grRecalc одобрен', () => load([{ s: A, L: L160 }, { s: B, L: E.pairLetters(L160, P) }], { status: 'approved', month_row: { status: 'approved', snapshot: { rows: [] } } }));
  ok('одобрен (снимка без hours_fill): без промяна', w.grCalc.rows.every(x => !x.added.length));

  section('8. Поправка на ТРЗ в добавен ден печели');
  const dAdd = free4[0] + 1;
  const fixes = [{ id: 'f1', staff_id: 'a', day: dAdd, code: '', reason: 'ТРЗ', by_email: 'trz@temax.bg' }];
  await guard('grRecalc подаден + поправка', () => { w.grOfficial = true; load([{ s: A, L: L160 }, { s: B, L: E.pairLetters(L160, P) }], Object.assign(subm(snap160), { fixes })); });
  const fa = w.grCalcById('a');
  ok('таблицата: добавеният ден е почивка (поправката), 76 / 80 с поправка на ТРЗ', fa.codes[dAdd - 1] === '' && fa.official === 76 && /с поправка на ТРЗ/.test(fa.message), fa.codes[dAdd - 1] + ' ' + fa.official + ' ' + fa.message);
  const fr = w.grFixApply(snap160.rows, fixes).filter(r => r.staff_id === 'a')[0];
  ok('снимката с поправката (Excel / присъствената): кодът на деня — празен', fr.codes[dAdd - 1] === '' && snap160.rows.filter(r => r.staff_id === 'a')[0].codes[dAdd - 1] === 'Д5/1');

  section('9. Мрежата: подсказка в официалния, работният — без жълто в празната клетка');
  await guard('grRecalc чернова за мрежата', () => load([{ s: A, L: L160 }, { s: B, L: E.pairLetters(L160, P) }]));
  const gridOf = off => { w.grOfficial = off; const dv = w.document.createElement('div'); dv.innerHTML = w.grGridHtml(); return dv; };
  let gO = null, gW = null;
  await guard('grGridHtml', () => { gO = gridOf(true); gW = gridOf(false); });
  const cellOf = (g, d) => { const r = w.grOrder.indexOf(w.grCalc.rows.indexOf(w.grCalcById('a'))); return g && g.querySelector('#gr-c-' + r + '-' + d); };
  const cO = cellOf(gO, free4[0]), cWe = cellOf(gW, free4[0]);
  ok('официален изглед: клетката показва Д5/1, подсказка „добавен в официалния — по часовете“', !!cO && cO.textContent.indexOf('Д5/1') === 0 && cO.getAttribute('title').indexOf(w.GR_ADDED_OFF) >= 0, cO && cO.getAttribute('title'));
  ok('работен изглед: клетката е празна, без жълто, подсказката казва кода в официалния', !!cWe && cWe.textContent === '' && !/fde68a/i.test(cWe.getAttribute('style')) && cWe.getAttribute('title').indexOf('в официалния: Д5/1') >= 0, cWe && cWe.outerHTML.slice(0, 300));
  w.grOfficial = false;

  section('10. Реалните часове (grafik-realni-chasove) не местят официалния');
  const rows10 = [{ staff: A, letters: L153, locked: {} }, { staff: B, letters: [], locked: {} }];
  const calc10 = E.computeMonth(F.setup, YM, rows10, null);
  const off0 = calc10.rows.map(x => x.codes.join() + '|' + x.official);
  const n10 = E.applyRealHours(F.setup, YM, rows10, null, calc10, [{ staff_id: 'a', day: work16[0] + 1, actual: '14', planned_letter: '10' }, { staff_id: 'a', day: free4[1] + 1, actual: '12', planned_letter: '' }]);
  ok('applyRealHours: работните полета се местят, кодовете / официалните часове — не', n10 === 1 && calc10.rows.map(x => x.codes.join() + '|' + x.official).join() === off0.join() && calc10.rows[0].intHours > 76.5, calc10.rows[0].intHours);

  report();
})().catch(e => { console.error(e); process.exit(1); });
