/* Работен график — 💡 (GrafikEngine.normHint) без 7 поредни работни дни и без „махни всичките“ (решение на Тенчо 24.12.2026,
   сесия grafik-podskazka-dni). Януари 2027 (01.01 — почивен): 20 делника, цел 160 ч.; броят се и последните дни от предходния
   месец — двигателят ги получава от екрана (grPrevTail), в „Подай“ и в двата изгледа.
   Мутации — 13 от 13 падат: двойката не по сбора; без проверката за поредните; без края на предходния месец (в двигателя; екранът не го подава;
   кешът не го гледа); позволява 0 от 0; праг 6 и праг 8; готовите 7 на човека спират всичко; 🔒 без буква не е работен ден;
   без частичния отговор; без поглед напред в избора; частичното без текст.
   node tests/grafik-podskazka-dni.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const E = require(path.join(ROOT, 'grafik-engine.js'));
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));
const SETUP = Object.assign({}, F.setup, { extra_days: [{ day: '2027-01-01', store_name: null, note: '' }], missing: [], sectors: [{ id: 'sec', name: 'Склад', sort_order: 1 }] });
const P = E.prepare(SETUP), M = E.monthInfo('2027-01', SETUP.extra_days), S8 = { hours_per_day: 8 };
const L = o => { const a = new Array(31).fill(''); Object.keys(o).forEach(k => o[k].forEach(d => { a[d - 1] = k; })); return a; };
const seq = (a, b) => { const r = []; for (let d = a; d <= b; d++) r.push(d); return r; };
const TAIL = n => new Array(6).fill('').map((x, i) => i >= 6 - n ? 'П' : '');      // последните n дни от декември — работни
/* Най-дългата поредица, в която има добавен ден. */
const longest = (letters, days, tail) => {
  const all = (tail || []).concat(letters), t = (tail || []).length, w = all.map(v => !!v && ['О', 'Б', 'НО'].indexOf(v) < 0);
  days.forEach(d => { w[t + d - 1] = true; });
  return Math.max(0, ...days.map(d => { let i = t + d - 1, j = i; while (i > 0 && w[i - 1]) i--; while (w[j + 1]) j++; return j - i + 1; }));
};
const both = (name, f) => ['internal', ''].forEach(m => f(name + (m ? ' (работен)' : ' (официален)'), m));

section('1. „добави“ прескача дните, които правят 7 поредни');
const SEDEM = L({ П: [5, 6, 7, 8, 9, 10, 13, 14, 15, 18, 19, 20, 21, 22, 25, 26, 27, 28, 29] });       // 04.01 → 4–10.01
both('първият свободен делник (04.01) се прескача → 12.01', (n, m) => {
  const h = E.normHint(P, M, S8, m ? SEDEM : SEDEM.map((v, i) => i >= 26 || (i >= 12 && i <= 14) ? '' : v), {}, null, m);
  ok(n, h && h.kind === 'add' && h.days.indexOf(4) < 0 && h.days.indexOf(12) >= 0 && longest(SEDEM, h.days) < 7, JSON.stringify(h));
});
{
  const G = L({ П: [2, 3, 6, 7, 8, 9, 11, 12, 13, 14, 15, 18, 19, 20, 21, 22, 25, 26, 27] });          // липсва 1 ден; 04.01 → 2–4.01
  const a = E.normHint(P, M, S8, G, {}, null, 'internal', TAIL(2)), b = E.normHint(P, M, S8, G, {}, null, 'internal', TAIL(3)), G1 = G.slice();
  ok('без работа на 01.01 краят на декември не се закача → 04.01', a && b && a.days.join() === '4' && b.days.join() === '4', JSON.stringify([a, b]));
  G1[0] = 'П'; G1[26] = '';                                    // 1–3.01 работни; 04.01 → 1–4.01 + края на декември
  const c = E.normHint(P, M, S8, G1, {}, null, 'internal', TAIL(2)), d = E.normHint(P, M, S8, G1, {}, null, 'internal', TAIL(3)), e = E.normHint(P, M, S8, G1, {}, null, 'internal');
  ok('2 дни в края на декември + 1–4.01 = 6 → 04.01 остава', c && c.days.join() === '4', JSON.stringify(c));
  ok('3 дни в края на декември + 1–4.01 = 7 → друг ден', d && d.kind === 'add' && d.days.indexOf(4) < 0 && longest(G1, d.days, TAIL(3)) < 7, JSON.stringify(d));
  ok('без предходен месец — само дните на месеца', e && e.days.join() === '4', JSON.stringify(e));
  const t = TAIL(3); t[4] = 'О';
  const g = E.normHint(P, M, S8, G1, {}, null, 'internal', t);
  ok('отпуск в края на декември прекъсва поредицата → 04.01', g && g.days.join() === '4', JSON.stringify(g));
}
{
  const lk = { 5: 'Д1/З' }, Z = SEDEM.slice(); Z[4] = '';       // 05.01 — празна клетка със заключен код за смяна
  const h = E.normHint(P, M, S8, Z, lk, null, 'internal');
  ok('заключен код без буква е работен ден → 04.01 пак се прескача', h && h.kind === 'add' && h.days.indexOf(4) < 0, JSON.stringify(h));
  const Y = L({ П: seq(4, 10).concat(13, 14, 15, 18, 19, 20, 21, 22, 25, 26, 27, 28) });                // 7-те на човека са готови
  const y = E.normHint(P, M, S8, Y, {}, null, 'internal');
  ok('готови 7 поредни на човека не спират подсказката за другите дни', y && y.kind === 'add' && y.days.join() === '12', JSON.stringify(y));
}

