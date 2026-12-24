/* Работен график — избор на ред / колона / месец, лентата и назад / напред (22.12.2026).
   Клик по име → целият ред; по деня → колоната; Shift → до кликнатото; Ctrl+A → месецът;
   Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z) — по едно действие; „Изчисти избора“ над 20 клетки пита с модал.
   Само при grCellEdit() — в подаден график, официалния изглед и на телефона няма нищо от това.
   Inline on<type> се пускат с bubbling като в браузъра (от елемента нагоре).
   node tests/grafik-izbor-nazad.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const ET = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'));
const SETUP = ET.setups['2026-11'];
const wait = ms => new Promise(r => setTimeout(r, ms));
const J = JSON.stringify;

const MGR = { id: 'u-mgr', email: 'mgr.k@temax.bg', display_name: 'Управител Кърджали', role: 'manager', store_name: 'Кърджали' };
const SECTORS = [{ id: 'sec-1', name: 'КАСА', sort_order: 10, active: true }, { id: 'sec-2', name: 'СКЛАД', sort_order: 20, active: true }];
const person = (id, short, sec, o) => Object.assign({ id, store_name: 'Кърджали', short_name: short, full_name: short + ' Тестов', sector: sec === 'sec-1' ? 'КАСА' : 'СКЛАД',
  sector_id: sec, hours_per_day: 8, sort_order: +id.slice(3) * 10, hired_on: null, left_on: null }, o || {});
const STAFF = () => [person('st-1', 'ИВАН', 'sec-1'), person('st-2', 'МАРИЯ', 'sec-1'), person('st-3', 'ПЕТЯ', 'sec-2')];
// Различни стойности по дни — връщането „точно какъвто беше“ да не мине с една и съща буква.
const PAT = ['П', 'В', 'ЛД', '', 'О', 'П', '10,5'];
const FULL = k => { const a = []; for (let i = 0; i < 30; i++) a.push(PAT[(i + k) % PAT.length]); return a; };

function env(o) {
  o = o || {};
  const status = o.status || 'draft', staff = o.staff || STAFF();
  const S = { calls: [], rows: staff.map((s, i) => ({ staff_id: s.id, letters: FULL(i), locked: {} })) };
  if (o.rows) o.rows(S.rows);
  const handle = b => {
    S.calls.push(b);
    switch (b.action) {
      case 'me': return { ok: true, kind: 'manager', name: MGR.display_name, email: MGR.email, unlocked: true, pin: { state: 'set' },
        can_admin: false, can_reopen: false, can_approve: false, can_approve_regional: false, stores: [{ name: 'Кърджали', can_edit: true, in_scope: true }] };
      case 'load_month': {
        const ym = String(b.month).slice(0, 7), nov = ym === '2026-11';
        return { ok: true, store: 'Кърджали', month: ym + '-01', days: nov ? 30 : 31, status,
          month_row: { id: 'm-' + ym, store_name: 'Кърджали', month: ym + '-01', status, snapshot: status === 'draft' ? null : { rows: [], header: {} } },
          can_edit: status === 'draft', can_reopen: false, can_approve: false, can_approve_regional: false, can_return: false, reopened: null,
          staff, rows: nov ? JSON.parse(J(S.rows)) : [], prev_rows: nov ? (o.prev || []) : [], prev_month: null,
          setup: Object.assign({}, SETUP, { missing: [], extra_days: [], sectors: SECTORS, season_label: 'Зима 1' }) };
      }
      case 'save_rows':
        b.rows.forEach(r => { const cur = S.rows.filter(x => x.staff_id === r.staff_id)[0]; if (cur) Object.assign(cur, JSON.parse(J(r))); });
        return { ok: true, saved: b.rows.length, derived: [] };
      case 'changes_list': return { ok: true, rows: [], names: {}, trip_stores: [] };
      default: return { ok: true };
    }
  };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: MGR, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  h.w.localStorage.setItem('gr-grid-group', o.group || 'flat');
  if (o.official) h.w.localStorage.setItem('gr-official', '1');
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') >= 0) {
      const r = handle(JSON.parse(init.body));
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(r) });
    }
    return orig.apply(this, arguments);
  };
  h.w.matchMedia = q => ({ matches: !!o.mobile && /max-width:\s*767px/.test(q) });
  h.w.grMonth = '2026-11';
  h.S = S;
  return h;
}
async function load(o) {
  const h = env(o);
  await guard('loadGrafik() не хвърля', () => h.w.loadGrafik()); await ticks(6);
  if (h.w.grStore !== 'Кърджали' || !h.w.grData) { h.w.grStore = 'Кърджали'; await h.w.grLoadMonth(); await ticks(6); }
  return h;
}
function bubble(h, el, type, props) {
  if (!el) throw new Error('няма елемент за ' + type);
  const ev = Object.assign({ type, target: el, button: 0, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, stopped: false, defaultPrevented: false,
    stopPropagation() { ev.stopped = true; }, preventDefault() { ev.defaultPrevented = true; } }, props || {});
  for (let n = el; n && n.getAttribute && !ev.stopped; n = n.parentElement) {
    const code = n.getAttribute('on' + type);
    if (code) h.w.eval('(function(event){' + code + '})').call(n, ev);
  }
  return ev;
}
const grid = h => h.doc.getElementById('gr-grid');
const cell = (h, r, d) => h.doc.getElementById('gr-c-' + r + '-' + d);
const name = (h, id) => h.doc.querySelector('#gr-row-' + id + ' td.gr-name');
const day = (h, d) => h.doc.querySelectorAll('#gr-grid th.gr-dh')[d];
const click = (h, el, shift) => bubble(h, el, 'click', { shiftKey: !!shift });
const key = (h, k, o) => bubble(h, grid(h), 'keydown', Object.assign({ key: k }, o || {}));
const ctrl = (h, k, o) => key(h, k, Object.assign({ ctrlKey: true }, o || {}));
const paste = (h, txt) => bubble(h, grid(h), 'paste', { clipboardData: { getData: () => txt } });
const L = (h, id) => { const a = ((h.w.grRows[id] || {}).letters || []).slice(); while (a.length < 30) a.push(''); return a; };
const all = h => J(['st-1', 'st-2', 'st-3'].map(id => L(h, id)));
const empty = a => a.every(x => x === '');
const rgIs = (h, r0, r1, d0, d1) => { const g = h.w.grRange(); return g.r0 === r0 && g.r1 === r1 && g.d0 === d0 && g.d1 === d1; };
const lastToast = h => { const t = h.calls.toast[h.calls.toast.length - 1]; return String(t && t.msg !== undefined ? t.msg : Array.isArray(t) ? t[0] : t); };
const btn = (h, txt) => Array.from(h.doc.querySelectorAll('#mod-grafik button')).filter(b => b.textContent.trim() === txt)[0];
const BAR = ['Копирай', 'Постави', 'Изчисти избора', '↶ Назад'];
const modalOpen = h => { const m = h.doc.getElementById('gr-clear-modal'); return !!m && m.classList.contains('open'); };

(async () => {
  section('1. Клик по име → редът; Delete, Ctrl+Z, Ctrl+Y');
  {
    const h = await load(), before = all(h);
    click(h, name(h, 'st-2'));
    ok('избран е целият ред на Мария', rgIs(h, 1, 1, 0, 29), J(h.w.grRange()));
    ok('маркирани са 30 клетки', grid(h).querySelectorAll('td.gr-insel').length === 30);
    ok('активната клетка е първият ден (писането почва оттам)', h.w.grSel.r === 1 && h.w.grSel.d === 0);
    key(h, 'Delete');
    ok('Delete → редът е празен', empty(L(h, 'st-2')));
    ok('другите са непипнати', J(L(h, 'st-1')) === J(FULL(0)) && J(L(h, 'st-3')) === J(FULL(2)));
    const n = FULL(1).filter(Boolean).length;
    const ev = ctrl(h, 'z');
    ok('Ctrl+Z → точно както беше', all(h) === before, J(L(h, 'st-2')));
    ok('Ctrl+Z спира поведението на браузъра', ev.defaultPrevented);
    ok('toast „Върнато: N клетки.“ — само пипнатите', lastToast(h) === 'Върнато: ' + n + ' клетки.', lastToast(h));
    ok('клетката на екрана показва върнатото', cell(h, 1, 1).textContent.indexOf(FULL(1)[1]) === 0, cell(h, 1, 1).textContent);
    ctrl(h, 'y');
    ok('Ctrl+Y → пак празен', empty(L(h, 'st-2')) && J(L(h, 'st-1')) === J(FULL(0)));
    ctrl(h, 'z'); ctrl(h, 'Z', { shiftKey: true });
    ok('Ctrl+Shift+Z → напред', empty(L(h, 'st-2')));
    await wait(1100); await ticks(6);
    ok('изтриването вече е на сървъра', empty(h.S.rows[1].letters));
    ctrl(h, 'ю', { code: 'KeyZ' });
    ok('Ctrl+Z на кирилица (по клавиша)', all(h) === before);
    await wait(1100); await ticks(6);
    const saved = h.S.rows[1].letters.slice(); while (saved.length < 30) saved.push('');
    ok('върнатото е записано на сървъра', J(saved) === J(FULL(1)), J(saved));
    click(h, name(h, 'st-1')); click(h, name(h, 'st-3'), true);
    ok('Shift+клик по друго име → редовете между тях', rgIs(h, 0, 2, 0, 29), J(h.w.grRange()));
    click(h, name(h, 'st-2'), true);
    ok('втори Shift+клик — от същата котва', rgIs(h, 0, 1, 0, 29), J(h.w.grRange()));
    click(h, name(h, 'st-3'));
    ok('клик без Shift → само този ред', rgIs(h, 2, 2, 0, 29));
    click(h, cell(h, 2, 4), true);
    ok('ред, после Shift+клик в клетка → от първия ден до нея', rgIs(h, 2, 2, 0, 4), J(h.w.grRange()));
    click(h, day(h, 6)); click(h, name(h, 'st-2'), true);
    ok('колона, после Shift+клик по име → от първия човек', rgIs(h, 0, 1, 0, 29), J(h.w.grRange()));
    click(h, name(h, 'st-3')); click(h, name(h, 'st-1'), true); click(h, name(h, 'st-2'));
    click(h, day(h, 4), true);
    ok('ред, после Shift+клик по ден → от първия ден', rgIs(h, 0, 2, 0, 4), J(h.w.grRange()));
  }

  section('2. Клик по ден → колоната; Shift; Ctrl+A');
  {
    const h = await load();
    click(h, day(h, 6));
    ok('колоната на 7-ми, всички хора', rgIs(h, 0, 2, 6, 6), J(h.w.grRange()));
    click(h, day(h, 3), true);
    ok('Shift+клик по 4-ти → колоните 4–7', rgIs(h, 0, 2, 3, 6), J(h.w.grRange()));
    key(h, 'Delete');
    ok('Delete чисти точно тях', ['st-1', 'st-2', 'st-3'].every((id, k) => J(L(h, id)) === J(FULL(k).map((v, d) => d >= 3 && d <= 6 ? '' : v))));
    ok('кликът по деня работи и след прерисуване', (click(h, day(h, 9)), rgIs(h, 0, 2, 9, 9)));
    const ev = ctrl(h, 'a');
    ok('Ctrl+A → целият месец', rgIs(h, 0, 2, 0, 29) && ev.defaultPrevented, J(h.w.grRange()));
  }

  section('3. Сгънат сектор: колоната — само видимите; връщането го разгъва');
  {
    const h = await load({ group: 'sector' }), before = all(h);
    click(h, name(h, 'st-3')); key(h, 'Delete');
    h.w.grToggleSector('СКЛАД');
    ok('Петя е скрита', !name(h, 'st-3') && h.w.grVisible.length === 2);
    click(h, day(h, 0));
    ok('колоната е само от видимите двама', rgIs(h, 0, 1, 0, 0), J(h.w.grRange()));
    ctrl(h, 'z');
    ok('Ctrl+Z връща и скрития ред, секторът се разгъва', all(h) === before && !!name(h, 'st-3'), J(L(h, 'st-3')));
    h.w.grToggleSector('КАСА'); click(h, name(h, 'st-3')); ctrl(h, 'y'); ctrl(h, 'z');
    click(h, name(h, 'st-1') || name(h, 'st-3'));
    if (!name(h, 'st-1')) h.w.grToggleSector('КАСА');
    click(h, cell(h, 0, 0)); key(h, 'Б'); h.w.grToggleSector('КАСА'); click(h, cell(h, 0, 5));
    ok('избрана е Петя (единствена видима)', h.w.grVisible.length === 1 && h.w.grVisible[0].id === 'st-3');
    ctrl(h, 'z');
    ok('след разгъването избраният човек е същият', h.w.grVisible[h.w.grSel.r].id === 'st-3' && all(h) === before, J(h.w.grSel));
    h.w.grToggleSector('СКЛАД'); click(h, day(h, 0)); key(h, 'Delete');
    ok('Delete на колоната не пипа скрития', L(h, 'st-3')[0] === FULL(2)[0] && L(h, 'st-1')[0] === '');
  }

  section('4. Поставяне, писане, ритъм, заключване, квадратчето — по една стъпка');
  {
    const h = await load({ prev: [{ staff_id: 'st-1', letters: new Array(30).fill('П').concat('') }] }), before = all(h);
    click(h, cell(h, 0, 0));
    paste(h, 'В\tВ\tВ\nП\tП\tП');
    const a1 = all(h);
    ok('блокът е поставен върху попълнените', a1 !== before && J(L(h, 'st-1').slice(0, 3)) === J(['В', 'В', 'В']) && J(L(h, 'st-2').slice(0, 3)) === J(['П', 'П', 'П']));
    click(h, cell(h, 2, 10)); key(h, 'Б');
    const a2 = all(h);
    ok('въведена буква', L(h, 'st-3')[10] === 'Б');
    ctrl(h, 'z');
    ok('първи Ctrl+Z → само последното', all(h) === a1);
    ctrl(h, 'z');
    ok('втори Ctrl+Z → старите стойности под блока', all(h) === before);
    ctrl(h, 'z');
    ok('трети → „Няма какво да се върне.“, без промяна', lastToast(h) === 'Няма какво да се върне.' && all(h) === before, lastToast(h));
    ctrl(h, 'y'); ctrl(h, 'y');
    ok('два Ctrl+Y → и двете, по реда си', all(h) === a2);
    ctrl(h, 'z'); click(h, cell(h, 0, 20)); key(h, 'Б'); ctrl(h, 'y');
    ok('ново действие чисти „напред“', lastToast(h) === 'Няма какво да се повтори.' && L(h, 'st-3')[10] !== 'Б', lastToast(h));
    ctrl(h, 'z'); ctrl(h, 'z');
    ok('пак в началото', all(h) === before);
    click(h, h.doc.querySelector('button[onclick="grCopyRhythm()"]'));
    ok('ритъмът е пренесен в празните', all(h) !== before && L(h, 'st-1')[3] === 'П');
    ctrl(h, 'z');
    ok('Ctrl+Z връща целия ритъм наведнъж', all(h) === before);
    click(h, cell(h, 0, 0)); ctrl(h, 'l');
    const code = h.w.grRows['st-1'].locked['1'];
    ctrl(h, 'z'); const un = h.w.grRows['st-1'].locked['1']; ctrl(h, 'y');
    ok('заключването: Ctrl+Z отключва, Ctrl+Y заключва със същия код', !!code && un === undefined && h.w.grRows['st-1'].locked['1'] === code, J([code, un]));
    ctrl(h, 'l'); ctrl(h, 'z');
    ok('отключването се връща със стария код', h.w.grRows['st-1'].locked['1'] === code);
    ctrl(h, 'z');
    click(h, cell(h, 0, 0)); bubble(h, h.doc.querySelector('#gr-c-0-0 .gr-fill'), 'mousedown');
    bubble(h, cell(h, 0, 5), 'mouseover');
    cell(h, 0, 5).dispatchEvent(new h.w.MouseEvent('mouseup', { bubbles: true }));
    ok('квадратчето е попълнило', L(h, 'st-1')[4] === 'П');
    ctrl(h, 'z');
    ok('Ctrl+Z връща попълнението', all(h) === before);
    click(h, cell(h, 1, 3)); key(h, 'О'); const pend = h.w.grEdit; ctrl(h, 'z');
    ok('недописана буква: Ctrl+Z маха само нея', pend === 'О' && h.w.grEdit === '' && all(h) === before);
  }

  section('5. Граница 50 стъпки; смяна на месеца чисти');
  {
    const h = await load();
    for (let i = 0; i < 52; i++) { click(h, cell(h, 0, 3)); key(h, i % 2 ? 'П' : 'Б'); }
    ok('пазят се 50', h.w.grUndo.length === 50, String(h.w.grUndo.length));
    await h.w.grLoadMonth(); await ticks(6); ctrl(h, 'z');
    ok('презареден същият месец → няма какво да се върне', lastToast(h) === 'Няма какво да се върне.', lastToast(h));
    click(h, cell(h, 0, 3)); key(h, 'Б'); await h.w.grFlush(); await ticks(6);
    const a0 = all(h), go = h.w.grGoMonth(1);
    while (h.w.grMonth === '2026-11') await Promise.resolve();
    ok('декември още се зарежда, старата мрежа е на екрана', !!grid(h) && h.w.grCalc.month.days === 30);
    ctrl(h, 'z');
    ok('Ctrl+Z, докато се зарежда → нищо', lastToast(h) === 'Няма какво да се върне.' && all(h) === a0 && !Object.keys(h.w.grDirty).length, lastToast(h));
    await go; await ticks(8);
    ok('отворен е декември', h.w.grMonth === '2026-12' && h.w.grCalc.month.days === 31);
    ctrl(h, 'z');
    ok('Ctrl+Z след смяна на месеца → „Няма какво да се върне.“', lastToast(h) === 'Няма какво да се върне.', lastToast(h));
    await h.w.grGoMonth(-1); await ticks(8);
    const b = all(h); ctrl(h, 'z');
    ok('и при връщане в стария месец', lastToast(h) === 'Няма какво да се върне.' && all(h) === b);
  }

  section('6. Лентата');
  {
    const h = await load(), before = all(h);
    ok('четирите бутона са там', BAR.every(t => !!btn(h, t)));
    click(h, name(h, 'st-1'));
    realClick(h.w, btn(h, 'Изчисти избора'));
    ok('над 20 клетки → модал, нищо не е изтрито', modalOpen(h) && all(h) === before);
    ok('казва колко ще изтрие', h.doc.getElementById('gr-clear-modal').textContent.indexOf('изтрият ' + FULL(0).filter(Boolean).length + ' попълнени') > 0, h.doc.getElementById('gr-clear-modal').textContent);
    ok('без confirm()', h.calls.confirm.length === 0);
    realClick(h.w, h.doc.getElementById('gr-clear-no'));
    ok('„Откажи“ → затворен, нищо не е пипнато', !modalOpen(h) && all(h) === before);
    realClick(h.w, btn(h, 'Изчисти избора')); realClick(h.w, h.doc.getElementById('gr-clear-yes'));
    ok('„Да“ → изтрито, само този ред', !modalOpen(h) && empty(L(h, 'st-1')) && J(L(h, 'st-2')) === J(FULL(1)));
    realClick(h.w, btn(h, '↶ Назад'));
    ok('„↶ Назад“ връща', all(h) === before);
    // Точно 20 — без въпрос; 21 — с въпрос.
    click(h, cell(h, 1, 0)); click(h, cell(h, 1, 19), true);
    realClick(h.w, btn(h, 'Изчисти избора'));
    ok('точно 20 клетки → без модал', !modalOpen(h) && empty(L(h, 'st-2').slice(0, 20)) && L(h, 'st-2')[20] === FULL(1)[20]);
    ctrl(h, 'z');
    click(h, cell(h, 1, 0)); click(h, cell(h, 1, 20), true);
    realClick(h.w, btn(h, 'Изчисти избора'));
    ok('21 клетки → модал', modalOpen(h) && all(h) === before);
    realClick(h.w, h.doc.getElementById('gr-clear-no'));

    let clip = '';
    const nav = o => Object.defineProperty(h.w.navigator, 'clipboard', { configurable: true, value: o });
    nav({ writeText: t => { clip = t; return Promise.resolve(); }, readText: () => Promise.resolve(clip) });
    click(h, cell(h, 0, 0)); click(h, cell(h, 1, 1), true);
    realClick(h.w, btn(h, 'Копирай')); await ticks(3);
    ok('„Копирай“ → клипбордът, с табулации', clip === 'П\tВ\r\nВ\tЛД' && lastToast(h) === 'Копирани 4 клетки.', J([clip, lastToast(h)]));
    click(h, cell(h, 1, 10)); realClick(h.w, btn(h, 'Постави')); await ticks(3);
    ok('„Постави“ → блокът от избраната клетка', J(L(h, 'st-2').slice(10, 12)) === J(['П', 'В']) && J(L(h, 'st-3').slice(10, 12)) === J(['В', 'ЛД']));
    ctrl(h, 'z');
    nav({ readText: () => Promise.reject(new Error('NotAllowedError')) });
    realClick(h.w, btn(h, 'Постави')); await ticks(3);
    ok('отказан клипборд → „Ползвай Ctrl+V“', lastToast(h) === 'Ползвай Ctrl+V' && all(h) === before, lastToast(h));
    nav(undefined);
    realClick(h.w, btn(h, 'Постави')); await ticks(3);
    ok('браузър без клипборд → същото', lastToast(h) === 'Ползвай Ctrl+V');
  }

  section('7. Отказана клетка (майчинство) се пропуска с toast');
  {
    const staff = STAFF(); Object.assign(staff[0], { maternity_from: '2026-11-10', maternity_to: '2026-11-12' });
    const h = await load({ staff });
    click(h, name(h, 'st-1')); key(h, 'Delete');
    ok('редът е изчистен', empty(L(h, 'st-1')));
    ctrl(h, 'z');
    ok('върнати са всички без дните в майчинство', J(L(h, 'st-1')) === J(FULL(0).map((v, d) => d >= 9 && d <= 11 ? '' : v)), J(L(h, 'st-1')));
    const sk = FULL(0).slice(9, 12).filter(Boolean).length;
    ok('toast казва колко са пропуснати', lastToast(h).indexOf('Пропуснати: ' + sk) > 0, lastToast(h));
  }

  section('8. Без право, официален изглед, телефон — нищо');
  for (const [t, o] of [['подаден', { status: 'submitted' }], ['официален изглед', { official: true }], ['телефон', { mobile: true }]]) {
    const h = await load(o), before = all(h);
    ok(t + ': лентата я няма', BAR.every(x => !btn(h, x)));
    if (o.mobile) { ok('телефон: мрежата я няма', !grid(h)); continue; }
    ok(t + ': „Как се работи“ не споменава новото', h.doc.getElementById('gr-howto').textContent.indexOf('Ctrl+Z') < 0);
    const s0 = J([h.w.grSel, h.w.grAnc]);
    click(h, name(h, 'st-1')); click(h, day(h, 5));
    h.w.grSelectRow(1); h.w.grSelectCol(4);
    ok(t + ': кликовете не избират', J([h.w.grSel, h.w.grAnc]) === s0 && !h.w.grRange().multi);
    const ev = ctrl(h, 'a'), n = h.calls.toast.length; ctrl(h, 'z'); ctrl(h, 'y');
    ok(t + ': Ctrl+A / Z / Y — нищо', !ev.defaultPrevented && !h.w.grRange().multi && h.calls.toast.length === n && all(h) === before);
  }

  report();
})();
