/* Работен график — период на отсъствие (решение на Тенчо 17.12.2026, по сигнал от Станислава;
   сесия grafik-otsastvia-period). grafik.js + grafik-engine.js в реда от index.html, фалшив grafik-api
   (changes_list / changes_period_save / changes_period_delete / daily_get / daily_save — формата от handler.ts;
   правилата на сървъра — в supabase/functions/grafik-api/handler.test.ts, раздел „период“).
   Тук: „➕ Период“ (модал, проверки, реален клик), „📅“ на реда — удължаване / съкращаване / „🗑 Махни
   периода“, баджът в списъка, клетката в работния и официалния изглед (реалната буква, лилаво, планът в
   подсказката), печатът „Промени за подпис“ (един ред за периода), „✅ Днес“ (денят идва попълнен).
   node tests/grafik-period.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, btn, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));
const SETUP11 = ET.setups['2026-11'];
const E = require(path.join(ROOT, 'grafik-engine.js'));

const MGR = { id: 'u-mgr', email: 'mgr.k@temax.bg', display_name: 'Управител Кърджали', role: 'manager', store_name: 'Кърджали' };
const CROSS = 'Периодът е до 30.11. За декември: ако графикът е чернова — пиши О/Б направо в него; ако е подаден — въведи периода в декември.';
const M11 = E.monthInfo('2026-11', []);
// Делниците на ноември 2026 — П (без празници); 1.11 е неделя, 2.11 — понеделник.
const WORK = Array.from({ length: M11.days }, (_, i) => M11.dow[i] <= 5 && !M11.holiday[i] ? 'П' : '');

function makeServer(opt) {
  opt = opt || {};
  const S = {
    calls: [], seq: 0, changes: (opt.changes || []).map(c => Object.assign({}, c)),
    staff: [
      { id: 'st-1', store_name: 'Кърджали', short_name: 'ИВАН', full_name: 'Иван Петров', sector_id: null, hours_per_day: 8, sort_order: 10, hired_on: null, left_on: null },
      { id: 'st-3', store_name: 'Кърджали', short_name: 'МАРИЯ', full_name: 'Мария Димитрова', sector_id: null, hours_per_day: 8, sort_order: 20, hired_on: null, left_on: null }
    ]
  };
  const mo = { id: 'm-1', store_name: 'Кърджали', month: '2026-11-01', status: 'submitted', submitted_by_name: 'Управител', submitted_at: '2026-10-28T10:00:00Z',
    snapshot: { rows: S.staff.map(s => ({ staff_id: s.id, full_name: s.full_name, short_name: s.short_name, hours_per_day: 8, codes: WORK.map((L, i) => L && !(s.id === 'st-1' && opt.offDay === i + 1) ? 'Д1/З' : '') })),
      header: { company_name: 'ТЕМАКС ТЦД 3 ЕООД', company_eik: '207322431', company_addr: 'Варна', store_blank_name: 'Темакс – Кърджали', approver: 'Теодор Тенев' } } };
  const rows = S.staff.map(s => ({ month_id: 'm-1', staff_id: s.id, letters: WORK.slice(), locked: {} }));
  S.handle = (u, b) => {
    S.calls.push(JSON.parse(JSON.stringify(b)));
    switch (b.action) {
      case 'me': return { status: 200, body: { ok: true, kind: 'manager', can_admin: false, name: u.display_name, email: u.email, unlocked: true, stores: [{ name: 'Кърджали', can_edit: true, in_scope: true }] } };
      case 'load_month':
        return { status: 200, body: { ok: true, store: b.store, month: b.month + '-01', can_edit: false, can_reopen: false, status: mo.status, month_row: mo,
          staff: S.staff.slice(), rows: JSON.parse(JSON.stringify(rows)), prev_rows: [],
          setup: Object.assign({}, SETUP11, { missing: [], extra_days: [], company: { name: 'ТЕМАКС ТЦД 3 ЕООД', eik: '207322431', addr: 'Варна' }, store: { blank_name: 'Темакс – Кърджали' }, approver: 'Теодор Тенев', season_label: 'Зима 1', sectors: [] }) } };
      case 'changes_list': return { status: 200, body: { ok: true, rows: JSON.parse(JSON.stringify(S.changes)), names: { 'mgr.k@temax.bg': 'Управител Кърджали' }, trip_stores: [] } };
      case 'changes_period_save': {
        if (b.to.slice(0, 7) !== '2026-11' || b.from.slice(0, 7) !== '2026-11') return { status: 409, body: { ok: false, reason: 'cross_month', message: CROSS } };
        const pid = b.period_id || 'per-' + (++S.seq), from = +b.from.slice(8), to = +b.to.slice(8), want = {}, skipped = [];
        for (let d = from; d <= to; d++) { if (WORK[d - 1]) want[d] = 1; else skipped.push({ staff_id: b.staff_id, date: '2026-11-' + String(d).padStart(2, '0'), why: 'почивка по график' }); }
        const before = S.changes.length;
        S.changes = S.changes.filter(c => c.period_id !== pid || want[c.day]);
        const deleted = before - S.changes.length;
        Object.keys(want).forEach(k => {
          const d = +k, cur = S.changes.filter(c => c.staff_id === b.staff_id && c.day === d)[0];
          if (cur) Object.assign(cur, { reason: b.reason, period_id: pid });
          else S.changes.push({ id: 'ch-' + (++S.seq), month_id: 'm-1', staff_id: b.staff_id, day: d, planned_letter: 'П', planned_code: 'Д1/З', actual: b.actual, reason: b.reason, trip_store: null, source: 'manual',
            period_id: pid, trz_done: false, created_by: 'mgr.k@temax.bg', created_at: '2026-11-02T08:00:00Z' });
        });
        return { status: 200, body: { ok: true, period_id: pid, days: Object.keys(want).length, written: Object.keys(want).length, deleted, skipped } };
      }
      case 'changes_save': {
        const c = { id: 'ch-' + (++S.seq), month_id: 'm-1', staff_id: b.staff_id, day: b.day, planned_letter: 'П', planned_code: 'Д1/З', actual: b.actual, reason: b.reason, trip_store: null, source: 'manual', period_id: null, trz_done: false, created_by: 'mgr.k@temax.bg' };
        S.changes.push(c);
        return { status: 200, body: { ok: true, row: c } };
      }
      case 'changes_period_delete': {
        const n = S.changes.length;
        S.changes = S.changes.filter(c => c.period_id !== b.period_id);
        return { status: 200, body: { ok: true, deleted: n - S.changes.length } };
      }
      case 'daily_get': case 'daily_save': {
        const ch = S.changes.filter(c => c.staff_id === 'st-1' && c.day === 3)[0] || null;
        return { status: 200, body: { ok: true, store: 'Кърджали', month: '2026-11-01', date: '2026-11-03', today: '2026-11-03', status: 'submitted', filed: true,
          min_date: '2026-11-01', max_date: '2026-11-03', window_from: '2026-11-01', back_days: 2, daily: null, missing: [], can_mark: true, needs_reason: false, late: false, can_resolve: true, trip_stores: [],
          people: [
            { staff_id: 'st-1', name: 'Иван Петров', short_name: 'ИВАН', contract_title: null, position: null, sector: 'Без сектор', sector_order: 100000, hpd: 8, planned_letter: 'П', planned_code: 'Д1/З', planned_legend: null, on_shift: true, change: ch, mark: null },
            { staff_id: 'st-3', name: 'Мария Димитрова', short_name: 'МАРИЯ', contract_title: null, position: null, sector: 'Без сектор', sector_order: 100000, hpd: 8, planned_letter: 'П', planned_code: 'Д1/З', planned_legend: null, on_shift: true, change: null, mark: null }
          ] } };
      }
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
  h.w.localStorage.setItem('gr-official', '0');
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') >= 0) {
      const r = S.handle(MGR, JSON.parse(init.body));
      return Promise.resolve({ ok: r.status < 400, status: r.status, json: () => Promise.resolve(r.body) });
    }
    return orig.apply(this, arguments);
  };
  h.w.matchMedia = q => ({ matches: !!opt.mobile && /max-width:\s*767px/.test(q) });
  h.w.grMonth = '2026-11';
  h.w.grChInWin = opt.win || (() => true);
  h.S = S;
  return h;
}
const calls = (h, a) => h.S.calls.filter(c => c.action === a);
const isOpen = (h, id) => { const e = h.doc.getElementById(id); return !!e && e.classList.contains('open'); };
const mod = h => h.doc.getElementById('mod-grafik');
const lastToast = h => (h.calls.toast || []).slice(-1)[0] || '';
const setVal = (h, id, val) => { h.doc.getElementById(id).value = val; };
const cell = (h, sid, day) => { const tr = h.doc.getElementById('gr-row-' + sid); return tr ? tr.querySelectorAll('td.gr-c')[day - 1] : null; };
async function load(h) { await guard('loadGrafik() не хвърля', () => h.w.loadGrafik()); await ticks(6); }
async function view(h, v) { h.w.grSetView(v); await ticks(6); }
async function clickAndWait(h, el, label) { realClick(h.w, el, label); await ticks(8); }
async function newPeriod(h, f) {
  await clickAndWait(h, h.doc.getElementById('gr-per-add'), '➕ Период');
  setVal(h, 'gr-per-staff', f.staff || 'st-1'); setVal(h, 'gr-per-actual', f.actual || 'Б');
  setVal(h, 'gr-per-from', f.from); setVal(h, 'gr-per-to', f.to); setVal(h, 'gr-per-reason', f.reason === undefined ? 'БЛ № Е123' : f.reason);
  await clickAndWait(h, h.doc.getElementById('gr-per-save'), 'Запиши');
}

(async () => {
  section('1. „➕ Период“: модалът, проверките в браузъра, записът с реален клик');
  {
    const h = env();
    await load(h);
    await view(h, 'changes');
    const add = h.doc.getElementById('gr-per-add');
    ok('бутонът „➕ Период“ е в „✎ Промени“', !!add && /Период/.test(add.textContent));
    await clickAndWait(h, add, '➕ Период');
    ok('модалът е отворен', isOpen(h, 'gr-per-modal'));
    const kinds = Array.from(h.doc.querySelectorAll('#gr-per-actual option')).map(o => o.value).filter(Boolean);
    ok('видовете — само отсъствията (Б, О, Н, Д, А, С, Майч), без почивка и смени', JSON.stringify(kinds.slice().sort()) === JSON.stringify(['А', 'Б', 'Д', 'Майч', 'Н', 'О', 'С'].sort()), kinds.join());
    ok('датите — в рамките на месеца (min / max)', h.doc.getElementById('gr-per-from').getAttribute('min') === '2026-11-01' && h.doc.getElementById('gr-per-to').getAttribute('max') === '2026-11-30');
    setVal(h, 'gr-per-actual', 'Б'); setVal(h, 'gr-per-from', '2026-11-02'); setVal(h, 'gr-per-to', '2026-11-06'); setVal(h, 'gr-per-reason', '   ');
    await clickAndWait(h, h.doc.getElementById('gr-per-save'), 'Запиши без основание');
    ok('празно основание — отказ в браузъра, без заявка', calls(h, 'changes_period_save').length === 0 && /Основанието/.test(lastToast(h)), lastToast(h));
    setVal(h, 'gr-per-reason', 'БЛ № Е123'); setVal(h, 'gr-per-to', '2026-11-01');
    await clickAndWait(h, h.doc.getElementById('gr-per-save'), 'до < от');
    ok('„до“ преди „от“ — отказ, без заявка', calls(h, 'changes_period_save').length === 0 && /преди/.test(lastToast(h)), lastToast(h));
    setVal(h, 'gr-per-from', '2026-11-01'); setVal(h, 'gr-per-to', '2026-11-08');
    await clickAndWait(h, h.doc.getElementById('gr-per-save'), 'Запиши');
    const c = calls(h, 'changes_period_save')[0];
    ok('ЕДНА заявка с целия период', calls(h, 'changes_period_save').length === 1 && c.staff_id === 'st-1' && c.actual === 'Б' && c.from === '2026-11-01' && c.to === '2026-11-08' && c.reason === 'БЛ № Е123' && !('period_id' in c), JSON.stringify(c));
    ok('модалът е затворен, тостът казва дните и прескочените', !isOpen(h, 'gr-per-modal') && /5 раб\. дни/.test(lastToast(h)) && /прескочени 3/.test(lastToast(h)), lastToast(h));
    ok('след записа — changes_list пак', calls(h, 'changes_list').length >= 2);
    const tr = h.doc.querySelectorAll('#gr-ch-tbl tbody tr');
    ok('списъкът — 5 реда (ден по ден, за ТРЗ)', tr.length === 5, tr.length);
    const badge = h.doc.querySelector('#gr-ch-tbl .gr-ch-per');
    ok('баджът „📅 02.11–06.11 (5 раб. дни)“', !!badge && badge.textContent.indexOf('02.11–06.11 (5 раб. дни)') >= 0, badge && badge.textContent);
    ok('на реда от периода — „📅“, без ✕ за единичния ден', !!h.doc.querySelector('#gr-ch-tbl .gr-ch-per-btn') && !btn(tr[0], '✕'));
  }

  section('2. „📅“ на реда: удължаване, съкращаване, „🗑 Махни периода“');
  {
    const h = env();
    await load(h);
    await view(h, 'changes');
    await newPeriod(h, { from: '2026-11-02', to: '2026-11-06' });
    await clickAndWait(h, h.doc.querySelector('#gr-ch-tbl .gr-ch-per-btn'), '📅');
    ok('модалът е с данните на периода', isOpen(h, 'gr-per-modal') && h.doc.getElementById('gr-per-from').value === '2026-11-02' && h.doc.getElementById('gr-per-to').value === '2026-11-06' &&
      h.doc.getElementById('gr-per-reason').value === 'БЛ № Е123');
    ok('служителят и видът не се сменят (disabled)', h.doc.getElementById('gr-per-staff').disabled && h.doc.getElementById('gr-per-actual').disabled);
    setVal(h, 'gr-per-to', '2026-11-13'); setVal(h, 'gr-per-reason', 'БЛ № Е123 + продължение Е124');
    await clickAndWait(h, h.doc.getElementById('gr-per-save'), 'Запиши (удължи)');
    const u = calls(h, 'changes_period_save').slice(-1)[0];
    ok('удължаването — със същия period_id, като цяло', u.period_id === 'per-1' && u.to === '2026-11-13', JSON.stringify(u));
    ok('списъкът — 10 реда, баджът 02.11–13.11', h.doc.querySelectorAll('#gr-ch-tbl tbody tr').length === 10 && /02\.11–13\.11 \(10 раб\. дни\)/.test(h.doc.querySelector('.gr-ch-per').textContent));
    await clickAndWait(h, h.doc.querySelector('#gr-ch-tbl .gr-ch-per-btn'), '📅');
    setVal(h, 'gr-per-to', '2026-11-04');
    await clickAndWait(h, h.doc.getElementById('gr-per-save'), 'Запиши (съкрати)');
    ok('съкратен — 3 реда', h.doc.querySelectorAll('#gr-ch-tbl tbody tr').length === 3 && /обновен/.test(lastToast(h)), lastToast(h));
    await clickAndWait(h, h.doc.querySelector('#gr-ch-tbl .gr-ch-per-btn'), '📅');
    await clickAndWait(h, h.doc.getElementById('gr-per-del'), '🗑 Махни периода');
    const d = calls(h, 'changes_period_delete')[0];
    ok('„🗑 Махни периода“ — една заявка за целия', !!d && d.period_id === 'per-1' && /махнат/.test(lastToast(h)));
    ok('списъкът е празен', !!h.doc.getElementById('gr-ch-empty'));
  }

  section('3. Отказ от сървъра (период през два месеца) — текстът от решението, модалът остава');
  {
    const h = env();
    await load(h);
    await view(h, 'changes');
    await newPeriod(h, { from: '2026-11-27', to: '2026-12-03' });
    ok('тостът носи текста на Тенчо', lastToast(h).indexOf(CROSS) >= 0, lastToast(h));
    ok('модалът остава отворен (поправка без ново попълване)', isOpen(h, 'gr-per-modal'));
    ok('нищо в списъка', !!h.doc.getElementById('gr-ch-empty'));
  }

  section('4. Отказ при изтриване (confirm „не“) — без заявка');
  {
    const h = env({ confirm: false });
    await load(h);
    await view(h, 'changes');
    await newPeriod(h, { from: '2026-11-02', to: '2026-11-03' });
    await clickAndWait(h, h.doc.querySelector('#gr-ch-tbl .gr-ch-per-btn'), '📅');
    await clickAndWait(h, h.doc.getElementById('gr-per-del'), '🗑');
    ok('confirm „не“ — нищо', calls(h, 'changes_period_delete').length === 0);
  }

  const PER = (day, extra) => Object.assign({ id: 'ch-' + day, month_id: 'm-1', staff_id: 'st-1', day, planned_letter: 'П', planned_code: 'Д1/З', actual: 'Б', reason: 'БЛ 77', trip_store: null, source: 'manual', period_id: 'per-x', trz_done: false, created_by: 'mgr.k@temax.bg' }, extra || {});
  const BASE = [PER(2), PER(3), PER(4), { id: 'ch-ld', month_id: 'm-1', staff_id: 'st-3', day: 5, planned_letter: 'П', planned_code: 'Д1/З', actual: 'ЛД', reason: 'размяна', trip_store: null, source: 'manual', period_id: null, trz_done: false, created_by: 'mgr.k@temax.bg' },
    { id: 'ch-no', month_id: 'm-1', staff_id: 'st-3', day: 9, planned_letter: 'П', planned_code: 'Д1/З', actual: 'Н', reason: 'молба', trip_store: null, source: 'manual', period_id: null, trz_done: false, created_by: 'mgr.k@temax.bg' }];

  section('5. Клетката: реалната буква с лилаво; планът — в подсказката; работният и официалният изглед');
  {
    const h = env({ changes: BASE });
    await load(h);
    await view(h, 'grid');
    const c2 = cell(h, 'st-1', 2), fill = h.w.GR_CH_ABS_FILL;
    ok('работен: 02.11 — „Б“ (не планираното „П“)', c2 && c2.textContent.trim() === 'Б', c2 && c2.textContent);
    ok('лилавият фон на отсъствието', c2.getAttribute('style').indexOf('background:' + fill) >= 0, c2.getAttribute('style'));
    ok('подсказката: по план П → Б (основание) · период', /по план: П → Б \(БЛ 77\) · период/.test(c2.getAttribute('title')), c2.getAttribute('title'));
    const c5 = cell(h, 'st-1', 5);
    ok('денят след периода — „П“ без цвят на промяна', c5.textContent.trim() === 'П' && c5.getAttribute('style').indexOf(fill) < 0);
    const ld = cell(h, 'st-3', 5);
    ok('смяна от „Промени“ (ЛД) — планираната буква и оранжевото, както досега', ld.textContent.trim() === 'П' && ld.getAttribute('style').indexOf('background:' + h.w.GR_CH_FILL) >= 0, ld.getAttribute('style'));
    const no = cell(h, 'st-3', 9);
    ok('единично „Н“ (не от период) — също реалната буква, като в графика „НО“', no.textContent.trim() === 'НО' && no.getAttribute('style').indexOf(fill) >= 0, no.textContent);
    ok('и без „· период“ в подсказката', !/· период/.test(no.getAttribute('title')));
    h.w.grToggleOfficial(); await ticks(4);
    ok('официален: 02.11 — „Б“, лилаво (не кодът Д1/З)', h.w.grOfficialOn() && cell(h, 'st-1', 2).textContent.trim() === 'Б' && cell(h, 'st-1', 2).getAttribute('style').indexOf(fill) >= 0, cell(h, 'st-1', 2).textContent);
    ok('официален: денят без промяна — кодът', cell(h, 'st-1', 5).textContent.trim() === 'Д1/З', cell(h, 'st-1', 5).textContent);
    ok('одобреният план (снимката) не е пипнат', h.w.grData.month_row.snapshot.rows[0].codes[1] === 'Д1/З' && h.w.grRows['st-1'].letters[1] === 'П');
  }

  section('6. Печат „Промени за подпис“: периодът — един ред; единичните — по ден');
  {
    const h = env({ changes: BASE });
    await load(h);
    await view(h, 'changes');
    await guard('печатът не хвърля', () => h.w.grPrintChanges());
    const tr = Array.from(h.doc.querySelectorAll('#grc-tbl tbody tr'));
    ok('3 реда: период + ЛД + Н', tr.length === 3, tr.length);
    const first = tr[0].querySelectorAll('td');
    ok('периодът: „02.11–04.11 (3 раб. дни)“, Б, основанието', first[1].textContent === '02.11–04.11 (3 раб. дни)' && first[4].textContent === 'Б' && first[5].textContent === 'БЛ 77', first[1].textContent);
    ok('единичната промяна — с деня си', /^05\.11/.test(tr[1].querySelectorAll('td')[1].textContent), tr[1].querySelectorAll('td')[1].textContent);
  }

  section('7. „✅ Днес“: денят от периода идва попълнен; „Запиши“ го праща като отсъствие');
  {
    const h = env({ changes: BASE });
    await load(h);
    await view(h, 'att');
    const r1 = h.doc.getElementById('gr-att-st-1');
    const chip = r1 && r1.querySelector('.gr-att-chip');
    ok('Иван — „✕ Б — болничен“ без отбелязване', !!chip && chip.getAttribute('data-state') === 'absent' && /болничен/.test(chip.textContent), chip && chip.textContent);
    const save = h.doc.getElementById('gr-att-save');
    ok('бутонът — „Запиши — 1 липсва“ (Иван, от периода; не се отбелязва отново)', !!save && /Запиши — 1 липсва/.test(save.textContent) && !save.disabled, save && save.textContent);
    await clickAndWait(h, save, 'запиши');
    const ds = calls(h, 'daily_save')[0];
    const m1 = ds && ds.marks.filter(m => m.staff_id === 'st-1')[0], m3 = ds && ds.marks.filter(m => m.staff_id === 'st-3')[0];
    ok('daily_save: Иван — absent / Б (същото като периода → сървърът не пише)', !!m1 && m1.state === 'absent' && m1.actual === 'Б', JSON.stringify(m1));
    ok('Мария — дошла', !!m3 && m3.state === 'present', JSON.stringify(m3));
  }

  section('6б. Печат: откъснат ден в средата прекъсва групата; „По график“ — различните смени в периода');
  {
    const ch = [PER(2), Object.assign(PER(3), { actual: 'О', period_id: null, reason: 'молба (откъснат)' }), PER(4, { planned_letter: 'ЛД', planned_code: 'Д4/З' }), PER(5),
      PER(6, { reason: 'БЛ 77 (поправен №)' })];
    const h = env({ changes: ch });
    await load(h);
    await view(h, 'changes');
    await guard('печатът не хвърля', () => h.w.grPrintChanges());
    const tds = Array.from(h.doc.querySelectorAll('#grc-tbl tbody tr')).map(tr => Array.from(tr.querySelectorAll('td')).map(td => td.textContent));
    ok('4 реда: 02.11 (период) · 03.11 О · 04–05.11 (период) · 06.11 (друго основание)', tds.length === 4, JSON.stringify(tds.map(t => t[1])));
    ok('групата не покрива откъснатия 03.11', /^02\.11/.test(tds[0][1]) && tds[0][1].indexOf('–') < 0 && /^03\.11/.test(tds[1][1]) && tds[1][4] === 'О' && tds[2][1] === '04.11–05.11 (2 раб. дни)', JSON.stringify(tds.map(t => t[1])));
    ok('„По график“ на групата — и двете смени', tds[2][3] === 'ЛД / Д4/З, П / Д1/З', tds[2][3]);
    ok('денят с друго основание — отделен ред със своето основание', tds[3][5] === 'БЛ 77 (поправен №)', tds[3][5]);
  }

  section('8. Телефон: по човек и по ден — реалната буква от периода, както на компютъра');
  {
    const h = env({ changes: BASE, mobile: true });
    await load(h);
    await view(h, 'grid');
    h.w.grMob.mode = 'person'; h.w.grMob.staff = 'st-1'; h.w.grRender(); await ticks(2);
    const abs = Array.from(h.doc.querySelectorAll('#gr-mob-days .gr-mob-abs'));
    ok('по човек: 3 дни с „Б“ (02–04.11), подсказката — планът', abs.length === 3 && abs.every(b => b.textContent === 'Б') && abs[0].getAttribute('title') === 'по план: П', abs.map(b => b.textContent).join());
    const d2 = h.doc.querySelectorAll('#gr-mob-days .gr-mob-day')[1];
    ok('по човек: 02.11 — лилав фон', d2.getAttribute('style').indexOf(h.w.GR_CH_ABS_FILL) >= 0);
    h.w.grMob.mode = 'day'; h.w.grMob.day = 1; h.w.grRender(); await ticks(2);
    const iv = Array.from(h.doc.querySelectorAll('.gr-mob-person')).filter(p => /ИВАН/.test(p.textContent))[0];
    ok('по ден (02.11): Иван — „Б“, сив (не е на смяна)', !!iv && iv.querySelector('.gr-mob-abs') && iv.querySelector('.gr-mob-abs').textContent === 'Б' && /color:#94a3b8/.test(iv.getAttribute('style')), iv && iv.outerHTML.slice(0, 300));
  }

  // ── Решение на Тенчо 18.12.2026 (1): отсъствие в ден без код в ОФИЦИАЛНИЯ — само в работния. 03.11 при Иван: работен „П“,
  //    в снимката без код (както махнат по правило 2). В клиента — махнатият ден (grCalc.removed), както при истинското правило 2.
  const offRemove = h => { const x = h.w.grCalc.rows.filter(q => q.staff.id === 'st-1')[0]; x.removed = (x.removed || []).concat([3]); x.changed = (x.changed || []).concat([{ day: 3, from: 'Д1/З', to: '' }]); x.codes[2] = ''; h.w.grRender(); };

  section('9. (18.12) Отсъствие в официален почивен ден: работният — „Б“; официалният — почивка');
  {
    const h = env({ changes: BASE, offDay: 3 });
    await load(h);
    await view(h, 'grid');
    offRemove(h); await ticks(2);
    const fill = h.w.GR_CH_ABS_FILL;
    ok('работен: 03.11 — „Б“ (с ✂ — махнат от официалния), лилаво (остава)', cell(h, 'st-1', 3).textContent.trim() === 'Б✂' && cell(h, 'st-1', 3).getAttribute('style').indexOf(fill) >= 0, cell(h, 'st-1', 3).textContent);
    h.w.grToggleOfficial(); await ticks(4); offRemove(h); await ticks(2);   // превключването преизчислява — махнатият ден пак
    const c3 = cell(h, 'st-1', 3), c2 = cell(h, 'st-1', 2);
    ok('официален: 03.11 — празно, без лилаво и без оранжево', c3.textContent.trim() === '' && c3.getAttribute('style').indexOf(fill) < 0 && c3.getAttribute('style').indexOf(h.w.GR_CH_FILL) < 0, c3.textContent + ' | ' + c3.getAttribute('style'));
    ok('официален: подсказката казва защо', /отсъствие Б \(БЛ 77\) — само в работния: в официалния денят е почивка/.test(c3.getAttribute('title')), c3.getAttribute('title'));
    ok('официален: 02.11 (с код) — пак „Б“ лилаво', c2.textContent.trim() === 'Б' && c2.getAttribute('style').indexOf(fill) >= 0);
    const m = h.w.grPresenceModel(0, true), iv = m.p.rows.filter(r => r.staff_id === 'st-1')[0];
    ok('присъствената: 03.11 — празно, без промяна; 02.11 и 04.11 — „Б“', iv.cells[2].v === '' && iv.cells[2].change === null && iv.cells[1].v === 'Б' && iv.cells[3].v === 'Б', JSON.stringify(iv.cells.slice(1, 4)));
    ok('присъствената: Б = 2 (не 3), промени = 2', iv['Б'] === 2 && iv.changes === 2, iv['Б'] + ' / ' + iv.changes);
    await view(h, 'changes');
    const rows = Array.from(h.doc.querySelectorAll('#gr-ch-tbl tbody tr'));
    ok('„✎ Промени“: 03.11 — „само в работния“; другите — не', !!rows[1].querySelector('.gr-ch-offday') && !rows[0].querySelector('.gr-ch-offday') && !rows[2].querySelector('.gr-ch-offday'));
    await guard('печатът не хвърля', () => h.w.grPrintChanges());
    const pr = Array.from(h.doc.querySelectorAll('#grc-tbl tbody tr')).map(tr => tr.querySelectorAll('td')[1].textContent);
    ok('„Промени за подпис“: периодът — без 03.11 (2 раб. дни), ЛД и Н — както са', JSON.stringify(pr) === JSON.stringify(['02.11–04.11 (2 раб. дни)', '05.11 Чт', '09.11 Пн']), JSON.stringify(pr));
  }

  section('9б. (18.12) Телефон в официален режим — денят без код е почивка; в работния — „Б“');
  {
    const h = env({ changes: BASE, offDay: 3, mobile: true });
    await load(h);
    await view(h, 'grid');
    offRemove(h);
    h.w.grMob.mode = 'person'; h.w.grMob.staff = 'st-1'; h.w.grRender(); await ticks(2);
    ok('работен: 3 дни с „Б“', h.doc.querySelectorAll('#gr-mob-days .gr-mob-abs').length === 3);
    h.w.grToggleOfficial(); await ticks(2); offRemove(h); await ticks(2);
    const days = Array.from(h.doc.querySelectorAll('#gr-mob-days .gr-mob-day'));
    ok('официален: 2 дни с „Б“; 03.11 — без', h.doc.querySelectorAll('#gr-mob-days .gr-mob-abs').length === 2 && !days[2].querySelector('.gr-mob-abs'), days[2].outerHTML.slice(0, 200));
  }

  section('9в. (18.12) „✅ Днес“ за такъв ден — по работния: Иван е „✕ Б“, „Запиши“ го праща като отсъствие');
  {
    const h = env({ changes: BASE, offDay: 3 });
    await load(h);
    await view(h, 'att');
    const chip = h.doc.querySelector('#gr-att-st-1 .gr-att-chip');
    ok('Иван — absent / Б', !!chip && chip.getAttribute('data-state') === 'absent' && /болничен/.test(chip.textContent), chip && chip.textContent);
    await clickAndWait(h, h.doc.getElementById('gr-att-save'), 'запиши');
    const m1 = (calls(h, 'daily_save')[0] || { marks: [] }).marks.filter(m => m.staff_id === 'st-1')[0];
    ok('daily_save: absent / Б', !!m1 && m1.state === 'absent' && m1.actual === 'Б', JSON.stringify(m1));
  }

  // ── Решение на Тенчо 18.12.2026 (2), вариант А: отсъствие — и за стари дни. Прозорецът на обекта: от 18.11 (днес 20.11).
  const WIN = d => d >= 18;
  section('10. (18.12) Задна дата: ➕ Промяна — стар ден само с отсъствие; ✕ и ✏️ на стари редове');
  {
    const h = env({ changes: BASE, win: WIN });
    await load(h);
    await view(h, 'changes');
    const tr = Array.from(h.doc.querySelectorAll('#gr-ch-tbl tbody tr'));
    const ld = tr.filter(t => /ЛД/.test(t.textContent))[0], no = tr.filter(t => t.querySelectorAll('td')[3].textContent.indexOf('Н') === 0)[0];
    ok('стар ред „Н“ (отсъствие, не от период) — има ✕', !!btn(no, '✕'));
    ok('стар ред „ЛД“ — без ✕, ✏️ казва „само основанието“', !btn(ld, '✕') && /само основанието/.test(btn(ld, '✏️').getAttribute('title')));
    await clickAndWait(h, btn(mod(h), '➕ Промяна'), '➕ Промяна');
    const opts = Array.from(h.doc.querySelectorAll('#gr-ch-day option'));
    ok('датите — целият месец; старите със „само отсъствие“', opts.length === 30 && /само отсъствие/.test(opts[4].textContent) && !/само отсъствие/.test(opts[19].textContent), opts.length + ' | ' + opts[4].textContent);
    setVal(h, 'gr-ch-day', '5'); setVal(h, 'gr-ch-staff', 'st-1'); setVal(h, 'gr-ch-actual', 'ЛД'); setVal(h, 'gr-ch-reason', 'размяна');
    await clickAndWait(h, h.doc.querySelector('#gr-ch-modal .btn-green'), 'Запиши ЛД');
    ok('стар ден + ЛД — отказ в браузъра, без заявка', calls(h, 'changes_save').length === 0 && /Минал ден/.test(lastToast(h)), lastToast(h));
    setVal(h, 'gr-ch-day', '1'); setVal(h, 'gr-ch-actual', 'Б'); setVal(h, 'gr-ch-reason', 'БЛ № 5');
    await clickAndWait(h, h.doc.querySelector('#gr-ch-modal .btn-green'), 'Запиши Б');
    const sv = calls(h, 'changes_save')[0];
    ok('първият ден на месеца + Б — заявката тръгва', !!sv && sv.day === 1 && sv.actual === 'Б', JSON.stringify(sv));
    await clickAndWait(h, btn(ld, '✏️'), '✏️ ЛД');
    ok('✏️ на стар „ЛД“ — заключено (само основанието)', !!h.doc.getElementById('gr-ch-lock') && h.doc.getElementById('gr-ch-actual').disabled);
    h.w.closeModal('gr-ch-modal');
    const no2 = Array.from(h.doc.querySelectorAll('#gr-ch-tbl tbody tr')).filter(t => t.querySelectorAll('td')[3].textContent.indexOf('Н') === 0)[0];
    await clickAndWait(h, btn(no2, '✏️'), '✏️ Н');
    ok('✏️ на стар „Н“ — не е заключено', !h.doc.getElementById('gr-ch-lock') && !h.doc.getElementById('gr-ch-actual').disabled);
  }

  section('9г. (18.12) Два договора: правилото е по реда на всеки договор (кодът на неговия ден)');
  {
    const setup = Object.assign({}, SETUP11, { extra_days: [] });
    const codesA = WORK.map((L, i) => L && i !== 2 ? 'Д1/З' : ''), codesB = WORK.map(L => L ? 'Д1/З' : '');
    const rows = [{ staff_id: 'a', full_name: 'Иван', hours_per_day: 4, codes: codesA }, { staff_id: 'b', full_name: 'Иван', hours_per_day: 4, codes: codesB }];
    const ch = [{ staff_id: 'a', day: 3, actual: 'Б', planned_letter: 'П' }, { staff_id: 'b', day: 3, actual: 'Б', planned_letter: 'В' }];
    const p = E.presence(setup, '2026-11', rows, ch, 0);
    ok('първият договор (без код на 03.11) — почивка; вторият (с код) — „Б“', p.rows[0].cells[2].v === '' && p.rows[0].cells[2].change === null && p.rows[1].cells[2].v === 'Б', JSON.stringify([p.rows[0].cells[2], p.rows[1].cells[2].v]));
    ok('E.absOffDay: работен по план + без код + отсъствие → да („9“ и П)', E.absOffDay('', 'О', '9') && E.absOffDay('', 'Майч', 'П') && E.absOffDay('', 'Б', 'К'));
    ok('E.absOffDay: с код / смяна / почивка и в двата („“) / отсъствие и по план (О, НО) → не', !E.absOffDay('Д1/З', 'Б', 'П') && !E.absOffDay('', 'ЛД', 'П') && !E.absOffDay('', 'К', 'П') && !E.absOffDay('', 'Б', '') && !E.absOffDay('', 'Б', 'О') && !E.absOffDay('', 'Н', 'НО') && !E.absOffDay('', 'Б', undefined));
    const pr = E.presence(setup, '2026-11', [{ staff_id: 'a', hours_per_day: 8, codes: codesA }], [{ staff_id: 'a', day: 1, actual: 'Б', planned_letter: '' }], 0).rows[0];
    ok('почивка и в двата графика (01.11, неделя) + Б — пак се брои, както досега', pr.cells[0].v === 'Б' && !!pr.cells[0].change, JSON.stringify(pr.cells[0]));
    const pn = E.presence(setup, '2026-11', [{ staff_id: 'a', hours_per_day: 8, codes: [] }], [{ staff_id: 'a', day: 3, actual: 'Б', planned_letter: 'П' }], 0).rows[0];
    ok('снимка без кодове (кодът за деня го няма) — не се крие: „Б“', pn.cells[2].v === 'Б' && !!pn.cells[2].change, JSON.stringify(pn.cells[2]));
  }

  report();
})();
