/* Работен график — „📋 Ритъмът от предходния месец“ продължава цикъла на човека (решение на Тенчо 24.12.2026,
   сесия grafik-ritam-granica). Клик по истинския бутон; декември 2026 → януари 2027 (01.12 — вторник, 01.01 — петък).
   Мутации: фазата +1 / −1; без 7-мия ден; граница 8; 7-мият без предходния месец; без вече попълнените напред; презаписване
   на попълнена клетка; отсъствието / майчинството / преди назначаването в опашката; след напускане; два различни блока; само
   точно съвпадение; числото пред буквата; еднократното число; 5 на 2 като цикъл; по-дълъг краен блок; броячът — убити.
   Оцелял (равносилен): без проверката за майчинство в месеца — grSetCell сама го отказва.
   node tests/grafik-ritam-granica.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));
const SETUP = Object.assign({}, F.setup, { extra_days: [], missing: [], sectors: [{ id: 'sec', name: 'Склад', sort_order: 1 }] });
const USER = { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Враца' };
const JAN = '2027-01';
const person = (id, x) => Object.assign({ id, store_name: 'Враца', short_name: id, full_name: 'Служител ' + id, contract_title: 'Продавач', sector_id: 'sec', sort_order: 1, hours_per_day: 8,
  hired_on: null, left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false }, x || {});
/* '.' — празно; З = ЗД/1, Л = ЛД, иначе — самият знак. */
const MAP = { '.': '', 'З': 'ЗД/1', 'Л': 'ЛД', '4': 'О4' };
const cells = t => t.replace(/ /g, '').split('').map(c => c in MAP ? MAP[c] : c);
/* Последните дни на декември: редът се допълва отляво с повторение на `head` до 31 дни. */
const dec = (tail, head) => { let t = tail.replace(/ /g, ''); while (t.length < 31) t = (head || '.') + t; return cells(t.slice(-31)); };
const show = L => L.map(x => x === 'ЗД/1' ? 'З' : x === 'ЛД' ? 'Л' : x === 'О4' ? '4' : x || '.').join('');

/* people: { id: { prev, cur, staff } } → редовете след клика и съобщението. */
async function run(people, status) {
  const ids = Object.keys(people), saved = [];
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: USER, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  h.w.localStorage.setItem('gr-grid-group', 'flat'); h.w.localStorage.setItem('gr-official', '0');
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const b = JSON.parse(init.body);
    let r = { ok: true, rows: [], names: {}, trip_stores: [] };
    if (b.action === 'me') r = { ok: true, kind: 'admin', can_admin: true, name: 'Админ', email: USER.email, unlocked: true, stores: [{ name: 'Враца', can_edit: true, in_scope: true }] };
    if (b.action === 'save_rows') { saved.push(...b.rows); r = { ok: true, derived: [] }; }
    if (b.action === 'load_month') r = { ok: true, store: 'Враца', month: JAN + '-01', can_edit: !status, can_work_fix: !!status, status: status || 'draft',
      month_row: { id: 'm', status: status || 'draft', snapshot: status ? { rows: [], header: {} } : null }, setup: SETUP, prev_month: null,
      staff: ids.map((id, i) => person(id, Object.assign({ sort_order: i }, people[id].staff))),
      rows: ids.filter(id => people[id].cur).map(id => ({ staff_id: id, letters: people[id].cur, locked: {} })),
      prev_rows: ids.filter(id => people[id].prev).map(id => ({ staff_id: id, letters: people[id].prev })) };
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(r))) });
  };
  h.w.grMonth = JAN;
  await guard('loadGrafik()', () => h.w.loadGrafik()); await ticks(8);
  if (h.w.grMonth !== JAN || !h.w.grData) { h.w.grMonth = JAN; await h.w.grLoadMonth(); await ticks(8); }
  const btn = h.doc.querySelector('button[onclick="grCopyRhythm()"]');
  if (btn) { realClick(h.w, btn); await ticks(4); }
  const out = { btn: !!btn, h, toast: h.calls.toast[h.calls.toast.length - 1] || '' };
  ids.forEach(id => { const L = ((h.w.grRows[id] || {}).letters || []).slice(); while (L.length < 31) L.push(''); out[id] = show(L); });
  return out;
}
/* По ден от седмицата (28 / 35 дни назад) — очакваното от старото правило, без предпазителя. */
const weekly = prev => { const o = []; for (let d = 1; d <= 31; d++) { let b = d - 28; while (b > 0) b -= 7; const v = prev[31 + b - 1]; o.push(['О', 'Б', 'НО'].includes(v) ? '' : v); } return show(o); };
const eq = (name, a, b) => ok(name, a === b, a + ' ≠ ' + b);
const maxRun = t => Math.max(0, ...t.replace(/[ОБ]/g, '.').split('.').map(x => x.length));

