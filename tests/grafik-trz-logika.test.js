/* Официалният график по логиката на ТРЗ (решения на Тенчо 11.12.2026; еталон — одобреният от ТРЗ официален
   график на Кърджали за 12.2026):
   Правило 1 — празничните смени (А1 24.12, А2 25.12, А3 31.12) не се съкращават: изравняването не ги пипа.
   Правило 2 — над нормата без точна комбинация → порталът маха цели работни дни в ОФИЦИАЛНИТЕ кодове, един по един:
     (а) празничният код на датата си, по дата; (б) неделите, (в) съботите, (г) делниците — от края на месеца назад
     ((б)–(г) — избор на чата); заключени дни, отсъствия и майчинство не се махат; след всяко махане — E.balance;
     няма точна и след всички → както досега. Работният график (буквите) не се пипа.
   Реалните букви — tests/fixtures/grafik-trz-kardzhali-2026-12.json (четирима души, без ЕГН);
   настройката — tests/fixtures/grafik-kardzhali-2026-12.json.
   node tests/grafik-trz-logika.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const E = require(path.join(ROOT, 'grafik-engine.js'));
const FX = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-trz-kardzhali-2026-12.json'));
const SETUP = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-kardzhali-2026-12.json')).setup;

const P = E.prepare(SETUP), M = E.monthInfo('2026-12', SETUP.extra_days);
const ST = id => FX.staff.filter(s => s.id === id)[0];
const staffOf = s => ({ hours_per_day: s.hours_per_day, hired_on: s.hired_on });
const row = (id, letters, locked, staff) => { const s = ST(id); return E.computeRow(P, M, staff || staffOf(s), letters || s.letters, locked || {}); };
const set1 = (a, d, v) => { a = a.slice(); a[d - 1] = v; return a; };
const cs = r => r.changed.map(c => c.day + ':' + c.from + '>' + c.to).join(' ');

(async () => {
  section('1. Реалните редове от Кърджали 12.2026 — очакванията (одобреният график на ТРЗ)');
  FX.staff.forEach(s => {
    const r = row(s.id), e = s.expect;
    ok(s.name + ': ' + e.official + ' / ' + e.target + ', махнати [' + e.removed.join(', ') + ']',
      r.official === e.official && r.target === e.target && r.diff === 0 && r.reachable === true && r.removed.join() === e.removed.join() &&
      e.removed.every(d => r.codes[d - 1] === '' && r.changed.some(c => c.day === d && c.to === '' && c.from === r.before[d - 1])),
      JSON.stringify([r.official, r.target, r.removed, cs(r)]));
  });
  const fat = row('s330');
  ok('Ред 330: махнатите 24, 25, 31 — от празничните кодове А1 / А2 / А3 (както ТРЗ); останалите делници — Д1/З, без друга смяна',
    fat.before[23] === 'А1' && fat.before[24] === 'А2' && fat.before[30] === 'А3' && fat.changed.length === 3 && fat.codes.filter(c => c === 'Д1/З').length === 20, cs(fat));
  ok('Ред 330: работният график не е пипнат — 23 П, вътрешни 184', ST('s330').letters.filter(l => l === 'П').length === 23 && fat.internal === 184, fat.internal);
  const ade = row('s210');
  ok('Ред 210 (ЗД/1 на 24, 25; П на 31): А1, А2, А3 — цели (правило 1), нито един махнат; 160 / 160',
    ade.codes[23] === 'А1' && ade.codes[24] === 'А2' && ade.codes[30] === 'А3' && !ade.removed.length && !ade.changed.some(c => [24, 25, 31].indexOf(c.day) >= 0) && ade.official === 160,
    JSON.stringify([ade.codes[23], ade.codes[24], ade.codes[30], cs(ade)]));
  ok('Ред 440: махнат само 24.12 (А1); А3 на 31.12 — цяла', row('s440').codes[30] === 'А3' && row('s440').removed.join() === '24');
  ok('Ред 370: махнати 24 и 25.12; О на 17–18 — не се пипа; ЗД/1 на 31.12 → А3, цяла', row('s370').codes[16] === 'О' && row('s370').codes[17] === 'О' && row('s370').removed.join() === '24,25' && row('s370').codes[30] === 'А3',
    row('s370').codes[30]);

  section('2. Правило 1 — празничната смяна няма ходове');
  ok('moves: А1 на 24.12, А2 на 25.12, А3 на 31.12 → [] (не се съкращават)',
    E.moves(P, 'А1', M.dow[23], '2026-12-24').length === 0 && E.moves(P, 'А2', M.dow[24], '2026-12-25').length === 0 && E.moves(P, 'А3', M.dow[30], '2026-12-31').length === 0);
  ok('E.dayCodeMoves остава (справка), но balance не я ползва: при нужда −1 само от А1 → няма решение',
    E.dayCodeMoves(P, 'А1').length > 0 && E.balance(P, ['А1'], [M.dow[23]], {}, -1, undefined, ['2026-12-24']) === null);
  ok('обикновените дни — както досега (П → Д1/З +2 / +2,5)', E.moves(P, 'Д1/З', 2, '2026-12-23').length > 0);

  section('3. Правило 2 — редът на махане');
  // Целият месец с работа: П в делниците, ЗД в неделите, П в съботите → кодовете; кандидатите по ред.
  const all = M.dow.map(w => (w === 7 ? 'ЗД' : 'П'));
  const rAll = row('s330', all);
  const ord = E.removeOrder(P, M, rAll.before, {});
  ok('(а) празничните кодове по дата (24, 25, 31), (б) неделите от края (27, 20, 13, 6), (в) съботите от края (26, 19, 12, 5), (г) делниците от края (30, 29, 28, 23, …)',
    ord.slice(0, 15).join() === '24,25,31,27,20,13,6,26,19,12,5,30,29,28,23', ord.slice(0, 15).join());
  ok('…делниците — всички останали, последен 01.12', ord[ord.length - 1] === 1 && ord.length === 31, ord.length);
  const sat = set1(ST('s330').letters, 19, 'П');                // Ред 330 + събота 19.12 → 24, 25, 31, после 19.12
  const rSat = row('s330', sat);
  ok('Ред 330 + П в събота 19.12 → махнати 24, 25, 31 и 19.12 (празничните първи, после съботата) → 160',
    rSat.removed.join() === '19,24,25,31' && rSat.diff === 0, JSON.stringify([rSat.removed, rSat.official]));
  const sun = set1(sat, 20, 'ЗД');                               // + неделя 20.12 → неделята преди съботата
  const rSun = row('s330', sun);
  ok('…+ ЗД в неделя 20.12 → неделята преди съботата: 24, 25, 31, 20, 19', rSun.removed.join() === '19,20,24,25,31' && rSun.diff === 0, JSON.stringify([rSun.removed, rSun.official, cs(rSun)]));
  ok('махнатите дни са и в changed с to: "" (различават се от смяна на код по removed)', rSun.removed.every(d => rSun.changed.some(c => c.day === d && c.to === '')) &&
    rSun.changed.filter(c => c.to !== '').every(c => rSun.removed.indexOf(c.day) < 0));

  section('4. Какво НЕ се маха; недостижимо; периодът на работа');
  const rLk = row('s330', null, { 24: 'А1' });
  ok('🔒 заключен ден (А1 на 24.12) не се маха — махат се 25, 31, после делниците от края; 160',
    rLk.codes[23] === 'А1' && rLk.removed.indexOf(24) < 0 && rLk.removed.join() === '25,29,30,31' && rLk.diff === 0, JSON.stringify([rLk.removed, cs(rLk)]));
  const rO = row('s330', set1(ST('s330').letters, 31, 'О'));
  ok('отсъствие (О на 31.12) не се маха — целта 152; махнати 24, 25 (празничните), после 30.12 (делник от края)', rO.codes[30] === 'О' && rO.target === 152 && rO.removed.join() === '24,25,30' && rO.diff === 0, JSON.stringify([rO.target, rO.removed]));
  const mat = row('s330', null, null, { hours_per_day: 8, maternity_from: '2026-12-28' });
  ok('майчинство (от 28.12) не се маха — дните са „Майч“ / празни (28.12 е празник — празен, 23.12.2026); махнатите са преди 28.12', mat.removed.every(d => d < 28) && mat.codes[27] === '' && mat.codes[28] === 'Майч' && mat.diff === 0, JSON.stringify([mat.removed, mat.codes.slice(26)]));
  const lkAll = {}; M.dow.forEach((w, j) => { if (w <= 5) lkAll[j + 1] = P.dayCodes[M.dates[j]] || 'Д1/З'; });
  const rUn = row('s330', set1(ST('s330').letters, 5, 'П'), lkAll);
  ok('недостижимо и след всички кандидати (делниците 🔒, свободна е само съботата) → както досега: нищо не се маха, кодовете — същите, reachable = false',
    rUn.reachable === false && rUn.diff > 0 && !rUn.removed.length && !rUn.changed.length && JSON.stringify(rUn.codes) === JSON.stringify(rUn.before), JSON.stringify([rUn.diff, rUn.removed]));
  const rHire = row('s330', null, null, { hours_per_day: 8, hired_on: '2026-12-15' });
  ok('смени преди назначаването → правило 2 не се прилага (иначе маха дните на работа): недостижимо, без махане',
    rHire.reachable === false && rHire.diff > 0 && !rHire.removed.length, JSON.stringify([rHire.diff, rHire.removed]));
  ok('под нормата → правило 2 не важи (маха само над нормата)', (() => { const r = row('s330', set1(set1(set1(ST('s330').letters, 2, ''), 3, ''), 4, '')); return !r.removed.length; })());
  ok('ВТР чл. 19 (почивки) — по работния ден: E.workedCode дава кода преди махането', E.workedCode(fat, 23) === 'А1' && E.workedCode(fat, 0) === fat.codes[0]);

  section('5. Портала: официален / работен изглед, „Подай“, снимка, Excel, печат, присъствена, гост, отчет по хора');
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' }, data: {}, globals: { currentSession: 'sess.sig' } });
  const w = h.w;
  const staff = FX.staff.map((s, i) => ({ id: s.id, short_name: s.name.toUpperCase(), full_name: s.name + ' Тест', contract_title: 'продавач', sort_order: i + 1, hours_per_day: s.hours_per_day,
    hired_on: s.hired_on, left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false }));
  const rows = FX.staff.map(s => ({ staff_id: s.id, letters: s.letters.slice(), locked: {} }));
  await guard('grRecalc', () => {
    w.grMonth = '2026-12';
    w.grData = { setup: SETUP, staff: JSON.parse(JSON.stringify(staff)), rows: JSON.parse(JSON.stringify(rows)) };
    w.grRows = {}; rows.forEach(r => { w.grRows[r.staff_id] = { letters: r.letters.slice(), locked: {} }; });
    w.grPrev = null;
    w.grRecalc();
  });
  const xF = w.grCalc.rows.filter(x => x.staff.id === 's330')[0], rF = w.grOrder.indexOf(w.grCalc.rows.indexOf(xF));
  ok('мрежата (grRecalc): Ред 330 — махнати 24, 25, 31, 160 / 160', !!xF && xF.removed.join() === '24,25,31' && xF.diff === 0, xF && JSON.stringify(xF.removed));
  const gridOf = off => { w.grOfficial = off; const dv = w.document.createElement('div'); dv.innerHTML = w.grGridHtml(); return dv; };
  let gOff = null, gWork = null;
  await guard('grGridHtml', () => { gOff = gridOf(true); gWork = gridOf(false); w.grOfficial = false; });
  const cellOf = (g, d) => g && g.querySelector('#gr-c-' + rF + '-' + (d - 1));
  ok('официален изглед: 24, 25, 31.12 при Ред 330 — празни клетки, жълти, title „махнат — над нормата (както ТРЗ, 11.12.2026)“',
    [24, 25, 31].every(d => { const c = cellOf(gOff, d); return c && c.textContent === '' && /fde68a/i.test(c.getAttribute('style')) && /махнат — над нормата \(както ТРЗ, 11\.12\.2026\)/.test(c.getAttribute('title')); }),
    cellOf(gOff, 24) && cellOf(gOff, 24).outerHTML.slice(0, 260));
  ok('официален изглед: 23.12 — 8 ч. („П“: първа или втора, 23.12.2026), без маркер', cellOf(gOff, 23) && /^Д[13]\/З$/.test(cellOf(gOff, 23).textContent) && !/махнат/.test(cellOf(gOff, 23).getAttribute('title')));
  ok('работен изглед: буквата П остава + маркер ✂ с title „не е в официалния — над нормата“',
    [24, 25, 31].every(d => { const c = cellOf(gWork, d), m = c && c.querySelector('.gr-rm-mark'); return c && /^П/.test(c.textContent) && m && m.getAttribute('title') === 'не е в официалния — над нормата'; }),
    cellOf(gWork, 24) && cellOf(gWork, 24).innerHTML.slice(0, 260));
  ok('работен изглед: денят без махане — без маркер', !cellOf(gWork, 23).querySelector('.gr-rm-mark'));
  ok('Ред 210: в официалния 24 / 25 / 31.12 — А1 / А2 / А3, без маркер', (() => { const rA = w.grOrder.indexOf(w.grCalc.rows.findIndex(x => x.staff.id === 's210'));
    return ['А1', 'А2', 'А3'].every((c, i) => { const td = gOff.querySelector('#gr-c-' + rA + '-' + ([23, 24, 30][i])); return td && td.textContent === c && !/махнат/.test(td.getAttribute('title')); }); })());
  let iss = [];
  await guard('grSubmitIssues', () => { iss = w.grSubmitIssues(); });
  ok('„Подай“ не спира за никого от четиримата (Ред 330, Ред 210, Ред 440, Ред 370)', !iss.some(t => /^(Ред 330|Ред 210|Ред 440|Ред 370)/.test(t)), iss.join(' | '));
  const xW = w.grWarnItems ? w.grWarnItems().filter(i => i.t === 'norm' && /РЕД 330|Ред 330/.test(i.name)) : [];
  ok('предупрежденията — без „Над нормата“ за Ред 330', xW.length === 0, JSON.stringify(xW));
  let hint = 'x';
  await guard('grNormHint', () => { hint = w.grNormHint(xF, true); });
  ok('💡 / normExplain „махни N дни“ — не (махането е автоматично)', hint === null && E.normExplain(P, M, staffOf(ST('s330')), ST('s330').letters, {}) === null, JSON.stringify(hint));
  let snap = null;
  await guard('grSnapshot', () => { snap = w.grSnapshot(); });
  const sF = snap && snap.rows.filter(r => r.staff_id === 's330')[0];
  ok('снимката при „Подай“: кодовете на 24, 25, 31 — празни, official 160, diff 0', !!sF && sF.codes[23] === '' && sF.codes[24] === '' && sF.codes[30] === '' && sF.official === 160 && sF.diff === 0, sF && JSON.stringify(sF.codes.slice(22)));
  let m = null;
  await guard('grExportModel', () => { m = w.grExportModel(); });
  const mF = m && m.rows.filter(r => /^Ред 330/.test(r.name))[0];
  ok('Excel за ТРЗ (модел): Ред 330 — 24, 25, 31 празни, 160 ч., 20 дни, без „извън нормата“', !!mF && !mF.codes[23] && !mF.codes[24] && !mF.codes[30] && mF.hours === 160 && mF.days === 20 && !mF.off && !(mF.hoursDays || []).length,
    m ? JSON.stringify(mF && [mF.hours, mF.days, mF.off, mF.codes.slice(22)]) : 'няма модел');
  // Печатът спира без данни за дружеството (m.blocking) — тук се проверяват само кодовете: blocking се изчиства.
  await guard('grPrintGrafik', () => {
    if (!h.doc.getElementById('mod-print')) { const mp = h.doc.createElement('div'); mp.id = 'mod-print'; h.doc.body.appendChild(mp); }
    const orig = w.grExportModel; w.grExportModel = function () { const x = orig.apply(this, arguments); if (x) x.blocking = []; return x; };
    try { w.grPrintGrafik(); } finally { w.grExportModel = orig; }
  });
  const tr = Array.from(h.doc.querySelectorAll('#grp-tbl tr.grp-row')).filter(t => /Ред 330/.test(t.textContent))[0];
  ok('печат „График за явяване“: редът на Ред 330 — 24, 25, 31 празни, „чов. часове“ 160', !!tr && [24, 25, 31].every(d => tr.children[2 + d].textContent === '') && tr.children[3 + 31 + 1].textContent === '160',
    tr ? Array.from(tr.children).slice(25, 36).map(c => c.textContent).join('|') : 'няма печат');
  const pr = E.presence(SETUP, '2026-12', [sF], []).rows[0];
  ok('присъствената по снимката: 160 ч., 24 / 25 / 31.12 — без код (почивка по плана), разлика 0', pr.hours === 160 && !pr.cells[23].code && !pr.cells[30].code && pr.realDiff === 0, JSON.stringify([pr.hours, pr.realDiff]));
  let gh = '';
  await guard('grGuestHrs', () => { gh = w.grGuestHrs({ codes: sF.codes, hours_per_day: 8, official: 999 }); });
  ok('гост (часовете от кодовете на снимката): „160“ (+ бележката за 8 ч. на 28.12)', /^160 /.test(gh) && /8/.test(gh), gh);
  let pm = null;
  await guard('grPeopleModel', () => { pm = w.grPeopleModel({ month: '2026-12-01', egn: {}, stores: [{ store: 'Кърджали', company: 'Д', status: 'submitted', filed: true, setup: SETUP, snapshot: { rows: [sF] }, changes: [] }] }, '2026-12'); });
  const HD = w.GR_PEOPLE_HEAD, iW = HD.indexOf('Отработени (ч.)');
  ok('отчет по хора: „Отработени (ч.)“ на Ред 330 — 160', !!pm && pm.rows.length === 1 && pm.rows[0][iW] === 160, pm && JSON.stringify(pm.rows[0]));

  // 🔒 върху махнат ден (прегледът 11.12.2026): заключва се с кода преди махането (А1) → правило 2 маха друг ден.
  await guard('grToggleLock', () => {
    w.grSel = { r: rF, d: 23 };
    const ce = w.grCellEdit; w.grCellEdit = () => true;          // правото за писане (управител, чернова) — извън този тест
    try { w.grToggleLock(); } finally { w.grCellEdit = ce; }
  });
  const xL = w.grCalc.rows.filter(x => x.staff.id === 's330')[0];
  ok('🔒 на махнатия 24.12 → заключен с А1 (не „Няма код за заключване“); правило 2 маха 25, 29, 30, 31 — 160',
    (w.grRows.s330.locked || {})['24'] === 'А1' && xL.codes[23] === 'А1' && xL.removed.join() === '25,29,30,31' && xL.diff === 0,
    JSON.stringify([w.grRows.s330.locked, xL.removed]));

  report();
})();
