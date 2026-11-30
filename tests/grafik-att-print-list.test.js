/* „🖨 Лист“ на дневната присъствена — поправка 30.11.2026 (Тенчо):
   1. Ден: в таблицата — само хората на смяна по график + тези с реално отклонение (дошъл без смяна, К,
      друга смяна); почиващите — един ред „Почивка: …“ под таблицата, без подпис.
   2. Ориентацията — от самия лист: @page size/margin с !important (A4 портрет за деня, хоризонтално за
      седмицата), за да не я сменя друго @page; #s-app{min-height:100vh} не прелива в празна 2-ра страница.
   Лейаутът (1 страница) е мерен в Edge с данните на Раднево — jsdom не смята лейаут (правило 12).
   Път: истински клик „🖨 Лист“ → „Ден“ / „Седмица“; grafik-api — стъб на grApi в паметта.
   node tests/grafik-att-print-list.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, section, report, ticks } = H;

const person = (id, name, sector, order, L, extra) => Object.assign({ staff_id: id, name, short_name: '', sector, sector_order: order, hpd: 8,
  planned_letter: L, planned_code: L ? 'Д1/З' : '', planned_legend: null, on_shift: ['ЛД', 'ЗД', 'П', 'В', 'М', 'К'].indexOf(L) >= 0, change: null, mark: null }, extra || {});
// 27.11: на смяна — Ана (П), Боян (ЛД, болен — Б); без смяна — Вера (почивка), Галя (О — отпуск по график),
// Дими (почивка, но „дошъл без смяна“ П), Ели (почивка, К → Шумен), Жоро (В → друга смяна ЛД).
const DAY = () => [
  person('a', 'Ана Андреева', 'Каса', 10, 'П'),
  person('b', 'Боян Божков', 'Каса', 10, 'ЛД', { change: { actual: 'Б' } }),
  person('v', 'Вера Василева', 'Каса', 10, ''),
  person('g', 'Галя Гочева', 'Склад', 20, 'О'),
  person('d', 'Дими Димов', 'Склад', 20, '', { change: { actual: 'П' } }),
  person('e', 'Ели Енева', 'Склад', 20, '', { change: { actual: 'К', trip_store: 'Шумен' } }),
  person('z', 'Жоро Жеков', 'Склад', 20, 'В', { change: { actual: 'ЛД' } }),
  person('i', 'Иво Илиев', 'Офис', 30, '')
];

function env() {
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: { email: 'x@temax.bg', role: 'admin', store_name: 'Централен офис' } });
  const W = h.w, S = { calls: [], days: {} };
  W.grLogOut = function(){};
  W.grStore = 'Раднево';
  W.grApi = function(action, b){
    S.calls.push(Object.assign({ action }, b));
    const list = [];
    for (let i = 0; i < b.days; i++) { const dt = W.grIsoAdd(b.from, i); list.push({ date: dt, filed: true, daily: null, people: (S.days[dt] || DAY)() }); }
    return Promise.resolve({ ok: true, data: { store: b.store, from: b.from, list } });
  };
  return { h, W, d: h.doc, S };
}
async function printVia(x, which) {
  x.W.grAttPrintOpen();   // бутонът „🖨 Лист“ (onclick="grAttPrintOpen()") — кликът по него е в grafik-2b.test.js
  await ticks(1);
  realClick(x.W, x.d.getElementById(which === 'day' ? 'gr-attp-day' : 'gr-attp-week'));
  await ticks(4);
}
const rowsOf = d => Array.from(d.querySelectorAll('#gra-tbl tr.gra-row')).map(r => Array.from(r.children).map(c => c.textContent));
const cssOf = d => d.querySelector('#mod-print style').textContent;

(async () => {
  section('1. Ден: на смяна + отклонения в таблицата, почиващите — един ред под нея');
  {
    const x = env(); x.W.grAtt = { date: '2026-11-27' };
    await printVia(x, 'day');
    const rq = x.S.calls.filter(c => c.action === 'daily_range').pop();
    ok('истинският клик „Ден“ стига до daily_range (27.11, 1 ден)', rq && rq.from === '2026-11-27' && rq.days === 1, JSON.stringify(rq));
    const r = rowsOf(x.d);
    ok('в таблицата: Ана, Боян (Б — на смяна по график), Дими (+П), Ели (К), Жоро (друга смяна) — номерирани 1..5',
      r.map(c => c[0] + ' ' + c[1]).join('|') === '1 Ана Андреева|2 Боян Божков|3 Дими Димов|4 Ели Енева|5 Жоро Жеков', r.map(c => c[0] + ' ' + c[1]).join('|'));
    ok('отклоненията — с реалното: Боян „Б — болничен“, Дими „+ П (без смяна)“, Ели „К → Шумен“, Жоро „ЛД (вместо В)“',
      r[1][3] === 'Б — болничен' && r[2][3] === '+ П (без смяна)' && r[3][3] === 'К → Шумен' && r[4][3] === 'ЛД (вместо В)', JSON.stringify(r.map(c => c[3])));
    const rest = x.d.getElementById('gra-rest');
    ok('под таблицата: „Почивка: Вера Василева, Галя Гочева (О), Иво Илиев“', !!rest && rest.textContent === 'Почивка: Вера Василева, Галя Гочева (О), Иво Илиев', rest && rest.textContent);
    ok('редът за почивка е след таблицата и преди подписите, без колона за подпис',
      !!rest && rest.previousElementSibling.id === 'gra-tbl' && rest.nextElementSibling.classList.contains('gra-sign') && !rest.querySelector('td'));
    ok('секторите — само на хората в таблицата (Офис го няма — Иво почива)',
      Array.from(x.d.querySelectorAll('#gra-tbl tr.gra-sec td')).map(t => t.textContent).join('|') === 'Каса|Склад');
    const css = cssOf(x.d);
    ok('ден: @page A4 портрет с !important и полето с !important', /@page\{size:A4 portrait !important;margin:10mm !important;\}/.test(css), css.slice(0, 90));
    ok('#s-app{min-height:0} — само в @media print', /@media print\{[^}]*\}#s-app\{min-height:0 !important;\}\}/.test(css) && !/^[^@]*#s-app/.test(css.replace(/@media print\{.*$/, '')));
  }

  section('2. Ден, в който никой не е на смяна; ден без почиващи');
  {
    const x = env(); x.W.grAtt = { date: '2026-11-29' };
    x.S.days['2026-11-29'] = () => [person('v', 'Вера Василева', 'Каса', 10, ''), person('i', 'Иво Илиев', 'Офис', 30, '')];
    await printVia(x, 'day');
    ok('само почиващи → „Няма хора на смяна.“ и всички в реда „Почивка“',
      x.d.querySelector('#gra-tbl tbody').textContent === 'Няма хора на смяна.' && x.d.getElementById('gra-rest').textContent === 'Почивка: Вера Василева, Иво Илиев');
    x.W.grAtt = { date: '2026-11-30' };
    x.S.days['2026-11-30'] = () => [person('a', 'Ана Андреева', 'Каса', 10, 'П')];
    x.W.showModule('grafik');
    await printVia(x, 'day');
    ok('без почиващи — без реда „Почивка“', rowsOf(x.d).length === 1 && !x.d.getElementById('gra-rest'));
    x.S.days['2026-11-30'] = () => [];
    x.W.showModule('grafik');
    await printVia(x, 'day');
    ok('без хора изобщо — старото „Няма служители в графика.“ (не „Няма хора на смяна“)', /Няма служители в графика/.test(x.d.querySelector('#gra-tbl tbody').textContent));
  }

  section('3. Седмица: всички 8 души (подпис по ден), A4 хоризонтално с !important');
  {
    const x = env(); x.W.grAtt = { date: '2026-11-27' };
    await printVia(x, 'week');
    const rq = x.S.calls.filter(c => c.action === 'daily_range').pop();
    ok('истинският клик „Седмица“ → daily_range от понеделник 23.11, 7 дни', rq && rq.from === '2026-11-23' && rq.days === 7);
    ok('седмицата не се филтрира — всички 8, без ред „Почивка“', rowsOf(x.d).length === 8 && !x.d.getElementById('gra-rest'));
    const css = cssOf(x.d);
    ok('седмица: @page A4 хоризонтално с !important, поле 8mm 10mm с !important', /@page\{size:A4 landscape !important;margin:8mm 10mm !important;\}/.test(css), css.slice(0, 90));
    ok('и седмицата неутрализира #s-app{min-height} при печат', /@media print\{[^}]*\}#s-app\{min-height:0 !important;\}\}/.test(css));
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
