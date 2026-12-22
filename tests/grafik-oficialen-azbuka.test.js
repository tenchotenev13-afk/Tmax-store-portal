/* Работен график — официалният график по АЗБУЧЕН ред (решение на Тенчо 18.12.2026, по файла на ТРЗ
   за Кърджали): 👁 Официален график, 📥 Excel за ТРЗ, 🖨 Печат, 🖨 Присъствена (и към днес), 📥 Присъствена
   Excel и 📤 Месечен отчет по хора — по трите имена (localeCompare 'bg'). Гостите и майчинството — вътре в
   общия списък (maternityLast от 11.12 остава само в „✎ Буквите“). Двата договора на един човек — един до
   друг, първият, после вторият. Картата с гостите над мрежата остава отделна. „✎ Буквите“ — по реда на
   персонала, както досега.
   Данните нарочно НЕ са по азбучен ред: sort_order Яна → Борис (майчинство) → Георги (2 договора, вторият
   записан ПРЕДИ първия) → Ангел; гост Виктор.
   node tests/grafik-oficialen-azbuka.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, ticks, realClick } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));
const SETUP11 = ET.setups['2026-11'];
const ExcelJS = require(path.join(ROOT, 'node_modules', 'exceljs'));

const MGR = { id: 'u-mgr', email: 'mgr.k@temax.bg', display_name: 'Управител Кърджали', role: 'manager', store_name: 'Кърджали' };
const SETUP = Object.assign({}, SETUP11, { missing: [], extra_days: [], day_codes: [], sectors: [],
  company: { name: 'ТЕМАКС ЮГ ЕООД', eik: '202885071', addr: 'София' }, store: { blank_name: 'Темакс – Кърджали' }, approver: 'Теодор Тенев' });
const HEADER = { company_name: 'ТЕМАКС ЮГ ЕООД', company_eik: '202885071', company_addr: 'София', store_blank_name: 'Темакс', approver: 'Теодор Тенев', compiled_by: 'Управител' };

const STAFF = () => [
  { id: 'st-ya', store_name: 'Кърджали', short_name: 'ЯНА', full_name: 'Яна Янева', hours_per_day: 8, sort_order: 10, left_on: null },
  { id: 'st-bo', store_name: 'Кърджали', short_name: 'БОРИС', full_name: 'Борис Борисов', hours_per_day: 8, sort_order: 20, left_on: null, maternity_from: '2026-10-01', maternity_to: null },
  // реалните двойки (Враца, Троян): еднакво име и еднакъв sort_order — вторият е записан първи
  { id: 'st-g2', store_name: 'Кърджали', short_name: 'ГЕОРГИ', full_name: 'Георги Георгиев', contract_title: 'касиер', hours_per_day: 4, sort_order: 30, left_on: null, pair_id: 'pr-1', pair_part: 2 },
  { id: 'st-g1', store_name: 'Кърджали', short_name: 'ГЕОРГИ', full_name: 'Георги Георгиев', contract_title: 'продавач', hours_per_day: 4, sort_order: 30, left_on: null, pair_id: 'pr-1', pair_part: 1 },
  { id: 'st-an', store_name: 'Кърджали', short_name: 'АНГЕЛ', full_name: 'Ангел Ангелов', hours_per_day: 8, sort_order: 40, left_on: null }
];
const ORDER = ['Ангел Ангелов', 'Борис Борисов', 'Виктор Викторов', 'Георги Георгиев', 'Георги Георгиев', 'Яна Янева'];

function env(opt) {
  opt = opt || {};
  const S = { staff: STAFF(), official: opt.official, snapshot: null, status: 'draft', changes: [] };
  const letters = {};
  S.staff.forEach(s => { letters[s.id] = s.maternity_from || s.pair_part === 2 ? new Array(30).fill('') : new Array(30).fill('П'); });
  S.handle = (u, b) => {
    switch (b.action) {
      case 'me': return { status: 200, body: { ok: true, kind: 'manager', can_admin: false, name: u.display_name, email: u.email, unlocked: true, stores: [{ name: 'Кърджали', can_edit: true, in_scope: true }] } };
      case 'load_month': {
        const filed = S.status !== 'draft';
        const body = { ok: true, store: b.store, month: b.month + '-01', can_edit: !filed, can_reopen: false, status: S.status,
          month_row: filed ? { id: 'm-1', store_name: b.store, month: b.month + '-01', status: S.status, submitted_by_name: 'Управител', snapshot: S.snapshot } : null,
          staff: S.staff.slice(), rows: S.staff.map(s => ({ staff_id: s.id, letters: letters[s.id].slice(), locked: {} })), prev_rows: [], setup: SETUP };
        if (S.official !== undefined) body.official = JSON.parse(JSON.stringify(S.official));
        return { status: 200, body };
      }
      case 'changes_list': return { status: 200, body: { ok: true, rows: S.changes.slice(), names: {}, trip_stores: [] } };
    }
    return { status: 200, body: { ok: true } };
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
  h.w.grMonth = '2026-11';
  h.S = S;
  return h;
}
async function load(h) { await guard('loadGrafik() не хвърля', () => h.w.loadGrafik()); await ticks(6); }
async function file(h) {
  const snap = h.w.grSnapshot();
  snap.header = HEADER;
  h.S.snapshot = JSON.parse(JSON.stringify(snap));
  h.S.status = 'submitted';
  await h.w.grLoadMonth(); await ticks(6);
}
const names = m => m.rows.map(r => r.name);
const gridIds = d => [...d.querySelectorAll('#gr-grid tbody tr[id^="gr-row-"]')].map(tr => tr.id.replace('gr-row-', ''));
/* Редът на имената в текст (печат / Excel клетки): позицията на всяко следващо срещане. */
function orderIn(text, list) {
  let from = 0; const pos = [];
  for (const n of list) { const i = text.indexOf(n, from); pos.push(i); if (i < 0) return pos; from = i + n.length; }
  return pos;
}
const inOrder = (text, list) => orderIn(text, list).every(i => i >= 0);
const cellsText = wb => { const out = []; wb.worksheets[0].eachRow(r => r.eachCell(c => { if (typeof c.value === 'string') out.push(c.value); })); return out.join('\n'); };

