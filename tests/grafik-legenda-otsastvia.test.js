/* Работен график — легендата на отсъствията под ОФИЦИАЛНИЯ график (ТРЗ, 23.12.2026; сесия grafik-legenda-otsastvia):
   всички кодове от ВТР с kind = 'absence' и легенда, по sort_order — не фиксиран списък О / Н / Б; и неползваните в
   месеца (както в бланката); код, който го няма в таблицата, не се измисля. Excel за ТРЗ, печатът (истински клик),
   чернова и ПОДАДЕН месец (снимката е без легенда — строи се при всяко сваляне).
   И: новите редове не променят изчислението; „С“ / „Д“ / „А“ от поправка на ТРЗ излизат в присъствената с буквата си.
   node tests/grafik-legenda-otsastvia.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, ticks, realClick } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));
const E = require(path.join(ROOT, 'grafik-engine.js'));
const ExcelJS = require(path.join(ROOT, 'node_modules', 'exceljs'));

const MGR = { id: 'u-mgr', email: 'mgr.k@temax.bg', display_name: 'Управител Кърджали', role: 'manager', store_name: 'Кърджали' };
const HEADER = { company_name: 'ТЕМАКС ЮГ ЕООД', company_eik: '202885071', company_addr: 'София', store_blank_name: 'Темакс', approver: 'Теодор Тенев', compiled_by: 'Управител' };
const abs = (code, legend, so) => ({ code, hours: null, kind: 'absence', seasons: null, legend, sort_order: so, start_time: null, end_time: null });
const NEW4 = [abs('Майч', 'МАЙЧИНСТВО', 213), abs('С', 'САМООТЛЪЧКА', 214), abs('Д', 'ИЗПЪЛНЕНИЕ НА ДЪРЖАВНИ ЗАДЪЛЖЕНИЯ', 215), abs('А', 'С РАЗРЕШЕНИЕ НА АДМИНИСТРАЦИЯТА', 216)];
const SO = { 'О': 210, 'Н': 211, 'Б': 212 };
const oldCodes = () => ET.setups['2026-11'].codes.map((c, i) => Object.assign({}, c, { sort_order: SO[c.code] || i }));
const ALL = ['О – ПЛАТЕН ГОДИШЕН ОТПУСК', 'Н – НЕПЛАТЕН ГОДИШЕН ОТПУСК', 'Б – ОТПУСК ПО БОЛЕСТ', 'М – МАЙЧИНСТВО', 'С – САМООТЛЪЧКА',
  'Д – ИЗПЪЛНЕНИЕ НА ДЪРЖАВНИ ЗАДЪЛЖЕНИЯ', 'А – С РАЗРЕШЕНИЕ НА АДМИНИСТРАЦИЯТА'];
const mkSetup = codes => Object.assign({}, ET.setups['2026-11'], { codes, missing: [], extra_days: [], day_codes: [], sectors: [],
  company: { name: 'ТЕМАКС ЮГ ЕООД', eik: '202885071', addr: 'София' }, store: { blank_name: 'Темакс – Кърджали' }, approver: 'Теодор Тенев' });
/* Ноември 2026: 1-ви е неделя. */
const wd = () => Array.from({ length: 30 }, (_, i) => (i % 7 === 0 || i % 7 === 6 ? '' : 'П'));
const STAFF = [
  { id: 'st-1', store_name: 'Кърджали', short_name: 'ИВАН', full_name: 'Иван Иванов', hours_per_day: 8, sort_order: 10, left_on: null },
  { id: 'st-2', store_name: 'Кърджали', short_name: 'МАРИЯ', full_name: 'Мария Петрова', hours_per_day: 8, sort_order: 20, left_on: null, maternity_from: '2026-10-01', maternity_to: null }
];

