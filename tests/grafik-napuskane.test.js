/* Работен график — „Напуснал на“ / „Назначен на“ в ПОДАДЕН месец (решение на Тенчо 29.12.2026, сесия grafik-napuskane-popravka).
   Датата важи веднага: дните извън нея не се броят в официалния, Excel за ТРЗ, печата, присъствената, „Промени за подпис“ и отчета по
   хора (GrafikEngine.empCut); снимката и поправките на ТРЗ не се пипат. Януари 2027 (20 работни дни, 160 ч.), измислени хора.
   Сценарият от проверката: подаден → одобрен, напуска на 15-о → 80, не 160; два договора 4 + 4 → 40 + 40, не 80 + 80.
   grafik-api е фалшив в паметта; правата на ТРЗ и отговорите на сървъра — handler.test.ts („напускане …“, Deno).
   Мутации (29.12): отчетът без правилото; Excel без него; ТРЗ с други полета (Deno) — и трите убити.
   node tests/grafik-napuskane.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const { boot, ok, section, report, ticks, realClick } = require('../.claude/skills/tmax-jsdom-test/harness');
const ROOT = path.resolve(process.argv[2] || '.');
const E = require(path.join(ROOT, 'grafik-engine.js'));
const ExcelJS = require(path.join(ROOT, 'node_modules', 'exceljs'));
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));
const YM = '2027-01', M = E.monthInfo(YM, []), STORE = 'Кърджали';
const SETUP = Object.assign({}, ET.setups['2026-11'], { missing: [], extra_days: [], day_codes: [], sectors: [],
  company: { name: 'Т', eik: '1', addr: 'С' }, store: { blank_name: 'Т' }, approver: 'У' });
const HEADER = { company_name: 'Т', company_eik: '1', company_addr: 'С', store_blank_name: 'Т', approver: 'У', compiled_by: 'У' };
const ADM = { id: 'u-a', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };
const TRZ = { id: 'u-t', email: 'trz@temax.bg', display_name: 'ТРЗ', role: 'admin', store_name: 'Централен офис' };
const LET = () => M.dates.map((d, i) => M.dow[i] <= 5 && !M.holiday[i] ? 'П' : '');
const st = (id, name, x) => Object.assign({ id, store_name: STORE, short_name: name, full_name: name, contract_title: 'Р', hours_per_day: 8, sort_order: 1, hired_on: null, left_on: null }, x || {});
const STAFF = () => [st('a', 'Ана'), st('b', 'Боян'), st('p1', 'Вера', { hours_per_day: 4, pair_id: 'p', pair_part: 1 }), st('p2', 'Вера', { hours_per_day: 4, pair_id: 'p', pair_part: 2, contract_title: 'К' })];
const ch = (sid, day, actual, pl) => ({ id: sid + day, staff_id: sid, day, actual, planned_letter: pl === undefined ? 'П' : pl, planned_code: 'Д1/З', reason: 'док', trip_store: null });

function env(kind) {
  const user = kind === 'trz' ? TRZ : ADM;
  const S = { staff: STAFF(), letters: {}, snapshot: null, status: 'draft', changes: [], fixes: [], calls: [] };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user, data: {}, confirm: true, globals: { currentSession: 's.s' } });
  h.w.localStorage.setItem('gr-grid-group', 'flat');
  const rowsOf = () => S.staff.map(s => ({ staff_id: s.id, letters: S.letters[s.id] || LET().map(l => s.id === 'p2' && l ? 'В' : l), locked: {} }));
  const srv = b => {
    S.calls.push(JSON.parse(JSON.stringify(b)));
    const filed = S.status !== 'draft';
    if (b.action === 'me') return { kind, can_admin: kind === 'admin', name: 'x', email: user.email, unlocked: true, can_approve: true, stores: [{ name: STORE, can_edit: kind !== 'trz', in_scope: true }] };
    if (b.action === 'load_month') return { store: STORE, month: YM + '-01', can_edit: !filed, status: S.status, staff: S.staff.map(s => Object.assign({}, s)), rows: rowsOf(), prev_rows: [], setup: SETUP,
      month_row: filed ? { id: 'm', store_name: STORE, month: YM + '-01', status: S.status, snapshot: JSON.parse(JSON.stringify(S.snapshot)) } : null, fixes: S.fixes.slice(), fix_names: {}, can_fix: filed };
    if (b.action === 'changes_list') return { rows: S.changes.slice(), names: {}, trip_stores: [] };
    if (b.action === 'staff_list') return { store: STORE, staff: S.staff.map(s => Object.assign({}, s)), sectors: [] };
    if (b.action === 'staff_save') { S.staff.forEach(s => { if (s.id === b.id) Object.assign(s, b.fields); }); return { staff: {} }; }
    if (b.action === 'overview') return { month: YM + '-01', stores: [{ store: STORE, status: S.status }], no_company: [] };
    if (/_list$/.test(b.action)) return { staff: [], rows: [] };
    return {};
  };
  const orig = h.w.fetch;
  h.w.fetch = function (u, i) { if (String(u).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments); const r = srv(JSON.parse(i.body)); return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(Object.assign({ ok: true }, r)) }); };
  h.S = S; h.rowsOf = rowsOf;
  h.load = async () => { await h.w.grLoadMonth(); await ticks(6); };
  h.left = async (iso, ids) => { S.staff.forEach(s => { if (ids.indexOf(s.id) >= 0) s.left_on = iso; }); await h.load(); };
  return h;
}
async function filed(kind, prep) {
  const h = env(kind);
  h.w.grMonth = YM;
  await h.w.loadGrafik(); await ticks(6);
  h.w.grMonth = YM; h.w.grView = 'grid'; h.w.grStore = STORE;
  if (prep) prep(h.S);
  h.w.localStorage.setItem('gr-official', '0'); h.w.grOfficial = null;
  await h.load();
  const snap = JSON.parse(JSON.stringify(h.w.grSnapshot())); snap.header = HEADER;
  h.S.snapshot = snap; h.S.status = 'approved'; h.S.raw = JSON.stringify(snap); h.w.grOverview = null;   // списъкът на обектите — след подаването
  h.w.localStorage.setItem('gr-official', '1'); h.w.grOfficial = null;
  await h.load();
  return h;
}
const xl = (h, n) => h.w.grExportModel().rows.filter(r => r.name === n);
const pres = (h, n) => h.w.grPresenceModel().p.rows.filter(r => r.name === n);
const calc = (h, id) => h.w.grCalc.rows.filter(x => x.staff.id === id)[0];
/* Отговорът на report_people, както го строи grafik-api. */
function people(h) {
  const S = h.S, letters = {}, emp = {};
  h.rowsOf().forEach(r => { letters[r.staff_id] = r.letters; });
  S.staff.forEach(s => { if (s.left_on || s.hired_on) emp[s.id] = { hired_on: s.hired_on, left_on: s.left_on }; });
  const m = h.w.grPeopleModel({ stores: [{ store: STORE, company: 'Т', status: S.status, filed: true, setup: SETUP, snapshot: S.snapshot, changes: S.changes, fixes: S.fixes, letters, work_was: [], emp, locked: {},
    pairs: [{ first: 'p1', second: 'p2', from: '', to: (S.staff[3].left_on || '') }] }] }, YM), HD = h.w.GR_PEOPLE_HEAD;
  return m.rows.map(r => { const o = {}; HD.forEach((k, i) => { o[k] = r[i]; }); return o; });
}
const nums = r => [r['Норма (ч.)'], r['Отработени (ч.)'], r['Вътрешни по план (ч.)'], r['Вътрешни реално (ч.)'], r['Вътрешна цел (ч.)']].join('/');
const banner = h => { const b = h.doc.getElementById('gr-emp-box'); return b ? b.textContent : ''; };

