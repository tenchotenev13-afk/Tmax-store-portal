/* Числата в работния график → официален код по часовете (решение на Тенчо 10.12.2026, след ТРЗ).
   Работният график: числото е толкова часа. Официалният: кодът със същите часове по сезона и вида ден —
   таблицата app_settings.grafik_hours_codes (setup.hours_codes): 4 → Д5/1 · 6 → Д8 · 8 → Д1/З (Л: Д1/Л,
   неделя: Д6/2) · 9 → Д6/1 само в неделя · 10 → Д4/З · 10,5 → Д5/З (само Зима 1) · 11 → Д4/Л (само лято).
   Без код за деня → „N ч. на дд.мм — няма смяна с толкова часа“, спира „Подай“ (както grafik-api).
   ОТМЕНЕНО 16.12.2026 (сесия grafik-raboten-svoboden, решение на Тенчо — работният график е свободен): число без
   код за деня → обикновената смяна по договора (GrafikEngine.officialCode — 8 ч.: Д1/З / неделя Д6/2; 4 ч.: Д5/1),
   „Подай“ НЕ спира; „няма смяна с толкова часа“ остава само за договор без букви. Числата — 0,5 … 24 през 0,5.
   Проверките по старото правило (т.1, 2, 4, 5, 6, 6б, 7) са пренаписани по новото — с бележка „16.12“.
   Еталон: Враца, 12.2026 (tests/fixtures/grafik-vratsa-2026-12.json — ВТР ТЦД 3, З1, обезличено).
   Т. 8 от задачата: човек на 4 ч. с „4“ и „8“ — официални 80 / 80 (от 10.12.2026 вкл. 12 ч. на празник), кодове Д5/1 и Д1/З,
   „Подай“ минава; „9“ в делник → грешка.
   ОТМЕНЕНО 17.12.2026 (сесия grafik-dva-dogovora, решение на Тенчо — Враца, Цветислава): при договор под 8 ч. числото
   в официалния е обикновената смяна по договора; таблицата — само за код с часове ≤ договора. Т. 8 вече: „8“ при 4 ч.
   → Д5/1 (не Д1/З); за да остане 80 / 80, редът v3 има „4“ и на 29 и 30.12 (20 дни × 4). „9“ в неделя при 4 ч. → Д5/1.
   node tests/grafik-hours-codes.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));

(async () => {
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: { id: 'u-mgr', email: 'mgr@temax.bg', display_name: 'Управител', role: 'store', store_name: 'Враца' }, data: {}, globals: { currentSession: 'sess.sig' } });
  const w = h.w, E = w.GrafikEngine;
  const P = E.prepare(F.setup), M = E.monthInfo('2026-12', F.setup.extra_days);

  // v3 — построеният ред от т. 8: договор 4 ч.; делниците „4“, два от тях „8“ (14 и 15.12), 1, 2 и 29–31.12 — почивка;
  // празниците в делник (24, 25, 28.12) — „4“. 13×4 + 2×8 + 3×4 = 80 = нормата 20 × 4 — ВКЛ. празничните 12 ч. (10.12.2026);
  // работният (вътрешен) — същите 80 срещу цел 23 × 4 = 92 → −12 (само предупреждение).
  // 17.12.2026: + „4“ на 29 и 30.12 — „8“ при 4 ч. вече е Д5/1 (4 ч.), иначе редът е 72 / 80.
  const L3 = []; for (let i = 0; i < M.days; i++) L3.push(M.dow[i] > 5 || i < 2 || i >= 30 ? '' : (i === 13 || i === 14) ? '8' : '4');
  // v4 — договор 8 ч.: делниците без празници „8“, на 2.12 — „10“ (Д4/З); изравняването го сваля до Д1/З.
  const L4 = []; for (let i = 0; i < M.days; i++) L4.push(M.dow[i] > 5 || M.holiday[i] ? '' : '8'); L4[1] = '10';

  section('0. Таблицата (setup.hours_codes) за декември 2026 (З1)');
  ok('празниците: 24, 25, 26, 28.12; нормата 20 делника', M.holiday[23] && M.holiday[24] && M.holiday[25] && M.holiday[27] && M.workDays === 20, M.workDays);
  ok('остават само кодовете за З1: 4 Д5/1 · 6 Д8 · 8 Д6/2 / Д1/З · 9 Д6/1 · 10 Д4/З · 10,5 Д5/З (Д1/Л и Д4/Л — лятни, вън)',
    P.hoursCodes.map(r => r.hours + ' ' + r.code).join(', ') === '4 Д5/1, 6 Д8, 8 Д6/2, 8 Д1/З, 9 Д6/1, 10 Д4/З, 10.5 Д5/З', P.hoursCodes.map(r => r.hours + ' ' + r.code).join(', '));
  // 01.12 — вторник, 06.12 — неделя
  const hc = (v, d) => E.hoursCode(P, v, M.dow[d - 1]);
  ok('делник: 4 → Д5/1, 6 → Д8, 8 → Д1/З, 10 → Д4/З, 10,5 → Д5/З', hc('4', 1) === 'Д5/1' && hc('6', 1) === 'Д8' && hc('8', 1) === 'Д1/З' && hc('10', 1) === 'Д4/З' && hc('10,5', 1) === 'Д5/З');
  ok('делник: 9, 11, 7, 3, 12 → няма код', ['9', '11', '7', '3', '12'].every(v => hc(v, 1) === ''));
  ok('неделя: 8 → Д6/2, 9 → Д6/1, 4 → Д5/1, 6 → Д8; 10 и 10,5 → няма', hc('8', 6) === 'Д6/2' && hc('9', 6) === 'Д6/1' && hc('4', 6) === 'Д5/1' && hc('6', 6) === 'Д8' && hc('10', 6) === '' && hc('10,5', 6) === '');
  const summer = Object.assign({}, F.setup, { season: 'Л' }), PL = E.prepare(summer);
  ok('лято (същата таблица): 8 → Д1/Л, 11 → Д4/Л; 6 (Д8 е зимен) и 10,5 → няма', E.hoursCode(PL, '8', 2) === 'Д1/Л' && E.hoursCode(PL, '11', 2) === 'Д4/Л' && E.hoursCode(PL, '6', 2) === '' && E.hoursCode(PL, '10,5', 2) === '');
  ok('без настройката (стар setup) — нито едно число няма код (както до 10.12)', E.prepare(Object.assign({}, F.setup, { hours_codes: undefined })).hoursCodes.length === 0);
  ok('ред с грешни часове за кода (8 → Д5/1) — вън', E.prepare(Object.assign({}, F.setup, { hours_codes: [{ hours: 8, code: 'Д5/1' }] })).hoursCodes.length === 0);

  section('1. Т. 8: човек на 4 ч. с „4“ и „8“ — официални 80 / 80 (вкл. 12 пр.), работни 80 / 92, Д5/1 и Д1/З');
  const r3 = E.computeRow(P, M, { hours_per_day: 4 }, L3, {});
  ok('работни (вътрешни, 17.12: + 29 и 30.12): 88 срещу цел 92 (23 делника × 4) → −4', r3.intHours === 88 && r3.intTarget === 92 && r3.intDiff === -4, r3.intHours + ' / ' + r3.intTarget);
  ok('официални (10.12): 80 срещу норма 80 (20 × 4), от тях 12 ч. на празник; diff 0', r3.official === 80 && r3.target === 80 && r3.diff === 0 && r3.holidayHours === 12, r3.official + ' / ' + r3.target + ' / ' + r3.holidayHours);
  ok('кодовете (17.12): „4“ → Д5/1, „8“ (14 и 15.12) при 4 ч. → Д5/1 (не Д1/З — над договора), празниците с „4“ → Д5/1', r3.codes[2] === 'Д5/1' && r3.codes[13] === 'Д5/1' && r3.codes[14] === 'Д5/1' && r3.codes[23] === 'Д5/1' && r3.codes.filter(c => c === 'Д1/З').length === 0, r3.codes.join(','));
  ok('без предупреждения и без бележка „hours“', r3.warnings.length === 0 && r3.notes.length === 0, JSON.stringify(r3.warnings));
  const L3b = L3.slice(); L3b[2] = '9';
  const r3b = E.computeRow(P, M, { hours_per_day: 4 }, L3b, {});
  ok('16.12: „9“ в делник (03.12) при 4 ч. → обикновената смяна Д5/1, без грешка; официални пак 80 / 80', r3b.codes[2] === 'Д5/1' && r3b.warnings.length === 0 && r3b.official === 80 && r3b.diff === 0, JSON.stringify([r3b.codes[2], r3b.warnings]));
  const r3d = E.computeRow(P, M, { hours_per_day: 6 }, L3b, {});
  ok('16.12: договор без букви (6 ч.) — „9“ пак е „9 ч. на 03.12 — няма смяна с толкова часа“', r3d.codes[2] === '' && r3d.warnings.some(x => x.type === 'hours_nocode' && x.text === '9 ч. на 03.12 — няма смяна с толкова часа'), JSON.stringify(r3d.warnings));
  ok('…работните часове пак броят числото (88 − 4 + 9 = 93)', r3b.intHours === 93, r3b.intHours);
  const r3c = E.computeRow(P, M, { hours_per_day: 4 }, L3b, { '3': 'Д5/1' });
  ok('🔒 заключен код на същия ден → няма грешка, кодът е заключеният', r3c.codes[2] === 'Д5/1' && r3c.warnings.length === 0, JSON.stringify(r3c.warnings));
  const r3e = E.computeRow(P, M, { hours_per_day: 6 }, L3b, { '3': 'Д5/1' });
  ok('🔒 и при договор без букви — заключеният код покрива числото', r3e.codes[2] === 'Д5/1' && !r3e.warnings.some(x => x.type === 'hours_nocode' && x.day === 3));

  section('1б. Празничната смяна първа (решение на Тенчо 10.12.2026): 7 на 24/25.12 → А1/А2, 6 на 31.12 → А3');
  ok('hoursCode: 7 на 24.12 → А1, 7 на 25.12 → А2, 6 на 31.12 → А3 (не Д8), 6 на 30.12 → Д8, 7 на 23.12 → няма',
    E.hoursCode(P, '7', M.dow[23], '2026-12-24') === 'А1' && E.hoursCode(P, '7', M.dow[24], '2026-12-25') === 'А2' && E.hoursCode(P, '6', M.dow[30], '2026-12-31') === 'А3' &&
    E.hoursCode(P, '6', M.dow[29], '2026-12-30') === 'Д8' && E.hoursCode(P, '7', M.dow[22], '2026-12-23') === '');
  ok('…и 4 на 24.12 (часовете не са на А1) → таблицата: Д5/1', E.hoursCode(P, '4', M.dow[23], '2026-12-24') === 'Д5/1');
  // Като живите редове в 4 обекта (175 клетки на 10.12.2026): П в делниците, „7“ на 24 и 25.12, „6“ на 31.12.
  const LH = []; for (let i = 0; i < M.days; i++) LH.push(M.dow[i] > 5 || M.holiday[i] ? '' : 'П'); LH[23] = '7'; LH[24] = '7'; LH[30] = '6';
  const rh = E.computeRow(P, M, { hours_per_day: 8 }, LH, {});
  ok('8 ч.: кодовете А1 / А2 / А3 (преди изравняването), без грешка „няма смяна“ и без „смяна на празник“', rh.before[23] === 'А1' && rh.before[24] === 'А2' && rh.before[30] === 'А3' && rh.warnings.length === 0, JSON.stringify([rh.before.slice(22), rh.warnings]));
  // 11.12.2026: 19 × 8 + 7 + 7 + 6 = 172 → над нормата; А1 / А2 / А3 не се съкращават (правило 1) → правило 2 маха 24 и 25.12 (158), +2 с Д4/З.
  ok('11.12: правило 2 — махнати 24 и 25.12, А3 на 31.12 цяла, 160 / 160', rh.removed.join() === '24,25' && rh.codes[23] === '' && rh.codes[24] === '' && rh.codes[30] === 'А3' && rh.diff === 0, JSON.stringify([rh.removed, rh.official, rh.codes.slice(22)]));
  ok('…работни: 19 × 8 + 7 + 7 + 6 = 172', rh.intHours === 172, rh.intHours);

  section('2. Реалните редове от Враца');
  const r1 = E.computeRow(P, M, F.staff[0], F.staff[0].letters, {});
  ok('v1 (договор 4 ч.): „4“ → Д5/1, „9“ в неделя (06, 13, 20.12) → 17.12: Д5/1 (не Д6/1 — над договора); 16.12: ЗД/1 (05 и 19.12) → обикновената Д5/1, без „няма код“',
    r1.codes[0] === 'Д5/1' && r1.codes[5] === 'Д5/1' && r1.codes[12] === 'Д5/1' && r1.codes[19] === 'Д5/1' && r1.before[4] === 'Д5/1' && r1.before[18] === 'Д5/1' &&
    !r1.warnings.some(x => x.type === 'unknown' || x.type === 'hours_nocode'), r1.codes.join(','));
  ok('16.12: …ЗД/1 при 4 ч. — вътрешно 10,5 (internal_hours на общия ред ЗД/1|З1)', E.internalHours(P, 'ЗД/1', 4, M.dow[4]) === 10.5, E.internalHours(P, 'ЗД/1', 4, M.dow[4]));
  const r2 = E.computeRow(P, M, F.staff[1], F.staff[1].letters, {});
  ok('v2 (договор 8 ч., „4“ целия месец): всички „4“ → Д5/1, без грешка за числата (под нормата — да)', r2.codes.filter(c => c === 'Д5/1').length === 23 && !r2.warnings.some(x => x.type === 'hours_nocode') && r2.diff < 0, r2.codes.join(',') + ' / ' + r2.diff);

  section('3. Т. 5: изравняването и за дни с число; 🔒 заключва кода');
  const r4 = E.computeRow(P, M, { hours_per_day: 8 }, L4, {});
  ok('договор 8 ч.: „10“ на 02.12 (Д4/З) → втората смяна Д3/З (23.12.2026; жълто: changed), официални 160 / 160', r4.diff === 0 && r4.official === 160 && r4.changed.length === 1 && r4.changed[0].day === 2 && r4.changed[0].from === 'Д4/З' && r4.changed[0].to === 'Д3/З', JSON.stringify(r4.changed));
  ok('…работните остават по числото: 162', r4.intHours === 162, r4.intHours);
  const r4l = E.computeRow(P, M, { hours_per_day: 8 }, L4, { '2': 'Д4/З' });
  // 11.12.2026: 162 / 160 без точна комбинация → правило 2 маха цял ден (не заключения) и изравнява останалите.
  ok('🔒 Д4/З на 02.12 → кодът не се пипа; 11.12: правило 2 маха друг ден → 160 / 160', r4l.codes[1] === 'Д4/З' && !r4l.changed.some(c => c.day === 2) && r4l.removed.length > 0 && r4l.removed.indexOf(2) < 0 && r4l.official === 160,
    JSON.stringify([r4l.official, r4l.removed, r4l.changed]));

  section('4. Мрежата: grRecalc, „Подай“, предупреждения, легенда, официален изглед');
  const mk = (id, hpd) => ({ id, short_name: 'С' + id.slice(1), full_name: 'Служител ' + id.slice(1), contract_title: 'продавач', sort_order: +id.slice(1), hours_per_day: hpd, hired_on: '2026-01-01',
    left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false });
  const load = (rows, setup) => {
    w.grMonth = '2026-12';
    w.grData = { setup: setup || F.setup, staff: rows.map(r => mk(r.id, r.hpd)), rows: rows.map(r => ({ staff_id: r.id, letters: r.L.slice(), locked: r.lk || {} })) };
    w.grRows = {}; rows.forEach(r => { w.grRows[r.id] = { letters: r.L.slice(), locked: r.lk || {} }; });
    w.grPrev = null;
    w.grRecalc();
  };
  await guard('grRecalc', () => load([{ id: 'v3', hpd: 4, L: L3 }]));
  ok('„Подай“: нищо не спира (grSubmitIssues = [])', w.grSubmitIssues().length === 0, JSON.stringify(w.grSubmitIssues()));
  ok('⚠: нито едно 🚫', !w.grWarnItems().some(x => x.block), JSON.stringify(w.grWarnItems()));
  await guard('grRecalc 9', () => load([{ id: 'v3', hpd: 4, L: L3b }]));
  ok('16.12: „9“ в делник → „Подай“ НЕ спира (обикновената смяна Д5/1, 80 / 80)', w.grSubmitIssues().length === 0, JSON.stringify(w.grSubmitIssues()));
  ok('16.12: ⚠ — без ред „hours“ и без 🚫', !w.grWarnItems().some(x => x.t === 'hours' || x.block), JSON.stringify(w.grWarnItems()));
  await guard('grRecalc 9 6h', () => load([{ id: 'v6', hpd: 6, L: L3b }]));
  const wi = w.grWarnItems().filter(x => x.t === 'hours');
  ok('16.12: договор без букви (6 ч.) — „Подай“ спира с „9 ч. на 03.12 — няма смяна с толкова часа“; ⚠ 🚫 „Липсват данни“',
    w.grSubmitIssues().indexOf('Служител 6: 9 ч. на 03.12 — няма смяна с толкова часа') >= 0 && wi.some(x => x.block && x.cat === 'missing' && x.day === '03.12' && /^админ: букви за този договор/.test(x.todo)), JSON.stringify([w.grSubmitIssues(), wi]));
  await guard('grRecalc v3', () => load([{ id: 'v3', hpd: 4, L: L3 }]));
  const lg = w.document.createElement('div'); lg.innerHTML = w.grLegendHtml();
  const hcs = lg.querySelector('#gr-hourscodes');
  ok('легендата: ред „🔢 Число в клетката → код“: 4 → Д5/1 · 6 → Д8 · 8 → Д1/З (неделя: Д6/2) · 9 → Д6/1 (само неделя) · 10 → Д4/З (не в неделя) · 10,5 → Д5/З (не в неделя)',
    !!hcs && hcs.textContent === '🔢 Число в клетката → код в официалния: 4 → Д5/1 · 6 → Д8 · 8 → Д1/З (неделя: Д6/2) · 9 → Д6/1 (само неделя) · 10 → Д4/З (не в неделя) · 10,5 → Д5/З (не в неделя) · друго число → обикновената смяна по договора', hcs && hcs.textContent);
  ok('„Как се работи“: числото = толкова часа, в официалния — кодът', /число \(4, 6, 8, 10, 10,5 …\) = толкова часа; в официалния то става кодът със същите часове/.test(w.grHowtoHtml()));
  const offOrig = w.grOfficialOn;
  w.grOfficialOn = () => true;
  let offTxt = [];
  await guard('official grid', () => { const dv = w.document.createElement('div'); dv.innerHTML = w.grGridHtml(); offTxt = [3, 14, 24].map(d => (dv.querySelector('#gr-c-0-' + (d - 1)) || {}).textContent); });
  w.grOfficialOn = offOrig;
  ok('официалният изглед: 03.12 → Д5/1, 14.12 → Д5/1 (17.12: „8“ при 4 ч.), 24.12 → Д5/1 (кодът, не числото)', offTxt.join() === 'Д5/1,Д5/1,Д5/1', offTxt.join());
  const mob = w.grMobCodeText(P, w.grCalc.rows[0], 13, '8');
  ok('мобилният изглед (17.12): „8“ при 4 ч. → „Д5/1 08:00–12:00 · 4 ч.“', /Д5\/1<\/b> 08:00–12:00 · 4 ч\./.test(mob), mob);
  ok('мобилният изглед: „9“ без код → „9 ч. — няма смяна с толкова часа“', /9 ч\. — няма смяна с толкова часа/.test(w.grMobCodeText(P, { codes: [''] }, 0, '9')));

  section('5. Снимката при „Подай“ и Excel за ТРЗ — кодът, като за буква');
  let snap = null;
  await guard('grSnapshot', () => { snap = w.grSnapshot(); });
  const sr = snap && snap.rows[0];
  ok('снимката: кодовете Д5/1 (17.12: и „8“), official 80, target 80, diff 0, без бележки „hours“', !!sr && sr.codes[13] === 'Д5/1' && sr.codes[2] === 'Д5/1' && sr.official === 80 && sr.target === 80 && sr.diff === 0 && !(sr.notes || []).some(n => n.type === 'hours'), sr && JSON.stringify([sr.codes.slice(0, 15), sr.official, sr.notes]));
  let em = null;
  await guard('grExportModel', () => { em = w.grExportModel(); });
  const er = em && em.rows && em.rows[0];
  ok('Excel (чернова): кодовете на реда, без червена клетка, 20 човекодни (17.12), 80 ч. (вкл. 12 на празник)', !!er && er.codes[13] === 'Д5/1' && Object.keys(er.cell).length === 0 && er.days === 20 && er.hours === 80 && er.holHours === 12 && !er.off, er && JSON.stringify({ c: er.cell, d: er.days, h: er.hours, off: er.off }));
  await guard('grRecalc 9 excel', () => load([{ id: 'v3', hpd: 4, L: L3b }]));
  await guard('grExportModel 9', () => { em = w.grExportModel(); });
  const e9 = em && em.rows && em.rows[0];
  ok('16.12: Excel: „9“ без код в таблицата → кодът Д5/1, без червена клетка', !!e9 && !e9.cell[3] && e9.codes[2] === 'Д5/1', e9 && JSON.stringify(e9.cell));
  const old = { rows: [{ staff_id: 'v3', full_name: 'Служител 3', hours_per_day: 4, codes: r3.codes.slice(), official: 80, target: 80, diff: 0,
    notes: [{ day: 14, type: 'hours', text: '8 свободни ч. — ръчен код' }, { day: 3, type: 'hours', text: '10,5 ч. — няма смяна с толкова часа' }] }] };
  old.rows[0].codes[2] = '';
  w.grData.month_row = { status: 'submitted', snapshot: Object.assign({ header: { company_name: 'Д', company_eik: '1', company_addr: 'А', store_blank_name: 'О', approver: 'У' } }, old) };
  const filedBefore = w.grFiled;
  w.grFiled = () => true;
  await guard('grExportModel snap', () => { em = w.grExportModel(); });
  w.grFiled = filedBefore;
  const blk = (em && em.blocking) || [];
  ok('подаден: бележка „hours“ за ден С код (стара снимка) — пренебрегната; без код — спира с „3-ви — 10,5 ч. без код (няма смяна с толкова часа).“',
    blk.some(t => t === 'Служител 3: 3-ви — 10,5 ч. без код (няма смяна с толкова часа).') && !blk.some(t => /14-ви/.test(t)), JSON.stringify(blk));
  delete w.grData.month_row;

  section('6. Въвеждане: „10.5“ / „10,5“ → „10,5“; 16.12: 0,5 … 24 — да, 0 / 25 / 24,5 — не');
  ok('grNormalize: 10.5 → 10,5; 10,5 → 10,5; 08 → 8; 4 → 4', w.grNormalize('10.5') === '10,5' && w.grNormalize('10,5') === '10,5' && w.grNormalize('08') === '8' && w.grNormalize('4') === '4');
  ok('16.12: grNormalize: 12,5 / 0,5 / 0.5 / 13 / 24 / 23,5 → приети', JSON.stringify(['12,5', '0,5', '0.5', '13', '24', '23,5'].map(v => w.grNormalize(v))) === JSON.stringify(['12,5', '0,5', '0,5', '13', '24', '23,5']), ['12,5', '0,5', '0.5', '13', '24', '23,5'].map(v => w.grNormalize(v)).join());
  ok('16.12: grNormalize: 0 / 25 / 24,5 / 10,25 / 100 → null', ['0', '25', '24,5', '10,25', '100'].every(v => w.grNormalize(v) === null), ['0', '25', '24,5', '10,25', '100'].map(v => w.grNormalize(v)).join());

  section('6б. Клавиатурата: „1“ „0“ „,“ „5“ → 10,5 в една клетка; 16.12: „4“ чака „,5“ — Tab го записва');
  const kk = (ch) => w.grKey({ key: ch, preventDefault() {}, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, target: w.document.body });
  await guard('typing', () => {
    load([{ id: 'v3', hpd: 4, L: new Array(M.days).fill('') }]);
    w.grData.can_edit = true; w.grData.status = 'draft'; w.grView = 'grid'; w.grSaveSoon = () => {};   // мрежата — чернова, обектът пише; без мрежа
    const host = w.document.getElementById('gr-grid-host') || w.document.body;
    const dv = w.document.createElement('div'); dv.innerHTML = w.grGridHtml(); host.appendChild(dv);
    w.grSelect(0, 1);
    ['1', '0', ',', '5'].forEach(kk);
    w.grSelect(0, 5); ['1', '0', '.', '5'].forEach(kk);
    w.grSelect(0, 8); kk('4'); kk('Tab');
  });
  const LL = w.grRows.v3.letters;
  ok('02.12: „10,5“ (със запетая) — в една клетка, 03.12 празно', LL[1] === '10,5' && !LL[2], JSON.stringify(LL.slice(0, 4)));
  ok('06.12: „10.5“ (с точка) → „10,5“', LL[5] === '10,5', LL[5]);
  ok('09.12: „4“ + Tab — записано, курсорът на 10.12', LL[8] === '4' && w.grSel.d === 9, LL[8] + ' / ' + w.grSel.d);
  ok('16.12: всяко число чака „,5“ (и без таблицата); „24“ и „23,5“ — не чакат', w.grHasLonger('4') && w.grHasLonger('10') && w.grHasLonger('2') && !w.grHasLonger('24') && !w.grHasLonger('23,5') && w.grHoursCands().length === 48, w.grHoursCands().length);
  ok('grAttOnShift: „10,5“ и „13“ — на смяна (като grafik-api onShift); „25“ — не', w.grAttOnShift('10,5') === true && w.grAttOnShift('13') === true && w.grAttOnShift('25') === false);

  section('7. Без настройката — 16.12: числото → обикновената смяна по договора, „Подай“ не спира (до 16.12 — спираше)');
  await guard('grRecalc no table', () => load([{ id: 'v3', hpd: 4, L: L3 }], Object.assign({}, F.setup, { hours_codes: [] })));
  // „8“ на 14 и 15.12 при 4 ч. без таблицата → също Д5/1 (4 ч.); 17.12: редът (20 дни) е 80 / 80 — както с таблицата.
  ok('всяко число → Д5/1 (4 ч.); „Подай“ — нищо (17.12: 20 дни × 4 = 80), нито едно „няма смяна“', JSON.stringify(w.grSubmitIssues()) === JSON.stringify([]) && w.grCalc.rows[0].codes[13] === 'Д5/1', JSON.stringify(w.grSubmitIssues()));

  report();
})();