/* Гостът: снимката на Виктор от реален екран (друг обект), после — като гост в Кърджали. */
async function guestOfficial() {
  const g = env({});
  await load(g);
  await file(g);
  const row = Object.assign({}, g.S.snapshot.rows.filter(r => r.staff_id === 'st-ya')[0], { staff_id: 'g-vi', full_name: 'Виктор Викторов', short_name: 'ВИКТОР', contract_title: 'продавач' });
  return { elsewhere: {}, guests: [{ store: 'Шумен', status: 'submitted', submitted_by_name: 'Управител Ш', rows: [row], changes: [] }], missing: [], choices: null };
}

(async () => {
  const OFF = await guestOfficial();

  section('1. Чернова: 👁 Официален график на екрана — азбучно, двойката една до друга, без групи; гостът — в картата');
  {
    const h = env({ official: OFF });
    await load(h);
    const d = h.doc, W = h.w;
    const work = gridIds(d);
    ok('„✎ Буквите“ — по реда на персонала (Яна, Георги, Ангел); майчинството и вторият договор — извън мрежата', work.join() === 'st-ya,st-g1,st-an', work.join());
    realClick(W, d.getElementById('gr-official-btn')); await ticks(2);
    const ids = gridIds(d);
    ok('официален — Ангел, Борис (майчинство), Георги 1, Георги 2, Яна', ids.join() === 'st-an,st-bo,st-g1,st-g2,st-ya', ids.join());
    ok('официален — без заглавия на групи', !d.querySelector('#gr-grid tr.gr-grp'));
    ok('гостът — отделна карта над мрежата, само за четене (решение 2)', !!d.getElementById('gr-off-guests') && /Виктор Викторов/.test(d.getElementById('gr-off-guests').textContent) && !d.getElementById('gr-row-g-vi'));
    // сектори включени — официалният пак е един азбучен списък
    W.grGroupBy = 'sector'; W.grRecalc(); W.grRender(); await ticks(1);
    ok('официален при „по сектори“ — пак азбучно, без групи', gridIds(d).join() === 'st-an,st-bo,st-g1,st-g2,st-ya' && !d.querySelector('#gr-grid tr.gr-grp'), gridIds(d).join());
    ok('официален при „по сектори“ — без червените колони на сектора (А5) по разпръснатите редове', W.grRowCtx().grp === false && !d.querySelector('#gr-grid td.gr-secgap'));
    if (!W.grMoreOpen()) { W.grToggleMore(); await ticks(1); }
    ok('официален при „по сектори“ — „на смяна: <сектор>“ под „▸ още“ (покритието не изчезва)', d.querySelectorAll('#gr-grid tr[id^="gr-foot-sec-"]').length > 0, d.querySelectorAll('#gr-grid tr[id^="gr-foot-sec-"]').length);
    // съименници: две двойки с едно име + още един — всяка двойка заедно, първи → втори
    const keep = W.grData.staff;
    W.grData.staff = [{ id: 'a2', pair_id: 'A', pair_part: 2, full_name: 'Х' }, { id: 'b1', pair_id: 'B', pair_part: 1, full_name: 'Х' }, { id: 'a1', pair_id: 'A', pair_part: 1, full_name: 'Х' }, { id: 'b2', pair_id: 'B', pair_part: 2, full_name: 'Х' }, { id: 'c', full_name: 'Х' }];
    const ns = W.grAlphaSort(['a2', 'c', 'b1', 'a1', 'b2'], () => 'Х', id => id).join();
    W.grData.staff = keep;
    ok('съименници — всяка двойка заедно (първи, после втори)', ns === 'c,a1,a2,b1,b2', ns);
    realClick(W, d.getElementById('gr-official-btn')); await ticks(2);
    ok('обратно в „✎ Буквите“ по сектори — групите се връщат', !!d.querySelector('#gr-grid tr.gr-grp'));

    const m = W.grExportModel();
    ok('📥 Excel за ТРЗ / 🖨 Печат (модел, чернова) — азбучно, гостът и майчинството вътре', names(m).join() === ORDER.join(), names(m).join());
    const g = m.rows.filter(r => r.name === 'Георги Георгиев');
    ok('двойката — първо „продавач“ (първи договор), после „касиер“', g.length === 2 && g[0].title === 'продавач' && g[1].title === 'касиер', g.map(r => r.title).join());
    ok('Excel файлът — имената в азбучен ред', inOrder(cellsText(W.grBuildTrzWorkbook(m, ExcelJS)), ORDER));
    W.grPrintGrafik(); await ticks(2);
    const pt = (d.getElementById('grp-tbl') || {}).textContent || '';
    ok('🖨 Печат — имената в азбучен ред', inOrder(pt, ORDER), JSON.stringify(orderIn(pt, ORDER)));
  }

  section('2. Подаден: Excel за ТРЗ, присъствената (и към днес), Присъствена Excel — азбучно');
  {
    const h = env({ official: OFF });
    await load(h);
    await file(h);
    const W = h.w, d = h.doc;
    ok('снимката (по реда на персонала) — първият договор ПРЕДИ втория', (() => { const s = h.S.snapshot.rows.map(r => r.staff_id); return s.indexOf('st-g1') < s.indexOf('st-g2'); })());
    const m = W.grExportModel();
    ok('Excel за ТРЗ (снимка) — азбучно', names(m).join() === ORDER.join(), names(m).join());
    const pm = W.grPresenceModel(), pn = pm.p.rows.map(r => r.name);
    ok('🖨 Присъствена (модел) — азбучно, с госта и майчинството', pn.join() === ORDER.join(), pn.join());
    ok('присъствената — двойката: продавач, после касиер', pm.p.rows.filter(r => r.name === 'Георги Георгиев').map(r => r.title).join() === 'продавач,касиер', pm.p.rows.map(r => r.title).join());
    ok('Присъствена към днес (модел с upTo) — азбучно', W.grPresenceModel(15).p.rows.map(r => r.name).join() === ORDER.join());
    ok('📥 Присъствена Excel — имената в азбучен ред', inOrder(cellsText(W.grBuildPresenceWorkbook(pm, ExcelJS)), ORDER));
    W.grPrintPresence(); await ticks(2);
    const pp = (d.getElementById('mod-print') || {}).textContent || '';
    ok('🖨 Присъствена (печат) — имената в азбучен ред', inOrder(pp, ORDER), JSON.stringify(orderIn(pp, ORDER)));
    const own = W.grPresenceModel(0, true).p.rows.map(r => r.name);
    ok('ПРОВЕРКАТА под „Промени“ (вътрешна, own) — както досега: майчинството последно', own[own.length - 1] === 'Борис Борисов', own.join());
  }

  section('2б. Стара снимка (подадена преди 18.12) — вторият договор е ПРЕДИ първия: изходите пак ги нареждат');
  {
    const h = env({ official: OFF });
    await load(h);
    const snap = h.w.grSnapshot(); snap.header = HEADER;
    const i1 = snap.rows.findIndex(r => r.staff_id === 'st-g1'), i2 = snap.rows.findIndex(r => r.staff_id === 'st-g2');
    const t = snap.rows[i1]; snap.rows[i1] = snap.rows[i2]; snap.rows[i2] = t;   // както в Враца / Троян преди поправката
    h.S.snapshot = JSON.parse(JSON.stringify(snap)); h.S.status = 'submitted';
    await h.w.grLoadMonth(); await ticks(6);
    ok('(условие) в снимката вторият е преди първия', (() => { const s = h.S.snapshot.rows.map(r => r.staff_id); return s.indexOf('st-g2') < s.indexOf('st-g1'); })());
    const m = h.w.grExportModel();
    ok('Excel за ТРЗ — продавач (първи), после касиер', m.rows.filter(r => r.name === 'Георги Георгиев').map(r => r.title).join() === 'продавач,касиер', m.rows.map(r => r.title).join());
    const pm = h.w.grPresenceModel();
    ok('присъствената — продавач (първи), после касиер', pm.p.rows.filter(r => r.name === 'Георги Георгиев').map(r => r.title).join() === 'продавач,касиер');
  }

  section('3. 📤 Месечен отчет по хора — двата договора: първият, после вторият');
  {
    const h = env({});
    await load(h);
    const st = STAFF();
    const data = { stores: [{ store: 'Кърджали', company: 'ТЕМАКС ЮГ ЕООД', filed: false, status: null, setup: SETUP, staff: st, rows: [] }], egn: {} };
    const pm = h.w.grPeopleModel(data, '2026-11');
    const nm = pm.rows.map(r => r[3]), tt = pm.rows.map(r => r[5]);
    ok('по азбука: Ангел, Борис, Георги, Георги, Яна', nm.join() === 'Ангел Ангелов,Борис Борисов,Георги Георгиев,Георги Георгиев,Яна Янева', nm.join());
    ok('Георги — „продавач“ (първи), после „касиер“ (втори)', tt[2] === 'продавач' && tt[3] === 'касиер', tt.join());
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
