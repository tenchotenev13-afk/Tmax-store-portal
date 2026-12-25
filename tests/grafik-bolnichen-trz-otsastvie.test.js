/* Работен график — две решения на Тенчо от 24–25.12.2026 (сесия grafik-bolnichen-trz-otsastvie):
   А) „⚠ Под вътрешната норма“ не изброява човек, чиито часове липсват само заради Б / НО (числата са същите);
   Б) отсъствие от ТРЗ в официалния, което го няма в работния → знак в клетката, лента, „Приложи в работния“ през корекцията без
      връщане. Сървърът тук отказва със същото правило (GrafikEngine.workFixDiff); истинският — handler.test.ts („work_fix: …“).
   node tests/grafik-bolnichen-trz-otsastvie.test.js .
   МУТАЦИИ (25.12.2026) — 23 от 23 убити: Б / НО не се добавя; О или събота оправдава; двойка без сбор; знак и за работен код, и в
   официалния, и при съвпадащ ден; „Приложи“ без grWfCheck; бутон и за ТРЗ / view; „Промяна“ не се прескача; без ден по ден;
   официалният от новите букви; двигателят без fixCover, само по единия договор, с всяка буква, без before; без заключване докато пише; 💡 с болничния; работният без подадените
   кодове; отказът не се чисти; сървърът без was (тази — само в handler.test.ts).
   Оцелели: няма. */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));
const E = require(path.join(ROOT, 'grafik-engine.js'));
const SETUP = Object.assign({}, F.setup, { season: 'З1', day_codes: [], extra_days: [{ day: '2027-01-01', store_name: null }], missing: [], sectors: [],
  codes: F.setup.codes.concat([{ code: 'С', hours: null, kind: 'absence', seasons: null, legend: 'Друг отпуск' }]) });
const YM = '2027-01', DAYS = 31;
const person = (i, o) => Object.assign({ id: 's' + i, store_name: 'Враца', short_name: 'С' + i, full_name: 'Служител ' + i, contract_title: 'Продавач', sector_id: null, sort_order: i, hours_per_day: 8,
  hired_on: null, left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false }, o || {});
const wd = d => new Date(Date.UTC(2027, 0, d)).getUTCDay();
const work = d => d !== 1 && wd(d) !== 0 && wd(d) !== 6;
const WD = Array.from({ length: DAYS }, (_, i) => i + 1).filter(work);           // 20 делника = 160 ч.
const fill = (L, o) => Array.from({ length: DAYS }, (_, i) => (o && o[i + 1] !== undefined ? o[i + 1] : work(i + 1) ? L : ''));
const on = (ds, L) => { const o = {}; ds.forEach(d => { o[d] = L; }); return o; };
const fix = (sid, day, code, reason) => ({ id: 'f-' + sid + '-' + day, month_id: 'm-1', staff_id: sid, day, code, prev_code: 'Д1/З', reason: reason || 'В ОТПУСК ДО 20.01.2027', created_by: 'trz@temax.bg', created_at: '2026-12-24T09:00:00Z', updated_by: null, updated_at: null });
const REST = [8, 11, 12, 13, 14, 15, 18, 19, 20];

