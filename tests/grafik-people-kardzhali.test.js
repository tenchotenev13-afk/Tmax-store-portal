/* „📤 Месечен отчет по хора“ — „Вътрешни по план (ч.)“ = вътрешните часове на мрежата (x.intHours), „Вътрешна цел (ч.)“ =
   x.intTarget (решение на Тенчо 09.12.2026). Реални редове: Кърджали, 12.2026 (чернова, ЛД|З1 = 11 ч. в „Смени“) —
   tests/fixtures/grafik-kardzhali-2026-12.json, обезличени (k1…k34), буквите сверени с базата по MD5.
   От 09.12.2026 (сесия grafik-chasove): „Часове“ и „До нормата“ са ЕДНО число — сумата по буквите (ЛД 11 · ЗД 10,
   в неделя 9 · П 8 · на празник — по буквата), без изравняване; x.internal === x.intHours за всички 34.
   Четиримата от проверката на живо: k1 (Тенчо) 163 / 184 → −21; k10 (Айгюл) 191; k32 (Нурджихан) 197;
   k28 (Реджеб) 165 / 136 → +29 (О на 23, 29, 30.12 и празниците между тях — като О).
   Мрежата: истинският grRecalc в grafik.js (grData → grCalc, откъдето се рисуват редовете и „До нормата“);
   отчетът: grPeopleModel с отговор във формата на report_people (draft: staff + rows + setup). Двата — в
   един прозорец, заредени в реда от index.html. Плюс: снимката при „Подай“ (grSnapshot) носи int_hours /
   int_target и подаденият месец ги чете от нея.
   node tests/grafik-people-kardzhali.test.js . */
'use strict';
const path = require('path');
const crypto = require('crypto');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-kardzhali-2026-12.json'));

