/* Работен график, т.2 (Станислава, 03.12.2026) — „Официално на обект“ (Д1 + Д2, решения на Тенчо
   03.12.2026): работният график остава в обекта на човека; официалният график, Excel за ТРЗ и
   присъствената — в official_store. Проверява екрана:
   — работният обект: бадж „📄 официално: X“ в „👥 Персонал“, полето в „✏️ Служител“ (admin /
     регионалният — избор + „Запиши“ → staff_official; ръководителят — само текст), редът над мрежата,
     човекът излиза от Excel за ТРЗ / печата / присъствената (с реда „N служител е официално в …“),
     а ПРОВЕРКАТА под „Промени“ остава за собствения персонал;
   — официалният обект: гостите (подаденото от работния им обект) влизат в Excel / печата /
     присъствената, вкл. промените им; таблица само за четене над мрежата; неподаден работен обект →
     Excel за ТРЗ и присъствената СПИРАТ с текст кой липсва;
   — без official (стар grafik-api / преди миграцията) — както досега.
   grafik-api е фалшив сървър в паметта; правилата на сървъра — в handler.test.ts („Д1 …“, „Д2 …“).
   node tests/grafik-official.test.js . */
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

const SETUP = Object.assign({}, SETUP11, { missing: [], extra_days: [], day_codes: [], sectors: [],
  company: { name: 'ТЕМАКС ЮГ ЕООД', eik: '202885071', addr: 'София' }, store: { blank_name: 'Темакс – Кърджали' }, approver: 'Теодор Тенев' });
const HEADER = { company_name: 'ТЕМАКС ЮГ ЕООД', company_eik: '202885071', company_addr: 'София', store_blank_name: 'Темакс', approver: 'Теодор Тенев', compiled_by: 'Управител' };

const STAFF = () => [
  { id: 'st-1', store_name: 'Кърджали', short_name: 'ИВАН', full_name: 'Иван Иванов', hours_per_day: 8, sort_order: 10, left_on: null, official_store: 'Шумен' },
  { id: 'st-2', store_name: 'Кърджали', short_name: 'МАРИЯ', full_name: 'Мария Петрова', hours_per_day: 8, sort_order: 20, left_on: null, official_store: null },
  { id: 'st-3', store_name: 'Кърджали', short_name: 'ПЕТЪР', full_name: 'Петър Петров', hours_per_day: 8, sort_order: 30, left_on: null, official_store: null }
];