async function open(opt) {
  const status = opt.status || 'approved', kind = opt.kind || 'manager', filed = status !== 'draft';
  const STAFF = opt.staff || Object.keys(opt.rows).map((id, i) => person(i + 1, { id }));
  const USER = { id: 'u-m', email: 'm@temax.bg', display_name: 'Управител', role: 'manager', store_name: 'Враца' };
  const canFix = filed && ['manager', 'regional', 'admin'].indexOf(kind) >= 0;
  const S = { calls: [], work: [], rows: opt.rows, fixes: opt.fixes || [], changes: opt.changes || [], marked: opt.marked || [], ver: 1 };
  const comp = rows => E.computeMonth(SETUP, YM, STAFF.map(s => ({ staff: s, letters: rows[s.id], locked: {} })), null, {});
  S.snapshot = { header: { season: 'З1' }, hours_fill: true, rows: comp(S.rows).rows.map(r => ({ staff_id: r.staff.id, full_name: r.staff.full_name, hours_per_day: r.staff.hours_per_day, codes: r.codes, target: r.target, official: r.official, trz_rules: true, trz_days: true, regime_shifts: true })) };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: USER, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  if (opt.phone) h.w.grIsMobile = () => true;
  h.w.localStorage.setItem('gr-grid-group', 'flat'); h.w.localStorage.setItem('gr-official', '0');
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const b = JSON.parse(init.body), a = b.action;
    S.calls.push(b);
    if (S.during && a === 'save_rows') S.during();
    const reply = (st, body) => Promise.resolve({ ok: st === 200, status: st, json: () => Promise.resolve(JSON.parse(JSON.stringify(body))) });
    const no = (r, m) => reply(409, { ok: false, reason: r, message: m });
    if (a === 'me') return reply(200, { ok: true, kind, can_admin: kind === 'admin', name: 'Управител', email: USER.email, unlocked: true, stores: [{ name: 'Враца', can_edit: canFix || !filed, in_scope: true }] });
    if (a === 'load_month') return reply(200, { ok: true, store: b.store, month: b.month + '-01', can_edit: !filed, can_work_fix: opt.flagAll ? filed : canFix, work_fixes: S.work, status, state: status + '|x', can_fix: kind === 'trz',
      month_row: { id: 'm-1', store_name: b.store, month: b.month + '-01', status, submitted_by_name: 'Управител', snapshot: filed ? S.snapshot : null }, fixes: S.fixes, fix_names: { 'trz@temax.bg': 'Мария ТРЗ' },
      staff: STAFF, setup: SETUP, prev_month: null, prev_rows: [], rows: b.month === YM ? STAFF.map(s => ({ staff_id: s.id, letters: S.rows[s.id], locked: {}, updated_at: '2027-01-02T08:00:0' + S.ver + 'Z' })) : [] });
    if (a === 'changes_list') return reply(200, { ok: true, rows: S.changes, names: {}, trip_stores: [] });
    if (a === 'save_rows') {
      if (filed && b.work_fix !== true) return no('submitted', 'Графикът е подаден');
      const before = {}, after = {}, derived = [];
      STAFF.forEach(s => { before[s.id] = after[s.id] = { letters: S.rows[s.id], locked: {} }; });
      b.rows.forEach(r => { const L = r.letters.slice(); while (L.length < DAYS) L.push(''); after[r.staff_id] = { letters: L, locked: {} };
        const s = STAFF.filter(x => x.id === r.staff_id)[0], m = s.pair_id && STAFF.filter(x => x.pair_id === s.pair_id && x.id !== s.id)[0];
        if (m) { after[m.id] = { letters: E.pairLetters(L, E.prepare(SETUP)), locked: {} }; derived.push({ staff_id: m.id, letters: after[m.id].letters }); } });
      const cells = [];
      Object.keys(after).forEach(id => after[id].letters.forEach((x, i) => { if (x !== (before[id].letters[i] || '')) cells.push({ staff_id: id, day: i + 1, was: before[id].letters[i] || '', now: x }); }));
      if (filed) {
        if (cells.some(c => S.changes.some(x => x.staff_id === c.staff_id && x.day === c.day))) return no('work_fix_change', 'има промяна');
        if (cells.some(c => S.marked.indexOf(c.day) >= 0)) return no('work_fix_marked', 'отбелязан');
        if (E.workFixDiff({ setup: SETUP, ym: YM, staff: STAFF, before, after, snapshot: S.snapshot, fixes: S.fixes, was: S.work }).length) return no('official_changed', 'сменя официалния');
      }
      cells.forEach(c => { const o = S.work.filter(x => x.staff_id === c.staff_id && x.day === c.day)[0]; S.work = S.work.filter(x => x !== o).concat([{ staff_id: c.staff_id, day: c.day, was: o ? o.was : c.was, at: '2027-01-05T10:30:00Z', by_name: 'Управител' }]); });
      Object.keys(after).forEach(id => { S.rows[id] = after[id].letters; });
      S.ver++;
      return reply(200, { ok: true, month_id: 'm-1', saved: b.rows.length, derived, updated_at: '2027-01-02T08:00:0' + S.ver + 'Z', work_fixes: S.work });
    }
    return reply(200, { ok: true, rows: [], names: {}, trip_stores: [] });
  };
  h.doc.getElementById('mod-grafik').style.display = 'block';
  h.w.grStarted = true; h.w.grMonth = YM;
  await guard('loadGrafik()', () => h.w.loadGrafik());
  await ticks(8);
  if (h.w.grView !== 'grid') { h.w.grView = 'grid'; await h.w.grLoadMonth(); await ticks(8); }
  const T = { S, w: h.w, d: h.doc };
  T.el = (id, d) => h.doc.getElementById('gr-c-' + h.w.grVisible.findIndex(s => s.id === id) + '-' + (d - 1));
  T.cell = (id, d) => { const c = T.el(id, d).cloneNode(true); c.querySelectorAll('span').forEach(x => x.remove()); return c.textContent.trim(); };
  T.signs = () => Array.from(h.doc.querySelectorAll('td.gr-trzabs')).map(x => h.w.grVisible[+x.getAttribute('data-r')].id + ':' + (+x.getAttribute('data-d') + 1)).join();
  T.strip = () => { const e = h.doc.getElementById('gr-trzabs'); return e ? e.textContent : ''; };
  T.btns = () => h.doc.querySelectorAll('.gr-trzabs-btn');
  T.toast = () => { const t = h.doc.getElementById('toast'); return t ? t.textContent : ''; };
  T.saves = () => S.calls.filter(c => c.action === 'save_rows');
  T.official = async () => { h.w.grToggleOfficial(); const o = h.w.grCalc.rows.map(r => [r.staff.id, r.codes.join(','), r.official, r.target]); h.w.grToggleOfficial(); return JSON.stringify(o); };
  T.apply = async i => { realClick(h.w, T.btns()[i || 0]); await ticks(40); };
  T.under = async () => {
    const b = Array.from(h.doc.querySelectorAll('#mod-grafik button')).filter(x => /Подай/.test(x.textContent))[0];
    realClick(h.w, b); await ticks(4);
    const l = h.doc.getElementById('gr-under-list');
    return l ? Array.from(l.querySelectorAll('li')).map(x => x.textContent) : [];
  };
  T.color = id => h.doc.querySelector('#gr-row-' + id + ' .gr-diff').getAttribute('style');
  T.row = id => h.w.grCalc.rows.filter(x => x.staff.id === id)[0];
  return T;
}

