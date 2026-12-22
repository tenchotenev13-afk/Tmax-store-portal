/* Работен график — реално изработени часове (решение на Тенчо 22.12.2026, сесия grafik-realni-chasove).
   „Реално“ в „✎ Промени“ и „✅ Днес“ може да е число (0,5–24 през 0,5) — влияе САМО на работния график
   („Часове“, „До нормата“, числото в клетката). Официалният изглед, Excel за ТРЗ (grExportModel), присъствената
   (grPresenceModel / GrafikEngine.presence) и „Промени за подпис“ остават по плана; на реда в „Промени“ —
   „само в работния“. grafik.js + grafik-engine.js в реда от index.html, фалшив grafik-api (формата от handler.ts;
   правилата на сървъра — handler.test.ts, раздел „реални часове“). Миграцията: CHECK-ът ползва същия шаблон.
   Мутационна проверка (22.12.2026): 24 от 24 счупени варианта събарят тестовете — числото в присъствената /
   официалния изглед / официалните полета от реалната сметка; работният не брои; без пресмятане след changes_list;
   браузърът приема 25 / 7,3; стъпката 0,5; сървърът приема 25 / 7,3; no_change не хваща равния случай (сървър и
   браузър); числото в „Промени за подпис“; „Днес“ игнорира полето; markError отказва число; след прегледа —
   число от „Промени“ става отсъствие в „Днес“, телефонът не го показва, ТРЗ броячът го брои, огледало „В“ на 2-рия
   договор, число на 2-рия договор се приема; след решенията на Тенчо (22.12) — число за бъдещ ден (сървър и браузър),
   сигналът не брои числото, „Днес“ без planned_letter, „Вътрешни“ в отчета без числото, norm_ctx без planned_letter. Сървърните — в
   handler.test.ts (deno test, извън npm test).
   node tests/grafik-realni-chasove.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));
const SETUP11 = ET.setups['2026-11'];
const E = require(path.join(ROOT, 'grafik-engine.js'));

const MGR = { id: 'u-mgr', email: 'mgr.k@temax.bg', display_name: 'Управител Кърджали', role: 'manager', store_name: 'Кърджали' };
const M11 = E.monthInfo('2026-11', []);
// Делниците на ноември 2026 — П; 1.11 е неделя, 2.11 — понеделник, 3.11 — вторник.
const WORK = Array.from({ length: M11.days }, (_, i) => M11.dow[i] <= 5 && !M11.holiday[i] ? 'П' : '');
const HRS = { id: 'ch-h', month_id: 'm-1', staff_id: 'st-1', day: 3, planned_letter: 'П', planned_code: 'Д1/З', actual: '10,5', reason: 'Дневна присъствена — реално 10,5 ч.: инвентаризация',
  trip_store: null, source: 'daily', period_id: null, trz_done: false, created_by: 'mgr.k@temax.bg', created_at: '2026-11-03T18:00:00Z' };
// Почивен ден по график (07.11 — събота) → 4 ч.: в работния +4, в официалния — пак почивка (без смяна).
// 05.11 (четвъртък) Иван — 4 ч.: с hours_codes 4 → Д5/1 сметката по реалните би дала друг официален код — официалният остава Д1/З.
const LESS = Object.assign({}, HRS, { id: 'ch-l', day: 5, actual: '4', reason: 'Дневна присъствена — реално 4 ч.: прибра се' });
const HC = [{ hours: 4, code: 'Д5/1', days: null }];
const SAT = Object.assign({}, HRS, { id: 'ch-s', staff_id: 'st-3', day: 7, planned_letter: '', planned_code: '', actual: '4', reason: 'Дневна присъствена — реално 4 ч.' });

function makeServer(opt) {
  opt = opt || {};
  const S = {
    calls: [], seq: 0, changes: (opt.changes || []).map(c => Object.assign({}, c)), marks: null,
    staff: [
      { id: 'st-1', store_name: 'Кърджали', short_name: 'ИВАН', full_name: 'Иван Петров', sector_id: null, hours_per_day: 8, sort_order: 10, hired_on: null, left_on: null },
      { id: 'st-3', store_name: 'Кърджали', short_name: 'МАРИЯ', full_name: 'Мария Димитрова', sector_id: null, hours_per_day: 8, sort_order: 20, hired_on: null, left_on: null }
    ]
  };
  const mo = { id: 'm-1', store_name: 'Кърджали', month: '2026-11-01', status: 'submitted', submitted_by_name: 'Управител', submitted_at: '2026-10-28T10:00:00Z',
    snapshot: { rows: S.staff.map(s => ({ staff_id: s.id, full_name: s.full_name, short_name: s.short_name, hours_per_day: 8, codes: WORK.map(L => L ? 'Д1/З' : '') })),
      header: { company_name: 'ТЕМАКС ТЦД 3 ЕООД', company_eik: '207322431', company_addr: 'Варна', store_blank_name: 'Темакс – Кърджали', approver: 'Теодор Тенев' } } };
  const rows = S.staff.map(s => ({ month_id: 'm-1', staff_id: s.id, letters: WORK.slice(), locked: {} }));
  const person = (id, name, short, planned, code) => ({ staff_id: id, name, short_name: short, contract_title: null, position: null, sector: 'Без сектор', sector_order: 100000, hpd: 8,
    planned_letter: planned, planned_code: code, planned_legend: null, on_shift: !!planned, change: null, mark: null });
  S.handle = (u, b) => {
    S.calls.push(JSON.parse(JSON.stringify(b)));
    switch (b.action) {
      case 'me': return { status: 200, body: { ok: true, kind: 'manager', can_admin: false, name: u.display_name, email: u.email, unlocked: true, stores: [{ name: 'Кърджали', can_edit: true, in_scope: true }] } };
      case 'load_month':
        return { status: 200, body: { ok: true, store: b.store, month: b.month + '-01', can_edit: false, can_reopen: false, status: mo.status, month_row: mo,
          staff: S.staff.slice(), rows: JSON.parse(JSON.stringify(rows)), prev_rows: [],
          setup: Object.assign({}, SETUP11, { missing: [], extra_days: [], company: { name: 'ТЕМАКС ТЦД 3 ЕООД', eik: '207322431', addr: 'Варна' }, store: { blank_name: 'Темакс – Кърджали' }, approver: 'Теодор Тенев', season_label: 'Зима 1', sectors: [] }, opt.hc ? { hours_codes: opt.hc } : {}) } };
      case 'changes_list': return { status: 200, body: { ok: true, rows: JSON.parse(JSON.stringify(S.changes)), names: { 'mgr.k@temax.bg': 'Управител Кърджали' }, trip_stores: [] } };
      case 'changes_save': {
        const c = { id: 'ch-' + (++S.seq), month_id: 'm-1', staff_id: b.staff_id, day: b.day, planned_letter: WORK[b.day - 1], planned_code: WORK[b.day - 1] ? 'Д1/З' : '', actual: b.actual, reason: b.reason,
          trip_store: null, source: 'manual', period_id: null, trz_done: false, created_by: 'mgr.k@temax.bg' };
        S.changes.push(c);
        return { status: 200, body: { ok: true, row: c } };
      }
      case 'daily_get': case 'daily_save': {
        // 03.11: Иван на смяна (П), Мария — не (почивка по график; само за теста на „+ Дошъл, без да е на смяна“).
        if (b.action === 'daily_save') S.marks = b.marks;
        return { status: 200, body: { ok: true, store: 'Кърджали', month: '2026-11-01', date: '2026-11-03', today: '2026-11-03', status: 'submitted', filed: true,
          min_date: '2026-11-01', max_date: '2026-11-03', window_from: '2026-11-01', back_days: 2, daily: null, missing: [], can_mark: true, needs_reason: false, late: false, can_resolve: true, trip_stores: [],
          norm_ctx: opt.normCtx ? { setup: Object.assign({}, SETUP11, { extra_days: [] }), rows: mo.snapshot.rows.map(r => ({ staff_id: r.staff_id, hours_per_day: 8, codes: r.codes, norm: null })), changes: [] } : null,
          people: [Object.assign(person('st-1', 'Иван Петров', 'ИВАН', 'П', 'Д1/З'), opt.dailyChange ? { change: opt.dailyChange } : {}), person('st-3', 'Мария Димитрова', 'МАРИЯ', '', '')] } };
      }
    }
    return { status: 400, body: { ok: false, message: 'Непознато действие: ' + b.action } };
  };
  return S;
}
function env(opt) {
  opt = opt || {};
  const S = makeServer(opt);
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: MGR, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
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
  h.w.grChInWin = () => true;
  h.S = S;
  return h;
}
const calls = (h, a) => h.S.calls.filter(c => c.action === a);
const lastToast = h => (h.calls.toast || []).slice(-1)[0] || '';
const setVal = (h, id, val) => { h.doc.getElementById(id).value = val; };
const cell = (h, sid, day) => { const tr = h.doc.getElementById('gr-row-' + sid); return tr ? tr.querySelectorAll('td.gr-c')[day - 1] : null; };
const rowX = (h, sid) => h.w.grCalc.rows.filter(x => x.staff.id === sid)[0];
const intTd = (h, sid) => { const tr = h.doc.getElementById('gr-row-' + sid); const c = tr && tr.querySelector('td.gr-int'); return c ? parseFloat(c.firstChild.textContent) : NaN; };
const diffTd = (h, sid) => { const tr = h.doc.getElementById('gr-row-' + sid); const c = tr && tr.querySelector('td.gr-diff'); return c ? c.textContent : ''; };
const offTd = (h, sid) => { const tr = h.doc.getElementById('gr-row-' + sid); const c = tr && tr.querySelector('td.gr-off'); return c ? c.textContent : ''; };
async function load(h) { await guard('loadGrafik() не хвърля', () => h.w.loadGrafik()); await ticks(6); }
async function view(h, v) { h.w.grSetView(v); await ticks(6); }
async function clickAndWait(h, el, label) { realClick(h.w, el, label); await ticks(8); }
const pickRadio = (h, val) => { const r = h.doc.querySelector('#gr-att-modal input[name="gr-att-st"][value="' + val + '"]'); h.doc.querySelectorAll('#gr-att-modal input[name="gr-att-st"]').forEach(x => { x.checked = x === r; }); h.w.grAttOptShow(); };

(async () => {
  section('0. Двигателят и миграцията: един шаблон, реалните часове — само в работните полета');
  {
    const sql = fs.readFileSync(path.join(ROOT, 'grafik-realni-chasove-schema.sql'), 'utf8');
    const ts = fs.readFileSync(path.join(ROOT, 'supabase', 'functions', 'grafik-api', 'handler.ts'), 'utf8');
    const m = sql.match(/actual ~ '(\^\(\?:\[1-9\][^']*)'/);
    ok('CHECK-ът в миграцията е HOURS_RE на двигателя (знак по знак)', !!m && m[1] === E.HOURS_RE.source, m && m[1]);
    ok('…и на grafik-api', ts.indexOf('export const HOURS_RE = /' + E.HOURS_RE.source + '/;') >= 0);
    ok('…старият списък остава в CHECK-а', /actual in \('ЛД','ЗД','П','В','М','К','почивка','О','Б','Н','Д','А','С','Майч'\)/.test(sql));
    ok('rollback-ът връща точно стария CHECK', /check \(actual in \('ЛД','ЗД','П','В','М','К','почивка','О','Б','Н','Д','А','С','Майч'\)\);/.test(fs.readFileSync(path.join(ROOT, 'grafik-realni-chasove-schema-down.sql'), 'utf8')));
    ok('realHoursLetters: числото на мястото на плана, буквите — не; копие', (function(){
      const L = ['П', 'П', 'П'], out = E.realHoursLetters(L, 'a', [{ staff_id: 'a', day: 2, actual: '10' }, { staff_id: 'a', day: 3, actual: 'ЗД' }, { staff_id: 'b', day: 1, actual: '4' }]);
      return out.join(',') === 'П,10,П' && L.join(',') === 'П,П,П';
    })());
    ok('isRealHoursChange: 0,5 / 24 — да; 25 / 0 / 7,3 / Б — не', ['0,5', '24'].every(a => E.isRealHoursChange({ actual: a })) && !['25', '0', '7,3', 'Б', ''].some(a => E.isRealHoursChange({ actual: a })));
  }

  // Еталонът — същият месец без промени.
  const base = env({ hc: HC });
  await load(base); await view(base, 'grid');
  const b1 = rowX(base, 'st-1'), bInt = b1.internal, bDiff = b1.intDiff, bOff = b1.official, bCodes = b1.codes.join(',');
  const bExport = JSON.stringify(base.w.grExportModel());
  const bPres = JSON.stringify(base.w.grPresenceModel(0, true).p.rows);

  section('1. Работният изглед: денят е 10,5 ч. (вместо П = 8) — „Часове“ и „До нормата“ +2,5');
  const h = env({ changes: [HRS, LESS, SAT], hc: HC });
  ok('сверка на теста: по реалните буквите 05.11 би станал Д5/1 (мутантът „официалното от реалните“ е различим)', E.officialCode(E.prepare(Object.assign({}, SETUP11, { hours_codes: HC })), '4', M11.dow[4], 8, M11.dates[4]) === 'Д5/1');
  await load(h); await view(h, 'grid');
  {
    const x = rowX(h, 'st-1');
    ok('сметката: вътрешните +2,5 − 4 (' + bInt + ' → ' + x.internal + ')', x.internal === bInt - 1.5, x.internal);
    ok('сметката: „До нормата“ −1,5', x.intDiff === bDiff - 1.5, x.intDiff + ' / ' + bDiff);
    ok('колоната „Часове“ показва новото число', intTd(h, 'st-1') === bInt - 1.5, intTd(h, 'st-1'));
    ok('„До нормата“ в мрежата — новото', diffTd(h, 'st-1').indexOf(String(bDiff - 1.5)) === 0, diffTd(h, 'st-1'));
    ok('клетката 05.11 — „4“', cell(h, 'st-1', 5).textContent.trim() === '4', cell(h, 'st-1', 5).textContent);
    ok('официалният код 05.11 — Д1/З (по плана, не Д5/1)', x.codes[4] === 'Д1/З', x.codes[4]);
    const c3 = cell(h, 'st-1', 3);
    ok('клетката 03.11 — „10,5“ (не планираното „П“)', c3 && c3.textContent.trim() === '10,5', c3 && c3.textContent);
    ok('оранжевото на промяната и подсказката „само в работния“', c3.getAttribute('style').indexOf('background:' + h.w.GR_CH_FILL) >= 0 && /промяна: П → 10,5/.test(c3.getAttribute('title')) && /реалните часове — само в работния/.test(c3.getAttribute('title')), c3.getAttribute('title'));
    const m3 = rowX(h, 'st-3'), b3 = rowX(base, 'st-3');
    ok('Мария: почивният 07.11 с 4 ч. — вътрешните +4', m3.internal === b3.internal + 4, m3.internal + ' / ' + b3.internal);
    ok('Мария: официалните — като еталона (кодът на 07.11 празен, Офиц., законовата разлика)', m3.codes[6] === '' && m3.official === b3.official && m3.diff === b3.diff && m3.codes.join(',') === b3.codes.join(','), m3.codes[6] + ' / ' + m3.official + ' / ' + b3.official);
    ok('клетката 07.11 на Мария — „4“', cell(h, 'st-3', 7).textContent.trim() === '4', cell(h, 'st-3', 7).textContent);
    ok('официалните полета на реда — непипнати (код, Офиц.)', x.official === bOff && x.codes.join(',') === bCodes, x.official + ' / ' + bOff);
    ok('графикът (буквите) не е пипнат', h.w.grRows['st-1'].letters[2] === 'П');
  }

  section('2. Официалният изглед: денят е по плана — кодът, без цвят на промяна, Офиц. като еталона');
  {
    h.w.grToggleOfficial(); await ticks(4);
    const c3 = cell(h, 'st-1', 3);
    ok('официален: 03.11 — кодът „Д1/З“', h.w.grOfficialOn() && c3.textContent.trim() === 'Д1/З', c3.textContent);
    ok('без оранжево', c3.getAttribute('style').indexOf(h.w.GR_CH_FILL) < 0, c3.getAttribute('style'));
    ok('подсказката казва защо', /реално 10,5 ч\. \(.*\) — само в работния: в официалния денят е по плана/.test(c3.getAttribute('title')), c3.getAttribute('title'));
    ok('„Офиц.“ — като без промяната', offTd(h, 'st-1').indexOf(String(bOff)) === 0, offTd(h, 'st-1') + ' / ' + bOff);
    ok('„До нормата“ (законовата) — като еталона', rowX(h, 'st-1').diff === b1.diff);
    h.w.grToggleOfficial(); await ticks(4);
  }

  section('3. Excel за ТРЗ, присъствената, „Промени за подпис“ — по плана');
  {
    ok('Excel за ТРЗ (grExportModel) — байт в байт като без промяната', JSON.stringify(h.w.grExportModel()) === bExport);
    const pr = h.w.grPresenceModel(0, true).p.rows, iv = pr.filter(r => r.staff_id === 'st-1')[0];
    ok('присъствената: 03.11 — часовете на кода по плана, без промяна', iv.cells[2].change === null && iv.cells[2].v === JSON.parse(bPres).filter(r => r.staff_id === 'st-1')[0].cells[2].v, JSON.stringify(iv.cells[2]));
    ok('присъствената: целият модел — като еталона', JSON.stringify(pr) === bPres);
    await view(h, 'changes');
    const tr = Array.from(h.doc.querySelectorAll('#gr-ch-tbl tbody tr'));
    ok('„✎ Промени“: трите реда — 10,5, 4, 4, всички „само в работния“', tr.length === 3 && /10,5/.test(tr[0].textContent) && tr.every(r => !!r.querySelector('.gr-ch-hrs') && /само в работния/.test(r.querySelector('.gr-ch-hrs').textContent)), tr.length && tr[0].textContent);
    await guard('печатът „Промени за подпис“ не хвърля', () => h.w.grPrintChanges());
    ok('„Промени за подпис“: числата ги няма (списъкът е празен — печатът не тръгва)', h.w.grPrintChangesList().length === 0 && !h.doc.getElementById('grc-tbl'), h.w.grPrintChangesList().length);
  }

  section('4. „✎ Промени“ → ➕: полето за часове, проверките в браузъра, записът с реален клик');
  {
    const g = env();
    await load(g); await view(g, 'changes');
    const before = rowX(g, 'st-3').internal;
    const open = async () => { g.w.grChOpen(''); await ticks(2); setVal(g, 'gr-ch-staff', 'st-3'); setVal(g, 'gr-ch-day', '4'); setVal(g, 'gr-ch-reason', 'остана за стоката'); };
    await open();
    const hin = g.doc.getElementById('gr-ch-hours');
    ok('полето „часове“ е в прозореца, за пръст (≥44 px), с клавиатура за числа', !!hin && /min-height:44px/.test(hin.getAttribute('style')) && hin.getAttribute('inputmode') === 'decimal');
    for (const bad of ['25', '0', '7,3', 'абв', '24,5']) {
      setVal(g, 'gr-ch-actual', ''); setVal(g, 'gr-ch-hours', bad);
      await clickAndWait(g, g.doc.querySelector('#gr-ch-modal .btn-green'), 'Запиши ' + bad);
      ok('отказ „' + bad + '“ — съобщение, без заявка', lastToast(g) === g.w.GR_HRS_BAD && calls(g, 'changes_save').length === 0, lastToast(g));
    }
    setVal(g, 'gr-ch-hours', '8');
    await clickAndWait(g, g.doc.querySelector('#gr-ch-modal .btn-green'), 'Запиши 8');
    ok('8 ч. при П (8 ч.) — „няма отклонение“, без заявка', /Няма отклонение — по график е П \(8 ч\.\)/.test(lastToast(g)) && calls(g, 'changes_save').length === 0, lastToast(g));
    setVal(g, 'gr-ch-actual', 'ЗД'); setVal(g, 'gr-ch-hours', '9');
    await clickAndWait(g, g.doc.querySelector('#gr-ch-modal .btn-green'), 'Запиши буква + часове');
    ok('буква И часове — „или…, или…“, без заявка', /или буква, или часове/.test(lastToast(g)) && calls(g, 'changes_save').length === 0, lastToast(g));
    setVal(g, 'gr-ch-actual', ''); setVal(g, 'gr-ch-hours', ' 9.5 ');
    await clickAndWait(g, g.doc.querySelector('#gr-ch-modal .btn-green'), 'Запиши 9.5');
    const sv = calls(g, 'changes_save')[0];
    ok('changes_save: „9,5“ (точката → запетая), денят, човекът', !!sv && sv.actual === '9,5' && sv.day === 4 && sv.staff_id === 'st-3', JSON.stringify(sv));
    ok('след записа: работният изглед брои 9,5 (+1,5)', rowX(g, 'st-3').internal === before + 1.5, rowX(g, 'st-3').internal + ' / ' + before);
    const tr = Array.from(g.doc.querySelectorAll('#gr-ch-tbl tbody tr'));
    ok('редът в „Промени“ — с „само в работния“', tr.length === 1 && !!tr[0].querySelector('.gr-ch-hrs'));
    g.w.grChOpen(g.S.changes[0].id); await ticks(2);
    ok('✏️ на реда: часовете идват в полето, буквата — празна', g.doc.getElementById('gr-ch-hours').value === '9,5' && g.doc.getElementById('gr-ch-actual').value === '', g.doc.getElementById('gr-ch-actual').value);
  }

  for (const mobile of [false, true]) {
    section('5' + (mobile ? 'б' : 'а') + '. „✅ Днес“ (' + (mobile ? 'телефон' : 'компютър') + '): „↔ Друга смяна“ и „+ Дошъл, без да е на смяна“ — с часове');
    const d = env({ mobile });
    await load(d); await view(d, 'att');
    const nm = id => d.doc.getElementById('gr-att-' + id).querySelector('.gr-att-name');
    const chip = id => { const c = d.doc.getElementById('gr-att-' + id).querySelector('.gr-att-chip'); return c ? c.textContent.trim() : null; };
    realClick(d.w, nm('st-1')); await ticks(1);
    const hi = d.doc.getElementById('gr-att-hours');
    ok('полето „часове“ е в прозореца, с клас за 44 px', !!hi && hi.classList.contains('gr-att-hrs') && /\.gr-att-hrs\{min-height:44px/.test(d.w.GR_ATT_CSS));
    pickRadio(d, 'absent');
    ok('при „Не е дошъл“ полето е скрито', hi.style.display === 'none');
    pickRadio(d, 'other_shift');
    ok('при „↔ Друга смяна“ — видимо', hi.style.display === '');
    for (const bad of ['25', '0', '7,3', 'абв']) {
      setVal(d, 'gr-att-hours', bad);
      realClick(d.w, d.doc.getElementById('gr-att-ok')); await ticks(1);
      ok('отказ „' + bad + '“ — съобщение, прозорецът остава', lastToast(d) === d.w.GR_HRS_BAD && !!d.doc.getElementById('gr-att-modal') && d.doc.getElementById('gr-att-modal').classList.contains('open'), lastToast(d));
    }
    setVal(d, 'gr-att-hours', '10.5');   // с точка — браузърът го праща като „10,5“ (grHoursNorm; CHECK-ът отказва точката)
    realClick(d.w, d.doc.getElementById('gr-att-ok')); await ticks(1);
    ok('Иван — „↔ 10,5 ч. вместо П“', chip('st-1') === '↔ 10,5 ч. вместо П', chip('st-1'));
    realClick(d.w, nm('st-3')); await ticks(1);
    pickRadio(d, 'extra'); setVal(d, 'gr-att-hours', '4');
    realClick(d.w, d.doc.getElementById('gr-att-ok')); await ticks(1);
    ok('Мария — „+ 4 ч. (без смяна)“', chip('st-3') === '+ 4 ч. (без смяна)', chip('st-3'));
    realClick(d.w, d.doc.getElementById('gr-att-save')); await ticks(6);
    const ms = d.S.marks || [];
    ok('daily_save: Иван other_shift 10,5; Мария extra 4', JSON.stringify(ms.map(m => [m.staff_id, m.state, m.actual])) === JSON.stringify([['st-1', 'other_shift', '10,5'], ['st-3', 'extra', '4']]), JSON.stringify(ms));
  }

  section('6. (преглед) Число от „Промени“, без отметка в „Днес“ — „↔ 10,5 ч.“, не „✕ отсъствие“; записът минава');
  {
    const d = env({ dailyChange: { id: 'ch-h', actual: '10,5', trip_store: null, source: 'manual' } });
    await load(d); await view(d, 'att');
    const c = d.doc.getElementById('gr-att-st-1').querySelector('.gr-att-chip');
    ok('Иван — „↔ 10,5 ч. вместо П“', !!c && c.textContent.trim() === '↔ 10,5 ч. вместо П', c && c.textContent);
    ok('не е „липсва“', d.w.grAttMissing() === 0, d.w.grAttMissing());
    realClick(d.w, d.doc.getElementById('gr-att-save')); await ticks(6);
    ok('daily_save: other_shift 10,5 (не absent)', JSON.stringify((d.S.marks || [])[0]) === JSON.stringify({ staff_id: 'st-1', state: 'other_shift', actual: '10,5' }), JSON.stringify((d.S.marks || [])[0]));
  }

  section('7. (преглед) Телефон: работният — числото в деня; официалният — не');
  {
    const m = env({ changes: [HRS], mobile: true });
    await load(m); await view(m, 'grid');
    m.w.grMob.mode = 'person'; m.w.grMob.staff = 'st-1'; m.w.grRender(); await ticks(2);
    const ab = Array.from(m.doc.querySelectorAll('#gr-mob-days .gr-mob-abs')).map(b => b.textContent);
    ok('по човек: 03.11 — „10,5“', ab.join() === '10,5', ab.join());
    m.w.grMob.mode = 'day'; m.w.grMob.day = 2; m.w.grRender(); await ticks(2);
    const iv = Array.from(m.doc.querySelectorAll('.gr-mob-person')).filter(p => /ИВАН/.test(p.textContent))[0];
    ok('по ден (03.11): Иван — „10,5“', !!iv && !!iv.querySelector('.gr-mob-abs') && iv.querySelector('.gr-mob-abs').textContent === '10,5', iv && iv.textContent);
    m.w.grToggleOfficial(); await ticks(4);
    m.w.grMob.mode = 'person'; m.w.grMob.staff = 'st-1'; m.w.grRender(); await ticks(2);
    ok('официален: числото го няма', m.doc.querySelectorAll('#gr-mob-days .gr-mob-abs').length === 0);
  }

  section('8. (преглед) „Неотразени в ТРЗ“: числото не се брои и няма отметка за ТРЗ');
  {
    const t = env({ changes: [HRS, Object.assign({}, HRS, { id: 'ch-b', day: 6, actual: 'Б', reason: 'БЛ 1' })] });
    await load(t); await view(t, 'changes');
    ok('брояч: „неотразени в ТРЗ: 1“ (само Б)', /неотразени в ТРЗ: 1$/.test(t.doc.getElementById('gr-ch-count').textContent), t.doc.getElementById('gr-ch-count').textContent);
    const tr = Array.from(t.doc.querySelectorAll('#gr-ch-tbl tbody tr'));
    ok('редът с числото — „—“ вместо ТРЗ отметка; Б — с нея', !!tr[0].querySelector('.gr-ch-trz-na') && !tr[1].querySelector('.gr-ch-trz-na'), tr.map(r => r.textContent).join(' | '));
  }

  section('9. Бъдещ ден в „Промени“: числото — отказ с ясен текст, без заявка; буквата — както досега');
  {
    const g = env();
    await load(g); await view(g, 'changes');
    const RD = g.w.Date;
    g.w.Date = class extends RD { constructor(...a) { if (a.length) super(...a); else super(2026, 10, 3, 12); } };   // „днес“ = 03.11.2026
    try {
      g.w.grChOpen(''); await ticks(2);
      setVal(g, 'gr-ch-staff', 'st-1'); setVal(g, 'gr-ch-day', '4'); setVal(g, 'gr-ch-reason', 'x'); setVal(g, 'gr-ch-actual', ''); setVal(g, 'gr-ch-hours', '10');
      await clickAndWait(g, g.doc.querySelector('#gr-ch-modal .btn-green'), 'Запиши утре');
      ok('утре (04.11) с 10 ч. — „само за днес и минали дни“, без заявка', /^Реално изработени часове се пишат само за днес и минали дни — 04\.11.* още не е минал\.$/.test(lastToast(g)) && calls(g, 'changes_save').length === 0, lastToast(g));
      setVal(g, 'gr-ch-day', '3'); setVal(g, 'gr-ch-hours', '10');
      await clickAndWait(g, g.doc.querySelector('#gr-ch-modal .btn-green'), 'Запиши днес');
      ok('днес (03.11) — записва', calls(g, 'changes_save').length === 1 && calls(g, 'changes_save')[0].actual === '10', lastToast(g));
      g.w.grChOpen(''); await ticks(2);
      setVal(g, 'gr-ch-staff', 'st-1'); setVal(g, 'gr-ch-day', '20'); setVal(g, 'gr-ch-reason', 'планиран отпуск'); setVal(g, 'gr-ch-hours', ''); setVal(g, 'gr-ch-actual', 'О');
      await clickAndWait(g, g.doc.querySelector('#gr-ch-modal .btn-green'), 'Запиши О в бъдещ ден');
      ok('буква (О) за бъдещ ден — минава както досега', calls(g, 'changes_save').length === 2 && calls(g, 'changes_save')[1].actual === 'О', lastToast(g));
    } finally { g.w.Date = RD; }
  }

  section('10. Сигналът „до нормата“ брои числото — със същата разлика като „До нормата“ в мрежата');
  {
    const g0 = env({ hc: HC }); await load(g0); await view(g0, 'grid');
    const g1 = env({ changes: [HRS, LESS], hc: HC }); await load(g1); await view(g1, 'grid');
    const sig = (g, ch) => g.w.GrafikEngine.changeSignals(g.w.grData.setup, '2026-11', g.w.grChSnapRows(), ch)['st-1'];
    const gridD = rowX(g1, 'st-1').intDiff - rowX(g0, 'st-1').intDiff;
    const sigD = sig(g1, g1.w.grChanges).diff - sig(g0, []).diff;
    ok('мрежата: −1,5 (10,5 вместо 8 и 4 вместо 8)', gridD === -1.5, gridD);
    ok('сигналът: същото −1,5', sigD === gridD, sigD + ' / ' + gridD);
    // „✎ Промени“ → прозорецът: число, което сваля човека под нормата → сигнал (без поправката — „✓ в нормата“).
    await view(g0, 'changes');
    g0.w.grChOpen(''); await ticks(2);
    setVal(g0, 'gr-ch-staff', 'st-1'); setVal(g0, 'gr-ch-day', '4'); setVal(g0, 'gr-ch-actual', ''); setVal(g0, 'gr-ch-hours', '2'); g0.w.grChSigShow();
    const box = g0.doc.getElementById('gr-ch-sig');
    const base0 = sig(g0, []).diff;
    ok('„Промени“: 2 ч. вместо П — сигналът показва −6 ч. спрямо досега', /месец: −\d/.test(box.textContent) && sig(g0, [{ staff_id: 'st-1', day: 4, actual: '2', planned_letter: 'П' }]).diff === base0 - 6, box.textContent);
    // „✅ Днес“: незаписана отметка с число → сигналът под реда.
    const d = env({ normCtx: true });
    await load(d); await view(d, 'att');
    const before = (d.w.grAttSignals()['st-1'] || {}).diff;
    d.w.grAttSet('st-1', { state: 'other_shift', actual: '4', trip_store: null, note: '' });
    const after = (d.w.grAttSignals()['st-1'] || {}).diff;
    ok('„Днес“: друга смяна 4 ч. вместо П — сигналът −4', typeof before === 'number' && after === before - 4, before + ' → ' + after);
  }

  section('11. „📤 Отчет по хора“: „Вътрешни (ч.)“ — с реалните часове, както „Часове“ в мрежата');
  {
    const g = env({ hc: HC }); await load(g); await view(g, 'grid');
    const W = g.w, col = W.GR_PEOPLE_HEAD.indexOf('Вътрешни (ч.)');
    const snap = W.grData.month_row.snapshot.rows.map(r => Object.assign({}, r, { int_hours: 168, int_target: 168, norm: 168 }));
    const pm = ch => W.grPeopleModel({ month: '2026-11-01', egn: {}, stores: [{ store: 'Кърджали', company: 'Д', status: 'submitted', filed: true, setup: W.grData.setup, snapshot: { rows: snap }, changes: ch }] }, '2026-11');
    const iv = m => m.rows.filter(r => /Иван/.test(r.join('|')))[0][col];
    ok('без промени — 168 (от снимката)', iv(pm([])) === 168, iv(pm([])));
    ok('с 10,5 вместо П и 4 вместо П — 166,5', iv(pm([HRS, LESS])) === 166.5, iv(pm([HRS, LESS])));
    ok('буква (Б) — не мести „Вътрешни“ (по снимката, както досега)', iv(pm([Object.assign({}, HRS, { actual: 'Б' })])) === 168);
    ok('Мария (без промяна) — 168', pm([HRS, LESS]).rows.filter(r => /Мария/.test(r.join('|')))[0][col] === 168);
  }

  report();
})();
