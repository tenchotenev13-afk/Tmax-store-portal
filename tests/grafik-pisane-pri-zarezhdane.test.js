/* Работен график — писане, докато новият месец се зарежда (22.12.2026, сесия grafik-otvoreni-dva-dogovora).
   Сценарият: ▶ / смяна на обект сменя месеца веднага, а редовете на екрана са на стария, докато grafik-api отговори;
   написаното в това време (или вторият ▶ след паднал запис) тръгваше като save_rows към НОВИЯ месец.
   Правилото: докато зареждането не е приключило, мрежата не приема нищо и се вижда „Зарежда се…“; чакащият запис
   отива към месеца, от който са редовете.
   Мутации (върху grafik.js, базата — зелена): 14 от 17 убити — „Днес“ при недозареден месец; „Подай“ след ▶; без заключване; без него, докато тече записът; само без
   grLoading; записът към избрания месец; изоставеното остава; недописаното не се записва; чакащият запис не се изчаква;
   висящият запис след ПИН; grSetCell без преграда; без „Зарежда се…“; отказ → остава заключено. Оцелели 3 (двойна преграда,
   видимото поведение е същото): без сверката на месеца в grLocked (grLoading вече заключва); без чистене на буфера в
   grSwitchStart (grCommitEdit го чисти); без grLoading = 0 при паднало зареждане (grData е null — няма мрежа).
   node tests/grafik-pisane-pri-zarezhdane.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));
const SETUP = Object.assign({}, F.setup, { extra_days: [], missing: [], sectors: [{ id: 'sec', name: 'Склад', sort_order: 1 }] });
const USER = { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Враца' };
const JAN = '2027-01', FEB = '2027-02', MAR = '2027-03';
const STAFF = [1, 2].map(i => ({ id: 's' + i, store_name: 'Враца', short_name: 'С' + i, full_name: 'Служител ' + i, contract_title: 'Продавач', sector_id: 'sec', sort_order: i, hours_per_day: 8,
  hired_on: null, left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false }));
const later = () => { let go; const p = new Promise(r => { go = r; }); return { p, go }; };
const wait = ms => new Promise(r => setTimeout(r, ms));

// Базата на фалшивия сървър: обект|месец → staff_id → букви. hold — действието чака, докато тестът го пусне.
async function open(opt) {
  opt = opt || {};
  const DB = {}, calls = [], holds = {}, st = { fail: {} };
  const key = (s, m) => s + '|' + m.slice(0, 7);
  DB['Враца|' + JAN] = { s1: ['В', 'В', 'В'], s2: ['', '', 'П'] };
  DB['Враца|' + FEB] = { s1: ['', 'М'] };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: USER, data: {}, confirm: opt.confirm === undefined ? true : opt.confirm, globals: { currentSession: 'sess.sig' } });
  h.w.localStorage.setItem('gr-grid-group', 'flat'); h.w.localStorage.setItem('gr-official', '0');
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const b = JSON.parse(init.body), a = b.action;
    calls.push(b);
    const answer = () => {
      const f = st.fail[a];
      if (f) return { ok: false, status: f.status || 500, json: () => Promise.resolve(f.body || { ok: false, message: 'boom' }) };
      let body = { ok: true, rows: [], names: {}, trip_stores: [] };
      if (a === 'me') body = { ok: true, kind: 'admin', can_admin: true, name: USER.display_name, email: USER.email, unlocked: true, stores: ['Враца', 'Кърджали'].map(n => ({ name: n, can_edit: true, in_scope: true })) };
      if (a === 'save_rows') { const t = DB[key(b.store, b.month)] = DB[key(b.store, b.month)] || {}; b.rows.forEach(r => { t[r.staff_id] = r.letters; }); body = { ok: true, derived: [] }; }
      if (a === 'load_month') {
        const t = DB[key(b.store, b.month)] || {};
        body = { ok: true, store: b.store, month: b.month + '-01', can_edit: true, status: 'draft', month_row: { id: 'm', status: 'draft' }, staff: STAFF, setup: SETUP, prev_month: null,
          rows: Object.keys(t).map(id => ({ staff_id: id, letters: t[id].slice(), locked: {} })), prev_rows: [{ staff_id: 's2', letters: new Array(28).fill('П') }] };
      }
      return { ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(body))) };
    };
    const hk = holds[a + '|' + b.month] || holds[a];
    return hk ? hk.p.then(answer) : Promise.resolve(answer());
  };
  h.w.grStarted = true; h.w.grMonth = JAN;
  await guard('loadGrafik()', () => h.w.loadGrafik());
  await ticks(8);
  const T = { h, w: h.w, d: h.doc, DB, calls, holds, st };
  T.grid = () => h.doc.getElementById('gr-grid');
  // Истински събития върху мрежата — през inline обработчиците ѝ.
  T.ev = (type, props) => { const g = T.grid(), e = Object.assign({ type, target: g, currentTarget: g, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, preventDefault() {}, stopPropagation() {} }, props || {});
    if (g) h.w.eval('(function(event){' + g.getAttribute('on' + type) + '})').call(g, e); };
  T.key = (k, more) => T.ev('keydown', Object.assign({ key: k }, more || {}));
  T.pasteTxt = t => T.ev('paste', { clipboardData: { getData: () => t } });
  T.click = sel => { const b = h.doc.querySelector(sel); ok('има ' + sel, !!b); if (b) realClick(h.w, b); };
  T.cell = (r, d) => { const c = h.doc.getElementById('gr-c-' + r + '-' + d); return c ? c.textContent.replace('▾', '').trim() : null; };
  T.next = () => T.click('button[title="Следващ месец"]');
  T.saves = m => calls.filter(c => c.action === 'save_rows' && (!m || c.month === m));
  T.loadingOn = () => { const e = h.doc.getElementById('gr-loading'); return e ? e.textContent : ''; };
  return T;
}

(async () => {
  section('1. Бавен отговор: писане, поставяне, Delete, Ctrl+Z, „Ритъмът“, „Подай“ по време на зареждането');
  {
    const T = await open(), hold = later();
    ok('януари е на екрана, без „Зарежда се…“', T.cell(0, 0) === 'В' && !T.loadingOn(), T.cell(0, 0));
    T.holds['load_month|' + FEB] = hold;
    T.next(); await ticks(6);
    ok('„Зарежда се…“ се вижда, с месеца, който идва', /Зарежда се…/.test(T.loadingOn()) && /февруари 2027/.test(T.loadingOn()), T.loadingOn());
    const before = JSON.stringify(T.w.grRows);
    T.key('П'); T.key('М'); T.key('1'); T.key('Enter');
    T.pasteTxt('ЛД\tЛД\nЛД\tЛД');
    T.key('Delete'); T.key('Backspace'); T.key('z', { ctrlKey: true }); T.key('l', { ctrlKey: true }); T.key('ArrowDown', { altKey: true });
    const rh = Array.from(T.d.querySelectorAll('button')).find(b => /grCopyRhythm/.test(b.getAttribute('onclick') || ''));
    if (rh) realClick(T.w, rh);
    const sb = Array.from(T.d.querySelectorAll('button')).find(b => /grSubmit\(/.test(b.getAttribute('onclick') || ''));
    if (sb) realClick(T.w, sb);
    T.w.grSubmitGo();                                       // „Подай все пак“ от вече отворен прозорец
    await wait(950);                                        // автозаписът е след 800 ms
    ok('редовете на екрана не са пипнати', JSON.stringify(T.w.grRows) === before);
    ok('нито един save_rows, докато се зарежда', !T.saves().length, JSON.stringify(T.saves().map(c => [c.month, c.rows])));
    ok('нито един submit', !T.calls.some(c => c.action === 'submit'));
    hold.go(); await ticks(10); await wait(950);
    ok('нищо не е отишло във февруари', !T.saves(FEB).length && JSON.stringify(T.DB['Враца|' + FEB]) === '{"s1":["","М"]}', JSON.stringify(T.DB['Враца|' + FEB]));
    ok('февруари е на екрана, „Зарежда се…“ го няма', T.cell(0, 1) === 'М' && !T.loadingOn(), T.cell(0, 1) + ' ' + T.loadingOn());
    T.key('П'); await wait(950);
    ok('след зареждането писането пак работи — във февруари', T.saves(FEB).length === 1 && T.DB['Враца|' + FEB].s1[0] === 'П' && !T.saves(JAN).length, JSON.stringify(T.saves()));
  }

  section('2. Записът на стария месец стига до стария');
  {
    const T = await open(), save = later(), hold = later();
    T.key('П'); await ticks(2);
    T.holds.save_rows = save; T.holds['load_month|' + FEB] = hold;
    T.next(); await ticks(4);                                // записът тече, смяната чака него
    T.key('ArrowDown'); T.key('М'); await ticks(2);          // писане, докато записът още тече
    ok('докато записът тече — „Зарежда се…“', /Зарежда се…/.test(T.loadingOn()), T.loadingOn());
    save.go(); delete T.holds.save_rows; await ticks(8);
    T.key('М'); await wait(950); hold.go(); await ticks(10); await wait(950);
    ok('„П“ е записана в януари', T.DB['Враца|' + JAN].s1[0] === 'П', JSON.stringify(T.DB['Враца|' + JAN]));
    ok('нито един запис към февруари', !T.saves(FEB).length, JSON.stringify(T.saves(FEB)));
    ok('февруари е зареден', T.w.grMonth === FEB && T.cell(0, 1) === 'М', T.w.grMonth);
  }

  section('3. Недописаното „О“ (чака „О4“) при ▶ остава в стария месец');
  {
    const T = await open();
    T.w.grSel = { r: 0, d: 3 };                              // 4.01 — делник: О на 1.01 (празник) вече се отказва (23.12.2026)
    T.key('О'); await ticks(1);
    ok('„О“ още е в буфера', T.w.grEdit === 'О' && !T.saves().length, T.w.grEdit);
    T.next(); await ticks(12);
    ok('записано в януари', T.DB['Враца|' + JAN].s1[3] === 'О', JSON.stringify(T.DB['Враца|' + JAN].s1));
    T.key('ArrowRight'); await wait(950);
    ok('в февруари — нищо', T.w.grMonth === FEB && !T.saves(FEB).length && T.cell(0, 0) === '', JSON.stringify(T.saves(FEB)));
  }

  section('4. Паднал запис, „продължи без тях“, втори ▶ преди отговора');
  {
    const T = await open(), hold = later();
    T.st.fail.save_rows = { status: 500 };
    T.key('П'); await ticks(2);
    T.holds['load_month|' + FEB] = hold;
    T.next(); await ticks(8);
    ok('питало е за незаписаното', T.h.calls.confirm.some(c => /НЕЗАПИСАНИ/.test(c)));
    delete T.st.fail.save_rows;
    T.next(); await ticks(12); hold.go(); await ticks(10); await wait(900);
    ok('изоставеното не отива в нито един нов месец', T.w.grMonth === MAR && !T.saves(FEB).length && !T.saves(MAR).length, JSON.stringify(T.saves().map(c => [c.month, c.rows])));
    ok('…и не се праща повече никъде („продължи без тях“)', T.saves().length === 1, T.saves().length);
    const S = await open({ confirm: false });
    S.st.fail.save_rows = { status: 500 };
    S.key('П'); await ticks(2); S.next(); await ticks(8);
    ok('отказ → остава в януари, мрежата пак приема', S.w.grMonth === JAN && !S.loadingOn() && S.w.grCellEdit(), S.w.grMonth + ' ' + S.loadingOn());
    delete S.st.fail.save_rows; S.key('М'); await wait(950);
    ok('…и незаписаното тръгва към януари', S.DB['Враца|' + JAN].s1[0] === 'П' && S.DB['Враца|' + JAN].s1[1] === 'М', JSON.stringify(S.DB['Враца|' + JAN].s1));
  }

  section('4а. Обектът сменен без изчакване на записа (от „🏬 Обекти“)');
  {
    const T = await open();
    T.key('П');
    T.w.grOverview = { stores: [{ store: 'Кърджали', status: 'draft' }] };
    T.w.grOpenStoreAt(0); await ticks(14); await wait(950);
    ok('чакащият запис отива в стария обект, не в новия', T.w.grStore === 'Кърджали' && T.DB['Враца|' + JAN].s1[0] === 'П' && T.saves().every(c => c.store === 'Враца') && T.saves().length === 1, JSON.stringify(T.saves()));
  }

  section('4б. Списъкът в клетката, отворен преди ▶; повторно зареждане на същия месец');
  {
    const T = await open(), save = later();
    T.key('П'); T.key('ArrowDown', { altKey: true }); await ticks(1);
    const sl = T.d.getElementById('gr-drop-sel');
    ok('списъкът е отворен', !!sl);
    T.holds.save_rows = save; T.next(); await ticks(2);
    sl.value = 'ЛД'; T.w.grDropPick(); await ticks(2);
    save.go(); await ticks(12); await wait(900);
    ok('изборът по време на смяната не се записва никъде', T.saves().length === 1 && JSON.stringify(T.DB['Враца|' + JAN].s1) === '["П","В","В"]' && !T.saves(FEB).length, JSON.stringify(T.saves().map(c => [c.month, c.rows])));

    const R = await open(), hold = later();
    R.holds['load_month|' + JAN] = hold; R.w.grLoadMonth(); await ticks(4);   // както след запис в „👥 Персонал“
    R.key('П'); await ticks(1);
    ok('същият месец: „Зарежда се…“, писането не се приема (иначе отговорът го изтрива)', /Зарежда се…/.test(R.loadingOn()) && R.w.grRows.s1.letters[0] === 'В', R.w.grRows.s1.letters[0]);
    hold.go(); await ticks(10); R.key('П'); await wait(950);
    ok('…после се приема', R.DB['Враца|' + JAN].s1[0] === 'П');
  }

  section('5. Смяна на обект; провалено зареждане; връщане в таба; ПИН');
  {
    const T = await open(), hold = later();
    T.holds.load_month = hold;
    const sl = T.d.getElementById('gr-store');
    sl.value = 'Кърджали'; H.fire(T.w, sl, 'change'); await ticks(4);
    ok('обектът: „Зарежда се…“ с името му', /Кърджали/.test(T.loadingOn()), T.loadingOn());
    T.key('П'); T.pasteTxt('ЛД'); await wait(950); hold.go(); delete T.holds.load_month; await ticks(10);
    ok('нищо не е записано в Кърджали', !T.saves().length && !T.DB['Кърджали|' + JAN], JSON.stringify(T.saves()));

    T.st.fail.load_month = { status: 500 }; T.next(); await ticks(8);
    ok('паднало зареждане → грешката, без „Зарежда се…“', !!T.d.getElementById('gr-error') && !T.loadingOn());
    delete T.st.fail.load_month; T.click('button[title="Предходен месец"]'); await ticks(10);
    ok('…и назад мрежата пак приема писане', T.w.grCellEdit() && !!T.grid());

    // Писане и веднага пак отваряне на таба (друг модул и обратно): чакащият запис не се губи.
    T.key('П'); T.w.loadGrafik(); await ticks(14); await wait(950);
    ok('чакащият запис при повторно отваряне е стигнал и се вижда', (T.DB['Кърджали|' + JAN].s1 || [])[0] === 'П' && T.cell(0, 0) === 'П', JSON.stringify(T.DB['Кърджали|' + JAN]));

    // ПИН-ът изтича по средата на запис: отговорът не идва никога — след отключване записът пак работи.
    T.st.fail.save_rows = { status: 401, body: { ok: false, reason: 'pin_required' } };
    T.key('М'); await wait(950);
    ok('графикът е заключен с ПИН', !T.grid());
    delete T.st.fail.save_rows; T.w.loadGrafik(); await ticks(14);
    ok('след отключване — зареден, без „Зарежда се…“', !!T.grid() && !T.loadingOn());
    if (T.grid()) { T.key('В'); await wait(950); }
    ok('…и записът тръгва', T.saves().slice(-1)[0].rows[0].letters.indexOf('В') >= 0 && T.w.grSavePromise === null, JSON.stringify(T.saves().slice(-1)[0].rows));
  }

  section('6. От прегледа: „Днес“ и обратно, докато месецът се дозарежда; ▶, докато „Подай“ тече');
  {
    const T = await open(), hold = later();
    T.holds.changes_list = hold; T.holds.leave_list = hold; T.holds.leave_get = hold;
    T.DB['Враца|' + FEB] = { s1: ['', 'М'] };
    const real = T.w.grLoadPrev; T.w.grLoadPrev = function () { const a = arguments, me = this; return hold.p.then(() => real.apply(me, a)); };
    T.next(); await ticks(8);
    ok('редовете са дошли, месецът още се дозарежда', T.w.grData && T.w.grData.gr_for.month === FEB && /Зарежда се…/.test(T.loadingOn()), T.loadingOn());
    T.w.grSetView('att'); await ticks(4); T.w.grLoadPrev = real;
    T.w.grSetView('grid'); await ticks(12);
    ok('мрежата е на февруари — със сметката на февруари (28 дни)', !!T.grid() && T.w.grCalc.month.days === 28 && T.cell(0, 1) === 'М', T.w.grCalc && T.w.grCalc.month.days);
    hold.go(); await ticks(10);
    ok('…и остава такава след закъснелия отговор', T.w.grCalc.month.days === 28 && !T.loadingOn());

    const U = await open(), sv = later();
    U.w.grSaved = {};                                        // хора без записан ред → „Подай“ първо праща save_rows
    U.holds.save_rows = sv; U.w.grSubmitGo(); await ticks(4);
    ok('редовете преди подаването тръгват към януари', U.saves(JAN).length === 1 && !U.saves(FEB).length);
    U.next(); await ticks(10); sv.go(); await ticks(12);
    ok('▶ междувременно → не се подава нищо, с обяснение', !U.calls.some(c => c.action === 'submit') && U.h.calls.toast.some(t => /месецът или обектът беше сменен/.test(JSON.stringify(t))), JSON.stringify(U.calls.filter(c => c.action === 'submit').map(c => c.month)));
    const V = await open(); V.w.grSaved = {}; V.w.grSubmitGo(); await ticks(12);
    ok('без смяна „Подай“ отива в януари', V.calls.filter(c => c.action === 'submit').length === 1 && V.calls.filter(c => c.action === 'submit')[0].month === JAN);
  }

  section('7. Ctrl+Z / Ctrl+Y с истинска история, докато се зарежда същият месец');
  {
    const T = await open(), hold = later();
    T.key('П'); await wait(950);
    ok('има какво да се върне', T.w.grUndo.length === 1 && T.w.grRows.s1.letters[0] === 'П');
    T.holds['load_month|' + JAN] = hold; T.w.grLoadMonth(); await ticks(4);
    const n = T.saves().length;
    T.key('z', { ctrlKey: true }); T.key('я', { ctrlKey: true, code: 'KeyZ' }); T.w.grUndoGo(); T.key('y', { ctrlKey: true }); await wait(950);
    ok('Ctrl+Z не пипа редовете и не праща запис', T.w.grRows.s1.letters[0] === 'П' && T.saves().length === n, T.w.grRows.s1.letters[0]);
    T.next(); await ticks(4); T.key('z', { ctrlKey: true }); hold.go(); await ticks(12); T.key('z', { ctrlKey: true }); await wait(950);
    ok('в новия месец Ctrl+Z не връща нищо от стария', T.w.grMonth === FEB && !T.saves(FEB).length && T.DB['Враца|' + JAN].s1[0] === 'П', JSON.stringify(T.saves(FEB)));
  }
  report();
})().catch(e => { ok('тестът не хвърля', false, e && e.stack); report(); });
