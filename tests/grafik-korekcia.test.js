/* Работен график — „✏️ Корекция“ на одобрен месец (решения на Тенчо 29 и 30.12.2026: записва се без одобрение от ТРЗ).
   Екранът и двигателят (замразени дни). Сървърните правила — supabase/functions/grafik-api/handler.test.ts („корекция: …“).
   node tests/grafik-korekcia.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, fire, realClick, ok, guard, section, report, ticks } = H;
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
    return Object.assign({ state: 'draft', from: c.from, min_day: Math.max(c.from, S.today + 1), opened_at: '2027-01-12T08:00:00Z', opened_by_name: 'Управител', can_edit: edit, can_cancel: edit }, edit ? { base: c.base } : {});
  };
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const b = JSON.parse(init.body), a = b.action;
    S.calls.push(b);
    const reply = (st, body) => Promise.resolve({ ok: st === 200, status: st, json: () => Promise.resolve(clone(body)) });
    if (a !== 'load_month' && S.deny && S.deny[0] === a) { const d = S.deny; S.deny = null; return reply(409, Object.assign({ ok: false, reason: d[1], message: d[2] }, d[3] || {})); }
    if (a === 'me') return reply(200, { ok: true, kind: role, can_admin: false, can_approve: role === 'trz', name: role, email: role + '@temax.bg', unlocked: true, stores: [{ name: 'Враца', can_edit: edit, in_scope: true }] });
    if (a === 'overview') return reply(200, { ok: true, month: b.month + '-01', no_company: [], stores: [{ store: 'Враца', status: 'approved', rows: 2, staff: 2, active: 2, state: 'x', company: 'к', changes: 0, changes_open: 0,
      correction: S.corr ? { state: S.corr.state, from: S.corr.from, by_name: 'Управител' } : null }] });
    if (a === 'load_month') {
      const src = S.corr && role === 'trz' ? S.corr.base : S.rows;
      return reply(200, { ok: true, store: b.store, month: b.month + '-01', can_edit: false, can_work_fix: edit && !S.corr, can_fix: role === 'trz', can_correct: edit && !S.corr, correction: view(), work_fixes: [], status: 'approved', state: 'approved|' + (S.corr ? S.corr.state : ''),
        month_row: { id: 'm-1', store_name: b.store, month: b.month + '-01', status: 'approved', submitted_by_name: 'Управител', approved_by_name: 'ТРЗ', approved_at: '2027-01-02T08:00:00Z', snapshot: S.snapshot }, fixes: S.fixes,
        staff: S.staff, setup: SETUP, prev_month: null, prev_rows: [], rows: b.month === YM ? S.staff.map(s => ({ staff_id: s.id, letters: src[s.id].letters, locked: src[s.id].locked, updated_at: '2027-01-02T08:00:00Z' })) : [] });
    }
    if (a === 'changes_list') return reply(200, { ok: true, rows: S.changes, names: {}, trip_stores: [] });
    if (a === 'save_rows') { b.rows.forEach(r => { const L = r.letters.slice(); while (L.length < DAYS) L.push(''); S.rows[r.staff_id] = { letters: L, locked: r.locked || {} }; }); return reply(200, { ok: true, saved: b.rows.length, derived: [], updated_at: '2027-01-12T09:00:00Z' }); }
    if (a === 'correction_open') { S.corr = { state: 'draft', from: S.today + 1, base: clone(S.rows) }; return reply(200, { ok: true, state: 'draft', from: S.today + 1 }); }
    if (a === 'correction_submit') {
      S.snapshot = Object.assign({ header: { season: 'З1' } }, b.snapshot, { corrections: ((S.snapshot || {}).corrections || []).concat([{ from: S.corr.from, approved_at: '2027-01-12T10:00:00Z', approved_by_name: 'Управител Враца', n: 2,
        days: [{ staff_id: 's1', name: 'Служител 1', letters: [{ day: 14, was: 'П', now: '' }, { day: 16, was: '', now: 'П' }], codes: [] }] }]) });
      S.corr = null; return reply(200, { ok: true, state: 'saved', status: 'approved', at: '2027-01-12T10:00:00Z', days: 2, fixes_removed: 0, notes: [], notify: { ok: true, to: 3 } });
    }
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
    ok('започната; бутоните „Запиши корекцията“ и „Откажи“', T.S.corr.from === 13 && /Запиши корекцията/.test(T.$('gr-corr-submit').textContent) && !!T.$('gr-corr-cancel') && !T.$('gr-corr-open'));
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
    ok('печатът на работния казва, че е корекция', /корекция от 13\.01 — още не е записана/.test(T.w.grPrintStatusTxt()));
    ok('…и е с новите букви', T.w.grWorkCellTxt(T.w.grCalcById('s1'), 15, {}) === 'П' && T.w.grWorkCellTxt(T.w.grCalcById('s1'), 13, {}) === '');
  }

  section('„💾 Запиши корекцията“');
  {
    const old = clone(T.S.snapshot.rows[0].codes);
    T.S.deny = ['correction_submit', 'off_norm', 'Корекцията не може да се запише', { issues: ['Служител 1: 160 вместо 168 ч.'] }];
    await T.click('gr-corr-submit');
    if (T.$('gr-under-go')) await T.click('gr-under-go');
    ok('сървърът спира → списъкът е на екрана, корекцията остава', !!T.$('gr-submit-issues') && T.S.corr.state === 'draft' && /Корекцията не може да се запише/.test(T.$('gr-submit-modal').textContent), (T.$('gr-submit-modal') || {}).textContent);
    T.w.closeModal('gr-submit-modal');
    await T.click('gr-corr-submit');
    if (T.$('gr-under-go')) await T.click('gr-under-go');
    ok('записана с „correction_submit“, не „submit“; одобрение не се иска', T.S.corr === null && T.acts(/^submit$/).length === 0 && T.acts(/^correction_(approve|return)$/).length === 0);
    ok('праща и версиите на редовете', Object.keys(T.acts(/^correction_submit$/).pop().versions || {}).length === 2);
    const s = T.acts(/^correction_submit$/).pop().snapshot.rows.filter(r => r.staff_id === 's1')[0].codes;
    ok('снимката: 1–12 старите кодове, 14-и празен, 16-и работен', s.slice(0, 12).join() === old.slice(0, 12).join() && !s[13] && !!s[15], s.join('|'));
    ok('месецът пак е одобрен: може нова корекция, „Откажи“ няма', !!T.$('gr-corr-open') && !T.$('gr-corr-submit') && !T.$('gr-corr-cancel'));
    if (!T.w.grOfficial) T.w.grToggleOfficial();
    ok('официалният веднага е с новите дни, клетка по клетка', T.codes().every((c, i) => c === (T.w.grOffCode(s[i]) || '')) && T.cell('s1', 14) === '' && T.cell('s1', 16) !== '', T.codes().join('|'));
    const x = JSON.stringify(T.w.grExportModel());
    ok('Excel за ТРЗ чете новата снимка', T.w.grData.month_row.snapshot.rows[0].codes[13] === '' && x.length > 100);
    ok('лентата: кога, от кого, колко дни', /Коригиран на 12\.01 от Управител Враца: 2 дни/.test(T.$('gr-corr-saved').textContent), T.$('gr-corr-saved').textContent);
    ok('историята е за ТРЗ, регионален и admin — обектът няма бутона', !T.$('gr-corr-hist'));
    T.w.grToggleOfficial();
    ok('в работния лентата я няма', !T.$('gr-corr-saved'));
  }

  section('ТРЗ и регионалният: виждат записаното, без бутони за одобрение');
  for (const role of ['trz', 'regional']) {
    const Z = await open({ role, S: T.S });
    if (!Z.w.grOfficial) Z.w.grToggleOfficial();
    ok(role + ': новите дни, лентата и историята', Z.cell('s1', 14) === '' && Z.cell('s1', 16) !== '' && !!Z.$('gr-corr-saved') && !!Z.$('gr-corr-hist'));
    await Z.click('gr-corr-hist');
    ok(role + ': историята — кой и кои дни', /Управител Враца[\s\S]*Служител 1[\s\S]*14\.01 П → почивка/.test(Z.$('gr-corr-hist-modal').textContent), Z.$('gr-corr-hist-modal').textContent);
    ok(role + ': няма „Одобри“ / „Върни“', !Z.d.querySelector('[id^=gr-corr-approve],[id^=gr-corr-return]'));
  }
  {
    const P = await swapped(), Z = await open({ role: 'trz', S: P.S });
    if (!Z.w.grOfficial) Z.w.grToggleOfficial();
    ok('ТРЗ при незаписана корекция: старият официален, казва се че се подготвя, без бутони', Z.cell('s1', 14) !== '' && Z.cell('s1', 16) === '' && /Подготвя се корекция/.test(Z.$('gr-corr-box').textContent) && !Z.$('gr-corr-submit') && !Z.$('gr-corr-cancel'));
  }

  section('„✎ Промени“: подсказка към „✏️ Корекция“');
  {
    const N = await open();
    const RD = N.w.Date; N.w.Date = class extends RD { constructor(...a) { if (a.length) super(...a); else super(2027, 0, 12, 10); } };   // формата гледа истинския часовник
    N.w.grSetView('changes'); await ticks(8); N.w.grChOpen(); await ticks(4);
    const pick = (day, a, hrs) => { N.$('gr-ch-staff').value = 's1'; N.$('gr-ch-day').value = String(day); N.w.grChPlannedShow(); N.$('gr-ch-actual').value = a; if (hrs) N.$('gr-ch-hours').value = hrs; fire(N.w, N.$('gr-ch-actual'), 'change'); return N.$('gr-ch-actual').value === a ? !!N.$('gr-ch-corr-txt') : 'няма избор ' + a; };
    const vals = Array.from(N.$('gr-ch-actual').options).map(o => o.value), rest = vals.filter(v => /почивка/i.test(v))[0] || Array.from(N.$('gr-ch-actual').options).filter(o => /почивка/i.test(o.textContent)).map(o => o.value)[0];
    ok('бъдещ ден: друга смяна и почивка — подсказва', pick(20, 'ЛД') === true && pick(20, rest) === true, JSON.stringify([pick(20, 'ЛД'), rest, pick(20, rest), vals]));
    ok('текстът праща към „✏️ Корекция“', (pick(20, 'ЛД'), /ползвай ✏️ Корекция/.test(N.$('gr-ch-corr-txt').textContent)));
    ok('отсъствие и К — не', pick(20, 'Б') === false && pick(20, 'О') === false && pick(20, 'К') === false, JSON.stringify(['Б', 'О', 'К'].map(a => pick(20, a))));
    ok('днешен и минал ден — не', pick(12, 'ЛД') === false && pick(5, 'ЛД') === false, JSON.stringify([pick(12, 'ЛД'), pick(5, 'ЛД')]));
    N.w.grData.status = 'submitted'; ok('неодобрен месец — не', pick(20, 'ЛД') === false); N.w.grData.status = 'approved';
    pick(20, 'ЛД'); N.$('gr-ch-reason').value = 'размяна'; realClick(N.w, Array.from(N.d.querySelectorAll('#gr-ch-modal button')).filter(b => /Запиши/.test(b.textContent))[0]); await ticks(12);
    ok('не спира записа', N.acts(/^change_(add|save|set)$|^changes?_/).some(c => c.day === 20 || (c.change && c.change.day === 20)), JSON.stringify(N.S.calls.slice(-3)));
  }

  section('„🏬 Обекти“: етикет за корекцията');
  {
    const O = await open({ role: 'trz', stay: true }); O.S.corr = { state: 'draft', from: 13, base: base0() };
    O.w.grView = 'overview'; await O.w.grLoadOverview(); await ticks(8);
    ok('„Подготвя се корекция“ до статуса', /Одобрен[\s\S]*Подготвя се корекция/.test(O.$('gr-ov-tbl').textContent), O.$('gr-ov-tbl').textContent);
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
