/* Работен график — двама в един месец (23.12.2026, сесия grafik-obnovyavane-kolegi).
   (1) save_rows носи версията на всеки ред; 409 row_changed → червен toast, ⚠ на реда, нашите букви остават (незаписани),
       останалите редове се записват; „Обнови“ пита, преди да ги махне.
   (2) month_stamp на 60 сек.: сменено и нищо незаписано → тихо обновяване (изборът — по човек, скролът — същият); има
       незаписано → лента, без презареждане; скрит таб / друг модул / зареждане / прозорец → не се пита.
   (3) „🏬 Обекти“ — статусите, с отметките.
   Фалшивият сървър сверява версиите като grafik-api (handler.ts, rowConflicts); правилата му са в handler.test.ts.
   node tests/grafik-obnovyavane-kolegi.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));
const SETUP = Object.assign({}, F.setup, { extra_days: [], missing: [], sectors: [{ id: 'sec', name: 'Склад', sort_order: 1 }] });
const USER = { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Враца' };
const JAN = '2027-01', FEB = '2027-02';
const person = (i, ord) => ({ id: 's' + i, store_name: 'Враца', short_name: 'С' + i, full_name: 'Служител ' + i, contract_title: 'Продавач', sector_id: 'sec', sort_order: ord === undefined ? i : ord, hours_per_day: 8,
  hired_on: null, left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false });
const wait = ms => new Promise(r => setTimeout(r, ms));
const later = () => { let go; const p = new Promise(r => { go = r; }); return { p, go }; };
const trim = L => { L = L.slice(); while (L.length && !L[L.length - 1]) L.pop(); return L.join('|'); };

async function open(opt) {
  opt = opt || {};
  let clock = Date.parse('2027-01-05T08:00:00Z');
  const now = () => new Date(clock += 60000).toISOString();
  const S = { staff: [1, 2, 3].map(i => person(i)), state: 'draft||||', status: 'draft', stateBy: null, rows: {}, fail: {}, holds: {}, calls: [],
    ov: [{ store: 'Враца', state: 'draft||||', status: 'draft' }, { store: 'Кърджали', state: 'submitted|a|||', status: 'submitted', can_approve_regional: true }, { store: 'Шумен', state: 'submitted|b|||', status: 'submitted', can_approve_regional: true }] };
  const put = (id, L, by) => { S.rows[id] = { staff_id: id, letters: L, locked: {}, updated_at: now(), by: by }; };
  put('s1', ['В', 'В', 'В'], 'Админ'); put('s2', ['', '', 'П'], 'Админ');
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: USER, data: {}, confirm: opt.confirm === undefined ? true : opt.confirm, globals: { currentSession: 'sess.sig' } });
  h.w.localStorage.setItem('gr-grid-group', 'flat'); h.w.localStorage.setItem('gr-official', '0');
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const b = JSON.parse(init.body), a = b.action;
    S.calls.push(b);
    const reply = (status, body) => ({ ok: status === 200, status, json: () => Promise.resolve(JSON.parse(JSON.stringify(body))) });
    const answer = () => {
      const f = S.fail[a];
      if (f === 'lost') { save(b); throw new Error('мрежата падна след записа'); }
      if (f) return reply(f, { ok: false, message: 'boom' });
      if (a === 'me') return reply(200, { ok: true, kind: 'admin', can_admin: true, name: USER.display_name, email: USER.email, unlocked: true, stores: ['Враца', 'Кърджали', 'Шумен'].map(n => ({ name: n, can_edit: true, in_scope: true })) });
      if (a === 'save_rows') return save(b);
      if (a === 'month_stamp') return b.store
        ? reply(200, { ok: true, state: S.state, status: S.status, state_by: S.stateBy, rows: b.month === JAN ? Object.values(S.rows).map(r => ({ staff_id: r.staff_id, updated_at: r.updated_at, by_name: r.by })) : [] })
        : reply(200, { ok: true, stores: S.ov.map(s => ({ store: s.store, state: s.state, status: s.status, by_name: s.by })) });
      if (a === 'overview') return reply(200, { ok: true, month: b.month + '-01', stores: S.ov, no_company: [] });
      if (a === 'load_month') return reply(200, { ok: true, store: b.store, month: b.month + '-01', can_edit: S.status === 'draft', state: S.state, status: S.status, month_row: { id: 'm', status: S.status }, staff: S.staff, setup: SETUP, prev_month: null,
        rows: b.month === JAN ? Object.values(S.rows).map(r => ({ staff_id: r.staff_id, letters: r.letters, locked: r.locked, updated_at: r.updated_at })) : [], prev_rows: [] });
      return reply(200, { ok: true, rows: [], names: {}, trip_stores: [] });
    };
    const save = q => {
      const bad = q.rows.filter(r => { const c = S.rows[r.staff_id]; return r.version !== undefined && c && c.updated_at !== r.version && trim(c.letters) !== trim(r.letters); });
      if (bad.length) return reply(409, { ok: false, reason: 'row_changed', message: 'Редът е сменен', conflicts: bad.map(r => { const c = S.rows[r.staff_id]; return { staff_id: r.staff_id, by_name: c.by, at: c.updated_at, letters: c.letters, locked: c.locked }; }) });
      const at = now(); q.rows.forEach(r => { S.rows[r.staff_id] = { staff_id: r.staff_id, letters: r.letters, locked: r.locked, updated_at: at, by: 'Админ' }; });
      return reply(200, { ok: true, derived: [], updated_at: at });
    };
    const hk = S.holds[a];
    return hk ? hk.p.then(answer) : new Promise(r => r(answer()));
  };
  h.doc.getElementById('mod-grafik').style.display = 'block';   // както showModule('grafik')
  h.w.grStarted = true; h.w.grMonth = JAN;
  await guard('loadGrafik()', () => h.w.loadGrafik());
  await ticks(8);
  const T = { S, w: h.w, d: h.doc, h, put };
  T.grid = () => h.doc.getElementById('gr-grid');
  T.key = k => { const g = T.grid(), e = { type: 'keydown', key: k, target: g, currentTarget: g, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, preventDefault() {}, stopPropagation() {} }; h.w.eval('(function(event){' + g.getAttribute('onkeydown') + '})').call(g, e); };
  T.click = sel => { const b = h.doc.querySelector(sel); ok('има ' + sel, !!b); if (b) realClick(h.w, b); };
  T.cell = (id, d) => { const r = h.w.grVisible.findIndex(s => s.id === id), c = h.doc.getElementById('gr-c-' + r + '-' + d); return c ? c.textContent.replace('▾', '').trim() : null; };
  T.n = a => S.calls.filter(c => c.action === a).length;
  T.saves = () => S.calls.filter(c => c.action === 'save_rows');
  T.toast = () => { const t = h.doc.getElementById('toast'); return t ? t.textContent : ''; };
  T.bar = () => { const e = h.doc.getElementById('gr-stale'); return e ? e.textContent : ''; };
  T.name = id => h.doc.querySelector('#gr-row-' + id + ' .gr-name');
  T.tick = async () => { await h.w.grStampTick(); await ticks(10); };
  T.hide = v => Object.defineProperty(h.doc, 'hidden', { configurable: true, get: () => v });
  T.asks = () => h.calls.confirm.length;
  T.hide(false);                                             // jsdom казва hidden = true
  return T;
}

(async () => {
  section('1. Колега сменя реда → 409: toast, ⚠, нашите букви остават, другият ред се записва');
  {
    const T = await open();
    T.put('s1', ['ЛД', 'ЛД', 'ЛД'], 'Иван Петров');
    const at = T.w.grHm(T.S.rows.s1.updated_at);
    T.key('М'); T.w.grSelect(1, 0); T.key('М');               // наша буква по s1 и по s2, преди автозаписа
    await wait(950); await ticks(10);
    ok('първият запис носи версиите', T.saves()[0].rows.every(r => typeof r.version === 'string'), JSON.stringify(T.saves()[0]));
    ok('toast: на кого е редът, кой и кога', T.toast() === 'Редът на Служител 1 е сменен от Иван Петров в ' + at + ' — обнови', T.toast());
    ok('…червен', /220, 38, 38|dc2626/.test(T.d.getElementById('toast').style.background), T.d.getElementById('toast').style.background);
    ok('нашата буква е на екрана', T.cell('s1', 0) === 'М' && T.w.grRows.s1.letters[0] === 'М', T.cell('s1', 0));
    ok('редът е маркиран, другият — не', /⚠/.test(T.name('s1').textContent) && T.name('s1').classList.contains('gr-conf') && !/⚠/.test(T.name('s2').textContent));
    ok('„Незаписано“ с името, до часа на другия запис', /Незаписано: С1/.test(T.d.getElementById('gr-save').textContent), T.d.getElementById('gr-save').textContent);
    ok('редът на колегата в базата е непокътнат', T.S.rows.s1.letters.join() === 'ЛД,ЛД,ЛД');
    ok('другият ред е записан', T.S.rows.s2.letters[0] === 'М', JSON.stringify(T.S.rows.s2));
    const n = T.saves().length;
    T.w.grSelect(0, 1); T.key('П'); await wait(950); await ticks(6);
    ok('писане пак в реда — остава само на екрана', T.saves().length === n && T.cell('s1', 1) === 'П', T.saves().length + ' ' + n);
    ok('…и не е записано за grFlush (смяната на месеца и „Подай“ питат / спират)', (await T.w.grFlush()) === false);
    const l = T.n('load_month');
    await T.tick();
    ok('проверката не презарежда над незаписаното', T.n('load_month') === l && T.cell('s1', 0) === 'М');
    await T.w.grLoadMonth(); await ticks(8);
    ok('презареждане по друг повод — нашите букви и ⚠ остават', T.cell('s1', 0) === 'М' && /⚠/.test(T.name('s1').textContent), T.cell('s1', 0));
    T.click('#gr-stale-btn'); await ticks(12);
    ok('„Обнови“ пита с името', T.asks() === 1 && /С1.*НЕ са записани/.test(String(T.h.calls.confirm[0])), JSON.stringify(T.h.calls.confirm));
    ok('после е редът на колегата, без ⚠ и лента', T.cell('s1', 0) === 'ЛД' && !/⚠/.test(T.name('s1').textContent) && !T.bar(), T.cell('s1', 0) + T.bar());
    T.w.grSelect(0, 0); T.key('П'); await wait(950); await ticks(6);
    ok('след обновяването редът пак се записва', T.S.rows.s1.letters[0] === 'П', JSON.stringify(T.S.rows.s1));
  }
  {
    const T = await open({ confirm: false });
    T.put('s1', ['ЛД'], 'Иван'); T.key('М'); await wait(950); await ticks(8);
    T.click('#gr-stale-btn'); await ticks(10);
    ok('„Обнови“ → Отказ: нищо не се губи', T.cell('s1', 0) === 'М' && /⚠/.test(T.name('s1').textContent));
    T.click('button[title="Следващ месец"]'); await ticks(12);
    ok('▶ пита; отказ → остава в месеца', T.asks() === 2 && T.w.grMonth === JAN && T.cell('s1', 0) === 'М', T.asks() + ' ' + T.w.grMonth);
  }

  section('2. Поредни собствени записи, нов ред, изгубен отговор — без лъжлив конфликт');
  {
    const T = await open();
    T.key('М'); await wait(950); await ticks(6); T.w.grSelect(0, 0); T.key('П'); await wait(950); await ticks(6);
    ok('два записа подред минават', T.saves().length === 2 && !T.w.grConfN() && T.S.rows.s1.letters[0] === 'П', JSON.stringify(T.saves()));
    T.w.grSelect(2, 0); T.key('М'); await wait(950); await ticks(6);
    ok('човек без ред — version: null', T.saves()[2].rows[0].version === null && T.S.rows.s3.letters[0] === 'М', JSON.stringify(T.saves()[2]));
    const l = T.n('load_month'); await T.tick();
    ok('собствените записи не са „колега“', T.n('month_stamp') === 1 && T.n('load_month') === l && !T.bar());
    T.S.fail.save_rows = 'lost'; T.w.grSelect(0, 0); T.key('В'); await wait(950); await ticks(6);
    delete T.S.fail.save_rows; T.w.grSelect(0, 1); T.key('М'); await wait(950); await ticks(10);
    ok('записано, но отговорът се изгуби → следващият запис минава', !T.w.grConfN() && T.S.rows.s1.letters.slice(0, 2).join() === 'В,М', JSON.stringify(T.S.rows.s1) + T.toast());
  }

  section('3. Сменено, нищо незаписано → тихо обновяване; изборът и скролът остават');
  {
    const T = await open();
    T.w.grSelect(1, 5); await ticks(2);
    T.d.getElementById('gr-grid-wrap').scrollLeft = 140;
    T.S.staff = [person(9, 0)].concat(T.S.staff);              // нов човек най-отгоре — s2 слиза с един ред
    T.put('s1', ['ЛД'], 'Иван Петров');
    let shown = false; const show = T.w.grLoadingShow; T.w.grLoadingShow = function () { show(); if (T.d.getElementById('gr-loading')) shown = true; };
    await T.tick();
    ok('новите букви са на екрана', T.cell('s1', 0) === 'ЛД', T.cell('s1', 0));
    ok('toast с името', T.toast() === 'Обновено — Иван Петров промени графика', T.toast());
    ok('избран е същият човек и ден', T.w.grVisible[T.w.grSel.r].id === 's2' && T.w.grSel.d === 5, JSON.stringify(T.w.grSel));
    ok('скролът е същият', T.d.getElementById('gr-grid-wrap').scrollLeft === 140);
    ok('без „Зарежда се…“, без лента', !shown && !T.bar());
    const l = T.n('load_month'); await T.tick();
    ok('втора проверка — без ново зареждане', T.n('load_month') === l);
    T.key('М'); await wait(950); await ticks(6);
    ok('след обновяването се пише в същия човек', T.S.rows.s2.letters[5] === 'М', JSON.stringify(T.S.rows.s2));
    T.S.state = 'submitted|x|||'; T.S.status = 'submitted'; T.S.stateBy = 'Мария';
    await T.tick();
    ok('подаден от колега → обновено, заключено', T.toast() === 'Обновено — графикът е подаден (Мария)' && !T.w.grCanEdit(), T.toast());
  }

  section('4. Сменено и има незаписано → лента, нищо не се презарежда само');
  {
    const T = await open();
    T.S.fail.save_rows = 500; T.w.grSelect(1, 0); T.key('М'); await wait(950); await ticks(6);
    T.put('s1', ['ЛД'], 'Иван'); const l = T.n('load_month');
    await T.tick();
    ok('лентата с бутон', /Колега промени графика \(Иван\) — обнови/.test(T.bar()) && !!T.d.getElementById('gr-stale-btn'), T.bar());
    ok('нищо не е презаредено, нашето е на екрана', T.n('load_month') === l && T.cell('s2', 0) === 'М' && T.cell('s1', 0) === 'В');
    delete T.S.fail.save_rows; T.click('#gr-stale-btn'); await ticks(14);
    ok('„Обнови“ първо записва нашето (без въпрос), после зарежда', T.asks() === 0 && T.S.rows.s2.letters[0] === 'М' && T.cell('s2', 0) === 'М' && T.cell('s1', 0) === 'ЛД' && !T.bar(), T.asks() + JSON.stringify(T.S.rows));
    // Писане, докато тихото обновяване чака отговора: нашата буква не се губи.
    T.put('s1', ['П'], 'Иван'); const hold = later(); T.S.holds.load_month = hold;
    const p = T.w.grStampTick(); await ticks(6); T.w.grSelect(1, 1); T.key('М'); await ticks(1); hold.go(); await p; delete T.S.holds.load_month; await ticks(4);
    ok('започнато писане по време на обновяването → отказва се', T.cell('s2', 1) === 'М' && T.cell('s1', 0) === 'ЛД', T.cell('s2', 1) + T.cell('s1', 0));
    await wait(950); await ticks(6); await T.tick();
    ok('записва се, следващата проверка обновява', T.S.rows.s2.letters[1] === 'М' && T.cell('s2', 1) === 'М' && T.cell('s1', 0) === 'П', JSON.stringify(T.S.rows));
  }

  section('5. Кога не се пита');
  {
    const T = await open(), n = () => T.n('month_stamp');
    T.put('s1', ['ЛД'], 'Иван');
    T.hide(true); await T.tick(); ok('скрит таб', n() === 0, n()); T.hide(false);
    const m = T.d.getElementById('mod-grafik'), was = m.style.display;
    m.style.display = 'none'; await T.tick(); ok('друг модул', n() === 0); m.style.display = was;
    T.d.body.insertAdjacentHTML('beforeend', '<div class="modal-bg open" id="x-m"></div>'); await T.tick(); ok('отворен прозорец', n() === 0); T.d.getElementById('x-m').remove();
    T.w.grSetView('staff'); await ticks(4); await T.tick(); ok('👥 Персонал', n() === 0); T.w.grSetView('grid'); await ticks(4);
    const hold = later(); T.S.holds.load_month = hold; T.click('button[title="Следващ месец"]'); await ticks(4);
    ok('зарежда се (grLocked)', T.w.grLocked()); await T.tick(); ok('…не се пита', n() === 0); hold.go(); await ticks(12);
    await T.tick(); ok('видим, зареден — пита за отворения месец', n() === 1 && T.S.calls.filter(c => c.action === 'month_stamp')[0].month === FEB, n());
  }

  section('6. „🏬 Обекти“: статусите');
  {
    const T = await open();
    T.w.grSetView('overview'); await ticks(10);
    const l = T.n('overview'); await T.tick();
    ok('нищо сменено — само леката заявка', T.n('month_stamp') === 1 && T.n('overview') === l && T.S.calls.filter(c => c.action === 'month_stamp')[0].store === undefined);
    const box = s => { const i = T.w.grOverview.stores.findIndex(x => x.store === s); return T.d.querySelector('#gr-ov-' + i + ' input.gr-ov-sel'); };
    box('Кърджали').checked = true;
    Object.assign(T.S.ov[0], { state: 'submitted|c|||', status: 'submitted', by: 'Мария', submitted_by_name: 'Мария' });
    await T.tick();
    ok('новият статус е на екрана', /Подаден — чака регионалния/.test(T.d.getElementById('gr-ov-0').textContent), T.d.getElementById('gr-ov-0').textContent);
    ok('toast: обект, статус, кой', T.toast() === 'Обновено — Враца: подаден (Мария)', T.toast());
    ok('отметката остава, броят — също', box('Кърджали').checked && !box('Шумен').checked && T.d.getElementById('gr-ov-sel-n').textContent === '1');
    const k = T.n('month_stamp'); T.hide(true); await T.tick(); ok('скрит таб — не се пита', T.n('month_stamp') === k);
  }

  section('7. „Подай“, докато колега е създал ред, който тук липсва');
  {
    const T = await open();
    T.put('s3', ['ЛД', 'ЛД'], 'Иван');                       // тук s3 е без ред → „Подай“ праща празен ред за него
    await T.w.grSubmitGo(); await ticks(6);
    ok('не е подаден, редът на колегата не е изтрит', T.n('submit') === 0 && T.S.rows.s3.letters.join() === 'ЛД,ЛД', JSON.stringify(T.S.rows.s3));
    ok('казва защо и предлага „Обнови“', /Не може да се подаде/.test(T.toast()) && /Иван/.test(T.bar()), T.toast() + T.bar());
    T.click('#gr-stale-btn'); await ticks(12);
    ok('след „Обнови“ редът се вижда; проверката пак работи', T.cell('s3', 0) === 'ЛД' && T.w.grStampOn(), T.cell('s3', 0));
  }

  section('8. Смененият ред преживява нова версия на портала и паднало зареждане; ПИН-ът пак заключва');
  {
    const T = await open();
    ok('нищо незаписано → порталът може да се обнови', T.w.portalHasUnsaved() === false);
    T.put('s1', ['ЛД'], 'Иван'); T.key('М'); await wait(950); await ticks(8);
    ok('ред с ⚠ → порталът не се презарежда сам', T.w.grConfN() === 1 && T.w.portalHasUnsaved() === true);
    T.S.fail.load_month = 500; await T.w.grLoadMonth(); await ticks(6);
    ok('паднало зареждане: редът още чака, смяната пита', T.w.grData === null && T.w.grConfN() === 1 && (await T.w.grFlush()) === false);
    delete T.S.fail.load_month; await T.w.loadGrafik(); await ticks(8);
    ok('следващото зареждане го показва с ⚠ и нашата буква', T.cell('s1', 0) === 'М' && /⚠/.test(T.name('s1').textContent), T.cell('s1', 0));
  }
  {
    const T = await open(), ev = t => T.d.dispatchEvent(new T.w.Event(t));
    T.put('s1', ['ЛД'], 'Иван'); T.w.grLastAct = 5; await T.tick();
    ev('scroll');
    ok('скролът след тихото обновяване не е действие', T.cell('s1', 0) === 'ЛД' && T.w.grLastAct === 5, T.w.grLastAct);
    ok('тихото зареждане е auto, ръчното — не', T.S.calls.filter(c => c.action === 'load_month').map(c => c.auto === true).join() === 'false,true');
    T.w.grQuietAt = 0; ev('scroll'); ok('истинският скрол — да', T.w.grLastAct > 5);
  }
  report();
})();