section('2. Не стигат подходящи дни');
const MALKO = { hours_per_day: 8, hired_on: '2027-01-11' };       // 11–31.01: цел 15 × 8 = 120
const OTP = L({ П: [11, 12, 13, 14, 15, 16, 18, 19, 20, 21, 22, 23, 25] });
{
  const lk = { 26: 'О', 27: 'О', 28: 'О', 29: 'О', 30: 'О', 31: 'О' };     // свободни остават само 17 и 24 — и двата правят 7 поредни
  const h = E.normHint(P, M, MALKO, OTP, lk, null, 'internal');
  ok('нито един подходящ → part, 0 дни', h && h.kind === 'part' && h.count === 0 && h.fit.length === 0 && !h.days, JSON.stringify(h));
  const lk1 = Object.assign({}, lk); delete lk1[28];
  const h1 = E.normHint(P, M, MALKO, OTP.map((v, i) => i === 12 ? '' : v), Object.assign({ 13: 'О' }, lk1), null, 'internal');
  ok('подходящите са по-малко от липсващите → part с точния брой, дните са възможни', h1 && h1.kind === 'part' && h1.count > 0 && h1.count === h1.fit.length && !h1.days &&
    longest(OTP.map((v, i) => i === 12 ? '' : v), h1.fit) < 7, JSON.stringify(h1));
}
{
  /* Сверка с пълно изброяване: най-многото дни и пълните предложения на случайни редове. */
  let seed = 7, bad = [], parts = 0, adds = 0;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let k = 0; k < 1500; k++) {
    const len = 14 + Math.floor(rnd() * 8), st = { hours_per_day: 8, hired_on: M.dates[31 - len] }, a = new Array(31).fill(''), lk = {}, t = TAIL(Math.floor(rnd() * 7)), free = [];
    for (let d = 31 - len; d < 31; d++) { const r = rnd(); if (r < 0.66) a[d] = 'П'; else if (r < 0.8) lk[d + 1] = 'О'; else free.push(d); }
    const h = E.normHint(P, M, st, a, lk, null, 'internal', t);
    if (!h || h.kind === 'remove') continue;
    if (h.kind === 'add') { adds++; if (longest(a, h.days, t) >= 7) bad.push('7: ' + JSON.stringify(h)); continue; }
    parts++;
    let best = 0;
    for (let b = 0; b < 1 << free.length; b++) { const ds = free.filter((x, i) => b >> i & 1).map(x => x + 1); if (ds.length > best && longest(a, ds, t) < 7) best = ds.length; }
    if (h.count !== best || h.fit.length !== best || (best && longest(a, h.fit, t) >= 7)) bad.push('макс ' + best + ': ' + JSON.stringify(h));
  }
  ok('1500 случайни реда: никога 7 поредни; „най-много N“ = пълното изброяване', !bad.length && adds > 10 && parts > 10, adds + ' / ' + parts + ' ' + bad.slice(0, 3).join(' | '));
}

