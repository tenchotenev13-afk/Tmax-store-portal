/* Работният график — като Excel-а на обектите (решение на Тенчо 22.12.2026, сесия grafik-raboten-kato-excel).
   Еталон — бланката на обектите (лист „Декември“): норма = NETWORKDAYS × 8 (всички делници, вкл. официалните
   празници; декември 2026 = 184); часове = смените + О × 8 + О4 × 4 + числата; Б и НО — 0 ч. и НЕ свалят
   нормата (НО — отделно, като брой дни). Официалният график и присъствената — по наредбата, без промяна.
   Официалните числа долу са сметнати със старата версия на двигателя (origin/main 491a7a1f, преди промяната) и
   са заковани тук — промяната не бива да ги мести.
   Настройката — tests/fixtures/grafik-kardzhali-2026-12.json.
   node tests/grafik-raboten-kato-excel.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, realClick } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const E = require(path.join(ROOT, 'grafik-engine.js'));
const SETUP = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-kardzhali-2026-12.json')).setup;

const P = E.prepare(SETUP);
const D12 = E.monthInfo('2026-12', SETUP.extra_days);
const S8 = { hours_per_day: 8 };
// П във всички обикновени делници, 1 и 2.12 (вторник, сряда) — по избор.
const mk = (l1, l2) => { const a = new Array(D12.days).fill(''); for (let i = 0; i < D12.days; i++) if (D12.dow[i] <= 5 && !D12.holiday[i]) a[i] = 'П'; a[0] = l1; a[1] = l2; return a; };
const row = L => E.computeRow(P, D12, S8, L, {});
const offOf = r => JSON.stringify({ target: r.target, diff: r.diff, official: r.official, codes: r.codes.join(','), removed: r.removed.join(','), hol: r.holidayHours, msg: r.message, reach: r.reachable, norm: r.norm });
const REST = ',Д1/З,,,Д1/З,Д1/З,Д1/З,Д1/З,Д1/З,,,Д1/З,Д1/З,Д1/З,Д1/З,Д1/З,,,Д1/З,Д1/З,Д1/З,,,,,,Д1/З,Д1/З,А3';
// Официалните числа ПРЕДИ промяната (старият двигател, същите букви) — заковани.
const OFF_BEFORE = {
  empty: { target: 160, diff: 0, official: 160, codes: ',,Д5/З,Д5/З,,,Д5/З,Д5/З,Д4/З,Д4/З,Д4/З,,,Д4/З,Д1/З,Д1/З,Д1/З,Д1/З,,,Д1/З,Д1/З,Д1/З,,,,,,Д1/З,Д1/З,А3', removed: '', hol: 0, msg: 'OK', reach: true, norm: 160 },
  B: { target: 144, diff: 0, official: 144, codes: 'Б,Б,Д4/З' + REST, removed: '', hol: 0, msg: 'OK', reach: true, norm: 160 },
  O: { target: 144, diff: 0, official: 144, codes: 'О,О,Д4/З' + REST, removed: '', hol: 0, msg: 'OK', reach: true, norm: 160 },
  O4: { target: 160, diff: 0, official: 160, codes: 'Д5/1,,Д5/З,Д5/З,,,Д5/З,Д5/З,Д4/З,Д4/З,Д1/З,,,Д1/З,Д1/З,Д1/З,Д1/З,Д1/З,,,Д1/З,Д1/З,Д1/З,,,,,,Д1/З,Д1/З,А3', removed: '', hol: 0, msg: 'OK', reach: true, norm: 160 },
  NO: { target: 144, diff: 0, official: 144, codes: 'Н,Н,Д4/З' + REST, removed: '', hol: 0, msg: 'OK', reach: true, norm: 160 }
};
// Присъствената (realDiff / intDiff / total) от снимката на подадения месец — преди промяната.
const PRES_BEFORE = { real: 0, int: -24, tot: 160 };

(async () => {
  const rE = row(mk('', '')), rB = row(mk('Б', 'Б')), rO = row(mk('О', 'О')), rO4 = row(mk('О4', '')), rN = row(mk('НО', 'НО'));

  section('1. Работният — целта е пълната норма (декември 2026: 23 делника × 8 = 184)');
  ok('без отсъствия (1 и 2.12 празни): цел 184, 18 П × 8 = 144 → −40', rE.intTarget === 184 && rE.intHours === 144 && rE.intDiff === -40 && rE.internal === 144, JSON.stringify([rE.intTarget, rE.intHours, rE.intDiff]));
  ok('2 дни Б: цел 184 (не 168), часовете без тях 144 → −40, „под нормата“', rB.intTarget === 184 && rB.intHours === 144 && rB.intDiff === -40 && rB.internalNorm === 184, JSON.stringify([rB.intTarget, rB.intHours, rB.intDiff, rB.internalNorm]));
  ok('2 дни О: + 16 ч. спрямо празните дни (144 → 160), цел 184 → −24', rO.intTarget === 184 && rO.intHours === rE.intHours + 16 && rO.intHours === 160 && rO.intDiff === -24, JSON.stringify([rO.intTarget, rO.intHours, rO.intDiff]));
  ok('О4 на 1.12: + 4 ч. (144 → 148), цел 184', rO4.intTarget === 184 && rO4.intHours === rE.intHours + 4 && rO4.intDiff === -36, JSON.stringify([rO4.intTarget, rO4.intHours, rO4.intDiff]));
  ok('2 дни НО: 0 ч. (144), цел 184, брояч НО = 2', rN.intTarget === 184 && rN.intHours === 144 && rN.intDiff === -40 && rN.noDays === 2, JSON.stringify([rN.intTarget, rN.intHours, rN.noDays]));
  ok('Б не брои НО; О / О4 — също не', rB.noDays === 0 && rO.noDays === 0 && rO4.noDays === 0 && rE.noDays === 0);
  ok('„Часове“ (internal) = intHours във всеки случай', [rE, rB, rO, rO4, rN].every(r => r.internal === r.intHours));
  const r4 = E.computeRow(P, D12, { hours_per_day: 4 }, mk('О', 'О'), {}), r40 = E.computeRow(P, D12, { hours_per_day: 4 }, mk('', ''), {});
  ok('договор 4 ч.: О = 4 ч. (договорът), цел 23 × 4 = 92', r4.intTarget === 92 && r4.intHours === r40.intHours + 8, JSON.stringify([r4.intTarget, r4.intHours, r40.intHours]));
  const rH = E.computeRow(P, D12, { hours_per_day: 8, hired_on: '2026-12-15' }, mk('', '').map((v, j) => j >= 14 ? v : ''), {});
  ok('назначен 15.12: целта — делниците от датата (13 × 8 = 104), както досега', rH.intTarget === 104, String(rH.intTarget));
  const rM = E.computeRow(P, D12, { hours_per_day: 8, maternity_from: '2026-10-01', maternity_to: '2026-12-11' }, mk('', '').map((v, j) => j >= 11 ? v : ''), {});
  ok('майчинство до 11.12: дните му извън целта (23 − 9 = 14 × 8 = 112), както досега', rM.intTarget === 112, String(rM.intTarget));

  section('2. Официалният — без промяна (числата от двигателя преди промяната)');
  const now = { empty: rE, B: rB, O: rO, O4: rO4, NO: rN };
  Object.keys(OFF_BEFORE).forEach(k => ok('официален „' + k + '“: цел / часове / разлика / кодове / махнати — като преди', offOf(now[k]) === JSON.stringify(OFF_BEFORE[k]), offOf(now[k])));
  Object.keys(now).forEach(k => {
    const r = now[k], pr = E.presence(SETUP, '2026-12', [{ staff_id: 'q', hours_per_day: 8, codes: r.codes, norm: r.norm, norm_internal: r.normInternal }], []).rows[0];
    ok('присъствената „' + k + '“: realDiff / intDiff / total — като преди', pr.realDiff === PRES_BEFORE.real && pr.intDiff === PRES_BEFORE.int && pr.total === PRES_BEFORE.tot, JSON.stringify([pr.realDiff, pr.intDiff, pr.total]));
  });
  ok('normInternal (снимката, norm_internal) — пак 184', [rE, rB, rO, rN].every(r => r.normInternal === 184));

  section('3. Сигналите („✎ Промени“ / „Днес“): Б / НО след одобрение — НЕ „не стигат часове“');
  /* Присъствената / сигналите остават по наредбата (E.presence — непипана): отсъствието сваля целта с договора, т.е.
     Б / НО на мястото на 8-часова смяна (Д1/З, 15 и 16.12) не мести сигнала. На мястото на по-дълга смяна (Д5/З,
     10,5 ч.) сигналът пада с разликата над 8 ч. — така е и преди промяната (не е от нея). */
  const snap = [{ staff_id: 'q', hours_per_day: 8, codes: rE.codes, norm: rE.norm, norm_internal: rE.normInternal }];
  const s0 = E.changeSignals(SETUP, '2026-12', snap, [])['q'];
  ['Б', 'Н', 'О'].forEach(a => {
    const s1 = E.changeSignals(SETUP, '2026-12', snap, [{ staff_id: 'q', day: 15, actual: a }, { staff_id: 'q', day: 16, actual: a }])['q'];
    ok('„' + a + '“ на 15 и 16.12 (Д1/З) след одобрение — сигналът за нормата не пада (' + s0.diff + ' → ' + s1.diff + ')', s1.diff === s0.diff, JSON.stringify([s0.diff, s1.diff]));
  });

  section('4. Януари 2027 (почивен 1.01) → 160');
  const J1 = E.monthInfo('2027-01', [{ day: '2027-01-01' }]);
  const LJ = new Array(J1.days).fill(''); for (let i = 0; i < J1.days; i++) if (J1.dow[i] <= 5 && !J1.holiday[i]) LJ[i] = 'П';
  const LJB = LJ.slice(); LJB[3] = 'Б'; LJB[4] = 'Б';
  const rJ = E.computeRow(P, J1, S8, LJ, {}), rJB = E.computeRow(P, J1, S8, LJB, {});
  ok('януари 2027: цел 20 × 8 = 160, 20 П → 0', rJ.intTarget === 160 && rJ.intDiff === 0, JSON.stringify([rJ.intTarget, rJ.intDiff]));
  ok('януари 2027, 2 дни Б: цел пак 160, −16', rJB.intTarget === 160 && rJB.intDiff === -16, JSON.stringify([rJB.intTarget, rJB.intDiff]));

  section('4б. 💡 (работният изглед) не предлага смяна в ден, в който човекът е в отсъствие (решение на Тенчо 22.12)');
  /* Всички делници (вкл. празниците) с П, свободни остават само събота / неделя. Петък 4.12 и понеделник 7.12 —
     отсъствие → 5 и 6.12 са ВЪТРЕ в него. Преди: 💡 предлагаше точно 5 и 6.12 (първите свободни). */
  const allWd = () => { const a = new Array(D12.days).fill(''); for (let i = 0; i < D12.days; i++) if (D12.dow[i] <= 5) a[i] = 'П'; return a; };
  const with47 = (l4, l7) => { const a = allWd(); a[3] = l4; a[6] = l7; return a; };
  const hintOf = (L, st, lk) => E.normHint(P, D12, st || S8, L, lk || {}, null, 'internal');
  const daysOf = h => (h && h.days) || [];
  [['Б', 'Б'], ['О4', 'О4'], ['НО', 'Б']].forEach(([a, b]) => {
    const hh = hintOf(with47(a, b));
    ok('„' + a + '“ на 4.12 и „' + b + '“ на 7.12: 💡 предлага, но не 5 / 6.12 (' + daysOf(hh).join(',') + ')', !!hh && hh.kind === 'add' && daysOf(hh).length > 0 && daysOf(hh).indexOf(5) < 0 && daysOf(hh).indexOf(6) < 0, JSON.stringify(hh));
  });
  const hO = hintOf(with47('О', 'О'));
  ok('„О“ на 4 и 7.12 — на целта (О = 8 ч.), без 💡', hO === null, JSON.stringify(hO));
  const hBP = hintOf(with47('Б', 'П'));
  ok('контрола: Б на 4.12, П на 7.12 — 5.12 не е вътре в отсъствие → 💡 го предлага', daysOf(hBP).indexOf(5) >= 0, JSON.stringify(hBP));
  const Lm = allWd().map((v, j) => j < 4 ? '' : v); Lm[6] = 'Б';
  const hM = hintOf(Lm, { hours_per_day: 8, maternity_from: '2026-10-01', maternity_to: '2026-12-04' });
  ok('майчинство до 4.12, Б на 7.12 — 5 / 6.12 (и дните на майчинството) не се предлагат', !!hM && daysOf(hM).every(d => d > 6), JSON.stringify(hM));

  section('5. Портала: „НО“ в клетката „Часове“, лентата, прозорецът при „Подай“ — не спира');
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' }, data: {}, globals: { currentSession: 'sess.sig' } });
  const w = h.w;
  const st = (id, n, o) => Object.assign({ id, short_name: n, full_name: n + ' Тест', contract_title: 'продавач', sort_order: +id.slice(1), hours_per_day: 8, hired_on: null, left_on: null,
    maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false }, o || {});
  const staff = [st('k1', 'НЕПЛАТЕН'), st('k2', 'БОЛЕН'), st('k3', 'ПЪЛЕН')];
  const full = (() => { const a = new Array(D12.days).fill(''); for (let i = 0; i < D12.days; i++) if (D12.dow[i] <= 5) a[i] = 'П'; return a; })();   // 23 × 8 = 184
  const L = { k1: full.map((v, j) => j < 2 ? 'НО' : v), k2: full.map((v, j) => j < 2 ? 'Б' : v), k3: full.slice() };
  await guard('grRecalc', () => {
    w.grMonth = '2026-12';
    w.grData = { setup: SETUP, staff: JSON.parse(JSON.stringify(staff)), rows: Object.keys(L).map(k => ({ staff_id: k, letters: L[k].slice(), locked: {} })) };
    w.grRows = {}; Object.keys(L).forEach(k => { w.grRows[k] = { letters: L[k].slice(), locked: {} }; });
    w.grPrev = null;
    w.grRecalc();
  });
  const by = {}; w.grCalc.rows.forEach(x => { by[x.staff.id] = x; });
  ok('мрежата: НО 168 / 184 (НО 2), Б 168 / 184, пълният 184 / 184', by.k1.intHours === 168 && by.k1.intTarget === 184 && by.k1.noDays === 2 && by.k2.intHours === 168 && by.k2.intTarget === 184 && by.k3.intDiff === 0,
    JSON.stringify(['k1', 'k2', 'k3'].map(k => [by[k].intHours, by[k].intTarget, by[k].noDays])));
  const div = w.document.createElement('div');
  await guard('grGridHtml', () => { div.innerHTML = w.grGridHtml(); });
  const cell = id => div.querySelector('#gr-row-' + id + ' .gr-int');
  ok('клетката „Часове“: НЕПЛАТЕН — „НО 2“ под числото, подсказка „НО: 2 дни“', !!cell('k1') && cell('k1').childNodes[0].textContent === '168' && (cell('k1').querySelector('.gr-no') || {}).textContent === 'НО 2' && /НО: 2 дни/.test(cell('k1').getAttribute('title')),
    cell('k1') && cell('k1').innerHTML);
  ok('БОЛЕН и ПЪЛЕН — без „НО“', !!cell('k2') && !cell('k2').querySelector('.gr-no') && !cell('k3').querySelector('.gr-no') && !/НО:/.test(cell('k2').getAttribute('title')));
  ok('подсказката не казва вече „минус отсъствията“', !/минус отсъствията/.test(div.innerHTML));
  /* 25.12.2026: липсващото само заради Б / НО не е „под нормата“ — без цвят, без брояч, извън прозореца. */
  const red = id => cell(id).getAttribute('style').indexOf('background:' + w.GR_GRID_FILL.under) >= 0;
  ok('само Б / НО до целта: никой не е червен, grUnderInternal е празен, „всички ≥ 184“ (25.12.2026)', !red('k1') && !red('k2') && !red('k3') && w.grUnderInternal().length === 0 && /^всички ≥ 184/.test(w.grOffText(w.grOffCount())), w.grOffText(w.grOffCount()));
  /* Още по два непокрити делника (16 ч.) — това вече е недостиг. */
  await guard('grRecalc с недостиг', () => { ['k1', 'k2'].forEach(k => { w.grRows[k].letters[2] = ''; w.grRows[k].letters[3] = ''; }); w.grRecalc(); div.innerHTML = w.grGridHtml(); });
  ok('под целта и след Б / НО: НЕПЛАТЕН и БОЛЕН (червен фон), ПЪЛЕН — не', red('k1') && red('k2') && !red('k3'));
  const under = w.grUnderInternal().map(x => x.staff.id).sort().join();
  ok('grUnderInternal: k1, k2', under === 'k1,k2', under);
  const txt = w.grOffText(w.grOffCount());
  ok('лентата: „2 под 184 · …“', /^2 под 184 · /.test(txt), txt);
  const iss = w.grSubmitIssues();
  ok('„Подай“: под вътрешната цел НЕ е спиращ проблем (grSubmitIssues без НЕПЛАТЕН / БОЛЕН)', !iss.some(t => /НЕПЛАТЕН|БОЛЕН/.test(t)), iss.join(' | '));
  let went = 0;
  w.grCanEdit = () => true; w.grCommitEdit = () => {}; w.grSubmitGo = () => { went++; };
  await guard('grSubmit', () => { w.grSubmit(); });
  const ul = w.document.getElementById('gr-under-list');
  ok('„Подай“ → прозорецът „⚠ Под вътрешната норма“ с двамата; НЕПЛАТЕН — „· НО 2 дни“', !!ul && ul.children.length === 2 && /НЕПЛАТЕН Тест — 152 ч\. вместо поне 184 · не стигат 16 ч\. \(без 16 ч\. за Б \/ НО\) · НО 2 дни/.test(ul.textContent) && /БОЛЕН Тест — 152 ч\. вместо поне 184 · не стигат 16 ч\. \(без 16 ч\. за Б \/ НО\)/.test(ul.textContent) && went === 0,
    ul && ul.textContent);
  const mtxt = (w.document.getElementById('gr-under-modal') || {}).textContent || '';
  ok('прозорецът: часовете заради Б или НО не се броят (25.12.2026), без „минус отсъствията“', /Часовете, които липсват заради Б или НО, не се броят\./.test(mtxt) && !/минус отсъствията/.test(mtxt), mtxt.slice(0, 200));
  await guard('click', () => { realClick(w, w.document.getElementById('gr-under-go')); });
  ok('„📤 Подай все пак“ подава (grSubmitGo — веднъж)', went === 1, String(went));

  report();
})();