(async () => {
  section('0. Еталонът — същите букви като в базата (MD5 от 09.12.2026)');
  const md5 = crypto.createHash('md5').update(F.staff.map(x => x.id + ':' + (x.hired_on || '') + ':' + x.hours_per_day.toFixed(1) + ':' + x.letters.join(',')).join(';'), 'utf8').digest('hex');
  ok('34 души, MD5 на буквите = ' + F.letters_md5, F.staff.length === 34 && md5 === F.letters_md5, md5);

  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' }, data: {}, globals: { currentSession: 'sess.sig' } });
  const w = h.w;
  const staff = F.staff.map(x => Object.assign({ short_name: 'С' + x.id.slice(1), full_name: 'Служител ' + x.id.slice(1), contract_title: 'продавач', sort_order: +x.id.slice(1),
    left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false }, x, { letters: undefined }));
  const rows = F.staff.map(x => ({ staff_id: x.id, letters: x.letters, locked: {} }));

  section('1. Мрежата: grRecalc върху реалните редове');
  let grid = {};
  await guard('grRecalc', () => {
    w.grMonth = '2026-12';
    w.grData = { setup: F.setup, staff: JSON.parse(JSON.stringify(staff)), rows: JSON.parse(JSON.stringify(rows)) };
    w.grRows = {}; rows.forEach(r => { w.grRows[r.staff_id] = { letters: r.letters.slice(), locked: {} }; });
    w.grPrev = null;
    w.grRecalc();
    w.grCalc.rows.forEach(x => { grid[x.staff.id] = { intHours: x.intHours, intTarget: x.intTarget, internal: x.internal }; });
  });
  ok('мрежата — 34 реда', Object.keys(grid).length === 34, Object.keys(grid).length);
  const diffInt = Object.keys(grid).filter(k => grid[k].internal !== grid[k].intHours);
  ok('„Часове“ (internal) = intHours („До нормата“) в 34 от 34 реда (на живо 09.12 преди поправката — различни в 29)', diffInt.length === 0, diffInt.join(', '));
  /* 22.12.2026 (работният като Excel-а): Реджеб (6 дни О) — О × 8 влиза в часовете (165 + 48 = 213), целта не пада (184). */
  const four = { k1: [163, 184], k10: [191, 184], k32: [197, 184], k28: [213, 184] };
  ok('четиримата: Тенчо 163 / 184, Айгюл 191 / 184, Нурджихан 197 / 184, Реджеб 213 / 184 (22.12.2026)',
    Object.keys(four).every(k => grid[k].intHours === four[k][0] && grid[k].intTarget === four[k][1]),
    JSON.stringify(Object.keys(four).map(k => [k, grid[k].intHours, grid[k].intTarget])));

  section('1б. Изрисуваният ред: клетката „Часове“ и „До нормата“ — същото число, цветът');
  let cells = {};
  await guard('grGridHtml', () => {
    const div = w.document.createElement('div'); div.innerHTML = w.grGridHtml();
    const ints = div.querySelectorAll('#gr-grid .gr-int'), difs = div.querySelectorAll('#gr-grid .gr-diff');
    w.grOrder.forEach((ci, r) => { const x = w.grCalc.rows[ci]; cells[x.staff.id] = { h: ints[r].childNodes[0].textContent, no: (ints[r].querySelector('.gr-no') || {}).textContent || '', d: difs[r].textContent.replace(/\s*💡.*$/, ''), hint: /💡/.test(difs[r].innerHTML), tip: ints[r].getAttribute('title') + ' | ' + difs[r].getAttribute('title'), bg: (ints[r].getAttribute('style').match(/background:(#[0-9A-Fa-f]{6})/) || [])[1] || '', col: difs[r].style.color }; });
  });
  ok('34 изрисувани реда', Object.keys(cells).length === 34, Object.keys(cells).length);
  ok('във всеки ред: „До нормата“ = „Часове“ − цел', Object.keys(cells).every(k => +cells[k].d === +cells[k].h - grid[k].intTarget),
    Object.keys(cells).filter(k => +cells[k].d !== +cells[k].h - grid[k].intTarget).map(k => k + ': ' + cells[k].h + ' / ' + cells[k].d).join('; '));
  /* 10.12.2026: Тенчо (k1) е с not_in_store_hours = true — числата остават, цветът и 💡 — не (решение на Тенчо). */
  ok('Тенчо (не влиза в човекочасовете): „Часове“ 163, „До нормата“ −21 — без червен фон, сиво, без 💡, подсказка „не влиза в човекочасовете“', cells.k1.h === '163' && cells.k1.d === '-21' && cells.k1.bg === '' && /100, 116, 139|#64748b/.test(cells.k1.col) && !cells.k1.hint && /не влиза в човекочасовете/.test(cells.k1.tip), JSON.stringify(cells.k1));
  /* 25.12.2026: делниците с Б / НО се извиняват в предупреждението (числата „Часове“ / „До нормата“ — не). Очакваното се смята тук от буквите;
     празен делник (24, 25, 28.12) между два дни Б / НО е част от отсъствието. */
  const exc = k => { const s = w.grData.staff.filter(x => x.id === k)[0]; const L = w.grRows[k].letters, off = l => l === 'Б' || l === 'НО', near = (j, st) => { while (L[j] === '') j += st; return L[j]; };
    return L.filter((l, j) => (off(l) || (l === '' && off(near(j, -1)) && off(near(j, 1)))) && new Date(Date.UTC(2026, 11, j + 1)).getUTCDay() % 6 !== 0).length * (+s.hours_per_day || 8); };
  const minus = Object.keys(cells).filter(k => k !== 'k1' && +cells[k].d < 0), undK = minus.filter(k => +cells[k].d + exc(k) < 0), sickK = minus.filter(k => undK.indexOf(k) < 0);
  ok('само заради Б / НО под целта (k2, k21 — болнични, k8 — НО): числото остава с минус, без червен фон (25.12.2026)', ['k2', 'k8', 'k21'].every(k => sickK.indexOf(k) >= 0) && sickK.every(k => cells[k].bg !== w.GR_GRID_FILL.under), sickK.join(',') + ' ' + JSON.stringify(sickK.map(k => [cells[k].d, exc(k), cells[k].bg])));
  ok('останалите под целта — пак червен фон и червено (напр. Лилков k3, not_in_store_hours = false)', undK.length > 0 && undK.indexOf('k3') >= 0 && undK.every(k => cells[k].bg === w.GR_GRID_FILL.under && /220, 38, 38|#dc2626/.test(cells[k].col)), undK.join(','));
  ok('Айгюл 191 → +7, Нурджихан 197 → +13 — зелено; Реджеб 213 → +29 (22.12.2026)', cells.k10.h === '191' && cells.k10.d === '+7' && cells.k32.h === '197' && cells.k32.d === '+13' && cells.k28.h === '213' && cells.k28.d === '+29' &&
    /22, 163, 74|#16a34a/.test(cells.k10.col), JSON.stringify([cells.k10, cells.k32, cells.k28]));
  const under = w.grUnderInternal().map(x => x.staff.id);
  ok('„⚠ Под вътрешната норма“ при „Подай“ / броячът — редовете с „До нормата“ < 0 и след Б / НО, БЕЗ Тенчо (k1); Лилков (k3) — вътре', under.indexOf('k1') < 0 && under.indexOf('k3') >= 0 &&
    under.slice().sort().join() === undK.slice().sort().join(), under.join(',') + ' / ' + undK.join(','));

  section('1в. Броячът „под 184“ — с 1 по-малко заради Тенчо (10.12.2026); „Подай“ — прозорецът без него');
  const cnt = () => w.grOffText(w.grOffCount());
  const after = cnt();
  w.grData.staff.filter(x => x.id === 'k1')[0].not_in_store_hours = false; w.grRecalc();
  const before = cnt(), underBefore = w.grUnderInternal().map(x => x.staff.id);
  w.grData.staff.filter(x => x.id === 'k1')[0].not_in_store_hours = true; w.grRecalc();
  const nOf = t => +((t.match(/^(\d+) под 184/) || [])[1] || 0);
  ok('броячът: без отметката „' + before + '“ → с нея „' + after + '“ — с точно 1 по-малко', nOf(before) > 0 && nOf(after) === nOf(before) - 1, before + ' → ' + after);
  ok('без отметката Тенчо е в списъка (досегашното поведение), с нея — не', underBefore.indexOf('k1') >= 0 && w.grUnderInternal().map(x => x.staff.id).indexOf('k1') < 0);
  ok('законовата част на брояча („… извън нормата (офиц.)“) — същата и в двата случая', before.split(' · ')[1] === after.split(' · ')[1], before + ' | ' + after);
  await guard('grSubmitUnderWarn', () => { w.grSubmitUnderWarn(w.grUnderInternal()); });
  const ul = w.document.getElementById('gr-under-list');
  ok('„⚠ Под вътрешната норма“: ' + (ul ? ul.children.length : 0) + ' реда, без Тенчо (Служител 1), с Лилков (Служител 3)', !!ul && ul.children.length === w.grUnderInternal().length && !/Служител 1 —/.test(ul.textContent) && /Служител 3 /.test(ul.textContent), ul && ul.textContent.slice(0, 200));
  w.grOfficialOn = () => true;
  await guard('official', () => { const dv = w.document.createElement('div'); dv.innerHTML = w.grGridHtml(); const r0 = dv.querySelector('#gr-row-k1 .gr-diff'); cells.k1off = { c: r0.style.color, t: r0.textContent }; });
  delete w.grOfficialOn;
  ok('„👁 Официален график“: „До нормата“ на Тенчо — по законовата, с цвят (зелено/червено, не сиво)', !!cells.k1off && /22, 163, 74|#16a34a|220, 38, 38|#dc2626/.test(cells.k1off.c), JSON.stringify(cells.k1off));

  section('2. Отчетът (чернова): „Вътрешни по план (ч.)“ = intHours на мрежата за ВСИЧКИ 34; „Вътрешна цел (ч.)“ = intTarget');
  const DATA = { month: '2026-12-01', egn: {}, stores: [{ store: 'Кърджали', company: 'Дружество К', status: 'draft', filed: false, setup: F.setup, staff, rows }] };
  let m = null;
  await guard('grPeopleModel', () => { m = w.grPeopleModel(JSON.parse(JSON.stringify(DATA)), '2026-12'); });
  const HD = w.GR_PEOPLE_HEAD, iN = HD.indexOf('Три имена'), iI = HD.indexOf('Вътрешни по план (ч.)'), iT = HD.indexOf('Вътрешна цел (ч.)');
  ok('колоните: „по план“, „реално“, „Вътрешна цел (ч.)“', iI > 0 && iT === iI + 2 && HD[iI + 1] === 'Вътрешни реално (ч.)', HD.join('|'));
  const byId = {}; (m ? m.rows : []).forEach(r => { byId['k' + String(r[iN]).replace('Служител ', '')] = r; });
  const badI = Object.keys(grid).filter(k => !byId[k] || byId[k][iI] !== grid[k].intHours);
  const badT = Object.keys(grid).filter(k => !byId[k] || byId[k][iT] !== grid[k].intTarget);
  ok('34 от 34: „Вътрешни по план (ч.)“ = intHours от мрежата', !!m && m.rows.length === 34 && badI.length === 0,
    badI.map(k => k + ': ' + (byId[k] && byId[k][iI]) + ' ≠ ' + grid[k].intHours).join('; '));
  ok('34 от 34: „Вътрешна цел (ч.)“ = intTarget от мрежата', !!m && badT.length === 0, badT.map(k => k + ': ' + (byId[k] && byId[k][iT]) + ' ≠ ' + grid[k].intTarget).join('; '));
  ok('отчетът — четиримата: k1 163, k10 191, k32 197, k28 213 (= „Часове“ в мрежата)',
    byId.k1 && byId.k1[iI] === 163 && byId.k10[iI] === 191 && byId.k32[iI] === 197 && byId.k28[iI] === 213, JSON.stringify([byId.k1 && byId.k1[iI], byId.k10 && byId.k10[iI], byId.k32 && byId.k32[iI], byId.k28 && byId.k28[iI]]));
  ok('и цел (22.12.2026 — О / Б / НО не я свалят): k28 184, k30 184, k1 184', byId.k28[iT] === 184 && byId.k30[iT] === 184 && byId.k1[iT] === 184, JSON.stringify([byId.k28[iT], byId.k30[iT], byId.k1[iT]]));
  ok('„До нормата“ в мрежата (подсказката „по график N ч.“) чете същото число', w.grCalc.rows.every(x => byId[x.staff.id][iI] === x.intHours));
  const iB = HD.indexOf('Бележка');
  ok('„Бележка“: Тенчо — „не влиза в човекочасовете“, числата 163 / 184 остават; Лилков — без нея', /не влиза в човекочасовете/.test(byId.k1[iB]) && byId.k1[iI] === 163 && byId.k1[iT] === 184 && !/човекочасовете/.test(byId.k3[iB]), JSON.stringify([byId.k1[iB], byId.k3[iB]]));
  ok('„Бележка“ с „човекочасовете“ — само на 1 ред от 34', m.rows.filter(r => /човекочасовете/.test(r[iB])).length === 1);

  section('3. Подаден месец: от снимката; „Подай“ я пълни с int_hours / int_target; старата снимка — празно');
  let snap = null;
  await guard('grSnapshot', () => { snap = w.grSnapshot(); });
  const sr = snap ? snap.rows : [];
  ok('grSnapshot: всеки ред носи int_hours / int_target = intHours / intTarget на мрежата', sr.length === 34 && sr.every(r => r.int_hours === grid[r.staff_id].intHours && r.int_target === grid[r.staff_id].intTarget),
    JSON.stringify(sr.slice(0, 2)));
  const FILED = { month: '2026-12-01', egn: {}, stores: [{ store: 'Кърджали', company: 'Дружество К', status: 'submitted', filed: true, setup: F.setup, snapshot: { rows: JSON.parse(JSON.stringify(sr)) }, changes: [] }] };
  const mf = w.grPeopleModel(FILED, '2026-12'), byF = {};
  mf.rows.forEach(r => { byF['k' + String(r[iN]).replace('Служител ', '')] = r; });
  ok('снимката: not_in_store_hours = true само на k1; подаденият месец пише бележката от нея', sr.filter(r => r.not_in_store_hours === true).map(r => r.staff_id).join() === 'k1' &&
    /не влиза в човекочасовете/.test(w.grPeopleModel(FILED, '2026-12').rows.filter(r => r[iN] === 'Служител 1')[0][HD.indexOf('Бележка')]));
  ok('подаден (нова снимка): 34 от 34 — „Вътрешни“ / „Вътрешна цел“ = снимката', mf.rows.length === 34 && Object.keys(grid).every(k => byF[k][iI] === grid[k].intHours && byF[k][iT] === grid[k].intTarget));
  const OLD = JSON.parse(JSON.stringify(FILED));
  OLD.stores[0].snapshot.rows.forEach(r => { delete r.int_hours; delete r.int_target; });
  const mo = w.grPeopleModel(OLD, '2026-12');
  ok('подаден със стара снимка (без int_hours): „Вътрешни“ и „Вътрешна цел“ — празно, не internal', mo.rows.length === 34 && mo.rows.every(r => r[iI] === '' && r[iT] === ''),
    JSON.stringify(mo.rows.slice(0, 2).map(r => [r[iI], r[iT]])));

  section('4. Нищо друго не мърда: норма, отработени, отсъствия, празници — като преди (по старата снимка)');
  const iNo = HD.indexOf('Норма (ч.)'), iW = HD.indexOf('Отработени (ч.)'), iR = HD.indexOf('Разлика (норма минус отсъствията)'), iHd = HD.indexOf('Работа на празник (ч.)');
  const same = Object.keys(grid).every(k => { const a = byF[k], b = mo.rows.filter(r => r[iN] === a[iN])[0]; return [iNo, iW, iR, iHd].every(i => a[i] === b[i]); });
  ok('Норма / Отработени / Разлика / Работа на празник — едни и същи със и без int_hours в снимката', same);
  ok('отсъствията (преброени от буквите): k2 и k21 — Б 20 дни, 0 отработени; k8 — О 9, НО 11', byId.k2[HD.indexOf('Б дни')] === 20 && byId.k2[iW] === 0 && byId.k21[HD.indexOf('Б дни')] === 20 &&
    byId.k8[HD.indexOf('О дни')] === 9 && byId.k8[HD.indexOf('НО дни')] === 11, JSON.stringify([byId.k2[HD.indexOf('Б дни')], byId.k8[HD.indexOf('О дни')], byId.k8[HD.indexOf('НО дни')]]));

  report();
})();
