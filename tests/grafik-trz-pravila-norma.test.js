/* Официалният график — нормата по ТРЗ (Ваня, 23.12.2026, потвърдено от Тенчо; сесия grafik-trz-pravila-norma, част А):
   до 3 ч. ПОД нормата се приема; НАД нея — никога. Над нормата с по-малко от цял ден → дълъг ден (Д5/З, Д4/З, Д4/Л) става втора
   8-часова смяна, после неделята Д6/1 ↔ Д6/2 (E.swapLong), вместо да се маха цял ден. Работният график — без промяна.
   Подаден месец без trz_rules в снимката — както беше.
   node tests/grafik-trz-pravila-norma.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const E = require(path.join(ROOT, 'grafik-engine.js'));
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));
const clone = o => JSON.parse(JSON.stringify(o));

/* Януари 2027 (Зима 1): 1 — петък, празник; 2 — събота; 3 — неделя; 20 работни дни, норма 160. */
const YM = '2027-01', M = E.monthInfo(YM, []);
const codes = ET.setups['2026-11'].codes.concat([{ code: 'Майч', hours: null, kind: 'absence', legend: 'МАЙЧИНСТВО', start_time: null, end_time: null }]);
const lm = ET.setups['2026-11'].letter_map.map(l => l.letter === 'ЗД' && l.day_kind === 'З1' && !l.hours_per_day ? Object.assign({}, l, { code: 'Д5/З', internal_hours: 10.5 }) : l);
// Правилата отпреди 30.12.2026 — по тях се отваря подаден преди това месец (E.filedRules); новите — в grafik-pravila-trz.test.js.
const SETUP = E.filedRules(Object.assign({}, clone(ET.setups['2026-11']), { season: 'З1', codes, letter_map: lm, extra_days: [], day_codes: [], hours_codes: [], missing: [], sectors: [],
  company: { name: 'Д', eik: '1', addr: 'а' }, store: { blank_name: 'Б' }, approver: 'У' }), []);
const P = E.prepare(SETUP), S8 = { id: 'x', hours_per_day: 8 };
const put = map => { const a = new Array(31).fill(''); Object.keys(map).forEach(d => { a[d - 1] = map[d]; }); return a; };
const LONG = [2, 8, 9, 12, 14, 15, 18, 21, 22, 23, 26, 29, 30];
const base = extra => { const o = {}; LONG.forEach(d => { o[d] = 'ЗД'; }); return put(Object.assign(o, { 5: 'М', 19: 'М' }, extra || {})); };
const row = (L, lk, st, opts, p, m) => E.computeRow(p || P, m || M, st || S8, L, lk || {}, null, null, opts);
const sh = r => JSON.stringify([r.official, r.target, r.diff, r.under_tol, r.reachable, r.removed, r.changed.map(c => c.day + ':' + c.from + '>' + c.to)]);
const ch = r => r.changed.map(c => c.day + ':' + c.from + '>' + c.to).join();
const WD = M.dates.map((_, i) => i + 1).filter(d => E.isRegularDay(M, d - 1));
const lockN = list => { const o = {}; let k = 0; list.forEach(([n, c]) => { for (let j = 0; j < n; j++) o[WD[k++]] = c; }); return o; };