async function env(codes) {
  const S = { status: 'draft', snapshot: null, fixes: [], setup: mkSetup(codes) };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: MGR, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  h.w.localStorage.setItem('gr-grid-group', 'flat');
  h.w.localStorage.setItem('gr-official', '1');
  const orig = h.w.fetch;
  const handle = b => {
    if (b.action === 'me') return { ok: true, kind: 'manager', can_admin: false, name: MGR.display_name, email: MGR.email, unlocked: true, stores: [{ name: 'Кърджали', can_edit: true, in_scope: true }] };
    if (b.action === 'load_month') return { ok: true, store: b.store, month: b.month + '-01', can_edit: S.status === 'draft', can_reopen: false, status: S.status,
      month_row: S.status === 'draft' ? null : { id: 'm-1', store_name: b.store, month: b.month + '-01', status: S.status, snapshot: S.snapshot },
      staff: STAFF.map(s => Object.assign({}, s)), rows: STAFF.map(s => ({ staff_id: s.id, letters: s.maternity_from ? new Array(30).fill('') : wd(), locked: {} })), prev_rows: [], setup: S.setup,
      fixes: S.fixes.slice(), fix_names: {}, can_fix: false };
    if (b.action === 'changes_list') return { ok: true, rows: [], changes: [], names: {}, trip_stores: [] };
    return { ok: true };
  };
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const r = handle(JSON.parse(init.body));
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(r) });
  };
  h.w.grMonth = '2026-11';
  h.S = S;
  await guard('loadGrafik() не хвърля', () => h.w.loadGrafik()); await ticks(6);
  return h;
}
async function file(h) {
  const snap = h.w.grSnapshot(); snap.header = HEADER;
  h.S.snapshot = JSON.parse(JSON.stringify(snap)); h.S.status = 'approved';
  await h.w.grLoadMonth(); await ticks(6);
}
const absOf = h => Array.from(h.w.grExportModel().legend[2].items);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function excelAbs(h) {
  const ws = h.w.grBuildTrzWorkbook(h.w.grExportModel(), ExcelJS).worksheets[0], out = [];
  ws.eachRow(r => { const v = r.getCell(1).value; if (typeof v === 'string' && ALL.concat(['Х – ']).some(t => v.split(' – ')[0] === t.split(' – ')[0]) && v.indexOf(' – ') > 0) out.push(v); });
  return out;
}
async function printAbs(h) {
  realClick(h.w, h.doc.getElementById('gr-print-btn')); await ticks(3);
  const leg = h.doc.getElementById('grp-legend');
  const out = leg ? Array.from(leg.children).map(d => d.textContent).filter(t => ALL.some(a => a.split(' – ')[0] === t.split(' – ')[0])) : null;
  h.w.showModule('grafik'); await ticks(6);
  return out;
}

