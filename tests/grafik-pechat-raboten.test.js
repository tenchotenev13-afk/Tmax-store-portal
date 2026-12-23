/* Работен график — „🖨 Печат“ печата ГЛЕДАНИЯ изглед (22.12.2026, решение на Тенчо): „✎ Буквите“ → работният
   (буквите, по реда на екрана, със секторите, без „Часове“ / „Цел“, с мащаб по броя редове, не е за ТРЗ), „👁 Официален график“ → официалният,
   както досега. Истински клик по бутона; клетките на печата се сверяват с мрежата на екрана.
   Данните нарочно НЕ са по азбучен ред: Склад (Яна, Георги с 2 договора) → Каса (Ангел, Вера) → Борис (майчинство).
   node tests/grafik-pechat-raboten.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, ticks, realClick } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));

const MGR = { id: 'u-mgr', email: 'mgr.k@temax.bg', display_name: 'Управител Кърджали', role: 'manager', store_name: 'Кърджали' };
const HEADER = { company_name: 'ТЕМАКС ЮГ ЕООД', company_eik: '202885071', company_addr: 'София', store_blank_name: 'Темакс', approver: 'Теодор Тенев', compiled_by: 'Управител' };
const setup = () => Object.assign({}, ET.setups['2026-11'], { missing: [], day_codes: [], season_label: 'Зима 1',
  extra_days: [{ day: '2026-11-18', kind: 'holiday', name: 'Празник' }],
  sectors: [{ id: 'sec-s', name: 'Склад', sort_order: 1 }, { id: 'sec-k', name: 'Каса', sort_order: 2 }],
  company: { name: 'ТЕМАКС ЮГ ЕООД', eik: '202885071', addr: 'София' }, store: { blank_name: 'Темакс – Кърджали' }, approver: 'Теодор Тенев' });
const P = (id, short, full, sec, o) => Object.assign({ id: id, store_name: 'Кърджали', short_name: short, full_name: full, sector_id: sec, hours_per_day: 8, sort_order: 10, hired_on: null, left_on: null }, o);
const STAFF = () => [
  P('st-an', 'АНГЕЛ', 'Ангел Ангелов', 'sec-k', { sort_order: 5 }),
  P('st-ya', 'ЯНА', 'Яна Янева', 'sec-s', { sort_order: 10 }),
  P('st-g1', 'ГЕОРГИ', 'Георги Георгиев', 'sec-s', { sort_order: 20, hours_per_day: 4, contract_title: 'продавач', pair_id: 'pr-1', pair_part: 1 }),
  P('st-g2', 'ГЕОРГИ', 'Георги Георгиев', 'sec-s', { sort_order: 20, hours_per_day: 4, contract_title: 'касиер', pair_id: 'pr-1', pair_part: 2 }),
  P('st-ve', 'ВЕРА', 'Вера Верова', 'sec-k', { sort_order: 30, left_on: '2026-11-20' }),
  P('st-bo', 'БОРИС', 'Борис Борисов', 'sec-k', { sort_order: 40, maternity_from: '2026-10-01', maternity_to: null })
];
/* Ноември 2026: 1-ви е неделя. */
const wd = f => Array.from({ length: 30 }, (_, i) => (i % 7 === 0 || i % 7 === 6 ? '' : f(i)));
const LETTERS = () => ({
  'st-an': wd(i => (i === 1 ? 'ЗД' : i === 2 ? '10,5' : i === 3 ? 'О' : 'П')),
  'st-ya': wd(() => 'П'), 'st-g1': wd(() => 'П'), 'st-g2': wd(() => 'В'),
  'st-ve': wd(i => (i < 20 ? 'П' : '')), 'st-bo': new Array(30).fill('')
});

