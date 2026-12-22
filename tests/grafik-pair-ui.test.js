/* Работен график, т.5 — човек с 2 договора (grafik.js + grafik-engine.js в реда от index.html).
   grafik-api е фалшив сървър в паметта (същите действия и отговори като handler.ts — load_month /
   save_rows с derived / submit / staff_second / staff_unpair / daily_get); проверките на сървъра
   (отказите pair_part2 / pair_locked / pair_hours / сборът до 8) са в handler.test.ts, сметката —
   в grafik-engine.test.js (раздел 13).
   Тук: в мрежата един ред за писане (вторият се показва само в „👁 Официален график“), „на смяна“
   брои човека веднъж, всяка буква / число (от 17.12.2026; дотогава само П / О / Б / НО), без 🔒, записът не праща втория, „До нормата“ и 💡 по
   договор, „Подай“ записва първия, ако вторият не е сметнат, снимката и Excel за ТРЗ — два реда с
   пълното име и длъжността, „➕ Втори договор“ / „✂ Раздели“ в Персонал, „✅ Днес“ — с длъжността.
   node tests/grafik-pair-ui.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, btn, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));
const SETUP11 = ET.setups['2026-11'];

const MGR = { id: 'u-mgr', email: 'mgr.k@temax.bg', display_name: 'Управител Кърджали', role: 'manager', store_name: 'Кърджали' };
const SPLIT = { '': '', 'П': 'В', 'О': 'О', 'Б': 'Б', 'НО': 'НО' };
const FULL = 'Иван Петров Иванов';

function makeServer(opt) {
  opt = opt || {};
  const S = {
    calls: [], seq: 0, months: {}, rows: [],
    staff: [
      { id: 'st-1', store_name: 'Кърджали', short_name: 'ИВАН', full_name: FULL, contract_title: 'Склад', sector_id: 'sec-sklad', hours_per_day: 4, sort_order: 10, hired_on: null, left_on: null, pair_id: 'p-1', pair_part: 1 },
      { id: 'st-2', store_name: 'Кърджали', short_name: 'ИВАН (каса)', full_name: FULL, contract_title: 'Касиер', sector_id: 'sec-kasa', hours_per_day: 4, sort_order: 10, hired_on: null, left_on: null, pair_id: 'p-1', pair_part: 2 },
      { id: 'st-3', store_name: 'Кърджали', short_name: 'МАРИЯ', full_name: 'Мария Димитрова', contract_title: 'Продавач', sector_id: 'sec-kasa', hours_per_day: 8, sort_order: 20, hired_on: null, left_on: null }
    ],
    sectors: [{ id: 'sec-sklad', name: 'Склад', sort_order: 5 }, { id: 'sec-kasa', name: 'Каса', sort_order: 10 }]
  };
  if (opt.staff) opt.staff(S.staff);
  S.month = () => S.months['2026-11-01'];
  S.handle = (u, b) => {
    S.calls.push(JSON.parse(JSON.stringify(b)));
    switch (b.action) {
      case 'me': return { status: 200, body: { ok: true, kind: 'manager', can_admin: false, name: u.display_name, email: u.email, unlocked: true, stores: [{ name: 'Кърджали', can_edit: true, in_scope: true }] } };
      case 'load_month': {
        const mo = S.month();
        return { status: 200, body: { ok: true, store: b.store, month: b.month + '-01', can_edit: !mo || mo.status === 'draft', can_reopen: false, status: mo ? mo.status : 'draft', month_row: mo || null,
          staff: S.staff.slice(), rows: mo ? S.rows.filter(r => r.month_id === mo.id).map(r => JSON.parse(JSON.stringify(r))) : [], prev_rows: [],
          setup: Object.assign({}, SETUP11, { missing: [], extra_days: [], company: { name: 'ТЕМАКС ТЦД 3 ЕООД', eik: '207322431', addr: 'Варна' }, store: { blank_name: 'Темакс – Кърджали' }, approver: 'Теодор Тенев', season_label: 'Зима 1', sectors: S.sectors }) } };
      }
      case 'save_rows': {
        // Като handler.ts: вторият договор — 400; първият — сървърът пише и втория (derived).
        const derived = [];
        for (const r of b.rows) {
          const st = S.staff.filter(x => x.id === r.staff_id)[0];
          if (st && st.pair_id && +st.pair_part === 2) return { status: 400, body: { ok: false, reason: 'pair_part2', message: 'Редът на втория договор се попълва сам от първия.' } };
          if (st && st.pair_id && +st.pair_part === 1) {
            const o = S.staff.filter(x => x.pair_id === st.pair_id && +x.pair_part === 2)[0];
            // 17.12.2026: както pairLetter в handler.ts — П, О, Б, НО по SPLIT; К → К; всяка друга стойност → В.
            derived.push({ staff_id: o.id, letters: r.letters.map(L => SPLIT[L || ''] !== undefined ? SPLIT[L || ''] : L === 'К' ? 'К' : 'В'), locked: {} });
          }
        }
        let mo = S.month();
        if (!mo) mo = S.months['2026-11-01'] = { id: 'm-1', store_name: b.store, month: '2026-11-01', status: 'draft' };
        b.rows.concat(derived).forEach(r => {
          const cur = S.rows.filter(x => x.month_id === mo.id && x.staff_id === r.staff_id)[0];
          if (cur) Object.assign(cur, JSON.parse(JSON.stringify(r))); else S.rows.push(Object.assign({ month_id: mo.id }, JSON.parse(JSON.stringify(r))));
        });
        return { status: 200, body: { ok: true, saved: b.rows.length, derived: derived.map(r => ({ staff_id: r.staff_id, letters: r.letters })) } };
      }
      case 'submit': { const mo = S.month();   // заглавката — от сървъра (handler.ts submit)
        mo.snapshot = Object.assign({}, b.snapshot, { header: { company_name: 'ТЕМАКС ТЦД 3 ЕООД', company_eik: '207322431', company_addr: 'Варна', store_blank_name: 'Темакс – Кърджали', approver: 'Теодор Тенев' } }); mo.status = 'submitted'; mo.submitted_by_name = u.display_name; return { status: 200, body: { ok: true, status: 'submitted' } }; }
      case 'changes_list': return { status: 200, body: { ok: true, changes: [], names: {}, trip_stores: [] } };
      case 'staff_second': {
        const A = S.staff.filter(x => x.id === b.id)[0];
        const B = Object.assign({}, A, { id: 'st-new-' + (++S.seq), short_name: b.fields.short_name, contract_title: b.fields.contract_title, hours_per_day: b.fields.hours_per_day, pair_id: 'p-n', pair_part: 2 }, b.fields.position ? { position: b.fields.position } : {});
        Object.assign(A, { pair_id: 'p-n', pair_part: 1, hours_per_day: b.hours_first });
        S.staff.push(B);
        return { status: 200, body: { ok: true, pair_id: 'p-n', staff: [A, B] } };
      }
      case 'staff_unpair': {
        const A = S.staff.filter(x => x.id === b.id)[0];
        S.staff.filter(x => x.pair_id === A.pair_id).forEach(x => { x.pair_id = null; x.pair_part = null; });
        return { status: 200, body: { ok: true } };
      }
      case 'staff_save': { const s = S.staff.filter(x => x.id === b.id)[0]; Object.assign(s, b.fields); return { status: 200, body: { ok: true, staff: s } }; }
      case 'daily_get': return { status: 200, body: { ok: true, store: 'Кърджали', month: '2026-11-01', date: '2026-11-27', today: '2026-11-27', status: 'submitted', filed: true,
        min_date: '2026-11-25', max_date: '2026-11-27', window_from: '2026-11-25', back_days: 2, daily: null, missing: [], can_mark: true, needs_reason: false, late: false, can_resolve: true, trip_stores: [],
        people: [
          // т.5б: сървърът сгъва човека с 2 договора в един ред (pairPeople) — вторият не идва отделно.
          { staff_id: 'st-1', name: FULL, short_name: 'ИВАН', contract_title: 'Склад + Касиер', position: 'Склад', sector: 'Склад', sector_order: 5, hpd: 8, planned_letter: 'П', planned_code: 'Д5/1', planned_legend: null, on_shift: true, change: null, mark: null,
            pair_staff_id: 'st-2', pair_planned_letter: 'В', pair_planned_code: 'Д5/2' },
          { staff_id: 'st-3', name: 'Мария Димитрова', short_name: 'МАРИЯ', contract_title: null, position: 'Каса', sector: 'Каса', sector_order: 10, hpd: 8, planned_letter: 'П', planned_code: 'Д1/З', planned_legend: null, on_shift: true, change: null, mark: null }
        ] } };
    }
    return { status: 400, body: { ok: false, message: 'Непознато действие: ' + b.action } };
  };
  return S;
}
function env(opt) {
  opt = opt || {};
  const S = makeServer(opt);
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: MGR, data: {}, confirm: opt.confirm === undefined ? true : opt.confirm, globals: { currentSession: 'sess.sig' } });
  h.w.localStorage.setItem('gr-grid-group', 'flat');
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') >= 0) {
      const r = S.handle(MGR, JSON.parse(init.body));
      return Promise.resolve({ ok: r.status < 400, status: r.status, json: () => Promise.resolve(r.body) });
    }
    return orig.apply(this, arguments);
  };
  if (opt.mobile) h.w.matchMedia = q => ({ matches: /max-width:\s*767px/.test(q) });
  h.w.grMonth = '2026-11';
  h.w.grChInWin = () => true;
  h.S = S;
  return h;
}
const mod = h => h.doc.getElementById('mod-grafik');
const gridRows = h => Array.from(h.doc.querySelectorAll('#gr-grid tbody:not(.gr-foot) tr[id^="gr-row-"]'));
const rowIds = h => gridRows(h).map(tr => tr.id.replace('gr-row-', ''));
const key = (h, k) => h.w.grKey({ key: k, preventDefault() {}, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false });
const calls = (h, a) => h.S.calls.filter(c => c.action === a);
const isOpen = (h, id) => { const e = h.doc.getElementById(id); return !!e && e.classList.contains('open'); };   // closeModal маха само .open
const toasts = h => h.calls.toast || [];
const lastToast = h => toasts(h).slice(-1)[0] || '';
const onShift = (h, d) => +h.doc.querySelectorAll('#gr-foot-onshift td')[d + 1].textContent;
function workdays(letter, except) {   // делниците на ноември 2026 (21), без празници
  const E = GrafikEngineOf(), M = E.monthInfo('2026-11', []), L = new Array(M.days).fill('');
  for (let i = 0; i < M.days; i++) if (M.dow[i] <= 5 && !M.holiday[i] && (except || []).indexOf(i + 1) < 0) L[i] = letter;
  return L;
}
let EG = null; function GrafikEngineOf() { return EG || (EG = require(path.join(ROOT, 'grafik-engine.js'))); }
async function load(h) { await guard('loadGrafik() не хвърля', () => h.w.loadGrafik()); await ticks(6); }
async function typeAt(h, r, d, s) { h.w.grSelect(r, d, {}); for (const ch of s) key(h, ch); key(h, 'Enter'); await h.w.grFlush(); await ticks(3); }
const setRow = (h, id, letters) => { h.w.grRows[id] = { letters: letters.slice(), locked: {} }; h.w.grSaved[id] = 1; h.w.grRecalc(); h.w.grRender(); };

(async () => {
  section('1. Мрежата: един ред за човека с 2 договора');
  {
    const h = env();
    await load(h);
    ok('редовете: ИВАН и МАРИЯ — вторият договор („ИВАН (каса)“) не е в мрежата', JSON.stringify(rowIds(h)) === JSON.stringify(['st-1', 'st-3']), rowIds(h).join());
    const nm = h.doc.querySelector('#gr-row-st-1 .gr-name');
    ok('името: „ИВАН (4+4 ч.)“', /ИВАН\s*\(4\+4 ч\.\)/.test(nm.textContent), nm.textContent);
    ok('подсказката на името: двата договора и „пиши тук“', /2 договора: Склад 4 ч\. \+ Касиер 4 ч\. — пиши тук/.test(nm.getAttribute('title')), nm.getAttribute('title'));
    ok('обикновеният ред (МАРИЯ, 8 ч.) — без „+“', !/\+/.test(h.doc.querySelector('#gr-row-st-3 .gr-name').textContent));

    await typeAt(h, 0, 1, 'П');
    const sv = calls(h, 'save_rows').slice(-1)[0];
    ok('П на 2.11 → save_rows само с първия договор (вторият не се праща)', !!sv && sv.rows.length === 1 && sv.rows[0].staff_id === 'st-1' && sv.rows[0].letters[1] === 'П', sv && JSON.stringify(sv.rows));
    ok('derived от сървъра → редът на втория в паметта (В на 2.11), записан', (h.w.grRows['st-2'].letters || [])[1] === 'В' && !!h.w.grSaved['st-2']);
    h.w.grRender();                                    // вторият вече има В в паметта (derived) — пак само 1
    ok('„На смяна“ на 2.11 — 1 (човекът веднъж, не 2)', onShift(h, 1) === 1, onShift(h, 1));
    const cov = h.w.grCoverage();
    ok('покритието по сектор: Склад 1, Каса 0 на 2.11 (вторият — не на смяна в Каса)', cov.sec['Склад'][1] === 1 && (cov.sec['Каса'] || [])[1] === 0, JSON.stringify([cov.sec['Склад'][1], (cov.sec['Каса'] || [])[1]]));
    const dl = h.w.grDaily();
    ok('дневните сборове: П 1, В 0 на 2.11', dl.by['П'][1] === 1 && dl.by['В'][1] === 0);

    const n0 = calls(h, 'save_rows').length;
    // 17.12.2026 (решение на Тенчо): „само П, О, Б, НО“ отпада — ЛД и числото се приемат; вторият — В.
    await typeAt(h, 0, 2, 'ЛД');
    ok('ЛД (17.12) → приема се, записва се; вторият — В', calls(h, 'save_rows').length === n0 + 1 && h.w.grRows['st-1'].letters[2] === 'ЛД' && h.w.grRows['st-2'].letters[2] === 'В', lastToast(h));
    await typeAt(h, 0, 2, '4');
    ok('свободни часове (4) (17.12) → приема се; вторият — В', calls(h, 'save_rows').length === n0 + 2 && h.w.grRows['st-1'].letters[2] === '4' && h.w.grRows['st-2'].letters[2] === 'В');
    await typeAt(h, 0, 2, 'О');
    ok('О → приема се, записва се', calls(h, 'save_rows').length === n0 + 3 && h.w.grRows['st-1'].letters[2] === 'О' && h.w.grRows['st-2'].letters[2] === 'О');
    await typeAt(h, 1, 3, 'ЛД');
    ok('обикновеният ред (МАРИЯ) приема ЛД', h.w.grRows['st-3'].letters[3] === 'ЛД');

    h.w.grSelect(0, 1, {}); h.w.grToggleLock();
    ok('🔒 на реда с 2 договора → отказ, без заключване', /🔒 при човек с 2 договора/.test(lastToast(h)) && !Object.keys(h.w.grRows['st-1'].locked || {}).length);

    h.w.grDropOpen(0, 4); await ticks(1);
    const opts = Array.from(h.doc.querySelectorAll('#gr-drop-sel option')).map(o => o.value);
    ok('списъкът ▾ при двойка (17.12): всички букви — и ЛД / ЗД / В / М / К', ['', 'Б', 'НО', 'О', 'П', 'ЛД', 'ЗД', 'В', 'М', 'К'].every(v => opts.indexOf(v) >= 0), opts.join());
    h.w.grDrop = false;
    h.w.grDropOpen(1, 4); await ticks(1);
    ok('…при обикновения ред — и ЛД', Array.from(h.doc.querySelectorAll('#gr-drop-sel option')).some(o => o.value === 'ЛД'));
    h.w.grDrop = false;

    // Директно към grSetCell — и за втория договор (напр. от поставяне в официалния изглед).
    h.w.grVisible = [h.S.staff[1]];
    ok('grSetCell върху втория договор → false и подсказка да се пише в първия', h.w.grSetCell(0, 5, 'П') === false && /Вторият договор следва първия/.test(lastToast(h)));
    h.w.grRecalc();
  }

  section('2. „До нормата“ — сборът (22.12.2026), 💡 и предупрежденията — по договор');
  {
    const h = env();
    await load(h);
    setRow(h, 'st-1', workdays('П'));
    const dc = () => h.doc.querySelector('#gr-row-st-1 .gr-diff');
    ok('21 × П → „0“ (сборът), зелено', dc().textContent.trim() === '0' && /16a34a/.test(dc().getAttribute('style')), dc().textContent);
    ok('подсказката: „Склад: 84/84 ч. · Касиер: 84/84 ч.“', /Склад: 84\/84 ч\. · Касиер: 84\/84 ч\./.test(dc().getAttribute('title')), dc().getAttribute('title'));
    ok('без 💡 (и двата са на нормата)', !dc().querySelector('.gr-hint'));
    const L = workdays('П'); L[1] = '';
    setRow(h, 'st-1', L);
    ok('20 × П → „-8“ (сборът), червено', /^-8(\s|$)/.test(dc().textContent.trim()) && dc().textContent.indexOf('·') < 0 && /dc2626/.test(dc().getAttribute('style')), dc().textContent);
    const hint = dc().querySelector('.gr-hint');
    ok('💡: „Склад: 80/84 ч. · Касиер: 80/84 ч. → Нормата е 21 дни × 4 ч. … добави 1 ден П (4 ч.)“', !!hint && /^💡 Склад: 80\/84 ч\. · Касиер: 80\/84 ч\. → Нормата е 21 дни × 4 ч\. = 84 ч\..*добави 1 ден П \(4 ч\.\)/.test(hint.getAttribute('title')), hint && hint.getAttribute('title'));
    const it = h.doc.querySelector('#gr-row-st-1 .gr-int').getAttribute('title');
    ok('часовете на реда — подсказка със сбора на двата договора', /^вътрешни 160 ч\. · цел 168 ч\./.test(it) && /сборът на двата договора: Склад: 80\/84 ч\. · Касиер: 80\/84 ч\./.test(it), it);
    // 🔒 от сървъра (стар ред) — първият е на нормата, вторият не: цветът и 💡 следват втория.
    h.w.grRows['st-1'] = { letters: L.slice(), locked: { 2: 'Д5/1' } }; h.w.grRecalc(); h.w.grRender();
    ok('първият 84 (🔒), вторият 80 → „-4“ (сборът), червено', /^-4(\s|$)/.test(dc().textContent.trim()) && /dc2626/.test(dc().getAttribute('style')), dc().textContent);
    ok('…и 💡 (заради втория, макар първият да е на нормата)', !!dc().querySelector('.gr-hint'));
    // 3-ти — 🔒 само на първия, 2-ри празен: първият 80, вторият 76. „Добави 1 П“ стига за първия, не и за втория.
    const Lk = workdays('П'); Lk[1] = ''; Lk[2] = '';
    h.w.grRows['st-1'] = { letters: Lk, locked: { 3: 'Д5/1' } }; h.w.grRecalc(); h.w.grRender();
    const hk = dc().querySelector('.gr-hint');
    ok('💡 гледа и втория договор: не предлага „добави 1 ден П“, щом вторият остава под нормата', !!hk && !/добави (1 ден|една) П/.test(hk.getAttribute('title')), hk && hk.getAttribute('title'));
    const x2 = h.w.grCalcById('st-2');
    ok('💡 и за втория договор води към първия (същият текст)', h.w.grHintText(h.w.grNormHint(x2)) === h.w.grHintText(h.w.grNormHint(h.w.grCalcById('st-1'))));
    h.w.grRows['st-1'] = { letters: L.slice(), locked: {} }; h.w.grRecalc(); h.w.grRender();

    const warn = h.w.grWarnItems();
    const names = warn.filter(w => w.t === 'norm').map(w => w.name);
    ok('предупрежденията: „ИВАН (Склад)“ и „ИВАН (каса) (Касиер)“ — по договор', names.indexOf('ИВАН (Склад)') >= 0 && names.indexOf('ИВАН (каса) (Касиер)') >= 0, names.join(' | '));
    ok('вторият договор — без „празен ред“ и без свободни часове (следва първия)', !warn.some(w => /ИВАН \(каса\)/.test(w.name) && (w.t === 'norow' || w.t === 'hours')));
    const iss = h.w.grSubmitIssues();
    ok('„Подай“ спира: „Иван Петров Иванов (Склад): 80 ч. вместо 84 ч.“', iss.some(t => t === FULL + ' (Склад): 80 ч. вместо 84 ч.'), iss.join(' | '));

    h.w.grRows['st-1'].letters[3] = 'ЛД'; h.w.grRecalc();   // стар ред от базата с ЛД
    ok('ЛД в стар ред (17.12) → без pair_letter, „Подай“ не спира заради буквата', !h.w.grWarnItems().some(w => w.t === 'pair_letter') && !h.w.grSubmitIssues().some(t => /не става за човек с 2 договора/.test(t)));
  }

  section('3. „👁 Официален график“ — двата реда');
  {
    const h = env();
    await load(h);
    setRow(h, 'st-1', workdays('П'));
    h.w.grToggleOfficial(); await ticks(1);
    ok('официалният изглед: ИВАН, ИВАН (каса), МАРИЯ', JSON.stringify(rowIds(h)) === JSON.stringify(['st-1', 'st-2', 'st-3']), rowIds(h).join());
    const c2 = h.doc.querySelector('#gr-row-st-2 td.gr-c[data-d="1"]');
    ok('вторият: „↳ ИВАН (каса)“, кодът на 2.11 — Д5/2', /↳ ИВАН \(каса\)/.test(h.doc.querySelector('#gr-row-st-2 .gr-name').textContent) && c2.textContent.trim() === 'Д5/2', c2 && c2.textContent);
    ok('…без 💡 на втория ред', !h.doc.querySelector('#gr-row-st-2 .gr-hint'));
    ok('„На смяна“ и в официалния — човекът веднъж (2.11: ИВАН + 0)', onShift(h, 1) === 1, onShift(h, 1));
    h.w.grToggleOfficial(); await ticks(1);
    ok('обратно → пак два реда', JSON.stringify(rowIds(h)) === JSON.stringify(['st-1', 'st-3']));
    const Lh = workdays('П'); Lh[1] = '';
    setRow(h, 'st-1', Lh);
    h.w.grToggleOfficial(); await ticks(1);
    ok('официален, под нормата: 💡 на първия, на втория (↳) — не', !!h.doc.querySelector('#gr-row-st-1 .gr-hint') && !h.doc.querySelector('#gr-row-st-2 .gr-hint'));
    ok('вторият без свой запис — не „няма ред“: „До нормата“ е сметнатото от първия (-4)', h.doc.querySelector('#gr-row-st-2 .gr-diff').textContent.trim() === '-4' && h.w.grEmptyRow(h.w.grCalcById('st-2')) === '',
      h.doc.querySelector('#gr-row-st-2 .gr-diff').textContent);
    h.w.grToggleOfficial(); await ticks(1);
    // Първият е напуснал преди месеца → вторият е сам и се пише като обикновен ред.
    const g = env({ staff: st => { st[0].left_on = '2026-10-31'; } });
    await load(g);
    ok('първият извън месеца → вторият е в мрежата (не следва никого)', JSON.stringify(rowIds(g)) === JSON.stringify(['st-2', 'st-3']), rowIds(g).join());
  }

  section('4. „Подай“: вторият без свой запис; снимката и Excel за ТРЗ — два реда');
  {
    const h = env();
    // Първият е записан ПРЕДИ сдвояването: вторият няма ред.
    h.S.months['2026-11-01'] = { id: 'm-1', store_name: 'Кърджали', month: '2026-11-01', status: 'draft' };
    h.S.rows.push({ month_id: 'm-1', staff_id: 'st-1', letters: workdays('П'), locked: {} });
    h.S.rows.push({ month_id: 'm-1', staff_id: 'st-3', letters: workdays('П'), locked: {} });
    await load(h);
    ok('вторият без ред: без „празен ред“ в „Подай“ (следва първия)', !h.w.grSubmitIssues().some(t => /Касиер/.test(t)), h.w.grSubmitIssues().join(' | '));
    await h.w.grSubmit(); await ticks(6);
    const pre = calls(h, 'save_rows')[0];
    ok('преди submit: save_rows с първия (буквите му), без втория', !!pre && pre.rows.length === 1 && pre.rows[0].staff_id === 'st-1' && pre.rows[0].letters.join() === workdays('П').join(), pre && JSON.stringify(pre.rows.map(r => r.staff_id)));
    const sub = calls(h, 'submit')[0];
    ok('submit е пратен', !!sub);
    const snap = sub.snapshot.rows;
    const r1 = snap.filter(r => r.staff_id === 'st-1')[0], r2 = snap.filter(r => r.staff_id === 'st-2')[0];
    ok('снимката: и двата договора, с пълното име и длъжността', !!r1 && !!r2 && r1.full_name === FULL && r2.full_name === FULL && r1.contract_title === 'Склад' && r2.contract_title === 'Касиер');
    ok('…кодовете: Д5/1 на първия, Д5/2 на втория; 84 / 84', r1.codes[1] === 'Д5/1' && r2.codes[1] === 'Д5/2' && r1.official === 84 && r2.official === 84 && r2.diff === 0, JSON.stringify([r1.codes[1], r2.codes[1], r2.official]));
    const m = h.w.grExportModel();
    const tr = m.rows.filter(r => r.name === FULL);
    ok('Excel за ТРЗ: два реда „' + FULL + '“ — Склад и Касиер', tr.length === 2 && tr.map(r => r.title).join() === 'Склад,Касиер', JSON.stringify(tr.map(r => r.title)));
    ok('…без спиращи грешки', !m.blocking.length, m.blocking.join(' | '));
    // Вторият записан и сметнат → при „Подай“ първият не се записва пак.
    const h2 = env();
    h2.S.months['2026-11-01'] = { id: 'm-1', store_name: 'Кърджали', month: '2026-11-01', status: 'draft' };
    h2.S.rows.push({ month_id: 'm-1', staff_id: 'st-1', letters: workdays('П'), locked: {} });
    h2.S.rows.push({ month_id: 'm-1', staff_id: 'st-2', letters: workdays('В'), locked: {} });
    h2.S.rows.push({ month_id: 'm-1', staff_id: 'st-3', letters: workdays('П'), locked: {} });
    await load(h2);
    await h2.w.grSubmit(); await ticks(6);
    ok('вторият вече е сметнат → без save_rows преди submit', calls(h2, 'save_rows').length === 0 && calls(h2, 'submit').length === 1, calls(h2, 'save_rows').length);
  }

  section('5. 👥 Персонал: „➕ Втори договор“ и „✂ Раздели“');
  {
    const h = env();
    h.S.months['2026-11-01'] = { id: 'm-1', store_name: 'Кърджали', month: '2026-11-01', status: 'draft' };
    h.S.rows.push({ month_id: 'm-1', staff_id: 'st-3', letters: workdays('П'), locked: {} });
    await load(h);
    h.w.grSetView('staff'); await ticks(3);
    const tag1 = h.doc.querySelector('#gr-st-st-1 .gr-st-pair'), tag2 = h.doc.querySelector('#gr-st-st-2 .gr-st-pair');
    ok('списъкът: „⚭ 1-ви договор“ / „⚭ 2-ри договор“', !!tag1 && /1-ви договор/.test(tag1.textContent) && !!tag2 && /2-ри договор/.test(tag2.textContent));
    ok('…подсказката сочи другия договор', /другият — ИВАН \(каса\) \(Касиер, 4 ч\.\)/.test(tag1.getAttribute('title')), tag1.getAttribute('title'));
    ok('МАРИЯ — без ⚭', !h.doc.querySelector('#gr-st-st-3 .gr-st-pair'));

    h.w.grStaffOpen('st-1'); await ticks(1);
    ok('формата на ИВАН: „⚭ Човек с 2 договора“ и „✂ Раздели“, без „➕ Втори договор“', !!h.doc.getElementById('gr-sf-pair') && !!h.doc.getElementById('gr-sf-unpair') && !h.doc.getElementById('gr-sf-second'));
    const hpd = Array.from(h.doc.querySelectorAll('#gr-sf-hpd option')).map(o => o.value);
    ok('часовете при двойка — от 7 до 1 (сборът до 8), избрано 4', hpd.join() === '7,6,5,4,3,2,1' && h.doc.getElementById('gr-sf-hpd').value === '4', hpd.join());
    realClick(h.w, h.doc.getElementById('gr-sf-unpair'), '✂ Раздели'); await ticks(6);
    const up = calls(h, 'staff_unpair')[0];
    ok('✂ Раздели → staff_unpair за ИВАН, после load_month', !!up && up.id === 'st-1' && up.store === 'Кърджали' && h.S.calls.slice(h.S.calls.indexOf(up) + 1).some(c => c.action === 'load_month'), h.S.calls.map(c => c.action).join());
    ok('…след раздялата — без ⚭', !h.doc.querySelector('#gr-st-st-1 .gr-st-pair'));

    h.w.grStaffOpen('st-3'); await ticks(1);
    ok('формата на МАРИЯ: „➕ Втори договор“; часовете 8–4 както досега', !!h.doc.getElementById('gr-sf-second') && !h.doc.getElementById('gr-sf-pair') &&
      Array.from(h.doc.querySelectorAll('#gr-sf-hpd option')).map(o => o.value).join() === '8,7,6,5,4');
    realClick(h.w, h.doc.getElementById('gr-sf-second'), '➕ Втори договор'); await ticks(1);
    ok('модалът „➕ Втори договор — Мария Димитрова“; формата на служителя е затворена', /Втори договор — Мария Димитрова/.test(h.doc.querySelector('#gr-second-modal h3').textContent) && !isOpen(h, 'gr-staff-modal') && isOpen(h, 'gr-second-modal'));
    ok('часовете по подразбиране: 4 + 4', h.doc.getElementById('gr-sc-h1').value === '4' && h.doc.getElementById('gr-sc-h2').value === '4');
    const n0 = calls(h, 'staff_second').length;
    realClick(h.w, h.doc.getElementById('gr-sc-save'), 'Запиши'); await ticks(2);
    ok('без длъжност / име → отказ, без заявка', /задължителни/.test(lastToast(h)) && calls(h, 'staff_second').length === n0);
    h.doc.getElementById('gr-sc-title').value = 'Касиер'; h.doc.getElementById('gr-sc-short').value = 'МАРИЯ (каса)';
    h.doc.getElementById('gr-sc-h1').value = '5'; h.doc.getElementById('gr-sc-h2').value = '4';
    realClick(h.w, h.doc.getElementById('gr-sc-save'), 'Запиши'); await ticks(2);
    ok('5 + 4 = 9 → „Сборът на часовете е 9 — до 8.“, без заявка', /Сборът на часовете е 9 — до 8/.test(lastToast(h)) && calls(h, 'staff_second').length === n0);
    h.doc.getElementById('gr-sc-h1').value = '4'; h.doc.getElementById('gr-sc-h2').value = '4';
    h.doc.getElementById('gr-sc-pos').value = 'Каса';
    realClick(h.w, h.doc.getElementById('gr-sc-save'), 'Запиши'); await ticks(8);
    const sc = calls(h, 'staff_second')[0];
    ok('4 + 4 → staff_second {id, fields: длъжност, име, 4 ч., позиция; hours_first 4}', !!sc && sc.id === 'st-3' && sc.store === 'Кърджали' && sc.hours_first === 4 &&
      sc.fields.contract_title === 'Касиер' && sc.fields.short_name === 'МАРИЯ (каса)' && sc.fields.hours_per_day === 4 && sc.fields.position === 'Каса', sc && JSON.stringify(sc));
    ok('…модалът е затворен, тост „Вторият договор е добавен.“', !isOpen(h, 'gr-second-modal') && toasts(h).some(t => /Вторият договор е добавен/.test(t)));
    const sv = calls(h, 'save_rows').slice(-1)[0];
    ok('отворена чернова, МАРИЯ с ред → първият се записва пак (сървърът смята втория)', !!sv && sv.rows.length === 1 && sv.rows[0].staff_id === 'st-3', sv && JSON.stringify(sv.rows.map(r => r.staff_id)));
    const nw = h.S.staff.filter(x => x.short_name === 'МАРИЯ (каса)')[0];
    ok('…редът на втория в паметта: В в делниците', !!nw && (h.w.grRows[nw.id].letters || [])[1] === 'В');

    // Отказ на сървъра — тостът казва защо, модалът остава.
    const h4 = env();
    await load(h4);
    h4.S.handle = ((orig) => (u, b) => b.action === 'staff_second' ? { status: 409, body: { ok: false, reason: 'short_name_taken', message: 'Името в графика вече го има.' } } : orig(u, b))(h4.S.handle);
    h4.w.grStaffSecondOpen('st-3'); await ticks(1);
    h4.doc.getElementById('gr-sc-title').value = 'Касиер'; h4.doc.getElementById('gr-sc-short').value = 'ИВАН';
    realClick(h4.w, h4.doc.getElementById('gr-sc-save'), 'Запиши'); await ticks(4);
    ok('отказ от сървъра → „Не е записан: Името в графика вече го има.“, модалът остава', /Не е записан: Името в графика вече го има/.test(lastToast(h4)) && isOpen(h4, 'gr-second-modal'), lastToast(h4));
    ok('втори договор на вече сдвоен — не се отваря', (h4.w.grStaffSecondOpen('st-1'), !h4.doc.querySelector('#gr-second-modal h3') || !/Иван/.test(h4.doc.querySelector('#gr-second-modal h3').textContent)));

    const h6 = env({ staff: st => { st[2].left_on = '2026-11-20'; } });
    await load(h6);
    h6.w.grStaffOpen('st-3'); await ticks(1);
    ok('напуснал (МАРИЯ) — без „➕ Втори договор“', !!h6.doc.getElementById('gr-sf-short') && !h6.doc.getElementById('gr-sf-second'));
    const h7 = env();
    await load(h7);
    h7.w.grStaffSecondOpen('st-3'); await ticks(1);
    h7.doc.getElementById('gr-sc-title').value = 'Касиер'; h7.doc.getElementById('gr-sc-short').value = 'МАРИЯ (каса)';
    realClick(h7.w, h7.doc.getElementById('gr-sc-save'), 'Запиши'); await ticks(8);
    const s7 = calls(h7, 'staff_second')[0];
    ok('позиция „— като първия —“ → полето не се праща (сървърът копира тази на първия)', !!s7 && !('position' in s7.fields), s7 && JSON.stringify(s7.fields));
    const h5 = env({ confirm: false });
    await load(h5);
    h5.w.grStaffUnpair('st-1'); await ticks(3);
    ok('„✂ Раздели“ с отказ в confirm → без заявка', calls(h5, 'staff_unpair').length === 0);
    ok('одитът: „⚭ втори договор“ и „✂ раздели договорите“', h5.w.GR_AUDIT_LABEL.grafik_staff_pair === '⚭ втори договор' && h5.w.GR_AUDIT_LABEL.grafik_staff_unpair === '✂ раздели договорите');
  }

  section('6. „✅ Днес“ — човекът с 2 договора е един ред (т.5б)');
  {
    const h = env({ mobile: true });
    await load(h);
    const name = id => { const el = h.doc.querySelector('#gr-att-' + id + ' .gr-att-name span'); return el ? el.textContent : null; };
    ok('ИВАН: един ред „' + FULL + ' · Склад + Касиер“', name('st-1') === FULL + ' · Склад + Касиер', name('st-1'));
    ok('вторият договор — без отделен ред', !h.doc.getElementById('gr-att-st-2'));
    ok('хората в „Днес“ — 2, не 3', h.doc.querySelectorAll('.gr-att-person').length === 2, h.doc.querySelectorAll('.gr-att-person').length);
    const plan = h.doc.querySelector('#gr-att-st-1 .gr-att-name b');
    ok('смяната — „П + В“', plan && plan.textContent === 'П + В', plan && plan.textContent);
    ok('МАРИЯ (без двойка) — само името', name('st-3') === 'Мария Димитрова', name('st-3'));
    ok('grAttName: без contract_title — името', h.w.grAttName({ name: 'А Б', contract_title: null }) === 'А Б' && h.w.grAttName({ name: 'А Б', contract_title: 'Каса' }) === 'А Б · Каса');
    ok('grAttPlanText: двойка без легенда — двата кода', h.w.grAttPlanText({ planned_letter: 'П', planned_code: 'Д5/1', pair_planned_letter: 'В', pair_planned_code: 'Д5/2' }, false) === 'П + В · Д5/1 + Д5/2');
    ok('grAttPlanText: обикновен — както досега', h.w.grAttPlanText({ planned_letter: 'П', planned_code: 'Д1/З' }, false) === 'П · Д1/З' && h.w.grAttPlanText({ planned_letter: 'П', planned_legend: 'от 8' }, true) === 'П');
    const before = calls(h, 'daily_save').length;
    await h.w.grAttSave(); await H.ticks(3);
    const sv = calls(h, 'daily_save');
    ok('записът праща отметки само за редовете на екрана (без st-2)', sv.length === before + 1 && sv[sv.length - 1].marks.map(m => m.staff_id).join(',') === 'st-1,st-3', JSON.stringify(sv.length && sv[sv.length - 1].marks));
  }

  report();
})();