/* opt.official — обектът official в load_month (undefined — без него); opt.snapshot — подаден месец. */
function env(user, opt) {
  opt = opt || {};
  const S = { calls: [], staff: STAFF(), official: opt.official, snapshot: null, status: 'draft', changes: opt.changes || [] };
  const letters = {};
  S.staff.forEach(s => { letters[s.id] = new Array(30).fill('П'); });
  const kind = user.role === 'admin' ? 'admin' : 'manager';
  S.handle = (u, b) => {
    S.calls.push(JSON.parse(JSON.stringify(b)));
    switch (b.action) {
      case 'me': return { status: 200, body: { ok: true, kind, can_admin: kind === 'admin', name: u.display_name, email: u.email, unlocked: true, stores: [{ name: 'Кърджали', can_edit: true, in_scope: true }] } };
      case 'load_month': {
        const filed = S.status !== 'draft';
        const body = { ok: true, store: b.store, month: b.month + '-01', can_edit: !filed, can_reopen: false, status: S.status,
          month_row: filed ? { id: 'm-1', store_name: b.store, month: b.month + '-01', status: S.status, submitted_by_name: 'Управител', snapshot: S.snapshot } : null,
          staff: S.staff.slice(), rows: S.staff.map(s => ({ staff_id: s.id, letters: letters[s.id].slice(), locked: {} })), prev_rows: [], setup: SETUP };
        if (S.official !== undefined) body.official = JSON.parse(JSON.stringify(S.official));
        return { status: 200, body };
      }
      case 'changes_list': return { status: 200, body: { ok: true, rows: S.changes.slice(), names: {}, trip_stores: [] } };
      case 'staff_official': {
        const x = S.staff.filter(s => s.id === b.id)[0];
        x.official_store = b.official_store;
        if (S.official) { if (b.official_store) S.official.elsewhere[b.id] = b.official_store; else delete S.official.elsewhere[b.id]; }
        return { status: 200, body: { ok: true, staff: x, pair_mate: null } };
      }
      case 'log': return { status: 200, body: { ok: true } };
    }
    return { status: 200, body: { ok: true } };
  };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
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
/* Подава месеца: снимката — от самия екран (grSnapshot), както при „📤 Подай“. */
async function file(h) {
  const snap = h.w.grSnapshot();
  snap.header = HEADER;
  h.S.snapshot = JSON.parse(JSON.stringify(snap));
  h.S.status = 'submitted';
  await h.w.grLoadMonth(); await ticks(6);
  return h.S.snapshot;
}
const names = m => m.rows.map(r => r.name);
const ExcelJS = require(path.join(ROOT, 'node_modules', 'exceljs'));
const cellsOf = wb => { const out = []; wb.worksheets[0].eachRow(r => r.eachCell(c => { if (typeof c.value === 'string') out.push(c.value); })); return out; };
const ELSE = () => ({ elsewhere: { 'st-1': 'Шумен' }, guests: [], missing: [], choices: ['Шумен', 'Добрич'] });

(async () => {
  section('1. Работният обект (чернова), admin: бадж, поле, ред над мрежата, Excel / печат без човека');
  {
    const h = env(ADM, { official: ELSE() });
    await load(h);
    const note = h.doc.getElementById('gr-off-note');
    ok('над мрежата — „1 служител е официално в „Шумен““', !!note && /1 служител е официално в „Шумен“/.test(note.textContent), note && note.textContent);
    ok('без таблица с гости', !h.doc.getElementById('gr-off-guests'));
    const m = h.w.grExportModel();
    ok('Excel за ТРЗ (модел) — без Иван, другите двама', names(m).join() === 'Мария Петрова,Петър Петров', names(m).join());
    ok('m.note — същият ред', /^1 служител е официално в „Шумен“/.test(m.note || ''), m.note);
    const xc = cellsOf(h.w.grBuildTrzWorkbook(m, ExcelJS));
    ok('Excel файлът — редът е в клетка, Иван го няма', xc.some(v => /^1 служител е официално в „Шумен“/.test(v)) && !xc.some(v => /Иван Иванов/.test(v)));
    h.w.grPrintGrafik(); await ticks(2);
    const pn = h.doc.getElementById('grp-official-note');
    ok('печатът — редът под таблицата, Иван го няма', !!pn && /официално в „Шумен“/.test(pn.textContent) && !/Иван Иванов/.test(h.doc.getElementById('grp-tbl').textContent));
    h.w.showModule && h.w.showModule('grafik'); await ticks(2);
    h.w.grView = 'staff'; h.w.grRender(); await ticks(2);
    const tags = Array.from(h.doc.querySelectorAll('#gr-staff .gr-st-off'));
    ok('„👥 Персонал“: бадж само при Иван', tags.length === 1 && /официално: Шумен/.test(tags[0].textContent) && !!h.doc.querySelector('#gr-st-st-1 .gr-st-off'));
    h.w.grStaffOpen('st-1'); await ticks(2);
    const s = h.doc.getElementById('gr-sf-off-sel');
    ok('„✏️ Служител“: избор с „— този обект —“ + Шумен, Добрич; Шумен — избран', !!s && Array.from(s.options).map(o => o.value).join() === ',Шумен,Добрич' && s.value === 'Шумен', s && Array.from(s.options).map(o => o.value).join());
    s.value = '';
    const n0 = h.S.calls.filter(c => c.action === 'load_month').length;
    realClick(h.w, h.doc.getElementById('gr-sf-off-save')); await ticks(8);
    const c = h.S.calls.filter(x => x.action === 'staff_official').slice(-1)[0];
    ok('„Запиши“ → staff_official {Кърджали, st-1, null}', !!c && c.store === 'Кърджали' && c.id === 'st-1' && c.official_store === null, JSON.stringify(c));
    ok('след записа — презареждане, прозорецът е затворен', h.S.calls.filter(x => x.action === 'load_month').length > n0 && !h.doc.querySelector('#gr-staff-modal.open'));
    ok('баджът изчезва', !h.doc.querySelector('#gr-staff .gr-st-off'));
    ok('одит етикетът — grafik_staff_official', /официално/.test(h.w.eval('GR_AUDIT_LABEL').grafik_staff_official || ''));
  }

  section('2. Ръководителят: полето — само текст (сменят admin и регионалният)');
  {
    const o = ELSE(); o.choices = null;
    const h = env(MGR, { official: o });
    await load(h);
    h.w.grStaffOpen('st-1'); await ticks(2);
    const f = h.doc.getElementById('gr-sf-official');
    ok('текст „Официално в „Шумен““, без избор и бутон', !!f && /Официално в „Шумен“/.test(f.textContent) && !h.doc.getElementById('gr-sf-off-sel') && !h.doc.getElementById('gr-sf-off-save'));
    h.w.closeModal('gr-staff-modal');
    h.w.grStaffOpen('st-2'); await ticks(2);
    ok('човек без официален обект — нищо', !h.doc.getElementById('gr-sf-official'));
  }

  section('3. Работният обект, подаден: присъствената без човека; ПРОВЕРКАТА — собственият персонал');
  {
    const h = env(ADM, { official: ELSE() });
    await load(h);
    await file(h);
    const m = h.w.grExportModel();
    ok('Excel (от снимката) — без Иван', names(m).join() === 'Мария Петрова,Петър Петров', names(m).join());
    const pm = h.w.grPresenceModel();
    ok('присъствената — без Иван, с реда', pm.p.rows.map(r => r.name).indexOf('Иван Иванов') < 0 && pm.p.rows.length === 2 && /официално в „Шумен“/.test(pm.note), pm.p.rows.map(r => r.name).join());
    const pc = cellsOf(h.w.grBuildPresenceWorkbook(pm, ExcelJS));
    ok('присъствената (Excel) — редът е в клетка, Иван го няма', pc.some(v => /официално в „Шумен“/.test(v)) && !pc.some(v => /Иван Иванов/.test(v)));
    ok('grPresenceModel(0, true) — и Иван (ПРОВЕРКАТА под „Промени“)', h.w.grPresenceModel(0, true).p.rows.length === 3);
  }

  section('4. Официалният обект: гостите от подадения работен обект влизат, с промените');
  {
    // снимката на Кърджали за Иван (от реален екран), после — като гост в „Шумен“
    const k = env(ADM, {});
    await load(k);
    const ksnap = await file(k);
    const guestRow = Object.assign({}, ksnap.rows.filter(r => r.staff_id === 'st-1')[0], { staff_id: 'g-1', full_name: 'Гост Гостев', short_name: 'ГОСТ' });
    const gch = { id: 'c-g', month_id: 'm-k', staff_id: 'g-1', day: 3, planned_letter: 'П', planned_code: null, actual: 'Б', reason: 'болен', trz_done: false };
    const off = { elsewhere: {}, guests: [{ store: 'Кърджали', status: 'submitted', submitted_by_name: 'Управител К', rows: [guestRow], changes: [gch] }], missing: [], choices: null };
    const h = env(MGR, { official: off });
    await load(h);
    const gb = h.doc.getElementById('gr-off-guests');
    ok('таблица само за четене: Гост Гостев, Кърджали, подаден', !!gb && /Гост Гостев/.test(gb.textContent) && /Кърджали/.test(gb.textContent) && /подаден/.test(gb.textContent) && !gb.querySelector('button, input, select'));
    const gtr = gb && gb.querySelector('.gr-off-guest'), gH = h.w.GrafikEngine.officialTotals(h.w.GrafikEngine.prepare(h.w.grData.setup || {}), h.w.grCalc.month, guestRow.codes, +guestRow.hours_per_day || 8).hours;
    ok('гостът: Офиц. ч. — от кодовете на снимката (11.12.2026)', !!gtr && gtr.children[4].textContent.indexOf(h.w.grHrsTxt(gH)) === 0, gtr && gtr.children[4].textContent + ' / ' + gH);
    const m = h.w.grExportModel();
    ok('Excel (чернова) — тримата и гостът, азбучно (18.12.2026: гостът не е отделно накрая)', names(m).join() === 'Гост Гостев,Иван Иванов,Мария Петрова,Петър Петров', names(m).join());
    await file(h);
    const m2 = h.w.grExportModel();
    ok('Excel (подаден) — гостът е вътре, по азбука', names(m2).indexOf('Гост Гостев') === 0, names(m2).join());
    const pm = h.w.grPresenceModel();
    const g = pm.p.rows.filter(r => r.name === 'Гост Гостев')[0];
    ok('присъствената — гостът, с промяната му (Б на 3-ти)', !!g && g.cells[2] && /Б/.test(String(g.cells[2].v)), g && JSON.stringify(g.cells[2]));
    ok('без missing — не спира', (pm.missing || []).length === 0 && !h.w.grPresenceBlocked(pm));
  }

  section('5. Официалният обект: работният НЕ е подаден → Excel за ТРЗ и присъствената спират с текст');
  {
    const off = { elsewhere: {}, guests: [], missing: [{ store: 'Враца', staff_id: 'g-9', name: 'Липсващ Човек' }], choices: null };
    const h = env(MGR, { official: off });
    await load(h);
    const mr = h.doc.querySelector('#gr-off-guests .gr-off-miss');
    ok('над мрежата — червен ред „не е подаден“', !!mr && /Липсващ Човек/.test(mr.textContent) && /Враца/.test(mr.textContent));
    const m = h.w.grExportModel();
    const t = '„Враца“ не е подаден за месеца — Липсващ Човек липсва (официално в „Кърджали“).';
    ok('Excel (модел) — blocking с текста кой липсва', m.blocking.indexOf(t) >= 0, m.blocking.join(' | '));
    h.w.grExportTrz(); await ticks(2);
    const iss = h.doc.getElementById('gr-export-issues');
    ok('📥 Excel за ТРЗ → „⛔ … не може да се направи“ с реда', !!iss && iss.textContent.indexOf(t) >= 0);
    h.w.closeModal && h.w.closeModal('gr-export-modal');
    await file(h);
    const pm = h.w.grPresenceModel();
    ok('присъствената — спира (grPresenceBlocked)', (pm.missing || [])[0] === t && h.w.grPresenceBlocked(pm) === true);
  }

  section('6. Без official (стар grafik-api / преди миграцията) — както досега');
  {
    const h = env(ADM, {});
    await load(h);
    ok('без ред над мрежата и без таблица', !h.doc.getElementById('gr-off-note') && !h.doc.getElementById('gr-off-guests'));
    const m = h.w.grExportModel();
    ok('Excel — и тримата, без note', names(m).length === 3 && !m.note);
    h.w.grStaffOpen('st-1'); await ticks(2);
    ok('„✏️ Служител“ — без полето', !h.doc.getElementById('gr-sf-official'));
  }

  section('7. ZIP с одобрените: официалният обект не е одобрен → бележка в ПРОПУСНАТИ.txt');
  {
    const h = env(ADM, { official: ELSE() });
    await load(h);
    await file(h);
    h.S.status = 'approved';
    h.w.grOverview = { stores: [{ store: 'Кърджали', status: 'approved' }] };
    const zips = [];
    h.w.grWithJSZip = () => Promise.resolve(function FakeZip() { const files = {}; this.file = (n, d) => { files[n] = d; }; this.generateAsync = () => { zips.push(files); return Promise.resolve({ size: 1 }); }; });
    h.w.grWithExcelJS = () => Promise.resolve(ExcelJS);
    h.w.grDownloadBlob = () => {};
    await guard('grZipApproved', () => h.w.grZipApproved()); await ticks(30); await new Promise(r => setTimeout(r, 300)); await ticks(10);
    const z = zips[0] || {};
    ok('ПРОПУСНАТИ.txt — „1 служител е официално в „Шумен“, който не е одобрен“', /1 служител е официално в „Шумен“, който не е одобрен/.test(z['ПРОПУСНАТИ.txt'] || ''), Object.keys(z).join() + ' / ' + (z['ПРОПУСНАТИ.txt'] || ''));
  }

  section('8. Печатът „🖨 Промени за подпис“ — като присъствената: гостите влизат, нашите официално другаде — не');
  {
    const ch = (id, sid, day, reason) => ({ id, month_id: 'm-1', staff_id: sid, day, planned_letter: 'П', planned_code: null, actual: 'Б', reason, trz_done: false });
    const guestRow = { staff_id: 'g-1', full_name: 'Гост Гостев', short_name: 'ГОСТ', codes: [], official: 0, target: 0, diff: 0 };
    const off = { elsewhere: { 'st-1': 'Шумен' }, guests: [{ store: 'Враца', status: 'submitted', submitted_by_name: 'Управител В', rows: [guestRow], changes: [ch('c-g', 'g-1', 5, 'болничен на госта')] }], missing: [], choices: null };
    const h = env(MGR, { official: off, changes: [ch('c-1', 'st-1', 3, 'болничен на Иван'), ch('c-2', 'st-2', 4, 'болничен на Мария')] });
    await load(h);
    await file(h);
    h.w.grView = 'changes'; h.w.grRender(); await ticks(4);
    ok('„✎ Промени“ (екранът) — по работния обект: и Иван, и Мария, без госта', /болничен на Иван/.test(h.doc.getElementById('gr-changes').textContent) && !/болничен на госта/.test(h.doc.getElementById('gr-changes').textContent));
    h.w.grPrintChanges(); await ticks(2);
    const tb = h.doc.getElementById('grc-tbl'), tx = tb ? tb.textContent : '';
    ok('печатът — промяната на госта, с „(работи в „Враца“)“', /болничен на госта/.test(tx) && tx.indexOf('Гост Гостев (работи в „Враца“)') >= 0, tx);
    ok('печатът — Мария да, Иван (официално в Шумен) — не', /болничен на Мария/.test(tx) && !/болничен на Иван/.test(tx), tx);
    ok('редът — по ден: Мария (4-ти), гостът (5-ти)', tb && tb.querySelectorAll('tbody tr').length === 2 && /Мария/.test(tb.querySelectorAll('tbody tr')[0].textContent));
    // само гостите имат промени → бутонът пак е там
    const h2 = env(MGR, { official: off, changes: [ch('c-1', 'st-1', 3, 'болничен на Иван')] });
    await load(h2); await file(h2);
    h2.w.grView = 'changes'; h2.w.grRender(); await ticks(4);
    ok('собствени промени само на Иван (официално другаде) + госта → бутонът „🖨 Промени за подпис“ е там', /Промени за подпис/.test(h2.doc.getElementById('gr-changes').innerHTML));
    // без official — печатът както досега
    const h3 = env(MGR, { changes: [ch('c-1', 'st-1', 3, 'болничен на Иван')] });
    await load(h3); await file(h3);
    h3.w.grPrintChanges(); await ticks(2);
    ok('без official — Иван е в печата', /болничен на Иван/.test((h3.doc.getElementById('grc-tbl') || {}).textContent || ''));
  }

  report();
})();
