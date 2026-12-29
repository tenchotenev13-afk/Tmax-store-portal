/* Работен график — „✏️ Корекция“ на одобрен месец (решение на Тенчо 29.12.2026, вариант Б; сесия grafik-korekcia).
   Екранът и двигателят (замразени дни). Сървърните правила — supabase/functions/grafik-api/handler.test.ts („корекция: …“).
   node tests/grafik-korekcia.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));
const E = require(path.join(ROOT, 'grafik-engine.js'));
const SETUP = Object.assign({}, F.setup, { season: 'З1', day_codes: [], extra_days: [], missing: [], sectors: [] });
const YM = '2027-01', DAYS = 31;                                  // „днес“ в теста е 12.01.2027 (вторник) → пише се от 13-и
const person = i => ({ id: 's' + i, store_name: 'Враца', short_name: 'С' + i, full_name: 'Служител ' + i, contract_title: 'Продавач', sector_id: null, sort_order: i, hours_per_day: 8,
  hired_on: null, left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false });
const wd = d => new Date(Date.UTC(2027, 0, d)).getUTCDay();
const fill = L => Array.from({ length: DAYS }, (_, i) => (i === 0 || wd(i + 1) === 0 || wd(i + 1) === 6 ? '' : L));
const wait = ms => new Promise(r => setTimeout(r, ms));
const clone = x => JSON.parse(JSON.stringify(x));
const base0 = () => ({ s1: { letters: fill('П'), locked: {} }, s2: { letters: fill('ЛД').map((x, i) => (i > 24 ? '' : x)), locked: {} } });
const snapOf = (staff, rows, opts) => ({ header: { season: 'З1' }, hours_fill: true, rows: E.computeMonth(SETUP, YM, staff.map(s => ({ staff: s, letters: rows[s.id].letters, locked: rows[s.id].locked })), null, opts || {}).rows
  .map(r => ({ staff_id: r.staff.id, full_name: r.staff.full_name, hours_per_day: 8, codes: r.codes, target: r.target, official: r.official, norm: r.norm, diff: r.diff, trz_rules: true, trz_days: true, regime_shifts: true })) });

/* Малък сървър със състояние: редове, снимка, корекция. Правата по роля — както ги връща grafik-api. */
async function open(o) {
  o = o || {};
  const role = o.role || 'manager', staff = [1, 2].map(person), rows = base0();
  const S = o.S || { calls: [], staff, rows, snapshot: snapOf(staff, rows), corr: null, changes: o.changes || [], fixes: o.fixes || [], deny: null, today: 12 };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: { id: 'u-' + role, email: role + '@temax.bg', display_name: role, role, store_name: 'Враца' }, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  h.w.localStorage.setItem('gr-grid-group', 'flat'); h.w.localStorage.setItem('gr-official', '0');
  h.w.today = () => '2027-01-' + String(S.today).padStart(2, '0');
  const T = { S, w: h.w, d: h.doc, asked: [], yes: true };
  h.w.confirm = t => { T.asked.push(t); return T.yes; };
  const edit = role !== 'trz', orig = h.w.fetch;
  const view = () => {
    const c = S.corr; if (!c) return null;
    const seen = edit || c.state === 'submitted', ce = edit && c.state !== 'submitted', ca = role === 'trz' && c.state === 'submitted';
    return Object.assign({ state: c.state, from: c.from, min_day: Math.max(c.from, S.today + 1), opened_at: '2027-01-12T08:00:00Z', opened_by_name: 'Управител', submitted_at: c.submitted_at || null, submitted_by_name: 'Управител',
      returned_at: null, returned_by_name: 'ТРЗ', comment: c.comment || null, can_edit: ce, can_cancel: ce, can_approve: ca, can_return: ca }, seen ? { base: c.base } : {}, c.state === 'submitted' ? { snapshot: c.snapshot, notes: [], fixes_fall: ca ? c.fall || [] : undefined } : {});
  };
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const b = JSON.parse(init.body), a = b.action;
    S.calls.push(b);
    const reply = (st, body) => Promise.resolve({ ok: st === 200, status: st, json: () => Promise.resolve(clone(body)) });
    if (a !== 'load_month' && S.deny && S.deny[0] === a) { const d = S.deny; S.deny = null; return reply(409, Object.assign({ ok: false, reason: d[1], message: d[2] }, d[3] || {})); }
    if (a === 'me') return reply(200, { ok: true, kind: role, can_admin: false, can_approve: role === 'trz', name: role, email: role + '@temax.bg', unlocked: true, stores: [{ name: 'Враца', can_edit: edit, in_scope: true }] });
    if (a === 'overview') return reply(200, { ok: true, month: b.month + '-01', no_company: [], stores: [{ store: 'Враца', status: 'approved', rows: 2, staff: 2, active: 2, state: 'x', company: 'к', changes: 0, changes_open: 0,
      correction: S.corr ? { state: S.corr.state, from: S.corr.from, by_name: 'Управител', can_approve: role === 'trz' } : null }] });
    if (a === 'load_month') {
      const src = S.corr && role === 'trz' && S.corr.state !== 'submitted' ? S.corr.base : S.rows;
      return reply(200, { ok: true, store: b.store, month: b.month + '-01', can_edit: false, can_work_fix: edit && !S.corr, can_fix: role === 'trz', can_correct: edit && !S.corr, correction: view(), work_fixes: [], status: 'approved', state: 'approved|' + (S.corr ? S.corr.state : ''),
        month_row: { id: 'm-1', store_name: b.store, month: b.month + '-01', status: 'approved', submitted_by_name: 'Управител', approved_by_name: 'ТРЗ', approved_at: '2027-01-02T08:00:00Z', snapshot: S.snapshot }, fixes: S.fixes,
        staff: S.staff, setup: SETUP, prev_month: null, prev_rows: [], rows: b.month === YM ? S.staff.map(s => ({ staff_id: s.id, letters: src[s.id].letters, locked: src[s.id].locked, updated_at: '2027-01-02T08:00:00Z' })) : [] });
    }
    if (a === 'changes_list') return reply(200, { ok: true, rows: S.changes, names: {}, trip_stores: [] });
    if (a === 'save_rows') { b.rows.forEach(r => { const L = r.letters.slice(); while (L.length < DAYS) L.push(''); S.rows[r.staff_id] = { letters: L, locked: r.locked || {} }; }); return reply(200, { ok: true, saved: b.rows.length, derived: [], updated_at: '2027-01-12T09:00:00Z' }); }
    if (a === 'correction_open') { S.corr = { state: 'draft', from: S.today + 1, base: clone(S.rows) }; return reply(200, { ok: true, state: 'draft', from: S.today + 1 }); }
    if (a === 'correction_submit') { Object.assign(S.corr, { state: 'submitted', submitted_at: '2027-01-12T10:00:00Z', snapshot: Object.assign({ header: { season: 'З1' } }, b.snapshot) }); return reply(200, { ok: true, state: 'submitted', notes: [], notify: { ok: true, to: 1 }, info: { ok: true, to: 1 } }); }
    if (a === 'correction_approve') { S.snapshot = Object.assign({}, S.corr.snapshot, { corrections: [{ from: S.corr.from }] }); S.corr = null; return reply(200, { ok: true, status: 'approved', fixes_removed: 0, notify: { ok: true, to: 1 } }); }
    if (a === 'correction_return') { Object.assign(S.corr, { state: 'returned', comment: b.comment, snapshot: null }); return reply(200, { ok: true, state: 'returned' }); }
    if (a === 'correction_cancel') { const days = S.undone || []; S.rows = clone(S.corr.base); S.corr = null; if (days.length) S.snapshot = Object.assign({}, S.snapshot, { correction_undone: { at: '2027-01-15T08:00:00Z', by_name: 'Управител', days } }); return reply(200, { ok: true, status: 'approved', days }); }
    return reply(200, { ok: true, rows: [], names: {}, trip_stores: [] });
  };
  h.doc.getElementById('mod-grafik').style.display = 'block';
  h.w.grStarted = true; h.w.grMonth = YM;
  await guard('loadGrafik()', () => h.w.loadGrafik());
  await ticks(8);
  T.$ = id => h.doc.getElementById(id);
  if (h.w.grView === 'overview' && !o.stay) { realClick(h.w, Array.from(h.doc.querySelectorAll('#gr-ov-tbl button')).filter(b => /Отвори/.test(b.textContent) && !b.classList.contains('gr-ov-docs-open'))[0]); await ticks(12); }   // ТРЗ влиза през „🏬 Обекти“
  T.el = (id, d) => T.$('gr-c-' + h.w.grVisible.findIndex(s => s.id === id) + '-' + (d - 1));
  T.cell = (id, d) => { const c = T.el(id, d).cloneNode(true); c.querySelectorAll('span').forEach(x => x.remove()); return c.textContent.trim(); };
  T.key = k => { const g = T.$('gr-grid'), e = { type: 'keydown', key: k, target: g, currentTarget: g, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, preventDefault() {}, stopPropagation() {} }; h.w.__e = e; h.w.eval('(function(event){' + g.getAttribute('onkeydown') + '})(window.__e)'); };
  T.type = (id, d, text) => { realClick(h.w, T.el(id, d)); if (text) text.split('').forEach(T.key); T.key(text ? 'Enter' : 'Delete'); };
  T.click = async id => { const b = T.$(id); if (!b) throw new Error('няма бутон ' + id); realClick(h.w, b); await ticks(12); };
  T.toast = () => { const t = T.$('toast'); return t ? t.textContent : ''; };
  T.acts = re => S.calls.filter(c => re.test(c.action));
  T.saved = async () => { await wait(900); await ticks(8); };
  T.codes = () => Array.from({ length: DAYS }, (_, i) => T.cell('s1', i + 1));
  return T;
}
// s1: 14-и (чт) → почивка, 16-и (сб) → „П“ — нормата остава.
async function swapped(o) { const T = await open(o); await T.click('gr-corr-open'); T.type('s1', 14, ''); T.type('s1', 16, 'П'); await T.saved(); return T; }

