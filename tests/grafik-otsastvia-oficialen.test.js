/* Официалният график — отсъствията (ТРЗ, Ваня, 23.12.2026, потвърдено от Тенчо; сесия grafik-trz-pravila-norma, част Б):
   отсъствие (kind absence + „Майч“) стои само в официален работен ден; в празник, събота и неделя денят е почивка. „Майч“ се
   показва „М“, заглавието на зимните смени носи режима. Работният график — без промяна. Подаден месец без trz_days в снимката
   (и подаден само с trz_rules) — както беше; поправката на ТРЗ печели.
   node tests/grafik-otsastvia-oficialen.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const E = require(path.join(ROOT, 'grafik-engine.js'));
const ExcelJS = require(path.join(ROOT, 'node_modules', 'exceljs'));
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));
const clone = o => JSON.parse(JSON.stringify(o));

/* Януари 2027 (Зима 1): 1 — петък, празник; 2 — събота; 3 — неделя; 20 работни дни, норма 160. */
const YM = '2027-01', M = E.monthInfo(YM, []);
const codes = ET.setups['2026-11'].codes.concat([{ code: 'Майч', hours: null, kind: 'absence', legend: 'МАЙЧИНСТВО', start_time: null, end_time: null }]);
const lm = ET.setups['2026-11'].letter_map.map(l => l.letter === 'ЗД' && l.day_kind === 'З1' && !l.hours_per_day ? Object.assign({}, l, { code: 'Д5/З', internal_hours: 10.5 }) : l);
const SETUP = Object.assign({}, clone(ET.setups['2026-11']), { season: 'З1', codes, letter_map: lm, extra_days: [], day_codes: [], hours_codes: [], missing: [], sectors: [],
  company: { name: 'Д', eik: '1', addr: 'а' }, store: { blank_name: 'Б' }, approver: 'У' });
const P = E.prepare(SETUP), S8 = { id: 'x', hours_per_day: 8 };
const put = map => { const a = new Array(31).fill(''); Object.keys(map).forEach(d => { a[d - 1] = map[d]; }); return a; };
const LONG = [2, 8, 9, 12, 14, 15, 18, 21, 22, 23, 26, 29, 30];
const base = extra => { const o = {}; LONG.forEach(d => { o[d] = 'ЗД'; }); return put(Object.assign(o, { 5: 'М', 19: 'М' }, extra || {})); };
const row = (L, lk, st, opts, p, m) => E.computeRow(p || P, m || M, st || S8, L, lk || {}, null, null, opts);
const sh = r => JSON.stringify([r.official, r.target, r.diff, r.under_tol, r.reachable, r.removed, r.changed.map(c => c.day + ':' + c.from + '>' + c.to)]);
const ch = r => r.changed.map(c => c.day + ':' + c.from + '>' + c.to).join();
const WD = M.dates.map((_, i) => i + 1).filter(d => E.isRegularDay(M, d - 1));
const lockN = list => { const o = {}; let k = 0; list.forEach(([n, c]) => { for (let j = 0; j < n; j++) o[WD[k++]] = c; }); return o; };
const count = (a, c) => a.filter(x => x === c).length;