(async () => {
  section('1. Един договор: одобрен месец, напуска на 15.01 → 80, не 160');
  const h = await filed('admin');
  ok('преди датата — 160 навсякъде, без лента', xl(h, 'Ана')[0].hours === 160 && pres(h, 'Ана')[0].hours === 160 && calc(h, 'a').official === 160 && !banner(h) && nums(people(h)[0]) === '160/160/160/160/168', nums(people(h)[0]));
  await h.left('2027-01-15', ['a']);
  {
    const x = xl(h, 'Ана')[0], p = pres(h, 'Ана')[0], c = calc(h, 'a'), r = people(h)[0];
    ok('Excel (модел): 80 ч., 10 дни, след 15-и — празно', x.hours === 80 && x.days === 10 && x.codes.slice(15).every(k => !k) && !!x.codes[14], x.hours + ' ' + x.codes.join());
    ok('…бележка „напуснал на 15.01“, файлът не спира', /^напуснал на 15\.01$/.test(x.under) && !x.off && !h.w.grExportModel().blocking.length, x.under + '|' + x.off);
    const ws = h.w.grBuildTrzWorkbook(h.w.grExportModel(), ExcelJS).worksheets[0]; let row = null; ws.eachRow(q => { if (q.getCell(2).value === 'Ана') row = q; });
    ok('…самият файл: клетката на 18.01 е празна, на 15.01 — не', !!row && row.getCell(21).value === null && !!row.getCell(18).value);
    ok('официалният изглед: 80 от 80, без разлика; дните преди датата — от снимката', c.official === 80 && c.target === 80 && c.diff === 0 && c.codes.slice(0, 15).join() === h.S.snapshot.rows[0].codes.slice(0, 15).join(), [c.official, c.target].join());
    const tr = h.doc.getElementById('gr-row-a'); ok('…клетката на 18.01 на екрана е без код', !!tr && !/Д\d/.test(tr.querySelectorAll('td.gr-c')[17].textContent) && /Д\d/.test(tr.querySelectorAll('td.gr-c')[14].textContent));
    ok('присъствената: 80 ч., „разлика“ 0', p.hours === 80 && p.realDiff === 0, p.hours + '/' + p.realDiff);
    ok('отчетът по хора: норма 80, отработени 80, вътрешни 80 / 80, цел 88 (с 1.01)', nums(r) === '80/80/80/80/88' && /напуснал на 15\.01/.test(r['Бележка']), nums(r) + ' ' + r['Бележка']);
    h.w.grPrintGrafik(); await ticks(2);
    const pt = Array.from(h.doc.querySelectorAll('#grp-tbl tr.grp-row')).filter(q => /Ана/.test(q.textContent))[0];
    ok('печатът: клетката на 18.01 е празна, бележката е до името', !!pt && pt.children[20].textContent === '' && !!pt.children[17].textContent && /напуснал на 15\.01/.test(pt.textContent));
    ok('другият човек — без промяна', xl(h, 'Боян')[0].hours === 160 && nums(people(h).filter(q => q['Три имена'] === 'Боян')[0]) === '160/160/160/160/168');
    ok('снимката не е пипната', JSON.stringify(h.S.snapshot) === h.S.raw && JSON.stringify(h.w.grData.month_row.snapshot) === h.S.raw);
  }

  section('2. Лентата');
  ok('„Ана — напуснал на 15.01, 10 дни със смяна след това (не се броят)“', /Ана — напуснал на 15\.01, 10 дни със смяна след това \(не се броят\)/.test(banner(h)), banner(h));
  h.S.fixes = [18, 19, 20, 21, 22, 25, 26, 27, 28].map(d => ({ id: 'f' + d, staff_id: 'a', day: d, code: '', prev_code: 'Д1/З', reason: 'напуснал', created_by: 'trz@temax.bg' })); await h.load();
  ok('9 дни направени на почивка → „1 ден … не се брои“', /1 ден със смяна след това \(не се брои\)/.test(banner(h)), banner(h));
  ok('…поправките след датата не местят сборовете', xl(h, 'Ана')[0].hours === 80 && calc(h, 'a').official === 80 && nums(people(h)[0]) === '80/80/80/80/88', nums(people(h)[0]));
  h.S.fixes.push(Object.assign({}, h.S.fixes[0], { id: 'f29', day: 29 })); await h.load();
  ok('и последният → лентата изчезва', !banner(h), banner(h));
  h.S.fixes = [{ id: 'q', staff_id: 'a', day: 20, code: 'Б', prev_code: 'Д1/З', reason: 'б', created_by: 'x' }]; await h.load();
  ok('болничен от ТРЗ след датата — не се брои', pres(h, 'Ана')[0]['Б'] === 0 && xl(h, 'Ана')[0].b === 0 && people(h)[0]['Б дни'] === 0);
  h.S.fixes = []; await h.load();
  h.w.grOfficial = null; h.w.localStorage.setItem('gr-official', '0'); await h.load();
  ok('в работния изглед лента няма', !banner(h));
  h.w.localStorage.setItem('gr-official', '1'); h.w.grOfficial = null; await h.load();
  const me = h.w.grMe.kind; h.w.grMe.kind = 'manager'; h.w.grMe.can_admin = false; ok('управителят — без лента', h.w.grEmpBannerHtml() === '');
  h.w.grMe.kind = 'regional'; ok('регионалният — с лента', /напуснал/.test(h.w.grEmpBannerHtml())); h.w.grMe.kind = me; h.w.grMe.can_admin = true;

  section('3. Отсъствия и „Промени“ около датата');
  h.S.changes = [ch('a', 14, 'Б'), ch('a', 20, 'О'), ch('a', 21, '10')]; await h.load();
  {
    const p = pres(h, 'Ана')[0], r = people(h)[0];
    ok('Б на 14-и се брои, О на 20-и и числото на 21-ви — не', p['Б'] === 1 && p['О'] === 0 && p.hours === 72 && r['Б дни'] === 1 && r['О дни'] === 0 && nums(r) === '80/72/80/72/88', nums(r));
    const l = h.w.grPrintChangesList(); ok('„Промени за подпис“: само 14-и', l.length === 1 && l[0].days.join() === '14', JSON.stringify(l.map(i => i.days)));
  }
  h.S.changes = []; await h.load();

  section('4. Два договора 4 + 4 → 40 + 40, не 80 + 80');
  await h.left('2027-01-15', ['a', 'p1', 'p2']);
  {
    const v = () => people(h).filter(q => q['Три имена'] === 'Вера');
    ok('двата реда: 40/40/40/40/44', v().length === 2 && v().every(r => nums(r) === '40/40/40/40/44'), v().map(nums).join(' | '));
    ok('Excel и присъствената — 40 + 40', xl(h, 'Вера').map(r => r.hours).join() === '40,40' && pres(h, 'Вера').map(r => r.hours).join() === '40,40');
    h.S.changes = [ch('p1', 20, 'Б'), ch('p2', 20, 'Б', 'В'), ch('p1', 22, '10')]; await h.load();
    ok('промени след датата не вадят и не добавят (вторият — също)', v().every(r => nums(r) === '40/40/40/40/44'), v().map(nums).join(' | '));
    h.S.changes = [ch('p1', 14, 'Б'), ch('p2', 14, 'Б', 'В')]; await h.load();
    ok('Б преди датата: реално 36 + 36', v().every(r => nums(r) === '40/36/40/36/44'), v().map(nums).join(' | '));
    h.S.changes = []; await h.load();
  }

  section('4а. Вторият договор: числа / ЛД по първия, назначен по-късно (преглед 29.12)');
  for (const [l, a, b] of [['ЛД', 0, 0], ['10', 50, 50], ['8', 40, 40]]) {
    const g = await filed('admin', S => { S.letters.p1 = LET().map(q => q ? l : ''); S.letters.p2 = S.letters.p1.map(q => q ? 'В' : ''); });
    const v = q => people(g).filter(r => r['Три имена'] === 'Вера').map(r => r['Вътрешни по план (ч.)']);
    const was = v(), snapInt = g.S.snapshot.rows.filter(r => /^p/.test(r.staff_id)).map(r => r.int_hours);
    await g.left('2027-01-15', ['p1', 'p2']);
    const now = v(); ok('първият с „' + l + '“: и двата реда — половината дни', was.join() === snapInt.join() && now[0] > 0 && now[0] === was[0] / 2 && now[1] === was[1] / 2 && (!a || now.join() === a + ',' + b), was.join() + ' → ' + now.join());
  }
  {
    const g = await filed('admin', S => { S.staff[3].hired_on = '2027-01-11'; });
    const v = () => people(g).filter(r => r['Три имена'] === 'Вера')[1], n0 = g.S.snapshot.rows.filter(r => r.staff_id === 'p2')[0].int_hours;
    ok('вторият е назначен на 11.01 преди подаването — без промяна и без бележка', n0 === 60 && v()['Вътрешни по план (ч.)'] === 60 && !v()['Бележка'], n0 + ' / ' + v()['Вътрешни по план (ч.)'] + ' ' + v()['Бележка']);
    await g.left('2027-01-15', ['p1', 'p2']);
    ok('…после и двата напускат на 15.01 → 20', v()['Вътрешни по план (ч.)'] === 20 && v()['Норма (ч.)'] === 20 && v()['Отработени (ч.)'] === 20, nums(v()));
  }

  section('4б. Екранът в официалния: дните след датата са празни; 🛌 остава възможна');
  {
    h.S.letters.a = LET().map(q => q ? '8' : ''); h.S.changes = [ch('a', 20, 'Б'), ch('a', 14, 'Б')]; h.S.fixes = [{ id: 'z', staff_id: 'a', day: 21, code: 'Б', prev_code: 'Д1/З', reason: 'б', created_by: 'x' }]; await h.load();
    const cell = d => h.doc.getElementById('gr-row-a').querySelectorAll('td.gr-c')[d - 1].textContent.trim();
    ok('число, промяна и поправка след датата — празни клетки; Б на 14-и се вижда', [18, 19, 20, 21, 22].every(d => !cell(d)) && /Б/.test(cell(14)), [14, 18, 20, 21].map(cell).join('|'));
    const P = h.w.GrafikEngine.prepare(SETUP), x = calc(h, 'a'); ok('телефонът: „извън договора“, без „няма смяна“', /извън договора/.test(h.w.grMobCodeText(P, x, 17, '8')) && !h.w.grMobAbs(x, 20) && !!h.w.grMobAbs(x, 14));
    h.S.letters = {}; h.S.changes = [ch('a', 20, 'ЛД'), ch('a', 21, 'Б')]; h.S.fixes = []; await h.load();
    const r = h.w.grVisible.map(s => s.id).indexOf('a'); h.w.grData.can_fix = true; h.w.grFixSelSet(h.w.grFixRect(r, 17, r, 18), { r, d: 17 }, { r, d: 18 }); h.w.grFixBulkOpen('rest');
    const md = Array.from(h.doc.querySelectorAll('.modal-bg.open')).pop(); ok('🛌 на 18 и 19.01 — прозорецът се отваря с тях', !!md && /Направи почивка/.test(md.textContent) && /2 клетки|18|19/.test(md.textContent), md && md.textContent.slice(0, 200));
    if (md) h.w.closeModal(md.id); h.S.changes = []; await h.load();
  }

  section('5. Следващият месец е вече подаден; без нито един ден на работа');
  await h.left('2026-12-20', ['a']);
  {
    const r = people(h).filter(q => q['Три имена'] === 'Ана')[0];
    ok('не е в Excel, печата и присъствената; файлът не спира', !xl(h, 'Ана').length && !pres(h, 'Ана').length && !h.w.grExportModel().blocking.length && xl(h, 'Боян').length === 1);
    ok('в отчета — 0 ч. и бележка с годината', !!r && nums(r) === '0/0/0/0/0' && r['Бележка'] === 'напуснал на 20.12.2026', r && nums(r) + ' ' + r['Бележка']);
    ok('лентата го казва — 20 дни', /Ана — напуснал на 20\.12\.2026, 20 дни/.test(banner(h)), banner(h));
  }
  await h.left('2027-01-01', ['a']);
  ok('напуснал на 1.01 (празник, без смяна) — също извън документите; вътрешна цел 8', !xl(h, 'Ана').length && !pres(h, 'Ана').length && nums(people(h).filter(q => q['Три имена'] === 'Ана')[0]) === '0/0/0/0/8', nums(people(h)[0]));

  section('6. Часовете до датата не са точно нормата → бележка, не спиране; назначен по-късно; без дата — всичко е както преди');
  await h.left('2027-01-15', ['a']);
  h.S.snapshot.rows[0].codes[13] = ''; await h.load();
  { const m = h.w.grExportModel(), x = m.rows.filter(r => r.name === 'Ана')[0]; ok('72 от 80: бележка, файлът се прави', !m.blocking.length && !x.off && /напуснал на 15\.01 — 72 ч\. от 80 ч\. до датата/.test(x.under), x.under + ' | ' + m.blocking.join()); }
  h.S.snapshot = JSON.parse(h.S.raw);
  h.S.staff[0].left_on = null; h.S.staff[0].hired_on = '2027-01-18'; await h.load();
  ok('назначен на 18.01 → 80, лентата — „преди това“', xl(h, 'Ана')[0].hours === 80 && nums(people(h)[0]).indexOf('80/80/80/80/') === 0 && /назначен на 18\.01, 10 дни със смяна преди това/.test(banner(h)), nums(people(h)[0]) + banner(h));
  h.S.staff[0].hired_on = null; await h.load();
  ok('датата е махната → пак 160', xl(h, 'Ана')[0].hours === 160 && nums(people(h)[0]) === '160/160/160/160/168');
  {
    const o = { rows: h.S.snapshot.rows, changes: [], fixes: [], dates: { a: { left_on: '2027-01-31' } } }, r = E.empCut(SETUP, YM, o);
    ok('напуснал на последния ден — същите редове', r.rows[0] === o.rows[0]);
    const h2 = await filed('admin', S => { S.staff[0].left_on = '2027-01-15'; S.letters.a = LET().map((l, i) => i < 15 ? l : ''); });
    ok('подаден вече с датата — редът е от снимката, без бележка и лента', E.empCut(SETUP, YM, { rows: h2.S.snapshot.rows, dates: { a: h2.S.staff[0] } }).rows[0] === h2.S.snapshot.rows[0] && !banner(h2) && xl(h2, 'Ана')[0].hours === 80);
  }
  {
    // Отпуск, който попълва празника (О около 1.01): вътрешните часове падат точно с дните след датата.
    const L = LET().map((l, i) => i >= 17 ? (l ? 'О' : '') : l), h3 = await filed('admin', S => { S.letters.a = L; }); await h3.left('2027-01-15', ['a']);
    const r = people(h3)[0]; ok('планов отпуск след датата не се брои', nums(r) === '80/80/80/80/88' && r['О дни'] === 0, nums(r) + ' ' + r['О дни']);
  }

  section('7. Гост (официално тук, работи другаде)');
  {
    const g = Object.assign(JSON.parse(JSON.stringify(h.S.snapshot.rows[0])), { staff_id: 'g', full_name: 'Гост' });
    h.w.grData.official = { elsewhere: {}, missing: [], choices: [], guests: [{ store: 'Враца', status: 'approved', rows: [g], changes: [], fixes: [], emp: { g: { hired_on: null, left_on: '2027-01-15' } } }] };
    h.w.grRecalc(); h.w.grRender();
    ok('Excel и присъствената — 80; лентата го казва; таблицата над мрежата — 80', xl(h, 'Гост')[0].hours === 80 && pres(h, 'Гост')[0].hours === 80 && /Гост — напуснал/.test(banner(h)) && /<td>80<\/td><td>80<\/td>/.test(h.doc.getElementById('gr-off-guests').innerHTML));
  }

  section('8. Прозорецът на служителя и ТРЗ');
  {
    h.w.grStaffOpen('a');
    ok('подаден месец — текстът е под датата', (h.doc.getElementById('gr-sf-left-note') || {}).textContent === 'Месецът е подаден — дните след датата няма да се броят в официалния и отчета.');
    h.w.closeModal('gr-staff-modal'); h.w.grData.status = 'draft'; h.w.grStaffOpen('a'); ok('чернова — без него', !h.doc.getElementById('gr-sf-left-note'));
    const t = await filed('trz', S => { S.trz = 1; });
    await t.w.grSetView('staff'); await ticks(8);
    const btn = t.doc.querySelector('#gr-st-a .gr-st-left');
    ok('ТРЗ: бутон до „Напуснал“, без ✏️ за целия служител', !!btn && !t.doc.querySelector('[onclick^="grStaffOpen("]'));
    if (btn) realClick(t.w, btn); await ticks(2);
    t.doc.getElementById('gr-left-date').value = '2027-01-15'; realClick(t.w, t.doc.getElementById('gr-left-save')); await ticks(8);
    const c = t.S.calls.filter(q => q.action === 'staff_save');
    ok('праща само left_on', c.length === 1 && JSON.stringify(c[0].fields) === '{"left_on":"2027-01-15"}' && c[0].id === 'a', JSON.stringify(c));
    ok('редът показва датата, прозорецът е затворен', /15\.01\.2027/.test(t.doc.getElementById('gr-st-a').textContent) && !t.doc.querySelector('#gr-left-modal.open'));
    await t.w.grSetView('grid'); await ticks(8);
    ok('после официалният е с датата: 80 и лента', calc(t, 'a').official === 80 && /Ана — напуснал/.test(banner(t)), banner(t));
    h.w.grLeftOpen('a'); ok('admin — този прозорец не се отваря (има пълния)', !h.doc.querySelector('#gr-left-modal.open'));
  }
  report();
})().catch(e => { console.error(e); process.exit(1); });