{
  /* Двойка 4 + 4, вторият назначен по-късно: екранът приема сбора → „останалото“ се казва само ако и сборът не стига. */
  const A = { id: 'a', hours_per_day: 4, pair_id: 'p', pair_part: 1 }, B = { id: 'b', hours_per_day: 4, pair_id: 'p', pair_part: 2, hired_on: '2027-01-05' };
  const sum = a => E.computeRow(P, M, A, a, {}, B).intDiff + E.computeRow(P, M, B, E.pairLetters(a, P), {}, A, a).intDiff;
  let seed = 11, parts = 0, bad = [];
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let k = 0; k < 1500; k++) {
    const a = new Array(31).fill('').map(() => { const r = rnd(); return r < 0.62 ? 'П' : r < 0.72 ? 'Б' : ''; }), h = E.normHint(P, M, A, a, {}, B, 'internal');
    if (!h || h.kind !== 'part') continue;
    parts++;
    const b = a.slice(); h.fit.forEach(d => { b[d - 1] = 'П'; });
    if (sum(b) >= 0) bad.push(JSON.stringify(h));
  }
  ok('двойка с различно назначаване: частичното — само ако и сборът не стига', parts > 5 && !bad.length, parts + ' ' + bad.length + ' ' + (bad[0] || ''));
}

section('3. „махни“ — никога всичките смени при цел > 0');
both('2 смени, цел 160 → няма „махни“', (n, m) => {
  const h = E.normHint(P, M, S8, L({ П: [4, 5] }), {}, null, m);
  ok(n, !(h && h.kind === 'remove'), JSON.stringify(h));
});
[1, 2, 3, 4].forEach(k => ['internal', ''].forEach(m => ok(k + ' смени (' + (m || 'официален') + ') → няма „махни“', (E.normHint(P, M, S8, L({ П: [4, 5, 6, 7].slice(0, k) }), {}, null, m) || {}).kind !== 'remove')));
both('цел 0 (цял месец майчинство) → без 💡', (n, m) => ok(n, E.normHint(P, M, { hours_per_day: 8, maternity_from: '2026-10-01' }, L({}), {}, null, m) === null));
both('цел 0 (извън назначението) → без 💡', (n, m) => ok(n, E.normHint(P, M, { hours_per_day: 8, left_on: '2026-12-31' }, L({}), {}, null, m) === null));

