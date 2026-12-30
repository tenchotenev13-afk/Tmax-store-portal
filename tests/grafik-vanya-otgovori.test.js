/* Работен график — отговорите на Ваня от ТРЗ (решения на Тенчо 30.12.2026, сесия grafik-vanya-otgovori):
   1) всички отсъствия (и Д, А, С) намаляват официалната норма, също и сложени от ТРЗ; вътрешната цел — без промяна;
   2) „К“ не излиза в официалния и присъствената — присъствен ден по договора; в работния и отчета по хора остава;
   3) бутонът в писмата: ?gr=<обект>&gm=ГГГГ-ММ отваря графика на обекта и месеца; ?store= — пак „Днес“.
   Януари 2027 (20 работни дни, 160 ч.), измислени хора; grafik-api е фалшив в паметта. Сървърът — handler.test.ts (Deno).
   node tests/grafik-vanya-otgovori.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const { boot, ok, section, report, ticks } = require('../.claude/skills/tmax-jsdom-test/harness');
const ROOT = path.resolve(process.argv[2] || '.');
const E = require(path.join(ROOT, 'grafik-engine.js'));
const ExcelJS = require(path.join(ROOT, 'node_modules', 'exceljs'));
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));
const YM = '2027-01', M = E.monthInfo(YM, []), STORE = 'Кърджали';
const SETUP = Object.assign({}, ET.setups['2026-11'], { missing: [], extra_days: [], day_codes: [], sectors: [],
  company: { name: 'Т', eik: '1', addr: 'С' }, store: { blank_name: 'Т' }, approver: 'У' });
// Отсъствията на живо са във ВТР (Д / А / С / Н — kind 'absence'); в еталона ги няма всичките.
SETUP.codes = SETUP.codes.concat(['О', 'Б', 'Н', 'Д', 'А', 'С'].filter(c => !SETUP.codes.some(k => k.code === c)).map(c => ({ code: c, kind: 'absence', hours: 0, start: null, end: null })));
const P = E.prepare(SETUP);
const HEADER = { company_name: 'Т', company_eik: '1', company_addr: 'С', store_blank_name: 'Т', approver: 'У', compiled_by: 'У' };
const LET = () => M.dates.map((d, i) => M.dow[i] <= 5 && !M.holiday[i] ? 'П' : '');
const st = (id, name, x) => Object.assign({ id, store_name: STORE, short_name: name, full_name: name, contract_title: 'Р', hours_per_day: 8, sort_order: 1, hired_on: null, left_on: null }, x || {});
const STAFF = () => [st('a', 'Ана'), st('b', 'Боян'), st('p1', 'Вера', { hours_per_day: 4, pair_id: 'p', pair_part: 1 }), st('p2', 'Вера', { hours_per_day: 4, pair_id: 'p', pair_part: 2, contract_title: 'К' })];
const ch = (sid, day, actual, x) => Object.assign({ id: sid + day, staff_id: sid, day, actual, planned_letter: 'П', planned_code: 'Д1/З', reason: 'док', trip_store: actual === 'К' ? 'Шумен' : null }, x || {});
const fix = (sid, day, code, prev) => ({ id: 'f' + sid + day, staff_id: sid, day, code, prev_code: prev === undefined ? 'Д1/З' : prev, reason: 'док', created_by: 'trz@temax.bg' });
const D = 13;                                                       // 13.01.2027 — сряда

function env(kind, o) {
  o = o || {};
  const user = { id: 'u', email: kind + '@temax.bg', display_name: kind, role: o.role || (kind === 'manager' ? 'manager' : 'admin'), store_name: kind === 'manager' ? STORE : 'Централен офис' };
  const S = { staff: STAFF(), letters: {}, snapshot: null, status: 'draft', changes: [], fixes: [], calls: [], pin: !!o.pin, access: o.access !== false };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user, data: {}, confirm: true, globals: { currentSession: 's.s' } });
  if (o.url) h.w.history.replaceState(null, '', o.url);
  h.w.localStorage.setItem('gr-grid-group', 'flat');
  const rowsOf = () => S.staff.map(s => ({ staff_id: s.id, letters: S.letters[s.id] || LET().map(l => s.id === 'p2' && l ? 'В' : l), locked: {} }));
  const srv = b => {
    S.calls.push(JSON.parse(JSON.stringify(b)));
    const filed = S.status !== 'draft';
    if (b.action === 'me') return { kind, can_admin: kind === 'admin', name: 'x', email: user.email, unlocked: !S.pin, pin: { state: 'set' }, can_approve: true, stores: (o.stores || [STORE]).map(n => ({ name: n, can_edit: kind !== 'trz', in_scope: true })) };
    if (b.action === 'pin_unlock') { S.pin = false; return { pin_token: 't.t' }; }
    if (b.action === 'load_month') return { store: b.store, month: b.month, can_edit: !filed, status: S.status, staff: S.staff.map(s => Object.assign({}, s)), rows: rowsOf(), prev_rows: [], setup: SETUP,
      month_row: filed ? { id: 'm', store_name: STORE, month: YM + '-01', status: S.status, snapshot: JSON.parse(JSON.stringify(S.snapshot)) } : null, fixes: S.fixes.slice(), fix_names: {}, can_fix: filed };
    if (b.action === 'changes_list') return { rows: S.changes.slice(), names: {}, trip_stores: [] };
    if (b.action === 'staff_list') return { store: STORE, staff: S.staff.map(s => Object.assign({}, s)), sectors: [] };
    if (b.action === 'overview') return { month: b.month, stores: [{ store: STORE, status: S.status }], no_company: [] };
    if (/_list$/.test(b.action)) return { staff: [], rows: [] };
    return {};
  };
  const orig = h.w.fetch;
  h.w.fetch = function (u, i) {
    if (String(u).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const b = JSON.parse(i.body);
    if (!S.access) return Promise.resolve({ ok: false, status: 403, json: () => Promise.resolve({ ok: false, reason: 'not_beta' }) });
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(Object.assign({ ok: true }, srv(b))) });
  };
  h.S = S; h.rowsOf = rowsOf;
  h.load = async () => { await h.w.grLoadMonth(); await ticks(6); };
  return h;
}
async function filed(prep) {
  const h = env('admin');
  h.w.grMonth = YM;
  await h.w.loadGrafik(); await ticks(6);
  h.w.grMonth = YM; h.w.grView = 'grid'; h.w.grStore = STORE;
  if (prep) prep(h.S);
  h.w.localStorage.setItem('gr-official', '0'); h.w.grOfficial = null;
  await h.load();
  const snap = JSON.parse(JSON.stringify(h.w.grSnapshot())); snap.header = HEADER;
  h.S.snapshot = snap; h.S.status = 'approved'; h.w.grOverview = null;
  h.w.localStorage.setItem('gr-official', '1'); h.w.grOfficial = null;
  await h.load();
  return h;
}
const xl = (h, n) => h.w.grExportModel().rows.filter(r => r.name === n);
const pres = (h, n) => h.w.grPresenceModel().p.rows.filter(r => r.name === n);
const calc = (h, id) => h.w.grCalc.rows.filter(x => x.staff.id === id)[0];
function people(h) {
  const S = h.S, letters = {}, trips = {};
  h.rowsOf().forEach(r => { letters[r.staff_id] = r.letters; const t = []; r.letters.forEach((l, i) => { if (l === 'К') t.push(i + 1); }); if (t.length) trips[r.staff_id] = t; });
  const m = h.w.grPeopleModel({ stores: [{ store: STORE, company: 'Т', status: S.status, filed: true, setup: SETUP, snapshot: S.snapshot, changes: S.changes, fixes: S.fixes, letters, work_was: [], emp: {}, locked: {}, trips,
    pairs: [{ first: 'p1', second: 'p2', from: '', to: '' }] }] }, YM), HD = h.w.GR_PEOPLE_HEAD;
  return m.rows.map(r => { const o = {}; HD.forEach((k, i) => { o[k] = r[i]; }); return o; });
}
const withDay = (letters, d, v) => letters.map((l, i) => i === d - 1 ? v : l);

(async () => {
  section('1. Норма: Д, А, С — както О / Б / Н');
  {
    const base = E.computeRow(P, M, { hours_per_day: 8 }, LET(), {}).codes;
    ['О', 'Б', 'Н', 'Д', 'А', 'С'].forEach(a => {
      const t = E.officialTotals(P, M, withDay(base, D, a), 8);
      ok(a + ' в делник: 152 ч. + 8 = 160 общо', t.hours === 152 && t.absReg === 1 && t.total === 160, JSON.stringify(t));
      const s = E.officialTotals(P, M, withDay(base, 16, a), 8); ok(a + ' в събота — не променя нормата', s.absReg === 0 && s.total === 160);
    });
    const m = E.officialTotals(P, M, withDay(base, D, 'Майч'), 8); ok('Майч — не се брои във „вкл. отсъствия“, както досега', m.absReg === 0 && m.total === 152);
  }
  const h = await filed();
  const p0 = pres(h, 'Ана')[0], sig0 = {};
  ok('подаден: 160 / 160, разлика 0', p0.hours === 160 && p0.realDiff === 0 && !h.w.grExportModel().blocking.length);
  for (const a of ['О', 'Д', 'А', 'С']) {
    h.S.changes = [ch('a', D, a)]; await h.load();
    const p = pres(h, 'Ана')[0], r = people(h)[0];
    ok(a + ' от „Промени“: присъствена 152 ч., общо 160, реално − норма 0', p.hours === 152 && p.total === 160 && p.realDiff === 0 && p[a] === 1, [p.hours, p.total, p.realDiff].join());
    sig0[a] = [r['Норма (ч.)'], r['Отработени (ч.)'], r['Вътрешна цел (ч.)']].join('/');
  }
  ok('отчетът по хора: Д / А / С — същите норма, отработени и вътрешна цел като О', ['Д', 'А', 'С'].every(a => sig0[a] === sig0['О']), JSON.stringify(sig0));
  {
    const sig = a => E.presence(SETUP, YM, h.S.snapshot.rows, [ch('a', D, a)], 0).rows[0].intDiff;
    ok('вътрешната цел („Днес“): О я намалява, Д / А / С — не, както досега', ['Д', 'А', 'С'].every(a => sig(a) === sig('О') - 8), ['О', 'Д', 'А', 'С'].map(sig).join());
  }
  {
    // „Днес“ (norm_ctx) праща реда без norm_internal — сигналът пак не се мени от Д / А / С; „К“ — пълната смяна (10,5), както дотогава.
    const day = h.S.snapshot.rows.map(r => ({ staff_id: r.staff_id, hours_per_day: r.hours_per_day, codes: r.codes, norm: r.norm }));
    const s = (rows, a) => E.changeSignals(SETUP, YM, rows, a ? [ch('a', D, a)] : []).a.diff, full = h.S.snapshot.rows, z = s(full);
    ok('сигналът в „Днес“ (без вътрешна цел в реда): О 0; Д / А / С −8; К +2,5', [0, -8, -8, -8, 2.5].join() === ['О', 'Д', 'А', 'С', 'К'].map(a => s(day, a)).join(), ['О', 'Д', 'А', 'С', 'К'].map(a => s(day, a)).join());
    ok('…„Промяна“ (с вътрешна цел): О 0, Д / А / С −8, К +2,5 спрямо плана', [0, -8, -8, -8, 2.5].join() === ['О', 'Д', 'А', 'С', 'К'].map(a => s(full, a) - z).join(), ['О', 'Д', 'А', 'С', 'К'].map(a => s(full, a) - z).join());
  }
  h.S.changes = [];

  section('1б. Отсъствие, сложено от ТРЗ, намалява нормата');
  for (const a of ['О', 'Б', 'Н', 'Д', 'А', 'С']) {
    h.S.fixes = [fix('a', D, a)]; await h.load();
    const x = xl(h, 'Ана')[0], c = calc(h, 'a');
    ok(a + ': Excel 152 ч., без „извън нормата“, файлът не спира; екранът 152 / 152', x.hours === 152 && x.total === 160 && !x.off && !h.w.grExportModel().blocking.length && c.official === 152 && c.target === 152 && c.diff === 0, [x.hours, x.total, x.off, c.official, c.target].join());
  }
  h.S.fixes = [fix('a', D, '')]; await h.load();
  ok('почивка от ТРЗ — нормата остава 160', calc(h, 'a').target === 160 && calc(h, 'a').diff === -8, calc(h, 'a').target + '');
  h.S.fixes = []; await h.load();
  ok('без поправка — пак 160 / 160', calc(h, 'a').target === 160 && calc(h, 'a').diff === 0);
  {
    const codes = calc(h, 'a').codes, t = (w, n, x) => E.fixTarget(P, M, withDay(codes, x || D, w), withDay(codes, x || D, n), 8, 152);
    ok('О по график → работа от ТРЗ: целта се връща (160); О → Б: същата; Майч → почивка: същата; събота: същата', t('О', 'Д1/З') === 160 && t('О', 'Б') === 152 && t('Майч', '') === 152 && t('', 'О', 16) === 152);
  }

  section('2. Командировка');
  ok('„К“: делник Д1/З, неделя Д6/3; 4 ч. — Д5/1, вторият договор — Д5/2', E.officialCode(P, 'К', 3, 8, '2027-01-13') === 'Д1/З' && E.officialCode(P, 'К', 7, 8, '2027-01-17') === 'Д6/3' &&
    E.officialCode(P, 'К', 3, 4, '2027-01-13') === 'Д5/1' && E.officialCode(P, 'К', 3, 4, '2027-01-13', 2) === 'Д5/2');
  {
    const PL = E.prepare(ET.setups['2026-10']); ok('лятото — Д1/Л', E.officialCode(PL, 'К', 3, 8, '2026-10-14') === 'Д1/Л');
    const DC = Object.keys(P.codes).filter(k => /^А/.test(k))[0];
    if (DC) { const PH = E.prepare(Object.assign({}, SETUP, { day_codes: [{ day: '2027-01-13', code: DC }] })); ok('празнична смяна на датата — ' + DC, E.officialCode(PH, 'К', 3, 8, '2027-01-13') === DC); }
    const L = LET().map((l, i) => i === D - 1 ? 'К' : l && i > 20 ? 'ЛД' : l), x = E.computeRow(P, M, { hours_per_day: 8 }, L, {});
    ok('изравняването не пипа деня с „К“ — точно Д1/З', x.codes[D - 1] === 'Д1/З' && x.removed.indexOf(D) < 0, x.codes[D - 1] + ' ' + x.removed);
    const L2 = LET(); [2, 9, 16].forEach(d => { L2[d - 1] = 'П'; }); L2[D - 1] = 'К';
    const x2 = E.computeRow(P, M, { hours_per_day: 8 }, L2, {}); ok('…и при махане на излишни смени (3 съботи)', x2.codes[D - 1] === 'Д1/З' && x2.removed.length > 0, JSON.stringify(x2.removed));
    const L3 = LET(); L3[15] = 'К'; const x3 = E.computeRow(P, M, { hours_per_day: 8 }, L3, {});
    ok('„К“ в събота (21-ва смяна): маха се друг ден, не командировката', x3.codes[15] === 'Д1/З' && x3.removed.length === 1 && x3.official === 160, x3.codes[15] + ' ' + JSON.stringify(x3.removed) + ' ' + x3.official);
    ok('вътрешните часове на „К“ — без промяна (11)', E.internalHours(P, 'К', 8, 3) === 11);
  }
  const k = await filed(S => { S.letters.a = withDay(LET(), D, 'К'); S.letters.p1 = withDay(LET(), D, 'К'); S.letters.p2 = LET().map((l, i) => i === D - 1 ? 'К' : l && 'В'); });
  {
    const x = xl(k, 'Ана')[0], p = pres(k, 'Ана')[0], c = calc(k, 'a'), r = people(k);
    ok('по план: снимката е с Д1/З', k.S.snapshot.rows[0].codes[D - 1] === 'Д1/З' && k.S.snapshot.rows.every(q => q.codes.indexOf('К') < 0));
    ok('Excel за ТРЗ: Д1/З, 160 ч., без бележка „командировка“', x.codes[D - 1] === 'Д1/З' && x.hours === 160 && !(x.cell[D] || {}).note);
    const ws = k.w.grBuildTrzWorkbook(k.w.grExportModel(), ExcelJS).worksheets[0]; let bad = 0; ws.eachRow((q, n) => { if (n > 11) q.eachCell(cc => { if (cc.value === 'К' && cc.col > 3) bad++; if (cc.value && cc.value.formula && /"К"/.test(cc.value.formula)) bad++; }); });
    ok('…в самия файл няма „К“ в дните и формулите', bad === 0, bad + '');
    ok('присъствената: 8 ч. на 13-и, 160', p.cells[D - 1].v === 8 && p.hours === 160 && c.official === 160 && c.diff === 0);
    const cell = k.doc.getElementById('gr-row-a').querySelectorAll('td.gr-c')[D - 1];
    ok('официалният екран: Д1/З, без „К“', /Д1\/З/.test(cell.textContent) && !/К/.test(cell.textContent), cell.textContent);
    k.w.localStorage.setItem('gr-official', '0'); k.w.grOfficial = null; await k.load();
    ok('работният: „К“ стои', /К/.test(k.doc.getElementById('gr-row-a').querySelectorAll('td.gr-c')[D - 1].textContent));
    k.w.localStorage.setItem('gr-official', '1'); k.w.grOfficial = null; await k.load();
    ok('отчетът по хора: К — 1 ден, 8 ч.', r[0]['К дни'] === 1 && r[0]['К ч.'] === 8, JSON.stringify([r[0]['К дни'], r[0]['К ч.']]));
    const v = r.filter(q => q['Три имена'] === 'Вера'); ok('два договора: Д5/1 и Д5/2; К — по 1 ден, 4 ч.', xl(k, 'Вера').map(q => q.codes[D - 1]).join() === 'Д5/1,Д5/2' && v.every(q => q['К дни'] === 1 && q['К ч.'] === 4), xl(k, 'Вера').map(q => q.codes[D - 1]).join() + ' ' + v.map(q => q['К дни'] + '/' + q['К ч.']).join());
    k.S.fixes = [fix('a', D, 'О')]; await k.load();
    ok('поправка на ТРЗ с отпуск → в отчета вече не е К', !people(k)[0]['К дни'], String(people(k)[0]['К дни'])); k.S.fixes = []; await k.load();
  }
  const snapD = id => h.S.snapshot.rows.filter(r => r.staff_id === id)[0].codes[D - 1];   // „П“ се дели на Д1/З и Д3/З в обекта
  h.S.changes = [ch('a', D, 'К', { planned_code: snapD('a') }), ch('b', D, 'К', { planned_code: snapD('b') }), ch('b', 16, 'К', { planned_letter: '', planned_code: '' }), ch('p2', D, 'К', { planned_letter: 'В', planned_code: 'Д5/2' })]; await h.load();
  {
    const p = pres(h, 'Ана')[0], r = people(h), l = h.w.grPrintChangesList();
    ok('промяна „К“: присъствената — 8 ч., код Д1/З, 160', p.cells[D - 1].v === 8 && p.cells[D - 1].code === 'Д1/З' && p.hours === 160);
    ok('…вторият договор — Д5/2', pres(h, 'Вера')[1].cells[D - 1].code === 'Д5/2');
    ok('отчетът: К 1 ден и обектът Шумен', r[0]['К дни'] === 1 && /Шумен/.test(JSON.stringify(r[0])), JSON.stringify(r[0]));
    ok('(данни) по план на 13-и единият е на Д1/З, другият — на Д3/З', [snapD('a'), snapD('b')].sort().join() === 'Д1/З,Д3/З', [snapD('a'), snapD('b')].join());
    const rows = l.map(i => i.c.staff_id + i.days.join() + i.trip).sort().join(' '), moved = snapD('a') === 'Д1/З' ? 'b' : 'a';
    ok('„Промени за подпис“: само където кодът се мени (Д3/З → Д1/З; почивка → Д1/З); същият код — няма ред', rows === [moved + '13Д1/З', 'b16Д1/З'].sort().join(' '), rows);
    h.w.grPrintChanges(); await ticks(2);
    const t = Array.from(h.doc.querySelectorAll('#mod-print td')).map(q => q.textContent);
    ok('…в печата: „Д1/З“, никъде „К“ и „Шумен“', t.indexOf('Д1/З') >= 0 && t.indexOf('К') < 0 && !t.some(q => /Шумен/.test(q)), t.join('|').slice(0, 300));
  }
  ok('ТРЗ не може да сложи „К“ като поправка', h.w.grFixCodes(SETUP, 8, false, '2027-01-13').indexOf('К') < 0 && h.w.grFixCodes(SETUP, 8, false, '2027-01-13').indexOf('Д1/З') >= 0);

  section('3. Линкът от писмата');
  const URL0 = 'https://example.org/', LINK = URL0 + '?gr=' + encodeURIComponent(STORE) + '&gm=2027-02';
  const open = async (kind, o) => { const g = env(kind, o); g.w.startApp(); await ticks(14); return g; };
  const at = g => { const l = g.S.calls.filter(c => c.action === 'load_month').pop(); return [g.w.grView, g.w.grStore, g.w.grMonth, l && l.store, l && String(l.month).slice(0, 7), g.w.location.search].join('|'); };
  const WANT = 'grid|' + STORE + '|2027-02|' + STORE + '|2027-02|';
  const vis = (g, id) => { const e = g.doc.getElementById(id); return !!e && e.style.display !== 'none' && e.innerHTML !== ''; };
  for (const [n, kind, role] of [['admin', 'admin', 'admin'], ['регионален', 'regional', 'logistics'], ['ТРЗ (роля в портала)', 'trz', 'trz'], ['ТРЗ (admin)', 'trz', 'admin'], ['обект', 'manager', 'manager']]) {
    const g = await open(kind, { role, url: LINK, stores: kind === 'manager' ? [STORE] : ['Шумен', STORE] });
    ok(n + ': графикът на обекта и месеца, параметърът е махнат', at(g) === WANT, at(g));
  }
  {
    const g = await open('admin', { url: LINK, pin: true });
    ok('със заключен ПИН: формата, линкът чака', !!g.doc.getElementById('gr-pin-mod') && /gm=2027-02/.test(g.w.location.search));
    g.doc.getElementById('gr-pin-mod-1').value = '1234'; await g.w.grPinSubmit('mod'); await ticks(14);
    ok('…след ПИН-а — графикът на обекта и месеца', at(g) === WANT, at(g));
  }
  {
    const g = await open('regional', { url: URL0 + '?gm=2027-02' });
    ok('писмо за няколко обекта (?gm=) → „🏬 Обекти“ за месеца', g.w.grView === 'overview' && g.w.grMonth === '2027-02' && g.S.calls.some(c => c.action === 'overview' && String(c.month).indexOf('2027-02') === 0) && !g.w.location.search, at(g));
  }
  {
    const no = await open('manager', { url: LINK, access: false }), plain = await open('manager', { access: false, url: URL0 });
    const act = g => Array.from(g.doc.querySelectorAll('[id^="mod-"]')).filter(e => e.style.display && e.style.display !== 'none').map(e => e.id).join();
    ok('без достъп до графика → същият начален таб като без линка', !no.S.calls.length && act(no) === act(plain) && !no.w.location.search, act(no) + ' / ' + act(plain));
    const other = await open('manager', { url: URL0 + '?gr=' + encodeURIComponent('Шумен') + '&gm=2027-02' });
    ok('чужд обект → не се отваря', !other.S.calls.some(c => c.action === 'load_month') && !other.w.location.search, at(other));
    const bad = await open('admin', { url: URL0 + '?gr=' + encodeURIComponent(STORE) + '&gm=2027-13' });
    ok('грешен месец → както досега', !bad.S.calls.some(c => c.action === 'load_month'));
  }
  {
    const shown = [], g = env('admin', { url: URL0 + '?store=' + encodeURIComponent(STORE) }), sm = g.w.showModule;
    g.w.showModule = function (m) { shown.push(m); return sm.apply(this, arguments); };
    g.w.startApp(); await ticks(14);
    ok('?store= → пак „Днес“, графикът не се отваря', shown.join() === 'today' && /store=/.test(g.w.location.search), shown.join());
  }
  {
    const g = env('admin', { url: LINK + '&store=' + encodeURIComponent(STORE) }), shown = [], sm = g.w.showModule;
    g.w.showModule = function (m) { shown.push(m); return sm.apply(this, arguments); };
    g.w.startApp(); await ticks(14);
    ok('и двата параметъра → предимство има ?store=', shown.join() === 'today', shown.join());
  }
  report();
})().catch(e => { console.error(e); process.exit(1); });
