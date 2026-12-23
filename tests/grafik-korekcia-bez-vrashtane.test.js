/* Работен график — корекция в работния на подаден / одобрен месец, без връщане (решение на Тенчо 23.12.2026,
   сесия grafik-korekcia-bez-vrashtane). Буквата се записва, ако официалният (снимката + поправките на ТРЗ) остава същият;
   иначе клетката се връща с червен toast. Сървърното правило — supabase/functions/grafik-api/handler.test.ts („work_fix: …“).
   node tests/grafik-korekcia-bez-vrashtane.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));
const E = require(path.join(ROOT, 'grafik-engine.js'));
const SETUP = Object.assign({}, F.setup, { season: 'З1', day_codes: [], extra_days: [], missing: [], sectors: [] });
const YM = '2027-01', DAYS = 31;
const TXT = 'Тази промяна сменя официалния график — запиши я в ✎ Промени или върни графика.';
const person = i => ({ id: 's' + i, store_name: 'Враца', short_name: 'С' + i, full_name: 'Служител ' + i, contract_title: 'Продавач', sector_id: null, sort_order: i, hours_per_day: 8,
  hired_on: null, left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false });
const STAFF = [1, 2].map(person);
const wd = d => new Date(Date.UTC(2027, 0, d)).getUTCDay();
const fill = L => Array.from({ length: DAYS }, (_, i) => (i === 0 || wd(i + 1) === 0 || wd(i + 1) === 6 ? '' : L));
const wait = ms => new Promise(r => setTimeout(r, ms));

async function open(opt) {
  opt = opt || {};
  const status = opt.status || 'approved', role = opt.role || 'manager';
  const USER = { id: 'u-m', email: 'm@temax.bg', display_name: 'Управител', role, store_name: 'Враца' };
  const S = { calls: [], status, work: [], deny: null, rows: { s1: fill('П'), s2: fill('ЛД').map((x, i) => (i > 24 ? '' : x)) }, at: '2027-01-02T08:00:00Z' };
  const calc = E.computeMonth(SETUP, YM, STAFF.map(s => ({ staff: s, letters: S.rows[s.id], locked: {} })), null, {});
  S.snapshot = { header: { season: 'З1' }, hours_fill: true, rows: calc.rows.map(r => Object.assign({ staff_id: r.staff.id, full_name: r.staff.full_name, hours_per_day: 8, codes: r.codes, target: r.target, official: r.official },
    { trz_rules: true, trz_days: true, regime_shifts: true })) };
  S.codes = id => S.snapshot.rows.filter(r => r.staff_id === id)[0].codes;
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: USER, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  h.w.localStorage.setItem('gr-grid-group', 'flat'); h.w.localStorage.setItem('gr-official', '0');
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const b = JSON.parse(init.body), a = b.action;
    S.calls.push(b);
    const reply = (st, body) => Promise.resolve({ ok: st === 200, status: st, json: () => Promise.resolve(JSON.parse(JSON.stringify(body))) });
    if (a === 'me') return reply(200, { ok: true, kind: role, can_admin: false, name: USER.display_name, email: USER.email, unlocked: true, stores: [{ name: 'Враца', can_edit: !opt.noRight, in_scope: true }] });
    if (a === 'load_month') return reply(200, { ok: true, store: b.store, month: b.month + '-01', can_edit: S.status === 'draft' && !opt.noRight, can_work_fix: S.status !== 'draft' && !opt.noRight, work_fixes: S.work, status: S.status, state: S.status + '|x',
      month_row: { id: 'm-1', store_name: b.store, month: b.month + '-01', status: S.status, submitted_by_name: 'Управител', snapshot: S.snapshot }, fixes: opt.fixes || [],
      staff: STAFF, setup: SETUP, prev_month: null, prev_rows: [], rows: b.month === YM ? STAFF.map(s => ({ staff_id: s.id, letters: S.rows[s.id], locked: {}, updated_at: S.at })) : [] });
    if (a === 'changes_list') return reply(200, { ok: true, rows: opt.changes || [], names: {}, trip_stores: [] });
    if (a === 'save_rows') {
      if (S.deny) return reply(409, { ok: false, reason: S.deny[0], message: S.deny[1] });
      if (S.status !== 'draft' && b.work_fix !== true) return reply(409, { ok: false, reason: 'submitted', message: 'Графикът е подаден' });
      b.rows.forEach(r => { const old = S.rows[r.staff_id], L = r.letters.slice(); while (L.length < DAYS) L.push('');
        L.forEach((x, i) => { if (x !== (old[i] || '')) S.work = S.work.filter(c => c.staff_id !== r.staff_id || c.day !== i + 1).concat([{ staff_id: r.staff_id, day: i + 1, was: old[i] || '', now: x, at: '2027-01-05T10:30:00Z', by_name: 'Управител' }]); });
        S.rows[r.staff_id] = L; });
      S.at = '2027-01-05T10:30:00Z';
      return reply(200, { ok: true, month_id: 'm-1', saved: b.rows.length, derived: S.derived || [], updated_at: S.at, work_fixes: S.work });
    }
    return reply(200, { ok: true, rows: [], names: {}, trip_stores: [] });
  };
  h.doc.getElementById('mod-grafik').style.display = 'block';
  h.w.grStarted = true; h.w.grMonth = YM;
  await guard('loadGrafik()', () => h.w.loadGrafik());
  await ticks(8);
  const T = { S, w: h.w, d: h.doc };
  T.el = (id, d) => h.doc.getElementById('gr-c-' + h.w.grVisible.findIndex(s => s.id === id) + '-' + (d - 1));
  T.cell = (id, d) => { const c = T.el(id, d).cloneNode(true); c.querySelectorAll('span').forEach(x => x.remove()); return c.textContent.trim(); };
  T.key = k => { const g = h.doc.getElementById('gr-grid'), e = { type: 'keydown', key: k, target: g, currentTarget: g, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, preventDefault() {}, stopPropagation() {} }; h.w.eval('(function(event){' + g.getAttribute('onkeydown') + '})').call(g, e); };
  T.type = (id, d, text) => { const c = T.el(id, d); if (c.getAttribute('onmousedown')) c.dispatchEvent(new h.w.MouseEvent('mousedown', { bubbles: true, button: 0 })); h.doc.dispatchEvent(new h.w.MouseEvent('mouseup', { bubbles: true })); realClick(h.w, c);
    T.at = [h.w.grVisible[h.w.grSel.r] && h.w.grVisible[h.w.grSel.r].id, h.w.grSel.d + 1].join(); text.split('').forEach(T.key); T.key('Enter'); };
  T.saves = () => S.calls.filter(c => c.action === 'save_rows');
  T.toast = () => { const t = h.doc.getElementById('toast'); return t ? t.textContent : ''; };
  T.marks = () => Array.from(h.doc.querySelectorAll('.gr-wf-mark')).map(x => x.closest('td').id);
  T.btn = re => Array.from(h.doc.querySelectorAll('#mod-grafik button')).some(b => re.test(b.textContent));
  T.saved = async () => { await wait(950); await ticks(8); };
  return T;
}

(async () => {
  for (const st of ['submitted', 'approved']) {
    section('Месец „' + st + '“: корекция, която не мести официалния');
    const T = await open({ status: st }), snap = JSON.stringify(T.w.grData.month_row.snapshot);
    const second = T.S.codes('s1')[4] === 'Д3/З', L = second ? 'В' : 'М';
    ok('5.01 е официална смяна (' + T.S.codes('s1')[4] + ')', /^Д[13]\/З$/.test(T.S.codes('s1')[4]));
    T.type('s1', 5, L);
    ok('клетката е избрана с клик', T.at === 's1,5', T.at);
    ok('буквата е в клетката веднага', T.cell('s1', 5) === L, T.cell('s1', 5) + ' / ' + T.toast());
    await T.saved();
    const q = T.saves();
    ok('един запис, изрично като корекция (work_fix)', q.length === 1 && q[0].work_fix === true && q[0].rows.length === 1 && q[0].rows[0].letters[4] === L, JSON.stringify(q).slice(0, 200));
    ok('записаното е на сървъра', T.S.rows.s1[4] === L);
    ok('знак на точно тази клетка', T.marks().join() === T.el('s1', 5).id, T.marks().join());
    ok('подсказка: кой и кога', /корекция след подаване — Управител, .*\(беше: П\)/.test(T.el('s1', 5).title), T.el('s1', 5).title);
    ok('статусът е същият', T.w.grData.month_row.status === st && T.w.grData.status === st);
    ok('снимката не е пипана', JSON.stringify(T.w.grData.month_row.snapshot) === snap);
    ok('toast: официалният е същият', /официалният график е същият/.test(T.toast()), T.toast());
    ok('без друго действие към сървъра (подаване, връщане, писмо)', !T.S.calls.some(c => /submit|return|approve|mail/.test(c.action)));
    T.w.grToggleOfficial();
    ok('официалният изглед — кодът от снимката, без знак', T.cell('s1', 5) === T.S.codes('s1')[4] && T.marks().length === 0, T.cell('s1', 5));
  }

  section('Корекция, която сменя официалния → клетката се връща');
  {
    const T = await open();
    T.type('s1', 5, 'О');
    ok('червен toast с текста', T.toast() === TXT, T.toast());
    ok('клетката е върната', T.cell('s1', 5) === 'П', T.cell('s1', 5));
    await T.saved();
    ok('нищо не е пратено', T.saves().length === 0);
    ok('няма знак и няма „незаписано“', T.marks().length === 0 && Object.keys(T.w.grDirty).length === 0);
    const L = T.S.codes('s1')[5] === 'Д3/З' ? 'В' : 'М';
    T.type('s1', 6, L); T.type('s1', 5, 'О');
    await T.saved();
    ok('приетата корекция преди отказа се записва', T.saves().length === 1 && T.saves()[0].rows[0].letters[5] === L && T.saves()[0].rows[0].letters[4] === 'П', JSON.stringify(T.saves().map(x => x.rows)).slice(0, 200));
  }

  section('Поставяне с една лоша клетка — нищо не остава, toast-ът е за официалния');
  {
    const T = await open(), L = T.S.codes('s1')[4] === 'Д3/З' ? 'В' : 'М';
    T.type('s1', 4, '');
    T.w.grSel = { r: T.w.grVisible.findIndex(s => s.id === 's1'), d: 4 }; T.w.grAnc = null;
    T.w.grPasteText(L + '\tО');
    ok('клетките са върнати', T.cell('s1', 5) === 'П' && T.cell('s1', 6) === 'П', T.cell('s1', 5) + T.cell('s1', 6));
    ok('toast-ът не е презаписан от „Поставени…“', T.toast() === TXT, T.toast());
  }

  section('„Изчисти избора“ и „Назад“ при отказ; втори договор след запис');
  {
    const T = await open(), L = T.S.codes('s1')[4] === 'Д3/З' ? 'В' : 'М';
    T.w.grSel = { r: T.w.grVisible.findIndex(s => s.id === 's1'), d: 4 }; T.w.grAnc = null;
    const clr = Array.from(T.d.querySelectorAll('#mod-grafik button')).filter(b => /Изчисти избора/.test(b.textContent))[0];
    realClick(T.w, clr);
    ok('„Изчисти избора“: клетката остава, без „Изтрита…“', T.cell('s1', 5) === 'П' && T.toast() === TXT, T.toast());
    T.type('s1', 5, L); await T.saved();
    ok('„Назад“ е налично', T.w.grUndo.length === 1 && T.w.grRedo.length === 0);
    T.w.grChanges = [{ id: 'c', staff_id: 's1', day: 5 }];
    T.w.grUndoGo();
    ok('отказано „Назад“: буквата и стъпката остават', T.w.grRows.s1.letters[4] === L && T.w.grUndo.length === 1 && T.w.grRedo.length === 0, T.w.grUndo.length + '/' + T.w.grRedo.length);
    T.w.grChanges = [];
    T.w.grUndoGo(); await T.saved();
    ok('после минава', T.S.rows.s1[4] === 'П' && T.w.grUndo.length === 0);
    const P = await open(), M = P.S.codes('s1')[4] === 'Д3/З' ? 'В' : 'М', nl = P.S.rows.s2.slice(); nl[4] = 'ЗД';
    P.S.derived = [{ staff_id: 's2', letters: nl }];
    P.type('s1', 5, M); await P.saved();
    ok('редът от сървъра (втори договор) е на екрана', P.w.grRows.s2.letters[4] === 'ЗД');
    P.type('s1', 6, 'О');
    ok('следващ отказ не връща стария му вид', P.w.grRows.s2.letters[4] === 'ЗД' && P.cell('s1', 6) === 'П' && P.toast() === TXT, P.toast());
  }

  section('Ден с „Промяна“; отказ от сървъра');
  {
    const T = await open({ changes: [{ id: 'c1', staff_id: 's1', day: 5, planned_letter: 'П', planned_code: 'Д1/З', actual: 'Б', reason: 'x' }] });
    T.type('s1', 5, 'М');
    ok('насочва към ✎ Промени', T.toast() === 'За този ден вече има промяна — смени я в ✎ Промени.' && T.w.grRows.s1.letters[4] === 'П', T.toast());
    const U = await open(), L = U.S.codes('s1')[4] === 'Д3/З' ? 'В' : 'М';
    U.S.deny = ['official_changed', TXT];
    U.type('s1', 5, L);
    await U.saved();
    ok('сървърът отказва → клетката е от сървъра', U.saves().length === 1 && U.cell('s1', 5) === 'П', U.cell('s1', 5));
    ok('toast: НЕ е записана + причината', U.toast() === 'Корекцията НЕ е записана (С1): ' + TXT, U.toast());
    ok('нищо не чака запис', Object.keys(U.w.grDirty).length === 0);
  }

  section('Бутоните');
  {
    const T = await open();
    ok('няма „Подай“, 🔒 и „Ритъмът“ в одобрен месец', !T.btn(/Подай/) && !T.btn(/🔒/) && !T.btn(/Ритъмът/));
    ok('има „Постави“ и обяснение', T.btn(/Постави/) && !!T.d.getElementById('gr-wf-hint'));
    const N = await open({ noRight: true });
    N.type('s1', 5, 'М'); await N.saved();
    ok('без право — само за четене', N.cell('s1', 5) === 'П' && N.saves().length === 0 && !N.btn(/Постави/));
    const D = await open({ status: 'draft' });
    ok('черновата — както досега', D.btn(/Подай/) && D.btn(/🔒/) && !D.d.getElementById('gr-wf-hint'));
    D.type('s1', 5, 'О'); await D.saved();
    ok('черновата се записва без флага и без проверка', D.saves().length === 1 && !('work_fix' in D.saves()[0]) && D.cell('s1', 5) === 'О' && D.marks().length === 0);
  }
  report();
})().catch(e => { console.error(e); process.exit(1); });