(async () => {
  section('Двигателят: отработените дни са замразени, непипнатият човек не мърда');
  {
    const staff = [1, 2].map(person), before = base0(), after = base0(), snap = snapOf(staff, before);
    after.s1.letters[13] = ''; after.s1.letters[15] = 'П'; after.s1.letters[4] = 'О';   // 5-и е отработен: буквата му не бива да стигне официалния
    const fr = E.frozenFor({ setup: SETUP, ym: YM, from: 13, staff, before, after, snapshot: snap }), neu = snapOf(staff, after, { frozen: fr });
    const c = (s, i) => s.rows[i].codes;
    ok('1–12.01 — кодовете от старата снимка', c(neu, 0).slice(0, 12).join('|') === c(snap, 0).slice(0, 12).join('|'), c(neu, 0).join('|'));
    ok('14-и е почивка, 16-и — работен', !c(neu, 0)[13] && !!c(neu, 0)[15]);
    ok('другият човек — целият ред същият', c(neu, 1).join('|') === c(snap, 1).join('|'));
    const g = [Object.assign(person(1), { left_on: '2027-01-20' }), person(2)], fr2 = E.frozenFor({ setup: SETUP, ym: YM, from: 13, staff: g, before, after: before, snapshot: snap });
    ok('напуснал на 20-и: след датата е празно, преди корекцията — старите кодове', fr2.s1[25] === '' && fr2.s1[5] === c(snap, 0)[4] && fr2.s1[15] === undefined, JSON.stringify(fr2.s1));
    ok('снимка с одобрена корекция: E.filedOpts замразява дните преди нея', E.filedOpts(Object.assign({}, snap, { corrections: [{ from: 13 }] })).frozen.s1[12] === c(snap, 0)[11]);
  }

  section('Обектът: от утре нататък; отработените дни са заключени');
  const T = await open();
  {
    ok('бутонът „✏️ Корекция“ е на одобрения месец', !!T.$('gr-corr-open') && !T.$('gr-corr-submit'));
    T.yes = false; await T.click('gr-corr-open');
    ok('отказ на въпроса — нищо не тръгва', T.acts(/^correction_/).length === 0);
    T.yes = true; await T.click('gr-corr-open');
    ok('започната; бутоните „Подай корекцията“ и „Откажи“', T.S.corr.from === 13 && !!T.$('gr-corr-submit') && !!T.$('gr-corr-cancel') && !T.$('gr-corr-open'));
    ok('лентата: официалният е старият', /Подготвя се корекция.*13\.01.*официалният график е старият/.test(T.$('gr-corr-box').textContent), T.$('gr-corr-box').textContent);
    for (const d of [11, 12]) { T.type('s1', d, 'О'); ok(d + '-и е заключен', T.cell('s1', d) === 'П' && /заключен/.test(T.toast()), T.cell('s1', d) + ' ' + T.toast()); T.w.grCorrToastAt = 0; }
    ok('заключените са приглушени, 13-и — не', T.el('s1', 12).classList.contains('gr-corr-lock') && !T.el('s1', 13).classList.contains('gr-corr-lock'));
    T.w.grSel = { r: T.w.grVisible.findIndex(s => s.id === 's1'), d: 11 }; T.w.grAnc = null;
    T.w.grPasteText('О\tО');
    ok('поставяне през границата: 12-и остава, 13-и се сменя', T.cell('s1', 12) === 'П' && T.cell('s1', 13) === 'О', T.cell('s1', 12) + T.cell('s1', 13));
    T.w.grUndoGo();
    T.type('s1', 14, ''); T.type('s1', 16, 'П'); await T.saved();
    const q = T.acts(/^save_rows$/);
    ok('записът е като корекция, не като поправка в работния', q.length > 0 && q.every(x => x.correction === true && !x.work_fix), JSON.stringify(q.map(x => [x.correction, x.work_fix])));
    ok('записано на сървъра', T.S.rows.s1.letters[13] === '' && T.S.rows.s1.letters[15] === 'П' && T.S.rows.s1.letters[12] === 'П');
    ok('сменените дни са отбелязани', T.d.querySelectorAll('.gr-corr-mark').length === 2 && /П → почивка/.test(T.el('s1', 14).title), T.el('s1', 14).title);
    T.S.today = 13; T.w.grRender(); T.w.grCorrToastAt = 0;
    T.type('s1', 13, 'О');
    ok('след полунощ 13-и вече е заключен, без презареждане', T.cell('s1', 13) === 'П');
    T.S.today = 12;
  }

  section('„Сега в сила“, официалният и печатът');
  {
    await T.click('gr-corr-show-old');
    ok('„Сега в сила“: старите букви, без писане', T.cell('s1', 14) === 'П' && T.cell('s1', 16) === '' && !T.$('gr-corr-submit'));
    T.w.grSetCell(0, 19, 'О'); await T.saved();
    ok('старите букви не се записват', T.S.rows.s1.letters[13] === '');
    await T.click('gr-corr-show-new');
    ok('„Корекцията“: новите', T.cell('s1', 14) === '' && T.cell('s1', 16) === 'П');
    T.w.grToggleOfficial();
    ok('официалният — снимката, клетка по клетка', T.codes().every((c, i) => c === (T.w.grOffCode(T.S.snapshot.rows[0].codes[i]) || '')), T.codes().join('|'));
    ok('Excel за ТРЗ — по снимката', JSON.stringify(T.w.grExportModel()).indexOf('"corrections"') < 0 && T.w.grData.month_row.snapshot.rows[0].codes[13] !== '');
    T.w.grSetView('changes'); await ticks(8);
    ok('„✎ Промени“ при включен официален: по новите букви', T.w.grRows.s1.letters[13] === '' && T.w.grRows.s1.letters[15] === 'П');
    T.w.grSetView('grid'); await ticks(8);
    ok('…и пак в официалния — снимката', T.cell('s1', 14) === T.w.grOffCode(T.S.snapshot.rows[0].codes[13]));
    T.w.grToggleOfficial();
    ok('печатът на работния казва, че е корекция', /корекция от 13\.01 — чака ТРЗ/.test(T.w.grPrintStatusTxt()));
    ok('…и е с новите букви', T.w.grWorkCellTxt(T.w.grCalcById('s1'), 15, {}) === 'П' && T.w.grWorkCellTxt(T.w.grCalcById('s1'), 13, {}) === '');
  }

  section('„📤 Подай корекцията“');
  {
    T.S.deny = ['correction_submit', 'off_norm', 'Корекцията не може да се подаде', { issues: ['Служител 1: 160 вместо 168 ч.'] }];
    await T.click('gr-corr-submit');
    if (T.$('gr-under-go')) await T.click('gr-under-go');
    ok('сървърът спира → списъкът е на екрана, корекцията остава', !!T.$('gr-submit-issues') && T.S.corr.state === 'draft');
    T.w.closeModal('gr-submit-modal');
    await T.click('gr-corr-submit');
    if (T.$('gr-under-go')) await T.click('gr-under-go');
    ok('подадена с „correction_submit“, не „submit“', T.S.corr.state === 'submitted' && T.acts(/^submit$/).length === 0);
    ok('праща и версиите на редовете', Object.keys(T.acts(/^correction_submit$/).pop().versions || {}).length === 2);
    const s = T.acts(/^correction_submit$/).pop().snapshot.rows.filter(r => r.staff_id === 's1')[0].codes, o = T.S.snapshot.rows[0].codes;
    ok('снимката: 1–12 старите кодове, 14-и празен, 16-и работен', s.slice(0, 12).join() === o.slice(0, 12).join() && !s[13] && !!s[15], s.join('|'));
    ok('след подаването обектът не пише и не отказва', !T.$('gr-corr-submit') && !T.$('gr-corr-cancel') && !T.w.grCellEdit());
    ok('обектът няма „Одобри“', !T.$('gr-corr-approve'));
  }

  section('Регионалният: вижда я, без бутони за одобрение');
  { const R = await open({ role: 'regional', S: T.S }); ok('няма „Одобри“ и „Върни“', !R.$('gr-corr-approve') && !R.$('gr-corr-return') && /чака ТРЗ/.test(R.$('gr-corr-box').textContent)); }

  section('ТРЗ: преглед, връщане, одобрение');
  {
    T.S.corr.fall = [{ id: 'f1', staff_id: 's1', day: 14, code: 'О', reason: 'молба', new_code: '' }];
    const Z = await open({ role: 'trz', S: T.S });
    ok('таблицата със сменените дни', /Служител 1.*14\.01 П → почивка; 16\.01 почивка → П/.test(Z.$('gr-corr-tbl').textContent), Z.$('gr-corr-tbl').textContent);
    ok('поправките, които отпадат', /отпадат поправки на ТРЗ: Служител 1 14\.01/.test(Z.$('gr-corr-fixes').textContent));
    Z.w.grOfficial = true; Z.w.grRecalc(); Z.w.grRender();
    ok('официалният по подразбиране е този в сила', Z.cell('s1', 14) !== '' && Z.cell('s1', 16) === '');
    await Z.click('gr-corr-show-new');
    ok('„Корекцията“ — новите кодове', Z.cell('s1', 14) === '' && Z.cell('s1', 16) !== '' && Z.cell('s1', 5) === Z.w.grOffCode(T.S.snapshot.rows[0].codes[4]));
    await Z.click('gr-corr-return'); await Z.click('gr-corr-return-send');
    ok('без коментар не се връща', Z.acts(/^correction_return$/).length === 0);
    Z.$('gr-corr-text').value = 'Липсва касиер'; await Z.click('gr-corr-return-send');
    ok('върната; ТРЗ пак виждат стария', T.S.corr.state === 'returned' && Z.cell('s1', 14) !== '');
    const B = await open({ S: T.S });
    ok('обектът вижда коментара и може да поправя', B.$('gr-corr-comment').textContent === 'Липсва касиер' && !!B.$('gr-corr-submit') && !!B.$('gr-corr-cancel'));
    await B.click('gr-corr-submit'); if (B.$('gr-under-go')) await B.click('gr-under-go');
    const Y = await open({ role: 'trz', S: T.S });
    await Y.click('gr-corr-approve');
    const c = Y.acts(/^correction_approve$/).pop();
    ok('одобрява точно подадената', c && c.submitted_at === '2027-01-12T10:00:00Z' && T.S.corr === null);
    Y.w.grOfficial = true; Y.w.grRecalc(); Y.w.grRender();
    ok('официалният е с новите дни, клетка по клетка по снимката', Y.codes().every((x, i) => x === (Y.w.grOffCode(T.S.snapshot.rows.filter(r => r.staff_id === 's1')[0].codes[i]) || '')) && Y.cell('s1', 14) === '', Y.codes().join('|'));
  }

  section('„🏬 Обекти“: етикет за корекцията');
  {
    const O = await open({ role: 'trz', stay: true }); O.S.corr = { state: 'submitted', from: 13, base: base0(), snapshot: O.S.snapshot, submitted_at: '2027-01-12T10:00:00Z' };
    O.w.grView = 'overview'; await O.w.grLoadOverview(); await ticks(8);
    ok('„Корекция — чака ТРЗ“ до статуса', /Одобрен[\s\S]*Корекция — чака ТРЗ/.test(O.$('gr-ov-tbl').textContent), O.$('gr-ov-tbl').textContent);
  }

  section('Отказ: старият план и дните за „✎ Промени“; колега е изпреварил');
  {
    const C = await swapped();
    C.S.today = 15; C.S.undone = [{ staff_id: 's1', day: 14, plan: 'П', worked: '' }];
    await C.click('gr-corr-cancel');
    ok('въпросът казва кои дни са минали', /13\.01 до 15\.01/.test(C.asked[C.asked.length - 1]), C.asked[C.asked.length - 1]);
    ok('старият план е на екрана', C.cell('s1', 14) === 'П' && C.cell('s1', 16) === '' && !!C.$('gr-corr-open'));
    ok('лентата: кой ден да се опише', /Служител 1 14\.01 \(П → почивка\)/.test(C.$('gr-corr-undone').textContent), C.$('gr-corr-undone') && C.$('gr-corr-undone').textContent);
    C.S.changes = [{ id: 'c1', staff_id: 's1', day: 14, planned_letter: 'П', planned_code: 'Д1/З', actual: 'почивка', reason: 'x' }];
    await C.w.grLoadMonth(); await ticks(8);
    ok('описан → лентата изчезва', !C.$('gr-corr-undone'));
    const D = await swapped(); D.S.deny = ['correction_cancel', 'correction_gone', 'Корекцията вече не е в това състояние — обнови страницата.'];
    const n = D.acts(/^load_month$/).length; await D.click('gr-corr-cancel');
    ok('отказ от сървъра → съобщение и презареждане', /не е отказана/.test(D.toast()) && D.acts(/^load_month$/).length > n, D.toast());
    const G = await open(); await G.click('gr-corr-open'); G.S.deny = ['save_rows', 'correction_past', 'Корекцията е само от утре нататък'];
    G.type('s1', 14, ''); await G.saved();
    ok('паднал запис → буквите са пак от сървъра, с име в съобщението', G.cell('s1', 14) === 'П' && /НЕ е записана \(С1\)/.test(G.toast()), G.toast());
  }
  report();
})().catch(e => { console.error(e); process.exit(1); });
