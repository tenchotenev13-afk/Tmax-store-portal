/* Работен график — човек с 2 договора (22.12.2026, сесия grafik-otvoreni-dva-dogovora):
   т.2 — сигналът „месец: ± N ч. под / над нормата“ в „✅ Днес“ и „✎ Промени“ е по СБОРА, както мрежата (решение на Тенчо):
         „Д“ за един ден → −8 (не −4), реално 10 вместо „П“ → +2 (не +6). Отчетът по хора остава по договор.
   т.3 — договор само за част от месеца (hired_on / left_on): дните извън него не му носят код и часове (официалният беше
         80 при цел 40).
   Данни: януари 2027 (20 работни дни), setup на Враца (обезличен), измислени хора.
   Мутации (върху grafik.js / grafik-engine.js, базата — зелена): т.2 — 12 от 13, т.3 — 11 от 11 убити. Оцелял 1: в „Днес“
   отметка на втория, която съвпада със смяната му по график, се подава като промяна — сметката е същата (същият код).
   node tests/grafik-dva-dogovora-signal.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));
const E = require(path.join(ROOT, 'grafik-engine.js'));
const YM = '2027-01', TODAY = '2027-01-12', DAY = 12, OFF = [{ day: '2027-01-01', note: 'почивен' }];   // 01.01 — почивен: вътрешната цел = законовата (160)
const SETUP = Object.assign({}, F.setup, { extra_days: OFF, missing: [], sectors: [{ id: 'sec', name: 'Склад', sort_order: 1 }] });
const M = E.monthInfo(YM, OFF);
const USER = { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Враца' };
const mk = (id, hpd, x) => Object.assign({ id, store_name: 'Враца', short_name: 'С-' + id, full_name: 'Служител ' + id, contract_title: 'Продавач', sector_id: 'sec', sort_order: 1, hours_per_day: hpd,
  hired_on: null, left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false }, x || {});
const pair = (h1, h2, xb, xa) => [mk('a', h1, Object.assign({ pair_id: 'p', pair_part: 1, contract_title: 'Шофьор' }, xa)), mk('b', h2, Object.assign({ pair_id: 'p', pair_part: 2, contract_title: 'Складов работник' }, xb))];
const P20 = M.dates.map((d, i) => M.dow[i] <= 5 && !M.holiday[i] ? 'П' : '');
const chg = (id, sid, day, actual) => ({ id, month_id: 'm', staff_id: sid, day, planned_letter: sid === 'b' ? 'В' : 'П', planned_code: '', actual, reason: 'тест', trip_store: null, source: 'manual', period_id: null, trz_done: false });
const month = (staff, L) => E.computeMonth(SETUP, YM, staff.map(s => ({ staff: s, letters: s.id === 'b' ? [] : L.slice(), locked: {} })), null);
const row = (r, id) => r.rows.filter(x => x.staff.id === id)[0];

// Подаден месец през loadGrafik() / „✅ Днес“ с фалшив grafik-api — снимката е от самия двигател.
async function open(staff, opt) {
  opt = opt || {};
  const L = opt.letters || P20, P = E.prepare(SETUP), calc = month(staff, L), filed = !opt.draft;
  const lt = s => s.id === 'b' ? E.pairLetters(L, P) : L.slice();
  const snap = calc.rows.map(x => ({ staff_id: x.staff.id, short_name: x.staff.short_name, full_name: x.staff.full_name, contract_title: x.staff.contract_title, hours_per_day: x.staff.hours_per_day,
    codes: x.codes, official: x.official, target: x.target, diff: x.diff, norm: x.norm, norm_internal: x.normInternal, int_hours: x.intHours, int_target: x.intTarget, under_norm: opt.under || '' }));
  const mrow = { id: 'm', status: filed ? 'submitted' : 'draft', snapshot: filed ? { rows: snap, header: {}, hours_fill: true } : null };
  const changes = opt.changes || [];
  const on = (s, iso) => !(s.hired_on && iso < s.hired_on) && !(s.left_on && iso > s.left_on);
  const here = staff.filter(s => on(s, TODAY)), first = here.filter(s => s.id !== 'b');
  const people = first.map(s => { const c = row(calc, s.id), q = here.filter(x => x.id === 'b' && s.id === 'a')[0];
    return Object.assign({ staff_id: s.id, name: s.full_name, short_name: s.short_name, contract_title: null, position: null, sector: 'Склад', sector_order: 1, hpd: s.hours_per_day, planned_letter: lt(s)[DAY - 1],
      planned_code: c.codes[DAY - 1], planned_legend: null, on_shift: true, change: null, mark: null }, q ? { pair_staff_id: 'b', pair_planned_letter: lt(q)[DAY - 1], pair_planned_code: '' } : {}); });
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: USER, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  h.w.localStorage.setItem('gr-grid-group', 'flat'); h.w.localStorage.setItem('gr-official', '0');
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const a = JSON.parse(init.body).action;
    const body = a === 'me' ? { ok: true, kind: 'admin', can_admin: true, name: USER.display_name, email: USER.email, unlocked: true, stores: [{ name: 'Враца', can_edit: true, in_scope: true }] }
      : a === 'load_month' ? { ok: true, store: 'Враца', month: YM + '-01', can_edit: !filed, can_edit_staff: true, status: mrow.status, month_row: mrow, staff, prev_rows: [], prev_month: null, setup: SETUP,
        rows: staff.map(s => ({ month_id: 'm', staff_id: s.id, letters: lt(s), locked: {} })) }
      : a === 'daily_get' ? { ok: true, store: 'Враца', month: YM + '-01', date: TODAY, today: TODAY, status: 'submitted', filed: true, min_date: YM + '-01', max_date: TODAY, window_from: YM + '-10', back_days: 2, daily: null,
        missing: [], can_mark: true, needs_reason: false, late: false, can_resolve: true, unknown: [], trip_stores: ['Троян'], people,
        norm_ctx: { setup: SETUP, rows: snap.filter(r => here.some(s => s.id === r.staff_id)).map(r => ({ staff_id: r.staff_id, hours_per_day: r.hours_per_day, codes: r.codes, norm: r.norm })), changes } }
      : { ok: true, rows: changes, names: {}, trip_stores: ['Троян'] };
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(body))) });
  };
  h.w.grStarted = true; h.w.grMonth = YM; h.w.grView = opt.view || 'grid';
  await guard('loadGrafik()', () => h.w.loadGrafik());
  await ticks(8);
  return h;
}
const nrm = t => String(t || '').replace(/\s+/g, ' ');
// „✅ Днес“ с истински клик: името → прозорецът → избор → „Готово“.
async function mark(h, id, state, val) {
  const nm = Array.from(h.doc.querySelectorAll('.gr-att-name')).filter(e => (e.getAttribute('onclick') || '').indexOf("'" + id + "'") >= 0)[0];
  realClick(h.w, nm); await ticks(1);
  h.doc.querySelectorAll('#gr-att-modal input[name="gr-att-st"]').forEach(r => { r.checked = r.value === state; });
  h.w.grAttOptShow();
  if (state === 'absent') h.doc.getElementById('gr-att-abs').value = val;
  if (state === 'trip') h.doc.getElementById('gr-att-trip').value = val;
  if (state === 'other_shift') { if (/^\d/.test(val)) h.doc.getElementById('gr-att-hours').value = val; else h.doc.getElementById('gr-att-shift').value = val; }
  realClick(h.w, h.doc.getElementById('gr-att-ok')); await ticks(1);
}
const attSig = h => nrm(Array.from(h.doc.querySelectorAll('.gr-att-sig .gr-sig-norm')).map(e => e.textContent).join(' | '));
// „✎ Промени“ → прозорецът: човек, ден, „реално“ → сигналът.
async function chSig(h, sid, day, val, editId) {
  h.w.grSetView('changes'); await ticks(3);
  h.w.grChOpen(editId || ''); await ticks(1);
  const set = (id, x) => { h.doc.getElementById(id).value = x; }, num = /^\d/.test(val);
  set('gr-ch-staff', sid); set('gr-ch-day', String(day)); set('gr-ch-hours', num ? val : ''); set('gr-ch-actual', num ? '' : val);
  H.fire(h.w, h.doc.getElementById('gr-ch-actual'), 'change'); await ticks(1);
  const t = nrm(h.doc.getElementById('gr-ch-sig').textContent);
  h.w.closeModal('gr-ch-modal');
  return t;
}

(async () => {
  section('т.2а. „✅ Днес“: един човек, една отметка — сигналът е по сбора');
  {
    const h = await open(pair(4, 4).concat(mk('c', 8)), { view: 'att' });
    ok('без отклонение — без сигнал', attSig(h) === '', attSig(h));
    await mark(h, 'a', 'absent', 'Д');
    ok('„Д“ → −8 (не −4)', attSig(h) === 'месец: −8 ч. под нормата', attSig(h));
    await mark(h, 'a', 'other_shift', '10');
    ok('реално 10 вместо „П“ → +2 (не +6)', attSig(h) === 'месец: +2 ч. над нормата', attSig(h));
    await mark(h, 'a', 'other_shift', '6');
    ok('реално 6 → −2', attSig(h) === 'месец: −2 ч. под нормата', attSig(h));
    await mark(h, 'a', 'other_shift', '8');
    ok('реално 8 = планът на двата → без сигнал', attSig(h) === '', attSig(h));
    await mark(h, 'a', 'absent', 'Б');
    ok('„Б“ намалява нормата и на двата → без сигнал', attSig(h) === '', attSig(h));
    await mark(h, 'a', 'trip', 'Троян');
    ok('„К“ — часовете на двата договора → без сигнал', attSig(h) === '', attSig(h));
    await mark(h, 'a', 'other_shift', 'В');
    ok('„В“ вместо „П“ (за втория е смяната му) → без сигнал', attSig(h) === '', attSig(h));
    await mark(h, 'a', 'present'); await mark(h, 'c', 'absent', 'Д');
    ok('един договор, 8 ч.: „Д“ → −8, без промяна', attSig(h) === 'месец: −8 ч. под нормата', attSig(h));
    await mark(h, 'c', 'other_shift', '10');
    ok('…реално 10 → +2', attSig(h) === 'месец: +2 ч. над нормата', attSig(h));

    const g = await open(pair(4, 4), { view: 'att', changes: [chg('1', 'a', 5, 'Д'), chg('2', 'b', 5, 'Д'), chg('3', 'a', 6, '10')] });
    ok('записаното от други дни („Д“ на 05.01, 10 ч. на 06.01) → −6', attSig(g) === 'месец: −6 ч. под нормата', attSig(g));
    // 5 + 3 — в тази настройка няма букви за тези договори (без код в снимката), затова направо сметката на деня.
    const d53 = (L, N) => E.pairRealDelta(E.prepare(SETUP), M, { day: DAY, actual: N, planned_letter: L }, 5, 3, true);
    ok('5 + 3: реално 10 вместо „П“ → +2; вместо „ЛД“ (11 ч.) → −1', d53('П', '10') === 2 && d53('ЛД', '10') === -1, d53('П', '10') + ' ' + d53('ЛД', '10'));
  }

  section('т.2б. „✎ Промени“ → прозорецът: същото, и от реда на втория');
  {
    const h = await open(pair(4, 4));
    ok('първият, „Д“ → −8', /месец: −8 ч\. под нормата/.test(await chSig(h, 'a', DAY, 'Д')));
    ok('вторият, „Д“ (отива и на първия) → −8', /месец: −8 ч\. под нормата/.test(await chSig(h, 'b', DAY, 'Д')));
    const t10 = await chSig(h, 'a', DAY, '10');
    ok('реално 10 → +2', /месец: \+2 ч\. над нормата/.test(t10), t10);
    const tB = await chSig(h, 'a', DAY, 'Б');
    ok('„Б“ → в нормата', /в нормата/.test(tB) && !/месец:/.test(tB), tB);

    const e = await open(pair(4, 4), { changes: [chg('1', 'a', DAY, 'Д'), chg('2', 'b', DAY, 'Д')] });
    const t1 = await chSig(e, 'a', DAY, '10', '1');
    ok('редакция „Д“ → 10: старото „Д“ пада и от втория → +2', /месец: \+2 ч\. над нормата/.test(t1), t1);
    const t2 = await chSig(e, 'a', 13, 'Д', '1');
    ok('преместена на друг ден → пак −8 (не −16)', /месец: −8 ч\. под нормата/.test(t2), t2);

    // Същото число като „До нормата“ в мрежата (реалните часове влизат в работния изглед).
    const g = await open(pair(4, 4), { changes: [chg('1', 'a', DAY, '10')] });
    const cell = nrm(g.doc.querySelector('#gr-row-a .gr-diff').textContent).replace('💡', '').trim();
    ok('мрежата със записаните 10 ч. показва същото: 2', cell === '2' || cell === '+2', cell);

    const p = await open(pair(4, 4, { hired_on: '2027-01-18' }));
    const t4 = await chSig(p, 'a', DAY, 'Д');
    ok('ден, в който вторият не е назначен → −4', /месец: −4 ч\. под нормата/.test(t4), t4);
    const t5 = await chSig(p, 'a', DAY, 'К');
    ok('…„К“ в такъв ден не носи часове на втория → в нормата', /в нормата/.test(t5) && !/месец:/.test(t5), t5);
    const u = await open(pair(4, 4), { under: 'по молба' }), tu = await chSig(u, 'a', DAY, 'Д');
    ok('„разрешено под нормата“ и на двата → без сигнал', !/месец:/.test(tu), tu);
  }

  section('т.2в. Отчетът по хора и „Проверка — реално“ — по договор, без промяна');
  {
    const ch = [chg('1', 'a', DAY, '10')], sn = month(pair(4, 4), P20).rows.map(x => ({ staff_id: x.staff.id, hours_per_day: 4, codes: x.codes, norm: x.norm }));
    ok('realHoursSum: +6 на първия, 0 на втория', E.realHoursSum(SETUP, YM, 'a', 4, ch) === 6 && E.realHoursSum(SETUP, YM, 'b', 4, ch) === 0);
    const s = E.changeSignals(SETUP, YM, sn, ch);
    ok('changeSignals без двойки — по договор', s.a.diff === 6 && s.b.diff === 0, JSON.stringify([s.a.diff, s.b.diff]));
    const o = E.changeSignals(SETUP, YM, month(pair(4, 4), P20.map((v, i) => i === DAY - 1 ? 'О' : v)).rows.map(x => ({ staff_id: x.staff.id, hours_per_day: 4, codes: x.codes, norm: x.norm })),
      [Object.assign(chg('1', 'a', DAY, '10'), { planned_letter: 'О' })], [{ first: 'a', second: 'b' }]);
    ok('дошъл 10 ч. в ден с „О“ → +2, както мрежата', o.a.diff === 2 && o.b.diff === 2, JSON.stringify([o.a.diff, o.b.diff]));
  }

  section('т.3. Договор само за част от месеца — официалният не брои часове извън него');
  {
    const L = P20, from18 = pair(4, 4, { hired_on: '2027-01-18' }), r = month(from18, L), a = row(r, 'a'), b = row(r, 'b');
    ok('вторият от 18.01: официален 40, цел 40 (беше 80 / 40)', b.official === 40 && b.target === 40 && b.diff === 0, b.official + '/' + b.target);
    ok('…без код преди 18.01, с код след това', b.codes.slice(0, 17).every(c => !c) && b.codes.slice(17).filter(Boolean).length === 10, b.codes.join());
    ok('…вътрешните също 40 / 40, без предупреждения „преди назначаване“', b.intHours === 40 && b.intTarget === 40 && !b.warnings.some(w => w.type === 'before_hire'), JSON.stringify([b.intHours, b.warnings]));
    ok('първият — 80 / 80, без промяна', a.official === 80 && a.target === 80 && a.intHours === 80, a.official + '/' + a.target);
    const till = row(month(pair(4, 4, { left_on: '2027-01-15' }), L), 'b');
    ok('вторият до 15.01: 40 / 40, без код след това', till.official === 40 && till.target === 40 && till.codes.slice(15).every(c => !c), till.official + '/' + till.target);
    const fl = month(pair(4, 4, null, { left_on: '2027-01-15' }), L);
    ok('напуска ПЪРВИЯТ на 15.01: той 40 / 40, вторият 80 / 80', row(fl, 'a').official === 40 && row(fl, 'a').target === 40 && row(fl, 'b').official === 80 && row(fl, 'b').target === 80, row(fl, 'a').official + ' ' + row(fl, 'b').official);

    // Дълги дни преди 18.01 не пълнят официалния на втория (E.hoursFill): след 18-о — само 5 дни × П.
    const few = L.map((v, i) => i < 17 ? (v ? '12' : '') : (i < 22 ? v : '')), fb = row(month(from18, few), 'b');
    ok('12-часови дни преди 18.01 не добавят дни на втория: 5 дни, 20 ч., −20', fb.official === 20 && fb.diff === -20 && !fb.added.length, fb.official + ' ' + fb.added.join());

    // Ден извън ДВАТА договора — както при един: предупреждение, „Подай“ спира.
    const none = month(pair(4, 4, { left_on: '2027-01-15' }, { left_on: '2027-01-15' }), L);
    ok('извън двата договора: предупреждение и извън нормата', row(none, 'a').warnings.some(w => w.type === 'after_leave') && row(none, 'a').diff > 0, row(none, 'a').diff);
    const one = row(month([mk('c', 8, { hired_on: '2027-01-18' })], L), 'c');
    ok('един договор, буква преди назначаване — без промяна: предупреждение', one.warnings.some(w => w.type === 'before_hire') && one.official === 160 && one.target === 80, one.official + '/' + one.target);

    // Празни празници (24, 25, 28.12.2026) в началото на втория, О от двете страни: брои се като О, както от началото на месеца.
    const D = E.monthInfo('2026-12', []), LD = D.dates.map((d, i) => D.dow[i] <= 5 && !D.holiday[i] ? 'О' : '');
    const dc = E.computeMonth(Object.assign({}, SETUP, { extra_days: [] }), '2026-12', pair(4, 4, { hired_on: '2026-12-24' }).map(x => ({ staff: x, letters: x.id === 'a' ? LD : [], locked: {} })), null), db = row(dc, 'b');
    ok('вторият от 24.12 (празник), О до края: вътрешни = цел', db.intTarget > 0 && db.intHours === db.intTarget, db.intHours + '/' + db.intTarget);
    // Числа пон–сб след напускането на първия: денят е само на втория — без фалшиво „над 56 ч.“ на първия.
    const L6 = M.dates.map((d, i) => M.dow[i] <= 6 && !M.holiday[i] ? '8' : ''), w6 = month(pair(4, 4, null, { left_on: '2027-01-15' }), L6);
    ok('6 дни с числа след 15.01 — без предупреждения по ВТР чл. 19', !w6.rows.some(x => x.warnings.some(w => w.day >= 18)), JSON.stringify(w6.rows.map(x => x.warnings.filter(w => w.day >= 18))));

    // На екрана: официалният изглед, работният, „Подай“.
    const h = await open(from18, { draft: true }), txt = s => { const e = h.doc.querySelector(s); return e ? e.textContent.replace('💡', '').trim() : '(няма)'; };
    ok('работният ред: 120 — първият 80 + вторият 40, „До нормата“ 0', txt('#gr-row-a .gr-int') === '120' && txt('#gr-row-a .gr-diff') === '0', txt('#gr-row-a .gr-int') + ' ' + txt('#gr-row-a .gr-diff'));
    ok('„Подай“ — без забележки', !h.w.grSubmitIssues().length, h.w.grSubmitIssues().join(' | '));
    realClick(h.w, h.doc.getElementById('gr-official-btn')); await ticks(2);
    ok('👁 официалният: вторият Офиц. 40, Цел 40', txt('#gr-row-b .gr-off') === '40' && txt('#gr-row-b .gr-tg') === '40', txt('#gr-row-b .gr-off') + '/' + txt('#gr-row-b .gr-tg'));
    const sr = h.w.grSnapshot().rows.filter(x => x.staff_id === 'b')[0];
    ok('снимката (Excel за ТРЗ, присъствената): 40 / 40, празно преди 18.01', sr.official === 40 && sr.target === 40 && sr.codes.slice(0, 17).every(c => !c), sr.official + '/' + sr.target);
    const n = await open(pair(4, 4, null, { left_on: '2027-01-15' }), { draft: true, letters: L.map(v => v ? '8' : '') });
    ok('числа след напускането на първия — не са „число без смяна“', !n.w.grSubmitIssues().length, n.w.grSubmitIssues().join(' | '));
    const ex = n.w.grExportModel(), er = JSON.stringify(ex);
    ok('…нито червена грешка в черновата на Excel за ТРЗ', er.indexOf('няма смяна') < 0, er.slice(0, 300));
    const nx = n.w.grCalc.rows.filter(x => x.staff.id === 'a')[0], P = E.prepare(n.w.grData.setup);
    ok('…на телефона — „извън договора“, не „няма смяна“', /извън договора/.test(n.w.grMobCodeText(P, nx, 19, '8')) && /няма смяна/.test(n.w.grMobCodeText(P, Object.assign({}, nx, { pairOut: {} }), 19, '8')), n.w.grMobCodeText(P, nx, 19, '8'));
    realClick(n.w, n.doc.getElementById('gr-official-btn')); await ticks(2);
    const ri = n.w.grVisible.findIndex(x => x.id === 'a'), oc = n.doc.getElementById('gr-c-' + ri + '-19');
    ok('…в официалния денят е празен', !!oc && oc.textContent.replace('▾', '').trim() === '', oc && oc.textContent);
  }
  report();
})().catch(e => { ok('тестът не хвърля', false, e && e.stack); report(); });
