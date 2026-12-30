/* Работен график — смените по режима (решение на Тенчо 23.12.2026, сесия grafik-smeni-po-rezhim; ВТР чл. 18–19).
   1) Цял ден: „ЗД“ = „ЗД/1“ — З1 → Д5/З 10,5 ч., З2 → Д4/З 10 ч., Л → Д4/Л 11 ч., неделя → Д6/1. Редовете се четат от
      grafik-smeni-po-rezhim-data.sql (не са преписани тук) — миграцията и кодът се проверяват заедно.
   2) „П“ при договор 8 ч. — порталът дели първа / втора (GrafikEngine.splitShifts); „М“ — първа, „В“ — втора.
   3) Подаден месец без regime_shifts — както досега; с него — по снимката; поправка на ТРЗ печели.
   Мутации (сверени 23.12.2026, списъкът — в claude/log/2026-12-23-grafik-smeni-po-rezhim.md).
   node tests/grafik-smeni-po-rezhim.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const E = require(path.join(ROOT, 'grafik-engine.js'));
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));
const clone = o => JSON.parse(JSON.stringify(o));

/* ── Картата: заварената (23.12.2026) и новата — старата + миграцията ── */
const row = (letter, day_kind, code, ih) => Object.assign({ letter, day_kind, code, hours_per_day: null }, ih ? { internal_hours: ih } : {});
const OLD_ZD = [row('ЗД', 'З1', 'Д4/З'), row('ЗД', 'З2', 'Д4/З'), row('ЗД', 'Л', 'Д4/Л'), row('ЗД', 'Н', 'Д6/1', 9),
  row('ЗД/1', 'З1', 'Д5/З', 10.5), row('ЗД/1', 'Н', 'Д6/1', 9)];
