/* Работен график — логистичните складове: обекти с дружество (ТЦД 2), но без ВТР (26.12.2026, сесия grafik-skladove-hora).
   Складът е в избора на обект и в „🏬 Обекти“; месецът се отваря, хората се виждат, буквите се пишат; „📤 Подай“ е видим, но
   спрян с „няма правилник (ВТР) за ТЦД 2“; официалният, Excel за ТРЗ, „Днес“, „Промени“ и „Персонал“ не гърмят.
   Данните от сървъра (in_scope, no_vtr, отказът на submit) са заключени в supabase/functions/grafik-api/handler.test.ts.
   node tests/grafik-skladove.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));
const SK = 'Логистичен склад Добрич', NO = 'няма правилник (ВТР) за ТЦД 2';
const wait = ms => new Promise(r => setTimeout(r, ms));
/* setup на обект без ВТР — както го връща resolveSetup: без режим, кодове и букви. */
const NOVTR = { no_vtr: NO, company: { id: 'c2', name: '"ТЕМАКС ТЪРГОВСКИ ЦЕНТЪР ЗА ДОМА 2" ЕООД', eik: '206360338', mol: null, addr: null }, store: { blank_name: SK, address: null },
  approver: null, vtr_id: null, season: null, season_label: null, season_source: null, season_basis: null, codes: [], letter_map: [], extra_days: [], day_codes: [], hours_codes: [], sectors: [],
  positions: [{ id: 'p1', name: 'Мотокарист', sort_order: 1, daily_group: null, hidden: false }], missing: ['адрес на дружеството', 'утвърдил / ВТР'] };
const VR = Object.assign({}, F.setup, { extra_days: [], missing: [], sectors: [], no_vtr: null });
const person = i => ({ id: 's' + i, store_name: SK, short_name: 'Служител ' + i, full_name: 'Служител ' + i, contract_title: 'мотокарист', position: i === 1 ? 'Мотокарист' : null, sector_id: null, sort_order: i * 10, hours_per_day: 8,
  hired_on: null, left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false });

async function open(kind) {
  const S = { calls: [], rows: {} }, staff = [person(1), person(2)];
  const user = { id: 'u', email: 'u@temax.bg', display_name: 'Тест', role: 'admin', store_name: 'Централен офис' };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  const errs = [];
  h.w.addEventListener('error', e => errs.push(e.message));
  h.w.addEventListener('unhandledrejection', e => errs.push(String(e.reason)));
  h.w.localStorage.setItem('gr-grid-group', 'flat'); h.w.localStorage.setItem('gr-official', '0');
  const orig = h.w.fetch, ov = (n, x) => Object.assign({ store: n, state: 'draft||||', company: 'Х', status: null, staff: 2, active: 2, rows: 0, off_norm: null, changes: null, changes_open: null }, x);
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const b = JSON.parse(init.body), a = b.action; S.calls.push(b);
    let r = { ok: true, rows: [], names: {}, trip_stores: [], people: [], changes: [] };
    const edit = kind !== 'trz', sk = b.store === SK;
    if (a === 'me') r = { ok: true, kind, can_admin: kind === 'admin', name: 'Тест', email: user.email, unlocked: true, stores: [{ name: 'Враца', can_edit: edit, in_scope: true }, { name: SK, can_edit: edit, in_scope: true }, { name: 'Централен офис', can_edit: edit, in_scope: false }] };
    else if (a === 'overview') r = { ok: true, month: b.month + '-01', no_company: [], stores: [ov('Враца', {}), ov(SK, { no_vtr: NO, status: 'draft' })] };
    else if (a === 'load_month') r = { ok: true, store: b.store, month: b.month + '-01', can_edit: edit, state: 'draft||||', status: 'draft', month_row: null, staff: sk ? staff : [], setup: sk ? NOVTR : VR, prev_month: null, prev_rows: [], rows: Object.values(S.rows) };
    else if (a === 'staff_list') r = { ok: true, store: b.store, staff };
    else if (a === 'save_rows') { b.rows.forEach(x => { S.rows[x.staff_id] = x; }); r = { ok: true, derived: [], updated_at: '2027-01-05T08:00:00Z' }; }
    else if (a === 'egn_list') r = { ok: true, store: b.store, staff: staff.map(x => ({ id: x.id, full_name: x.full_name, contract_title: x.contract_title, egn: null })) };
    if (a === 'me' && kind === 'manager') r.stores = r.stores.filter(x => x.name === SK);   // общият акаунт на склада (as_manager)
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(r))) });
  };
  const mod = h.doc.getElementById('mod-grafik');
  mod.style.display = 'block';
  h.w.grStarted = true; h.w.grMonth = '2027-01';
  await guard('loadGrafik()', () => h.w.loadGrafik()); await ticks(8);
  const btn = t => Array.from(mod.querySelectorAll('button')).filter(x => x.textContent.indexOf(t) >= 0)[0];
  return { S, h, w: h.w, d: h.doc, mod, errs, btn,
    toast: () => { const t = h.doc.getElementById('toast'); return t ? t.textContent : ''; },
    n: a => S.calls.filter(c => c.action === a).length,
    click: async t => { const b = btn(t); ok('има бутон „' + t + '“', !!b); if (b) await guard('клик „' + t + '“', () => realClick(h.w, b)); await ticks(8); },
    pick: async v => { const s = h.doc.getElementById('gr-store'); s.value = v; h.w.eval('(function(){' + s.getAttribute('onchange') + '})').call(s); await ticks(10); } };
}

