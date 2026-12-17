/* Работният график е свободен, официалният остава законов (решения на Тенчо 16.12.2026, сесия grafik-raboten-svoboden).
   - В работния: число 0,5 … 24 през 0,5 и всяка работна буква, независимо от договора — нищо от това не спира „Подай“.
     Вътрешните часове = числото, или вътрешните на буквата (internal_hours, иначе — както при 8 ч. / кода ѝ).
   - В официалния: работен ден без законов код за договора и вида ден → обикновената смяна по договора
     (8 ч.: делник Д1/З, неделя Д6/2; 4 ч.: Д5/1; празнична дата при 8 ч. — А1 / А2 / А3). После — изравняване и
     правила 1–3, „разрешено под нормата“ — без промяна.
   - Отменя grafik-chisla (11.12.2026): „число без код → грешка, „Подай“ спира“ и „буквата X няма код за този ден“.
   - НЕ се променя: „само П, О, Б, НО за човек с 2 договора“ (чака ТРЗ — отменено 17.12.2026, виж т.7); договор БЕЗ букви — пак грешка.
   Данни: setup на Враца 12.2026 (tests/fixtures/grafik-vratsa-2026-12.json, обезличено; З1; 05.12 — събота, 06.12 — неделя).
   Сървърът (grafik-api submitIssues / changes_save / ordinaryCode) — supabase/functions/grafik-api/handler.test.ts.
   node tests/grafik-raboten-svoboden.test.js . */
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
  const reg = []; for (let i = 0; i < M.days; i++) if (M.dow[i] <= 5 && !M.holiday[i]) reg.push(i);    // обикновените делници (20)
  // 19 × Д1/З + А3 (6) на 31.12 = 158 → изравняването прави 01.12 Д4/З → 160 / 160 (досегашните правила).
  const base8 = () => { const L = new Array(M.days).fill(''); reg.forEach(i => { L[i] = 'П'; }); return L; };

  section('1. 8 ч.: „2“ в делник → официален Д1/З, вътрешно 2 ч.');
  const L2 = base8(); L2[reg[1]] = '2';
  const r2 = E.computeRow(P, M, { hours_per_day: 8 }, L2, {});
  ok('„2“ (02.12) → Д1/З (обикновената смяна), 160 / 160, без предупреждения', r2.before[reg[1]] === 'Д1/З' && r2.codes[reg[1]] === 'Д1/З' && r2.diff === 0 && r2.warnings.length === 0, JSON.stringify([r2.before[reg[1]], r2.official, r2.warnings]));
  ok('вътрешно: 18 × 8 + П 31.12 (8) + 2 = 154', r2.intHours === 154, r2.intHours);
  ok('E.officialCode / ordinaryCode: 8 ч. делник Д1/З, неделя Д6/2', E.officialCode(P, '2', M.dow[reg[0]], 8, M.dates[reg[0]]) === 'Д1/З' && E.ordinaryCode(P, 8, 7, '2026-12-06') === 'Д6/2' && E.officialCode(P, '3', 7, 8, '2026-12-06') === 'Д6/2');
  ok('законовият код остава първи: „10“ в делник → Д4/З, „9“ в неделя → Д6/1', E.officialCode(P, '10', M.dow[reg[0]], 8, M.dates[reg[0]]) === 'Д4/З' && E.officialCode(P, '9', 7, 8, '2026-12-06') === 'Д6/1');
  ok('празнична дата при 8 ч.: „3“ на 24.12 → А1 (както буквите)', E.officialCode(P, '3', M.dow[23], 8, '2026-12-24') === 'А1', E.officialCode(P, '3', M.dow[23], 8, '2026-12-24'));

  section('2. 8 ч.: „9“ в събота (05.12) → Д1/З + изравняване (Росица, Враца 12.2026)');
  const L9 = base8(); L9[4] = '9';
  const r9 = E.computeRow(P, M, { hours_per_day: 8 }, L9, {});
  ok('05.12 е събота', M.dow[4] === 6);
  ok('„9“ в събота → Д1/З преди изравняването; без „няма смяна“', r9.before[4] === 'Д1/З' && !r9.warnings.some(x => x.type === 'hours_nocode') && !r9.notes.length, JSON.stringify([r9.before[4], r9.warnings]));
  ok('166 / 160 → правило 2 (досегашният ред: първо празничната А3 на 31.12) → 160 / 160', r9.diff === 0 && r9.official === 160 && r9.removed.join() === '31', JSON.stringify([r9.official, r9.removed]));
  ok('вътрешно — числото: 160 + 9 = 169', r9.intHours === 169, r9.intHours);
  const r10 = E.computeRow(P, M, { hours_per_day: 8 }, Object.assign(base8(), { 19: '10' }), {});   // 20.12 — неделя (Алехно)
  ok('„10“ в неделя (20.12) → Д6/2 (няма законов код за 10 в неделя), без грешка', M.dow[19] === 7 && r10.before[19] === 'Д6/2' && !r10.warnings.some(x => x.type === 'hours_nocode'), r10.before[19]);

  section('3. 4 ч.: „ЗД/1“ → Д5/1, вътрешно 10,5 (Цветислава)');
  const L4 = new Array(M.days).fill(''); reg.forEach(i => { L4[i] = 'П'; }); L4[reg[2]] = 'ЗД/1'; L4[reg[3]] = 'ЛД';
  const r4 = E.computeRow(P, M, { hours_per_day: 4 }, L4, {});
  ok('„ЗД/1“ и „ЛД“ при 4 ч. → Д5/1, без „няма код“; 80 / 80', r4.before[reg[2]] === 'Д5/1' && r4.before[reg[3]] === 'Д5/1' && !r4.warnings.some(x => x.type === 'unknown' || x.type === 'no_contract') && r4.diff === 0, JSON.stringify([r4.before[reg[2]], r4.official, r4.warnings]));
  ok('вътрешно: 18 × 4 + ЗД/1 10,5 + ЛД 11 = 93,5', r4.intHours === 93.5, r4.intHours);
  ok('internalHours: ЗД/1 при 4 ч. — 10,5 в делник, 9 в неделя; П при 4 ч. — 4', E.internalHours(P, 'ЗД/1', 4, 2) === 10.5 && E.internalHours(P, 'ЗД/1', 4, 7) === 9 && E.internalHours(P, 'П', 4, 2) === 4);
  ok('4 ч. в неделя (няма П|Н за 4 ч.) → Д5/1', E.ordinaryCode(P, 4, 7, '2026-12-06') === 'Д5/1' && E.officialCode(P, 'ЗД/1', 7, 4, '2026-12-06') === 'Д5/1');
  ok('4 ч. на празнична дата (24.12) → Д5/1 (празничният код е само за 8 ч.)', E.ordinaryCode(P, 4, M.dow[23], '2026-12-24') === 'Д5/1');
  // 16.12.2026 (grafik-raboten-dopalnenia): „К“ без ред за договора → пак „К“ (общият ред), не обикновената смяна; дотогава — празно.
  ok('„К“ (командировка) без ред за договора → „К“ (общият ред), НЕ обикновената смяна', E.officialCode(P, 'К', 2, 4, '2026-12-02') === 'К' && E.officialCode(P, 'К', 2, 8, '2026-12-02') === 'К');

  section('4. Числата — граници: 0,5 и 24 да; 0 и 25 — не');
  ok('isHours: 0,5 · 24 · 23,5 · 13 — да', ['0,5', '24', '23,5', '13'].every(E.isHours));
  ok('isHours: 0 · 25 · 24,5 · 0,0 · 1,25 — не', !['0', '25', '24,5', '0,0', '1,25'].some(E.isHours));
  ok('grNormalize: „0.5“ → „0,5“, „24“ → „24“; „0“ и „25“ → null', w.grNormalize('0.5') === '0,5' && w.grNormalize('24') === '24' && w.grNormalize('0') === null && w.grNormalize('25') === null);
  const Lb = base8(); Lb[reg[0]] = '0,5'; Lb[reg[1]] = '24';
  const rb = E.computeRow(P, M, { hours_per_day: 8 }, Lb, {});
  ok('„0,5“ и „24“ → Д1/З в официалния (160 / 160), вътрешно 18 × 8 + 0,5 + 24 = 168,5', rb.before[reg[0]] === 'Д1/З' && rb.before[reg[1]] === 'Д1/З' && rb.diff === 0 && rb.intHours === 168.5, JSON.stringify([rb.intHours, rb.diff]));

  section('5. „📤 Подай“ в браузъра не спира заради клетките');
  const mk = (id, hpd, extra) => Object.assign({ id, short_name: 'С' + id, full_name: 'Служител ' + id, contract_title: 'продавач', sort_order: 1, hours_per_day: hpd, hired_on: '2026-01-01',
    left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false }, extra || {});
  const load = (rows) => {
    w.grMonth = '2026-12'; w.grStore = 'Враца';
    w.grData = { setup: F.setup, staff: rows.map(r => mk(r.id, r.hpd, r.extra)), rows: rows.map(r => ({ staff_id: r.id, letters: r.L.slice(), locked: {} })) };
    w.grRows = {}; rows.forEach(r => { w.grRows[r.id] = { letters: r.L.slice(), locked: {} }; });
    w.grPrev = null; w.grRecalc();
  };
  await guard('grRecalc', () => load([{ id: 'a', hpd: 8, L: L9 }, { id: 'b', hpd: 8, L: L2 }, { id: 'c', hpd: 4, L: L4 }]));
  ok('grSubmitIssues — празно („9“ в събота, „2“, „ЗД/1“ и „ЛД“ при 4 ч.)', w.grSubmitIssues().length === 0, JSON.stringify(w.grSubmitIssues()));
  ok('⚠ — нито едно 🚫, нито „hours“ / „unknown“', !w.grWarnItems().some(x => x.block || x.t === 'hours' || x.t === 'unknown'), JSON.stringify(w.grWarnItems().filter(x => x.block)));
  await guard('grRecalc 6 ч.', () => load([{ id: 'd', hpd: 6, L: Object.assign(new Array(M.days).fill(''), { 2: '9' }) }]));
  ok('договор БЕЗ букви (6 ч.): „9“ пак спира — „9 ч. на 03.12 — няма смяна с толкова часа“', w.grSubmitIssues().indexOf('Служител d: 9 ч. на 03.12 — няма смяна с толкова часа') >= 0, JSON.stringify(w.grSubmitIssues()));
  ok('…и в ⚠ — 🚫 „hours“ на 03.12 (computeRow: hours_nocode)', w.grWarnItems().some(x => x.t === 'hours' && x.block && x.day === '03.12'), JSON.stringify(w.grWarnItems()));

  section('6. „✎ Промени“: работна буква без код за договора — приема се');
  const origSnap = w.grChSnapRows;
  w.grChSnapRows = () => [{ staff_id: 'c', hours_per_day: 4 }, { staff_id: 'd', hours_per_day: 6 }];
  ok('4 ч.: ЛД, ЗД/1 (делник) и П в неделя 06.12 → може', w.grChLetterOk('c', 2, 'ЛД') && w.grChLetterOk('c', 2, 'ЗД/1') && w.grChLetterOk('c', 6, 'П'));
  ok('6 ч. (без букви): П → не може (както сървърът — letter_contract)', w.grChLetterOk('d', 2, 'П') === false);
  w.grChSnapRows = origSnap;
  const pr = E.presence(F.setup, '2026-12', [{ staff_id: 'c', hours_per_day: 4, codes: r4.codes.slice(), norm: 80 }], [{ staff_id: 'c', day: 2, actual: 'ЛД' }]).rows[0];
  ok('присъствената: ЛД при 4 ч. (промяна) → Д5/1 = 4, без проблем', pr.cells[1].v === 4 && pr.cells[1].code === 'Д5/1' && !pr.issues.length, JSON.stringify(pr.issues));

  section('7. 2 договора — от 17.12.2026 „само П, О, Б, НО“ отпада (решение на Тенчо, сесия grafik-dva-dogovora)');
  const LP = new Array(M.days).fill(''); reg.forEach(i => { LP[i] = 'П'; }); LP[reg[0]] = 'ЗД/1'; LP[reg[1]] = '9';
  await guard('grRecalc pair', () => load([{ id: 'p1', hpd: 4, L: LP, extra: { pair_id: 'pp', pair_part: 1 } }, { id: 'p2', hpd: 4, L: [], extra: { pair_id: 'pp', pair_part: 2 } }]));
  const pi = w.grSubmitIssues().filter(t => /не става за човек с 2 договора/.test(t));
  ok('„ЗД/1“ и „9“ на първия договор (17.12) → нищо „не става“, „Подай“ не спира заради тях', pi.length === 0, JSON.stringify(w.grSubmitIssues()));
  ok('E.pairOk: П, О, Б, НО — да (старото разделяне); ЗД/1, 9, ЛД — нови (E.pairNew) → В на втория', ['П', 'О', 'Б', 'НО'].every(E.pairOk) && ['ЗД/1', '9', 'ЛД'].every(E.pairNew) && ['ЗД/1', '9', 'ЛД'].every(L => E.pairLetter(L) === 'В'));

  report();
})().catch(e => { console.error(e); process.exit(1); });
