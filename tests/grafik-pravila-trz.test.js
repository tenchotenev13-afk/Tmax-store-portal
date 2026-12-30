/* Работен график — правилата по поправките на ТРЗ за 01.2027 (решения на Тенчо 30.12.2026, сесия grafik-pravila-trz):
   А) скъсен дълъг ден → Д3/З, не Д4/З / Д1/З;  Б) неделя при 8 ч. → Д6/3, един отваря на Д6/2;
   В) отсъствие на официален празник → почивка;  Г) „само първа смяна“;  Д) до 56 официални часа на седмица, месецът — същият.
   Подаден месец без trz_week — както досега; с него — по снимката. Измислени хора; буквите на „Шумен“ са истински ред без име.
   Мутации — claude/log/2026-12-30-grafik-pravila-trz.md. Сървърът — handler.test.ts (Deno).
   node tests/grafik-pravila-trz.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const { boot, ok, section, report, ticks, realClick } = require('../.claude/skills/tmax-jsdom-test/harness');
const ROOT = path.resolve(process.argv[2] || '.');
const E = require(path.join(ROOT, 'grafik-engine.js'));
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));
const clone = o => JSON.parse(JSON.stringify(o));
const YM = '2027-01', STORE = 'Кърджали', M = E.monthInfo(YM, []);

/* Картата — както е на живо от 23.12.2026: З1 → Д5/З, З2 → Д4/З, лято → Д4/Л, неделя → Д6/1. */
const ro = (letter, day_kind, code, ih) => ({ letter, day_kind, code, hours_per_day: null, internal_hours: ih });
const LM = ET.setups['2026-11'].letter_map.filter(l => l.letter !== 'ЗД' && l.letter !== 'ЗД/1');
['ЗД', 'ЗД/1'].forEach(L => LM.push(ro(L, 'З1', 'Д5/З', 10.5), ro(L, 'З2', 'Д4/З', 10), ro(L, 'Л', 'Д4/Л', 11), ro(L, 'Н', 'Д6/1', 9)));
const setup = (o) => Object.assign(clone(ET.setups['2026-11']), { season: 'З1', letter_map: clone(LM), extra_days: [], day_codes: [], hours_codes: [], missing: [], sectors: [],
  company: { name: 'Т', eik: '1', addr: 'С' }, store: { blank_name: 'Т' }, approver: 'У' }, o || {});
const P = E.prepare(setup()), HRS = c => E.codeHours(P, c, 8);
const SUN = [3, 10, 17, 24, 31], UN = { under_norm_ok: true, under_norm_reason: 'тест' };
const put = (map, n) => { const a = new Array(n || 31).fill(''); Object.keys(map).forEach(d => { a[d - 1] = map[d]; }); return a; };
const days = (ds, L) => { const o = {}; ds.forEach(d => { o[d] = L; }); return o; };
const weekdays = L => M.dates.map((d, i) => M.dow[i] <= 5 && !M.holiday[i] ? L : '');
const person = (id, letters, more, locked) => ({ staff: Object.assign({ id, short_name: id, hours_per_day: 8, sort_order: 0 }, more || {}), letters, locked: locked || {} });
const month = (rows, s, prev, opts, ym) => E.computeMonth(s || setup(), ym || YM, rows, prev || null, opts);
const weeks = x => { const w = []; x.codes.forEach((c, i) => { const k = Math.floor((i + M.dow[0] - 1) / 7); w[k] = (w[k] || 0) + HRS(c); }); return w; };
const sum = x => x.codes.reduce((t, c) => t + HRS(c), 0);
const at = (c, d) => c.rows.map(x => x.codes[d - 1] || '·').join(' ');
// Истинските редове от Шумен (без имена): седмицата 4–10 е 58 ч.; вторият — 61,5 в 11–17.
const Z = 'ЗД/1', SH1 = put(Object.assign(days([4, 5, 8, 9, 13, 14, 15, 18, 19, 22, 23, 26, 30, 31], Z), { 6: '7', 7: '7' }));
const SH2 = put(Object.assign(days([4, 5, 7, 11, 12, 13, 15, 16, 17, 20, 25, 26, 30, 31], Z), { 22: 'П', 28: 'П' }));
const snapRows = (c, x) => c.rows.map(r => Object.assign({ staff_id: r.staff.id, codes: r.codes.slice(), trz_rules: true, trz_days: true, regime_shifts: true, trz_week: true,
  first_shift: r.staff.first_shift_only === true, week_prev: r.weekPrev }, x || {}));