(async () => {
  section('1. Изборът и месецът на склада');
  const T = await open('admin');
  const opts = Array.from(T.d.querySelectorAll('#gr-store option')).map(o => o.value);
  ok('складът е в избора, „Централен офис“ — не', opts.join('|') === 'Враца|' + SK, opts.join('|'));
  await T.pick(SK);
  ok('месецът се отваря, без грешка', T.w.grStore === SK && !T.d.getElementById('gr-error') && !!T.d.getElementById('gr-grid'));
  ok('хората се виждат', /Служител 1/.test(T.mod.textContent) && /Служител 2/.test(T.mod.textContent));
  const box = T.d.getElementById('gr-missing');
  ok('лентата казва защо', !!box && box.textContent.indexOf('„Подай“ е спрян: ' + NO) >= 0, box && box.textContent);

  section('2. Писане и „Подай“');
  T.w.grSelect(0, 4);
  const g = T.d.getElementById('gr-grid'), e = { type: 'keydown', key: 'П', target: g, currentTarget: g, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, preventDefault() {}, stopPropagation() {} };
  T.w.eval('(function(event){' + g.getAttribute('onkeydown') + '})').call(g, e);
  await wait(950); await ticks(8);
  ok('буквата се записва', T.n('save_rows') === 1 && T.S.rows.s1 && T.S.rows.s1.letters[4] === 'П', JSON.stringify(T.S.rows));
  await T.click('📤 Подай'); await ticks(6);
  ok('„Подай“ е видим, но спрян с ясен текст', T.toast().indexOf('Не може да се подаде: ' + NO) >= 0, T.toast());
  ok('…нищо не е пратено и не е питано', T.n('submit') === 0 && !(T.h.calls.confirm || []).length);

  section('3. Останалите изгледи не гърмят');
  await T.click('Официален график');
  ok('официалният се рисува', !!T.d.getElementById('gr-grid'));
  await T.click('Excel за ТРЗ');
  ok('Excel за ТРЗ — отказ с причина, без грешка', /ВТР/.test(T.d.body.textContent) && !/не се направи/.test(T.toast()), T.toast());
  T.w.closeModal && T.d.querySelectorAll('.modal-bg.open').forEach(m => T.w.closeModal(m.id));
  await T.click('✎ Промени');
  await T.click('👥 Персонал');
  ok('Персонал: двамата с длъжността', /Служител 1/.test(T.mod.textContent) && /мотокарист/i.test(T.mod.textContent));
  await T.click('✅ Днес');
  await T.click('👥 Персонал');
  ok('ЕГН — колона в „👥 Персонал“, за двамата (27.12.2026)', T.d.querySelectorAll('.gr-st-egn .gr-egn-edit').length === 2);

  section('4. „🏬 Обекти“');
  await T.click('🏬 Обекти');
  const row = T.d.getElementById('gr-ov-1');
  ok('складът е в таблицата с причината и „Отвори“', !!row && row.textContent.indexOf(NO + ' — не се подава') >= 0 && !!row.querySelector('.gr-ov-open'), row && row.textContent);
  ok('другият обект е без бележката', !T.d.querySelector('#gr-ov-0 .gr-ov-novtr'));
  ok('не се брои за неподаден', /0 подадени от 1$/.test(T.d.getElementById('gr-ov-count').textContent) && /0 чернови · 1 не са започнати · 1 без ВТР/.test(T.d.getElementById('gr-ov-sum').textContent), T.d.getElementById('gr-ov-sum').textContent);
  ok('без грешка в страницата', !T.errs.length, T.errs.join(' | '));

  section('5. ТРЗ и обект с ВТР');
  const Z = await open('trz');
  ok('ТРЗ: складът е в „Обекти“', !!Z.d.getElementById('gr-ov-1') && Z.d.getElementById('gr-ov-1').textContent.indexOf(SK) >= 0);
  await Z.click('👥 Персонал');
  ok('ТРЗ: складът е в избора на „👥 Персонал“', Array.from(Z.d.querySelectorAll('#gr-store option')).some(o => o.value === SK));
  const V = await open('admin'); await V.pick('Враца');
  ok('обект с ВТР — без лентата', V.w.grStore === 'Враца' && !V.d.getElementById('gr-missing'));
  section('Общият акаунт на склада — управител само в графика (as_manager, 26.12.2026)');
  const M = await open('manager');
  const mo = Array.from(M.d.querySelectorAll('#gr-store option')).map(o => o.value).filter(Boolean);
  ok('отваря се направо складът, без друг обект', M.w.grStore === SK && mo.every(x => x === SK), M.w.grStore + ' / ' + mo.join('|'));
  ok('хората се виждат и месецът е за редакция', /Служител 1/.test(M.mod.textContent) && M.w.grCanEdit() === true);
  ok('„Подай“ е спрян с причината', M.mod.textContent.indexOf(NO) >= 0);
  ok('без грешки в конзолата', M.errs.length === 0, M.errs.join(' | '));
  const rd = f => require('fs').readFileSync(path.join(ROOT, f), 'utf8'), sql = rd('grafik-skladove-prava-schema.sql'), down = rd('grafik-skladove-prava-schema-down.sql');
  const cols = /ACCESS_COLS = "([^"]+)"/.exec(rd('supabase/functions/grafik-api/repo.ts'))[1].split(',');
  ok('функцията чете колоните от миграцията; rollback-ът ги маха', ['as_manager', 'skip_stores'].every(c => cols.indexOf(c) >= 0 && new RegExp('add column ' + c).test(sql) && new RegExp('drop column if exists ' + c).test(down)));
  ok('миграцията не променя users', !/(update|alter table)\s+public\.users/i.test(sql + down));

  report();
})();
