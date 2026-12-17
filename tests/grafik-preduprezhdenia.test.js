/* „⚠ Предупреждения“ над графика — групирани (решение на Тенчо 16.12.2026, сесия grafik-preduprezhdenia).
   Само показване: правилата за „Подай“ (grSubmitIssues) не се пипат.
   - еднаквото предупреждение на един човек в N дни → ЕДИН ред „N дни: 05, 07, …“;
   - различни причини на един човек → отделни редове;
   - горе само 🚫, обобщение „🚫 N души спират „Подай““ — по ХОРА, не по дни;
   - категориите, които не спират „Подай“ (напр. „Почивки и празници“) — свити; клик по заглавието ги
     отваря, състоянието се помни в паметта на страницата (grWarnOpen) и при прерисуване.
   Данни като Враца 12.2026 (setup от tests/fixtures/grafik-vratsa-2026-12.json, обезличено):
   двойка (2 договора) с „ЗД/1“ / „9“ в 10 делника; човек на 4 ч. с „9“ в делник и „ЗД/1“; хора на празник.
   16.12.2026 (сесия grafik-raboten-svoboden — работният график е свободен): при 4 ч. „9“ / „ЗД/1“ вече НЕ са грешка
   (обикновената смяна Д5/1). За да остане проверено групирането на различни причини, Цвети тук е на договор БЕЗ
   букви (6 ч.): „9“ → „няма смяна с толкова часа“ (🚫), „ЗД/1“ → „няма букви за договор 6 ч.“. Секция 2б — истинският
   случай (4 ч.): без тези редове.
   17.12.2026 (сесия grafik-dva-dogovora — решение на Тенчо): „само П, О, Б, НО за 2 договора“ отпада — „ЗД/1“ / „9“ на Тошев
   вече не са предупреждение. Групирането на N дни в един ред се проверява с „ЛД в неделя“ на Тошев (2 недели, 🚫); за
   обобщението по хора Цвети също има ЛД в неделя (два различни 🚫 реда на един човек).
   node tests/grafik-preduprezhdenia.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, realClick } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));

(async () => {
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: { id: 'u-mgr', email: 'mgr@temax.bg', display_name: 'Управител', role: 'store', store_name: 'Враца' }, data: {}, globals: { currentSession: 'sess.sig' } });
  const w = h.w, d = w.document, E = w.GrafikEngine;
  const M = E.monthInfo('2026-12', F.setup.extra_days);
  const wd = []; for (let i = 0; i < M.days; i++) if (M.dow[i] <= 5 && !M.holiday[i]) wd.push(i);   // делниците без празници (индекси)

  const mk = (id, name, hpd, extra) => Object.assign({ id, short_name: name, full_name: name, contract_title: 'продавач', sort_order: +id.replace(/\D/g, ''), hours_per_day: hpd, hired_on: '2026-01-01',
    left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false }, extra || {});
  // ТОШЕВ — 2 договора (по 4 ч.); първият ред: П в делниците, в 10 от тях „ЗД/1“ (6) и „9“ (4).
  const LT = []; for (let i = 0; i < M.days; i++) LT.push(M.dow[i] <= 5 && !M.holiday[i] ? 'П' : '');
  const tDays = wd.slice(0, 10); tDays.forEach((i, k) => { LT[i] = k < 6 ? 'ЗД/1' : '9'; });
  const suns = []; for (let i = 0; i < M.days; i++) if (M.dow[i] === 7) suns.push(i);
  const sDays = suns.slice(0, 2); sDays.forEach(i => { LT[i] = 'ЛД'; });   // 17.12: ЛД в неделя — 🚫, групира се
  // ЦВЕТИ — 16.12: договор без букви (6 ч.): „4“ в делниците (таблицата → Д5/1); „9“ в 3 делника (няма код → 🚫), „ЗД/1“ в 2 (няма букви за 6 ч.).
  const LC = []; for (let i = 0; i < M.days; i++) LC.push(M.dow[i] <= 5 && !M.holiday[i] ? '4' : '');
  [wd[1], wd[3], wd[5]].forEach(i => { LC[i] = '9'; }); [wd[7], wd[9]].forEach(i => { LC[i] = 'ЗД/1'; });
  LC[suns[2]] = 'ЛД';                                                       // 17.12: втори 🚫 ред на Цвети
  // МАРИЯ и ПЕТЯ — П всеки ден: „смяна на празник“ на 26 и 28.12 и „няма 36 ч. почивка“ (не спират; над нормата — спира).
  const LH = []; for (let i = 0; i < M.days; i++) LH.push('П');
  const staff = [mk('s1', 'ТОШЕВ', 4, { pair_id: 'p-1', pair_part: 1 }), mk('s2', 'ТОШЕВ (каса)', 4, { pair_id: 'p-1', pair_part: 2, contract_title: 'касиер' }),
    mk('s3', 'ЦВЕТИ', 6), mk('s4', 'МАРИЯ', 8), mk('s5', 'ПЕТЯ', 8)];
  const letters = { s1: LT, s2: [], s3: LC, s4: LH, s5: LH };
  const load = () => {
    w.grMonth = '2026-12'; w.grStore = 'Враца';
    w.grData = { setup: F.setup, staff: staff.map(s => Object.assign({}, s)), rows: staff.map(s => ({ staff_id: s.id, letters: letters[s.id].slice(), locked: {} })) };
    w.grRows = {}; staff.forEach(s => { w.grRows[s.id] = { letters: letters[s.id].slice(), locked: {} }; });
    w.grPrev = null;
    w.grRecalc();
  };
  await guard('grRecalc', load);
  const box = d.createElement('div'); box.id = 'gr-warn-box'; d.body.appendChild(box);
  const paint = () => { box.innerHTML = w.grWarningsHtml(); };
  await guard('grWarningsHtml', paint);
  const rows = () => Array.from(d.querySelectorAll('#gr-warn-tbl tr.gr-warn'));
  const nm = tr => tr.children[0].textContent.replace('🚫', '').trim();
  const items = w.grWarnItems();

  section('1. Групиране: двойката — 17.12 без pair_letter; ЛД в 2 недели — един ред');
  ok('17.12: „ЗД/1“ / „9“ на двойката — нито едно „pair_letter“', !items.some(x => x.t === 'pair_letter'), items.filter(x => x.t === 'pair_letter').length);
  const tItems = items.filter(x => x.t === 'sunday_ld' && x.name.indexOf('ТОШЕВ') === 0);
  ok('суровите предупреждения: 2 „sunday_ld“ за Тошев (по ден)', tItems.length === 2, tItems.length);
  const tr = rows().filter(r => r.classList.contains('gr-warn-sunday_ld') && nm(r).indexOf('ТОШЕВ') === 0);
  ok('…в списъка — ЕДИН ред, data-n=2, 🚫', tr.length === 1 && tr[0].getAttribute('data-n') === '2' && tr[0].getAttribute('data-block') === '1' && /🚫/.test(tr[0].children[0].textContent), tr.map(r => r.outerHTML.slice(0, 200)).join(' | '));
  const dayTxt = tr[0] && tr[0].querySelector('.gr-w-day').textContent;
  const expDays = '2 дни: ' + sDays.map(i => String(i + 1).padStart(2, '0')).join(', ');
  ok('Ден: „2 дни: 06, 13“ — и двата дни', dayTxt === expDays, dayTxt + ' ≠ ' + expDays);
  const what = tr[0] && tr[0].querySelector('.gr-w-what').textContent;
  ok('Какво: „ЛД в неделя — ползвай ЗД“ веднъж', what === 'ЛД в неделя — ползвай ЗД', what);
  ok('подсказката — веднъж на ред', tr[0] && tr[0].querySelectorAll('.gr-w-todo').length === 1);

  section('2. Различни причини на един човек → отделни редове');
  const cv = rows().filter(r => nm(r) === 'ЦВЕТИ');
  const cvT = cv.map(r => Array.from(r.classList).find(c => /^gr-warn-/.test(c)));
  ok('Цвети: ред „hours“ (🚫, 3 дни) и ред „no_contract“ (2 дни) — отделно', cvT.indexOf('gr-warn-hours') >= 0 && cvT.indexOf('gr-warn-no_contract') >= 0 && new Set(cvT).size === cvT.length, cvT.join());
  const ch = cv.find(r => r.classList.contains('gr-warn-hours'));
  ok('…„hours“: 3 дни, „9 ч. — няма смяна с толкова часа“ (датата е в колоната „Ден“)', !!ch && ch.getAttribute('data-n') === '3' && /^3 дни: /.test(ch.querySelector('.gr-w-day').textContent) && ch.querySelector('.gr-w-what').textContent === '9 ч. — няма смяна с толкова часа', ch && ch.textContent);
  const cu = cv.find(r => r.classList.contains('gr-warn-no_contract'));
  ok('…„no_contract“: 2 дни, „няма букви за договор 6 ч.“ веднъж', !!cu && cu.getAttribute('data-n') === '2' && cu.querySelector('.gr-w-what').textContent === 'няма букви за договор 6 ч.', cu && cu.textContent);

  section('2б. 16.12.2026 — истинската Цвети (4 ч.): „9“ и „ЗД/1“ не са предупреждение');
  w.grData.staff.filter(s => s.id === 's3')[0].hours_per_day = 4;
  await guard('grRecalc 4 ч.', () => { w.grRecalc(); paint(); });
  ok('при 4 ч. — без „hours“ / „unknown“ / „no_contract“ за Цвети', !w.grWarnItems().some(x => x.name === 'ЦВЕТИ' && (x.t === 'hours' || x.t === 'unknown' || x.t === 'no_contract')), JSON.stringify(w.grWarnItems().filter(x => x.name === 'ЦВЕТИ')));
  ok('…и „Подай“ не я спира заради клетките (само нормата, ако е под нея)', !w.grSubmitIssues().some(t => /^ЦВЕТИ: .*няма смяна/.test(t)), JSON.stringify(w.grSubmitIssues()));
  w.grData.staff.filter(s => s.id === 's3')[0].hours_per_day = 6;
  await guard('grRecalc обратно', () => { w.grRecalc(); paint(); });

  section('3. Подредба и обобщение по хора');
  const all = Array.from(d.querySelectorAll('#gr-warn-tbl tbody tr'));
  const firstNon = all.findIndex(r => r.classList.contains('gr-warn') && r.getAttribute('data-block') !== '1');
  const lastBlk = all.map(r => r.getAttribute('data-block') === '1').lastIndexOf(true);
  ok('горе — само 🚫 (последният 🚫 е преди първия неспиращ)', lastBlk >= 0 && firstNon > lastBlk, lastBlk + ' / ' + firstNon);
  ok('първият ред на таблицата е заглавието „🚫“', all[0] && all[0].classList.contains('gr-wcat-block'), all[0] && all[0].textContent);
  const blkPeople = new Set(rows().filter(r => r.getAttribute('data-block') === '1').map(nm));
  const blkRows = rows().filter(r => r.getAttribute('data-block') === '1').length;
  const blkDays = items.filter(x => x.block).length;
  const sum = d.querySelector('#gr-warnings summary').textContent;
  ok('обобщението брои ХОРА: „🚫 N души спират „Подай““ (N = различните имена с 🚫)', sum.indexOf('🚫 ' + blkPeople.size + ' души спират „Подай“') >= 0 && blkPeople.size < blkDays && blkPeople.size < blkRows, sum + ' · хора ' + blkPeople.size + ', редове ' + blkRows + ', дни ' + blkDays);
  ok('…и заглавието на 🚫 групата — същото', all[0] && all[0].textContent.indexOf(blkPeople.size + ' души спират „Подай“') >= 0, all[0] && all[0].textContent);
  ok('„Подай“ (17.12): нищо „не става за човек с 2 договора“; ЛД в неделя на Тошев — по ред за ден (2)', !w.grSubmitIssues().some(t => /не става за човек с 2 договора/.test(t)) && w.grSubmitIssues().filter(t => /^ТОШЕВ \(продавач\): ЛД в неделя/.test(t)).length === 2, JSON.stringify(w.grSubmitIssues()));

  section('4. „Почивки и празници“ — свита по подразбиране, клик я отваря');
  const hdr = () => d.querySelector('#gr-warn-tbl tr.gr-wcat[data-cat="rest"]');
  const restRows = () => rows().filter(r => r.getAttribute('data-sec') === 'rest');
  ok('заглавието се вижда, с броя', !!hdr() && /^Почивки и празници \(\d+\)/.test(hdr().textContent) && /▸ покажи/.test(hdr().textContent), hdr() && hdr().textContent);
  ok('редовете са скрити (display:none)', restRows().length > 0 && restRows().every(r => r.style.display === 'none'), restRows().length);
  const mh = restRows().filter(r => nm(r) === 'МАРИЯ' && r.classList.contains('gr-warn-holiday'));
  ok('празниците са групирани: Мария — 2 сурови, един ред „2 дни: 26, 28“', items.filter(x => x.name === 'МАРИЯ' && x.t === 'holiday').length === 2 && mh.length === 1 && mh[0].getAttribute('data-n') === '2' && mh[0].querySelector('.gr-w-day').textContent === '2 дни: 26, 28', mh.map(r => r.textContent).join(' | '));
  await guard('клик по заглавието', () => realClick(w, hdr(), 'rest'));
  ok('след клик — редовете се виждат, „▾ скрий“', restRows().length > 0 && restRows().every(r => r.style.display === '') && /▾ скрий/.test(hdr().textContent));
  ok('…и „Предупреждения“ остава отворено', d.getElementById('gr-warnings').open === true);
  await guard('прерисуване', paint);
  ok('прерисуване (напр. след буква) — остава отворено (паметта на страницата)', restRows().every(r => r.style.display === '') && w.grWarnOpen.rest === true);
  ok('…не в localStorage', !Object.keys(w.localStorage).some(k => /warn/i.test(k)));
  await guard('втори клик', () => realClick(w, hdr(), 'rest 2'));
  ok('втори клик — пак свита', restRows().every(r => r.style.display === 'none') && /▸ покажи/.test(hdr().textContent));
  ok('🚫 групата никога не се свива (няма onclick)', !d.querySelector('#gr-warn-tbl tr.gr-wcat-block').getAttribute('onclick'));

  section('5. Един ден — както досега');
  w.grRows.s3.letters = LC.map((L, i) => (L === '9' && i !== wd[1]) ? '4' : L === 'ЗД/1' ? '4' : L);
  await guard('grRecalc 1 ден', () => { w.grRecalc(); paint(); });
  const one = rows().find(r => nm(r) === 'ЦВЕТИ' && r.classList.contains('gr-warn-hours'));
  const dd = String(wd[1] + 1).padStart(2, '0') + '.12';
  ok('Цвети с един „9“ → ден „' + dd + '“ и пълният текст с датата', !!one && one.querySelector('.gr-w-day').textContent === dd && one.querySelector('.gr-w-what').textContent === '9 ч. на ' + dd + ' — няма смяна с толкова часа', one && one.textContent);

  section('6. Текстът на сгрупирания ред (grWarnMergeText)');
  ok('еднакви → веднъж', w.grWarnMergeText(['смяна преди назначаване', 'смяна преди назначаване']) === 'смяна преди назначаване');
  ok('различни числа → „6, 9 ч. — няма смяна …“', w.grWarnMergeText(['6 ч. на 03.12 — няма смяна с толкова часа', '9 ч. на 04.12 — няма смяна с толкова часа']) === '6, 9 ч. — няма смяна с толкова часа');
  ok('разнородни → „; “', w.grWarnMergeText(['смяна на празник (Бъдни вечер)', 'смяна на празник (Коледа)']) === 'смяна на празник (Бъдни вечер); смяна на празник (Коледа)');

  report();
})().catch(e => { console.error(e); process.exit(1); });