const SQL = fs.readFileSync(path.join(ROOT, 'grafik-smeni-po-rezhim-data.sql'), 'utf8');
const DOWN = fs.readFileSync(path.join(ROOT, 'grafik-smeni-po-rezhim-data-down.sql'), 'utf8');
function migrate(lm) {
  const out = clone(lm);
  SQL.split(/update public\.grafik_letter_map/).slice(1).forEach(u => {
    const set = u.split(/\bwhere\b/)[0], wh = u.split(/\bwhere\b/)[1].split(';')[0];
    const L = wh.match(/letter = '([^']+)'/)[1], dk = wh.match(/day_kind = '([^']+)'/)[1];
    const r = out.filter(x => x.letter === L && x.day_kind === dk && !x.hours_per_day && !x.store)[0];
    const c = set.match(/code = '([^']+)'/), ih = set.match(/internal_hours = ([\d.]+)/);
    if (c) r.code = c[1];
    r.internal_hours = +ih[1];
  });
  const ins = SQL.match(/\(vtr, '[^']+', '[^']+', '[^']+',\s*[\d.]+|\(vtr, '[^']+', '[^']+',\s+'[^']+',\s*[\d.]+/g) || [];
  ins.forEach(t => { const m = t.match(/'([^']+)',\s*'([^']+)',\s*'([^']+)',\s*([\d.]+)/); out.push(row(m[1], m[2], m[3], +m[4])); });
  return out;
}
const BASE = ET.setups['2026-11'].letter_map.filter(l => l.letter !== 'ЗД' && l.letter !== 'ЗД/1');
const OLD_LM = BASE.concat(OLD_ZD), NEW_LM = migrate(OLD_LM);
// Правилата отпреди 30.12.2026 — по тях се отваря подаден преди това месец (E.filedRules); новите — в grafik-pravila-trz.test.js.
const setup = (season, lm) => E.filedRules(Object.assign({}, clone(ET.setups['2026-11']), { season, letter_map: clone(lm || NEW_LM), extra_days: [], day_codes: [], hours_codes: [] }), []);

/* Януари 2027: 1 — петък (празник); 4 — понеделник; Великден е по-късно → делниците 4–29 са обикновени. */
const YM = '2027-01', DAYS = 31;
const person = (id, letters, more) => ({ staff: Object.assign({ id, hours_per_day: 8, sort_order: 0 }, more || {}), letters, locked: {} });
const put = map => { const a = new Array(DAYS).fill(''); Object.keys(map).forEach(d => { a[d - 1] = map[d]; }); return a; };
const range = (a, b, L) => { const o = {}; for (let d = a; d <= b; d++) o[d] = L; return o; };
// Две седмици П (4–8 и 11–15) + седмица О / останалото; „разрешено под нормата“ — без изравняване, за да се гледа самото деление.
const UN = { under_norm_ok: true, under_norm_reason: 'тест' };
const two = () => put(Object.assign({}, range(4, 8, 'П'), range(11, 15, 'П')));
const month = (s, rows, prev, opts, ym) => E.computeMonth(s, ym || YM, rows, prev || null, opts);
const at = (c, d) => c.rows.map(x => x.codes[d - 1]).join(' ');
const count = (c, d, code) => c.rows.filter(x => x.codes[d - 1] === code).length;

(async function () {
  section('Миграцията: цял ден по режима');
  {
    const zd = L => NEW_LM.filter(r => r.letter === L).map(r => r.day_kind + ':' + r.code + ':' + (r.internal_hours || '')).sort().join(' | ');
    ok('ЗД: З1 Д5/З 10,5 · З2 Д4/З · Л Д4/Л 11 · неделя Д6/1', zd('ЗД') === ['З1:Д5/З:10.5', 'З2:Д4/З:', 'Л:Д4/Л:11', 'Н:Д6/1:9'].sort().join(' | '), zd('ЗД'));
    ok('ЗД/1: същите кодове, вкл. новите З2 и Л', zd('ЗД/1') === ['З1:Д5/З:10.5', 'З2:Д4/З:10', 'Л:Д4/Л:11', 'Н:Д6/1:9'].sort().join(' | '), zd('ЗД/1'));
    ok('rollback-ът маха двата реда и връща Д4/З', /delete from public\.grafik_letter_map/.test(DOWN) && /set code = 'Д4\/З', internal_hours = null/.test(DOWN) && /n <> 2/.test(DOWN));
    [['З1', 'Д5/З', 10.5], ['З2', 'Д4/З', 10], ['Л', 'Д4/Л', 11]].forEach(([se, code, h]) => {
      const P = E.prepare(setup(se));
      ['ЗД', 'ЗД/1'].forEach(L => {
        ok(se + ': ' + L + ' → ' + code + ', ' + h + ' ч. в официалния и в работния', E.officialCode(P, L, 1, 8, '2027-01-04') === code && E.codeHours(P, code) === h && E.internalHours(P, L, 8, 1) === h,
          [E.officialCode(P, L, 1, 8, '2027-01-04'), E.internalHours(P, L, 8, 1)]);
        ok(se + ': ' + L + ' в неделя → Д6/1, 9 ч.', E.officialCode(P, L, 7, 8, '2027-01-03') === 'Д6/1' && E.internalHours(P, L, 8, 7) === 9);
      });
    });
    ok('Зима 1: Д4/З не е и стъпка в изравняването (ТРЗ: „неприложима смяна за работния режим“)',
      E.prepare(setup('З1')).mid === null && E.moves(E.prepare(setup('З1')), 'Д1/З', 1).map(m => m[1]).join() === 'Д5/З');
    const c = month(setup('З1'), [person('a', put(Object.assign({}, range(4, 8, 'ЗД'), range(11, 15, 'ЗД/1'), range(18, 22, 'П'))))]);
    ok('Зима 1, цял месец: никъде Д4/З', c.rows[0].codes.indexOf('Д4/З') < 0, c.rows[0].codes.join());
  }

  section('Числото „10“: Д4/З само в Зима 2');
  {
    // Таблицата — от файла, с който е пусната; новата — с replace-а от миграцията.
    const H0 = fs.readFileSync(path.join(ROOT, 'grafik-hours-codes-data.sql'), 'utf8').match(/'(\[\{.*\}\])'/)[1];
    const rp = s => { const m = s.match(/replace\(value, '([^']+)', '([^']+)'\)/); return v => v.split(m[1]).join(m[2]); };
    const H1 = rp(SQL)(H0), hs = (se, h, lm) => Object.assign(setup(se, lm), { hours_codes: JSON.parse(h) });
    ok('миграцията мени само реда за 10; rollback-ът го връща дословно', H1 !== H0 && rp(DOWN)(H1) === H0 &&
      JSON.parse(H1).filter((r, i) => JSON.stringify(r) !== JSON.stringify(JSON.parse(H0)[i])).map(r => r.hours + r.code + r.days).join() === '10Д4/ЗЗ2', H1);
    const off = (se, h, v, w, hpd) => E.officialCode(E.prepare(hs(se, h)), v, w, hpd || 8, w === 7 ? '2027-01-10' : '2027-01-04');
    ok('Зима 2: 10 → Д4/З', off('З2', H1, '10', 1) === 'Д4/З', off('З2', H1, '10', 1));
    ok('Зима 1: 10 няма код (hoursCode празно) → обикновената смяна Д1/З', E.hoursCode(E.prepare(hs('З1', H1)), '10', 1, '2027-01-04', 8) === '' && off('З1', H1, '10', 1) === 'Д1/З', off('З1', H1, '10', 1));
    ok('Зима 1: 10 в неделя → Д6/2; договор 4 ч. → Д5/1', off('З1', H1, '10', 7) === 'Д6/2' && off('З1', H1, '10', 1, 4) === 'Д5/1');
    ok('Зима 1: другите числа — без промяна (8 → Д1/З, 10,5 → Д5/З); в работния „10“ остава 10 ч.', off('З1', H1, '8', 1) === 'Д1/З' && off('З1', H1, '10,5', 1) === 'Д5/З' && E.internalHours(E.prepare(hs('З1', H1)), '10', 8, 1) === 10);
    const c = month(hs('З1', H1), ['a', 'b'].map(i => person(i, put({ 5: '10' }), UN)));
    ok('Зима 1, цял месец: 10 → Д1/З за двамата, без деление (числото не е „П“)', at(c, 5) === 'Д1/З Д1/З', at(c, 5));
    const old = E.oldDaySetup(hs('З1', H1));
    ok('подаден преди правилото: 10 → Д4/З и в Зима 1; подаденото setup не е пипнато', E.officialCode(E.prepare(old), '10', 1, 8, '2027-01-04') === 'Д4/З' && JSON.stringify(old.hours_codes) === JSON.stringify(JSON.parse(H0)) && off('З1', H1, '10', 1) === 'Д1/З');
  }

  section('Монтана: редът на обекта печели над общия');
  {
    // Както ги дава grafik-api (letterRows): собственият ред вместо общия, със store.
    const own = [['ЛД', 'Д4/Л', 11], ['В', 'Д2/Л', 8]], mon = (se, zd) => {
      const o = own.concat(zd || []), lm = NEW_LM.filter(r => !(r.day_kind === se && !r.hours_per_day && o.some(x => x[0] === r.letter)));
      return Object.assign(setup(se), { letter_map: lm.concat(o.map(x => Object.assign(row(x[0], se, x[1], x[2]), { store: 'Монтана' }))) });
    };
    ['З1', 'З2'].forEach(se => {
      const c = month(mon(se), ['В', 'П', 'П', 'ЗД'].map((l, i) => person('m' + i, put({ 5: l }), UN)));
      ok(se + ': „В“ → Д2/Л, „П“ → Д1/З + Д2/Л, ЗД без свой ред → общият', at(c, 5) === 'Д2/Л Д1/З Д2/Л ' + (se === 'З1' ? 'Д5/З' : 'Д4/З'), at(c, 5));
      const z = month(mon(se, [['ЗД', 'Д4/Л', 11]]), [person('a', put({ 5: 'ЗД' }), UN)]);
      ok(se + ': ЗД със свой ред → неговият код', at(z, 5) === 'Д4/Л', at(z, 5));
    });
  }

  section('„П“ — наполовина, с ротация по седмици');
  for (const [se, A, B] of [['З1', 'Д1/З', 'Д3/З'], ['З2', 'Д1/З', 'Д2/З'], ['Л', 'Д1/Л', 'Д2/Л']]) {
    const c = month(setup(se), ['a', 'b', 'c', 'd'].map(i => person(i, two(), UN)));
    ok(se + ': 4 души → 2 ' + A + ' + 2 ' + B + ' всеки ден', [4, 5, 6, 7, 8, 11, 12, 13, 14, 15].every(d => count(c, d, A) === 2 && count(c, d, B) === 2), at(c, 4));
    ok(se + ': първата седмица — по реда в графика, еднакво през цялата', [4, 5, 6, 7, 8].every(d => at(c, d) === [A, A, B, B].join(' ')), at(c, 6));
    ok(se + ': следващата — разменени', [11, 12, 13, 14, 15].every(d => at(c, d) === [B, B, A, A].join(' ')), at(c, 12));
    const c2 = month(setup(se), ['a', 'b', 'c', 'd'].map(i => person(i, two(), UN)));
    ok(se + ': същите данни → същият резултат', JSON.stringify(c.rows.map(x => x.codes)) === JSON.stringify(c2.rows.map(x => x.codes)));
  }
  {
    const c = month(setup('З1'), ['a', 'b', 'c', 'd', 'e'].map(i => person(i, two(), UN)));
    ok('5 души → 3 + 2 всеки ден', [4, 8, 11, 15].every(d => count(c, d, 'Д1/З') === 3 && count(c, d, 'Д3/З') === 2), at(c, 4) + ' / ' + at(c, 11));
    ok('5 души: двамата втора смяна са първа следващата седмица', c.rows[3].codes[10] === 'Д1/З' && c.rows[4].codes[10] === 'Д1/З');
    const one = month(setup('З1'), [person('a', two(), UN)]);
    ok('1 човек → първа', at(one, 4) === 'Д1/З' && at(one, 11) === 'Д1/З');
    const mv = month(setup('З1'), [person('a', two(), UN), person('m', two().map(L => L && 'М'), UN), person('b', two(), UN), person('v', two().map(L => L && 'В'), UN)]);
    ok('„М“ — винаги първа, „В“ — винаги втора', [4, 8, 11, 15].every(d => mv.rows[1].codes[d - 1] === 'Д1/З' && mv.rows[3].codes[d - 1] === 'Д3/З'));
    ok('„М“ и „В“ не влизат в броя: двамата с „П“ → 1 + 1 и се разменят', at(mv, 4) === 'Д1/З Д1/З Д3/З Д3/З' && at(mv, 11) === 'Д3/З Д1/З Д1/З Д3/З', at(mv, 4) + ' / ' + at(mv, 11));
    const v2 = E.prepare(setup('З2'));
    ok('З2: „В“ → Д2/З, „М“ → Д1/З', E.officialCode(v2, 'В', 1, 8) === 'Д2/З' && E.officialCode(v2, 'М', 1, 8) === 'Д1/З');
  }

  section('Неделята — също (допълнение 23.12.2026)');
  for (const se of ['З1', 'З2', 'Л']) {
    const L = put(Object.assign({}, range(4, 8, 'П'), { 10: 'П', 17: 'П' })), c = month(setup(se), ['a', 'b', 'c', 'd'].map(i => person(i, L, UN)));
    ok(se + ': 4 души с „П“ в неделя → 2 Д6/2 + 2 Д6/3', at(c, 10) === 'Д6/2 Д6/2 Д6/3 Д6/3', at(c, 10));
    ok(se + ': неделята е със смяната от същата седмица, следващата — разменени', at(c, 17) === 'Д6/3 Д6/3 Д6/2 Д6/2', at(c, 17));
    const z = month(setup(se), ['a', 'b', 'c', 'd'].map((i, k) => person(i, put({ 10: k % 2 ? 'ЗД/1' : 'ЗД' }), UN)));
    ok(se + ': само ЗД / ЗД/1 в неделя → Д6/1 за всички', at(z, 10) === 'Д6/1 Д6/1 Д6/1 Д6/1', at(z, 10));
    const m = month(setup(se), ['М', 'П', 'В', 'П', 'ЗД'].map((l, k) => person('p' + k, put({ 10: l }), UN)));
    ok(se + ': „М“ → Д6/2, „В“ → Д6/3, ЗД → Д6/1; двамата с „П“ → 1 + 1', at(m, 10) === 'Д6/2 Д6/2 Д6/3 Д6/3 Д6/1', at(m, 10));
  }
  {
    const h4 = month(setup('З1'), ['a', 'b'].map(i => person(i, put({ 10: 'П' }), Object.assign({}, UN, { hours_per_day: 4 }))));
    ok('4 ч. в неделя — без промяна (Д5/1)', at(h4, 10) === 'Д5/1 Д5/1', at(h4, 10));
    const sx = setup('З1'); sx.extra_days = [{ day: '2027-01-10' }];
    ok('неделя, която е почивен ден — не се дели; само един остава до затваряне (E.coverSunday)', at(month(sx, ['a', 'b', 'c', 'd'].map(i => person(i, put({ 10: 'П' }), UN))), 10) === 'Д6/3 Д6/2 Д6/2 Д6/2');
    const late = setup('З1'); late.codes.forEach(k => { if (k.code === 'Д3/З') k.end_time = '21:00:00'; });
    ok('12 ч.: „В“ в събота до 21:00 → неделя остава втора (Д6/3)', at(month(late, [person('a', put({ 9: 'В', 10: 'П' }), UN)]), 10) === 'Д6/3');
    ok('реалните часове: 19:30 → 08:30 = 13 ч. — неделята може да е първа', at(month(setup('З1'), [person('a', put({ 9: 'В', 10: 'П' }), UN), person('b', put({ 10: 'В' }), UN)]), 10) === 'Д6/2 Д6/3');
  }

  section('Кога не се дели');
  {
    const L = put({ 1: 'П', 2: 'П', 3: 'П', 4: 'П' });
    const c = month(setup('З1'), ['a', 'b'].map(i => person(i, L, UN)));
    ok('събота (2.01) се дели', at(c, 2) === 'Д1/З Д3/З', at(c, 2));
    ok('празник (1.01) — не: Д1/З за двамата', at(c, 1) === 'Д1/З Д1/З', at(c, 1));
    const sx = setup('З1'); sx.extra_days = [{ day: '2027-01-04' }];
    ok('ръчен почивен ден — не', at(month(sx, ['a', 'b'].map(i => person(i, L, UN))), 4) === 'Д1/З Д1/З');
    const h4 = month(setup('З1'), [person('a', two(), { hours_per_day: 4 }), person('b', two(), { hours_per_day: 4 }), person('c', two(), UN)]);
    ok('договор 4 ч.: П → Д5/1 — без промяна и извън броя', at(h4, 4) === 'Д5/1 Д5/1 Д1/З' && at(h4, 11) === 'Д5/1 Д5/1 Д1/З', at(h4, 11));
    ok('договор 4 ч.: В → Д5/2', E.officialCode(E.prepare(setup('З1')), 'В', 1, 4) === 'Д5/2');
    const lk = [person('a', two(), UN), person('b', two(), UN)]; lk[1].locked = { 4: 'Д1/З' };
    const cl = month(setup('З1'), lk);
    ok('🔒 заключен ден остава с кода си', cl.rows[1].codes[3] === 'Д1/З' && cl.rows[0].codes[3] === 'Д1/З', at(cl, 4));
    const ns = setup('З1', NEW_LM.filter(r => !(r.letter === 'В' && r.day_kind === 'З1')));
    ok('няма втора смяна в картата → всички първа', at(month(ns, ['a', 'b'].map(i => person(i, two(), UN))), 4) === 'Д1/З Д1/З');
  }

  section('Часовете и нормата — без промяна');
  {
    const full = put(Object.assign({}, range(4, 8, 'П'), range(11, 15, 'ЗД'), { 9: 'П', 10: 'П', 16: 'П' }, range(18, 22, 'П'), range(25, 27, 'П')));
    const rows = ['a', 'b', 'c', 'd', 'e'].map(i => person(i, full));
    const P = E.prepare(setup('З1')), M = E.monthInfo(YM, []);
    const c = month(setup('З1'), rows);
    c.rows.forEach((x, i) => {
      const solo = E.computeRow(P, M, rows[i].staff, rows[i].letters, {}), T = E.officialTotals(P, M, x.codes, 8);
      const one = l => l.map(k => k === 'Д3/З' ? 'Д1/З' : k === 'Д6/3' ? 'Д6/2' : k), back = one(x.codes);   // 30.12: скъсеният ден е Д3/З и без деленето
      ok('ред ' + (i + 1) + ': сборът, целта и дните са както без деленето; само Д1/З → Д3/З и Д6/2 → Д6/3', T.hours === solo.official && x.official === solo.official && x.diff === solo.diff && x.manDays === solo.manDays &&
        JSON.stringify(back) === JSON.stringify(one(solo.codes)), [T.hours, solo.official]);
    });
    ok('има и първа, и втора', c.rows.some(x => x.codes.indexOf('Д3/З') >= 0) && c.rows.some(x => x.codes.indexOf('Д1/З') >= 0));
    ok('в снимката / „жълтото“ няма нови промени от деленето', c.rows.every((x, i) => JSON.stringify(x.changed) === JSON.stringify(E.computeRow(P, M, rows[i].staff, rows[i].letters, {}).changed)));
  }

  section('12 ч. междудневна почивка');
  {
    const P = E.prepare(setup('З1'));
    ok('реалните часове: 19:30 → 08:00 = 12,5 ч. — минава', 1440 + P.codes['Д1/З'].start - P.codes['Д3/З'].end === 750);
    // „В“ в понеделник (свършва 19:30), „П“ вторник: сам е → първа (12,5 ч. стигат).
    const vp = put({ 4: 'В', 5: 'П' });
    ok('В в понеделник, П във вторник → може да е първа', at(month(setup('З1'), [person('a', vp, UN)]), 5) === 'Д1/З');
    const late = setup('З1'); late.codes.forEach(k => { if (k.code === 'Д3/З') k.end_time = '20:30:00'; });
    ok('втора до 20:30 → 08:00 = 11,5 ч.: във вторник остава втора', at(month(late, [person('a', vp, UN)]), 5) === 'Д3/З', at(month(late, [person('a', vp, UN)]), 5));
    const pm = put({ 4: 'П', 5: 'М' }), other = put({ 4: 'П' });
    ok('втора до 20:30 не се слага пред „М“ от 08:00', at(month(late, [person('b', other, UN), person('a', pm, UN)]), 4) === 'Д3/З Д1/З', at(month(late, [person('b', other, UN), person('a', pm, UN)]), 4));
    ok('при реалните часове — по реда', at(month(setup('З1'), [person('b', other, UN), person('a', pm, UN)]), 4) === 'Д1/З Д3/З');
    const c = month(setup('З1'), ['a', 'b', 'c', 'd'].map(i => person(i, two(), UN)));
    ok('нито едно предупреждение за почивка под 12 ч.', c.rows.every(x => x.warnings.every(w => w.type !== 'daily_rest')));
  }

  section('Седмицата през границата на месеца');
  {
    // Февруари 2027 почва в понеделник; март — също. Декември 2026 → януари 2027: седмицата 28.12–3.01 е обща.
    const dec = d => { const a = new Array(31).fill(''); d.forEach(x => { a[x - 1] = 'П'; }); return a; };
    const rows = ['a', 'b'].map(i => person(i, put({ 2: 'П', 4: 'П', 5: 'П' }), UN));
    const prev = { setup: setup('З1'), ym: '2026-12', rows: { a: { letters: dec([29, 30]), locked: {} }, b: { letters: dec([29, 30]), locked: {} } } };
    const c = month(setup('З1'), rows, prev);
    ok('събота 2.01 — както от вторник 29.12 (същата седмица)', at(c, 2) === 'Д1/З Д3/З', at(c, 2));
    ok('от понеделник 4.01 — разменени', at(c, 4) === 'Д3/З Д1/З' && at(c, 5) === 'Д3/З Д1/З', at(c, 4));
    const dc = (x, y) => { const a = new Array(31).fill(''); a[28] = x; a[29] = x; return a; };
    const c2 = month(setup('З1'), rows, Object.assign({}, prev, { snap: { a: dc('Д3/З'), b: dc('Д1/З') } }));
    ok('подаден предходен месец — историята е от снимката му', at(c2, 2) === 'Д3/З Д1/З' && at(c2, 4) === 'Д1/З Д3/З', at(c2, 2) + ' / ' + at(c2, 4));
  }

  section('Месец, който почва в понеделник (февруари 2027)');
  {
    const jan = put(Object.assign({}, range(25, 29, 'П'))), feb = put(range(1, 5, 'П')).slice(0, 28), ids = ['a', 'b', 'c', 'd', 'e'];
    const rows = ids.map(i => person(i, feb, UN)), prev = { setup: setup('З1'), ym: '2027-01', rows: {}, shifts_only: true };
    ids.forEach(i => { prev.rows[i] = { letters: jan, locked: {} }; });
    const c = month(setup('З1'), rows, prev, null, '2027-02');
    ok('25–29.01: a, b, c първа → от 1.02 d и e са първа (+ един от другите)', at(c, 1) === 'Д1/З Д3/З Д3/З Д1/З Д1/З', at(c, 1));
    const full = ids.map(i => person(i, new Array(28).fill('ЗД'), UN)), pf = clone(prev); ids.forEach(i => { pf.rows[i].letters = new Array(31).fill('ЗД'); });
    const w = p => month(setup('З1'), full, p, null, '2027-02').rows.map(x => x.warnings);
    ok('предупрежденията по чл. 19 — както без предходен месец', JSON.stringify(w(pf)) === JSON.stringify(w(null)));
    const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: { id: 'u', email: 'a@temax.bg', role: 'admin' }, data: {} });
    h.w.grMonth = '2027-02'; h.w.grStore = 'Кърджали';
    await h.w.grLoadPrev(0, { prev_month: { month_row: { status: 'draft' }, rows: [{ staff_id: 'a', letters: jan }], setup: setup('З1') } });
    ok('екранът зарежда януари, само за ротацията', !!h.w.grPrev && h.w.grPrev.ym === '2027-01' && h.w.grPrev.shifts_only === true && h.w.grPrev.rows.a.letters[24] === 'П');
  }

  section('Старата карта за подаден преди правилото');
  {
    const o = E.oldDaySetup(setup('З1')), k = l => l.filter(r => /^ЗД/.test(r.letter)).map(r => [r.letter, r.day_kind, r.code, r.internal_hours || ''].join(':')).sort().join('|');
    ok('oldDaySetup връща точно заварените редове', k(o.letter_map) === k(OLD_LM), k(o.letter_map));
    ok('преди миграцията oldDaySetup не мени нищо', k(E.oldDaySetup(setup('З1', OLD_LM)).letter_map) === k(OLD_LM));
    ok('новата карта не е пипната', k(setup('З1').letter_map) === k(NEW_LM));
    const own = setup('З1'); own.letter_map = own.letter_map.filter(r => !(r.letter === 'ЗД' && r.day_kind === 'З1')).concat([{ letter: 'ЗД', day_kind: 'З1', code: 'Д4/Л', hours_per_day: null, store: true }]);
    ok('ред на магазина остава', E.oldDaySetup(own).letter_map.filter(r => r.letter === 'ЗД' && r.day_kind === 'З1').map(r => r.code).join() === 'Д4/Л');
  }

  /* ── Екранът ── */
  const USER = { id: 'u', email: 'a@temax.bg', display_name: 'Админ', role: 'admin' };
  const NAMES = ['Ана', 'Борис', 'Вера', 'Георги'];
  const LET = put(Object.assign({}, range(4, 8, 'П'), range(11, 15, 'П'), { 9: 'П' }, range(18, 22, 'ЗД')));   // 11 × 8 + 5 × 10,5 = 140,5 — под 160, разрешено: без изравняване
  async function env(o) {
    const staff = NAMES.map((n, i) => Object.assign({ id: 's' + (i + 1), store_name: 'Кърджали', short_name: n, full_name: n + ' Тестов', contract_title: 'Продавач', position: 'Продавач', sector_id: null,
      hours_per_day: 8, sort_order: i, hired_on: null, left_on: null }, UN));
    const st = Object.assign(setup('З1'), { missing: [], season_label: 'Зима 1', company: { name: 'Т', eik: '1', addr: 'В' }, store: { blank_name: 'Темакс', address: 'К' }, approver: 'Т', sectors: [] });
    const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: USER, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
    const calls = [];
    h.w.localStorage.setItem('gr-grid-group', 'flat');
    const orig = h.w.fetch;
    h.w.fetch = function (url, init) {
      if (String(url).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
      const b = JSON.parse(init.body); calls.push(b);
      const body = b.action === 'me' ? { ok: true, kind: 'admin', can_admin: true, name: 'А', email: USER.email, unlocked: true, stores: [{ name: 'Кърджали', can_edit: true, in_scope: true }] }
        : b.action === 'load_month' ? { ok: true, store: b.store, month: YM + '-01', can_edit: o.status === 'draft', can_fix: true, status: o.status, staff, prev_rows: [], prev_month: null, setup: clone(st), fixes: o.fixes || [], fix_names: {},
          rows: staff.map(s => ({ month_id: 'm', staff_id: s.id, letters: LET.slice(), locked: {} })),
          month_row: { id: 'm', store_name: b.store, month: YM + '-01', status: o.status, snapshot: o.snapshot || null } }
        : { ok: true, rows: o.changes || [], names: {}, trip_stores: [] };
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
    };
    h.w.grMonth = YM; h.w.grStore = 'Кърджали';
    h.w.grLoad ? h.w.grLoad() : h.w.loadGrafik();
    await ticks(30);
    return { h, w: h.w, calls };
  }
  const codesOf = (w, d) => w.grCalc.rows.map(x => x.codes[d - 1]).join(' ');
  let snap = null;

  section('Чернова: официалният, Excel за ТРЗ, снимката, отчетът по хора');
  {
    const { h, w } = await env({ status: 'draft' });
    ok('официалният: 2 + 2, следващата седмица разменени', codesOf(w, 4) === 'Д1/З Д1/З Д3/З Д3/З' && codesOf(w, 11) === 'Д3/З Д3/З Д1/З Д1/З', codesOf(w, 4) + ' / ' + codesOf(w, 11));
    ok('ЗД → Д5/З', codesOf(w, 18) === 'Д5/З Д5/З Д5/З Д5/З', codesOf(w, 18));
    if (!w.grOfficialOn()) { w.grSetView ? w.grSetView('official') : null; }
    const m = w.grExportModel();
    ok('Excel за ТРЗ (и печатът на официалния) — същите кодове', m.rows.map(r => r.codes[3]).join(' ') === 'Д1/З Д1/З Д3/З Д3/З' && m.rows.map(r => r.codes[17]).join(' ') === 'Д5/З Д5/З Д5/З Д5/З', m.rows.map(r => r.codes[3]));
    snap = w.grSnapshot();
    ok('снимката носи regime_shifts на всеки ред и кодовете от екрана', snap.rows.length === 4 && snap.rows.every(r => r.regime_shifts === true) && snap.rows.map(r => r.codes[3]).join(' ') === 'Д1/З Д1/З Д3/З Д3/З');
    ok('вътрешните в снимката: 11 × 8 + 5 × 10,5 = 140,5', snap.rows[0].int_hours === 140.5, snap.rows[0].int_hours);
    const lg = h.w.grLegendHtml();
    ok('легендата показва ЗД = Д5/З 08:00–19:30 · 10,5 ч.', /data-l="ЗД" data-k="З1"[^>]*><b>Д5\/З<\/b> 08:00–19:30 · 10,5 ч\.</.test(lg));
    const st = { store: 'Кърджали', company: 'Т', status: 'draft', filed: false, setup: setup('З1'), staff: w.grData.staff, rows: w.grData.rows };
    const pm = w.grPeopleModel({ stores: [st] }, YM), col = w.GR_PEOPLE_HEAD.indexOf('Вътрешни по план (ч.)'), hrs = w.GR_PEOPLE_HEAD.indexOf('Отработени (ч.)');
    ok('отчетът по хора: часовете са като на екрана', pm.rows.every((r, i) => +r[col] === 140.5 && +r[hrs] === w.grCalc.rows[i].official), pm.rows.map(r => [r[col], r[hrs]]));
  }

  section('Подаден С правилото — по снимката');
  {
    const s2 = clone(snap);                                            // обърната снимка: екранът я следва, не дели наново
    s2.rows.forEach(r => { r.codes = r.codes.map(c => c === 'Д1/З' ? 'Д3/З' : c === 'Д3/З' ? 'Д1/З' : c); });
    const { w } = await env({ status: 'submitted', snapshot: s2 });
    ok('първа / втора — от снимката', w.grCalc.rows.every((x, i) => JSON.stringify(x.codes) === JSON.stringify(s2.rows[i].codes)), codesOf(w, 4));
    const p = w.grPresenceModel(0);
    ok('присъствената — същите кодове и часове', p.p.rows.every((r, i) => r.cells[3].code === s2.rows[i].codes[3] && r.cells[3].v === 8 && r.cells[17].v === 10.5));
    const fx = await env({ status: 'submitted', snapshot: snap, fixes: [{ id: 'f', staff_id: 's1', day: 4, code: 'Д3/З', prev_code: 'Д1/З', reason: 'тест', created_by: 'v@temax.bg' }] });
    ok('поправката на ТРЗ печели в Excel', fx.w.grExportModel().rows.filter(r => r.staff_id === 's1' || /Ана/.test(r.name))[0].codes[3] === 'Д3/З');
    fx.w.grOfficialOn = () => true; fx.w.grRecalc();
    ok('…и в официалния изглед; другите — по снимката', codesOf(fx.w, 4) === 'Д3/З Д1/З Д3/З Д3/З', codesOf(fx.w, 4));
    const ch = await env({ status: 'submitted', snapshot: snap, changes: [{ id: 'c', staff_id: 's1', day: 5, actual: 'ЗД', planned_letter: 'П', reason: 'тест' }] });
    const pc = ch.w.grPresenceModel(0).p.rows.filter(r => r.staff_id === 's1')[0].cells[4];
    ok('„Промени“: реално ЗД → Д5/З, 10,5 ч.', pc.code === 'Д5/З' && pc.v === 10.5, JSON.stringify(pc));
  }

  section('Подаден ПРЕДИ правилото — без промяна');
  {
    const O = setup('З1', OLD_LM), old = clone(snap);
    const c0 = month(O, NAMES.map((n, i) => person('s' + (i + 1), LET, UN)));
    old.rows.forEach((r, i) => { delete r.regime_shifts; r.codes = c0.rows[i].codes.map(c => c === 'Д3/З' ? 'Д1/З' : c); });
    const { w } = await env({ status: 'approved', snapshot: old, changes: [{ id: 'c', staff_id: 's1', day: 5, actual: 'ЗД', planned_letter: 'П', reason: 'тест' }] });
    ok('„П“ — всички първа, ЗД — Д4/З, като снимката', codesOf(w, 4) === 'Д1/З Д1/З Д1/З Д1/З' && codesOf(w, 18) === 'Д4/З Д4/З Д4/З Д4/З', codesOf(w, 4) + ' / ' + codesOf(w, 18));
    ok('вътрешните — 10 ч. за ЗД, както досега', w.grCalc.rows[0].intHours === 138, w.grCalc.rows[0].intHours);
    ok('„Промени“ — по старата карта (Д4/З, 10 ч.)', w.grPresenceModel(0).p.rows[0].cells[4].v === 10, JSON.stringify([w.grChanges, w.grPresenceModel(0).p.rows[0].cells[4]]));
    const rep = r => ({ stores: [{ store: 'Кърджали', company: 'Т', status: 'approved', filed: true, setup: setup('З1'), staff: w.grData.staff, snapshot: { rows: r }, fixes: [], changes: [{ staff_id: 's1', day: 5, actual: 'ЗД', planned_letter: 'П' }] }] });
    const col = w.GR_PEOPLE_HEAD.indexOf('Отработени (ч.)'), a = +w.grPeopleModel(rep(old.rows), YM).rows[0][col];
    const nw = clone(old.rows); nw.forEach(r => { r.regime_shifts = true; });
    ok('отчетът по хора: старата снимка смята ЗД с 10 ч., новата — с 10,5', +w.grPeopleModel(rep(nw), YM).rows[0][col] - a === 0.5, [a, +w.grPeopleModel(rep(nw), YM).rows[0][col]]);
    ok('върнат месец (чернова) — вече по новото, дори със стара снимка', codesOf((await env({ status: 'draft', snapshot: old })).w, 4) === 'Д1/З Д1/З Д3/З Д3/З');
  }

  report();
})().catch(e => { ok('тестът не хвърля', false, e && e.stack); report(); });