/* ── Порталът ── */
const MGR = { id: 'u-mgr', email: 'mgr.k@temax.bg', display_name: 'Управител', role: 'manager', store_name: 'Кърджали' };
const mk = (id, n, i, more) => Object.assign({ id, store_name: 'Кърджали', short_name: n.toUpperCase(), full_name: n + ' Тест', contract_title: 'продавач', hours_per_day: 8, sort_order: i, left_on: null }, more || {});
const STAFF = [mk('s1', 'Дълга', 1), mk('s2', 'Козлодуй', 2), mk('s3', 'Лишна', 3)];
const KOZ = put(Object.fromEntries([4, 5, 6, 7, 11, 12, 14, 18, 19, 20, 25, 26, 30].map(d => [d, 'ЗД']).concat([8, 22, 29].map(d => [d, 'П']))));
const LET = { s1: base({ 3: 'П' }), s2: KOZ, s3: put({}) }, LOCK = { s1: {}, s2: {}, s3: lockN([[18, 'Д3'], [1, 'Д5/З'], [1, 'Д8']]) };
async function env() {
  const S = { status: 'draft', snapshot: null, fixes: [], changes: [] };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: MGR, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  h.w.localStorage.setItem('gr-grid-group', 'flat');
  const orig = h.w.fetch;
  const handle = b => {
    if (b.action === 'me') return { ok: true, kind: 'manager', can_admin: false, name: 'У', email: MGR.email, unlocked: true, stores: [{ name: 'Кърджали', can_edit: true, in_scope: true }] };
    if (b.action === 'load_month') return { ok: true, store: b.store, month: b.month + '-01', can_edit: S.status === 'draft', can_reopen: false, status: S.status,
      month_row: S.status === 'draft' ? null : { id: 'm-1', store_name: b.store, month: b.month + '-01', status: S.status, snapshot: clone(S.snapshot) },
      staff: clone(STAFF), rows: STAFF.map(s => ({ staff_id: s.id, letters: LET[s.id].slice(), locked: Object.assign({}, LOCK[s.id]) })), prev_month: null, setup: clone(SETUP), fixes: clone(S.fixes), fix_names: {}, can_fix: false };
    if (b.action === 'changes_list') return { ok: true, rows: clone(S.changes), names: {}, trip_stores: [] };
    return { ok: true };
  };
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const r = handle(JSON.parse(init.body));
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(r) });
  };
  h.w.grMonth = YM; h.S = S;
  await guard('loadGrafik()', () => h.w.loadGrafik()); await ticks(6);
  h.reload = async () => { await h.w.grLoadMonth(); await ticks(6); if (h.S.status !== 'draft') { await h.w.grChLoad(); await ticks(3); } };
  h.view = off => { h.w.grOfficial = off; h.w.grRecalc(); h.w.grRender(); };
  h.x = id => h.w.grCalc.rows.filter(r => r.staff.id === id)[0];
  h.cell = (id, d) => h.doc.getElementById('gr-row-' + id).querySelector('[data-d="' + (d - 1) + '"]');
  return h;
}

