/* Работен график — три допълнения към „работният е свободен“ (решения на Тенчо 16.12.2026, сесия grafik-raboten-dopalnenia,
   по claude/open/16-12-grafik-k-obiknovena-smyana.md):
   1. Над 12 ч. на ден / над 56 ч. в седмица по ВЪТРЕШНИТЕ часове (работния) → предупреждение „int_shift_over_12“ /
      „int_week_over_56“ — НЕ спира „Подай“, в неспиращата (свита) група „Над нормата“, групирано по човек и причина.
      Официалните проверки (ВТР чл. 19) — без промяна.
   2. „К“ при договор без ред за „К“ (4 ч.) — приема се; в официалния остава „К“ (командировка), вътрешните — internal_hours на „К“.
   3. Буква без смяна за сезона (ЗД/1 в Зима 2) — приема се; официален — обикновената смяна по договора; вътрешни — от друг сезон.
   Данни: setup на Враца 12.2026 (tests/fixtures/grafik-vratsa-2026-12.json, обезличено; З1; 01.12 — вторник).
   Сървърът („К“ при 4 ч., сезонът) — supabase/functions/grafik-api/handler.test.ts.
   node tests/grafik-raboten-dopalnenia.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));

(async () => {
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: { id: 'u-mgr', email: 'mgr@temax.bg', display_name: 'Управител', role: 'store', store_name: 'Враца' }, data: {}, globals: { currentSession: 'sess.sig' } });
  const w = h.w, d = w.document, E = w.GrafikEngine;
  const M = E.monthInfo('2026-12', F.setup.extra_days);
  const reg = []; for (let i = 0; i < M.days; i++) if (M.dow[i] <= 5 && !M.holiday[i]) reg.push(i);
  const base8 = () => { const L = new Array(M.days).fill(''); reg.forEach(i => { L[i] = 'П'; }); return L; };
  const mk = (id, hpd) => ({ id, short_name: 'С' + id, full_name: 'Служител ' + id, contract_title: 'продавач', sort_order: 1, hours_per_day: hpd, hired_on: '2026-01-01',
    left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false });
  const month = (setup, rows) => E.computeMonth(setup, '2026-12', rows.map(r => ({ staff: mk(r.id, r.hpd), letters: r.L, locked: r.lk || {} }))).rows;
  const load = (setup, rows) => {
    w.grMonth = '2026-12'; w.grStore = 'Враца';
    w.grData = { setup, staff: rows.map(r => mk(r.id, r.hpd)), rows: rows.map(r => ({ staff_id: r.id, letters: r.L.slice(), locked: {} })) };
    w.grRows = {}; rows.forEach(r => { w.grRows[r.id] = { letters: r.L.slice(), locked: {} }; });
    w.grPrev = null; w.grRecalc();
  };

  section('1а. 13 ч. в делник → жълто (предупреждение), „Подай“ минава');
  const L13 = base8(); L13[reg[1]] = '13';                                   // 02.12 (сряда)
  const x13 = month(F.setup, [{ id: 'a', hpd: 8, L: L13 }])[0];
  const w13 = x13.warnings.filter(x => x.type === 'int_shift_over_12');
  ok('„int_shift_over_12“ на 02.12: „работен график: 13 ч. на 02.12 — над 12 ч.“', w13.length === 1 && w13[0].day === 2 && w13[0].text === 'работен график: 13 ч. на 02.12 — над 12 ч.', JSON.stringify(w13));
  ok('официалната „смяна над 12 ч.“ мълчи (официалният е Д1/З, 8 ч.)', !x13.warnings.some(x => x.type === 'shift_over_12') && x13.before[reg[1]] === 'Д1/З');
  ok('12 ч. — не е над 12 (граница)', !month(F.setup, [{ id: 'a', hpd: 8, L: Object.assign(base8(), { [reg[1]]: '12' }) }])[0].warnings.some(x => x.type === 'int_shift_over_12'));
  await guard('grRecalc 13', () => load(F.setup, [{ id: 'a', hpd: 8, L: L13 }]));
  ok('„Подай“ — нищо (grSubmitIssues)', w.grSubmitIssues().length === 0, JSON.stringify(w.grSubmitIssues()));
  const it13 = w.grWarnItems().filter(x => x.t === 'int_shift_over_12');
  ok('⚠: категория „Над нормата“, без 🚫', it13.length === 1 && it13[0].cat === 'over' && !it13[0].block, JSON.stringify(it13));
  const box = d.createElement('div'); d.body.appendChild(box); box.innerHTML = w.grWarningsHtml();
  const tr = box.querySelector('tr.gr-warn-int_shift_over_12');
  ok('редът е в свитата група (скрит, не data-block)', !!tr && tr.getAttribute('data-block') !== '1' && tr.style.display === 'none' && tr.getAttribute('data-sec') === 'over', tr && tr.outerHTML.slice(0, 160));
  const gdiv = d.createElement('div'); gdiv.innerHTML = w.grGridHtml();
  const c13 = gdiv.querySelector('#gr-c-0-' + reg[1]);
  ok('мрежата: клетката с 13 ч. — жълто-кафява (#b45309), не червена; title носи текста', !!c13 && /color:#b45309/.test(c13.getAttribute('style')) && !/color:#dc2626/.test(c13.getAttribute('style')) && /работен график: 13 ч\. на 02\.12/.test(c13.getAttribute('title')), c13 && c13.getAttribute('style'));

  section('1б. 5 дни × 12 ч. = 60 ч. в седмицата → жълто; официалната седмица — 40 ч., мълчи');
  const L60 = base8(); [6, 7, 8, 9, 10].forEach(i => { L60[i] = '12'; });   // 07–11.12 (пон–пет)
  const x60 = month(F.setup, [{ id: 'b', hpd: 8, L: L60 }])[0];
  const w60 = x60.warnings.filter(x => x.type === 'int_week_over_56');
  ok('07.12 е понеделник', M.dow[6] === 1);
  ok('„int_week_over_56“: „работен график: 60 ч. в седмицата 07.12–13.12 (пон–нед) — над 56 ч.“', w60.length === 1 && w60[0].text === 'работен график: 60 ч. в седмицата 07.12–13.12 (пон–нед) — над 56 ч.', JSON.stringify(w60));
  ok('официалната „над 56 ч.“ мълчи', !x60.warnings.some(x => x.type === 'week_over_56'));
  ok('4 × 12 + 8 = 56 — не е над 56 (граница)', !month(F.setup, [{ id: 'b', hpd: 8, L: Object.assign(base8(), { 6: '12', 7: '12', 8: '12', 9: '12' }) }])[0].warnings.some(x => x.type === 'int_week_over_56'));
  await guard('grRecalc 60', () => load(F.setup, [{ id: 'b', hpd: 8, L: L60 }]));
  ok('„Подай“ — нищо; ⚠ „Над нормата“ без 🚫', w.grSubmitIssues().length === 0 && w.grWarnItems().some(x => x.t === 'int_week_over_56' && x.cat === 'over' && !x.block), JSON.stringify(w.grSubmitIssues()));

  section('2. „К“ при 4 ч. (без ред за „К“ за договора) → официален Д5/1 (30.12.2026), вътрешно internal_hours на „К“');
  // internal_hours на „К“ = 11,5 (за да се види, че идва от настройката, а не от константата 11).
  const SK = Object.assign({}, F.setup, { letter_map: F.setup.letter_map.map(l => l.letter === 'К' && l.hours_per_day == null ? Object.assign({}, l, { internal_hours: 11.5 }) : l) });
  const P = E.prepare(SK);
  ok('в настройката няма „К“ за 4 ч.', !F.setup.letter_map.some(l => l.letter === 'К' && +l.hours_per_day === 4));
  const LK = new Array(M.days).fill(''); reg.forEach(i => { LK[i] = 'П'; }); LK[reg[1]] = 'К';
  const xk = E.computeRow(P, M, { hours_per_day: 4 }, LK, {});
  ok('официален Д5/1 (командировка = присъствен ден); без „няма код“', xk.before[reg[1]] === 'Д5/1' && P.codes['К'].kind === 'trip' && !xk.warnings.some(x => x.type === 'unknown'), xk.before[reg[1]]);
  ok('вътрешно — 11,5 (internal_hours на „К“)', E.internalHours(P, 'К', 4, 3) === 11.5 && xk.intHours === 19 * 4 + 11.5, xk.intHours);
  ok('и в неделя — Д5/1', E.officialCode(P, 'К', 7, 4, '2026-12-06') === 'Д5/1');
  const pr = E.presence(SK, '2026-12', [{ staff_id: 'k', hours_per_day: 4, codes: xk.codes.slice(), norm: 80 }], [{ staff_id: 'k', day: reg[2] + 1, actual: 'К' }]).rows[0];
  ok('присъствената: „К“ като промяна при 4 ч. → Д5/1, без проблем', pr.cells[reg[2]].code === 'Д5/1' && pr.cells[reg[2]].trip === true && !pr.issues.length, JSON.stringify(pr.issues));
  w.grData = { setup: SK }; w.grMonth = '2026-12';
  const os = w.grChSnapRows; w.grChSnapRows = () => [{ staff_id: 'k', hours_per_day: 4 }];
  ok('„Промени“: „К“ при 4 ч. → може', w.grChLetterOk('k', 3, 'К') === true);
  w.grChSnapRows = os;

  section('3. „ЗД/1“ в Зима 2 → приема се, официален — обикновената смяна по договора, вътрешно 10,5');
  const S2 = Object.assign({}, F.setup, { season: 'З2', season_label: 'Зима 2' }), P2 = E.prepare(S2);
  ok('в настройката ЗД/1 няма ред за Зима 2', !S2.letter_map.some(l => l.letter === 'ЗД/1' && l.day_kind === 'З2'));
  const LZ = base8(); LZ[reg[1]] = 'ЗД/1';
  const xz = E.computeRow(P2, M, { hours_per_day: 8 }, LZ, {});
  ok('официален: обикновената смяна (П за Зима 2), без „няма код“', xz.before[reg[1]] === P2.map['П|З2'] && !!xz.before[reg[1]] && !xz.warnings.some(x => x.type === 'unknown'), xz.before[reg[1]]);
  ok('вътрешно: 10,5 (internal_hours от реда за Зима 1); в неделя — 9 (редът „Н“)', E.internalHours(P2, 'ЗД/1', 8, 3) === 10.5 && E.internalHours(P2, 'ЗД/1', 8, 7) === 9);
  ok('и при 4 ч. — 10,5', E.internalHours(P2, 'ЗД/1', 4, 3) === 10.5);
  // internal_hours ≠ часовете на кода: ЗД/1|З1 с internal 10 (кодът Д5/З е 10,5) → 10 — стойността от настройката, не кодът.
  const S2b = Object.assign({}, S2, { letter_map: S2.letter_map.map(l => l.letter === 'ЗД/1' && l.day_kind === 'З1' ? Object.assign({}, l, { internal_hours: 10 }) : l) });
  ok('internal_hours от другия сезон има предимство пред кода (10, не 10,5)', E.internalHours(E.prepare(S2b), 'ЗД/1', 8, 3) === 10, E.internalHours(E.prepare(S2b), 'ЗД/1', 8, 3));
  const S2c = Object.assign({}, S2, { letter_map: S2.letter_map.map(l => l.letter === 'ЗД/1' && l.day_kind === 'З1' ? Object.assign({}, l, { internal_hours: null }) : l) });
  ok('без internal_hours → часовете на кода в другия сезон (Д5/З = 10,5)', E.internalHours(E.prepare(S2c), 'ЗД/1', 8, 3) === 10.5);
  w.grData = { setup: S2 };
  ok('клетката: grNormalize(„зд/1“) → „ЗД/1“ (без отказ за сезона)', w.grNormalize('зд/1') === 'ЗД/1' && w.grLetterSeasonMsg('ЗД/1') === '');
  w.grAtt = { norm_ctx: { setup: S2 } };
  ok('▾ / „Днес“: ЗД/1 се предлага', w.grAllowedLetters().indexOf('ЗД/1') >= 0 && w.grAttWork().indexOf('ЗД/1') >= 0, w.grAllowedLetters().join() + ' | ' + w.grAttWork().join());
  w.grAtt = null;
  await guard('grRecalc З2', () => load(S2, [{ id: 'z', hpd: 8, L: LZ }]));
  ok('„Подай“ — нищо', w.grSubmitIssues().length === 0, JSON.stringify(w.grSubmitIssues()));

  report();
})().catch(e => { console.error(e); process.exit(1); });
