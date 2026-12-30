/* Правило 3 за официалния график (решение на Тенчо 15.12.2026, по одобрения график на ТРЗ за Кърджали 12.2026 —
   6 души със 159 и 159,5 при норма 160): когато изравняването не намира ТОЧНО нормата, официалният се приема с
   най-близката сума ПОД нормата, ако разликата е до 1 ч. включително. Над нормата — никога. Над 1 ч. — недостижимо.
   Точното навсякъде първо (решение на Тенчо 15.12.2026 след проверката върху черновите): и на която и да е стъпка от
   правило 2 бие толеранса; точно няма никъде → толерансът, на първата стъпка, която го дава, −0,5 преди −1.
   Настройката — tests/fixtures/grafik-kardzhali-2026-12.json (декември 2026: норма 160, сезон З1).
   Ходовете там: П (Д1/З, 8 ч.) → +2 / +2,5; ЗД в делник (Д4/З, 10 ч.) → +0,5 / −2; ЛД (Д5/З, 10,5 ч.) → −0,5 / −2,5;
   ЗД в неделя (Д6/1, 9 ч.) → −1. 🔒 заключен код — без ходове.
   23.12.2026 (ТРЗ, сесия grafik-trz-pravila-norma): прагът е 3 ч. (дотогава 1 ч.) — границите тук са сменени; над нормата с
   по-малко от цял ден — tests/grafik-trz-pravila-norma.test.js.
   node tests/grafik-pravilo-3.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const E = require(path.join(ROOT, 'grafik-engine.js'));
const SETUP = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-kardzhali-2026-12.json')).setup;

const P = E.prepare(SETUP), M = E.monthInfo('2026-12', SETUP.extra_days);
const WD = [];                                                   // обикновените делници (без празниците) — 20
for (let i = 0; i < M.days; i++) if (M.dow[i] <= 5 && !M.holiday[i]) WD.push(i + 1);
const SUN = [], SAT = [];
for (let i = 0; i < M.days; i++) { if (M.dow[i] === 7) SUN.push(i + 1); if (M.dow[i] === 6 && !M.holiday[i]) SAT.push(i + 1); }
// spec: [[брой, буква или '🔒код'], …] върху делниците подред; extra: {ден: буква / '🔒код'} за други дни.
const build = (spec, extra) => {
  const L = new Array(M.days).fill(''), lk = {};
  let k = 0;
  const put = (d, v) => { if (v.startsWith('🔒')) lk[d] = v.slice('🔒'.length); else L[d - 1] = v; };
  spec.forEach(([n, v]) => { for (let j = 0; j < n; j++) put(WD[k++], v); });
  Object.keys(extra || {}).forEach(d => put(+d, extra[d]));
  return { L, lk };
};
const run = (spec, extra, staff) => { const b = build(spec, extra); return Object.assign(E.computeRow(P, M, staff || { hours_per_day: 8 }, b.L, b.lk), { _in: b }); };
const offBefore = r => E.officialTotals(P, M, r.before, 8).hours;
const sh = r => JSON.stringify({ before: offBefore(r), off: r.official, diff: r.diff, tol: r.under_tol, reach: r.reachable, removed: r.removed, ch: r.changed.map(c => c.day + ':' + c.from + '>' + c.to) });

(async () => {
  section('0. Помощните: E.underTol / E.diffInTol / E.normOk — граници');
  ok('норма 20 делника → 160', WD.length === 20);
  ok('underTol: 159,5 → 0,5; 159 → 1; 157 → 3; 160 → 0; 156,5 → 0; 160,5 → 0',
    E.underTol(159.5, 160) === 0.5 && E.underTol(159, 160) === 1 && E.underTol(157, 160) === 3 && E.underTol(160, 160) === 0 && E.underTol(156.5, 160) === 0 && E.underTol(160.5, 160) === 0);
  ok('diffInTol / normOk: 0, −0,5, −1 и −3 — да; −3,5, +0,5, +1, null — не',
    E.normOk(0) && E.normOk(-0.5) && E.normOk(-1) && E.normOk(-3) && !E.normOk(-3.5) && !E.normOk(0.5) && !E.normOk(1) && !E.normOk(null) && !E.diffInTol(0));

  section('1. Без правило 2 (под нормата): най-близкото под нормата, точното с предимство');
  // 157: 18 П (144) + 🔒 Д6/1 (9) + 🔒 Д9 (4). Нужни +3 ч.; от П — само +2 / +2,5 на ден → +3 няма; +2,5 (159,5) и +2 (159) има.
  const r157 = run([[18, 'П'], [1, '🔒Д6/1'], [1, '🔒Д9']]);
  ok('157 → 159,5 (не 159): diff −0,5, under_tol 0,5, reachable, една смяна П → Д5/З',
    offBefore(r157) === 157 && r157.official === 159.5 && r157.diff === -0.5 && r157.under_tol === 0.5 && r157.reachable === true &&
    r157.changed.length === 1 && r157.changed[0].to === 'Д5/З' && r157.message.indexOf('правило 3') >= 0, sh(r157));
  // 158,5 с точна: 17 П + 1 ЛД + 🔒 Д3 + 🔒 Д9 → +2 (П) и −0,5 (ЛД) = +1,5 → 160.
  const r1585x = run([[17, 'П'], [1, 'ЛД'], [1, '🔒Д3'], [1, '🔒Д9']]);
  ok('158,5 → 160, когато има точна (П +2 и ЛД −0,5) — точното, under_tol 0',
    offBefore(r1585x) === 158.5 && r1585x.official === 160 && r1585x.diff === 0 && r1585x.under_tol === 0 && r1585x.reachable === true, sh(r1585x));
  // 158 с точна: 18 П + 🔒 Д4/З + 🔒 Д9 → +2 → 160.
  const r158x = run([[18, 'П'], [1, '🔒Д4/З'], [1, '🔒Д9']]);
  ok('158 → 160, когато може точно', offBefore(r158x) === 158 && r158x.official === 160 && r158x.diff === 0 && r158x.under_tol === 0, sh(r158x));
  // 158 без точна: 2 ЗД в делник (+0,5 / −2 всеки) + 16 🔒 Д3 + 🔒 Д4/З. +2 няма (+0,5+0,5 = +1 макс.), +1,5 няма, +1 има → 159.
  const r158t = run([[2, 'ЗД'], [16, '🔒Д3'], [1, '🔒Д4/З']]);
  ok('158 → 159, когато точно няма (−1 е в толеранса)',
    offBefore(r158t) === 158 && r158t.official === 159 && r158t.diff === -1 && r158t.under_tol === 1 && r158t.reachable === true && r158t.changed.length === 2, sh(r158t));

  section('2. Граници: −1 и −3 се приемат, −3,5 — не; над нормата — никога');
  // 159: 18 🔒 Д3 (144) + 🔒 Д6/1 (9) + 🔒 Д8 (6) → без ходове, сумата е крайна.
  const t159 = run([[18, '🔒Д3'], [1, '🔒Д6/1'], [1, '🔒Д8']]);
  ok('точно −1 (159, без ходове) — приема се: under_tol 1, reachable, без смени', offBefore(t159) === 159 && t159.official === 159 && t159.under_tol === 1 && t159.reachable === true && !t159.changed.length, sh(t159));
  // 157: 18 🔒 Д3 (144) + 🔒 Д6/1 (9) + 🔒 Д9 (4).
  const t157 = run([[18, '🔒Д3'], [1, '🔒Д6/1'], [1, '🔒Д9']]);
  ok('точно −3 (157, без ходове) — приема се', offBefore(t157) === 157 && t157.reachable === true && t157.under_tol === 3 && t157.diff === -3, sh(t157));
  // 156,5: 17 🔒 Д3 (136) + 🔒 Д5/З (10,5) + 🔒 Д9 (4) + 🔒 Д8 (6) = 156,5.
  const t1565 = run([[17, '🔒Д3'], [1, '🔒Д5/З'], [1, '🔒Д9'], [1, '🔒Д8']]);
  ok('−3,5 (156,5, без ходове) — не: reachable false, under_tol 0, diff −3,5', offBefore(t1565) === 156.5 && t1565.reachable === false && t1565.under_tol === 0 && t1565.diff === -3.5, sh(t1565));
  // 160,5: 19 🔒 Д3 (152) + 🔒 Д9 (4) + 🔒 Д5/1 (4) + … → 18 🔒 Д3 (144) + 🔒 Д5/З (10,5) + 🔒 Д8 (6) = 160,5.
  const t1605 = run([[18, '🔒Д3'], [1, '🔒Д5/З'], [1, '🔒Д8']]);
  ok('+0,5 (160,5, без ходове) — не: над нормата никога', offBefore(t1605) === 160.5 && t1605.reachable === false && t1605.under_tol === 0 && t1605.diff === 0.5, sh(t1605));
  // 158,5 с П и един ЗД: точни +1,5 няма; над нормата (+2 → 160,5) има; под: +1 няма, +0,5 (ЗД) има → 159.
  const tNo = run([[16, 'П'], [1, 'ЗД'], [1, '🔒Д5/З'], [1, '🔒Д4/З']]);
  ok('158,5 (16 П + ЗД): +2 → 160,5 е постижимо, но над нормата — не; приема се 159 (ЗД +0,5)',
    offBefore(tNo) === 158.5 && tNo.official === 159 && tNo.diff === -1 && tNo.under_tol === 1 && tNo.official <= 160, sh(tNo));

  section('3. Правило 2 + толеранс: точно няма никъде → първата стъпка с толеранс');
  // 18 🔒 Д3 (144) + 🔒 А2 (7) = 151 в делниците; 4 недели ЗД (Д6/1, 9 ч., ход −1) и събота 19.12 ЛД (Д5/З, 10,5; −0,5 / −2,5).
  // Общо 197,5. Махат се неделите от края: 27, 20, 13, 6 → 161,5; там −1,5 няма (ЛД: −0,5 / −2,5), −2 няма, −2,5 има → 159.
  const ex2 = {}; SUN.forEach(d => { ex2[d] = 'ЗД'; }); ex2[19] = 'ЛД';
  const r2 = run([[18, '🔒Д3'], [1, '🔒А2']], ex2);
  ok('над нормата (197,5): махнати 6, 13, 20, 27 (неделите, първата стъпка с толеранс); съботата 19.12 — не; 159, under_tol 1',
    offBefore(r2) === 197.5 && r2.removed.join() === '6,13,20,27' && r2.codes[18] === 'Д3/З' && r2.official === 159 && r2.under_tol === 1 && r2.reachable === true && r2.diff === -1, sh(r2));
  ok('…махнатите — и в changed с to: "", съботата — смяна на кода (Д5/З → Д3/З, от 30.12 — втора смяна), не махане',
    r2.removed.every(d => r2.changed.some(c => c.day === d && c.to === '')) && r2.changed.some(c => c.day === 19 && c.from === 'Д5/З' && c.to === 'Д3/З'), sh(r2));
  // Без толеранса на стъпка 4 (съботата — 🔒 Д5/З): нищо не е постижимо → както досега, нищо не се маха.
  const ex3 = Object.assign({}, ex2, { 19: '🔒Д5/З' });
  const r3 = run([[18, '🔒Д3'], [1, '🔒А2']], ex3);
  ok('същото със 🔒 събота → недостижимо, нищо не се маха (над 3 ч. — „Подай“ спира, както досега)',
    r3.reachable === false && !r3.removed.length && !r3.changed.length && r3.under_tol === 0, sh(r3));

  section('4. Точното с предимство пред толеранса — и през стъпките на правило 2');
  // Тип ред от черновите за 12.2026 (търсене върху настройката): без махане изравняването дава толеранс,
  // с махане на 24.12 (А1) — точно. Точното бие → 160, махнат 24.12.
  const LX = ['ЛД', '', 'ЗД', '', '', '', 'П', 'ЛД', 'П', '', 'ЗД', '', '', 'П', 'ЗД', 'П', 'П', 'П', 'П', '', '', 'ЛД', 'ЗД', 'П', '', 'П', '', 'П', 'П', 'ЗД', 'П'];
  const rX = E.computeRow(P, M, { hours_per_day: 8 }, LX, {});
  const offX = E.officialTotals(P, M, rX.before, 8).hours;
  const tol0 = E.balance(P, rX.before, M.dow, {}, (160 - offX) - 0.5, (160 - offX) - 1, M.dates);
  ok('предпоставка: без махане има толеранс (E.balance в обхвата −0,5 … −1 намира решение)', offX === 174.5 && !!tol0, JSON.stringify([offX, tol0]));
  ok('…но точното след махане на 24.12 бие толеранса: 160, under_tol 0, махнат 24', rX.diff === 0 && rX.under_tol === 0 && rX.removed.join() === '24', sh(rX));
  ok('157 / 158 → и толерансът, и точното постижими → точното (раздел 1: 158 → 160)', r158x.diff === 0 && r1585x.diff === 0);

  section('5. Договор под 8 ч. — без изравняване, правилото върху сумата');
  // 4 ч.: норма 80; 19 × П (Д5/1, 4 ч.) = 76 → −4 → извън. 🔒 Д5/1 ×19 + 🔒 Д3 (8) − … — проверка само на прага:
  const s4 = { hours_per_day: 4 };
  const b4 = build([[19, '🔒Д5/1'], [1, '🔒Д9']]);                // 76 + 4 = 80
  const r4 = E.computeRow(P, M, s4, b4.L, b4.lk);
  ok('4 ч.: 80 / 80 — на нормата', r4.target === 80 && r4.diff === 0 && r4.under_tol === 0, sh(r4));

  section('6. Портала: „Подай“, „До нормата“, броячът, снимка, Excel, печат, присъствена, гост, отчет по хора');
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' }, data: {}, globals: { currentSession: 'sess.sig' } });
  const w = h.w;
  const mk = (id, n, i) => ({ id, short_name: n.toUpperCase(), full_name: n + ' Тест', contract_title: 'продавач', sort_order: i, hours_per_day: 8, hired_on: null, left_on: null,
    maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false });
  const staff = [mk('t1', 'Толеранс', 1), mk('t2', 'Извън', 2), mk('t3', 'Точно', 3)];
  const inA = build([[18, 'П'], [1, '🔒Д6/1'], [1, '🔒Д9']]);             // 157 → 159,5
  const inB = build([[17, '🔒Д3'], [1, '🔒Д5/З'], [1, '🔒Д9'], [1, '🔒Д8']]);   // 156,5 → извън
  const inC = build([[18, 'П'], [1, '🔒Д4/З'], [1, '🔒Д9']]);             // 158 → 160
  const rows = [{ staff_id: 't1', letters: inA.L, locked: inA.lk }, { staff_id: 't2', letters: inB.L, locked: inB.lk }, { staff_id: 't3', letters: inC.L, locked: inC.lk }];
  await guard('grRecalc', () => {
    w.grMonth = '2026-12';
    w.grData = { setup: SETUP, staff: JSON.parse(JSON.stringify(staff)), rows: JSON.parse(JSON.stringify(rows)) };
    w.grRows = {}; rows.forEach(r => { w.grRows[r.staff_id] = { letters: r.letters.slice(), locked: Object.assign({}, r.locked) }; });
    w.grPrev = null;
    w.grRecalc();
  });
  const xOf = id => w.grCalc.rows.filter(x => x.staff.id === id)[0];
  ok('мрежата: Толеранс 159,5 (under_tol 0,5), Извън 156,5 (недостижим), Точно 160',
    xOf('t1').official === 159.5 && xOf('t1').under_tol === 0.5 && xOf('t2').reachable === false && xOf('t3').diff === 0, JSON.stringify([xOf('t1').official, xOf('t2').diff, xOf('t3').diff]));
  let iss = [];
  await guard('grSubmitIssues', () => { iss = w.grSubmitIssues(); });
  ok('„Подай“: не спира за реда в толеранса, спира за −3,5', !iss.some(t => /^Толеранс/.test(t)) && iss.some(t => /^Извън/.test(t)) && !iss.some(t => /^Точно/.test(t)), iss.join(' | '));
  ok('брояч: 1 извън нормата (не 2); „1 в рамките на 3 ч. под нормата“', w.grOffCount() === 1 && /1 извън нормата/.test(w.grOffText(1)) && /1 в рамките на 3 ч\. под нормата/.test(w.grOffText(1)), w.grOffText(1));
  ok('computeMonth totals.offNorm — 1 (за overview при „Подай“)', w.grCalc.totals.offNorm === 1, w.grCalc.totals.offNorm);
  const wi = w.grWarnItems().filter(i => i.t === 'norm');
  ok('предупрежденията „норма“ — само за Извън', wi.length === 1 && /ИЗВЪН|Извън/.test(wi[0].name), JSON.stringify(wi.map(i => i.name)));
  let hint = 'x';
  await guard('grNormHint', () => { hint = w.grNormHint(xOf('t1'), true); });
  ok('💡 за реда в толеранса — няма', hint === null, JSON.stringify(hint));
  const gridOf = off => { w.grOfficial = off; const dv = w.document.createElement('div'); dv.innerHTML = w.grGridHtml(); return dv; };
  let gOff = null;
  await guard('grGridHtml', () => { gOff = gridOf(true); });
  const diffCell = id => { const i = w.grOrder.indexOf(w.grCalc.rows.indexOf(xOf(id))); const tr = gOff && gOff.querySelector('#gr-c-' + i + '-0'); const row = tr && tr.closest('tr'); return row && row.querySelector('td.gr-diff'); };
  const dT = diffCell('t1'), dX = diffCell('t2'), dE = diffCell('t3');
  ok('официален изглед, „До нормата“ на Толеранс: „-0.5“ се вижда, НЕ е червено, title „до 3 ч. под нормата — както ТРЗ (правило 3, 23.12.2026)“',
    !!dT && /^-0\.5/.test(dT.textContent) && !/dc2626/i.test(dT.getAttribute('style')) && dT.getAttribute('title').indexOf('до 3 ч. под нормата — както ТРЗ (правило 3, 23.12.2026)') >= 0 && !dT.querySelector('.gr-hint'),
    dT && dT.outerHTML.slice(0, 300));
  ok('…Извън (−3,5) — червено, Точно (0) — зелено', !!dX && /dc2626/i.test(dX.getAttribute('style')) && !!dE && /16a34a/i.test(dE.getAttribute('style')), (dX && dX.getAttribute('style')) + ' / ' + (dE && dE.getAttribute('style')));
  let gWork = null;
  await guard('grGridHtml work', () => { gWork = gridOf(false); w.grOfficial = false; });
  ok('работният изглед — без маркера на правило 3 (там е вътрешната цел)', !!gWork && !gWork.querySelector('td.gr-tol'));
  // „📤 Подай“ — истински клик по бутона от grGridPageHtml(). С Извън → ⛔ прозорецът; без Извън (Толеранс + Точно) → към подаването.
  const clickSubmit = async (label) => {
    const st = { modal: null, go: 0, conf: 0 };
    await guard('клик „Подай“ (' + label + ')', () => {
      const keep = { ce: w.grCanEdit, ui: w.grUnderInternal, go: w.grSubmitGo, cf: w.confirm };
      w.grCanEdit = () => true; w.grUnderInternal = () => [];       // правото и вътрешната цел — извън този тест
      w.grSubmitGo = () => { st.go++; }; w.confirm = () => { st.conf++; return true; };
      try {
        const old = h.doc.getElementById('gr-submit-modal'); if (old) old.remove();
        const host = h.doc.createElement('div'); host.innerHTML = w.grGridPageHtml(); h.doc.body.appendChild(host);
        const b = Array.from(host.querySelectorAll('button')).filter(x => /Подай/.test(x.textContent))[0];
        H.realClick(w, b, '📤 Подай');
        host.remove();
        const md = h.doc.getElementById('gr-submit-issues');
        st.modal = md ? md.textContent : null;
      } finally { w.grCanEdit = keep.ce; w.grUnderInternal = keep.ui; w.grSubmitGo = keep.go; w.confirm = keep.cf; }
    });
    return st;
  };
  const c1 = await clickSubmit('и тримата');
  ok('клик „📤 Подай“ с тримата: ⛔ прозорецът изброява само Извън (Толеранс — не), подаване няма',
    c1.modal !== null && /Извън/.test(c1.modal) && !/Толеранс/.test(c1.modal) && c1.go === 0, JSON.stringify(c1));
  await guard('без Извън', () => {
    w.grData.staff = w.grData.staff.filter(s => s.id !== 't2'); w.grData.rows = w.grData.rows.filter(r => r.staff_id !== 't2'); delete w.grRows.t2;
    w.grRecalc();
  });
  const c2 = await clickSubmit('Толеранс + Точно');
  ok('клик „📤 Подай“ с Толеранс + Точно: без ⛔ прозорец, питането и подаването тръгват', c2.modal === null && c2.conf === 1 && c2.go === 1, JSON.stringify(c2));
  await guard('връщам Извън', () => {
    w.grData.staff = JSON.parse(JSON.stringify(staff)); w.grData.rows = JSON.parse(JSON.stringify(rows));
    w.grRows.t2 = { letters: inB.L.slice(), locked: Object.assign({}, inB.lk) };
    w.grRecalc();
  });
  let snap = null;
  await guard('grSnapshot', () => { snap = w.grSnapshot(); });
  const sT = snap && snap.rows.filter(r => r.staff_id === 't1')[0];
  ok('снимката: official 159,5, target 160, diff −0,5 (реалната разлика)', !!sT && sT.official === 159.5 && sT.target === 160 && sT.diff === -0.5, sT && JSON.stringify([sT.official, sT.diff]));
  let m = null;
  await guard('grExportModel', () => { m = w.grExportModel(); });
  const mT = m && m.rows.filter(r => /^Толеранс/.test(r.name))[0], mX = m && m.rows.filter(r => /^Извън/.test(r.name))[0];
  ok('Excel за ТРЗ (модел): Толеранс — 159,5 ч., без „извън нормата“; Извън — с бележката', !!mT && mT.hours === 159.5 && !mT.off && !!mX && /извън нормата/.test(mX.off), m ? JSON.stringify([mT && mT.hours, mT && mT.off, mX && mX.off]) : 'няма модел');
  await guard('grPrintGrafik', () => {
    if (!h.doc.getElementById('mod-print')) { const mp = h.doc.createElement('div'); mp.id = 'mod-print'; h.doc.body.appendChild(mp); }
    const orig = w.grExportModel; w.grExportModel = function () { const x = orig.apply(this, arguments); if (x) x.blocking = []; return x; };
    try { w.grPrintGrafik(); } finally { w.grExportModel = orig; }
  });
  const tr = Array.from(h.doc.querySelectorAll('#grp-tbl tr.grp-row')).filter(t => /Толеранс/.test(t.textContent))[0];
  ok('печат „График за явяване“: „чов. часове“ на Толеранс — 159,5', !!tr && /^159[.,]5$/.test(tr.children[3 + 31 + 1].textContent), tr ? Array.from(tr.children).slice(30, 38).map(c => c.textContent).join('|') : 'няма печат');
  // Подаден месец (снимка): ред в толеранса не блокира печата, ред извън — блокира.
  const sX = snap && snap.rows.filter(r => r.staff_id === 't2')[0];
  let mSnap = null;
  await guard('grExportModel snap', () => {
    const keep = { st: w.grData.status, mr: w.grData.month_row };
    const hd = { company_name: 'Д', company_eik: '1', company_addr: 'а', store_blank_name: 'б', approver: 'у' };
    w.grData.status = 'submitted'; w.grData.month_row = { snapshot: Object.assign({ header: hd }, snap) };
    try { mSnap = w.grExportModel(); } finally { w.grData.status = keep.st; w.grData.month_row = keep.mr; }
  });
  ok('подаден месец (снимка): blocking — само за Извън, не за Толеранс', !!mSnap && !mSnap.blocking.some(t => /Толеранс/.test(t)) && mSnap.blocking.some(t => /Извън/.test(t)) &&
    !mSnap.rows.filter(r => /^Толеранс/.test(r.name))[0].off,
    mSnap ? JSON.stringify(mSnap.blocking) : 'няма модел');
  const pr = E.presence(SETUP, '2026-12', [sT], []).rows[0];
  ok('присъствената по снимката: 159,5 ч. (през E.officialTotals)', pr.hours === 159.5, JSON.stringify([pr.hours, pr.realDiff]));
  let gh = '';
  await guard('grGuestHrs', () => { gh = w.grGuestHrs({ codes: sT.codes, hours_per_day: 8, official: 999 }); });
  ok('гост (часовете от кодовете): „159,5“ / „159.5“', /^159[.,]5/.test(gh), gh);
  let pm = null;
  await guard('grPeopleModel', () => { pm = w.grPeopleModel({ month: '2026-12-01', egn: {}, stores: [{ store: 'Кърджали', company: 'Д', status: 'submitted', filed: true, setup: SETUP, snapshot: { rows: [sT, sX] }, changes: [] }] }, '2026-12'); });
  const HD = w.GR_PEOPLE_HEAD, iW = HD.indexOf('Отработени (ч.)'), iN = HD.length - 1;
  const pT = pm && pm.rows.filter(r => /Толеранс/.test(r.join('|')))[0], pX = pm && pm.rows.filter(r => /Извън/.test(r.join('|')))[0];
  ok('отчет по хора: Толеранс — „Отработени“ 159,5, бележката без „извън нормата“; Извън — с нея',
    !!pT && pT[iW] === 159.5 && !/извън нормата/.test(String(pT[iN])) && !!pX && /извън нормата/.test(String(pX[iN])), pm && JSON.stringify([pT && pT[iW], pT && pT[iN], pX && pX[iN]]));

  report();
})();
