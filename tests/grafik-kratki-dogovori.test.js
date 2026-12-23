/* Договори под 8 ч. (решение на Тенчо 16.12.2026, Враца 12.2026): над нормата — правило 2 (махане на цели дни, ред
   E.removeOrder) и правило 3 (толеранс до 1 ч. под нормата), както при 8 ч.; ходове (moves) — само ако кодовете ги имат
   (буквите за 4 ч. — Д5/1 / Д5/2 — нямат). Под нормата — както досега: само проверка (правило 3 / недостижимо).
   Настройката — tests/fixtures/grafik-kardzhali-2026-12.json (декември 2026: 20 обикновени делника, празници 24, 25, 28).
   node tests/grafik-kratki-dogovori.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const E = require(path.join(ROOT, 'grafik-engine.js'));
const SETUP = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-kardzhali-2026-12.json')).setup;

// 6 ч.: в настройката няма букви за 6 ч. — добавяме П → Д8 (6 ч., сезон З) само в теста.
const SETUP6 = JSON.parse(JSON.stringify(SETUP));
['З1', 'З2', 'Л'].forEach(dk => SETUP6.letter_map.push({ letter: 'П', day_kind: dk, code: 'Д8', hours_per_day: 6 }));
const P = E.prepare(SETUP), P6 = E.prepare(SETUP6), M = E.monthInfo('2026-12', SETUP.extra_days);
const WD = [], WDH = [], SAT = [];                                // обикновени делници (20); делници вкл. празниците (23); съботи
for (let i = 0; i < M.days; i++) {
  if (M.dow[i] <= 5) { WDH.push(i + 1); if (!M.holiday[i]) WD.push(i + 1); }
  if (M.dow[i] === 6 && !M.holiday[i]) SAT.push(i + 1);
}
const L = (days, v, lk) => { const a = new Array(M.days).fill(''); days.forEach(d => { a[d - 1] = v; }); return a; };
const sh = r => JSON.stringify({ off: r.official, tg: r.target, diff: r.diff, tol: r.under_tol, reach: r.reachable, removed: r.removed, ch: r.changed.map(c => c.day + ':' + c.from + '>' + c.to) });
const offOf = (PP, r, h) => E.officialTotals(PP, M, r.before, h).hours;

(async () => {
  section('0. Предпоставки');
  ok('20 обикновени делника, 23 с празниците', WD.length === 20 && WDH.length === 23, JSON.stringify([WD.length, WDH.length]));
  ok('4 ч.: П → Д5/1 без ходове (E.moves празно)', E.translate(P, 'П', 1, 4, '2026-12-07') === 'Д5/1' && E.moves(P, 'Д5/1', 1).length === 0);
  ok('6 ч. (в теста): П → Д8, 6 ч., без ходове', E.translate(P6, 'П', 1, 6, '2026-12-07') === 'Д8' && E.codeHours(P6, 'Д8') === 6 && E.moves(P6, 'Д8', 1).length === 0);

  section('1. 4 ч. над нормата — правило 2 (Враца 12.2026: 23 дни „4“ → 92 / 80)');
  const r1 = E.computeRow(P, M, { hours_per_day: 4 }, L(WDH, 'П'), {});
  ok('23 × П (4 ч.) — преди 92, цел 80', offOf(P, r1, 4) === 92 && r1.target === 80, sh(r1));
  ok('след: 80 / 80, махнати 3 дни (делниците от края — 29, 30, 31), reachable', r1.official === 80 && r1.diff === 0 && r1.reachable === true && r1.removed.join() === '29,30,31', sh(r1));
  ok('махнатите са в changed с to: \'\'; работният (буквите, вътрешните 92) — непипнат', r1.changed.length === 3 && r1.changed.every(c => c.to === '' && c.from === 'Д5/1') && r1.internal === 92, sh(r1));
  // Събота преди делниците (ред на E.removeOrder: празнични кодове, недели, съботи, делници от края).
  const r1s = E.computeRow(P, M, { hours_per_day: 4 }, (() => { const a = L(WD, 'П'); a[SAT[SAT.length - 1] - 1] = 'П'; return a; })(), {});
  ok('20 П + П в последната събота → 84 → маха съботата, 80 / 80', r1s.official === 80 && r1s.removed.join() === String(SAT[SAT.length - 1]), sh(r1s));

  section('2. 6 ч. над нормата — правило 2');
  const r6 = E.computeRow(P6, M, { hours_per_day: 6 }, L(WDH, 'П'), {});
  ok('23 × П (6 ч.) — цел 120; след: 120 / 120, махнати 3 дни, reachable', r6.target === 120 && r6.official === 120 && r6.diff === 0 && r6.removed.length === 3 && r6.reachable === true, sh(r6));

  section('3. Под нормата при 4 ч. — без промяна (само проверка)');
  const r3 = E.computeRow(P, M, { hours_per_day: 4 }, L(WD.slice(0, 18), 'П'), {});
  ok('18 × П → 72 / 80: недостижимо, нищо не е махнато / сменено', r3.official === 72 && r3.reachable === false && !r3.removed.length && !r3.changed.length && r3.diff === -8, sh(r3));
  const b39 = L(WD.slice(0, 19), 'П'), lk39 = {}; lk39[SAT[0]] = 'Д8';  // 76 + 🔒 6 ч. = 82
  const OLD = { oldTrz: true };                                 // прагът до 23.12.2026 — 1 ч.; новият — 3 ч.
  const n39 = E.computeRow(P, M, { hours_per_day: 4 }, b39, lk39);
  ok('82 / 80, прагът от 23.12.2026 (3 ч.): махнат един ден → 78, приет (−2)', n39.official === 78 && n39.under_tol === 2 && n39.removed.join() === '30' && n39.reachable === true, sh(n39));
  const r39 = E.computeRow(P, M, { hours_per_day: 4 }, b39, lk39, null, null, OLD);
  ok('старият праг: 82 / 80 без точна (махане на 4 ч. → 78, −2 извън толеранса) → недостижимо, кодовете непипнати', offOf(P, r39, 4) === 82 && r39.reachable === false && !r39.removed.length && !r39.changed.length && r39.diff === 2, sh(r39));
  // Под нормата с код, който ИМА ходове (8 ч. Д1/З → Д4/З +2 / Д5/З +2,5): пак без изравняване — както досега.
  const S4M = JSON.parse(JSON.stringify(SETUP));
  ['З1', 'З2', 'Л'].forEach(dk => S4M.letter_map.push({ letter: 'М', day_kind: dk, code: 'Д1/З', hours_per_day: 4 }));
  const P4M = E.prepare(S4M), b4m = L(WD.slice(0, 15), 'П'); b4m[WD[15] - 1] = 'М'; b4m[WD[16] - 1] = 'М';   // 60 + 16 = 76
  const r4m = E.computeRow(P4M, M, { hours_per_day: 4 }, b4m, {});
  ok('4 ч. под нормата с Д1/З (ходове +2 / +2,5 — +4 е постижимо): 76 / 80 остава, недостижимо, без смени',
    E.moves(P4M, 'Д1/З', 1).length > 0 && r4m.official === 76 && r4m.reachable === false && !r4m.changed.length, sh(r4m));
  const r80 = E.computeRow(P, M, { hours_per_day: 4 }, L(WD, 'П'), {});
  ok('точно 80 / 80 — без промени', r80.official === 80 && r80.diff === 0 && !r80.changed.length, sh(r80));

  section('4. Портала: „Подай“ при 4 ч. над нормата не спира, под нормата — спира');
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' }, data: {}, globals: { currentSession: 'sess.sig' } });
  const w = h.w;
  const mk = (id, n, i) => ({ id, short_name: n.toUpperCase(), full_name: n + ' Тест', contract_title: 'продавач', sort_order: i, hours_per_day: 4, hired_on: null, left_on: null,
    maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false });
  const staff = [mk('k1', 'Надчетири', 1), mk('k2', 'Подчетири', 2)];
  const rows = [{ staff_id: 'k1', letters: L(WDH, 'П'), locked: {} }, { staff_id: 'k2', letters: L(WD.slice(0, 18), 'П'), locked: {} }];
  await guard('grRecalc', () => {
    w.grMonth = '2026-12';
    w.grData = { setup: SETUP, staff: JSON.parse(JSON.stringify(staff)), rows: JSON.parse(JSON.stringify(rows)) };
    w.grRows = {}; rows.forEach(r => { w.grRows[r.staff_id] = { letters: r.letters.slice(), locked: {} }; });
    w.grPrev = null;
    w.grRecalc();
  });
  const xOf = id => w.grCalc.rows.filter(x => x.staff.id === id)[0];
  ok('мрежата: Надчетири 80 / 80 (махнати 29–31), Подчетири 72 / 80', xOf('k1').official === 80 && xOf('k1').removed.join() === '29,30,31' && xOf('k2').official === 72, JSON.stringify([xOf('k1').official, xOf('k2').official]));
  let iss = [];
  await guard('grSubmitIssues', () => { iss = w.grSubmitIssues(); });
  ok('„Подай“: не спира за Надчетири, спира за Подчетири', !iss.some(t => /Надчетири/i.test(t)) && iss.some(t => /Подчетири/i.test(t)), iss.join(' | '));

  /* ── Б. „Разрешено под нормата“ (решение на Тенчо 16.12.2026): под нормата — „Подай“ не спира, официалният = реално
     вписаното (без изравняване нагоре); над нормата — както за всички. Сървърът — в handler.test.ts. */
  section('5. Б — двигателят');
  const UN = { hours_per_day: 4, under_norm_ok: true, under_norm_reason: 'намалено работно време' };
  const b54 = L(WD.slice(0, 12), 'П'), lk54 = {}; lk54[SAT[0]] = 'Д8';                         // 48 + 🔒 6 = 54
  const u54 = E.computeRow(P, M, UN, b54, lk54), n54 = E.computeRow(P, M, { hours_per_day: 4 }, b54, lk54);
  ok('4 ч., 54 / 80 с изключение: reachable, under_norm = причината, diff −26, без смени', u54.official === 54 && u54.diff === -26 && u54.reachable === true && u54.under_norm === 'намалено работно време' && !u54.changed.length && E.rowNormOk(u54), sh(u54));
  ok('…същото без изключение: недостижимо, under_norm празно, rowNormOk — не', n54.reachable === false && n54.under_norm === '' && !E.rowNormOk(n54), sh(n54));
  const u8 = E.computeRow(P, M, { hours_per_day: 8, under_norm_ok: true, under_norm_reason: 'по молба' }, L(WD.slice(0, 18), 'П'), {});
  const n8 = E.computeRow(P, M, { hours_per_day: 8 }, L(WD.slice(0, 18), 'П'), {});
  ok('8 ч., 18 П (144 / 160) с изключение — БЕЗ изравняване нагоре: 144, без смени; без него — изравнява (≥ 159)',
    u8.official === 144 && !u8.changed.length && u8.under_norm === 'по молба' && u8.reachable && n8.official >= 159 && n8.changed.length > 0, sh(u8) + ' / ' + sh(n8));
  const uOver = E.computeRow(P, M, UN, L(WDH, 'П'), {});
  ok('над нормата с изключение — както за всички: правило 2 → 80 / 80, under_norm празно', uOver.official === 80 && uOver.removed.join() === '29,30,31' && uOver.under_norm === '', sh(uOver));
  const uOverX = E.computeRow(P, M, UN, b39, lk39, null, null, OLD);
  ok('старият праг: над нормата без точна (82 / 80) с изключение — недостижимо (спира)', uOverX.reachable === false && uOverX.under_norm === '' && !E.rowNormOk(uOverX), sh(uOverX));
  ok('rowNormOk на ред от снимка: under_norm + diff < 0 — да; under_norm + diff > 0 — не; без under_norm −26 — не',
    E.rowNormOk({ diff: -26, under_norm: 'x' }) && !E.rowNormOk({ diff: 4, under_norm: 'x' }) && !E.rowNormOk({ diff: -26, under_norm: '' }) && E.rowNormOk({ diff: -0.5 }));
  ok('normHint (72 / 80) с изключение — няма 💡; без него — „добави 2 П“', E.normHint(P, M, UN, L(WD.slice(0, 18), 'П'), {}) === null && (E.normHint(P, M, { hours_per_day: 4 }, L(WD.slice(0, 18), 'П'), {}) || {}).count === 2);
  const pr54 = E.presence(SETUP, '2026-12', [{ staff_id: 'p', hours_per_day: 4, codes: u54.codes, norm: 80, target: 80, diff: -26, under_norm: 'намалено работно време' }], []).rows[0];
  const pr54n = E.presence(SETUP, '2026-12', [{ staff_id: 'p', hours_per_day: 4, codes: u54.codes, norm: 80, target: 80, diff: -26 }], []).rows[0];
  ok('присъствената: под нормата по снимка с under_norm — r.under_norm = причината; без — празно', pr54.realDiff < 0 && pr54.under_norm === 'намалено работно време' && pr54n.under_norm === '', JSON.stringify([pr54.realDiff, pr54.under_norm, pr54n.under_norm]));

  section('6. Б — портала: „Подай“, броячът, предупреждението, „До нормата“, снимка, Excel / печат, отчет по хора');
  const staffB = staff.concat([Object.assign(mk('k3', 'Сизключение', 3), { under_norm_ok: true, under_norm_reason: 'намалено работно време', under_norm_set_by: 'reg.k@temax.bg', under_norm_set_at: '2026-12-16T10:00:00Z' }), mk('k4', 'Безизключение', 4)]);
  const rowsB = rows.concat([{ staff_id: 'k3', letters: b54, locked: lk54 }, { staff_id: 'k4', letters: b54, locked: lk54 }]);
  await guard('grRecalc Б', () => {
    w.grData = { setup: SETUP, staff: JSON.parse(JSON.stringify(staffB)), rows: JSON.parse(JSON.stringify(rowsB)), status: 'draft' };
    w.grRows = {}; rowsB.forEach(r => { w.grRows[r.staff_id] = { letters: r.letters.slice(), locked: Object.assign({}, r.locked) }; });
    w.grRecalc();
  });
  let issB = [];
  await guard('grSubmitIssues Б', () => { issB = w.grSubmitIssues(); });
  ok('„Подай“: Сизключение (54 / 80) — не спира; Безизключение (54 / 80) и Подчетири — спират', !issB.some(t => /Сизключение/i.test(t)) && issB.some(t => /Безизключение/i.test(t)) && issB.some(t => /Подчетири/i.test(t)), issB.join(' | '));
  ok('броячът: 2 извън нормата + „1 разрешено под нормата“', w.grOffCount() === 2 && /2 извън нормата/.test(w.grOffText(2)) && /1 разрешено под нормата/.test(w.grOffText(2)), w.grOffText(w.grOffCount()));
  const wiB = w.grWarnItems().filter(i => /Сизключение/i.test(i.name));
  ok('предупреждението: един ред, неспиращ, група „Под нормата“, текст „разрешено под нормата: намалено работно време“',
    wiB.length === 1 && wiB[0].block === false && wiB[0].cat === 'under' && wiB[0].what.indexOf('разрешено под нормата: намалено работно време') >= 0, JSON.stringify(wiB));
  ok('предупреждението на Безизключение — спиращо (норма)', w.grWarnItems().some(i => /Безизключение/i.test(i.name) && i.t === 'norm' && i.block === true));
  let gB = null;
  await guard('grGridHtml Б', () => { w.grOfficial = true; gB = w.document.createElement('div'); gB.innerHTML = w.grGridHtml(); });
  const cellB = id => { const i = w.grOrder.indexOf(w.grCalc.rows.indexOf(xOf(id))); const c = gB && gB.querySelector('#gr-c-' + i + '-0'); return c && c.closest('tr').querySelector('td.gr-diff'); };
  const d3 = cellB('k3'), d4 = cellB('k4');
  ok('„До нормата“ на Сизключение: −26 се вижда, НЕ е червено, title с причината; на Безизключение — червено',
    !!d3 && /^-26/.test(d3.textContent) && !/dc2626/i.test(d3.getAttribute('style')) && d3.classList.contains('gr-unorm') && d3.getAttribute('title').indexOf('разрешено под нормата: намалено работно време') >= 0 &&
    !!d4 && /dc2626/i.test(d4.getAttribute('style')), (d3 && d3.outerHTML.slice(0, 260)) + ' / ' + (d4 && d4.getAttribute('style')));
  ok('админ (не ТРЗ) — без ⬇ в реда (той е в 👥 Персонал)', !gB.querySelector('.gr-unorm-btn'));
  let snapB = null;
  await guard('grSnapshot Б', () => { snapB = w.grSnapshot(); });
  const s3 = snapB.rows.filter(r => r.staff_id === 'k3')[0], s4 = snapB.rows.filter(r => r.staff_id === 'k4')[0];
  ok('снимката: under_norm — причината (сървърът я презаписва), official 54 (реално вписаното)', s3.under_norm === 'намалено работно време' && s3.official === 54 && s4.under_norm === '', JSON.stringify([s3.under_norm, s3.official, s4.under_norm]));
  let mB = null;
  await guard('grExportModel Б', () => { mB = w.grExportModel(); });
  const m3 = mB.rows.filter(r => /^Сизключение/.test(r.name))[0], m4 = mB.rows.filter(r => /^Безизключение/.test(r.name))[0];
  ok('Excel за ТРЗ / печат (модел): Сизключение — 54 ч., без „извън нормата“, бележка „под нормата по разрешение: …“; Безизключение — извън',
    !!m3 && m3.hours === 54 && !m3.off && /под нормата по разрешение: намалено работно време/.test(m3.under) && !!m4 && /извън нормата/.test(m4.off) && !m4.under, JSON.stringify([m3 && m3.off, m3 && m3.under, m4 && m4.off]));
  ok('Excel за ТРЗ (код): бележката на името е r.under, когато няма r.off', /if\(r\.off\) nc\.note = r\.off; else if\(r\.under\) nc\.note = r\.under;/.test(require('fs').readFileSync(path.join(ROOT, 'grafik.js'), 'utf8')));
  let mSnapB = null;
  await guard('grExportModel Б снимка', () => {
    const keep = { st: w.grData.status, mr: w.grData.month_row };
    w.grData.status = 'submitted'; w.grData.month_row = { snapshot: Object.assign({ header: { company_name: 'Д', company_eik: '1', company_addr: 'а', store_blank_name: 'б', approver: 'у' } }, snapB) };
    try { mSnapB = w.grExportModel(); } finally { w.grData.status = keep.st; w.grData.month_row = keep.mr; }
  });
  ok('подаден месец (снимка): blocking — не за Сизключение, да за Безизключение', !mSnapB.blocking.some(t => /Сизключение/.test(t)) && mSnapB.blocking.some(t => /Безизключение/.test(t)), JSON.stringify(mSnapB.blocking));
  await guard('grPrintGrafik Б', () => {
    if (!h.doc.getElementById('mod-print')) { const mp = h.doc.createElement('div'); mp.id = 'mod-print'; h.doc.body.appendChild(mp); }
    const orig = w.grExportModel; w.grExportModel = function () { const x = orig.apply(this, arguments); if (x) x.blocking = []; return x; };
    try { w.grPrintGrafik(); } finally { w.grExportModel = orig; }
  });
  const trB = Array.from(h.doc.querySelectorAll('#grp-tbl tr.grp-row')).filter(t => /Сизключение/.test(t.textContent))[0];
  ok('печат: редът не е червен (grp-off), бележка grp-under-note с причината', !!trB && !trB.classList.contains('grp-off') && /намалено работно време/.test((trB.querySelector('.grp-under-note') || {}).textContent || ''), trB ? trB.outerHTML.slice(0, 300) : 'няма');
  let pmB = null;
  await guard('grPeopleModel Б', () => { pmB = w.grPeopleModel({ month: '2026-12-01', egn: {}, stores: [{ store: 'Кърджали', company: 'Д', status: 'submitted', filed: true, setup: SETUP, snapshot: { rows: [s3, s4] }, changes: [] }] }, '2026-12'); });
  const p3 = pmB && pmB.rows.filter(r => /Сизключение/.test(r.join('|')))[0], p4 = pmB && pmB.rows.filter(r => /Безизключение/.test(r.join('|')))[0];
  ok('отчет по хора: Сизключение — „под нормата по разрешение“, не „извън нормата“; Безизключение — „извън нормата“',
    !!p3 && /под нормата по разрешение: намалено работно време/.test(p3.join('|')) && !/извън нормата/.test(p3.join('|')) && !!p4 && /извън нормата/.test(p4.join('|')), JSON.stringify([p3 && p3.slice(-1), p4 && p4.slice(-1)]));
  let ghB = '';
  await guard('grOffGuestRows / гост', () => { ghB = typeof w.grGuestHrs === 'function' ? w.grGuestHrs({ codes: s3.codes, hours_per_day: 4, official: 54 }) : ''; });
  ok('гост (ред от чужда снимка) — същите часове', /54/.test(String(ghB)), String(ghB));

  section('7. Б — 👥 Персонал и редът: кой вижда ⬇, истински кликове, причината');
  const apiCalls = [];
  w.fetch = function (url, init) {
    const b = JSON.parse(init.body); apiCalls.push(b);
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, staff: {} }) });
  };
  w.grLoadMonth = () => Promise.resolve();
  const staffPane = () => { const old = h.doc.getElementById('kd-staff'); if (old) old.remove(); const d = h.doc.createElement('div'); d.id = 'kd-staff'; d.innerHTML = w.grStaffHtml(); h.doc.body.appendChild(d); return d; };
  w.grStore = 'Кърджали';
  w.grMe = { kind: 'manager', stores: [{ name: 'Кърджали', can_edit: true }] };
  let sp = staffPane();
  ok('управител: вижда значката „⬇ разрешено под нормата“ (title с причината), без бутон ⬇',
    !!sp.querySelector('#gr-st-k3 .gr-st-unorm') && /намалено работно време/.test(sp.querySelector('#gr-st-k3 .gr-st-unorm').getAttribute('title')) && !sp.querySelector('.gr-unorm-btn'));
  ok('управител: grUnormOpen не отваря прозорец', (w.grUnormOpen('k4'), !h.doc.getElementById('gr-unorm-modal')));
  w.grMe = { kind: 'regional', stores: [{ name: 'Кърджали', can_edit: true }] };
  sp = staffPane();
  ok('регионален на обекта: ⬇ при всеки ред', !!sp.querySelector('#gr-unorm-btn-k4') && !!sp.querySelector('#gr-unorm-btn-k3'));
  H.realClick(w, sp.querySelector('#gr-unorm-btn-k4'), '⬇ Безизключение');
  const md = h.doc.getElementById('gr-unorm-modal');
  ok('клик ⬇ → прозорецът „Разрешено под нормата“ с бутон „Разреши“', !!md && !!h.doc.getElementById('gr-unorm-on') && !h.doc.getElementById('gr-unorm-off'));
  const n0 = apiCalls.length, t0 = (h.calls.toast || []).length;
  H.realClick(w, h.doc.getElementById('gr-unorm-on'), 'Разреши (без причина)');
  ok('без причина — отказ (тост), заявка няма', apiCalls.length === n0 && (h.calls.toast || []).length > t0 && /поне 5 знака/.test(String((h.calls.toast || []).slice(-1)[0])));
  h.doc.getElementById('gr-unorm-reason').value = 'abc ';
  H.realClick(w, h.doc.getElementById('gr-unorm-on'), 'Разреши (4 знака)');
  ok('причина под 5 знака — отказ, заявка няма', apiCalls.length === n0);
  h.doc.getElementById('gr-unorm-reason').value = '  по молба на служителя ';
  H.realClick(w, h.doc.getElementById('gr-unorm-on'), 'Разреши');
  await ticks(4);
  const last = apiCalls.slice(-1)[0];
  ok('с причина — staff_under_norm {store, id, ok: true, reason без интервалите}', apiCalls.length === n0 + 1 && last.action === 'staff_under_norm' && last.store === 'Кърджали' && last.id === 'k4' && last.ok === true && last.reason === 'по молба на служителя', JSON.stringify(last));
  ok('прозорецът се затваря', !h.doc.getElementById('gr-unorm-modal') || !h.doc.getElementById('gr-unorm-modal').classList.contains('open'));
  sp = staffPane();
  H.realClick(w, sp.querySelector('#gr-unorm-btn-k3'), '⬇ Сизключение');
  ok('при изключение — бутон „Махни изключението“', !!h.doc.getElementById('gr-unorm-off') && !h.doc.getElementById('gr-unorm-on'));
  h.doc.getElementById('gr-unorm-reason').value = 'вече работи на пълно';
  H.realClick(w, h.doc.getElementById('gr-unorm-off'), 'Махни');
  await ticks(4);
  ok('„Махни“ → ok: false с причината', apiCalls.slice(-1)[0].ok === false && apiCalls.slice(-1)[0].id === 'k3' && apiCalls.slice(-1)[0].reason === 'вече работи на пълно', JSON.stringify(apiCalls.slice(-1)[0]));
  w.grMe = { kind: 'regional', stores: [{ name: 'Кърджали', can_edit: false }] };
  sp = staffPane();
  ok('регионален на чужд обект (без can_edit) — без ⬇', !sp.querySelector('.gr-unorm-btn'));
  w.grMe = { kind: 'trz', stores: [{ name: 'Кърджали', can_edit: false }] };
  let gT = null;
  await guard('grGridHtml ТРЗ', () => { w.grOfficial = true; gT = w.document.createElement('div'); gT.innerHTML = w.grGridHtml(); h.doc.body.appendChild(gT); });
  ok('ТРЗ: ⬇ в „До нормата“ на редовете под нормата / с изключение (Сизключение, Безизключение, Подчетири), не и на Надчетири (80 / 80)',
    !!gT.querySelector('#gr-unorm-btn-k3') && !!gT.querySelector('#gr-unorm-btn-k4') && !!gT.querySelector('#gr-unorm-btn-k2') && !gT.querySelector('#gr-unorm-btn-k1'));
  H.realClick(w, gT.querySelector('#gr-unorm-btn-k4'), 'ТРЗ ⬇ Безизключение');
  h.doc.getElementById('gr-unorm-reason').value = 'решение на ТРЗ';
  H.realClick(w, h.doc.getElementById('gr-unorm-on'), 'ТРЗ Разреши');
  await ticks(4);
  ok('ТРЗ от реда → staff_under_norm ok: true', apiCalls.slice(-1)[0].action === 'staff_under_norm' && apiCalls.slice(-1)[0].id === 'k4' && apiCalls.slice(-1)[0].ok === true, JSON.stringify(apiCalls.slice(-1)[0]));
  gT.remove();

  /* ── Решение на Тенчо 16.12.2026: изключението покрива и вътрешната цел (работния график). */
  section('8. Б — вътрешната цел: работният изглед, „Подай“ (⚠ Под вътрешната норма), „✅ Днес“');
  ok('двигателят: under_norm_int — причината при вътрешна цел под нормата; без изключение — празно; над нормата — празно',
    u54.intDiff < 0 && u54.under_norm_int === 'намалено работно време' && n54.under_norm_int === '' && uOver.under_norm_int === '', JSON.stringify([u54.intDiff, u54.under_norm_int, n54.under_norm_int, uOver.intDiff, uOver.under_norm_int]));
  ok('💡 във вътрешния режим (8 ч., 18 П) с изключение — няма; без него — има', E.normHint(P, M, { hours_per_day: 8, under_norm_ok: true, under_norm_reason: 'по молба' }, L(WD.slice(0, 18), 'П'), {}, null, 'internal') === null && E.normHint(P, M, { hours_per_day: 8 }, L(WD.slice(0, 18), 'П'), {}, null, 'internal') !== null);
  w.grMe = { kind: 'admin', stores: [{ name: 'Кърджали', can_edit: true }] };
  await guard('grRecalc вътрешна', () => {
    w.grData = { setup: SETUP, staff: JSON.parse(JSON.stringify(staffB)), rows: JSON.parse(JSON.stringify(rowsB)), status: 'draft' };
    w.grRows = {}; rowsB.forEach(r => { w.grRows[r.staff_id] = { letters: r.letters.slice(), locked: Object.assign({}, r.locked) }; });
    w.grRecalc();
  });
  let gW = null;
  await guard('grGridHtml работен', () => { w.grOfficial = false; gW = w.document.createElement('div'); gW.innerHTML = w.grGridHtml(); });
  const cellW = id => { const i = w.grOrder.indexOf(w.grCalc.rows.indexOf(xOf(id))); const c = gW && gW.querySelector('#gr-c-' + i + '-0'); return c && c.closest('tr').querySelector('td.gr-diff'); };
  const w3 = cellW('k3'), w4 = cellW('k4');
  ok('работният изглед, „До нормата“ на Сизключение: отрицателно, синьо (не червено), title с причината; Безизключение — червено',
    !!w3 && /^-/.test(w3.textContent.trim()) && /0369a1/i.test(w3.getAttribute('style')) && !/dc2626/i.test(w3.getAttribute('style')) && w3.getAttribute('title').indexOf('разрешено под нормата: намалено работно време') >= 0 &&
    !!w4 && /dc2626/i.test(w4.getAttribute('style')), (w3 && w3.outerHTML.slice(0, 260)) + ' / ' + (w4 && w4.getAttribute('style')));
  const ui = w.grUnderInternal().map(x => x.staff.id);
  ok('под вътрешната цел (⚠ при „Подай“): Безизключение — да, Сизключение — не', ui.indexOf('k4') >= 0 && ui.indexOf('k3') < 0, JSON.stringify(ui));
  // Истински клик „📤 Подай“ само с Надчетири (80 / 80, вътрешно 92 / 92) и Сизключение → без ⛔ и без ⚠, към подаването.
  await guard('само k1 + k3', () => {
    w.grData.staff = w.grData.staff.filter(s => s.id === 'k1' || s.id === 'k3'); w.grData.rows = w.grData.rows.filter(r => r.staff_id === 'k1' || r.staff_id === 'k3');
    ['k2', 'k4'].forEach(id => { delete w.grRows[id]; });
    w.grRecalc();
  });
  const st8 = { go: 0, conf: 0, under: null, blocked: null };
  await guard('клик „Подай“ (k1 + k3)', () => {
    const keep = { ce: w.grCanEdit, go: w.grSubmitGo, cf: w.confirm };
    w.grCanEdit = () => true; w.grSubmitGo = () => { st8.go++; }; w.confirm = () => { st8.conf++; return true; };
    try {
      ['gr-submit-modal', 'gr-under-modal'].forEach(id => { const o = h.doc.getElementById(id); if (o) o.remove(); });
      const host = h.doc.createElement('div'); host.innerHTML = w.grGridPageHtml(); h.doc.body.appendChild(host);
      const b = Array.from(host.querySelectorAll('button')).filter(x => /Подай/.test(x.textContent))[0];
      H.realClick(w, b, '📤 Подай');
      host.remove();
      st8.under = !!h.doc.getElementById('gr-under-modal'); st8.blocked = !!h.doc.getElementById('gr-submit-issues');
    } finally { w.grCanEdit = keep.ce; w.grSubmitGo = keep.go; w.confirm = keep.cf; }
  });
  ok('клик „📤 Подай“: без ⛔, без „⚠ Под вътрешната норма“, питането и подаването тръгват', st8.under === false && st8.blocked === false && st8.go === 1, JSON.stringify(st8));
  // „✅ Днес“ / „Промяна“: сигналът по снимката (presence → changeSignals).
  const snapI = [{ staff_id: 'a', hours_per_day: 4, codes: u54.codes, norm: 80, norm_internal: 92, target: 80, diff: -26, under_norm: 'намалено работно време' },
    { staff_id: 'b', hours_per_day: 4, codes: u54.codes, norm: 80, norm_internal: 92, target: 80, diff: -26 }];
  const sig = E.changeSignals(SETUP, '2026-12', snapI, []);
  ok('changeSignals: със изключение — diff 0 (без сигнал), under_norm — причината; без — отрицателно', sig.a.diff === 0 && sig.a.under_norm === 'намалено работно време' && sig.b.diff < 0, JSON.stringify([sig.a.diff, sig.a.under_norm, sig.b.diff]));
  ok('„✅ Днес“: grSigHtml — празно за изключението, „−N ч. под нормата“ без него', w.grSigHtml(sig.a, 'x') === '' && /под нормата/.test(w.grSigHtml(sig.b, 'x')), w.grSigHtml(sig.b, 'x').slice(0, 160));

  report();
})();