(async () => {
  section('А: Б и НО не са повод за „Под вътрешната норма“');
  {
    const T = await open({ status: 'draft', rows: {
      all: fill('Б'), b3: fill('П', on([4, 5, 6], 'Б')), b3x: fill('П', Object.assign(on([4, 5, 6], 'Б'), on([12, 13], ''))),
      no: fill('НО'), nox: fill('П', Object.assign(on([4], 'НО'), on([12], ''))), o: fill('О'), ox: fill('П', Object.assign(on([4, 5], 'О'), on([12], ''))), sat: fill('П', Object.assign(on([9], 'Б'), on([12], ''))) } });
    const names = {}; T.w.grData.staff.forEach(s => { names[s.id] = s.full_name; });
    const x = ['all', 'b3', 'b3x', 'no'].map(id => T.row(id));
    ok('числата са същите: целта е 160, Б и НО — 0 ч.', x.map(r => [r.intTarget, r.intHours, r.intDiff].join('/')).join() === '160/0/-160,160/136/-24,160/120/-40,160/0/-160', x.map(r => [r.intTarget, r.intHours, r.intDiff].join('/')).join());
    ok('„До нормата“ показва същото число', /^-160/.test(T.d.querySelector('#gr-row-all .gr-diff').textContent), T.d.querySelector('#gr-row-all .gr-diff').textContent);
    ok('цял месец Б / 3 дни Б / НО — редът не е червен', ['all', 'b3', 'no', 'o'].every(id => /#16a34a/.test(T.color(id))), T.color('all'));
    ok('3 дни Б и 16 ч. липсващи — червен', /#dc2626/.test(T.color('b3x')) && /#dc2626/.test(T.color('ox')));
    ok('„Часове“ — без цвета „под“ само когато Б / НО го обяснява', !/background/.test(T.d.querySelector('#gr-row-all .gr-int').getAttribute('style')) && /background/.test(T.d.querySelector('#gr-row-b3x .gr-int').getAttribute('style')));
    ok('без 💡 „добави смени“ на болничния', !T.d.querySelector('#gr-row-all .gr-hint') && !!T.d.querySelector('#gr-row-b3x .gr-hint'));
    const day = d => T.w.grNormHint(T.row(d)), full = fill('П', on([12, 13], ''));
    const h1 = day('b3x'), bare = E.normHint(E.prepare(SETUP), E.monthInfo(YM, SETUP.extra_days), T.row('b3x').staff, full, {}, null, 'internal', ['', '', '', '', '', '']);
    ok('💡 иска само 16-те часа, не и болничния', !!h1 && !!bare && h1.kind === 'add' && h1.count === bare.count && h1.letter === bare.letter, JSON.stringify([h1, bare]).slice(0, 300));
    ok('броячът над мрежата', /^4 под 160/.test(T.w.grOffText(0)), T.w.grOffText(0));
    T.w.grSubmitIssues = () => [];                                 // официалната норма не е предметът тук
    const li = await T.under(), who = id => li.filter(t => t.indexOf(names[id] + ' —') === 0)[0] || '';
    ok('в прозореца са само четиримата с други липси', li.length === 4 && !who('all') && !who('b3') && !who('no') && !who('o'), li.join(' | '));
    ok('3 дни Б и още 16 ч. → 16 ч.', /не стигат 16 ч\. \(без 24 ч\. за Б \/ НО\)/.test(who('b3x')), who('b3x'));
    ok('НО — като Б', /не стигат 8 ч\. \(без 8 ч\. за Б \/ НО\)/.test(who('nox')), who('nox'));
    ok('О — както досега', /152 ч\. вместо поне 160$/.test(who('ox')), who('ox'));
    ok('Б в събота не оправдава нищо', /152 ч\. вместо поне 160$/.test(who('sat')), who('sat'));
  }
  section('А: два договора — по сбора');
  {
    const P = [person(1, { id: 'p1', pair_id: 'pp', pair_part: 1, hours_per_day: 4 }), person(2, { id: 'p2', pair_id: 'pp', pair_part: 2, hours_per_day: 4 })];
    const T = await open({ status: 'draft', staff: P, rows: { p1: fill('Б'), p2: fill('Б') } });
    ok('цял месец Б на двата договора — без предупреждение', T.w.grUnderInternal().length === 0 && T.w.grPairSum(T.row('p1')).intExc === 160, String(T.w.grPairSum(T.row('p1')).intExc));
  }

  const glo = () => ({ glo: fill('П', on([4, 5, 6, 7], 'О')), eli: fill('ЛД', on([5, 12, 14, 19, 21, 26, 28], '')) });
  const gfx = REST.map(d => fix('glo', d, 'О'));
  for (const kind of ['manager', 'regional', 'admin']) {
    section('Б: отпуск от ТРЗ върху смени — ' + kind);
    const T = await open({ kind, rows: glo(), fixes: gfx.concat([fix('glo', 5, 'О'), fix('eli', 6, 'Д3/З'), fix('eli', 4, 'Б', 'болничен')]) });
    ok('знак точно на дните със смяна; съвпадащ ден и работен код — без', T.signs() === 'eli:4,' + REST.map(d => 'glo:' + d).join() || T.signs() === REST.map(d => 'glo:' + d).join() + ',eli:4', T.signs());
    ok('подсказка: код, причина, кой, кога', /ТРЗ: О — В ОТПУСК ДО 20\.01\.2027 \(Мария ТРЗ, 24\.12\.2026/.test(T.el('glo', 8).title), T.el('glo', 8).title);
    ok('ред в лентата с периоди', T.strip().indexOf('8, 11–15, 18–20.01 — О (В ОТПУСК ДО 20.01.2027)') > 0, T.strip());
    ok('по бутон на човек', T.btns().length === 2);
    const off = await T.official(), i = Array.from(T.d.querySelectorAll('.gr-trzabs-row')).findIndex(x => x.getAttribute('data-id') === 'glo');
    await T.apply(i);
    ok('О е записано на сървъра за всички дни', REST.every(d => T.S.rows.glo[d - 1] === 'О'), T.S.rows.glo.join() + ' / ' + T.toast());
    ok('един запис, като корекция, с версия', T.saves().length === 1 && T.saves()[0].work_fix === true && !!T.saves()[0].rows[0].version, JSON.stringify(T.saves()).slice(0, 200));
    ok('знакът и редът на човека ги няма, другият остава', T.signs() === 'eli:4' && T.btns().length === 1, T.signs());
    ok('клетката показва О', T.cell('glo', 8) === 'О');
    ok('toast: приложено, официалният е същият', /Приложено в работния.*8, 11–15, 18–20\.01\. Официалният е същият/.test(T.toast()), T.toast());
    ok('официалният изглед — буквално същият (кодове, часове, цел)', await T.official() === off);
    await T.apply(0);
    ok('дълги смени (ЛД → Б): минава и официалният пак е същият', T.S.rows.eli[3] === 'Б' && T.signs() === '' && !T.strip() && await T.official() === off, T.toast());
    ok('снимката и статусът не са пипани', !T.S.calls.some(c => /submit|return|approve|fix_set/.test(c.action)));
  }

  section('Б: почивка от ТРЗ → „Приложи“ изчиства клетката; НО се записва като НО');
  {
    const T = await open({ rows: glo(), fixes: [fix('glo', 12, '', 'почива'), fix('glo', 13, 'Н', 'неплатен')] });
    ok('лентата казва почивка и Н', /12\.01 — почивка \(почива\)/.test(T.strip()) && /13\.01 — Н \(неплатен\)/.test(T.strip()), T.strip());
    await T.apply();
    ok('клетката е празна, другата — НО', T.S.rows.glo[11] === '' && T.S.rows.glo[12] === 'НО' && T.signs() === '', T.S.rows.glo.join() + T.toast());
  }

  section('Б: прескочени дни — с причина');
  {
    const ch = { id: 'c1', staff_id: 'glo', day: 12, planned_letter: 'П', actual: 'В', reason: 'смяна', source: 'manual' };
    const T = await open({ rows: glo(), fixes: gfx.concat([fix('glo', 27, 'С', 'сватба')]), changes: [ch], marked: [14] });
    ok('причината се вижда предварително', /Не се прилага: 12\.01 — има „Промяна“.*27\.01 — буква „С“ няма в работния/.test(T.strip()), T.strip());
    await T.apply();
    ok('останалите са приложени', REST.filter(d => d !== 12 && d !== 14).every(d => T.S.rows.glo[d - 1] === 'О'), T.S.rows.glo.join());
    ok('денят с „Промяна“ и отбелязаният в „Днес“ — не', T.S.rows.glo[11] === 'П' && T.S.rows.glo[13] === 'П' && T.S.rows.glo[26] === 'П');
    ok('toast: кои и защо', /Прескочени:/.test(T.toast()) && /12\.01 — има „Промяна“/.test(T.toast()) && /14\.01 — отбелязан в ✅ Днес/.test(T.toast()), T.toast());
    ok('знакът остава на прескочените, бутон вече няма', T.signs() === 'glo:12,glo:14,glo:27' && T.btns().length === 0, T.signs());
    const A = await open({ rows: glo(), fixes: [fix('glo', 12, 'О')], changes: [Object.assign({}, ch, { actual: 'О' })] });
    ok('„Промяна“ с отсъствие — работният вече го показва → без знак', A.signs() === '' && !A.strip());
    const W = await open({ rows: { glo: fill('П', { 9: 'П' }) }, fixes: [fix('glo', 9, 'О')] });
    ok('О в събота не се въвежда — казва го, без бутон', /9\.01 — почивен ден/.test(W.strip()) && W.btns().length === 0, W.strip());
  }

  section('Б: след „Приложи“ — правилото е спрямо подадения график');
  {
    const L = 'ЛД,ЛД,,П,ЛД,ЛД,,,ЛД,ЛД,П,,ЛД,ЛД,,,ЛД,ЛД,,,ЛД,ЛД,,,ЛД,ЛД,,,ЛД,ЛД,'.split(',');
    const st = [person(1, { id: 'a' })], fx = [14, 18, 21].map(d => fix('a', d, 'О')), set = (l, d, v) => l.map((x, i) => (i === d - 1 ? v : x));
    const calc = l => E.computeMonth(SETUP, YM, [{ staff: st[0], letters: l, locked: {} }], null, {}).rows[0].codes;
    const snap = { hours_fill: true, rows: [{ staff_id: 'a', codes: calc(L), trz_rules: true, trz_days: true, regime_shifts: true }] };
    const diff = (b, a, was, f) => E.workFixDiff({ setup: SETUP, ym: YM, staff: st, before: { a: { letters: b, locked: {} } }, after: { a: { letters: a, locked: {} } }, snapshot: snap, fixes: f || fx, was: was || [] }).length;
    const O = [14, 18, 21].reduce((l, d) => set(l, d, 'О'), L), was = [14, 18, 21].filter(d => L[d - 1] !== 'О').map(d => ({ staff_id: 'a', day: d, was: L[d - 1] }));
    ok('„Приложи“ минава', diff(L, O) === 0);
    let same = 0, all = 0, no = 0;
    for (let d = 1; d <= DAYS; d++) for (const v of ['', 'П', 'В', 'М', 'ЛД', 'О', 'Б']) { if ([14, 18, 21].indexOf(d) >= 0 || v === L[d - 1]) continue; all++; const p = !!diff(L, set(L, d, v)), q = !!diff(O, set(O, d, v), was); if (p === q) same++; if (p) no++; }
    ok('всяка следваща корекция получава същия отговор като преди „Приложи“', same === all && no > 20 && no < all, same + '/' + all + ', отказани ' + no);
    ok('махната поправка: връщане на подадената буква — минава', diff(O, L, was, []) === 0);
    ok('махната поправка: друга буква — не', diff(O, set(L, 14, ''), was, []) > 0);
    ok('П → О → Б под поправка О — отказ, както П → Б', diff(O, set(O, 14, 'Б'), was) > 0 && diff(L, set(L, 14, 'Б')) > 0);
    const T = await open({ staff: st, rows: { a: L.slice() }, fixes: fx });
    const work = () => JSON.stringify([T.row('a').codes.filter((c, i) => [14, 18, 21].indexOf(i + 1) < 0), T.w.grOffText(T.w.grOffCount()), T.row('a').official, T.row('a').target]), w0 = work();
    await T.apply();
    ok('работният изглед: кодовете на другите дни и „извън нормата (офиц.)“ — същите', work().split(' · ').pop() === w0.split(' · ').pop() && JSON.parse(work())[0].join() === JSON.parse(w0)[0].join(), w0 + ' → ' + work());
    ok('…а приложеният ден е О', T.row('a').codes[13] === 'О', T.row('a').codes[13]);
  }

  section('Б: докато „Приложи“ пише');
  {
    const T = await open({ rows: glo(), fixes: gfx });
    let set = null; T.S.during = () => { set = T.w.grSetCell(T.w.grVisible.findIndex(s => s.id === 'glo'), 24, 'В'); };
    await T.apply();
    ok('мрежата не приема букви и няма втори запис', set === false && T.saves().length === 1 && T.w.grLocked() === false, String(set));
    const M = await open({ rows: glo(), fixes: [fix('glo', 14, 'О')], marked: [14] });
    await M.apply();
    ok('отказаният ден — с причина и без бутон', M.btns().length === 0 && /14\.01 — отбелязан/.test(M.strip()), M.strip());
    M.S.marked = []; await M.w.grLoadMonth(); await ticks(10);
    ok('след ново зареждане се пита пак', M.btns().length === 1);
    await M.apply();
    ok('…и минава', M.S.rows.glo[13] === 'О', M.toast());
  }

  section('Б: проверката в браузъра е пред записа');
  {
    const T = await open({ rows: glo(), fixes: gfx });
    T.w.grData.fixes = T.w.grData.fixes.map(f => Object.assign({}, f)); T.w.grUpdate();
    T.w.GrafikEngine.workFixDiff = () => [{ staff_id: 'glo', day: 25, from: 'Д1/З', to: '' }];
    await T.apply();
    ok('откаже ли grWfCheck — нищо не тръгва към сървъра', T.saves().length === 0 && T.S.rows.glo[7] === 'П', String(T.saves().length));
    ok('и се казва защо', /Нищо не е приложено.*сменя официалния график/.test(T.toast()), T.toast());
  }

  section('Б: два договора');
  {
    const P = [person(1, { id: 'p1', pair_id: 'pp', pair_part: 1, hours_per_day: 4 }), person(2, { id: 'p2', pair_id: 'pp', pair_part: 2, hours_per_day: 4 })];
    const rows = () => ({ p1: fill('П'), p2: fill('В') });
    const T = await open({ staff: P, rows: rows(), fixes: [fix('p1', 12, 'О'), fix('p2', 12, 'О')] });
    ok('един знак — на реда на човека', T.signs() === 'p1:12' && T.btns().length === 1, T.signs());
    await T.apply();
    ok('приложено на двата', T.S.rows.p1[11] === 'О' && T.S.rows.p2[11] === 'О', T.toast());
    const O = await open({ staff: P, rows: rows(), fixes: [fix('p2', 12, 'О')] });
    ok('поправка само на втория — знакът се вижда', O.signs() === 'p1:12', O.signs());
    await O.apply();
    ok('…но не се прилага: другият договор би се сменил', O.S.rows.p1[11] === 'П' && /12\.01 — сменя официалния график/.test(O.toast()), O.toast());
  }

  section('Б: кой какво вижда; къде го няма');
  {
    for (const kind of ['trz', 'view']) {
      const T = await open({ kind, rows: glo(), fixes: gfx, flagAll: true });   // дори сървърът да каже, че може
      ok(kind + ': знакът — да, бутон и лента — не', T.signs().split(',').length === 9 && T.btns().length === 0 && !T.strip(), T.signs());
      T.w.grTrzApply('glo'); await ticks(10);
      ok(kind + ': и през функцията — нищо', T.saves().length === 0);
    }
    const D = await open({ status: 'draft', rows: glo(), fixes: gfx });
    ok('чернова — нищо', D.signs() === '' && !D.strip());
    const T = await open({ rows: glo(), fixes: gfx });
    T.w.grToggleOfficial();
    ok('официалният изглед — без знака и лентата', T.signs() === '' && !T.strip());
    T.w.grToggleOfficial();
    let html = ''; try { T.w.grPrintWork(); html = (T.d.getElementById('mod-print') || {}).innerHTML || ''; } catch (e) { html = 'ГРЕШКА ' + e.message; }
    ok('работният печат — без знака', html.length > 500 && !/trzabs|ТРЗ:/.test(html), html.slice(0, 120));
    const M = await open({ phone: true, rows: glo(), fixes: gfx });
    M.w.grMobSetMode('person'); M.w.grMobPickStaff('glo');
    ok('телефон: знак по дни, без лента и бутон', M.d.querySelectorAll('.gr-trzabs-mark').length === 9 && !M.strip() && M.btns().length === 0, String(M.d.querySelectorAll('.gr-trzabs-mark').length));
    M.w.grMobSetMode('day'); M.w.grMobPickDay(7);
    ok('телефон, по ден: знак на човека', M.d.querySelectorAll('.gr-trzabs-mark').length === 1);
  }
  report();
})();
