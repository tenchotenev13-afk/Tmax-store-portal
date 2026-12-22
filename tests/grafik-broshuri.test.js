/* Работен график — старт на брошура (молба на Теодор 21.12.2026, решение на Тенчо 22.12.2026):
   петъкът на старта на основна брошура и съботата / неделята след него — зелена колона в РАБОТНИЯ
   изглед: заглавието на деня (по-наситено, title „· старт на брошура X“), празната / сивата клетка на
   служителя (най-ниско ниво — О, Б, отсъствие от „Промени“ и празникът пазят своя цвят), телефонът
   (изборът на ден, кутия за деня, „По човек“) и ред под легендата. В официалния изглед — нищо зелено.
   Списъкът GR_BROSHURI е константа в grafik.js (без база).
   Сметката по местни дати: тестът тече в Europe/Sofia (UTC+2), за да хване отместване по UTC
   (toISOString на местна полунощ дава предишния ден).

   Мутационна проверка (22.12.2026, всеки вариант ръчно в grafik.js, после върнат):
   1) без събота / неделя (цикълът само k=0)                          → ПАДА, 22 ❌ (9, 10, 30, 31.01, 19–20.12 …)
   2) ключът през t.toISOString().slice(0,10) (UTC отместване с ден)  → ПАДА, 31 ❌ (нищо не е зелено)
   3) зеленото над „О“ (bro преди О/Б във веригата на клетката)        → ПАДА, 2 ❌ (О на 08.01; празникът 30.04)
   4) зеленото и в официалния изглед (без проверката off / grBroOn)    → ПАДА, 14 ❌ (раздел 5)
   node tests/grafik-broshuri.test.js . */
'use strict';
process.env.TZ = 'Europe/Sofia';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));
const SETUP = Object.assign({}, ET.setups['2026-11'], { missing: [], extra_days: [], day_codes: [], sectors: [], season_label: 'Зима 1' });

const GREEN = '#d9f99d', GREEN_HEAD = '#bef264', HOL = '#fee2e2', HOL_HEAD = '#fecaca', WE = '#f1f5f9', O_FILL = '#FFF2CC', ABS_FILL = '#D9C3F0';
const MGR = { id: 'u-mgr', email: 'mgr.k@temax.bg', display_name: 'Управител Кърджали', role: 'manager', store_name: 'Кърджали' };
const STAFF = [
  { id: 'st-1', store_name: 'Кърджали', short_name: 'ИВАН', full_name: 'Иван Иванов', sector_id: null, hours_per_day: 8, sort_order: 10, hired_on: null, left_on: null },
  { id: 'st-2', store_name: 'Кърджали', short_name: 'МАРИЯ', full_name: 'Мария Петрова', sector_id: null, hours_per_day: 8, sort_order: 20, hired_on: null, left_on: null },
  { id: 'st-3', store_name: 'Кърджали', short_name: 'ПЕТЯ', full_name: 'Петя Петрова', sector_id: null, hours_per_day: 8, sort_order: 30, hired_on: null, left_on: null },
];
const DAYS = { '2026-12': 31, '2027-01': 31, '2027-04': 30 };