/* ── Порталът ── */
const MGR = { id: 'u-mgr', email: 'mgr.k@temax.bg', display_name: 'Управител', role: 'manager', store_name: 'Кърджали' };
const mk = (id, n, i, more) => Object.assign({ id, store_name: 'Кърджали', short_name: n.toUpperCase(), full_name: n + ' Тест', contract_title: 'продавач', hours_per_day: 8, sort_order: i, left_on: null }, more || {});
const STAFF = [mk('s1', 'Дълга', 1), mk('s2', 'Майка', 2, { maternity_from: '2026-10-01', maternity_to: null }), mk('s3', 'Болен', 3), mk('s4', 'Промяна', 4), mk('s5', 'Частична', 5, { maternity_from: '2026-10-01', maternity_to: '2027-01-08' })];
const wd = () => put(Object.fromEntries(WD.map(d => [d, 'П'])));
const L3 = (() => { const a = wd(); for (let d = 1; d <= 10; d++) a[d - 1] = 'Б'; return a; })();        // Б 1–10.01: празник, 2 съботи, 2 недели, 5 делника
const L4 = (() => { const a = wd(); a[15] = 'П'; a[17] = ''; a[18] = ''; a[0] = 'П'; return a; })();   // П на 1.01 (празник) и 16.01 (сб) вместо 18 и 19.01
const LET = { s1: base({ 3: 'П' }), s2: put({}), s3: L3, s4: L4, s5: put(Object.fromEntries(WD.filter(d => d > 8).map(d => [d, 'П']))) };
async function env() {
  const S = { status: 'draft', snapshot: null, fixes: [], changes: [] };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: MGR, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  h.w.localStorage.setItem('gr-grid-group', 'flat');
  const orig = h.w.fetch;
  const handle = b => {
    if (b.action === 'me') return { ok: true, kind: 'manager', can_admin: false, name: 'У', email: MGR.email, unlocked: true, stores: [{ name: 'Кърджали', can_edit: true, in_scope: true }] };
    if (b.action === 'load_month') return { ok: true, store: b.store, month: b.month + '-01', can_edit: S.status === 'draft', can_reopen: false, status: S.status,
      month_row: S.status === 'draft' ? null : { id: 'm-1', store_name: b.store, month: b.month + '-01', status: S.status, snapshot: clone(S.snapshot) },
      staff: clone(STAFF), rows: STAFF.map(s => ({ staff_id: s.id, letters: LET[s.id].slice(), locked: {} })), prev_month: null, setup: clone(SETUP), fixes: clone(S.fixes), fix_names: {}, can_fix: false };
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
const chg = (staff_id, day, actual, planned) => ({ id: staff_id + '-' + day, staff_id, day, actual, reason: 'БЛ 1', planned_letter: planned, planned_code: '' });
const fix = (staff_id, day, code) => ({ id: 'f' + staff_id + day, month_id: 'm-1', staff_id, day, code, prev_code: '', reason: 'проба', created_by: 'x', updated_by: 'x', created_at: '2026-12-23T08:00:00Z', updated_at: '2026-12-23T08:00:00Z' });

(async () => {
  section('Б1. Отсъствията в официалния — само в работни дни (двигателят)');
  const mat = row(put({}), {}, { id: 'm', hours_per_day: 8, maternity_from: '2026-10-01' });
  ok('майчинство цял месец: 20 клетки, не на 1.01, не в събота / неделя', count(mat.codes, 'Майч') === 20 && WD.every(d => mat.codes[d - 1] === 'Майч') && mat.codes[0] === '', mat.codes.join());
  ok('…норма, цел, вътрешна цел — 0', mat.target === 0 && mat.intTarget === 0 && mat.intDiff === 0 && mat.diff === 0, JSON.stringify([mat.target, mat.intTarget]));
  const old = { oldTrz: true };
  ok('старото правило — 21 (с 1.01)', count(row(put({}), {}, { id: 'm', hours_per_day: 8, maternity_from: '2026-10-01' }, old).codes, 'Майч') === 21);
  [['Б', 'Б'], ['О', 'О'], ['НО', 'Н']].forEach(([L, c]) => {
    const x = row(put(Object.fromEntries([1, 2, 3, 4, 5].map(d => [d, L]))));
    ok(L + ' 1–5.01: официално само 4 и 5.01; скритите — в absOff', x.codes.slice(0, 5).join('|') === '|||' + c + '|' + c && [1, 2, 3].every(d => x.absOff[d] === c), x.codes.slice(0, 5).join('|'));
  });
  let bad = 0, seed = 11; const rnd = k => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % k; };
  const Ls = ['', '', 'П', 'В', 'ЗД', 'О', 'Б', 'НО', '9'];
  for (let i = 0; i < 300; i++) {
    const st = { id: 'q', hours_per_day: [8, 8, 4][i % 3], maternity_from: i % 7 ? null : '2027-01-15' }, L = Array.from({ length: 31 }, () => Ls[rnd(Ls.length)]);
    const a = row(L, {}, st), b = row(L, {}, st, old);
    if (['internal', 'intHours', 'intTarget', 'intDiff', 'target', 'norm', 'noDays'].some(k => a[k] !== b[k])) bad++;
    if (a.official > a.target && a.reachable) bad++;
    if (a.codes.some((c, j) => E.isAbsCode(P, c) && E.absRest(M, j))) bad++;
  }
  ok('300 случайни реда: работните часове и целите — без промяна; никой приет над нормата; никое отсъствие в почивен ден', bad === 0, bad);

  section('Б2. Чернова: мрежата, телефонът, Excel, печатът');
  const h = await env();
  h.view(true);
  ok('официален изглед: 1.01 и събота / неделя на Болен — празни, без цвят „Б“; 4.01 — Б', [1, 2, 3, 9, 10].every(d => h.cell('s3', d).textContent === '') && h.cell('s3', 4).textContent === 'Б' && h.cell('s3', 2).getAttribute('style') !== h.cell('s3', 4).getAttribute('style') && /само в работния/.test(h.cell('s3', 2).title), h.cell('s3', 2).outerHTML.slice(0, 200));
  ok('официален изглед: Майка — 1.01 празна, 4.01 „М“', h.cell('s2', 1).textContent === '' && h.cell('s2', 4).textContent === 'М' && / · М\b|· М($| )/.test(h.cell('s2', 4).title + ' ') && !/Майч(?!ин| — само в работния)/.test(h.doc.getElementById('gr-row-s2').outerHTML), (h.doc.getElementById('gr-row-s2').outerHTML.match(/.{60}Майч(?!ин).{60}/) || [''])[0]);
  ok('официален изглед: Дълга, 23.01 — Д3/З', h.cell('s1', 23).textContent === 'Д3/З', h.cell('s1', 23).textContent);
  h.w.grMob = Object.assign(h.w.grMob || {}, { staff: 's3' });
  const mob = off => { h.view(off); const dv = h.doc.createElement('div'); dv.innerHTML = h.w.grMobPersonHtml(P, h.w.grCalc.month); return Array.from(dv.querySelectorAll('.gr-mob-day')).map(e => e.lastChild.textContent); };
  const mo = mob(true), mw = mob(false);
  ok('телефон, официален: 2.01 „почивка“, 4.01 — Б; работен: 2.01 — Б, без „няма код“', mo[1] === 'почивка' && mo[0] === 'почивка' && /Б/.test(mo[3]) && /^Б/.test(mw[1]) && !/няма код/.test(mo.concat(mw).join()), JSON.stringify([mo.slice(0, 4), mw.slice(0, 4)]));
  h.view(false);
  ok('работен изглед: Болен — Б и на 1, 2, 3.01; Частична — „Майч“ и на 1.01 (без промяна)', [1, 2, 3, 4].every(d => h.cell('s3', d).textContent === 'Б') && h.cell('s5', 1).textContent === 'Майч' && h.cell('s5', 2).textContent === '');
  ok('печатът на работния — същото', h.w.grWorkCellTxt(h.x('s2'), 0, {}) === 'Майч' && h.w.grWorkCellTxt(h.x('s3'), 1, {}) === 'Б');
  const xl = () => { const m = h.w.grExportModel(); return n => m.rows.filter(q => q.name.indexOf(n) === 0)[0]; };
  let g = xl();
  ok('Excel моделът: Болен — Б 5 дни (не 10), общо 160 ч.; Майка — 20 „М“', g('Болен').b === 5 && g('Болен').total === 160 && count(g('Майка').codes, 'М') === 20 && count(g('Майка').codes, 'Майч') === 0, JSON.stringify([g('Болен').b, g('Болен').total]));
  ok('Excel моделът: Дълга — 159, без „извън нормата“', g('Дълга').hours === 159 && !g('Дълга').off);
  await guard('grBuildTrzWorkbook', () => { const ws = h.w.grBuildTrzWorkbook(h.w.grExportModel(), ExcelJS).worksheets[0]; let n = 0; ws.eachRow(q => q.eachCell(c => { if (c.value === 'М') n++; })); ok('самият Excel: 25 клетки „М“ (Майка 20 + Частична 5)', n === 25, n); const f = []; ws.eachRow(q => q.eachCell(c => { if (c.formula && /COUNTIFS/.test(c.formula)) f.push(c.formula); })); ok('формулата за човекодните изключва „М“', f.length > 0 && f.every(t => t.indexOf('"<>М"') > 0 && t.indexOf('Майч') < 0), f[0]); });
  const leg = () => h.w.grExportModel().legend;
  ok('легендата: „М – МАЙЧИНСТВО“, без „Майч“', leg()[2].items.indexOf('М – МАЙЧИНСТВО') >= 0 && !leg()[2].items.some(t => /^Майч/.test(t)), leg()[2].items.join(' | '));
  ok('в ВТР няма друг код „М“', !codes.some(c => c.code === 'М') && !leg().some((q, i) => i < 2 && q.items.some(t => /^М /.test(t))));
  const WT = r => 'Работните смени при зимно работно време са (Зимен режим I – до 19:30, Зимен режим II – до 19:00; режимът на обекта за месеца по заповед: ' + r + '):';
  ok('заглавието на зимните смени: режимът на месеца — Зимен режим I', leg()[1].title === WT('Зимен режим I'), leg()[1].title);
  h.w.grData.setup.season = 'З2';
  ok('…при З2 — Зимен режим II', leg()[1].title === WT('Зимен режим II'), leg()[1].title);
  h.w.grData.setup.season = 'З1';
  h.w.grMob = Object.assign(h.w.grMob || {}, { staff: 's5' });
  const mm = [mob(true)[3], mob(false)[3]];
  ok('телефон, майчинство: официален „М майчинство“, работен „майчинство“', mm[0] === 'М майчинство' && mm[1] === 'майчинство', JSON.stringify(mm)); h.view(false);
  ok('сборът на месеца: Б — 5', h.w.grCalc.totals.b === 5, h.w.grCalc.totals.b);
  ok('„Подай“ не спира за Дълга, Болен и Майка', !h.w.grSubmitIssues().some(t => /^(Дълга|Болен|Майка)/.test(t)), h.w.grSubmitIssues().join(' | '));

  section('Б3. Подаден с новите правила: присъствена, „Промени за подпис“, отчетът по хора, поправка на ТРЗ');
  const snap = clone(h.w.grSnapshot()); snap.header = { company_name: 'Д', company_eik: '1', company_addr: 'а', store_blank_name: 'б', approver: 'у', compiled_by: 'У' };
  ok('снимката: trz_days на всеки ред, abs_off — скритите', snap.rows.every(q => q.trz_days === true) && snap.rows.filter(q => q.staff_id === 's3')[0].abs_off[2] === 'Б');
  h.S.snapshot = snap; h.S.status = 'approved';
  /* Промяна: Б на 1.01 (по план П — празник с код), 9–12.01 и 16–18.01; 16.01 (сб) е официално работен. */
  const C4 = [[1, 'П'], [9, ''], [10, ''], [11, 'П'], [12, 'П'], [16, 'П'], [17, '']].map(([d, L]) => chg('s4', d, 'Б', L));
  h.S.changes = C4;
  await h.reload(); h.view(true);
  ok('подаденият показва същото: Дълга 159 (Д3/З на 23.01, Д6/1 на 3.01), Майка — 20', h.x('s1').official === 159 && h.x('s1').codes[2] === 'Д6/1' && h.x('s1').codes[22] === 'Д3/З' && count(h.x('s2').codes, 'Майч') === 20);
  const shown = d => h.cell('s4', d).textContent;
  ok('официален изглед с „Промени“: 1.01 (празник), 9, 10, 17.01 — почивка; 11, 12 — Б; 16.01 (официално работна събота) — Б', ['', '', '', 'Б', 'Б', 'Б', ''].join() === [1, 9, 10, 11, 12, 16, 17].map(shown).join(), [1, 9, 10, 11, 12, 16, 17].map(shown).join());
  h.w.grMob.staff = 's4';
  const m4 = mob(true);
  ok('телефон: същото', /почивка/.test(m4[0]) && /почивка/.test(m4[8]) && m4[10] === 'Б' && m4[15] === 'Б', JSON.stringify(m4.slice(0, 17)));
  h.view(false);
  ok('работен изглед: Б във всичките седем дни', [1, 9, 10, 11, 12, 16, 17].every(d => shown(d) === 'Б'));
  h.view(true);
  const pres = id => h.w.grPresenceModel(0).p.rows.filter(q => q.staff_id === id)[0];
  let p4 = pres('s4');
  ok('присъствената: Б само на 11, 12 и 16.01 — брой 3; 1.01 — празно, не часове', p4['Б'] === 3 && p4.cells[0].v === '' && p4.cells[8].v === '' && p4.cells[15].v === 'Б', JSON.stringify([p4['Б'], p4.cells.map(c => c.v)]));
  ok('присъствената: Болен — Б 5, Майка — М 20', pres('s3')['Б'] === 5 && pres('s2')['М'] === 20, JSON.stringify([pres('s3')['Б'], pres('s2')['М']]));
  const days = h.w.grPrintChangesList().reduce((a, i) => a.concat(i.days), []).sort((a, b) => a - b).join();
  ok('„Промени за подпис“: 1.01 (празник със смяна), 11, 12, 16.01; без дните без код', days === '1,11,12,16', days);
  /* Решение 3 (Тенчо, 23.12.2026): празник с официален код + отсъствие → Excel за ТРЗ без часовете. */
  const x4 = () => h.w.grExportModel().rows.filter(q => q.name.indexOf('Промяна') === 0)[0], with4 = x4(), code1 = h.x('s4').codes[0];
  h.w.grChanges = C4.filter(c => c.day !== 1); const wo4 = x4(); h.w.grChanges = C4.slice();
  ok('Excel: 1.01 е празно, 8 ч. по-малко, без празнични часове; без тази промяна — кодът си е там', with4.codes[0] === '' && !!code1 && wo4.codes[0] === code1 && wo4.hours - with4.hours === 8 && wo4.holHours === 8 && with4.holHours === 0 && wo4.days - with4.days === 1, JSON.stringify([code1, with4.codes[0], wo4.codes[0], wo4.hours, with4.hours]));
  h.view(true); const offT = () => h.doc.querySelector('#gr-row-s4 .gr-off').textContent;
  h.w.grMob.staff = 's4'; const mobT = () => { const q = h.doc.createElement('div'); q.innerHTML = h.w.grMobPersonHtml(P, h.w.grCalc.month); return q.querySelector('#gr-mob-off').parentNode.textContent; };
  ok('мрежата и телефонът — същите часове като Excel, без „пр.“', offT() === String(with4.hours) && mobT() === 'Офиц.: ' + with4.hours, offT() + ' / ' + mobT() + ' / ' + with4.hours);
  h.w.grChanges = []; h.view(true); ok('…без промяната — с празничните часове', offT().indexOf(String(wo4.hours)) === 0 && /8/.test(offT().slice(3)) && /пр/.test(mobT()), offT() + ' / ' + mobT()); h.w.grChanges = C4.slice(); h.view(true);
  ok('…другите дни с Б (11, 12, 16.01) остават по графика, както досега', [11, 12, 16].every(d => with4.codes[d - 1] === wo4.codes[d - 1] && with4.codes[d - 1]));
  ok('…не спира файла и не е „извън нормата“; бележката казва деня и часовете', !with4.off && !h.w.grExportModel().blocking.length && /01\.01.*без 8 ч\./.test(with4.under) && /отсъствие „Б“/.test(with4.cell[1].note), JSON.stringify([with4.off, with4.under, h.w.grExportModel().blocking]));
  const ws4 = h.w.grBuildTrzWorkbook(h.w.grExportModel(), ExcelJS).worksheets[0]; let r4 = null; ws4.eachRow(q => { if (String(q.getCell(2).value || '').indexOf('Промяна') === 0) r4 = q; });
  const v4 = []; r4.eachCell({ includeEmpty: true }, c => v4.push(c.value)); ok('самият Excel: клетката на 1.01 е празна', v4[3] === null && v4[7] !== undefined, JSON.stringify(v4.slice(0, 8)));
  ok('присъствената и Excel — същите часове за деня', pres('s4').holHours === 0);
  h.w.grChanges = [chg('s4', 1, 'почивка', 'П')]; ok('размяна „почивка“ в празник — часовете в Excel остават', x4().codes[0] === code1);
  h.w.grChanges = [chg('s4', 1, 'О', 'П')]; ok('О в празник със смяна — също отпада, редът е в списъка', x4().codes[0] === '' && h.w.grPrintChangesList().length === 1);
  h.w.grChanges = C4.slice(); h.w.grChErr = true; ok('„Промени“ не са се заредили → файлът спира', h.w.grExportModel().blocking.some(t => /Промените не са заредени/.test(t))); h.w.grChErr = false;
  ok('списъкът „Промени“ казва „в официалния — почивка“ за 1.01 и „само в работния“ за 9.01', h.w.grChOffDay(C4[0]) === 'празник' && h.w.grChOffDay(C4[1]) === 'без код' && h.w.grChOffDay(C4[3]) === '');
  /* Гостът — от своята снимка и своите промени. */
  const gR = h.w.grOffGuestRows, gC = h.w.grOffGuestChanges, gG = h.w.grOffGuests, gr = Object.assign(clone(snap.rows.filter(q => q.staff_id === 's4')[0]), { staff_id: 'g1', full_name: 'Гост Тест' });
  h.w.grOffGuestRows = () => [gr]; h.w.grOffGuestChanges = () => [chg('g1', 1, 'Б', 'П')]; h.w.grOffGuests = () => [{ store: 'Враца', rows: [gr], changes: [chg('g1', 1, 'Б', 'П')], fixes: [] }];
  ok('гост: 1.01 без часове и редът е в „Промени за подпис“', h.w.grExportModel().rows.filter(q => q.name === 'Гост Тест')[0].codes[0] === '' && h.w.grPrintChangesList().some(i => i.c.staff_id === 'g1'));
  ok('…и в кутията на гостите — часовете от Excel', h.w.grGuestHrs(gr) === String(h.w.grExportModel().rows.filter(q => q.name === 'Гост Тест')[0].hours), h.w.grGuestHrs(gr));
  h.w.grOffGuestRows = gR; h.w.grOffGuestChanges = gC; h.w.grOffGuests = gG;
  const people = () => h.w.grPeopleModel({ month: YM + '-01', egn: {}, stores: [{ store: 'Кърджали', company: 'Д', status: 'approved', filed: true, setup: clone(SETUP), snapshot: { rows: clone(h.S.snapshot.rows) }, changes: clone(h.S.changes), fixes: clone(h.S.fixes) }] }, YM);
  const HD = h.w.GR_PEOPLE_HEAD, pc = (n, col) => people().rows.filter(q => q.join('|').indexOf(n) >= 0)[0][HD.findIndex(t => t.indexOf(col) === 0)];
  const cB = HD.filter(t => /^Б/.test(t) || /олни|олест/.test(t))[0], cM = HD.filter(t => /^Майч/.test(t))[0];
  ok('отчетът по хора: Болен 5, Промяна 3, Майка 20', pc('Болен', cB) === 5 && pc('Промяна', cB) === 3 && pc('Майка', cM) === 20, JSON.stringify([cB, pc('Болен', cB), pc('Промяна', cB), pc('Майка', cM)]));
  // Вътрешната цел: скритото „Б“ на 1.01 пак я намалява — сигналът в „Промени“ не се мести.
  const sn3 = snap.rows.filter(q => q.staff_id === 's3')[0], oldSnapRow = Object.assign({}, sn3, { trz_days: undefined, abs_off: undefined, codes: row(L3, {}, STAFF[2], old).codes });
  ok('сигналът по вътрешната цел (E.presence) за Болен е както преди', E.presence(SETUP, YM, [sn3], []).rows[0].intDiff === E.presence(SETUP, YM, [oldSnapRow], []).rows[0].intDiff,
    JSON.stringify([E.presence(SETUP, YM, [sn3], []).rows[0].intDiff, E.presence(SETUP, YM, [oldSnapRow], []).rows[0].intDiff]));
  ok('реални часове на 1.01 не местят сигнала (скритото Б пак намалява вътрешната цел)', (() => { const q = [chg('s3', 1, '8', 'Б')], a = E.presence(SETUP, YM, [sn3], q).rows[0], b = E.presence(SETUP, YM, [oldSnapRow], q).rows[0]; return a.intDiff === E.presence(SETUP, YM, [sn3], []).rows[0].intDiff && b.intDiff === a.intDiff; })());
  /* „Промени за подпис“: майчинството — „М (майчинство)“, сутрешната смяна — „М“. */
  h.S.changes = [chg('s4', 11, 'Майч', 'П'), chg('s4', 12, 'М', 'П')];
  await h.reload(); h.view(true);
  ok('официален изглед: промяна „Майч“ → „М“, и в подсказката', shown(11) === 'М' && /→ М \(/.test(h.cell('s4', 11).title), h.cell('s4', 11).title);
  h.w.grPrintChanges(); await ticks(3);
  const pt = Array.from(h.doc.querySelectorAll('#grc-tbl tbody tr')).map(t => t.children[4].textContent);
  ok('„Промени за подпис“: „М (майчинство)“ и смяната „М“ се различават', pt.join() === 'М (майчинство),М', pt.join());
  h.w.showModule('grafik'); await ticks(6); h.view(false);
  ok('работен изглед: промяната остава „Майч“', shown(11) === 'Майч', shown(11));
  h.S.changes = C4; await h.reload(); h.view(true);
  h.w.grData.setup.season = 'З2'; h.w.grData.month_row.snapshot.header.season = 'З1';
  ok('подаден: режимът в легендата е от снимката, не от настройката', leg()[1].title === WT('Зимен режим I'), leg()[1].title);
  h.S.fixes = [fix('s2', 1, 'Майч'), fix('s3', 2, 'Б'), fix('s1', 23, 'Д5/З')];
  await h.reload(); h.view(true);
  g = xl();
  ok('поправка на ТРЗ печели: Майч (показва се „М“) на 1.01, Б в събота, Д5/З на 23.01 — изглед, Excel, присъствена', h.cell('s2', 1).textContent.indexOf('М✎') === 0 && h.cell('s3', 2).textContent.indexOf('Б') === 0 && h.x('s1').codes[22] === 'Д5/З' &&
    g('Майка').codes[0] === 'М' && g('Болен').b === 6 && g('Дълга').hours === 161.5 && pres('s2')['М'] === 21 && pres('s3')['Б'] === 6, JSON.stringify([h.cell('s2', 1).textContent, g('Болен').b, g('Дълга').hours, pres('s2')['М']]));

  section('В. Подаден преди правилата (снимка без знаците) — без промяна');
  const o = clone(snap);
  o.rows.forEach(q => { const i = STAFF.findIndex(s => s.id === q.staff_id), x = row(LET[q.staff_id], {}, STAFF[i], old); delete q.trz_rules; delete q.trz_days; delete q.abs_off; q.codes = x.codes.slice(); q.official = x.official; q.diff = x.diff; });
  h.S.snapshot = o; h.S.fixes = [];
  await h.reload(); h.view(true);
  ok('таблицата = снимката: Майч 21, Б и в събота / неделя, нито един Д3/З', STAFF.every(s => h.x(s.id).codes.join() === o.rows.filter(q => q.staff_id === s.id)[0].codes.join()) && count(h.x('s2').codes, 'Майч') === 21 && h.cell('s3', 2).textContent === 'Б' && h.x('s1').codes.indexOf('Д3/З') < 0);
  p4 = pres('s4');
  ok('присъствената: Б 7 (и празникът, и уикендите) — както досега', p4['Б'] === 7 && pres('s3')['Б'] === 10 && pres('s2')['М'] === 21, JSON.stringify([p4['Б'], pres('s3')['Б'], pres('s2')['М']]));
  ok('Excel за стария месец — 1.01 си остава с часовете', !!xl()('Промяна').codes[0]);
  ok('„Промени за подпис“ — всичките седем', h.w.grPrintChangesList().reduce((a, i) => a + i.days.length, 0) === 7);
  /* Подаден между двата комита: нормата — по новото (trz_rules), отсъствията — както бяха (без trz_days). */
  o.rows.forEach(q => { const i = STAFF.findIndex(s => s.id === q.staff_id), x = row(LET[q.staff_id], {}, STAFF[i], { oldDays: true }); q.trz_rules = true; q.codes = x.codes.slice(); q.official = x.official; q.diff = x.diff; });
  await h.reload(); h.view(true);
  ok('подаден само с trz_rules: Д3/З на 23.01 е по снимката, Майч 21, Б в събота; присъствената Б 10', h.x('s1').codes[22] === 'Д3/З' && count(h.x('s2').codes, 'Майч') === 21 && h.cell('s3', 2).textContent === 'Б' && pres('s3')['Б'] === 10 && !!xl()('Промяна').codes[0] &&
    STAFF.every(s => h.x(s.id).codes.join() === o.rows.filter(q => q.staff_id === s.id)[0].codes.join()), JSON.stringify([h.x('s1').codes[22], count(h.x('s2').codes, 'Майч'), pres('s3')['Б']]));
  h.S.status = 'draft'; h.S.changes = [];
  await h.reload(); h.view(true);
  ok('върнат за корекция → по новите правила', h.x('s1').official === 159 && count(h.x('s2').codes, 'Майч') === 20);
  report();
})();