/* ── През екрана ── */
const USER = { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Враца' };
async function open(people) {
  const ids = Object.keys(people), h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: USER, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } }), orig = h.w.fetch;
  h.w.localStorage.setItem('gr-grid-group', 'flat'); h.w.localStorage.setItem('gr-official', '0');
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const b = JSON.parse(init.body);
    let r = { ok: true, rows: [], names: {}, trip_stores: [] };
    if (b.action === 'me') r = { ok: true, kind: 'admin', can_admin: true, name: 'Админ', email: USER.email, unlocked: true, stores: [{ name: 'Враца', can_edit: true, in_scope: true }] };
    if (b.action === 'save_rows') r = { ok: true, derived: [] };
    if (b.action === 'load_month') r = { ok: true, store: 'Враца', month: '2027-01-01', can_edit: true, can_work_fix: false, status: 'draft', month_row: { id: 'm', status: 'draft', snapshot: null }, setup: SETUP, prev_month: null,
      staff: ids.map((id, i) => Object.assign({ id, store_name: 'Враца', short_name: id, full_name: 'Служител ' + id, contract_title: 'Продавач', sector_id: 'sec', sort_order: i, hours_per_day: 8,
        hired_on: null, left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false }, people[id].staff)),
      rows: ids.map(id => ({ staff_id: id, letters: people[id].cur, locked: people[id].locked || {} })),
      prev_rows: ids.filter(id => people[id].prev).map(id => ({ staff_id: id, letters: people[id].prev })) };
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(r))) });
  };
  h.w.grMonth = '2027-01';
  await guard('loadGrafik()', () => h.w.loadGrafik()); await ticks(8);
  if (h.w.grMonth !== '2027-01' || !h.w.grData) { h.w.grMonth = '2027-01'; await h.w.grLoadMonth(); await ticks(8); }
  h.q = s => h.doc.querySelector(s);
  h.t = s => { const e = h.q(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
  h.title = id => { const e = h.q('#gr-row-' + id + ' .gr-hint'); return e ? e.getAttribute('title') : ''; };
  h.click = async s => { const e = h.q(s); if (!e) return false; realClick(h.w, e); await ticks(1); return true; };
  return h;
}
(async () => {
  section('4. През екрана');
  const GR = L({ П: [1, 2, 3, 6, 7, 8, 9, 11, 12, 13, 14, 15, 18, 19, 20, 21, 22, 25, 26] }), dek = new Array(31).fill('').map((x, i) => i >= 28 ? 'П' : '');
  const LK = { 26: 'О', 27: 'О', 28: 'О', 29: 'О', 30: 'О', 31: 'О' };
  const h = await open({ gran: { cur: GR, prev: dek }, bez: { cur: GR }, chast: { cur: OTP, staff: MALKO, locked: LK }, dve: { cur: L({ П: [4, 5] }) }, maika: { cur: L({}), staff: { maternity_from: '2026-10-01' } } });
  await h.click('#gr-row-bez .gr-hint');
  ok('без редове за декември → 04.01', /^04\.01/.test(h.t('.gr-even-day')), h.t('#gr-even'));
  h.w.grEvenClose();
  const pr = h.w.grData.prev_rows; h.w.grData.prev_rows = pr.concat([{ staff_id: 'bez', letters: dek }]);
  ok('сменен предходен месец → подсказката се смята наново', !/04\.01/.test(h.w.grHintText(h.w.grNormHint(h.w.grCalcById('bez')))), h.w.grHintText(h.w.grNormHint(h.w.grCalcById('bez'))));
  h.w.grData.prev_rows = pr;
  await h.click('#gr-row-gran .gr-hint');
  const dn = h.t('.gr-even-day');
  ok('29–31.12 са работни → друг ден, без 🚫, „Приложи“ е активен', !!dn && !/^04\.01/.test(dn) && !h.q('.gr-even-stop') && !h.q('#gr-even-yes').disabled, h.t('#gr-even'));
  await h.click('#gr-even-yes');
  ok('…и прилага: редът е на нормата', !h.q('#gr-even') && h.t('#gr-row-gran .gr-int') === '160' && !h.q('#gr-row-gran .gr-hint'), h.t('#gr-row-gran .gr-int'));
  ok('частичното в title', h.title('chast') === '💡 не може да се добави ден без 7 поредни работни дни — смени буквите / разместѝ почивките', h.title('chast'));
  await h.click('#gr-row-chast .gr-hint');
  ok('частичното в панела — без дни и без „Приложи“', !!h.q('#gr-even') && !h.q('#gr-even-yes') && !h.q('.gr-even-day') && /разместѝ почивките/.test(h.t('#gr-even-text')), h.t('#gr-even'));
  h.w.grEvenClose();
  ok('с дни: „най-много 2 дни (напр. П на …)“', h.w.grHintText({ kind: 'part', count: 2, letter: 'П', fit: [4, 12] }) ===
    'без 7 поредни работни дни може да се добавят най-много 2 дни (напр. П на 04.01 Пн и 12.01 Вт); останалото — смени буквите / разместѝ почивките', h.w.grHintText({ kind: 'part', count: 2, letter: 'П', fit: [4, 12] }));
  ok('2 смени → title „попълни още дни“, не „махни“', /попълни още дни/.test(h.title('dve')) && !/махни/.test(h.title('dve')), h.title('dve'));
  ok('цял месец майчинство → без 💡', !h.title('maika') && h.w.grNormHint(h.w.grCalcById('maika')) === null, h.title('maika'));
  h.w.grToggleOfficial(); await ticks(1);
  ok('официалният изглед: 2 смени → не „махни“', h.w.grOfficialOn() && /попълни още дни/.test(h.title('dve')) && !/махни/.test(h.title('dve')), h.title('dve'));
  report();
})();
