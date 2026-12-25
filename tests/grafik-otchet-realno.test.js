/* Работен график — две решения на Тенчо от 24.12.2026 (сесия grafik-dnes-7-dni-vatreshni-realno):
   А) обектът попълва „✅ Днес“ и „✎ Промени“ до 7 дни назад (дотогава 2); сървърът — handler.test.ts („2А …“).
   Б) „📤 Месечен отчет по хора“: „Вътрешни по план (ч.)“ (снимката) и „Вътрешни реално (ч.)“ — по него се плаща:
      ден с ред в „Днес“ / „Промени“ — по реалното (отсъствие 0), ден без ред — по плана; чернова — реално = план.
      Платеният отпуск се брои: „О“ — договорът, „О4“ — 4 ч., еднакво по план и от „Днес“ (второто решение от 24.12).
   Декември 2026, обезличени хора; смените — по „Смени и букви“ на Козлодуй (ЗД/1 10,5; в неделя 9; К 11).
   Мутационна проверка (24.12.2026, базата зелена): 27 от 27 убити, оцелял няма — Б не вади / отсъствията се прескачат;
   числото два пъти / и в плана; реално = план; планът не се вади; плановата „О“ винаги 0 / винаги 8; „О“ през „Днес“ = 0 / винаги 8, плановата „О“ в стара снимка
   липсва / два пъти / от поправките на ТРЗ / от О4 на втория; двойките не се подават, вторият не следва числото, назначението му се пренебрегва; разменени колони; липсваща ширина; черновата
   брои промени; прозорец 2 и 8 — в браузъра (тук) и на сървъра (handler.test.ts, deno — извън npm test).
   25.12.2026 (5а): отсъствие / почивка от поправка на ТРЗ в ден без ред — мутации 12 от 12 убити, оцелял няма: поправката не се брои /
   бие реда, работен код се брои, О4 и почивката — не, планът празен / от съседния ден, was — в двигателя и от браузъра, вторият договор.
   node tests/grafik-otchet-realno.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const { boot, ok, guard, section, report, ticks } = require('../.claude/skills/tmax-jsdom-test/harness');
const ROOT = path.resolve(process.argv[2] || '.');
const E = require(path.join(ROOT, 'grafik-engine.js'));
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));
const YM = '2026-12', M = E.monthInfo(YM, []);
const LM = F.setup.letter_map.filter(r => ['ЗД/1', 'К'].indexOf(r.letter) < 0).concat(
  ['З1', 'З2', 'Л', 'Н'].reduce((a, k) => a.concat([{ letter: 'ЗД/1', day_kind: k, hours_per_day: null, code: k === 'Н' ? 'Д6/1' : 'Д5/З', internal_hours: k === 'Н' ? 9 : 10.5 },
    { letter: 'К', day_kind: k, hours_per_day: null, code: 'К', internal_hours: 11 }]), []));
const SETUP = Object.assign({}, F.setup, { letter_map: LM, extra_days: [], missing: [], sectors: [] });
const LET = Array.from({ length: 31 }, (_, i) => M.dow[i] <= 5 ? 'П' : '');   // 23 делника × 8 = 184
const MGR = { id: 'u-m', email: 'mgr@temax.bg', display_name: 'Управител', role: 'manager', store_name: 'Козлодуй' };
const st = (id, hpd, x) => Object.assign({ id, store_name: 'Козлодуй', short_name: id, full_name: id, contract_title: '', sector_id: null, hours_per_day: hpd, sort_order: 1, hired_on: null, left_on: null }, x || {});
const ch = (sid, day, planned, actual) => ({ staff_id: sid, day, planned_letter: planned, actual, trip_store: actual === 'К' ? 'Враца' : null });

(async () => {
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: MGR, data: {}, confirm: true, globals: { currentSession: 's.s' } });
  const w = h.w, HD = w.GR_PEOPLE_HEAD, iP = HD.indexOf('Вътрешни по план (ч.)'), iR = HD.indexOf('Вътрешни реално (ч.)'), iN = HD.indexOf('Три имена');
  // staff + букви → снимката, както при „Подай“ (int_hours от двигателя), после моделът на отчета.
  const calcOf = (staff, letters) => E.computeMonth(SETUP, YM, staff.map(s => ({ staff: s, letters: letters[s.id] || LET, locked: {} })), null).rows;
  const snapOf = (staff, letters) => calcOf(staff, letters).map(x => ({ staff_id: x.staff.id, full_name: x.staff.id, hours_per_day: x.staff.hours_per_day, codes: x.codes,
    target: x.target, diff: x.diff, norm: x.norm, int_hours: x.intHours, int_target: x.intTarget, norm_internal: x.normInternal, trz_rules: true, trz_days: true }));
  const filed = (rows, changes, x) => w.grPeopleModel({ stores: [Object.assign({ store: 'Козлодуй', company: 'Т', status: 'approved', filed: true, setup: SETUP, snapshot: { rows, hours_fill: true }, changes }, x || {})] }, YM);
  const pr = (m, id) => { const r = m.rows.filter(r0 => r0[iN] === id)[0]; return r && [r[iP], r[iR]].join(' / '); };
  const A = st('А', 8), L1 = LET.slice(); L1[15] = 'ЗД/1'; L1[19] = 'ЗД/1'; L1[21] = 'О';   // 16.12 — ср; 20.12 — нд; 22.12 — планов отпуск
  const S1 = snapOf([A], { 'А': L1 });                               // 184 + 2,5 + 9 = 195,5 (О = 8)
  const one = c => pr(filed(S1, c), 'А');

  section('1. Колоните');
  ok('„Вътрешни реално“ е веднага след „по план“, после „Вътрешна цел“; старата „Вътрешни (ч.)“ я няма', iP > 0 && iR === iP + 1 && HD[iR + 1] === 'Вътрешна цел (ч.)' && HD.indexOf('Вътрешни (ч.)') < 0, HD.join('|'));
  ok('редът има толкова клетки, колкото заглавията', filed(S1, []).rows[0].length === HD.length);
  {
    const src = fs.readFileSync(path.join(ROOT, 'grafik.js'), 'utf8'), m = src.match(/var W = \[([\d, ]+)\]\.concat\(GR_PEOPLE_ABS[\s\S]*?concat\(\[([\d, ]+)\]\)/);
    const W = m ? m[1].split(',').map(Number) : [], n = W.length + w.GR_PEOPLE_ABS.length * 2 + (m ? m[2].split(',').length : 0);
    ok('ширините в Excel — една на колона; двете „Вътрешни“ са еднакви', n === HD.length && W[iP] === W[iR], n + ' / ' + HD.length);
  }

  section('2. Един договор — ден по ден');
  ok('без промени — реално = план', one([]) === '195.5 / 195.5', one([]));
  ['Б', 'НО', 'Н', 'С', 'Д', 'А', 'Майч', 'почивка'].forEach(a => ok('„' + a + '“ вместо ЗД/1 → −10,5', one([ch('А', 16, 'ЗД/1', a)]) === '195.5 / 185', one([ch('А', 16, 'ЗД/1', a)])));
  ok('О вместо ЗД/1 → −2,5 (отпускът е 8 ч.); в неделя (9) → −1', one([ch('А', 16, 'ЗД/1', 'О')]) === '195.5 / 193' && one([ch('А', 20, 'ЗД/1', 'О')]) === '195.5 / 194.5', one([ch('А', 16, 'ЗД/1', 'О')]));
  ok('О4 вместо П → −4 (4 ч.)', one([ch('А', 1, 'П', 'О4')]) === '195.5 / 191.5');
  ok('Б в неделя → −9 (часовете са по вида ден)', one([ch('А', 20, 'ЗД/1', 'Б')]) === '195.5 / 186.5');
  ok('10,5 вместо П → +2,5 (веднъж)', one([ch('А', 1, 'П', '10,5')]) === '195.5 / 198', one([ch('А', 1, 'П', '10,5')]));
  ok('ЗД/1 вместо П → +2,5', one([ch('А', 1, 'П', 'ЗД/1')]) === '195.5 / 198');
  ok('П в почивен ден (съботата 5.12) → +8', one([ch('А', 5, '', 'П')]) === '195.5 / 203.5');
  ok('К вместо П → 11 ч., +3', one([ch('А', 1, 'П', 'К')]) === '195.5 / 198.5');
  ok('дошъл в планов отпуск (О → П): 8 вместо 8 → 0', one([ch('А', 22, 'О', 'П')]) === '195.5 / 195.5');
  ok('планов отпуск → Б: −8', one([ch('А', 22, 'О', 'Б')]) === '195.5 / 187.5');
  ok('няколко дни се сумират', one([ch('А', 16, 'ЗД/1', 'Б'), ch('А', 1, 'П', '10,5'), ch('А', 5, '', 'П')]) === '195.5 / 195.5');
  ok('промяна на друг човек не пипа реда', one([ch('Х', 16, 'ЗД/1', 'Б')]) === '195.5 / 195.5');
  ok('примерът от 24.12: шест дни Б (4 × 10,5 + 9 + 7 = 58): 184,5 → 126,5',
    pr(filed([Object.assign({}, S1[0], { int_hours: 184.5 })], [16, 18, 19, 23].map(d => ch('А', d, 'ЗД/1', 'Б')).concat([ch('А', 20, '9', 'Б'), ch('А', 24, '7', 'Б')]).map(c => c.day === 19 ? Object.assign(c, { planned_letter: 'ЗД/1' }) : c)), 'А') === '184.5 / 126.5');

  section('2а. Платен отпуск — еднакво по план и през „Днес“');
  {
    // Един и същи ден (16.12): веднъж буквата е в графика, веднъж денят е П и отсъствието идва от „Днес“.
    const real = r => +r.split(' / ')[1], withL = l => { const x = LET.slice(); x[15] = l; return x; };
    const both = (l, hf) => [snapOf([A], { 'А': withL(l) }), snapOf([A], { 'А': withL('П') })].map((s, i) => {
      if (!hf) s = s.map(r => Object.assign({}, r, { int_hours: r.int_hours - (i === 0 && l === 'О' ? 8 : 0) }));   // преди 22.12 плановата „О“ е 0 в снимката
      return real(pr(filed(s, i ? [ch('А', 16, 'П', l)] : [], { snapshot: { rows: s, hours_fill: hf } }), 'А'));
    }).join(' = ');
    ok('О: 184 = 184 (8 ч.) — нова снимка и снимка отпреди 22.12', both('О', true) === '184 = 184' && both('О', false) === '184 = 184', both('О', true) + ' | ' + both('О', false));
    ok('О4: 180 = 180 (4 ч.) — в двете', both('О4', true) === '180 = 180' && both('О4', false) === '180 = 180', both('О4', true) + ' | ' + both('О4', false));
    ok('Б: 176 = 176 (0 ч.) — в двете', both('Б', true) === '176 = 176' && both('Б', false) === '176 = 176', both('Б', true) + ' | ' + both('Б', false));
    ok('НО: 176 = 176 (0 ч.)', both('НО', true) === '176 = 176', both('НО', true));
  }

  section('3. Стари снимки и чернова');
  {
    const old = c => pr(filed([Object.assign({}, S1[0], { int_hours: 187.5 })], c, { snapshot: { rows: [Object.assign({}, S1[0], { int_hours: 187.5 })], hours_fill: false } }), 'А');
    ok('снимка преди 22.12 (без hours_fill), без промени: плановата „О“ е 0 в „по план“, 8 в „реално“', old([]) === '187.5 / 195.5', old([]));
    const fx = pr(filed([Object.assign({}, S1[0], { int_hours: 187.5 })], [], { snapshot: { rows: [Object.assign({}, S1[0], { int_hours: 187.5 })], hours_fill: false }, fixes: [{ staff_id: 'А', day: 1, code: 'О' }] }), 'А');
    ok('поправка на ТРЗ в официалния не мести отпуска', fx === '187.5 / 195.5', fx);
    ok('същата снимка: О → П — 8 ч., О → Б — 0', old([ch('А', 22, 'О', 'П')]) === '187.5 / 195.5' && old([ch('А', 22, 'О', 'Б')]) === '187.5 / 187.5', old([ch('А', 22, 'О', 'П')]));
    const r0 = Object.assign({}, S1[0]); delete r0.int_hours;
    ok('снимка без int_hours — и двете празни', pr(filed([r0], [ch('А', 16, 'ЗД/1', 'Б')]), 'А') === ' / ');
    const d = w.grPeopleModel({ stores: [{ store: 'Козлодуй', company: 'Т', status: 'draft', filed: false, setup: SETUP, staff: [A], rows: [{ staff_id: 'А', letters: L1, locked: {} }], changes: [ch('А', 16, 'ЗД/1', 'Б')] }] }, YM);
    ok('чернова — реално = по план (дори да дойдат промени)', pr(d, 'А') === '195.5 / 195.5' && d.draft[0] === true, pr(d, 'А'));
  }

  section('4. Два договора 4 + 4 — денят е на човека');
  {
    const P1 = st('П1', 4, { pair_id: 'p', pair_part: 1 }), P2 = st('П2', 4, { pair_id: 'p', pair_part: 2, sort_order: 2 });
    const SP = snapOf([P1, P2], { 'П1': LET, 'П2': LET.map(l => l ? 'В' : '') }), pairs = [{ first: 'П1', second: 'П2', from: '', to: '' }];
    const two = (c, p) => { const m = filed(SP, c, { pairs: p || pairs }); return pr(m, 'П1') + ' + ' + pr(m, 'П2'); };
    ok('план 92 + 92', two([]) === '92 / 92 + 92 / 92', two([]));
    ok('Б на двата реда → −4 и −4', two([ch('П1', 1, 'П', 'Б'), ch('П2', 1, 'В', 'Б')]) === '92 / 88 + 92 / 88');
    ok('О на двата реда през „Днес“ → 4 + 4 = 8, без разлика', two([ch('П1', 1, 'П', 'О'), ch('П2', 1, 'В', 'О')]) === '92 / 92 + 92 / 92', two([ch('П1', 1, 'П', 'О'), ch('П2', 1, 'В', 'О')]));
    ok('О4 през „Днес“ (вторият — „О“) → 4 ч. за човека', two([ch('П1', 1, 'П', 'О4'), ch('П2', 1, 'В', 'О')]) === '92 / 92 + 92 / 88', two([ch('П1', 1, 'П', 'О4'), ch('П2', 1, 'В', 'О')]));
    {
      // Стара снимка: планова О на 1.12 (4 + 4) и О4 на 2.12 (4 ч. при първия, „О“ на втория е 0).
      const o1 = LET.slice(), o2 = LET.map(l => l ? 'В' : ''); o1[0] = 'О'; o2[0] = 'О'; o1[1] = 'О4'; o2[1] = 'О';
      const so = snapOf([P1, P2], { 'П1': o1, 'П2': o2 }).map(r => Object.assign({}, r, { int_hours: r.staff_id === 'П1' ? 88 : 84 }));
      const m = filed(so, [], { pairs, snapshot: { rows: so, hours_fill: false } }), t = pr(m, 'П1') + ' + ' + pr(m, 'П2');
      ok('стара снимка: планова О → 4 + 4; „О“ на втория от О4 не се брои', t === '88 / 92 + 84 / 88', t);
    }
    ok('число 10 (само на първия ред) → 5 + 5, човекът е с 10, не 14', two([ch('П1', 1, 'П', '10')]) === '92 / 93 + 92 / 93', two([ch('П1', 1, 'П', '10')]));
    ok('К на двата → 5,5 + 5,5 = 11', two([ch('П1', 1, 'П', 'К'), ch('П2', 1, 'В', 'К')]) === '92 / 93.5 + 92 / 93.5', two([ch('П1', 1, 'П', 'К'), ch('П2', 1, 'В', 'К')]));
    ok('П в почивен ден → +4 и +4', two([ch('П1', 5, '', 'П'), ch('П2', 5, '', 'В')]) === '92 / 96 + 92 / 96');
    ok('вторият договор — от 10.12: число 10 на 1.12 е цялото на първия', two([ch('П1', 1, 'П', '10')], [{ first: 'П1', second: 'П2', from: '2026-12-10', to: '' }]) === '92 / 98 + 92 / 92', two([ch('П1', 1, 'П', '10')], [{ first: 'П1', second: 'П2', from: '2026-12-10', to: '' }]));
  }

  section('5. Другите колони и присъствената — без промяна от числото; „Вътрешна цел“ не мърда');
  {
    const a = filed(S1, []).rows[0], b = filed(S1, [ch('А', 1, 'П', '10,5')]).rows[0];
    ok('число: разлика има само в „Вътрешни реално“', a.every((v, i) => i === iR ? v !== b[i] : v === b[i]));
    const c = filed(S1, [ch('А', 16, 'ЗД/1', 'Б')]).rows[0];
    ok('Б: „по план“ и „Вътрешна цел“ са същите', a[iP] === c[iP] && a[iR + 1] === c[iR + 1]);
  }

  section('5а. Поправка на ТРЗ с отсъствие / почивка в ден без ред (решение на Тенчо 25.12.2026, заради заплатите)');
  {
    const fx = (d, code, id) => ({ staff_id: id || 'А', day: d, code });
    const T = (fixes, c, x) => pr(filed(S1, c || [], Object.assign({ fixes, letters: { 'А': L1 }, work_was: [] }, x || {})), 'А');
    ok('Б върху смяна (ЗД/1) → −10,5; „по план“ е същото', T([fx(16, 'Б')]) === '195.5 / 185', T([fx(16, 'Б')]));
    ok('О върху ЗД/1 → −2,5: денят е по договора (8 ч.); върху П → без разлика', T([fx(16, 'О')]) === '195.5 / 193' && T([fx(1, 'О')]) === '195.5 / 195.5', T([fx(16, 'О')]));
    ok('О4 върху П → 4 ч.', T([fx(1, 'О4')]) === '195.5 / 191.5', T([fx(1, 'О4')]));
    ['Н', 'С', 'Д', 'А', E.MATERNITY, ''].forEach(a => ok('„' + (a || 'почивка') + '“ върху ЗД/1 → 0 ч.', T([fx(16, a)]) === '195.5 / 185', T([fx(16, a)])));
    ok('същото число, както от „Днес“ (Б, О, О4, почивка)', [['Б', 'Б'], ['О', 'О'], ['О4', 'О4'], ['', 'почивка']].every(p => T([fx(16, p[0])]) === one([ch('А', 16, 'ЗД/1', p[1])])));
    ok('ред в „Днес“ + поправка: по реда (дошъл 10,5; Б от ТРЗ не се брои)', T([fx(16, 'Б')], [ch('А', 16, 'ЗД/1', 'П')]) === '195.5 / 193' && T([fx(16, 'О')], [ch('А', 16, 'ЗД/1', 'Б')]) === '195.5 / 185', T([fx(16, 'Б')], [ch('А', 16, 'ЗД/1', 'П')]));
    ok('работен код от ТРЗ — не се брои', T([fx(16, 'Д3/З')]) === '195.5 / 195.5');
    ok('почивка в ден, който и без това е почивен → без разлика', T([fx(5, '')]) === '195.5 / 195.5');
    ok('Б върху планов отпуск → −8 (нова снимка)', T([fx(22, 'Б')]) === '195.5 / 187.5', T([fx(22, 'Б')]));
    const oldS = fixes => { const r = [Object.assign({}, S1[0], { int_hours: 187.5 })]; return T(fixes, [], { snapshot: { rows: r, hours_fill: false } }); };
    ok('снимка преди 22.12: планов отпуск, потвърден с О — 8 ч. веднъж; сменен с Б — 0', oldS([fx(22, 'О')]) === '187.5 / 195.5' && oldS([fx(22, 'Б')]) === '187.5 / 187.5', oldS([fx(22, 'О')]) + ' | ' + oldS([fx(22, 'Б')]));
    ok('след „Приложи“ дошъл на П (редът носи план О): 8 срещу подадената ЗД/1 → −2,5', T([fx(16, 'О')], [ch('А', 16, 'О', 'П')], { work_was: [{ staff_id: 'А', day: 16, was: 'ЗД/1' }] }) === '195.5 / 193', T([fx(16, 'О')], [ch('А', 16, 'О', 'П')], { work_was: [{ staff_id: 'А', day: 16, was: 'ЗД/1' }] }));
    const a = filed(S1, []).rows[0], b = filed(S1, [], { letters: { 'А': L1 }, fixes: [fx(16, 'Б')] }).rows[0];
    ok('„Вътрешни по план“ и „Вътрешна цел“ — без промяна', a[iP] === b[iP] && a[iR + 1] === b[iR + 1] && a[iR] !== b[iR]);
    const P1 = st('П1', 4, { pair_id: 'p', pair_part: 1 }), P2 = st('П2', 4, { pair_id: 'p', pair_part: 2, sort_order: 2 }), LV = LET.map(l => l ? 'В' : '');
    const SP = snapOf([P1, P2], { 'П1': LET, 'П2': LV });
    const two = (fixes, c) => { const m = filed(SP, c || [], { pairs: [{ first: 'П1', second: 'П2', from: '', to: '' }], fixes, letters: { 'П1': LET, 'П2': LV }, work_was: [] }); return pr(m, 'П1') + ' + ' + pr(m, 'П2'); };
    ok('два договора, Б от ТРЗ на двата → −4 и −4; само на единия → само той', two([fx(1, 'Б', 'П1'), fx(1, 'Б', 'П2')]) === '92 / 88 + 92 / 88' && two([fx(1, 'Б', 'П2')]) === '92 / 92 + 92 / 88' && two([fx(1, 'Б', 'П1')]) === '92 / 88 + 92 / 92', two([fx(1, 'Б', 'П2')]));
    ok('два договора: число 10 на първия + Б от ТРЗ на двата → по реда, 5 + 5', two([fx(1, 'Б', 'П1'), fx(1, 'Б', 'П2')], [ch('П1', 1, 'П', '10')]) === '92 / 93 + 92 / 93', two([fx(1, 'Б', 'П1'), fx(1, 'Б', 'П2')], [ch('П1', 1, 'П', '10')]));
    const N1 = LET.slice(); N1[0] = '10'; const SN = snapOf([P1, P2], { 'П1': N1, 'П2': LV });
    const m2 = filed(SN, [], { pairs: [{ first: 'П1', second: 'П2', from: '', to: '' }], fixes: [fx(1, 'Б', 'П2')], letters: { 'П1': N1, 'П2': LV }, work_was: [] }), t2 = pr(m2, 'П1') + ' + ' + pr(m2, 'П2');
    ok('план 10 на първия (5 + 5), Б от ТРЗ само на втория → −5', t2 === '93 / 93 + 93 / 88', t2);
  }

  section('6. Прозорецът на обекта — 7 дни назад („днес“ = 24.12.2026)');
  {
    const RD = w.Date;
    w.Date = class extends RD { constructor(...a) { if (a.length) super(...a); else super(2026, 11, 24, 12, 0, 0); } };
    w.grMonth = YM; w.grMe = { kind: 'manager', stores: [{ name: 'Козлодуй', can_edit: true, in_scope: true }] };
    ok('17.12 (−7) — да; 16.12 (−8) — не; 24.12 и 25.12 — да', w.grChInWin(17) === true && w.grChInWin(16) === false && w.grChInWin(24) === true && w.grChInWin(25) === true);
    w.grMe = { kind: 'regional' }; ok('регионалният — и 1.12', w.grChInWin(1) === true);
    w.grMe = { kind: 'admin' }; ok('admin — и 1.12', w.grChInWin(1) === true);
    w.grMe = { kind: 'manager', stores: [{ name: 'Козлодуй', can_edit: true, in_scope: true }] };
    const ts = fs.readFileSync(path.join(ROOT, 'supabase', 'functions', 'grafik-api', 'handler.ts'), 'utf8'), m = ts.match(/export const STORE_BACK_DAYS = (\d+);/);
    ok('браузърът и grafik-api — едно и също число (7)', !!m && +m[1] === 7 && w.GR_STORE_BACK_DAYS === 7, m && m[1]);

    // Формулярът „✎ Промени“: реални часове 10,5 за −7 тръгват към сървъра; за −8 — отказ в браузъра.
    const sent = [];
    w.grApi = (a, b) => { sent.push(Object.assign({ action: a }, b)); return Promise.resolve({ ok: true, data: { ok: true, row: Object.assign({ id: 'c1' }, b), rows: [], names: {}, trip_stores: [] } }); };
    w.grStore = 'Козлодуй'; w.grChanges = [];
    w.grData = { month_row: { id: 'm', status: 'submitted', snapshot: { rows: S1 } }, status: 'submitted', setup: SETUP, staff: [A], rows: [{ staff_id: 'А', letters: L1, locked: {} }], can_edit: false };
    w.grCalc = E.computeMonth(SETUP, YM, [{ staff: A, letters: L1, locked: {} }], null);
    await guard('grChOpen', () => w.grChOpen('')); await ticks(2);
    const D = w.document, set = (id, v) => { D.getElementById(id).value = v; }, tries = async day => {
      if (!D.getElementById('gr-ch-modal')) { w.grChOpen(''); await ticks(2); }
      set('gr-ch-staff', 'А'); set('gr-ch-day', String(day)); set('gr-ch-hours', '10,5'); set('gr-ch-reason', 'остана за стоката');
      const n = sent.length; w.grChSave(''); await ticks(4); return sent.slice(n).filter(c => c.action === 'changes_save');
    };
    if (!D.getElementById('gr-ch-modal')) { w.grChOpen(''); await ticks(2); }
    const opt = d => { const o = Array.from(D.getElementById('gr-ch-day').options).filter(x => x.value === String(d))[0]; return o ? o.textContent : ''; };
    ok('в списъка: 16.12 е „само отсъствие“, 17.12 — не', /само отсъствие/.test(opt(16)) && !!opt(17) && !/само отсъствие/.test(opt(17)), opt(16) + ' | ' + opt(17));
    const t0 = h.calls.toast.length, r8 = await tries(16);
    ok('−8 (16.12), 10,5 ч. → отказ с „днес − 7“, без заявка', r8.length === 0 && /преди днес − 7/.test(h.calls.toast.slice(t0).join(' ')), h.calls.toast.slice(t0).join(' '));
    const r7 = await tries(17);
    ok('−7 (17.12), 10,5 ч. → записва се', r7.length === 1 && r7[0].day === 17 && r7[0].actual === '10,5', JSON.stringify(r7) + ' ' + h.calls.toast.slice(-1));
    w.Date = RD;
  }
  report();
})();