(async () => {
  section('А) Скъсен дълъг ден → Д3/З');
  {
    const x = month([person('a', weekdays('ЗД'), { sort_order: 1 })]).rows[0], n = x.codes.reduce((o, c) => { o[c] = (o[c] || 0) + 1; return o; }, {});
    ok('само ЗД (20 дни, 210 ч.): 160, никъде Д4/З и Д1/З, всичко е Д3/З', x.official === 160 && !n['Д4/З'] && !n['Д1/З'] && n['Д3/З'] === 20, JSON.stringify(n));
    const mx = weekdays('П'); [4, 5, 11, 12, 18, 19, 25, 26].forEach(d => { mx[d - 1] = 'ЗД'; });
    const w = month([person('a', mx)]).rows[0], cw = w.changed.filter(c => c.from === 'Д5/З');
    ok('П и 8 × ЗД, без махнат ден: скъсените — Д3/З', w.official === 160 && !w.removed.length && cw.length === 8 && cw.every(c => c.to === 'Д3/З'), JSON.stringify(cw));
    const wf = month([person('a', mx, { first_shift_only: true })]).rows[0];
    ok('…при „само първа смяна“ — Д1/З', wf.official === 160 && wf.codes.every(c => !c || c === 'Д1/З'), wf.codes.join(' '));
    // Над нормата и след всички ходове → маха се цял ден; и тогава скъсените са Д3/З.
    const L = weekdays('ЗД'); SUN.concat([9, 16]).forEach(d => { L[d - 1] = 'ЗД'; });
    const y = month([person('a', L)]).rows[0], cut = y.changed.filter(c => c.from === 'Д5/З' && c.to);
    ok('с махнати дни: също Д3/З, без Д1/З и Д4/З', y.removed.length > 0 && cut.length > 0 && cut.every(c => c.to === 'Д3/З') && y.codes.indexOf('Д1/З') < 0 && y.codes.indexOf('Д4/З') < 0, JSON.stringify([y.removed, cut]));
    const z = month([person('a', weekdays('ЗД'))], setup({ season: 'З2' })).rows[0];
    ok('Зима II: Д4/З е пълният ден там — остава; скъсеният е Д2/З', z.codes.indexOf('Д3/З') < 0 && z.codes.indexOf('Д2/З') >= 0 && z.official === 160, z.codes.join(' '));
  }

  section('Б) Неделя при 8 ч. — до затваряне');
  {
    const L = l => put(days([3, 10, 17], l)), ids = ['ЗД', 'П', 'В', 'М', '8', 'К'], rows = () => ids.map(l => person(l, L(l), UN));
    const c = month(rows());
    ok('ЗД Д6/1, П / В / М / 8 / К — Д6/3', SUN.slice(0, 3).every(d => at(c, d) === 'Д6/1 Д6/3 Д6/3 Д6/3 Д6/3 Д6/3'), at(c, 3));
    ok('числото 8 с код от „Смени“ (Д6/2) — също Д6/3', month([person('z', L('ЗД'), UN), person('a', L('8'), UN)], setup({ hours_codes: [{ hours: 8, day_kind: 'Н', code: 'Д6/2' }] })).rows[1].codes[2] === 'Д6/3');
    // Никой не отваря → един на Д6/2.
    const q = month(['a', 'b', 'c'].map(i => person(i, L('П'), UN)));
    ok('без ЗД: точно един на Д6/2, по ред', [3, 10, 17].map(d => at(q, d)).join(' | ') === 'Д6/2 Д6/3 Д6/3 | Д6/3 Д6/2 Д6/3 | Д6/3 Д6/3 Д6/2', [3, 10, 17].map(d => at(q, d)).join(' | '));
    ok('…„М“ преди „П“, „В“ — накрая', at(month([person('v', L('В'), UN), person('p', L('П'), UN), person('m', L('М'), UN)]), 3) === 'Д6/3 Д6/3 Д6/2' && at(month([person('v', L('В'), UN), person('p', L('П'), UN)]), 3) === 'Д6/3 Д6/2');
    ok('…сам човек остава до затваряне (Д6/3)', at(month([person('p', L('П'), UN)]), 3) === 'Д6/3' && at(month([person('v', L('В'), UN)]), 3) === 'Д6/3');
    ok('…4-часовият от 08:00 отваря — никой не се мести', at(month([person('h', L('П'), { hours_per_day: 4 }), person('p', L('П'), UN)]), 3) === 'Д5/1 Д6/3');
    ok('…командированият не отваря', at(month([person('k', L('К'), UN), person('p', L('П'), UN), person('q', L('П'), UN)]), 3) === 'Д6/3 Д6/2 Д6/3' && at(month([person('k', L('К'), UN), person('p', L('П'), UN)]), 3) === 'Д6/3 Д6/3');
    ok('…заключеният ден не се мести', at(month([person('l', L('П'), UN, { 3: 'Д6/3' }), person('p', L('П'), UN)]), 3) === 'Д6/3 Д6/2');
    const sw = weekdays('П'); [5, 6].forEach(d => { sw[d - 1] = ''; }); sw[8] = 'П'; sw[30] = 'ЗД';
    const s1 = month([person('a', sw)]).rows[0]; ok('изравняването сваля неделята Д6/1 на Д6/3, не на Д6/2', s1.official === 160 && s1.codes[30] === 'Д6/3', s1.official + ' ' + s1.codes[30]);
    ok('часовете и „жълтото“ — без промяна от отварянето', q.rows.every(x => sum(x) === 24 && x.official === 24 && !x.changed.length));
    const su = E.computeMonth(setup({ season: 'Л' }), '2027-06', [person('a', put({ 6: 'П' }, 30), UN), person('b', put({ 6: 'П' }, 30), UN)], null).rows;
    ok('лято: същото — един Д6/2, другият Д6/3', su.map(x => x.codes[5]).sort().join() === 'Д6/2,Д6/3', su.map(x => x.codes[5]).join());
  }

  section('В) Отсъствие на официален празник → почивка');
  ['О', 'Б'].forEach(a => {
    const x = month([person('a', put(Object.assign({}, days([1, 4, 5], a), days([6, 7, 8], 'П'))), UN)]).rows[0];
    ok(a + ' на 1.01 → празно; на 4.01 — ' + a, x.codes[0] === '' && x.codes[3] === a, x.codes.slice(0, 5).join('|'));
  });
  {
    const m = month([person('a', [], { maternity_from: '2026-09-01' }), person('b', weekdays('П'))]).rows.filter(x => x.staff.id === 'a')[0];
    ok('майчинство по датите: 1.01 е празно, 4.01 — Майч', !!m && !m.codes[0] && m.codes[3] === 'Майч', m && m.codes.slice(0, 5).join('|'));
  }

  section('Г) „Само първа смяна“');
  {
    const L = weekdays('П'), F = { first_shift_only: true };
    const c = month([person('f', L, F), person('a', L), person('b', L), person('c', L)]);
    ok('П → Д1/З цял месец, 160 ч.', c.rows[0].codes.every(k => !k || k === 'Д1/З') && c.rows[0].official === 160, c.rows[0].codes.join(' '));
    ok('другите се делят без него: всеки ден 3-ма → 2 + 1 или 1 + 2', M.dates.every((d, i) => !L[i] || [1, 2].indexOf(c.rows.slice(1).filter(x => x.codes[i] === 'Д3/З').length) >= 0));
    const all = month(['f', 'a', 'b'].map(i => person(i, L, F))); ok('всички с отметка → всички първа', all.rows.every(x => x.codes.every(k => !k || k === 'Д1/З')));
    ok('без отметка — както досега (има втора)', month([person('f', L), person('a', L)]).rows[0].codes.indexOf('Д3/З') >= 0);
    const z = month([person('f', weekdays('ЗД'), F)]).rows[0]; ok('скъсеният му дълъг ден е Д1/З, не Д3/З', z.official === 160 && z.codes.indexOf('Д3/З') < 0 && z.codes.indexOf('Д1/З') >= 0, z.codes.join(' '));
    ok('4 ч. → Д5/1; буквата „В“ остава втора', month([person('f', L, Object.assign({ hours_per_day: 4 }, F))]).rows[0].codes[3] === 'Д5/1' && month([person('f', put({ 4: 'В' }), Object.assign({}, F, UN))]).rows[0].codes[3] === 'Д3/З');
    const su = E.computeMonth(setup({ season: 'Л' }), '2027-06', [person('f', put(days([1, 2, 3], 'П'), 30), Object.assign({}, F, UN)), person('a', put(days([1, 2, 3], 'П'), 30), UN)], null).rows[0];
    ok('лято: Д1/Л', su.codes.slice(0, 3).join() === 'Д1/Л,Д1/Л,Д1/Л', su.codes.slice(0, 3).join());
  }

  section('Д) До 56 официални часа на седмица');
  {
    const was = E.computeMonth(E.filedRules(setup(), []), YM, [person('a', SH1)], null).rows[0], now = month([person('a', SH1)]).rows[0];
    ok('(данни) Шумен по старите правила: седмицата 4–10.01 е 58 ч., месецът 159', weeks(was)[1] === 58 && was.official === 159, weeks(was).join() + ' ' + was.official);
    ok('Шумен: всички седмици ≤ 56, месецът — същите 159', weeks(now).every(w => w <= 56) && now.official === 159 && sum(now) === 159 && now.diff === was.diff, weeks(now).join() + ' ' + now.official);
    ok('…същите дни на работа и почивка, без бележка', now.codes.every((c, i) => !!c === !!was.codes[i]) && !now.weekOver.length);
    ok('…changed сочи точно разликата от буквите', now.changed.every(c => now.before[c.day - 1] === c.from && now.codes[c.day - 1] === c.to) && now.codes.every((c, i) => c === now.before[i] || now.changed.some(q => q.day === i + 1)));
    const w2 = E.computeMonth(E.filedRules(setup(), []), YM, [person('a', SH2)], null).rows[0], n2 = month([person('a', SH2)]).rows[0];
    ok('61,5 ч., точно 160 не става → до 3 ч. под нормата, никога над', Math.max.apply(null, weeks(w2)) === 61.5 && weeks(n2).every(w => w <= 56) && n2.official >= 157 && n2.official <= 160 && E.normOk(n2.diff) && !n2.weekOver.length, weeks(n2).join() + ' ' + n2.official);
    // Не може: шест заключени дълги дни в една седмица → спира с име и седмица.
    const lk = {}; [4, 5, 6, 7, 8, 9].forEach(d => { lk[d] = 'Д5/З'; });
    const h = month([person('a', weekdays('П').map((l, i) => i === 8 ? 'П' : l), {}, lk)]).rows[0];
    ok('заключени 63 ч.: остават, weekOver без soft', h.weekOver.length === 1 && h.weekOver[0].hours === 63 && !h.weekOver[0].soft && h.weekOver[0].from === 3 && h.weekOver[0].to === 9, JSON.stringify(h.weekOver));
    ok('…текстът: часовете и седмицата', E.weekMsg(M, h.weekOver[0]).indexOf('63 официални ч. в седмицата 04.01–10.01') === 0, E.weekMsg(M, h.weekOver[0]));
    // Предходният месец: 28–31.12 са 4 × 10,5 = 42 ч. (31.12 — празничен код) + 1–3.01.
    const prev = L => ({ setup: setup(), ym: '2026-12', rows: { a: { letters: put(days(L, 'ЗД')), locked: { 28: 'Д5/З', 29: 'Д5/З', 30: 'Д5/З', 31: 'Д5/З' } } }, snap: null, old_trz: false });
    const base = weekdays('П'); base[1] = 'ЗД'; base[2] = 'ЗД'; base[28] = ''; base[27] = '';
    const p1 = month([person('a', base)], null, prev([28, 29, 30, 31])).rows[0], p0 = month([person('a', base)]).rows[0];
    ok('с предходния месец: 42 ч. се броят', p1.weekPrev === 42 && p0.weekPrev === 0, p1.weekPrev + '');
    ok('…и се вижда като предупреждение в реда', p1.warnings.some(w => w.type === 'off_week_over_56' && w.soft === true) && !p0.warnings.some(w => w.type === 'off_week_over_56'));
    const sn = put({ 28: 'Д1/З', 29: 'Д1/З', 30: 'Д1/З' }), ps = Object.assign(prev([28, 29, 30, 31]), { snap: { a: sn } });
    ps.setup = E.setupFor(setup(), true, [{ staff_id: 'a', codes: sn, trz_rules: true, regime_shifts: true, trz_week: true }]);
    ok('…подаден предходен месец: часовете са от снимката му (24), не от буквите', month([person('a', base)], null, ps).rows[0].weekPrev === 24, month([person('a', base)], null, ps).rows[0].weekPrev + '');
    ok('…невъзможно заради отработеното → само предупреждение (soft), часовете — най-малкото', p1.weekOver.length === 1 && p1.weekOver[0].soft === true && p1.weekOver[0].hours < 42 + weeks(p0)[0] + 0.01 && p1.official === p0.official, JSON.stringify([p1.weekOver, weeks(p0)[0]]));
    // „Корекция“ от 8.01: отработените 4–7.01 не се пипат; става ли — местят се следващите дни, не става ли — предупреждение.
    const fz = (cs, to) => { const o = { a: {} }; for (let d = 1; d <= to; d++) o.a[d] = cs[d - 1]; return { frozen: o }; };
    const k1 = month([person('a', SH1)], null, null, fz(was.codes, 7)).rows[0];
    ok('корекция от 8.01: дните до 7-и както са, седмицата ≤ 56', k1.codes.slice(0, 7).join() === was.codes.slice(0, 7).join() && weeks(k1)[1] <= 56 && !k1.weekOver.length, weeks(k1).join());
    const k2 = month([person('a', SH1)], null, null, fz(was.codes, 10)).rows[0];
    ok('…цялата седмица е отработена → 58 остава, само предупреждение', weeks(k2)[1] === 58 && k2.weekOver.length === 1 && k2.weekOver[0].soft === true, JSON.stringify(k2.weekOver));
    ok('4 ч. договор — извън правилото', month([person('a', weekdays('П'), { hours_per_day: 4 })]).rows[0].weekOver.length === 0);
  }

  section('Подаден месец — по снимката');
  {
    const rows = () => [person('a', SH1), person('b', SH2), person('f', weekdays('П'), { first_shift_only: true }), person('g', weekdays('П')), person('h', put(days([3, 10], 'П')), UN), person('z', weekdays('ЗД'), { first_shift_only: true })];
    const c = month(rows()), filed = (sr, s, rr) => E.computeMonth(E.setupFor(s || setup(), true, sr), YM, rr || rows(), null, E.filedOpts({ hours_fill: true, rows: sr }));
    const codes = q => JSON.stringify(q.rows.map(x => [x.codes, x.official, x.changed]));
    ok('подаден по новите правила — отваря се точно както е подаден', codes(filed(snapRows(c))) === codes(c));
    ok('…и след махане на отметката', codes(filed(snapRows(c), setup(), rows().map(r => { delete r.staff.first_shift_only; return r; }))) === codes(c));
    const old = snapRows(c).map(r => { const o = Object.assign({}, r); ['trz_week', 'trz_sun', 'first_shift', 'week_prev'].forEach(k => delete o[k]); return o; });
    const o1 = filed(old), oa = o1.rows[0];
    ok('подаден преди 30.12 (без trz_week) — старите правила: 58 ч., без отметка', weeks(oa)[1] === 58 && o1.rows.every(x => !x.weekOver.length), weeks(oa).join());
    ok('…setup-ът на екрана не е променен', (() => { const s = setup(); E.setupFor(s, true, snapRows(c)); return s.filed_rules === undefined; })());
  }

  /* ── Екранът ── */
  const user = { id: 'u', email: 'admin@temax.bg', display_name: 'admin', role: 'admin', store_name: 'Централен офис' };
  const S = { calls: [], staff: [], letters: {}, locked: {}, setup: setup() };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user, data: {}, confirm: true, globals: { currentSession: 's.s' } });
  h.w.localStorage.setItem('gr-grid-group', 'flat');
  const srv = b => {
    S.calls.push(clone(b));
    if (b.action === 'me') return { kind: S.kind || 'admin', can_admin: (S.kind || 'admin') === 'admin', name: 'x', email: user.email, unlocked: true, pin: { state: 'set' }, can_approve: true, stores: [{ name: STORE, can_edit: true, in_scope: true }] };
    if (b.action === 'load_month') return { store: b.store, month: b.month, can_edit: true, status: 'draft', staff: clone(S.staff), rows: S.staff.map(s => ({ staff_id: s.id, letters: S.letters[s.id], locked: S.locked[s.id] || {} })), prev_rows: [], setup: S.setup, month_row: null, fixes: [], fix_names: {} };
    if (b.action === 'staff_list') return { store: STORE, staff: clone(S.staff), sectors: [] };
    if (b.action === 'staff_save') { S.staff.forEach(s => { if (s.id === b.id) Object.assign(s, b.fields); }); return { staff: { id: b.id } }; }
    if (b.action === 'overview') return { month: b.month, stores: [{ store: STORE, status: 'draft' }], no_company: [] };
    return { rows: [], staff: [] };
  };
  const orig = h.w.fetch;
  h.w.fetch = function (u, i) {
    if (String(u).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(Object.assign({ ok: true }, srv(JSON.parse(i.body)))) });
  };
  const st = (id, name, x) => Object.assign({ id, store_name: STORE, short_name: name, full_name: name, contract_title: 'Р', hours_per_day: 8, sort_order: 1, hired_on: null, left_on: null, first_shift_only: false }, x || {});
  S.staff = [st('a', 'Ана'), st('f', 'Филип', { first_shift_only: true })]; S.letters = { a: SH1, f: weekdays('П') };
  h.w.grMonth = YM; await h.w.loadGrafik(); await ticks(6);
  h.w.grMonth = YM; h.w.grView = 'grid'; h.w.grStore = STORE;
  const load = async () => { await h.w.grLoadMonth(); await ticks(6); };
  await load();
  const issues = () => JSON.stringify(h.w.grSubmitIssueList());

  section('Екран: подаване');
  {
    const s = clone(h.w.grSnapshot()), a = s.rows.filter(r => r.staff_id === 'a')[0], f = s.rows.filter(r => r.staff_id === 'f')[0];
    ok('снимката носи правилата: trz_week, first_shift, week_prev', a.trz_week === true && a.first_shift === false && a.week_prev === 0 && f.first_shift === true, JSON.stringify([a.trz_week, f.first_shift]));
    ok('Шумен: „Подай“ не спира за седмицата', issues().indexOf('в седмицата') < 0, issues());
    S.locked.a = { 4: 'Д5/З', 5: 'Д5/З', 6: 'Д5/З', 7: 'Д5/З', 8: 'Д5/З', 9: 'Д5/З' }; await load();
    ok('63 ч. заключени → спира с човека и седмицата', issues().indexOf('63 официални ч. в седмицата 04.01–10.01') >= 0 && issues().indexOf('Ана') >= 0, issues());
    S.locked = {}; await load();
  }
  section('Екран: отметката в „👥 Персонал“');
  {
    h.w.grSetView('staff'); await ticks(8);
    const row = id => h.doc.getElementById('gr-st-' + id);
    ok('списъкът: знак само при човека с отметка', !!row('f').querySelector('.gr-st-first') && !row('a').querySelector('.gr-st-first'));
    h.w.grStaffOpen('a'); await ticks(2);
    const cb = h.doc.getElementById('gr-sf-first'); ok('формата: отметката е празна и достъпна', !!cb && !cb.checked && !cb.disabled);
    cb.checked = true;
    const save = Array.from(h.doc.querySelectorAll('#gr-staff-modal button')).filter(b => /grStaffSave/.test(b.getAttribute('onclick') || ''))[0];
    realClick(h.w, save, '💾'); await ticks(8);
    const c = S.calls.filter(q => q.action === 'staff_save').pop(); ok('записът праща first_shift_only: true', !!c && c.id === 'a' && c.fields.first_shift_only === true, JSON.stringify(c));
    h.w.grStaffOpen('f'); await ticks(2); ok('заварената отметка се вижда', h.doc.getElementById('gr-sf-first').checked === true); h.w.closeModal('gr-staff-modal');
  }
  report();
})();