(async () => {
  section('1. Чернова: всичките седем, по sort_order (кодовете идват разбъркани)');
  {
    const h = await env(NEW4.slice().reverse().concat(oldCodes().reverse()));
    ok('Excel моделът: О, Н, Б, М (майчинство, 23.12.2026), С, Д, А', same(absOf(h), ALL), absOf(h).join(' | '));
    ok('…„С“, „Д“, „А“ не са ползвани в месеца, а са в легендата', !h.w.grCalc.rows.some(r => r.codes.some(c => ['С', 'Д', 'А'].indexOf(c) >= 0)));
    ok('самият Excel файл — същите редове, в същия ред', same(excelAbs(h), ALL), excelAbs(h).join(' | '));
    const p = await printAbs(h);
    ok('печатът на официалния (клик) — същото', same(p, ALL), String(p && p.join(' | ')));
    ok('setup.codes не е пренареден от легендата', h.w.grData.setup.codes[0].code === 'А');
  }
  section('2. Без кода в таблицата — не се измисля; без легенда — не излиза');
  {
    const h = await env(oldCodes());
    ok('само О, Н, Б (Мария е в майчинство — „Майч“ е в клетките)', same(absOf(h), ALL.slice(0, 3)) && h.w.grCalc.rows.some(r => r.codes.indexOf('Майч') >= 0), absOf(h).join(' | '));
    ok('печатът — същото', same(await printAbs(h), ALL.slice(0, 3)));
    const h2 = await env(oldCodes().concat([NEW4[0], Object.assign({}, NEW4[1], { legend: null }), Object.assign({}, NEW4[2], { legend: '' })]));
    ok('код с празна легенда се пропуска', same(absOf(h2), ALL.slice(0, 4)), absOf(h2).join(' | '));
  }
  section('3. Подаден месец: снимката е отпреди кодовете, легендата е пълна');
  {
    const h = await env(oldCodes());
    await file(h);
    ok('преди миграцията — О, Н, Б', same(absOf(h), ALL.slice(0, 3)));
    const before = JSON.stringify(h.w.grExportModel().rows);
    h.S.setup = mkSetup(oldCodes().concat(NEW4));
    await h.w.grLoadMonth(); await ticks(6);
    const m = h.w.grExportModel();
    ok('същата снимка, новите кодове → всичките седем', !m.draft && same(absOf(h), ALL), absOf(h).join(' | '));
    ok('…редовете (дни, часове, клетки, спиране) са същите', JSON.stringify(m.rows) === before && m.blocking.length === 0, m.blocking.join(' | '));
    ok('печатът на подадения — същото', same(await printAbs(h), ALL));
  }
  section('4. Новите кодове не променят изчислението');
  {
    const A = E.prepare(mkSetup(oldCodes())), B = E.prepare(mkSetup(oldCodes().concat(NEW4)));
    const M = E.monthInfo('2026-11', []), Ls = ['', 'П', 'В', 'ЛД', 'ЗД', 'М', 'К', 'О', 'Б', 'НО', '9', '4', 'С', 'Д', 'А'];
    let seed = 7, bad = 0, n = 0; const rnd = k => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % k; };
    for (let i = 0; i < 200; i++) {
      const st = { id: 's', hours_per_day: [8, 8, 6, 4][i % 4], maternity_from: i % 5 ? null : '2026-11-10', maternity_to: null };
      const L = Array.from({ length: 30 }, () => Ls[rnd(Ls.length)]);
      const go = P => JSON.stringify(E.computeRow(P, M, st, L, {}));
      n++; if (go(A) !== go(B)) bad++;
    }
    ok('computeRow: ' + n + ' случайни реда — без разлика', n === 200 && bad === 0, 'различни: ' + bad);
  }
  section('5. Поправка на ТРЗ с новите кодове → присъствената с буквата, не „0“');
  {
    const S = mkSetup(oldCodes().concat(NEW4));
    const h = await env(S.codes);
    const list = h.w.grFixCodes(S, 8, false, '2026-11-02');
    ok('ТРЗ може да избере и четирите', ['Майч', 'С', 'Д', 'А'].every(c => list.indexOf(c) >= 0), list.join(','));
    [['С', 'С'], ['Д', 'Д'], ['А', 'А'], ['Майч', 'М'], ['О', 'О'], ['Б', 'Б'], ['Н', 'Н']].forEach(x => {
      const codes = new Array(30).fill(''); codes[1] = 'Д1/З'; codes[2] = x[0];
      const r = E.presence(S, '2026-11', [{ staff_id: 'a', hours_per_day: 8, codes }], []).rows[0];
      ok('„' + x[0] + '“ → „' + x[1] + '“, брои се в колоната си, не е работен ден', r.cells[2].v === x[1] && r[x[1]] === 1 && r.days === 1 && r.hours === 8 && r.maxIn7 === 1 && r.issues.length === 0,
        JSON.stringify([r.cells[2].v, r[x[1]], r.days, r.hours, r.maxIn7, r.issues]));
    });
  }
  section('5б. Excel: поправка „С“ не е работен ден и във формулата за човекодните');
  {
    const h = await env(oldCodes().concat(NEW4));
    await file(h);
    h.S.fixes = [{ id: 'f1', month_id: 'm-1', staff_id: 'st-1', day: 2, code: 'С', prev_code: 'Д1/З', reason: 'проба', created_by: 'x', updated_by: 'x', created_at: '2026-12-23T08:00:00Z', updated_at: '2026-12-23T08:00:00Z' }];
    await h.w.grLoadMonth(); await ticks(6);
    const m = h.w.grExportModel(), ws = h.w.grBuildTrzWorkbook(m, ExcelJS).worksheets[0];
    const i = m.rows.findIndex(r => r.name === 'Иван Иванов'), v = ws.getCell('AH' + (12 + i)).value;
    /* Формулата се смята наистина: непразните клетки минус изброените "<>код". */
    const out = Array.from(v.formula.matchAll(/"<>([^"]+)"/g)).map(x => x[1]);
    const n = Array.from({ length: 30 }, (_, d) => ws.getRow(12 + i).getCell(4 + d).value).filter(c => c && out.indexOf(c) < 0).length;
    ok('кодът „С“ е в клетката', ws.getRow(12 + i).getCell(5).value === 'С' && m.blocking.length === 0, m.blocking.join(' | '));
    ok('формулата, сметната по клетките = записания резултат = 20', n === v.result && n === 20, JSON.stringify([n, v]));
    ok('изключени са всичките седем отсъствия', same(out.slice().sort(), ['О', 'Н', 'Б', 'М', 'С', 'Д', 'А'].sort()), out.join(','));
  }
  section('6. Миграцията: четирите кода след „Б“, rollback с пазач');
  {
    const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/^--.*$/gm, '');
    const up = rd('grafik-otsastvia-kodove-data.sql'), down = rd('grafik-otsastvia-kodove-data-down.sql');
    NEW4.forEach((c, i) => {
      ok('„' + c.code + '“ — ' + c.legend + ', място ' + (i + 1), new RegExp('\\(' + (i + 1) + ",\\s*'" + c.code + "',\\s*'" + c.legend + "'\\)").test(up) && new RegExp("\\('" + c.code + "', '" + c.legend + "'\\)").test(down));
    });
    ok('без дублиране (not exists) и kind absence без часове', /where not exists \(select 1 from public\.grafik_vtr_codes x where x\.vtr_id = b\.vtr_id and x\.code = v\.code\)/.test(up) && /v\.code, null, 'absence', null, v\.legend, b\.so \+ v\.n/.test(up));
    ok('rollback-ът спира при поправки с тези кодове', down.indexOf('grafik_official_fixes') > 0 && down.indexOf('raise exception') > 0 && down.indexOf('raise exception') < down.indexOf('delete from public.grafik_vtr_codes'));
  }
  report();
})();
