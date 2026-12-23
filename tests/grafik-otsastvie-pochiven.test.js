/* Работен график — отпуск / отсъствие по молба (О, НО / Н, С, Д, А) не се въвежда в събота, неделя и официален празник
   (решение на Тенчо 23.12.2026; сесия grafik-trz-pravila-norma). Б и Майч (по документ) — може, със сив ред.
   Правилото е ТЕКСТ В ТЕКСТ в grafik.js и grafik-api/rest-rule.js и съвпада с празниците на GrafikEngine. Екранът: клетка,
   списък, поставяне, попълване, „✎ Промени“, „➕ Период“, „✅ Днес“, „Уточни“; завареното не се пипа. Сървърът —
   supabase/functions/grafik-api/handler.test.ts („почивен ден: …“).
   node tests/grafik-otsastvie-pochiven.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const ET = JSON.parse(read('tests/fixtures/grafik-etalon.json'));
const E = require(path.join(ROOT, 'grafik-engine.js'));
const UI = read('grafik.js'), RULE = read('supabase/functions/grafik-api/rest-rule.js'), HANDLER = read('supabase/functions/grafik-api/handler.ts');
const fn = (src, name) => { const i = src.indexOf('function ' + name + '('); return i < 0 ? '' : src.slice(i, src.indexOf('\n}', i) + 2); };
const NO = 'Отпуска / отсъствие по молба не се пише в почивен или празничен ден — денят остава почивка.';
const DOC = 'В официалния график се отразяват само работните дни.';
const YM = '2027-01';   // 1.01 — петък, празник; 2, 3, 9, 10 — събота / неделя; 4, 5 — делници
const SETUP = Object.assign({}, ET.setups['2026-11'], { season: 'З1', extra_days: [], day_codes: [], hours_codes: [], missing: [], sectors: [], company: { name: 'Д', eik: '1', addr: 'а' }, store: { blank_name: 'б' }, approver: 'у' });
const MGR = { id: 'u-mgr', email: 'mgr.k@temax.bg', display_name: 'Управител', role: 'manager', store_name: 'Кърджали' };
const mk = (id, n) => ({ id, store_name: 'Кърджали', short_name: n.toUpperCase(), full_name: n + ' Тест', contract_title: 'продавач', hours_per_day: 8, sort_order: 1, left_on: null });
const STAFF = [mk('s1', 'Анна'), mk('s2', 'Борис')];

async function env(status) {
  const S = { calls: [], status: status || 'draft', changes: [], letters: { s1: new Array(31).fill(''), s2: new Array(31).fill('') }, period: null, codes: {}, fixes: [], pair: false };
  S.letters.s2[1] = 'О';   // заварено: О в събота 2.01
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: MGR, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  h.w.localStorage.setItem('gr-grid-group', 'flat');
  const orig = h.w.fetch;
  const handle = b => {
    S.calls.push(b);
    if (b.action === 'me') return { ok: true, kind: 'manager', can_admin: false, name: 'У', email: MGR.email, unlocked: true, stores: [{ name: 'Кърджали', can_edit: true, in_scope: true }] };
    if (b.action === 'load_month') return { ok: true, store: b.store, month: b.month + '-01', can_edit: S.status === 'draft', can_reopen: false, status: S.status,
      month_row: S.status === 'draft' ? null : { id: 'm-1', store_name: b.store, month: b.month + '-01', status: S.status, snapshot: { rows: STAFF.map(s => ({ staff_id: s.id, full_name: s.full_name, hours_per_day: 8, trz_rules: true, trz_days: true, codes: (S.codes[s.id] || new Array(31).fill('')).slice() })), header: {} } },
      staff: STAFF.map((s, i) => Object.assign({}, s, S.pair ? { pair_id: 'pp', pair_part: i + 1 } : {})), rows: STAFF.map(s => ({ staff_id: s.id, letters: S.letters[s.id].slice(), locked: {} })), prev_month: null, setup: JSON.parse(JSON.stringify(SETUP)), fixes: S.fixes.map(f => Object.assign({}, f)), fix_names: {}, can_fix: false };
    if (b.action === 'changes_list') return { ok: true, rows: S.changes.map(c => Object.assign({}, c)), names: {}, trip_stores: [] };
    if (b.action === 'changes_period_save') return Object.assign({ ok: true }, S.period);
    return { ok: true };
  };
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const r = handle(JSON.parse(init.body));
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(r) });
  };
  h.w.grMonth = YM; h.S = S;
  await guard('loadGrafik()', () => h.w.loadGrafik()); await ticks(6);
  if (S.status !== 'draft') { await h.w.grChLoad(); await ticks(3); }
  h.toasts = []; h.w.toast = (t, c) => h.toasts.push([t, c]);
  h.last = () => (h.toasts[h.toasts.length - 1] || [''])[0];
  h.L = (id, d) => ((h.w.grRows[id] || {}).letters || [])[d - 1] || '';
  h.at = (r, d) => { h.w.grSel = { r, d: d - 1 }; h.w.grAnc = null; };
  h.set = (id, val) => { h.doc.getElementById(id).value = val; };
  h.sent = a => S.calls.filter(c => c.action === a);
  return h;
}

(async () => {
  section('1. Правилото: текст в текст със сървъра и същите празници като GrafikEngine');
  ['grRestAbs', 'grRestNo', 'grRestDate'].forEach(n => ok(n + ' — еднакъв текст', !!fn(UI, n) && fn(UI, n) === fn(RULE, n)));
  ok('handler.ts го внася и текстът на отказа е същият', /import \{ grRestAbs, grRestNo \} from "\.\/rest-rule\.js";/.test(HANDLER) && HANDLER.indexOf('REST_ABS_TXT = "' + NO + '"') > 0 && UI.indexOf("GR_REST_ABS_TXT = '" + NO + "'") > 0);
  const sb = {}; vm.runInNewContext(RULE.replace(/^export\s*\{[^}]*\};?\s*$/m, '') + '\nthis.a=grRestAbs;this.d=grRestDate;', sb);
  let bad = [], n = 0;
  for (let y = 2024; y <= 2040; y++) for (let m = 1; m <= 12; m++) {
    const M = E.monthInfo(y + '-' + (m < 10 ? '0' : '') + m, []);
    M.dates.forEach((d, i) => { n++; if (sb.d(d) !== (M.dow[i] > 5 || !!M.holiday[i])) bad.push(d); });
  }
  ok('2024–2040: всеки ден като в GrafikEngine (' + n + ')', n > 6000 && !bad.length, bad.slice(0, 5).join());
  ok('О, НО, Н, С, Д, А — отказ; Б, Майч, О4, П, почивка — не', ['О', 'НО', 'Н', 'С', 'Д', 'А'].every(a => sb.a('2027-01-02', a) && !sb.a('2027-01-04', a)) && !['Б', 'Майч', 'О4', 'П', 'почивка', ''].some(a => sb.a('2027-01-02', a)));

  section('2. Клетка, списък, поставяне, попълване');
  const h = await env();
  h.at(0, 2); h.w.grEdit = 'О'; h.w.grCommitEdit();
  ok('О в събота → отказ с текста, клетката е празна', h.L('s1', 2) === '' && h.last() === NO, h.last());
  h.at(0, 1); h.w.grEdit = 'НО'; h.w.grCommitEdit();
  ok('НО на 1.01 (празник) → отказ', h.L('s1', 1) === '' && h.toasts.length === 2 && h.last() === NO);
  h.at(0, 4); h.w.grEdit = 'О'; h.w.grCommitEdit();
  ok('О в понеделник 4.01 → приема се', h.L('s1', 4) === 'О' && h.toasts.length === 2);
  h.at(0, 3); h.w.grEdit = 'Б'; h.w.grCommitEdit();
  ok('Б в неделя → приема се, със сивия ред', h.L('s1', 3) === 'Б' && h.last() === DOC && h.toasts[h.toasts.length - 1][1] === '#64748b', h.last());
  h.w.grDropOpen(0, 1); h.set('gr-drop-sel', 'О'); h.w.grDropPick();
  ok('от списъка: О в събота → отказ', h.L('s1', 2) === '' && h.last() === NO);
  h.at(0, 8); h.w.grPasteText('О\tО\tО\tО\tО');   // 8 пет, 9 сб, 10 нед, 11 пон, 12 вт
  ok('поставяне пет–вт: само 8, 11 и 12; казва 09.01 и 10.01', ['О', '', '', 'О', 'О'].join() === [8, 9, 10, 11, 12].map(d => h.L('s1', d)).join() && /Поставени 3/.test(h.last()) && /Пропуснати: 2 \(09\.01, 10\.01\)/.test(h.last()) && h.last().indexOf(NO) > 0, h.last());
  h.w.grSel = { r: 0, d: 14 }; h.w.grAnc = { r: 0, d: 17 }; h.w.grPasteText('О');   // 15 пет – 18 пон
  ok('една стойност в избрани клетки: 15 и 18, без 16 и 17', ['О', '', '', 'О'].join() === [15, 16, 17, 18].map(d => h.L('s1', d)).join() && /16\.01, 17\.01/.test(h.last()), h.last());
  h.w.grFill = { r0: 0, r1: 0, d0: 17, d1: 17, to: 24 }; h.w.grFillEnd();   // 18 → 25
  ok('попълване 18 → 25.01: без 23 и 24', [19, 20, 21, 22, 25].every(d => h.L('s1', d) === 'О') && h.L('s1', 23) === '' && h.L('s1', 24) === '' && /23\.01, 24\.01/.test(h.last()), h.last());
  h.at(0, 30); h.w.grPasteText('Б');
  ok('Б в събота с поставяне → приема се, сивият ред е в съобщението', h.L('s1', 30) === 'Б' && h.last().indexOf(DOC) > 0, h.last());
  ok('завареното О в събота (Борис, 2.01) не е пипнато', h.L('s2', 2) === 'О');
  h.at(1, 4); h.w.grEdit = 'П'; h.w.grCommitEdit(); await h.w.grFlush();
  ok('…и редът му се записва с него', h.sent('save_rows').some(c => c.rows.some(r => r.staff_id === 's2' && r.letters[1] === 'О' && r.letters[3] === 'П')));

  section('3. „✎ Промени“ и „➕ Период“');
  const p = await env('approved');
  p.w.grChInWin = () => true;
  p.w.grChOpen('');
  const chg = async (day, a) => { p.set('gr-ch-staff', 's1'); p.set('gr-ch-day', String(day)); p.set('gr-ch-actual', a); p.set('gr-ch-reason', 'док 1'); p.w.grChTripShow(); await p.w.grChSave(''); };
  for (const [d, a] of [[2, 'О'], [1, 'О'], [3, 'Н'], [9, 'С'], [9, 'Д'], [9, 'А']]) {
    await chg(d, a); ok('Промени: ' + a + ' на ' + d + '.01 → отказ, без заявка', p.last() === NO && !p.sent('changes_save').length, p.last());
  }
  p.set('gr-ch-actual', 'Б'); p.w.grChTripShow();
  ok('Промени: Б в събота → сивият ред в прозореца', p.doc.getElementById('gr-ch-rest').textContent === DOC);
  p.set('gr-ch-day', '4'); p.w.grChPlannedShow();
  ok('…в делник го няма', p.doc.getElementById('gr-ch-rest').textContent === '');
  await chg(9, 'Б');
  ok('…и се записва', p.sent('changes_save').length === 1 && p.sent('changes_save')[0].actual === 'Б');
  p.S.changes = [{ id: 'c1', staff_id: 's1', day: 9, actual: 'О', reason: 'стара', planned_letter: '', planned_code: '' }]; await p.w.grChLoad();
  p.w.grChOpen('c1'); p.set('gr-ch-reason', 'нова причина'); await p.w.grChSave('c1');
  ok('заварена промяна О в събота: основанието се сменя', p.sent('changes_save').length === 2 && p.sent('changes_save')[1].reason === 'нова причина', p.last());
  p.w.grPerOpen('');
  p.set('gr-per-staff', 's1'); p.set('gr-per-actual', 'О'); p.set('gr-per-from', YM + '-08'); p.set('gr-per-to', YM + '-12'); p.w.grPerRestShow();
  const rt = p.doc.getElementById('gr-per-rest');
  ok('Период О пет–вт: прозорецът казва 09.01 и 10.01', /09\.01, 10\.01\./.test(rt.textContent) && rt.textContent.indexOf(NO) > 0, rt.textContent);
  p.set('gr-per-actual', 'Б'); p.w.grPerRestShow();
  ok('Период Б: сивият ред', rt.textContent === DOC, rt.textContent);
  p.set('gr-per-actual', 'О'); p.set('gr-per-reason', 'молба');
  p.S.period = { period_id: 'x', days: 3, skipped: ['09', '10'].map(d => ({ staff_id: 's1', date: YM + '-' + d, why: 'почивен / празничен ден', rest: true })) };
  await p.w.grPerSave('');
  ok('след записа: 3 дни, прескочените с датите', /3 раб\. дни/.test(p.last()) && /09\.01, 10\.01/.test(p.last()), p.last());

  p.S.changes = [8, 9, 11].map(d => ({ id: 'q' + d, staff_id: 's1', day: d, actual: 'О', reason: 'м', planned_letter: 'П', planned_code: '', period_id: 'per-1' })); await p.w.grChLoad();
  p.w.grPerOpen('per-1');
  p.set('gr-per-to', YM + '-12'); p.w.grPerRestShow();
  ok('заварен период с 09.01 в него: прескача се само 10.01', /Прескачат се \(почивни \/ празнични\): 10\.01\./.test(p.doc.getElementById('gr-per-rest').textContent), p.doc.getElementById('gr-per-rest').textContent);

  section('4. „✅ Днес“ и „Уточни“');
  const day = (date, more) => { p.w.grAtt = { date, today: date, can_mark: true, can_resolve: true, filed: true, people: [Object.assign({ staff_id: 's1', name: 'Първи', planned_letter: 'П', on_shift: true, sector: 'х', mark: null, change: null }, more || {})], trip_stores: [], missing: [] }; p.w.grAttEdit = {}; p.w.grAttX = {}; p.toasts.length = 0; };
  p.w.grRender = () => {};
  day(YM + '-02'); p.w.grAttQuick('s1', 'О');
  ok('бутонът „О“ в събота → отказ', p.last() === NO && !p.w.grAttEdit.s1);
  p.w.grAttQuick('s1', 'Б');
  ok('„Б“ в събота → приема се, на реда е сивият ред', p.w.grAttEdit.s1.actual === 'Б' && p.w.grAttHtml().indexOf(DOC) > 0);
  const pick = a => { p.w.grAttOpen('s1'); p.doc.querySelector('#gr-att-modal input[value="absent"]').checked = true; p.set('gr-att-abs', a); p.w.grAttOptShow(); };
  day(YM + '-01'); pick('С'); p.w.grAttApply('s1');
  ok('прозорецът: С на 1.01 → отказ, остава отворен', p.last() === NO && !p.w.grAttEdit.s1 && !!p.doc.getElementById('gr-att-modal'));
  pick('Майч'); ok('Майч → сивият ред', p.doc.getElementById('gr-att-rest').textContent === DOC);
  p.w.grAttApply('s1'); ok('…и се приема', p.w.grAttEdit.s1.actual === 'Майч');
  day(YM + '-04'); p.w.grAttQuick('s1', 'О'); ok('О в понеделник → приема се', p.w.grAttEdit.s1.actual === 'О' && !p.toasts.length);
  day(YM + '-02', { mark: { state: 'absent', actual: 'О' }, change: { id: 'c', actual: 'О' } }); pick('О'); p.w.grAttApply('s1');
  ok('вече записаното О в събота минава', !p.toasts.length);
  day(YM + '-02', { mark: { state: 'unknown' } }); p.w.grAttResolveOpen('s1'); p.set('gr-att-res-abs', 'Н'); await p.w.grAttResolve('s1');
  ok('„Уточни“: Н в събота → отказ, без заявка', p.last() === NO && !p.sent('daily_resolve').length, p.last());

  section('5. Смяна в официалния за деня → разрешено; без смяна → отказ (решение на Тенчо 23.12.2026)');
  p.w.grRender = () => {};
  const cd = o => { const a = new Array(31).fill(''); Object.keys(o).forEach(d => { a[d - 1] = o[d]; }); return a; };
  const setS = async (codes, fixes, pair) => { Object.assign(p.S, { codes, fixes: fixes || [], pair: !!pair, changes: [], calls: p.S.calls }); await p.w.grLoadMonth(); await ticks(6); await p.w.grChLoad(); await ticks(2); p.S.calls.length = 0; p.toasts.length = 0; };
  const fx = (staff_id, d, code) => ({ id: 'f' + d, month_id: 'm-1', staff_id, day: d, code, prev_code: '', reason: 'п', created_by: 'x', updated_by: 'x' });
  const go = async (d, a) => { const n = p.sent('changes_save').length; p.w.grChOpen(''); await chg(d, a); return p.sent('changes_save').length > n; };
  await setS({ s1: cd({ 1: 'Д1/З', 10: 'Д6/1' }) });
  for (const a of ['С', 'О', 'Н', 'Д', 'А']) ok('Промени: ' + a + ' в неделя 10.01 със смяна Д6/1 → минава', await go(10, a), p.last());
  ok('…и на 1.01 (празник) със смяна Д1/З', await go(1, 'С'), p.last());
  ok('С в неделя 17.01 без смяна → отказ', !(await go(17, 'С')) && p.last() === NO, p.last());
  await setS({ s1: cd({ 10: 'О' }) });
  ok('официално отсъствие (О) в неделя не е смяна → отказ', !(await go(10, 'С')) && p.last() === NO, p.last());
  await setS({ s1: cd({ 10: 'Д6/1' }) }, [fx('s1', 10, ''), fx('s1', 17, 'Д6/1')]);
  ok('поправката на ТРЗ решава: махната смяна → отказ, сложена → минава', !(await go(10, 'С')) && p.last() === NO && await go(17, 'С'), p.last());
  await setS({ s2: cd({ 10: 'Д6/1' }) });
  ok('смяната на друг човек не важи', !(await go(10, 'С')));
  await setS({ s2: cd({ 10: 'Д6/1' }) }, [], true);
  ok('…но на другия му договор — важи', await go(10, 'С'), p.last());
  await setS({ s1: cd({ 10: 'Д6/1' }) });
  p.w.grPerOpen(''); p.set('gr-per-staff', 's1'); p.set('gr-per-actual', 'О'); p.set('gr-per-from', YM + '-08'); p.set('gr-per-to', YM + '-12'); p.w.grPerRestShow();
  const r2 = p.doc.getElementById('gr-per-rest').textContent;
  ok('Период: прескача се само 09.01 (на 10.01 има смяна)', /: 09\.01\./.test(r2) && r2.indexOf('10.01') < 0, r2);
  const sel = p.doc.getElementById('gr-per-staff'); sel.value = 's2'; H.fire(p.w, sel, 'change');
  ok('…смени ли се служителят, бележката се преизчислява', /09\.01, 10\.01/.test(p.doc.getElementById('gr-per-rest').textContent), p.doc.getElementById('gr-per-rest').textContent);
  const gd = p.w.grData; p.w.grData = null;   // „Днес“ на телефона е първият екран — графикът не е зареден; решава rest_ok от daily_get
  p.toasts.length = 0; day(YM + '-10', { rest_ok: true }); p.w.grAttQuick('s1', 'О');
  ok('Днес: О в неделя със смяна → минава', !!p.w.grAttEdit.s1 && p.w.grAttEdit.s1.actual === 'О' && !p.toasts.length, p.last());
  day(YM + '-17', { rest_ok: false }); p.w.grAttQuick('s1', 'О');
  ok('…rest_ok: false → отказ, и без зареден график', p.last() === NO && !p.w.grAttEdit.s1); p.toasts.length = 0; p.w.grData = gd;
  day(YM + '-10', { rest_ok: true, mark: { state: 'unknown' } }); p.w.grAttResolveOpen('s1'); p.set('gr-att-res-abs', 'С'); await p.w.grAttResolve('s1');
  ok('Уточни: С в неделя със смяна → заявката тръгва', p.sent('daily_resolve').length === 1 && p.sent('daily_resolve')[0].actual === 'С', p.last());
  day(YM + '-17'); p.w.grAttQuick('s1', 'О');
  ok('Днес: О в неделя без смяна → отказ', p.last() === NO && !p.w.grAttEdit.s1);
  report();
})();