(async () => {
  section('А1. Над нормата с по-малко от цял ден — дълъг ден → втората смяна');
  const r = row(base({ 3: 'П' }));
  ok('160,5 (13 × Д5/З + 2 × Д1/З + Д6/2) → 159: един Д5/З → Д3/З и неделята Д6/2 → Д6/1 (+1), нищо махнато', E.officialTotals(P, M, r.before, 8).hours === 160.5 && r.official === 159 && r.under_tol === 1 && r.reachable && !r.removed.length && r.changed.length === 2, sh(r));
  ok('…кой ден: седмицата с най-много дълги дни (18–24), най-късният — 23.01', ch(r) === '3:Д6/2>Д6/1,23:Д5/З>Д3/З', ch(r));
  ok('работните буквите, вътрешните часове — без промяна', r.internal === row(base({ 3: 'П' }), null, null, { oldTrz: true }).internal);
  const K33 = ',ЗД,ЗД,,,ЗД,ЗД,,,ЗД,ЗД,,,ЗД,ЗД,,,ЗД,ЗД,,,ЗД,ЗД,,,ЗД,ЗД,,,ЗД,ЗД'.split(','), rx = row(K33);   // ред от Кърджали 01.2027 — 163,5
  ok('163,5: точно 160 е възможно без махане → 160 (бие 158,5); дългият ден пак е втора смяна (Д3/З, не Д1/З)', E.officialTotals(P, M, rx.before, 8).hours === 163.5 && rx.diff === 0 && !rx.removed.length && ch(rx).indexOf('Д5/З>Д3/З') >= 0 && ch(rx).indexOf('Д1/З') < 0, sh(rx));
  const Pm = E.prepare(Object.assign({}, SETUP, { letter_map: ET.setups['2026-11'].letter_map }));   // ЗД = Д4/З — има междинна стъпка (−0,5)
  const rm = row(put(Object.assign(Object.fromEntries(WD.slice(0, 14).map(d => [d, 'ЛД'])), { [WD[14]]: 'П', [WD[15]]: 'П' })), null, null, null, Pm);
  ok('163 с междинната Д4/З: точно 160 с обикновените ходове; сваленият до 8 ч. ден е Д3/З, не Д1/З', E.officialTotals(Pm, M, rm.before, 8).hours === 163 && rm.official === 160 && !rm.removed.length && /Д5\/З>Д3\/З/.test(ch(rm)) && /Д5\/З>Д4\/З/.test(ch(rm)) && ch(rm).indexOf('>Д1/З') < 0, sh(rm));
  const r161 = row(put(Object.fromEntries(WD.slice(0, 14).map(d => [d, 'ЗД']))), { [WD[14]]: 'Д1/З', [WD[15]]: 'Д8' });
  ok('161 → ≤ 160 и ≥ 157, без махнат ден', E.officialTotals(P, M, r161.before, 8).hours === 161 && r161.official <= 160 && r161.official >= 157 && !r161.removed.length && r161.reachable, sh(r161));
  const tie = row(put({ 4: 'ЗД', 5: 'ЗД', 11: 'ЗД', 12: 'ЗД' }), lockN([[0, '']]), Object.assign({}, S8, { hired_on: '2027-01-25' }));
  ok('смяна извън периода на работа — без новата стъпка (нито Д3/З, нито махнат ден), само обикновените ходове, както досега', !tie.removed.length && tie.codes.indexOf('Д3/З') < 0, sh(tie));
  const eq2 = E.swapLong(P, M, put({ 4: 'Д5/З', 5: 'Д5/З', 11: 'Д5/З', 12: 'Д5/З' }), {}, 1);
  ok('при равен брой — последната седмица, най-късният ден (12.01)', JSON.stringify(eq2) === '[[12,"Д3/З"]]', JSON.stringify(eq2));
  const eq3 = E.swapLong(P, M, put({ 4: 'Д5/З', 5: 'Д5/З', 6: 'Д5/З', 11: 'Д5/З', 12: 'Д5/З' }), {}, 1);
  ok('седмицата с повече дълги дни бие по-късната (6.01)', JSON.stringify(eq3) === '[[6,"Д3/З"]]', JSON.stringify(eq3));
  ok('🔒 дълъг ден не се пипа', JSON.stringify(E.swapLong(P, M, put({ 11: 'Д5/З', 12: 'Д5/З' }), { 12: 'Д5/З' }, 1)) === '[[11,"Д3/З"]]');
  ok('неделята (Д6/1) не става Д3/З — само Д6/2, от последната назад', JSON.stringify(E.swapLong(P, M, put({ 3: 'Д6/1', 10: 'Д6/1' }), {}, 1)) === '[[10,"Д6/2"]]');
  const late = clone(SETUP); late.codes.forEach(c => { if (c.code === 'Д3/З') c.end_time = '21:00:00'; });
  const rl = E.swapLong(E.prepare(late), M, put({ 21: 'Д5/З', 22: 'Д5/З', 23: 'Д5/З', 24: 'Д6/2', 30: 'Д5/З' }), { 24: 'Д6/2' }, 1);
  ok('12 ч. почивка: втората смяна свършва късно → не пред ранна смяна, а на 30.01 (после почивка)', JSON.stringify(rl) === '[[30,"Д3/З"]]', JSON.stringify(rl));
  [['З2', 'Д4/З', 'Д2/З'], ['Л', 'Д4/Л', 'Д2/Л']].forEach(([se, from, to]) => {
    const q = E.swapLong(E.prepare(Object.assign({}, SETUP, { season: se })), M, put({ 12: from }), {}, 1);
    ok(se + ': ' + from + ' → ' + to, JSON.stringify(q) === '[[12,"' + to + '"]]', JSON.stringify(q));
  });
  const dcS = Object.assign({}, clone(ET.setups['2026-11']), { season: 'З1', letter_map: lm, extra_days: [], day_codes: [{ day: '2026-12-24', code: 'А1' }], codes: codes.filter(c => c.code !== 'А1').concat([{ code: 'А1', hours: 11, kind: 'work', start_time: '08:00', end_time: '20:00' }]) });
  const M12 = E.monthInfo('2026-12', []);
  ok('празничната А1 не се пипа (правило 1)', JSON.stringify(E.swapLong(E.prepare(dcS), M12, put({ 22: 'Д5/З', 24: 'А1' }), {}, 1)) === '[[22,"Д3/З"]]');
  const day = row(put(Object.assign(Object.fromEntries(WD.map(d => [d, 'П'])), { 30: 'П' })));
  ok('над нормата с цял ден (168) — маха се ден, точно 160 (както досега)', day.removed.length === 1 && day.official === 160 && day.diff === 0, sh(day));

  section('А2. Прагът под нормата — 3 ч.');
  const r157 = row(put({}), Object.assign(lockN([[18, 'Д3'], [1, 'Д9']]), { 3: 'Д6/1' }));
  ok('157 → приема се (−3)', r157.official === 157 && r157.reachable && r157.under_tol === 3 && E.rowNormOk(r157), sh(r157));
  const r1565 = row(put({}), lockN([[17, 'Д3'], [1, 'Д5/З'], [1, 'Д9'], [1, 'Д8']]));
  ok('156,5 → спира (−3,5)', r1565.official === 156.5 && !r1565.reachable && r1565.under_tol === 0 && !E.rowNormOk(r1565), sh(r1565));
  const r1605 = row(put({}), lockN([[18, 'Д3'], [1, 'Д5/З'], [1, 'Д8']]));
  ok('160,5, всичко 🔒 → спира (над нормата — никога, и 0,5)', r1605.official === 160.5 && !r1605.reachable && !E.rowNormOk(r1605), sh(r1605));
  const hts = fs.readFileSync(path.join(ROOT, 'supabase', 'functions', 'grafik-api', 'handler.ts'), 'utf8');
  ok('сървърът (grafik-api) е със същия праг', E.TOL_UNDER === 3 && new RegExp('NORM_TOL_UNDER = ' + E.TOL_UNDER + ';').test(hts) && /d >= -NORM_TOL_UNDER/.test(hts));

  section('А3. Неделята: Д6/1 ↔ Д6/2 / Д6/3 = ±1 ч.');
  const wdn = n => Object.fromEntries(WD.slice(0, n).map(d => [d, 'П'])), hrs = c => E.officialTotals(P, M, c, 8).hours, j = JSON.stringify;
  {
    const a = row(put(Object.assign(wdn(19), { 31: 'ЗД' })));
    ok('161 с неделя Д6/1 → Д6/2, точно 160, нищо махнато', hrs(a.before) === 161 && a.official === 160 && a.diff === 0 && !a.removed.length && j(a.changed) === j([{ day: 31, from: 'Д6/1', to: 'Д6/2' }]), j([a.official, a.changed]));
    const b = row(put(Object.assign(wdn(18), { 24: 'ЗД', 31: 'ЗД' })));
    ok('162 с две недели Д6/1 → и двете, точно 160', hrs(b.before) === 162 && b.official === 160 && !b.removed.length && b.codes[23] === 'Д6/2' && b.codes[30] === 'Д6/2', j([b.official, b.changed]));
    const sw = (m, over, lk) => j(E.swapLong(P, M, put(m), lk || {}, over));
    ok('1 ч. над: неделята (точно) бие дългия ден (−1,5)', sw({ 12: 'Д5/З', 31: 'Д6/1' }, 1) === '[[31,"Д6/2"]]', sw({ 12: 'Д5/З', 31: 'Д6/1' }, 1));
    ok('0,5 над: дълъг ден → втора (−2) и неделя +1 → −1', sw({ 12: 'Д5/З', 31: 'Д6/2' }, 0.5) === '[[12,"Д3/З"],[31,"Д6/1"]]', sw({ 12: 'Д5/З', 31: 'Д6/2' }, 0.5));
    ok('…и Д6/3 → Д6/1', sw({ 12: 'Д5/З', 31: 'Д6/3' }, 0.5) === '[[12,"Д3/З"],[31,"Д6/1"]]');
    ok('3,5 над: дълъг ден + неделя −1 → точно', sw({ 12: 'Д5/З', 31: 'Д6/1' }, 3.5) === '[[12,"Д3/З"],[31,"Д6/2"]]', sw({ 12: 'Д5/З', 31: 'Д6/1' }, 3.5));
    const nr = { 12: 'Д5/З', 17: 'Д6/2', 24: 'Д6/1', 31: 'Д6/1' };
    ok('най-близкото до нормата, не първото: 1,5 над → дълъг ден и неделя +1 (0) бие двете недели (−0,5)', sw(nr, 1.5) === '[[12,"Д3/З"],[17,"Д6/1"]]', sw(nr, 1.5));
    ok('🔒 неделя не се пипа', sw({ 24: 'Д6/1', 31: 'Д6/1' }, 1, { 31: 'Д6/1' }) === '[[24,"Д6/2"]]');
    ok('без неделя и без дълъг ден — null (маха се ден)', sw({ 12: 'Д1/З' }, 1) === 'null');
    const o = row(put(Object.assign(wdn(19), { 31: 'ЗД' })), {}, { oldTrz: true });
    ok('подаден по старите правила — както досега (обикновеният ход)', o.official === 160 && !o.removed.length);
  }

  section('А4. Козлодуй 01.2027 — 160,5 / 160, без ходове за точно (Тенчо, 23.12.2026)');
  const KZ = KOZ;
  const kz0 = row(KZ, {}, null, { oldTrz: true }), kz = row(KZ);
  ok('старото правило — 160,5, спира „Подай“', hrs(kz0.before) === 160.5 && kz0.official === 160.5 && !kz0.reachable && !E.rowNormOk(kz0), sh(kz0));
  ok('сега — 158, един Д5/З → Д3/З, нищо махнато, приема се', kz.official === 158 && kz.reachable && E.rowNormOk(kz) && !kz.removed.length && kz.changed.length === 1 && /Д5\/З>Д3\/З/.test(ch(kz)), sh(kz));
  ok('работният — същите часове и цел', kz.intHours === kz0.intHours && kz.intTarget === kz0.intTarget && kz.internal === kz0.internal, kz.intHours);
  let bad = 0, seed = 11; const rnd = k => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % k; };
  const Ls = ['', '', 'П', 'В', 'ЗД', 'ЗД', 'О', 'Б', '9'];
  for (let i = 0; i < 300; i++) {
    const st = { id: 'q', hours_per_day: [8, 8, 4][i % 3] }, L = Array.from({ length: 31 }, () => Ls[rnd(Ls.length)]);
    const a = row(L, {}, st), b = row(L, {}, st, { oldTrz: true });
    if (['internal', 'intHours', 'intTarget', 'intDiff', 'target', 'norm'].some(k => a[k] !== b[k])) bad++;
    if (a.reachable && (a.official > a.target || a.official < a.target - 3)) bad++;
    if (a.official !== E.officialTotals(P, M, a.codes, st.hours_per_day).hours) bad++;
    if (b.reachable && !a.reachable) bad++;
  }
  ok('300 случайни реда: работният без промяна; приетите са в [норма − 3, норма]; нищо, което минаваше, не спира', bad === 0, bad);

  section('А5. Порталът: „Подай“, Excel за ТРЗ, снимката');
  const h = await env();
  h.view(true);
  const xl = () => { const m = h.w.grExportModel(); return nm => m.rows.filter(q => q.name.indexOf(nm) === 0)[0]; };
  ok('„Подай“ не спира за Козлодуй и Дълга; „Лишна“ (160,5, всичко 🔒) — спира', (() => { const t = h.w.grSubmitIssues(); return !t.some(q => /^(Козлодуй|Дълга)/.test(q)) && t.some(q => /^Лишна/.test(q)); })(), h.w.grSubmitIssues().join(' | '));
  ok('официален изглед: Дълга, 23.01 — Д3/З, 3.01 — Д6/1', h.cell('s1', 23).textContent === 'Д3/З' && h.cell('s1', 3).textContent === 'Д6/1', h.cell('s1', 23).textContent + ' ' + h.cell('s1', 3).textContent);
  h.view(false);
  ok('работен изглед: 23.01 — както е въведено', /ЗД/.test(h.cell('s1', 23).textContent), h.cell('s1', 23).textContent);
  h.view(true);
  ok('Excel моделът: Дълга 159, Козлодуй 158 — без „извън нормата“', xl()('Дълга').hours === 159 && !xl()('Дълга').off && xl()('Козлодуй').hours === 158 && !xl()('Козлодуй').off);
  const snap = clone(h.w.grSnapshot());
  ok('снимката: trz_rules на всеки ред, 158 и 159', snap.rows.every(q => q.trz_rules === true) && snap.rows[0].official === 159 && snap.rows[1].official === 158, j(snap.rows.map(q => q.official)));
  h.S.snapshot = snap; h.S.status = 'approved';
  await h.reload(); h.view(true);
  ok('подаденият показва същото като снимката', ['s1', 's2'].every((id, i) => h.x(id).codes.join() === snap.rows[i].codes.join() && h.x(id).official === snap.rows[i].official));

  section('А6. Подаден преди правилото (снимка без trz_rules) — без промяна');
  const o = clone(snap);
  o.rows.forEach((q, i) => { const x = row(LET[q.staff_id], LOCK[q.staff_id], STAFF[i], { oldTrz: true }); delete q.trz_rules; q.codes = x.codes.slice(); q.official = x.official; q.diff = x.diff; });
  h.S.snapshot = o;
  await h.reload(); h.view(true);
  ok('таблицата = снимката, нито един Д3/З', STAFF.every((s, i) => h.x(s.id).codes.join() === o.rows[i].codes.join()) && h.x('s1').codes.indexOf('Д3/З') < 0, h.x('s1').codes.join());
  h.S.status = 'draft';
  await h.reload(); h.view(true);
  ok('върнат за корекция → по новите правила', h.x('s1').official === 159 && h.x('s2').official === 158);
  report();
})();
