/* Работен график, т.3 (Станислава, 03.12.2026) — нова буква ЗД/1 от „Смени и букви“:
   Д5/З (08:00–19:30, 10,5 ч.) само в Зима 1, неделя → Д6/1 (както ЗД). Проверява, че буква, добавена
   в настройката (без код), работи навсякъде в екрана: клетката (и с „/“), кодът, „На смяна“,
   сборовете по буква и сутрин / вечер, ▾ списъкът, „Промени“, „✅ Днес“ — и отказа в Зима 2.
   16.12.2026 (сесия grafik-raboten-dopalnenia, решение на Тенчо): отказът в Зима 2 е ОТМЕНЕН — ЗД/1 се приема като всяка
   буква; в официалния — обикновената смяна по договора, вътрешните — от реда за Зима 1 (10,5). Секции 2 и 3 — по новото.
   grafik-api е фалшив сървър в паметта; правилата на сървъра — в handler.test.ts („т.3 ЗД/1“).
   node tests/grafik-zd1.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));
const SETUP11 = ET.setups['2026-11'];

const MGR = { id: 'u-mgr', email: 'mgr.k@temax.bg', display_name: 'Управител Кърджали', role: 'manager', store_name: 'Кърджали' };
const ZD1_ROWS = [
  { letter: 'ЗД/1', day_kind: 'З1', code: 'Д5/З', hours_per_day: null, internal_hours: 10.5, internal_start: '08:00', internal_end: '19:30' },
  { letter: 'ЗД/1', day_kind: 'Н', code: 'Д6/1', hours_per_day: null, internal_hours: 9, internal_start: '08:30', internal_end: '18:30' }
];
const setupFor = season => Object.assign({}, SETUP11, { season: season, season_label: season === 'З2' ? 'Зима 2 (до 19:00)' : 'Зима 1 (до 19:30)',
  letter_map: SETUP11.letter_map.concat(ZD1_ROWS), missing: [], extra_days: [], day_codes: [],
  company: { name: 'ТЕМАКС ТЦД 3 ЕООД', eik: '207322431', addr: 'Варна' }, store: { blank_name: 'Темакс – Кърджали' }, approver: 'Теодор Тенев', sectors: [] });

function env(opt) {
  opt = opt || {};
  const S = { calls: [], rows: [], month: null };
  const staff = [
    { id: 'st-1', store_name: 'Кърджали', short_name: 'ИВАН', full_name: 'Иван Иванов', sector_id: null, hours_per_day: 8, sort_order: 10, hired_on: null, left_on: null, position: 'Продавач' },
    { id: 'st-2', store_name: 'Кърджали', short_name: 'МАРИЯ', full_name: 'Мария Петрова', sector_id: null, hours_per_day: 8, sort_order: 20, hired_on: null, left_on: null, position: 'Каса' }
  ];
  const setup = setupFor(opt.season || 'З1');
  S.handle = (u, b) => {
    S.calls.push(JSON.parse(JSON.stringify(b)));
    switch (b.action) {
      case 'me': return { status: 200, body: { ok: true, kind: 'manager', can_admin: false, name: u.display_name, email: u.email, unlocked: true, stores: [{ name: 'Кърджали', can_edit: true, in_scope: true }] } };
      case 'load_month': return { status: 200, body: { ok: true, store: b.store, month: b.month + '-01', can_edit: true, can_reopen: false, status: 'draft', month_row: S.month,
        staff: staff.slice(), rows: S.rows.map(r => JSON.parse(JSON.stringify(r))), prev_rows: [], setup: setup } };
      case 'save_rows': {
        if (!S.month) S.month = { id: 'm-1', store_name: b.store, month: b.month + '-01', status: 'draft' };
        b.rows.forEach(r => { const c = S.rows.filter(x => x.staff_id === r.staff_id)[0]; if (c) Object.assign(c, r); else S.rows.push(Object.assign({ month_id: 'm-1' }, r)); });
        return { status: 200, body: { ok: true, saved: b.rows.length, derived: [] } };
      }
      case 'changes_list': return { status: 200, body: { ok: true, changes: [], names: {}, trip_stores: [] } };
    }
    return { status: 400, body: { ok: false, message: 'Непознато действие: ' + b.action } };
  };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: MGR, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  h.w.localStorage.setItem('gr-grid-group', 'flat');
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') >= 0) {
      const r = S.handle(MGR, JSON.parse(init.body));
      return Promise.resolve({ ok: r.status < 400, status: r.status, json: () => Promise.resolve(r.body) });
    }
    return orig.apply(this, arguments);
  };
  h.w.grMonth = opt.month || '2026-11';
  h.S = S;
  return h;
}
const key = (h, k) => h.w.grKey({ key: k, preventDefault() {}, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false });
async function load(h) { await guard('loadGrafik() не хвърля', () => h.w.loadGrafik()); await ticks(6); }
async function typeAt(h, r, d, s) { h.w.grSelect(r, d, {}); for (const ch of s) key(h, ch); key(h, 'Enter'); await h.w.grFlush(); await ticks(3); }
const lastToast = h => (h.calls.toast || []).slice(-1)[0] || '';
const saves = h => h.S.calls.filter(c => c.action === 'save_rows');
const cellsOf = (h, id) => Array.from(h.doc.querySelectorAll('#' + id + ' td')).slice(1).map(td => td.textContent.trim());

(async () => {
  section('1. Зима 1 (ноември): клетката, кодът, неделята, сборовете');
  {
    const h = env();
    await load(h);
    await typeAt(h, 0, 1, 'зд/1');                       // 02.11 понеделник; малки букви → ЗД/1
    const sv = saves(h).slice(-1)[0];
    ok('„зд/1“ в клетката → записано „ЗД/1“', !!sv && sv.rows[0].letters[1] === 'ЗД/1', sv && JSON.stringify(sv.rows[0].letters.slice(0, 3)));
    await typeAt(h, 0, 0, 'ЗД/1');                       // 01.11 неделя
    const x = h.w.grCalcById('st-1');
    ok('кодът: делник → Д5/З, неделя → Д6/1 (както ЗД)', x.codes[1] === 'Д5/З' && x.codes[0] === 'Д6/1', x.codes.slice(0, 2).join());
    ok('без предупреждение „няма код“ за ЗД/1', !(x.warn || []).some(w => w.type === 'unknown'), JSON.stringify((x.warn || []).filter(w => w.type === 'unknown')));
    h.w.grRender();
    const on = +h.doc.querySelectorAll('#gr-foot-onshift td')[2].textContent;
    ok('„На смяна“ на 02.11 — 1', on === 1, on);
    const dl = h.w.grDaily();
    ok('„по буква“: ред ЗД/1 след К (1 на 02.11)', dl.letters.indexOf('ЗД/1') === dl.letters.indexOf('К') + 1 && dl.by['ЗД/1'][1] === 1, dl.letters.join());
    ok('сутрин и вечер на 02.11 — по 1 (08:00–19:30)', dl.morning[1] === 1 && dl.evening[1] === 1, dl.morning[1] + '/' + dl.evening[1]);
    ok('по позиция: Продавач 1 на 02.11', dl.pos['Продавач'][1] === 1);
    h.w.grMoreOpen = () => true; h.w.grRender();
    const mo = h.doc.querySelector('#gr-daily-morning td').textContent, ev = h.doc.querySelector('#gr-daily-evening td').textContent;
    ok('надписите: „Сутрин (ЛД+ЗД+П+ЗД/1)“, „Вечер (ЛД+ЗД+В+М+ЗД/1)“', mo === 'Сутрин (ЛД+ЗД+П+ЗД/1)' && ev === 'Вечер (ЛД+ЗД+В+М+ЗД/1)', mo + ' | ' + ev);
    ok('редът „ЗД/1“ в „още“ — 1 на 02.11', cellsOf(h, 'gr-daily-l-ЗД\\/1')[1] === '1', cellsOf(h, 'gr-daily-l-ЗД\\/1').slice(0, 3).join());
    h.w.grDropOpen(0, 4); await ticks(1);
    ok('▾ списъкът предлага ЗД/1', Array.from(h.doc.querySelectorAll('#gr-drop-sel option')).some(o => o.value === 'ЗД/1'));
    h.w.grDrop = false;
    ok('„Промени“: ЗД/1 — работена смяна, след М', (() => { const a = h.w.grChActuals().map(z => z[0]); return a.indexOf('ЗД/1') === a.indexOf('М') + 1; })());
    ok('grIsWork(ЗД/1) — смяна (покритие, проверките)', h.w.grIsWork('ЗД/1') === true);
    ok('легендата за ТРЗ: Д5/З и Д6/1', /Д5\/З/.test(h.w.grLegendHtml()) && /Д6\/1/.test(h.w.grLegendHtml()));
    const src = fs.readFileSync(path.join(ROOT, 'grafik.js'), 'utf8');
    ok('„Смени и букви“: полето „Буква“ побира „ЗД/12“ (maxlength 7, както сървъра)', /id="gr-sh-f-letter" maxlength="7"/.test(src));
    const n0 = saves(h).length;
    await typeAt(h, 1, 1, 'ЗД/9');
    ok('непозната „ЗД/9“ → старият текст, без запис', /Непозната стойност/.test(lastToast(h)) && saves(h).length === n0, lastToast(h));
  }

  section('2. „✅ Днес“: новата буква от настройката на деня');
  {
    const h = env();
    h.w.grAtt = { norm_ctx: { setup: setupFor('З1') } };
    ok('„Друга смяна“ предлага ЗД/1', h.w.grAttWork().indexOf('ЗД/1') >= 0, h.w.grAttWork().join());
    ok('ЗД/1 по график → на смяна', h.w.grAttOnShift('ЗД/1') === true);
    const st = h.w.grAttServerState({ planned_letter: 'П', on_shift: true, mark: null, change: { actual: 'ЗД/1' } });
    ok('промяна „ЗД/1“ → друга смяна (не „отсъствие“)', st.state === 'other_shift' && st.actual === 'ЗД/1', JSON.stringify(st));
    h.w.grAtt = { norm_ctx: { setup: setupFor('З2') } };
    ok('16.12: „Днес“ в Зима 2 — ЗД/1 и тук в „Друга смяна“', h.w.grAttWork().indexOf('ЗД/1') >= 0, h.w.grAttWork().join());
    h.w.grAtt = { norm_ctx: null };
    ok('без настройка — старите 5', h.w.grAttWork().join() === 'ЛД,ЗД,П,В,М');
  }

  section('3. Зима 2 (януари): 16.12.2026 — ЗД/1 се приема (официален — обикновената смяна, вътрешно 10,5)');
  {
    const h = env({ season: 'З2', month: '2027-01' });
    await load(h);
    await typeAt(h, 0, 4, 'ЗД/1');
    ok('без отказ за сезона', !/няма смяна за Зима 2/.test(lastToast(h) || ''), lastToast(h));
    ok('записано: ЗД/1 на 05.01', saves(h).length > 0 && ((h.w.grRows['st-1'] || {}).letters || [])[4] === 'ЗД/1', JSON.stringify(((h.w.grRows['st-1'] || {}).letters || []).slice(0, 6)));
    const xr = h.w.grCalc.rows.filter(x => x.staff.id === 'st-1')[0];
    ok('официален: обикновената смяна по договора (П за Зима 2), вътрешно 10,5', !!xr && xr.before[4] === h.w.GrafikEngine.ordinaryCode(h.w.GrafikEngine.prepare(h.w.grData.setup), 8, 2, '2027-01-05') && !!xr.before[4] && xr.intHours === 10.5 && !xr.warnings.some(w => w.type === 'unknown'), xr && JSON.stringify([xr.before[4], xr.intHours]));
    h.w.grDropOpen(0, 4); await ticks(1);
    const opts = Array.from(h.doc.querySelectorAll('#gr-drop-sel option')).map(o => o.value);
    ok('16.12: ▾ списъкът — и ЗД/1, и ЗД', opts.indexOf('ЗД/1') >= 0 && opts.indexOf('ЗД') >= 0, opts.join());
    h.w.grDrop = false;
    ok('16.12: „Промени“ в Зима 2 — ЗД/1 и в „Реално“', h.w.grChActuals().some(z => z[0] === 'ЗД/1'));
    h.w.grChSnapRows = () => [{ staff_id: 'st-1', hours_per_day: 8, codes: [] }];
    ok('16.12: grChLetterOk(ЗД/1) в неделя 03.01 и в делник 05.01 — да', h.w.grChLetterOk('st-1', 3, 'ЗД/1') === true && h.w.grChLetterOk('st-1', 5, 'ЗД/1') === true);
    ok('grChLetterOk(ЗД) в неделя — да', h.w.grChLetterOk('st-1', 3, 'ЗД') === true);
    ok('клетката: „ЗД/10“ не става „ЗД/1“ (махането на края „0“ — само без „/“)', h.w.grNormalize('зд/10') === null && h.w.grNormalizeLast === 'ЗД/10');
    // „Пренеси ритъма“: декември (Зима 1) с ЗД/1 → януари (Зима 2): 16.12.2026 — пренасят се и двете.
    h.w.grRows['st-1'] = { letters: [], locked: {} };
    h.w.grData.prev_rows = [{ staff_id: 'st-1', letters: new Array(31).fill('ЗД/1') }, { staff_id: 'st-2', letters: new Array(31).fill('ЗД') }];
    h.w.grCopyRhythm(); await ticks(2);
    const r1 = (h.w.grRows['st-1'] || {}).letters || [], r2 = (h.w.grRows['st-2'] || {}).letters || [];
    ok('16.12: пренасяне: ЗД/1 — да, ЗД — да', r1.filter(Boolean).length > 0 && r1.filter(Boolean).every(x => x === 'ЗД/1') && r2.filter(Boolean).length > 0 && r2.filter(Boolean).every(x => x === 'ЗД'), JSON.stringify([r1.slice(0, 5), r2.slice(0, 5)]));
    h.w.grRows['st-1'] = { letters: [], locked: {} }; h.w.grRows['st-2'] = { letters: [], locked: {} };
    const n1 = saves(h).length;
    await typeAt(h, 0, 4, 'ЗД');
    ok('ЗД в Зима 2 — приема се', saves(h).length > n1 && h.w.grRows['st-1'].letters[4] === 'ЗД');
  }

  report();
})();