function env(opt) {
  opt = opt || {};
  const S = { staff: STAFF(), letters: LETTERS(), status: 'draft', snapshot: null, changes: [], logs: [], setup: Object.assign(setup(), opt.setup || {}) };
  if (opt.server) opt.server(S);
  S.handle = b => {
    switch (b.action) {
      case 'me': return { ok: true, kind: 'manager', can_admin: false, name: MGR.display_name, email: MGR.email, unlocked: true, stores: [{ name: 'Кърджали', can_edit: true, in_scope: true }] };
      case 'load_month': return { ok: true, store: b.store, month: b.month + '-01', can_edit: S.status === 'draft', can_reopen: false, status: S.status,
        month_row: S.status === 'draft' ? null : Object.assign({ id: 'm-1', store_name: b.store, month: b.month + '-01', status: S.status, snapshot: S.snapshot }, S.row),
        staff: S.staff.slice(), rows: S.staff.map(s => ({ staff_id: s.id, letters: S.letters[s.id].slice(), locked: {} })), prev_rows: [], setup: S.setup };
      case 'changes_list': return { ok: true, rows: S.changes.slice(), changes: S.changes.slice(), names: {}, trip_stores: [] };
      case 'log': S.logs.push(b.what);
    }
    return { ok: true };
  };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: MGR, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  if (opt.flat) h.w.localStorage.setItem('gr-grid-group', 'flat');
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const r = S.handle(JSON.parse(init.body));
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(r) });
  };
  h.w.grMonth = '2026-11';
  h.S = S;
  return h;
}
async function load(h) { await guard('loadGrafik() не хвърля', () => h.w.loadGrafik()); await ticks(6); }
async function print(h) { realClick(h.w, h.doc.getElementById('gr-print-btn')); await ticks(3); }
async function toggle(h) { realClick(h.w, h.doc.getElementById('gr-official-btn')); await ticks(2); }
const txt = e => (e ? e.textContent : '').replace(/\s+/g, ' ').trim();
const rowsOf = h => Array.from(h.doc.querySelectorAll('#grw-tbl tbody tr'));
const people = h => rowsOf(h).filter(r => r.classList.contains('grw-row'));
const nameOf = r => txt(r.children[1]).replace(/ \(.*$/, '');
const rowBy = (h, n) => people(h).filter(r => nameOf(r) === n)[0];
/* Дните на реда — без №, име (и „Сектор“ в плоския списък). Други колони няма. */
const days = (r, flat) => Array.from(r.children).slice(flat ? 3 : 2);
/* Екранът: само текстът на клетката, без отметките (✂, 🔒, ▾) — те са в span. */
const screen = h => Array.from(h.doc.querySelectorAll('#gr-grid tr[id^="gr-row-"]')).map(tr => Array.from(tr.querySelectorAll('td.gr-c')).map(td => Array.from(td.childNodes).filter(n => n.nodeType === 3).map(n => n.nodeValue).join('')).join('|'));
const printed = (h, flat) => people(h).map(r => days(r, flat).map(txt).join('|'));
const CODE = /Д\d|\/З|\/1/;

(async function () {
  section('1. Работен изглед (чернова) → работният график');
  {
    const h = env(); await load(h);
    const d = h.doc, onScreen = screen(h);
    ok('title на бутона казва РАБОТНИЯ', /РАБОТНИЯ/.test(d.getElementById('gr-print-btn').title));
    const secScreen = Array.from(d.querySelectorAll('#gr-grid tr.gr-grp')).map(r => r.getAttribute('data-sector'));
    await print(h);
    ok('показан е #mod-print с работната таблица, не официалната', d.getElementById('mod-print').style.display === 'block' && !!d.getElementById('grw-tbl') && !d.getElementById('grp-tbl'));
    const an = rowBy(h, 'АНГЕЛ');
    ok('буквите: „ЗД“, „10,5“, „О“, „П“', !!an && days(an).slice(1, 5).map(txt).join() === 'ЗД,10,5,О,П', an && days(an).slice(1, 5).map(txt).join());
    ok('без законови кодове', !CODE.test(people(h).map(r => days(r).map(txt).join(' ')).join(' ')));
    ok('клетка по клетка = мрежата на екрана, в същия ред', printed(h).length === 4 && printed(h).join('\n') === onScreen.join('\n'), printed(h).join('\n') + '\n--\n' + onScreen.join('\n'));
    ok('секторите — в реда на екрана: Склад, Каса', rowsOf(h).filter(r => r.classList.contains('grw-sec')).map(txt).join() === 'Склад,Каса' && secScreen.join() === 'Склад,Каса', secScreen.join());
    ok('хората — по сектори, не по азбука: сектор, Яна, Георги, сектор, Ангел, Вера', rowsOf(h).map(r => (r.classList.contains('grw-sec') ? '#' : nameOf(r))).join() === '#,ЯНА,ГЕОРГИ,#,АНГЕЛ,ВЕРА', rowsOf(h).map(txt).join());
    ok('заглавие: „Работен график — не е за ТРЗ“', txt(d.getElementById('grw-title')) === 'Работен график — не е за ТРЗ');
    const sub = txt(d.getElementById('grw-sub'));
    ok('обект, месец, режим, статус', /Обект: Кърджали · .*2026 г\. · режим: Зима 1 \(З1\) · статус: чернова$/.test(sub) && /ноември/i.test(sub), sub);
    const hd = txt(d.querySelector('#grw-tbl thead'));
    ok('няма колони „Часове“ / „Цел“ — нито заглавие, нито клетка: №, име и 30 дни', !/Часове|Цел/.test(hd) && d.querySelector('#grw-tbl thead tr').children.length === 32 && people(h).every(r => r.children.length === 32), hd);
    ok('редът на сектора е през цялата таблица', +d.querySelector('.grw-sec td').getAttribute('colspan') === 32);
    const ya = rowBy(h, 'ЯНА');
    ok('празник (18.11) — червен, събота / неделя — сиви: клетка и заглавие', days(ya)[17].className === 'grw-hol' && days(ya)[0].className === 'grw-we' && days(ya)[6].className === 'grw-we' && days(ya)[1].className === '' &&
      d.querySelector('#grw-tbl thead tr').children[2 + 17].className === 'grw-hol' && d.querySelector('#grw-tbl thead tr').children[2].className === 'grw-we');
    const ve = rowBy(h, 'ВЕРА');
    ok('напуска на 20.11: името е маркирано, дните след това — извън назначението', ve.querySelector('.grw-leaving') !== null && days(ve)[19].className === '' && days(ve)[23].className === 'grw-out' && !ya.querySelector('.grw-leaving'));
    ok('майчинство целия месец — под таблицата, не в нея', !rowBy(h, 'БОРИС') && txt(d.getElementById('grw-mat')) === 'В майчинство (1): БОРИС');
    ok('печатът се записва в одита', h.S.logs.join() === 'print_grafik', h.S.logs.join());
  }

  section('2. Два договора — един ред');
  {
    const h = env(); await load(h); await print(h);
    const g = people(h).filter(r => nameOf(r) === 'ГЕОРГИ');
    ok('един ред, с „(4+4 ч.)“', g.length === 1 && /\(4\+4 ч\.\)/.test(txt(g[0].children[1])));
  }

  section('3. Официален изглед → както досега');
  {
    const h = env(); await load(h); await toggle(h);
    ok('title на бутона казва ОФИЦИАЛНИЯ', /ОФИЦИАЛНИЯ/.test(h.doc.getElementById('gr-print-btn').title));
    await print(h);
    const t = h.doc.getElementById('grp-tbl');
    ok('официалната таблица, не работната', !!t && !h.doc.getElementById('grw-tbl'));
    const names = Array.from(t.querySelectorAll('tr.grp-row td.grp-name')).map(td => Array.from(td.childNodes).filter(n => n.nodeType === 3).map(n => n.nodeValue).join(''));
    ok('азбучно, двата договора на два реда, майчинството вътре', names.join() === 'Ангел Ангелов,Борис Борисов,Вера Верова,Георги Георгиев,Георги Георгиев,Яна Янева', names.join());
    const ya = Array.from(t.querySelectorAll('tr.grp-row')).pop();
    ok('законови кодове', CODE.test(Array.from(ya.children).slice(3, 33).map(txt).join(' ')) && !Array.from(ya.children).slice(3, 33).some(c => txt(c) === 'П'));
    ok('официалният — с „чов. часове“ и без мащаба на работния', /чов\.часове/.test(txt(t.querySelector('thead'))) && t.querySelectorAll('col').length === 40 && !/--grw/.test(t.outerHTML) && /\.grp-tbl\{[^}]*font-size:7px/.test(h.doc.querySelector('#mod-print style').textContent));
    ok('„ГРАФИК ЗА ЯВЯВАНЕ НА РАБОТА“, с подписи', /ГРАФИК ЗА ЯВЯВАНЕ НА РАБОТА/.test(txt(h.doc.getElementById('grp-title'))) && !!h.doc.getElementById('grp-made'));
    await toggle(h); await print(h);
    ok('обратно в „✎ Буквите“ → пак работният', !!h.doc.getElementById('grw-tbl') && !h.doc.getElementById('grp-tbl'));
  }

  section('4. Блокиращ проблем за ТРЗ: работният се печата, официалният — спира');
  {
    const h = env({ setup: { missing: ['адрес на дружеството'], company: { name: 'X', eik: null, addr: null } } });
    await load(h);
    ok('(условие) официалният е блокиран', h.w.grExportModel().blocking.length > 0);
    await print(h);
    ok('работният се печата, без прозорец с проблеми', people(h).length === 4 && !h.doc.getElementById('gr-export-modal'));
    h.doc.getElementById('mod-print').innerHTML = '';
    await toggle(h); await print(h);
    ok('официалният спира с прозореца', !h.doc.getElementById('grp-tbl') && !!h.doc.getElementById('gr-export-modal'));
  }

  section('5. Подаден / одобрен: статусът и промените от „Промени“ — както на екрана');
  {
    const h = env(); await load(h);
    h.S.snapshot = JSON.parse(JSON.stringify(Object.assign(h.w.grSnapshot(), { header: HEADER })));
    h.S.status = 'submitted'; h.S.row = { submitted_by_name: 'Мария', submitted_at: '2026-10-28T09:00:00Z' };
    const ch = (id, day, actual) => ({ id: 'c' + day, staff_id: id, day: day, planned_letter: 'П', planned_code: 'Д1/З', actual: actual, reason: 'тест', source: 'manual' });
    h.S.changes = [ch('st-ya', 3, 'Б'), ch('st-ya', 4, '6,5'), ch('st-ya', 5, 'Н')];
    await h.w.grLoadMonth(); await ticks(6);
    const onScreen = screen(h);
    await print(h);
    ok('отсъствието и реалните часове — в клетката: Б, 6,5, НО', days(rowBy(h, 'ЯНА')).slice(2, 5).map(txt).join() === 'Б,6,5,НО', days(rowBy(h, 'ЯНА')).slice(2, 5).map(txt).join());
    ok('клетка по клетка = екрана', printed(h).join('\n') === onScreen.join('\n'));
    ok('статус: подаден от Мария · дата', /статус: подаден от Мария · 28\.10/.test(txt(h.doc.getElementById('grw-sub'))), txt(h.doc.getElementById('grw-sub')));
    const st = (s, row) => { h.w.grData.status = s; h.w.grData.month_row = row; return h.w.grPrintStatusTxt(); };
    ok('статус: одобрен от регионалния', /^одобрен от регионалния \(Иво\)/.test(st('approved_regional', { regional_approved_by_name: 'Иво' })));
    ok('статус: одобрен', /^одобрен от ТРЗ · 30\.10/.test(st('approved', { approved_by_name: 'ТРЗ', approved_at: '2026-10-30T09:00:00Z' })), st('approved', { approved_by_name: 'ТРЗ', approved_at: '2026-10-30T09:00:00Z' }));
  }

  section('6. Сгънат сектор, плосък списък, празен месец, имена с HTML');
  {
    const h = env(); await load(h);
    h.w.grToggleSector('Каса'); await ticks(1);
    ok('(условие) на екрана Каса е сгъната', screen(h).length === 2);
    await print(h);
    ok('сгънатият сектор се печата с хората си', people(h).map(nameOf).join() === 'ЯНА,ГЕОРГИ,АНГЕЛ,ВЕРА', people(h).map(nameOf).join());
    const f = env({ flat: true }); await load(f); const onScreen = screen(f); await print(f);
    ok('плосък списък: реда на екрана, без заглавия, с колона „Сектор“', people(f).map(nameOf).join() === 'АНГЕЛ,ЯНА,ГЕОРГИ,ВЕРА' && !f.doc.querySelector('.grw-sec') && txt(rowBy(f, 'АНГЕЛ').children[2]) === 'Каса' && printed(f, true).join('\n') === onScreen.join('\n'), people(f).map(nameOf).join());
    const e = env({ server: S => { S.staff = []; } }); await load(e); await print(e);
    ok('без служители — не се печата, без грешка', !e.doc.getElementById('grw-tbl'));
    const n = env({ server: S => { S.letters['st-ya'] = new Array(30).fill(''); S.staff[1].short_name = '<i>Я</i>'; } }); await load(n); await print(n);
    const r = people(n)[0];
    ok('името е екранирано; празен ред — без букви', !r.querySelector('i') && /<i>Я<\/i>/.test(txt(r.children[1])) && days(r).every(c => txt(c) === ''), txt(r));
  }

  section('6б. Заключен код без буква — 🔒 в печата, както на екрана');
  {
    const h = env(); await load(h);
    h.w.grRows['st-ya'].letters[8] = ''; h.w.grRows['st-ya'].locked = { '9': 'Д1/З' }; h.w.grRecalc(); h.w.grRender(); await ticks(1);
    const cell = h.doc.querySelectorAll('#gr-row-st-ya td.gr-c')[8];
    ok('(условие) на екрана клетката е с 🔒 без буква', /^🔒/.test(txt(cell)), txt(cell));
    await print(h);
    ok('в печата — 🔒, не празно; почивният ден остава празен', txt(days(rowBy(h, 'ЯНА'))[8]) === '🔒' && txt(days(rowBy(h, 'ЯНА'))[7]) === '');
  }

  section('7. CSS за печат (CLAUDE.md т.12)');
  {
    const h = env(); await load(h); await print(h);
    const css = h.doc.querySelector('#mod-print style').textContent;
    const rule = sel => (css.match(new RegExp(sel.replace(/[.#]/g, '\\$&') + '\\{([^}]*)\\}')) || [])[1] || '';
    ok('A4 хоризонтално', /@page\{size:A4 landscape;/.test(css));
    ok('th и td: white-space:normal, box-sizing:border-box', /white-space:normal/.test(rule('.grw-tbl th,.grw-tbl td')) && /box-sizing:border-box/.test(rule('.grw-tbl th,.grw-tbl td')));
    ok('th: размер и цвят — изрично (иначе важи глобалният th на страницата)', /font-size:var\(--grw-cell\)/.test(rule('.grw-tbl th')) && /color:#000/.test(rule('.grw-tbl th')));
    ok('шрифтът и височината — от променливите на таблицата', /font-size:var\(--grw-cell\)/.test(rule('.grw-tbl')) && /font-size:var\(--grw-name\)/.test(rule('.grw-tbl td.grw-name')) && /height:var\(--grw-row\)/.test(rule('.grw-tbl th,.grw-tbl td')) && /line-height:1\.1;/.test(rule('.grw-tbl')));
    ok('заглавният ред се повтаря на втория лист', /display:table-header-group/.test(rule('.grw-tbl thead')) && h.doc.querySelectorAll('#grw-tbl thead tr').length === 2);
    ok('table-layout:fixed, 277 мм', /table-layout:fixed/.test(rule('.grw-tbl')) && /width:277mm/.test(rule('.grw-tbl')));
    ok('последният ред има долна рамка', /border-bottom:1px solid/.test(rule('.grw-tbl tr:last-child td')));
    ok('цветовете се печатат; ред не се къса; секторът не остава сам в края на листа', /print-color-adjust:exact/.test(css) && /\.grw-tbl tr\{page-break-inside:avoid;\}/.test(css) && /\.grw-sec\{page-break-after:avoid/.test(css));
    const w = Array.from(h.doc.querySelectorAll('#grw-tbl col')).map(c => parseFloat(c.style.width)), sum = w.reduce((a, b) => a + b, 0);
    ok('колоните: 2 + 30, общо 277 мм', w.length === 32 && Math.abs(sum - 277) < 0.1, w.length + ' / ' + sum);
  }

  section('8. Мащаб според броя редове');
  {
    /* n души в 3 сектора; name(i) — името. */
    const many = async (n, o) => {
      o = o || {};
      const h = env({ flat: o.flat, server: S => {
        S.setup.sectors.push({ id: 'sec-o', name: 'Осветление', sort_order: 3 });
        S.staff = []; S.letters = {};
        if (o.server) o.server(S);
        for (let i = 0; i < n; i++) {
          const id = 'p' + i, nm = o.name ? o.name(i) : 'Иван Петров';
          S.staff.push(P(id, nm, nm, ['sec-s', 'sec-k', 'sec-o'][i % 3], { sort_order: i })); S.letters[id] = wd(k => (k === 2 ? (o.long || 'П') : 'П'));
        }
      } });
      await load(h); await print(h);
      const t = h.doc.getElementById('grw-tbl'), v = k => parseFloat((t.getAttribute('style').match(new RegExp('--grw-' + k + ':([\\d.]+)')) || [])[1]);
      return { h, t, cell: v('cell'), name: v('name'), row: v('row'), multi: t.classList.contains('grw-multi'), cols: Array.from(t.querySelectorAll('col')).map(c => parseFloat(c.style.width)) };
    };
    const A = {}; for (const n of [5, 10, 18, 40, 60]) A[n] = await many(n);
    const s = JSON.stringify(Object.keys(A).map(n => [n, A[n].cell, A[n].name, A[n].row, A[n].multi]));
    ok('10 души → по-едро от 40', A[10].cell > A[40].cell && A[10].name > A[40].name && A[10].row > A[40].row, s);
    ok('5 души → не над 12 pt и редът не над 12 мм', A[5].cell === 12 && A[5].name === 12 && A[5].row === 12, s);
    ok('60 души → точно долната граница: 8 pt клетки, 9 pt имена', A[60].cell === 8 && A[60].name === 9, s);
    ok('60 души → втори лист (grw-multi); до 40 — един', A[60].multi && !A[40].multi && !A[18].multi && !A[5].multi, s);
    const H18 = A[18].row * (18 + 3 + 2);
    ok('18 души: редовете (със секторите и двата заглавни) запълват листа — 175–184 мм', H18 > 175 && H18 <= 184, H18);
    const F = A[5].h.w.grPrintWorkFit; let bad = [];
    for (let n = 1; n <= 90; n++) { const a = F(n, 0), b = F(n + 1, 0); if (b.cell > a.cell || b.name > a.name || b.row > a.row || a.cell < 8 || a.cell > 12 || a.name < 9 || a.name > 12 || (!a.multi && a.row * (n + 2) > 183) || a.name * 25.4 / 72 * 1.1 + 0.45 > a.row) bad.push(n); }
    ok('1–90 реда: никога по-едро при повече редове, в границите, текстът се събира в реда', !bad.length, bad.join());
    ok('бележката за майчинството намалява мястото', F(20, 10).row < F(20, 0).row);
    ok('ширините — 277 мм и при 60, и при плосък списък', Math.abs(A[60].cols.reduce((a, b) => a + b, 0) - 277) < 0.1);
    const long = i => (i ? 'Иван Петров' : 'Александрина Константинова Хаджихристова-Караджова');
    const L = await many(18, { name: long }), l0 = txt(people(L.h).filter(r => /Александрина/.test(txt(r)))[0].children[1]);
    ok('много дълго име → първо и последно', l0 === 'Александрина Хаджихристова-Караджова', l0);
    ok('колоната с имената расте с името, но до 60 мм', L.cols[1] > A[18].cols[1] && L.cols[1] <= 60, L.cols[1] + ' / ' + A[18].cols[1]);
    const T = await many(18, { name: () => 'Иван Петров Иванов' });
    ok('три имена, които се събират, остават три', txt(people(T.h)[0].children[1]) === 'Иван Петров Иванов');
    /* 23.12.2026: един размер за всички клетки — най-дългата стойност в месеца решава за цялата таблица. */
    const noFont = X => !Array.from(X.t.querySelectorAll('tbody td, thead th')).some(c => /font/.test(c.getAttribute('style') || ''));
    const Z = await many(18, { long: 'ЗД/1' }), dz = days(people(Z.h)[0]);
    ok('„ЗД/1“ и „П“: никоя клетка няма свой font-size', txt(dz[2]) === 'ЗД/1' && txt(dz[3]) === 'П' && noFont(Z), dz[2].outerHTML);
    ok('само еднобуквени → по-едър шрифт от месеца със „ЗД/1“', A[18].cell > Z.cell && Z.cell >= 8, A[18].cell + ' / ' + Z.cell);
    const need = (X, v) => X.h.w.grTxtMm(v, X.cell) + 0.6;
    ok('„ЗД/1“ се събира в деня и е най-едрото възможно', need(Z, 'ЗД/1') <= Z.cols[2] && Z.h.w.grTxtMm('ЗД/1', Z.cell + 0.3) + 0.7 > Z.cols[2], Z.cell + ' / ' + Z.cols[2]);
    const nameNeed = X => Math.max.apply(null, people(X.h).map(r => X.h.w.grTxtMm(txt(r.children[1]), X.name)));
    ok('колоната с имената — точно колкото най-дългото име, не повече', Math.abs(Z.cols[1] - nameNeed(Z) - 0.7) < 0.05, Z.cols[1] + ' / ' + nameNeed(Z));
    const ZL = await many(18, { long: 'ЗД/1', name: () => 'Десислава Константинова' });
    ok('по-къси имена → по-широки дни и по-едри букви', Z.cols[2] > ZL.cols[2] && Z.cell > ZL.cell, Z.cell + ' / ' + ZL.cell);
    const My = await many(18, { long: 'Майч', name: () => 'Десислава Константинова' }), m0 = days(people(My.h)[0]);
    ok('не се ли събира и на 8 pt („Майч“) → 8 pt и по-тясно между буквите, само там', My.cell === 8 && /^letter-spacing:-0\.\d+mm;$/.test(m0[2].getAttribute('style') || '') && !m0[3].getAttribute('style') && noFont(My), m0[2].outerHTML);
    const Sx = await many(18, { flat: true, server: S => { S.setup.sectors[2].name = 'Домашни потреби и осветление'; } });
    ok('„Сектор“ — един размер, дългото име с „…“', noFont(Sx) && Sx.cols[2] === 20 && /Домашни потреби и осветление/.test(txt(Sx.t)) && /\.grw-secname\{white-space:nowrap;font-size:var\(--grw-cell\);text-overflow:ellipsis;\}/.test(Sx.h.doc.querySelector('#mod-print style').textContent));
    const fl = await many(18, { flat: true });
    ok('плосък списък: без редове за сектори → редът е по-висок; 277 мм', fl.row > A[18].row && fl.cols.length === 33 && Math.abs(fl.cols.reduce((a, b) => a + b, 0) - 277) < 0.1);
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
