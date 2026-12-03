/* Работен график, т.1 (Станислава, 03.12.2026) — длъжностите стават общ списък в базата
   (grafik_positions + изключение по магазин), поддържан от admin. Проверява екрана:
   „Позиция в графика“ в „👥 Персонал“ (списъкът на магазина, без скритите; заварената длъжност
   остава избрана), дневните сборове „по позиция“ (Управител → Ръководител, Мотокарист → Склад;
   Хигиенист — свой ред; редът — по списъка), без списъка (стар grafik-api / преди миграцията) —
   досегашните 7, и картата „🧑‍💼 Длъжности“ в Администрация (таблица, ➕, запис, скриване за обект).
   grafik-api е фалшив сървър в паметта; правилата на сървъра — в handler.test.ts („Г …“).
   node tests/grafik-positions.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, ticks, realClick } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));
const SETUP11 = ET.setups['2026-11'];

const MGR = { id: 'u-mgr', email: 'mgr.k@temax.bg', display_name: 'Управител Кърджали', role: 'manager', store_name: 'Кърджали' };
const ADM = { id: 'u-adm', email: 'ten.tenev@temax.bg', display_name: 'Тенчо', role: 'admin', store_name: 'Централен офис' };

const POS = [
  { id: 'p1', name: 'Продавач', sort_order: 10, daily_group: null, hidden: false },
  { id: 'p2', name: 'Ръководител', sort_order: 20, daily_group: null, hidden: false },
  { id: 'p3', name: 'Склад', sort_order: 30, daily_group: null, hidden: false },
  { id: 'p5', name: 'Каса', sort_order: 50, daily_group: null, hidden: false },
  { id: 'p8', name: 'Управител', sort_order: 80, daily_group: 'Ръководител', hidden: false },
  { id: 'p11', name: 'Мотокарист', sort_order: 110, daily_group: 'Склад', hidden: false },
  { id: 'p13', name: 'Хигиенист', sort_order: 130, daily_group: null, hidden: false },
  { id: 'p14', name: 'Специалист техническа поддръжка', sort_order: 140, daily_group: null, hidden: true },
  { id: 'p9', name: 'Стара', sort_order: 900, daily_group: null, hidden: true, inactive: true }
];
const setupWith = positions => Object.assign({}, SETUP11, { missing: [], extra_days: [], day_codes: [], sectors: [],
  company: { name: 'ТЕМАКС ТЦД 3 ЕООД', eik: '207322431', addr: 'Варна' }, store: { blank_name: 'Темакс – Кърджали' }, approver: 'Теодор Тенев' },
  positions === undefined ? {} : { positions: positions });

const STAFF = () => [
  { id: 'st-1', store_name: 'Кърджали', short_name: 'ИВАН', full_name: 'Иван Иванов', hours_per_day: 8, sort_order: 10, left_on: null, position: 'Управител' },
  { id: 'st-2', store_name: 'Кърджали', short_name: 'МАРИЯ', full_name: 'Мария Петрова', hours_per_day: 8, sort_order: 20, left_on: null, position: 'Мотокарист' },
  { id: 'st-3', store_name: 'Кърджали', short_name: 'ПЕТЪР', full_name: 'Петър Петров', hours_per_day: 8, sort_order: 30, left_on: null, position: 'Хигиенист' },
  { id: 'st-4', store_name: 'Кърджали', short_name: 'ГЕРГАНА', full_name: 'Гергана Ганева', hours_per_day: 8, sort_order: 40, left_on: null, position: 'Ръководител' },
  { id: 'st-5', store_name: 'Кърджали', short_name: 'ДИМО', full_name: 'Димо Димов', hours_per_day: 8, sort_order: 50, left_on: null, position: 'Стара' }
];

function env(user, opt) {
  opt = opt || {};
  const S = { calls: [], staff: STAFF(), seq: 0,
    list: [
      { id: 'p1', name: 'Продавач', sort_order: 10, daily_group_id: null, active: true },
      { id: 'p2', name: 'Ръководител', sort_order: 20, daily_group_id: null, active: true },
      { id: 'p8', name: 'Управител', sort_order: 80, daily_group_id: 'p2', active: true },
      { id: 'p9', name: 'Стара', sort_order: 900, daily_group_id: null, active: false }
    ],
    overrides: [{ position_id: 'p8', store_name: 'Шумен', hidden: true }] };
  const letters = {};
  S.staff.forEach(s => { letters[s.id] = new Array(30).fill('П'); });
  const setup = setupWith(opt.positions);
  const kind = user.role === 'admin' ? 'admin' : 'manager';
  S.handle = (u, b) => {
    S.calls.push(JSON.parse(JSON.stringify(b)));
    const deny = { status: 403, body: { ok: false, reason: 'forbidden', message: 'Само admin.' } };
    switch (b.action) {
      case 'me': return { status: 200, body: { ok: true, kind, can_admin: kind === 'admin', name: u.display_name, email: u.email, unlocked: true, stores: [{ name: 'Кърджали', can_edit: true, in_scope: true }] } };
      case 'load_month': return { status: 200, body: { ok: true, store: b.store, month: b.month + '-01', can_edit: true, can_reopen: false, status: 'draft', month_row: null,
        staff: S.staff.slice(), rows: S.staff.map(s => ({ staff_id: s.id, letters: letters[s.id].slice(), locked: {} })), prev_rows: [], setup } };
      case 'staff_save': {
        const x = S.staff.filter(s => s.id === b.id)[0];
        Object.assign(x, b.fields);
        return { status: 200, body: { ok: true, staff: x } };
      }
      case 'access_list': return kind !== 'admin' ? deny : { status: 200, body: { ok: true, rows: [] } };
      case 'admin_get': return kind !== 'admin' ? deny : { status: 200, body: { ok: true, companies: [], grafik_store_company: [], grafik_company_terms: [], grafik_extra_days: [], grafik_letter_map: [], vtrs: [], stores: ['Кърджали', 'Шумен'] } };
      case 'common_sector_list': return kind !== 'admin' ? deny : { status: 200, body: { ok: true, sectors: [], counts: {}, overrides: [] } };
      case 'position_list':
        if (kind !== 'admin') return deny;
        if (opt.missing) return { status: 200, body: { ok: true, positions: [], counts: {}, overrides: [], stores: [], missing: true } };
        return { status: 200, body: { ok: true, positions: S.list.slice(), counts: { 'Управител': { 'Кърджали': 1 }, 'Стара': { 'Кърджали': 1 } }, overrides: S.overrides.slice(), stores: ['Кърджали', 'Шумен'], missing: false } };
      case 'position_save': {
        if (kind !== 'admin') return deny;
        let x = b.id ? S.list.filter(p => p.id === b.id)[0] : null;
        if (!x) { x = { id: 'pn' + (++S.seq), name: b.name, sort_order: b.sort_order, daily_group_id: b.daily_group_id || null, active: true }; S.list.push(x); }
        else ['name', 'sort_order', 'daily_group_id', 'active'].forEach(k => { if (b[k] !== undefined) x[k] = b[k]; });
        return { status: 200, body: { ok: true, position: x } };
      }
      case 'position_store': {
        if (kind !== 'admin') return deny;
        let o = S.overrides.filter(z => z.position_id === b.position_id && z.store_name === b.store)[0];
        if (!o) { o = { position_id: b.position_id, store_name: b.store, hidden: false }; S.overrides.push(o); }
        o.hidden = b.hidden;
        return { status: 200, body: { ok: true, override: o } };
      }
    }
    return { status: 400, body: { ok: false, message: 'Непознато действие: ' + b.action } };
  };
  const modules = user.role === 'admin' ? ['grafik-engine.js', 'grafik.js', 'admin.js'] : ['grafik-engine.js', 'grafik.js'];
  const h = boot({ modules, user, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  h.w.localStorage.setItem('gr-grid-group', 'flat');
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') >= 0) {
      const r = S.handle(user, JSON.parse(init.body));
      return Promise.resolve({ ok: r.status < 400, status: r.status, json: () => Promise.resolve(r.body) });
    }
    return orig.apply(this, arguments);
  };
  h.w.grMonth = '2026-11';
  h.S = S;
  return h;
}
async function load(h) { await guard('loadGrafik() не хвърля', () => h.w.loadGrafik()); await ticks(6); }
const opts = (h, id) => Array.from(h.doc.querySelectorAll('#' + id + ' option')).map(o => o.value).filter(Boolean);
const sel = (h, id) => (h.doc.getElementById(id) || {}).value;

(async () => {
  section('1. „👥 Персонал“: падащото меню — списъкът на магазина');
  {
    const h = env(MGR, { positions: POS });
    await load(h);
    h.w.grStaffOpen('st-1'); await ticks(2);
    const o1 = opts(h, 'gr-sf-pos');
    ok('новите длъжности — в менюто (Управител, Мотокарист, Хигиенист)', ['Управител', 'Мотокарист', 'Хигиенист'].every(n => o1.indexOf(n) >= 0), o1.join());
    ok('скритата за магазина (Специалист…) и изключената (Стара) — не', o1.indexOf('Специалист техническа поддръжка') < 0 && o1.indexOf('Стара') < 0, o1.join());
    ok('редът — по списъка', o1.join() === 'Продавач,Ръководител,Склад,Каса,Управител,Мотокарист,Хигиенист', o1.join());
    ok('сегашната длъжност — избрана', sel(h, 'gr-sf-pos') === 'Управител');
    h.w.closeModal && h.w.closeModal('gr-staff-modal');
    h.w.grStaffOpen('st-5'); await ticks(2);
    const o5 = opts(h, 'gr-sf-pos');
    ok('заварена изключена длъжност (Стара) — остава в менюто и избрана, само за този човек', o5.indexOf('Стара') >= 0 && sel(h, 'gr-sf-pos') === 'Стара', o5.join());
    ok('grPositions() без човек — без „Стара“', h.w.grPositions('').indexOf('Стара') < 0);
  }

  section('2. Дневни сборове „по позиция“: групите и редът');
  {
    const h = env(MGR, { positions: POS });
    await load(h);
    const t = h.w.grDaily();
    ok('Управител се брои в Ръководител (2 души на 2.11)', t.pos['Ръководител'] && t.pos['Ръководител'][1] === 2, JSON.stringify(t.pos['Ръководител'] && t.pos['Ръководител'].slice(0, 3)));
    ok('Мотокарист се брои в Склад', t.pos['Склад'] && t.pos['Склад'][1] === 1 && !t.pos['Мотокарист']);
    ok('Хигиенист — свой ред', t.pos['Хигиенист'] && t.pos['Хигиенист'][1] === 1);
    ok('без редове „Управител“ / „Мотокарист“', !t.pos['Управител'] && !t.pos['Мотокарист']);
    ok('редът — по списъка (групите първо), непознатата (Стара) — накрая', t.posOrder.join() === 'Ръководител,Склад,Хигиенист,Стара', t.posOrder.join());
    h.w.grToggleMore(); await ticks(2);
    ok('▸ още → редовете под графика — gr-daily-p-Ръководител / Склад / Хигиенист', !!h.doc.getElementById('gr-daily-p-Ръководител') && !!h.doc.getElementById('gr-daily-p-Хигиенист') && !h.doc.getElementById('gr-daily-p-Управител'));
  }

  section('3. Без списъка (стар grafik-api / преди миграцията) — досегашните 7');
  {
    const h = env(MGR, {});
    await load(h);
    h.w.grStaffOpen('st-4'); await ticks(2);
    const o = opts(h, 'gr-sf-pos');
    ok('менюто — 7-те от GR_POSITIONS', o.join() === h.w.GR_POSITIONS.join(), o.join());
    ok('заварената „Управител“ (извън 7-те) — пак се вижда', (h.w.grStaffOpen('st-1'), opts(h, 'gr-sf-pos').indexOf('Управител') >= 0));
    const t = h.w.grDaily();
    ok('сборовете — по името, без групи (Управител — свой ред)', !!t.pos['Управител'] && t.pos['Ръководител'][1] === 1);
  }

  section('4. Администрация → „📆 График“ → „🧑‍💼 Длъжности“');
  {
    const a = env(ADM, {});
    await a.w.grAdminLoad(); await ticks(6);
    const rows = Array.from(a.doc.querySelectorAll('#gr-adm-positions tbody tr'));
    ok('таблицата — 4 реда от position_list', rows.length === 4, String(rows.length));
    const upr = a.doc.getElementById('gr-adm-pos-p8');
    ok('Управител: „→ Ръководител“, 1 човек, скрита в Шумен', !!upr && /→ Ръководител/.test(upr.textContent) && upr.cells[3].textContent === '1' && /Шумен/.test(upr.cells[4].textContent), upr && upr.textContent);
    ok('изключената — „(изключена)“', /\(изключена\)/.test(a.doc.getElementById('gr-adm-pos-p9').textContent));
    realClick(a.w, a.doc.getElementById('gr-adm-pos-add')); await ticks(2);
    ok('➕ → празна форма, редът = най-големия + 10', !!a.doc.getElementById('gr-adm-pos-modal') && sel(a, 'gr-adm-pos-ord') === '910');
    const grpOpts = opts(a, 'gr-adm-pos-grp');
    ok('„В дневните сборове“ — само активни без своя група (без Управител, без Стара)', grpOpts.join() === 'p1,p2', grpOpts.join());
    a.doc.getElementById('gr-adm-pos-name').value = '  Гл.   касиер ';
    a.doc.getElementById('gr-adm-pos-ord').value = '120';
    a.doc.getElementById('gr-adm-pos-grp').value = 'p1';
    realClick(a.w, a.doc.getElementById('gr-adm-pos-save')); await ticks(8);
    const sv = a.S.calls.filter(c => c.action === 'position_save').slice(-1)[0];
    ok('запис: име без излишни интервали, ред, група', !!sv && sv.name === 'Гл. касиер' && sv.sort_order === 120 && sv.daily_group_id === 'p1' && sv.id === undefined, JSON.stringify(sv));
    ok('след записа — новият ред в таблицата', Array.from(a.doc.querySelectorAll('#gr-adm-positions tbody tr')).some(r => /Гл\. касиер/.test(r.textContent)));
    // Редакция: само променените полета.
    a.w.grAdmPositionEdit('p8'); await ticks(2);
    a.doc.getElementById('gr-adm-pos-ord').value = '85';
    realClick(a.w, a.doc.getElementById('gr-adm-pos-save')); await ticks(8);
    const sv2 = a.S.calls.filter(c => c.action === 'position_save').slice(-1)[0];
    ok('редакция → само sort_order (името не минава през „някой я има“)', !!sv2 && Object.keys(sv2).filter(k => k !== 'session').sort().join() === 'action,id,sort_order' && sv2.id === 'p8' && sv2.sort_order === 85, JSON.stringify(sv2));
    // Без промяна — без заявка.
    const n0 = a.S.calls.filter(c => c.action === 'position_save').length;
    a.w.grAdmPositionEdit('p8'); await ticks(2);
    realClick(a.w, a.doc.getElementById('gr-adm-pos-save')); await ticks(4);
    ok('без промяна — без заявка, прозорецът се затваря', a.S.calls.filter(c => c.action === 'position_save').length === n0 && !a.doc.querySelector('#gr-adm-pos-modal.open'));
    // Скриване за обект и връщане.
    a.w.grAdmPositionEdit('p1'); await ticks(2);
    a.doc.getElementById('gr-adm-pos-store').value = 'Шумен';
    realClick(a.w, a.doc.getElementById('gr-adm-pos-hide')); await ticks(10);
    const ps = a.S.calls.filter(c => c.action === 'position_store').slice(-1)[0];
    ok('✕ Скрий → position_store {Шумен, hidden:true}', !!ps && ps.position_id === 'p1' && ps.store === 'Шумен' && ps.hidden === true, JSON.stringify(ps));
    ok('прозорецът се отваря наново с „Шумен ↺“', /Шумен/.test((a.doc.getElementById('gr-adm-pos-hidden') || {}).textContent || '') && !!a.doc.querySelector('.gr-adm-pos-unhide'));
    realClick(a.w, a.doc.querySelector('.gr-adm-pos-unhide')); await ticks(10);
    const ps2 = a.S.calls.filter(c => c.action === 'position_store').slice(-1)[0];
    ok('↺ → hidden:false', !!ps2 && ps2.hidden === false && ps2.store === 'Шумен');
    ok('одит етикетите — grafik_position_*', ['grafik_position_create', 'grafik_position_update', 'grafik_position_store'].every(k => /длъжност/.test(a.w.eval('GR_AUDIT_LABEL')[k] || '')));
  }

  section('5. Администрация — преди миграцията (missing)');
  {
    const a = env(ADM, { missing: true });
    await a.w.grAdminLoad(); await ticks(6);
    ok('„Списъкът още не е в базата …“, без таблица', !!a.doc.getElementById('gr-adm-pos-missing') && !a.doc.getElementById('gr-adm-positions'));
    ok('останалата карта е там (ролите)', !!a.doc.getElementById('gr-adm-access'));
  }

  report();
})();
