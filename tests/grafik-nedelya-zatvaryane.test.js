/* Официалният график, неделята (Тенчо, 23.12.2026, по поправките на ТРЗ — Търговище, Кърджали, Раднево 01.2027;
   сесия grafik-trz-pravila-norma):
   Всяка неделя с хора на работа — поне един до затваряне, 18:30 (E.coverSunday).
   node tests/grafik-nedelya-zatvaryane.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const { ok, section, report } = require('../.claude/skills/tmax-jsdom-test/harness');
const ROOT = path.resolve(process.argv[2] || '.');
const E = require(path.join(ROOT, 'grafik-engine.js'));
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8')).setups['2026-11'];
const YM = '2027-01', M = E.monthInfo(YM, []);                   // 1.01 — петък, празник; недели: 3, 10, 17, 24, 31; норма 160
const lm = ET.letter_map.map(l => l.letter === 'ЗД' && l.day_kind === 'З1' && !l.hours_per_day ? Object.assign({}, l, { code: 'Д5/З' }) : l);
// Правилата отпреди 30.12.2026 — по тях се отваря подаден преди това месец (E.filedRules); новите — в grafik-pravila-trz.test.js.
const NEW = Object.assign({}, ET, { season: 'З1', letter_map: lm, extra_days: [], day_codes: [], hours_codes: [] }), SETUP = E.filedRules(NEW, []);
const P = E.prepare(SETUP);
const put = m => { const a = new Array(31).fill(''); Object.keys(m).forEach(d => { a[d - 1] = m[d]; }); return a; };
const WD = M.dates.map((_, i) => i + 1).filter(d => E.isRegularDay(M, d - 1));
const UN = { under_norm_ok: true, under_norm_reason: 'тест' };
const who = (id, L, st, locked) => ({ staff: Object.assign({ id, hours_per_day: 8 }, UN, st), letters: put(L), locked: locked || {} });
const month = (rows, o, s) => E.computeMonth(s || SETUP, YM, rows, null, o).rows;
const at = (rs, d) => rs.map(x => x.codes[d - 1]).join(' ');
const j = JSON.stringify, hrs = c => E.officialTotals(P, M, c, 8).hours;

const wd = n => Object.fromEntries(WD.slice(0, n).map(d => [d, 'П']));
section('1. Неделя до затваряне');
{
  const r = month([who('a', { 10: 'М' }), who('b', { 10: 'М' })]);
  ok('само Д6/2 → точно един става Д6/3', at(r, 10) === 'Д6/3 Д6/2', at(r, 10));
  ok('часовете — същите; не е „сменен“ ден от изравняването', r[0].official === 8 && !r[0].changed.length && r[0].before[9] === 'Д6/3', j(r[0].changed));
  ok('сам човек с „П“ → Д6/3', at(month([who('a', { 10: 'П' })]), 10) === 'Д6/3');
  ok('има Д6/1 → без промяна', at(month([who('a', { 10: 'М' }), who('b', { 10: 'ЗД' })]), 10) === 'Д6/2 Д6/1');
  ok('има Д6/3 → без промяна', at(month([who('a', { 10: 'М' }), who('b', { 10: 'В' })]), 10) === 'Д6/2 Д6/3');
  ok('първо „П“, после „М“', at(month([who('a', { 10: 'М' }), who('b', { 10: 'П' })]), 10) === 'Д6/2 Д6/3');
  const t = month([who('a', { 3: 'М', 10: 'М' }), who('b', { 3: 'М', 10: 'М' })]);
  ok('редуват се: 3.01 — първият, 10.01 — вторият', at(t, 3) === 'Д6/3 Д6/2' && at(t, 10) === 'Д6/2 Д6/3', at(t, 3) + ' / ' + at(t, 10));
  ok('🔒 не се мести; мести се другият', at(month([who('a', { 10: 'М' }, null, { 10: 'Д6/2' }), who('b', { 10: 'М' })]), 10) === 'Д6/2 Д6/3');
  ok('4 ч. (Д5/1, до 12:00) не покрива → осемчасовият', at(month([who('a', { 10: 'П' }, { hours_per_day: 4 }), who('b', { 10: 'М' })]), 10) === 'Д5/1 Д6/3');
  ok('извън човекочасовете — не покрива и не се мести', at(month([who('a', { 10: 'ЗД' }, { not_in_store_hours: true }), who('b', { 10: 'М' })]), 10) === 'Д6/1 Д6/3');
  ok('празна неделя — нищо', at(month([who('a', { 11: 'П' })]), 10) === '');
  ok('подаден по старите правила — без', at(month([who('a', { 10: 'М' })], { oldTrz: true }), 10) === 'Д6/2');
  ok('подаден само с правилото за нормата (oldDays) — без', at(month([who('a', { 10: 'М' })], { oldDays: true }), 10) === 'Д6/2');
  ok('подаден: смяната е от снимката — остава на втория', at(month([who('a', { 10: 'М' }), who('b', { 10: 'М' })], { snap: { a: put({ 10: 'Д6/2' }), b: put({ 10: 'Д6/3' }) } }), 10) === 'Д6/2 Д6/3');
  {
    const a = [who('x', { 10: 'М' }), who('y', { 10: 'ЗД' }, { not_in_store_hours: true })], f = month(a), snap = { x: f[0].codes.slice(), y: f[1].codes.slice() };
    const b = month([a[0], who('y', { 10: 'ЗД' })], { snap }), c = month([who('x', { 10: 'М' }, { not_in_store_hours: true }), who('y', { 10: 'ЗД' })], { snap });
    ok('подаден: смяна на отметката на друг човек (или на самия) не мести кода от снимката', at(f, 10) === 'Д6/3 Д6/1' && at(b, 10) === 'Д6/3 Д6/1' && at(c, 10) === 'Д6/3 Д6/1', [f, b, c].map(q => at(q, 10)).join(' / '));
  }
  ok('официално на друг обект (няма го в Excel за ТРЗ) — не покрива и не се мести', at(month([who('a', { 10: 'ЗД' }, { official_store: 'Враца' }), who('b', { 10: 'М' })]), 10) === 'Д6/1 Д6/3' &&
    at(month([who('a', { 10: 'П' }, { official_store: 'Враца' }), who('b', { 10: 'М' })]), 10) === 'Д6/2 Д6/3');
  ok('…снимка без покриване — не се измисля', at(month([who('a', { 10: 'М' })], { snap: { a: put({ 10: 'Д6/2' }) } }), 10) === 'Д6/2');
  // Изравняването сваля единствения Д6/1 → Д6/2: неделята остава без → Д6/3, пак 160.
  const c = month([{ staff: { id: 'c', hours_per_day: 8 }, letters: put(Object.assign(wd(19), { 31: 'ЗД' })), locked: {} }])[0];
  ok('изравняването сваля единствения до 18:30 → Д6/3, часовете 160', c.codes[30] === 'Д6/3' && c.official === 160 && j(c.changed) === j([{ day: 31, from: 'Д6/1', to: 'Д6/3' }]), j([c.codes[30], c.official, c.changed]));
  // Няма код за втора смяна в неделя → Д6/1, само ако нормата позволява.
  const nb = Object.assign({}, SETUP, { letter_map: lm.filter(l => !(l.letter === 'В' && l.day_kind === 'Н')) });
  const n1 = month([who('a', { 10: 'М' })], null, nb)[0];
  ok('без Д6/3 в картата: Д6/1, +1 ч. под нормата', n1.codes[9] === 'Д6/1' && n1.official === 9 && n1.official === hrs(n1.codes) && n1.diff === n1.official - n1.target, j([n1.codes[9], n1.official, n1.diff]));
  ok('…причината „разрешено под нормата“ остава в съобщението', /тест/.test(n1.message) && n1.under_norm === 'тест', n1.message);
  const n2 = month([{ staff: { id: 'a', hours_per_day: 8 }, letters: put(Object.assign(wd(19), { 31: 'М' })), locked: {} }], null, nb)[0];
  ok('…при точна норма — не (над нормата никога)', n2.codes[30] === 'Д6/2' && n2.official === 160, j([n2.codes[30], n2.official]));
}

section('2. Случайни обекти');
{
  let seed = 7, bad = [], sundays = 0; const rnd = k => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % k; };
  const Ls = ['', '', 'П', 'П', 'ЗД', 'ЗД', 'М', 'В', 'О'];
  for (let t = 0; t < 120; t++) {                                  // първите 60 — по старите правила, другите — по новите
    const rows = Array.from({ length: 5 }, (_, i) => ({ staff: { id: 'p' + i, hours_per_day: 8 }, letters: Array.from({ length: 31 }, () => Ls[rnd(Ls.length)]), locked: {} }));
    const out = month(rows, null, t < 60 ? SETUP : NEW);
    out.forEach((x, i) => {
      if (x.reachable && (x.official > x.target || (x.official < x.target - 3))) bad.push('норма ' + t + '/' + i);
      if (x.official !== hrs(x.codes)) bad.push('сбор ' + t + '/' + i);
      if (x.changed.some(q => q.to !== x.codes[q.day - 1])) bad.push('changed ' + t + '/' + i);
    });
    const snap = Object.fromEntries(out.map((x, i) => ['p' + i, x.codes.slice()]));
    if (j(month(rows, { snap }, t < 60 ? SETUP : E.filedRules(NEW, [{ staff_id: 'p0', trz_week: true }])).map(x => x.codes)) !== j(out.map(x => x.codes))) bad.push('снимка ' + t);
    [3, 10, 17, 24, 31].forEach(d => {
      const on = out.filter(x => /^Д/.test(x.codes[d - 1]));
      if (!on.length) return;
      sundays++;
      if (on.some(x => x.codes[d - 1] !== 'Д6/2')) return;
      // Без покриване — само ако почивката ≥ 12 ч. не позволява на никого (тук не се случва).
      bad.push('неделя ' + t + '/' + d);
    });
  }
  ok('60 обекта: нормата, сборът, changed и снимката са верни; няма неделя без човек до 18:30', !bad.length && sundays > 150, sundays + ' недели; ' + bad.slice(0, 6).join(', '));
}
report();
