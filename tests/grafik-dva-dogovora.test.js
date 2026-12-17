/* Работен график — два договора и „К“ под 8 ч. (решения на Тенчо 17.12.2026, вместо отговор от ТРЗ; сесия grafik-dva-dogovora).
   1. Човек с 2 договора (pair_id / pair_part): отпада „само П, О, Б, НО“. В работния — всяка буква и всяко число, както при
      всички. В официалния (разпределението — избор на чата, „както ние решим“): всеки работен ден е при ВСЕКИ от двата договора
      с обикновената смяна по договора — както П: първият — „П“ за договора (Д5/1), вторият — „В“ (Д5/2); „К“ — „К“ на двата.
      Отсъствията — както досега. Изравняване, правила 1–3 и „разрешено под нормата“ — по всеки договор отделно. Часовете над
      официалните остават в работния: денят на човека (вътрешните на буквата при сбора на договорите) се дели по договорите.
   2. „К“ при договор под 8 ч.: в официалния остава „К“, но се брои с часовете по договора (4 ч. → 4), не с пълната смяна;
      при 8 ч. — както досега (пълната смяна). Вътрешните — internal_hours на „К“, без промяна.
   Данни: setup на Враца 12.2026 (tests/fixtures/grafik-vratsa-2026-12.json, обезличено; З1; 01.12 — вторник; пълната смяна 10,5).
   Сървърът (save_rows / submit / daily_save за двойката) — supabase/functions/grafik-api/handler.test.ts.
   node tests/grafik-dva-dogovora.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));

(async () => {
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: { id: 'u-mgr', email: 'mgr@temax.bg', display_name: 'Управител', role: 'store', store_name: 'Враца' }, data: {}, globals: { currentSession: 'sess.sig' } });
  const w = h.w, E = w.GrafikEngine;
  const M = E.monthInfo('2026-12', F.setup.extra_days), P = E.prepare(F.setup);
  const reg = []; for (let i = 0; i < M.days; i++) if (M.dow[i] <= 5 && !M.holiday[i]) reg.push(i);
  const sats = []; for (let i = 0; i < M.days; i++) if (M.dow[i] === 6 && !M.holiday[i]) sats.push(i);
  const mk = (id, hpd, extra) => Object.assign({ id, short_name: 'С' + id, full_name: 'Служител ' + id, contract_title: 'продавач', sort_order: 1, hours_per_day: hpd, hired_on: '2026-01-01',
    left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false }, extra || {});
  const A = mk('a', 4, { pair_id: 'p', pair_part: 1, contract_title: 'склад' }), B = mk('b', 4, { pair_id: 'p', pair_part: 2, contract_title: 'шофьор' });
  const base = () => { const L = new Array(M.days).fill(''); reg.forEach(i => { L[i] = 'П'; }); return L; };
  const pairMonth = (LA, setup) => E.computeMonth(setup || F.setup, '2026-12', [{ staff: A, letters: LA, locked: {} }, { staff: B, letters: [], locked: {} }]).rows;
  const load = (rows) => {
    w.grMonth = '2026-12'; w.grStore = 'Враца';
    w.grData = { setup: F.setup, staff: rows.map(r => r.s), rows: rows.map(r => ({ staff_id: r.s.id, letters: r.L.slice(), locked: {} })) };
    w.grRows = {}; rows.forEach(r => { w.grRows[r.s.id] = { letters: r.L.slice(), locked: {} }; });
    w.grSaved = {}; rows.forEach(r => { w.grSaved[r.s.id] = 1; });
    w.grPrev = null; w.grRecalc();
  };
  ok('данни: 20 обикновени делника, пълната смяна З1 = 10,5', reg.length === 20 && P.fullHours === 10.5, reg.length + ' / ' + P.fullHours);

  section('1. Двойка 4 + 4 с „ЗД/1“ / „9“ / „В“ / „К“ → приема се, официален по договор за двете части');
  const L1 = base(); L1[reg[0]] = 'ЗД/1'; L1[reg[1]] = '9'; L1[reg[2]] = 'В'; L1[reg[3]] = 'К';
  const [x1, x2] = pairMonth(L1);
  ok('без „pair_letter“ / „unknown“ / „hours_nocode“ на двата реда', ![x1, x2].some(x => x.warnings.some(v => ['pair_letter', 'unknown', 'hours_nocode', 'no_contract'].indexOf(v.type) >= 0)), JSON.stringify(x1.warnings.concat(x2.warnings).map(v => v.type)));
  ok('първият: ЗД/1, 9, В → Д5/1 (кодът на „П“ за 4 ч.), К → К', [0, 1, 2].every(k => x1.codes[reg[k]] === 'Д5/1') && x1.codes[reg[3]] === 'К', [0, 1, 2, 3].map(k => x1.codes[reg[k]]).join());
  ok('вторият: буквите от първия — В, В, В, К → Д5/2 ×3, К', [0, 1, 2].every(k => x2.codes[reg[k]] === 'Д5/2') && x2.codes[reg[3]] === 'К' && x2.pair.letters[reg[0]] === 'В' && x2.pair.letters[reg[3]] === 'К', [0, 1, 2, 3].map(k => x2.codes[reg[k]]).join());
  ok('официалният — по договора: 20 × 4 = 80 / 80 и на двата (К = 4 ч., не 10,5), нищо не е махнато', [x1, x2].every(x => x.official === 80 && x.target === 80 && x.diff === 0 && !x.removed.length), [x1, x2].map(x => x.official + '/' + x.target + ' rm ' + x.removed).join(' · '));
  // Денят на човека: ЗД/1 10,5 · 9 · В 8 · К 11 · 16 × П 8 = 166,5 → по 83,25 на договор (4 : 4).
  ok('вътрешните: денят на човека се дели 4 : 4 — по 83,25 на двата (сбор 166,5)', x1.internal === 83.25 && x2.internal === 83.25, x1.internal + ' / ' + x2.internal);
  ok('…ЗД/1 → 5,25 + 5,25; 9 → 4,5 + 4,5; П — както досега (4 + 4)', E.rowDayInternal(P, A, B, 'ЗД/1', '', 2) === 5.25 && E.rowDayInternal(P, B, A, 'В', '', 2, 'ЗД/1') === 5.25 &&
    E.rowDayInternal(P, A, B, '9', '', 3) === 4.5 && E.rowDayInternal(P, B, A, 'В', '', 3, '9') === 4.5 && E.rowDayInternal(P, A, B, 'П', '', 3) === 4 && E.rowDayInternal(P, B, A, 'В', '', 3, 'П') === 4);

  section('1б. Над нормата → изравняване / правило 2 по всеки договор отделно');
  const L1b = L1.slice(); L1b[sats[0]] = 'ЗД/1'; L1b[sats[1]] = '9';      // + 2 съботи → 88 / 80
  const [y1, y2] = pairMonth(L1b);
  ok('двете съботи — Д5/1 на първия, Д5/2 на втория, преди правило 2', y1.before[sats[0]] === 'Д5/1' && y2.before[sats[1]] === 'Д5/2', y1.before[sats[0]] + ' ' + y2.before[sats[1]]);
  ok('правило 2 и на двата: 80 / 80, махнати двете съботи', [y1, y2].every(x => x.official === 80 && x.diff === 0 && x.removed.join() === [sats[0] + 1, sats[1] + 1].sort((a, b) => a - b).join()), [y1, y2].map(x => x.official + ' rm ' + x.removed).join(' · '));
  ok('работният (буквите) не е пипнат — вътрешните пак се делят: по 83,25 + 5,25 + 4,5', y1.internal === 83.25 + 5.25 + 4.5 && y2.internal === y1.internal, y1.internal + ' / ' + y2.internal);

  section('1в. Двойка с отсъствие');
  const L1c = L1.slice(); L1c[reg[5]] = 'О'; L1c[reg[6]] = 'Б';
  const [z1, z2] = pairMonth(L1c);
  ok('О / Б — и на двата реда; целта на всеки 80 − 2 × 4 = 72; официалният 72 / 72', z1.codes[reg[5]] === 'О' && z2.codes[reg[5]] === 'О' && z1.codes[reg[6]] === 'Б' && z2.codes[reg[6]] === 'Б' &&
    [z1, z2].every(x => x.target === 72 && x.official === 72 && x.diff === 0), [z1, z2].map(x => x.official + '/' + x.target).join(' · '));
  ok('под нормата (без ден) → недостижимо и на двата (−4); с „разрешено под нормата“ на първия — само той е наред', (() => {
    const L = L1.slice(); L[reg[19]] = '';
    const [u1, u2] = pairMonth(L);
    const A2 = Object.assign({}, A, { under_norm_ok: true, under_norm_reason: 'по решение' });
    const v = E.computeMonth(F.setup, '2026-12', [{ staff: A2, letters: L, locked: {} }, { staff: B, letters: [], locked: {} }]).rows;
    return u1.diff === -4 && u2.diff === -4 && !E.rowNormOk(u1) && E.rowNormOk(v[0]) && !E.rowNormOk(v[1]);
  })());

  section('1в2. О4 при двойка (17.12, бланката на ТРЗ: „4 ч. работа + 4 ч. отпуск“) → първият Д5/1, вторият „О“');
  ok('E.pairLetter: О4 → О; О4 не е „нов“ работен ден', E.pairLetter('О4', P) === 'О' && !E.pairNew('О4') && E.pairLetters(['О4', 'П'], P).join() === 'О,В');
  const L1o = L1.slice(); L1o[reg[5]] = 'О4';
  const [q1, q2] = pairMonth(L1o);
  ok('първият: О4 → Д5/1 (4 ч.), целта — 80, официалният 80 / 80', q1.codes[reg[5]] === 'Д5/1' && q1.target === 80 && q1.official === 80 && q1.diff === 0, q1.codes[reg[5]] + ' ' + q1.official + '/' + q1.target);
  ok('вторият: „О“ (не Д5/2), целта 80 − 4 = 76, официалният 76 / 76', q2.codes[reg[5]] === 'О' && q2.pair.letters[reg[5]] === 'О' && q2.target === 76 && q2.official === 76 && q2.diff === 0, q2.codes[reg[5]] + ' ' + q2.official + '/' + q2.target);
  ok('вътрешните на деня: първият 4 (О4), вторият 0 (отпуск)', E.rowDayInternal(P, A, B, 'О4', '', 3) === 4 && E.rowDayInternal(P, B, A, 'О', '', 3, 'О4') === 0 && q1.internal === 83.25 - 4 + 4 && q2.internal === 83.25 - 4, q1.internal + ' / ' + q2.internal);

  section('1г. Мрежата и „Подай“ (браузърът)');
  await guard('grRecalc двойка', () => load([{ s: A, L: L1 }, { s: B, L: E.pairLetters(L1, P) }]));
  ok('„Подай“ — нищо (grSubmitIssues)', w.grSubmitIssues().length === 0, JSON.stringify(w.grSubmitIssues()));
  ok('⚠ — нито „pair_letter“, нито 🚫', !w.grWarnItems().some(v => v.t === 'pair_letter' || v.block), JSON.stringify(w.grWarnItems().filter(v => v.block)));
  ok('вторият е сметнат от първия (grPairSynced) — „Подай“ не записва пак', w.grPairSynced(w.grCalcById('a'), w.grCalcById('b')) === true);
  w.grSel = { r: 0, d: reg[4] };
  ok('въвеждане на „ЛД“ / „10,5“ в реда на първия → приема се (без отказ)', w.grSetCell(0, reg[4], 'ЛД') === true && w.grSetCell(0, reg[5], '10,5') === true && w.grRows.a.letters[reg[4]] === 'ЛД');
  const LX = base(); LX[reg[0]] = 'К';
  await guard('grRecalc К', () => load([{ s: mk('k4', 4), L: LX }, { s: mk('k8', 8), L: LX.map(v => v === 'П' ? 'П' : v) }]));
  const k4 = w.grCalcById('k4'), k8 = w.grCalcById('k8');
  ok('мрежата: 4 ч. с К → 80 / 80, без махане; 8 ч. с К → както досега (пълната смяна 10,5 → правило 2 / изравняване)', k4.official === 80 && k4.diff === 0 && !k4.removed.length && k8.before[reg[0]] === 'К', k4.official + ' ' + k4.removed + ' / ' + k8.official);

  section('2. „К“ при 4 ч. → официален „К“ с 4 ч.; при 8 ч. — както досега');
  ok('E.codeHours: К при 4 ч. → 4; при 8 ч. и без договор → 10,5 (пълната); работен код — без промяна', E.codeHours(P, 'К', 4) === 4 && E.codeHours(P, 'К', 8) === 10.5 && E.codeHours(P, 'К') === 10.5 && E.codeHours(P, 'Д5/1', 4) === 4 && E.codeHours(P, 'Д5/З', 4) === 10.5);
  const xk = E.computeRow(P, M, { hours_per_day: 4 }, LX, {});
  ok('ред 4 ч.: код „К“, 20 × 4 = 80 / 80, без махане', xk.codes[reg[0]] === 'К' && xk.official === 80 && xk.diff === 0 && !xk.removed.length, xk.official + ' rm ' + xk.removed);
  ok('…вътрешните — internal_hours на „К“ (11), без промяна', xk.internal === 19 * 4 + 11, xk.internal);
  const T4 = E.officialTotals(P, M, xk.codes, 4), T8 = E.officialTotals(P, M, xk.codes, 8);
  ok('officialTotals: същите кодове — при 4 ч. 80, при 8 ч. К = 10,5 (86,5)', T4.hours === 80 && T8.hours === 86.5, T4.hours + ' / ' + T8.hours);
  const x8 = E.computeRow(P, M, { hours_per_day: 8 }, LX.map(v => v === 'П' ? 'П' : v), {});
  ok('ред 8 ч. с К: К = 10,5 (19 × 8 + 10,5 = 162,5 → изравняване до 160), както досега', x8.codes[reg[0]] === 'К' && E.codeHours(P, 'К', 8) === 10.5 && x8.official === 160, x8.official + ' ' + x8.removed);
  const snap = [{ staff_id: 'k4', hours_per_day: 4, codes: xk.codes.slice(), norm: 80 }, { staff_id: 'k8', hours_per_day: 8, codes: x8.codes.slice(), norm: 160 }];
  const pr = E.presence(F.setup, '2026-12', snap, [{ staff_id: 'k4', day: reg[1] + 1, actual: 'К' }, { staff_id: 'k8', day: reg[1] + 1, actual: 'К' }]).rows;
  ok('присъствената: К (план) и К (промяна) при 4 ч. → 4 ч.; при 8 ч. → 10,5', pr[0].cells[reg[0]].v === 4 && pr[0].cells[reg[1]].v === 4 && pr[1].cells[reg[1]].v === 10.5 && pr[0].hours === 80, JSON.stringify([pr[0].cells[reg[0]].v, pr[0].cells[reg[1]].v, pr[1].cells[reg[1]].v, pr[0].hours]));
  // Excel за ТРЗ — моделът и формулата за часовете (ExcelJS от npm, както grafik-ui).
  w.grData.setup = Object.assign({}, F.setup, { company: { name: 'Д', eik: '1', addr: 'а' }, store: { blank_name: 'Т' }, approver: 'А', missing: [] });
  const m = w.grExportModel();
  const r4 = m.rows.filter(r => r.hpd === 4)[0], r8 = m.rows.filter(r => r.hpd === 8)[0];
  ok('Excel модел: К при 4 ч. — бележка „командировка — 4 ч. (по договора…)“, часовете 80', !!r4 && /^командировка — 4 ч\. \(по договора/.test(r4.cell[reg[0] + 1].note) && r4.hours === 80, r4 && JSON.stringify(r4.cell[reg[0] + 1]));
  ok('…при 8 ч. — „10,5 ч. (пълната смяна)“, както досега', !!r8 && /^командировка — 10,5 ч\. \(пълната смяна\)/.test(r8.cell[reg[0] + 1].note), r8 && JSON.stringify(r8.cell[reg[0] + 1]));
  const ExcelJS = require(path.join(ROOT, 'node_modules', 'exceljs'));
  const wb = w.grBuildTrzWorkbook(m, ExcelJS), ws = wb.worksheets[0];
  const forms = []; ws.eachRow(r => r.eachCell(c => { const fx = c.value && c.value.formula; if (fx && /COUNTIF\([A-Z]+\d+:[A-Z]+\d+,"К"\)\*/.test(fx)) forms.push(fx); }));
  ok('формулата за часовете: К × 4 на реда с 4 ч., К × 10,5 на реда с 8 ч.', forms.length === 2 && forms.some(f => /,"К"\)\*4(\+|$)/.test(f)) && forms.some(f => /,"К"\)\*10\.5(\+|$)/.test(f)), JSON.stringify(forms.map(f => f.match(/,"К"\)\*[\d.]+/)[0])));

  ok('мобилният изглед (grLegendCode с договора на реда): К при 4 ч. → „4 ч.“; при 8 ч. / без договор → „10,5 ч.“',
    /· 4 ч\./.test(w.grLegendCode(P, 'К', 4)) && /· 10,5 ч\./.test(w.grLegendCode(P, 'К', 8)) && /· 10,5 ч\./.test(w.grLegendCode(P, 'К')), w.grLegendCode(P, 'К', 4));
  await guard('grMobCodeText', () => load([{ s: mk('k4', 4), L: LX }]));
  ok('…grMobCodeText за ред 4 ч. с К → „4 ч.“', /· 4 ч\./.test(w.grMobCodeText(P, w.grCalcById('k4'), reg[0], 'К')), w.grMobCodeText(P, w.grCalcById('k4'), reg[0], 'К'));

  section('2б. Число при договор под 8 ч. (17.12 — Враца, Цветислава: „9“ в неделя даваше Д6/1, 9 ч.)');
  const sun = []; for (let i = 0; i < M.days; i++) if (M.dow[i] === 7) sun.push(i);
  const L9 = base(); L9[sun[0]] = '9'; L9[sun[2]] = '9'; L9[sats[1]] = '10';
  const c4 = E.computeRow(P, M, { hours_per_day: 4 }, L9, {}), c8 = E.computeRow(P, M, { hours_per_day: 8 }, L9, {});
  ok('4 ч.: „9“ в неделя (6.12, 20.12) → Д5/1, не Д6/1', c4.before[sun[0]] === 'Д5/1' && c4.before[sun[2]] === 'Д5/1', c4.before[sun[0]] + ' ' + c4.before[sun[2]]);
  ok('4 ч.: „10“ в събота → Д5/1 (както досега)', c4.before[sats[1]] === 'Д5/1', c4.before[sats[1]]);
  ok('8 ч.: „9“ в неделя → Д6/1 (таблицата, както досега)', c8.before[sun[0]] === 'Д6/1' && c8.before[sun[2]] === 'Д6/1', c8.before[sun[0]]);
  ok('E.hoursCode с договора: „4“ при 4 ч. → Д5/1 (≤ договора — таблицата); „9“ при 4 ч. → \'\'; без договор / 8 ч. → Д6/1',
    E.hoursCode(P, '4', 3, '2026-12-02', 4) === 'Д5/1' && E.hoursCode(P, '9', 7, '2026-12-06', 4) === '' && E.hoursCode(P, '9', 7, '2026-12-06') === 'Д6/1' && E.hoursCode(P, '9', 7, '2026-12-06', 8) === 'Д6/1');
  const c6 = E.computeRow(P, M, { hours_per_day: 6 }, L9, {});
  ok('6 ч. (договор без букви): „9“ в неделя → без код (hours_nocode), не Д6/1 — както сървърът', !c6.before[sun[0]] && c6.warnings.some(v => v.type === 'hours_nocode' && v.day === sun[0] + 1), c6.before[sun[0]]);

  section('3. Двойка с „К“ — К на двата, всеки с 4 ч.; „Днес“ / присъствената');
  const pk = E.presence(F.setup, '2026-12', [{ staff_id: 'a', hours_per_day: 4, codes: x1.codes.slice(), norm: 80 }, { staff_id: 'b', hours_per_day: 4, codes: x2.codes.slice(), norm: 80 }], []).rows;
  ok('присъствената по снимката на двойката: К = 4 ч. на двата; 80 / 80', pk.every(r => r.cells[reg[3]].v === 4 && r.hours === 80), pk.map(r => r.cells[reg[3]].v + ' ' + r.hours).join(' · '));

  report();
})().catch(e => { console.error(e); process.exit(1); });