/* letters(month) → { staff_id: [..] }; Иван има О на 08.01.2027 (петък на старта). */
function lettersFor(month) {
  const n = DAYS[month], out = {};
  STAFF.forEach(s => { out[s.id] = new Array(n).fill(''); });
  if (month === '2027-01') out['st-1'][7] = 'О';
  return out;
}
function env(month, opts) {
  opts = opts || {};
  const L = lettersFor(month);
  const S = { calls: [] };
  S.handle = (u, b) => {
    S.calls.push(b);
    switch (b.action) {
      case 'me': return { status: 200, body: { ok: true, kind: 'manager', name: u.display_name, email: u.email, unlocked: true, pin: { state: 'set' },
        can_admin: false, can_reopen: false, can_approve: false, can_approve_regional: false, stores: [{ name: 'Кърджали', can_edit: true, in_scope: true }] } };
      case 'load_month': return { status: 200, body: { ok: true, store: 'Кърджали', month: b.month + '-01', days: DAYS[b.month], status: 'draft',
        month_row: { id: 'm-1', store_name: 'Кърджали', month: b.month + '-01', status: 'draft', submitted_by_name: null, submitted_at: null, snapshot: null },
        can_edit: true, can_reopen: false, can_approve: false, can_approve_regional: false, can_return: false, reopened: null,
        staff: STAFF, rows: STAFF.map(s => ({ month_id: 'm-1', staff_id: s.id, letters: L[s.id].slice(), locked: {} })), prev_rows: [], prev_month: null, setup: SETUP } };
      case 'changes_list': return { status: 200, body: { ok: true, rows: [], names: {}, trip_stores: [] } };
      case 'staff_list': return { status: 200, body: { ok: true, staff: STAFF } };
      default: return { status: 200, body: { ok: true } };
    }
  };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: MGR, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  try { h.w.localStorage.setItem('gr-grid-group', 'flat'); h.w.localStorage.setItem('gr-official', '0'); if (opts.mobMode) h.w.localStorage.setItem('gr-mob-mode', opts.mobMode); } catch (e) { /* */ }
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') >= 0) {
      const r = S.handle(MGR, JSON.parse(init.body));
      return Promise.resolve({ ok: r.status < 400, status: r.status, json: () => Promise.resolve(r.body) });
    }
    return orig.apply(this, arguments);
  };
  h.w.matchMedia = q => ({ matches: !!opts.mobile && /max-width:\s*767px/.test(q) });
  h.w.grMonth = month;
  h.S = S;
  return h;
}
async function load(h, month) {
  await guard('loadGrafik() не хвърля (' + month + ')', () => h.w.loadGrafik()); await ticks(6);
  if (h.w.grView !== 'grid') { await guard('grSetView(grid)', () => h.w.grSetView('grid')); await ticks(6); }   // телефонът започва от „✅ Днес“
  if (h.w.grStore !== 'Кърджали' || !h.w.grData || String(h.w.grData.month || '').slice(0, 7) !== month) { h.w.grStore = 'Кърджали'; h.w.grMonth = month; await h.w.grLoadMonth(); await ticks(6); }
}
const styleOf = el => (el && el.getAttribute('style')) || '';
const bgOf = el => { const m = /background:\s*(#[0-9a-fA-F]{6})/.exec(styleOf(el)); return m ? m[1].toLowerCase() : ''; };
const head = (h, day) => h.doc.querySelectorAll('#gr-grid th.gr-dh')[day - 1];
const cell = (h, r, day) => h.doc.getElementById('gr-c-' + r + '-' + (day - 1));
const isGreenDay = (h, r, day) => bgOf(head(h, day)) === GREEN_HEAD && bgOf(cell(h, r, day)) === GREEN.toLowerCase();

(async () => {
  section('1. grBroshura — петък, събота, неделя; не четвъртък / понеделник; през месеца');
  {
    const h = env('2027-01');
    const B = h.w.grBroshura;
    ok('07.01.2027 (чт) — нищо', B('2027-01-07') === '', B('2027-01-07'));
    ok('08.01.2027 (пт) — 1/2027', B('2027-01-08') === '1/2027', B('2027-01-08'));
    ok('09.01.2027 (сб) — 1/2027', B('2027-01-09') === '1/2027', B('2027-01-09'));
    ok('10.01.2027 (нд) — 1/2027', B('2027-01-10') === '1/2027', B('2027-01-10'));
    ok('11.01.2027 (пн) — нищо', B('2027-01-11') === '', B('2027-01-11'));
    ok('30.04 → 01–02.05.2027 — 6/2027 и след смяната на месеца', B('2027-04-30') === '6/2027' && B('2027-05-01') === '6/2027' && B('2027-05-02') === '6/2027' && B('2027-05-03') === '');
    ok('18–20.12.2026 — Брошура 17/2026', ['2026-12-18', '2026-12-19', '2026-12-20'].every(d => B(d) === 'Брошура 17/2026') && B('2026-12-17') === '' && B('2026-12-21') === '');
    ok('празно / неправилно — нищо', B('') === '' && B(null) === '' && B('2027-1-8') === '');
  }

  section('2. Януари 2027 — работният изглед: 8–10 и 29–31 зелени, 7 и 11 не');
  {
    const h = env('2027-01'); await load(h, '2027-01');
    ok('мрежата е на екрана, 31 дни', !!h.doc.getElementById('gr-grid') && h.doc.querySelectorAll('#gr-grid th.gr-dh').length === 31);
    [8, 9, 10, 29, 30, 31].forEach(d => {
      ok(d + '.01 — заглавието е зелено', bgOf(head(h, d)) === GREEN_HEAD, styleOf(head(h, d)));
      ok(d + '.01 — празна клетка на Мария е зелена', bgOf(cell(h, 1, d)) === GREEN, styleOf(cell(h, 1, d)));
    });
    ok('08.01 — title на заглавието с „старт на брошура 1/2027“', /старт на брошура 1\/2027/.test(head(h, 8).getAttribute('title')), head(h, 8).getAttribute('title'));
    ok('09.01 — title на клетката с „1/2027“', /старт на брошура 1\/2027/.test(cell(h, 1, 9).getAttribute('title')), cell(h, 1, 9).getAttribute('title'));
    ok('30.01 — title с „2/2027“', /2\/2027/.test(head(h, 30).getAttribute('title')));
    ok('07.01 (чт) — заглавие и клетка без цвят', bgOf(head(h, 7)) === '' && bgOf(cell(h, 1, 7)) === '', styleOf(head(h, 7)) + ' | ' + styleOf(cell(h, 1, 7)));
    ok('11.01 (пн) — без цвят', bgOf(head(h, 11)) === '' && bgOf(cell(h, 1, 11)) === '');
    ok('16.01 (сб, без брошура) — пак сиво', bgOf(cell(h, 1, 16)) === WE && bgOf(head(h, 16)) === '#e2e8f0', styleOf(cell(h, 1, 16)));
    ok('01.01 (празник, петък) — червено', bgOf(cell(h, 1, 1)) === HOL && bgOf(head(h, 1)) === HOL_HEAD);
    ok('08.01 — клетката на Иван с „О“ пази своя цвят', bgOf(cell(h, 0, 8)).toLowerCase() === O_FILL.toLowerCase(), styleOf(cell(h, 0, 8)));
    const lg = h.doc.getElementById('gr-bro-legend');
    ok('ред под легендата: „зелено — старт на брошура (пт–нд)“ с 1/2027 и 2/2027', !!lg && /зелено/.test(lg.textContent) && /старт на брошура \(пт–нд\)/.test(lg.textContent) && /1\/2027 \(08–10\.01\)/.test(lg.textContent) && /2\/2027 \(29–31\.01\)/.test(lg.textContent), lg && lg.textContent);

    /* Отсъствие от „Промени“ в зелен ден — лилаво, не зелено. */
    h.w.grChanges = [{ staff_id: 'st-3', day: 10, actual: 'Б', planned_letter: '', reason: 'болничен' }];
    await guard('grRender() с промени', () => h.w.grRender()); await ticks(2);
    ok('10.01 — клетката на Петя с отсъствие „Б“ от „Промени“ е лилава', bgOf(cell(h, 2, 10)).toLowerCase() === ABS_FILL.toLowerCase(), styleOf(cell(h, 2, 10)));
    ok('10.01 — Мария до нея пак зелена', bgOf(cell(h, 1, 10)) === GREEN);
  }

  section('3. Декември 2026 — 18–20 зелени (Брошура 17/2026), 17 и 21 не');
  {
    const h = env('2026-12'); await load(h, '2026-12');
    [18, 19, 20].forEach(d => ok(d + '.12 — зелено (заглавие + клетка)', isGreenDay(h, 0, d), styleOf(head(h, d)) + ' | ' + styleOf(cell(h, 0, d))));
    ok('17.12 и 21.12 — не', bgOf(head(h, 17)) === '' && bgOf(head(h, 21)) === '' && bgOf(cell(h, 0, 17)) === '');
    ok('18.12 — title „Брошура 17/2026“', /старт на брошура Брошура 17\/2026/.test(head(h, 18).getAttribute('title')));
    ok('24.12 (празник) — червено, не зелено', bgOf(cell(h, 0, 24)) === HOL);
  }

  section('4. Април 2027 — 30.04 е Велики петък И старт на 6/2027: червено, title носи и двете');
  {
    const h = env('2027-04'); await load(h, '2027-04');
    ok('30.04 е празник в месеца', !!h.w.grCalc.month.holiday[29], String(h.w.grCalc.month.holiday[29]));
    ok('30.04 — заглавието е червено', bgOf(head(h, 30)) === HOL_HEAD, styleOf(head(h, 30)));
    ok('30.04 — клетката е червена', bgOf(cell(h, 0, 30)) === HOL, styleOf(cell(h, 0, 30)));
    const t = head(h, 30).getAttribute('title');
    ok('30.04 — title: празникът и „старт на брошура 6/2027“', /Велики петък/.test(t) && /старт на брошура 6\/2027/.test(t), t);
    ok('09–11.04 (5/2027) — зелени', [9, 10, 11].every(d => isGreenDay(h, 0, d)));
  }

  section('5. Официалният изглед — нищо зелено');
  {
    const h = env('2027-01'); await load(h, '2027-01');
    await guard('grToggleOfficial()', () => h.w.grToggleOfficial()); await ticks(4);
    ok('официалният е включен', h.w.grOfficialOn() === true);
    [8, 9, 10, 29, 30, 31].forEach(d => {
      ok(d + '.01 — заглавието НЕ е зелено', bgOf(head(h, d)) !== GREEN_HEAD, styleOf(head(h, d)));
      ok(d + '.01 — клетката НЕ е зелена', bgOf(cell(h, 1, d)) !== GREEN, styleOf(cell(h, 1, d)));
    });
    ok('09.01 (сб) — сиво както преди', bgOf(cell(h, 1, 9)) === WE && bgOf(head(h, 9)) === '#e2e8f0');
    ok('без „старт на брошура“ в title', !/брошура/.test(head(h, 8).getAttribute('title')) && !/брошура/.test(cell(h, 1, 9).getAttribute('title')));
    ok('без реда под легендата', !h.doc.getElementById('gr-bro-legend'));
    ok('печатът и Excel не ползват зеленото (няма GR_BRO в grPrintGrafik / grExportTrz)', !/grBro|GR_BRO/.test(String(h.w.grPrintGrafik)) && !/grBro|GR_BRO/.test(String(h.w.grExportTrz)));
  }

  section('6. Телефон — „По ден“: „· старт брошура“ в избора и зелена кутия; „По човек“: зелен ред');
  {
    const h = env('2027-01', { mobile: true }); await load(h, '2027-01');
    const sel = h.doc.getElementById('gr-mob-day');
    ok('изборът на ден е на екрана', !!sel);
    const o = i => sel.options[i].textContent;
    ok('08, 09, 10.01 — „· старт брошура“', [7, 8, 9].every(i => / · старт брошура/.test(o(i))), o(7));
    ok('07 и 11.01 — без', !/брошура/.test(o(6)) && !/брошура/.test(o(10)));
    ok('01.01 — „· празник“', / · празник/.test(o(0)));
    await guard('grMobPickDay(8) → 09.01', () => h.w.grMobPickDay('8')); await ticks(2);
    const box = h.doc.querySelector('.gr-mob-bro');
    ok('кутия „Старт на брошура 1/2027“, зелена', !!box && /1\/2027/.test(box.textContent) && bgOf(box) === GREEN, box && styleOf(box));
    await guard('grMobPickDay(10) → 11.01', () => h.w.grMobPickDay('10')); await ticks(2);
    ok('11.01 — без кутия', !h.doc.querySelector('.gr-mob-bro'));

    const h2 = env('2027-01', { mobile: true, mobMode: 'person' }); await load(h2, '2027-01');
    const rows = h2.doc.querySelectorAll('#gr-mob-days .gr-mob-day');
    ok('„По човек“ — 31 реда', rows.length === 31, String(rows.length));
    ok('Иван: 08.01 (О) — цветът на О', bgOf(rows[7]).toLowerCase() === O_FILL.toLowerCase(), styleOf(rows[7]));
    ok('Иван: 09, 10.01 — зелени с title', bgOf(rows[8]) === GREEN && bgOf(rows[9]) === GREEN && /1\/2027/.test(rows[9].getAttribute('title') || ''));
    ok('Иван: 16.01 (сб) — сиво; 01.01 — червено', bgOf(rows[15]) === WE && bgOf(rows[0]) === HOL);
  }

  report();
})();