(async () => {
  section('1. Цикълът продължава от последния ден на декември');
  {
    const p = {
      dva: { prev: dec('ЗЛ..ЗЛ..ЗЛ..ЗЛ..ЗЛ..ЗЛ', '.') },              // 2 на 2, свършва с 2 работни
      tri: { prev: dec('ПВЗ..ПВЗ..ПВЗ..ПВЗ..ПВ', '.') },              // 3 на 2, по средата: 2 от 3
      triR: { prev: dec('ППП..ППП..ППП..ППП..ППП.', '.') },           // 3 на 2, 1 почивен от 2
      dvatri: { prev: dec('ПП...ПП...ПП...ПП...ПП', '.') },           // 2 на 3
    };
    const r = await run(p);
    eq('2 на 2, край с 2 работни → 2 почивни, после буквите по позиция', r.dva, '..ЗЛ..ЗЛ..ЗЛ..ЗЛ..ЗЛ..ЗЛ..ЗЛ..З');
    eq('3 на 2, по средата → още 1 работен (третата буква), после 2 почивни', r.tri, 'З..ПВЗ..ПВЗ..ПВЗ..ПВЗ..ПВЗ..ПВЗ');
    eq('3 на 2, 1 почивен → още 1 почивен', r.triR, '.ППП..ППП..ППП..ППП..ППП..ППП..');
    eq('2 на 3 → 3 почивни', r.dvatri, '...ПП...ПП...ПП...ПП...ПП...ПП.');
    ok('съобщението: клетки и хора', /продължен цикъл — 4 души, по ден от седмицата — 0\./.test(r.toast) &&
      r.toast.includes('Пренесени ' + ['dva', 'tri', 'triR', 'dvatri'].reduce((n, k) => n + r[k].replace(/\./g, '').length, 0) + ' клетки от '), r.toast);
  }

  section('2. Реален график: един блок с 1 ден разлика; съкратен ден (число)');
  {
    const r = await run({
      kray3: { prev: dec('ЗЗ..ЗЗ..ЗЗ..ЗЗ..ЗЗ..ЗЗЗ', '.') },           // 2 на 2, накрая 3 вместо 2
      chislo: { prev: dec('ЗЗ..ЗЗ..ЗЗ..ЗЗ..ЗЗ..З6', '.') },           // 31.12 е къс ден „6“
      samo9: { prev: dec('99..99..99..99..99..99', '.') },            // само числа → числото
      bez: { prev: dec('З9З.З9З.З7З.З6', '.') },                     // средата на 3 на 1 — все различни числа
      post: { prev: dec('П9П.П9П.П9П.П9П', '.') },                    // „9“ е постоянно на позицията
      dve: { prev: dec('ЗЗ..ЗЗ..З..ЗЗ..ЗЗЗ', '.') },                  // два различни блока → не е ясен
    });
    eq('3 вместо 2 в края → пак 2 почивни', r.kray3, '..ЗЗ..ЗЗ..ЗЗ..ЗЗ..ЗЗ..ЗЗ..ЗЗ..З');
    eq('„6“ на 31.12 не се повтаря — буквата е от предишния цикъл', r.chislo, '..ЗЗ..ЗЗ..ЗЗ..ЗЗ..ЗЗ..ЗЗ..ЗЗ..З');
    eq('няма буква → числото', r.samo9, '..99..99..99..99..99..99..99..9');
    eq('еднократните числа → последната буква', r.bez, 'З.ЗЗЗ.ЗЗЗ.ЗЗЗ.ЗЗЗ.ЗЗЗ.ЗЗЗ.ЗЗЗ.З');
    eq('постоянното число остава', r.post, '.П9П.П9П.П9П.П9П.П9П.П9П.П9П.П9');
    eq('два различни блока → по ден от седмицата', r.dve, weekly(dec('ЗЗ..ЗЗ..З..ЗЗ..ЗЗЗ', '.')));
    ok('съобщението дели хората', /продължен цикъл — 5 души, по ден от седмицата — 1\./.test(r.toast), r.toast);
  }

  section('3. По ден от седмицата, както досега: 5 на 2 и край с отсъствие / майчинство / преди назначаването');
  {
    const w = cells('ПППП..ППППП..ППППП..ППППП..ПППП'), b22 = 'ЗЗ..ЗЗ..ЗЗ..ЗЗ..ЗЗ..ЗЗ';
    const abs = dec('ЗЗ..ЗЗ..ЗЗ..ЗЗ.ОЗЗ..ЗЗ', '.'), b = dec(b22, '.');
    const r = await run({
      pet: { prev: w }, ots: { prev: abs },
      mat: { prev: b, staff: { maternity_from: '2026-06-01', maternity_to: '2026-12-20' } },
      nov: { prev: b, staff: { hired_on: '2026-12-22' } },
      prazen: { prev: new Array(31).fill('') },
    });
    eq('5 на 2', r.pet, weekly(w)); eq('5 на 2: 01.01 (пт) е работен, 02–03.01 — почивни', r.pet.slice(0, 5), 'П..ПП');
    eq('отсъствие в края', r.ots, weekly(abs));
    eq('майчинство до 20.12', r.mat, weekly(b)); eq('назначен на 22.12', r.nov, weekly(b));
    eq('празен предходен месец', r.prazen, '.'.repeat(31));
    ok('съобщението: 0 цикъл, 4 по седмица', /продължен цикъл — 0 души, по ден от седмицата — 4\./.test(r.toast), r.toast);
  }

  section('4. Никога 7 поредни работни дни');
  {
    const shest = dec('П.ПППППП', 'П'), cur = cells('.'.repeat(31));
    ['П', 'П', 'П', 'П', 'П', 'П'].forEach((x, i) => { cur[8 + i] = x; });   // 9–14.01 — въведени на ръка
    const r = await run({ shest: { prev: shest }, vsi: { prev: new Array(31).fill('П') }, napred: { prev: new Array(30).fill('П').concat(''), cur } });
    ok('старото правило би сложило работен на 01.01', weekly(shest)[0] === 'П');
    eq('6 поредни в края на декември → 01.01 почивка', r.shest[0], '.');
    eq('целият декември работен → 01.01 и всеки седми почивни', r.vsi, '.ПППППП.ПППППП.ПППППП.ПППППП.ПП');
    eq('6 въведени напред → 08.01 и 15.01 остават празни', r.napred.slice(7, 15), '.ПППППП.');
    ok('никъде 7 поредни', ['shest', 'vsi', 'napred'].every(k => maxRun(r[k]) <= 6));
    ok('съобщението казва оставените за почивка', /Оставени за почивка \(седми пореден работен ден\): \d+\./.test(r.toast), r.toast);
  }

  section('5. Попълнените клетки, отсъствията, майчинството и дните извън назначението');
  {
    const b = dec('ЗЗ..ЗЗ..ЗЗ..ЗЗ..ЗЗ..ЗЗ', '.'), cur = cells('В.О' + '.'.repeat(28));
    const r = await run({
      pop: { prev: b, cur },
      mat: { prev: b, staff: { maternity_from: '2027-01-05', maternity_to: '2027-01-20' } },
      nap: { prev: b, staff: { left_on: '2027-01-10' } },
    });
    eq('В на 1-ви и О на 3-ти остават; останалото — по цикъла', r.pop, 'В.ОЗ..ЗЗ..ЗЗ..ЗЗ..ЗЗ..ЗЗ..ЗЗ..З');
    eq('майчинство 05–20.01 — празно, фазата не се мести', r.mat, '..ЗЗ' + '.'.repeat(16) + '..ЗЗ..ЗЗ..З');
    eq('напуска на 10.01 — след това празно', r.nap, '..ЗЗ..ЗЗ..' + '.'.repeat(21));
  }

  section('6. Подаден месец — бутонът го няма, функцията не прави нищо');
  {
    const r = await run({ s: { prev: dec('ЗЗ..ЗЗ..ЗЗ..ЗЗ', '.') } }, 'submitted');
    ok('без бутон', !r.btn);
    r.h.w.grCopyRhythm(); await ticks(2);
    ok('нищо не е попълнено', !((r.h.w.grRows.s || {}).letters || []).some(Boolean));
  }
  report();
})();
