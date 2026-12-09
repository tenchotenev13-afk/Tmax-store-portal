/* „➖ Минуси“ — карето „⚠ Сторно преди минуса (956 преди 955)“ (#mn-early в
   #mn-over) за ОБЕКТА показва само двойките, чийто 955 е от последните 7 дни:
   posting_date ≥ today() − 6 (местна дата). По-старите остават само като
   червения надпис „⚠ сторно преди минуса“ на реда в „📋 Дневен“. Офисът
   (mnIsCO) вижда целия списък — в конкретен обект и във „Всички обекти“.
   „⚠ Свръхсторно — 956 над 955“ — без промяна за всички. Няма свръхсторно и
   няма сторно в 7-те дни → карето го няма. calc.early не се реже — филтърът е
   само при рисуването (mnBodyHtml → mnEarlyRecent). Решение на Тенчо
   09.12.2026 след писмо на Миглена („колегите не го виждат“ — списъкът расте).

   Часовникът е закован (w.Date = Frozen), process.env.TZ = Europe/Sofia —
   доказано в теста с отместването (+02 през декември).

   Интеграционно в реда от index.html: client-orders.js, stock-returns.js,
   stock-differences.js, revaluation.js, revisions.js, notifications.js,
   minusi.js.

   Мутационна проверка (09.12.2026) — всеки вариант е пуснат и е паднал:
     M1 без филтъра (`var early = calc.early;`) → exit 1 (обектът вижда −7,
        старите и карето при „само стари“);
     M2 филтърът и за офиса (`var early = mnEarlyRecent(calc.early);`) →
        exit 1 (admin в обект и във „Всички обекти“ губи старите);
     M3 граница −7 вместо −6 (`mnAddDays(today(), -7)`) → exit 1 (точно
        today()−7 влиза в карето);
     M4 дата по UTC (`new Date().toISOString().slice(0, 10)` вместо today())
        → exit 1 (00:30 местно взима предния ден).
   Чистият код: exit 0.
*/
'use strict';

process.env.TZ = 'Europe/Sofia';

const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks } = H;

const PLANTS = [['7519', 'Гоце Делчев']].map(p => ({ plant: p[0], store_name: p[1] }));
const REASONS = ['клиентска поръчка (номер/дата)', 'последна бройка, липсва код']
  .map((l, i) => ({ id: i + 1, label: l, active: true, sort: i + 1, requires_note: i === 0 }));

const ADMIN = { email: 'm.pavlova@temax.bg', display_name: 'Миглена', role: 'admin', store_name: 'Централен офис' };
const GD = { email: 'managergdelchev@temax.bg', display_name: 'Управител ГД', role: 'manager', store_name: 'Гоце Делчев' };

const B = { store_name: 'Гоце Делчев', plant: '7519', uom: 'БР', doc_year: 2026 };
const mv = (id, material, desc, type, qty, date) =>
  Object.assign({ id, material, material_desc: desc, mvt_type: type, qty, mat_doc: 'D' + id, doc_item: '1', posting_date: date,
    real_code: null, reason_id: null, employee_name: null, note: null, filled_by: null, filled_at: null }, B);
const pair = (mat, d956, d955) => [mv('s' + mat, mat, 'АРТ ' + mat, '956', -1, d956), mv('m' + mat, mat, 'АРТ ' + mat, '955', 1, d955)];

/* „Днес“ = 09.12.2026 → today()−6 = 03.12, today()−7 = 02.12. */
const IN6 = pair('20006', '2026-12-01', '2026-12-03');   /* 955 точно на today()−6 → вътре */
const OUT7 = pair('20007', '2026-11-30', '2026-12-02');  /* 955 точно на today()−7 → вън */
const D4 = pair('20004', '2026-12-02', '2026-12-04');    /* 955 на 04.12 */
const OLD = pair('17279', '2026-10-20', '2026-10-21');   /* най-старият от реалния списък */
const OVER = [mv('o1', '99002', 'СВРЪХ', '955', 1, '2026-10-10'), mv('o2', '99002', 'СВРЪХ', '956', -3, '2026-10-11')];
const NORMAL = [mv('n1', '17273', 'СИЛИКОН', '955', 1, '2026-12-08')];

const MODS = ['client-orders.js', 'stock-returns.js', 'stock-differences.js', 'revaluation.js', 'revisions.js', 'notifications.js', 'minusi.js'];

function resp(status, body) {
  const t = body == null ? '' : JSON.stringify(body);
  return Promise.resolve({ ok: status < 300, status, json: () => t ? Promise.resolve(JSON.parse(t)) : Promise.reject(new SyntaxError('empty')), text: () => Promise.resolve(t) });
}
function env(user, movs, nowIso) {
  const h = boot({ modules: MODS, user, data: {} });
  const RealDate = h.w.Date, ms = new RealDate(nowIso).getTime();
  class Frozen extends RealDate {
    constructor(...a) { if (a.length === 0) super(ms); else super(...a); }
    static now() { return ms; }
  }
  h.w.Date = Frozen; h.RealDate = RealDate;
  h.w.fetch = function (url, init) {
    const m = ((init && init.method) || 'GET').toUpperCase();
    const u = String(url);
    const tbl = (u.match(/\/rest\/v1\/([a-z_]+)/) || [])[1];
    const q = decodeURIComponent(u.split('?')[1] || '');
    if (m !== 'GET') return resp(204, null);
    if (tbl === 'app_settings') return resp(200, [{ key: 'minus_stores', value: 'Гоце Делчев' }]);
    if (tbl === 'minus_plants') return resp(200, PLANTS);
    if (tbl === 'minus_reasons') { const cols = ((q.match(/select=([^&]+)/) || [])[1] || '*').split(','); return resp(200, REASONS.map(r => cols[0] === '*' ? r : cols.reduce((o, c) => (c in r ? (o[c] = r[c], o) : o), {}))); }
    if (tbl === 'minus_movements') {
      if (/offset=[1-9]/.test(q)) return resp(200, []);
      return resp(200, movs.map(x => Object.assign({}, x)));
    }
    return resp(200, []);
  };
  return h;
}
async function open(h) { await h.w.loadMinusi(); await ticks(10); }
const earlyMats = h => Array.from(h.doc.querySelectorAll('#mn-early tr.mn-early-row')).map(tr => tr.children[tr.children.length === 6 ? 1 : 0].textContent).sort();
const rowState = (h, id) => { const tr = h.doc.getElementById('mn-row-' + id); const td = tr && tr.querySelector('td.mn-state'); return td ? td.textContent : null; };
const NOON = '2026-12-09T12:00:00+02:00';

(async function run() {

  section('0. Часовникът и поясът');
  {
    const h = env(GD, NORMAL, NOON);
    ok('TZ: 09.12.2026 е +02 (зимно)', new h.RealDate('2026-12-09T12:00:00').getTimezoneOffset() === -120);
    ok('today() = 2026-12-09', h.w.today() === '2026-12-09', h.w.today());
    h.w.Date = h.RealDate; const h2 = env(GD, NORMAL, '2026-12-10T00:30:00+02:00');
    ok('00:30 местно на 10.12 (UTC 09.12 22:30) → today() = 2026-12-10', h2.w.today() === '2026-12-10' && new h2.w.Date().toISOString().slice(0, 10) === '2026-12-09', h2.w.today());
  }

  section('а+б. Обект: today()−6 вътре, today()−7 вън; старият ред пак носи ⚠ в „Дневен“');
  {
    const h = env(GD, [].concat(NORMAL, IN6, OUT7, OLD), NOON); await open(h);
    const mats = earlyMats(h);
    ok('обектът: #mn-early има 20006 (955 на 03.12 = today()−6)', mats.indexOf('20006') >= 0, mats.join(','));
    ok('обектът: 20007 (955 на 02.12 = today()−7) НЕ е в карето', mats.indexOf('20007') < 0, mats.join(','));
    ok('обектът: 17279 (21.10) НЕ е в карето', mats.indexOf('17279') < 0, mats.join(','));
    ok('обектът: в карето е точно 1 ред', mats.length === 1, mats.join(','));
    ok('„Дневен“: редът на 20007 има „⚠ сторно преди минуса“', /⚠ сторно преди минуса/.test(rowState(h, 'm20007') || ''), rowState(h, 'm20007'));
    ok('„Дневен“: редът на 17279 има „⚠ сторно преди минуса“', /⚠ сторно преди минуса/.test(rowState(h, 'm17279') || ''), rowState(h, 'm17279'));
    ok('„Дневен“: редът на 20006 има „⚠ сторно преди минуса“', /⚠ сторно преди минуса/.test(rowState(h, 'm20006') || ''), rowState(h, 'm20006'));
    ok('„Дневен“: червеният стил на 17279 е на място', /color:#b91c1c/.test((h.doc.querySelector('#mn-row-m17279 td.mn-state') || {}).getAttribute ? h.doc.querySelector('#mn-row-m17279 td.mn-state').getAttribute('style') || '' : ''));
  }

  section('б. 00:30 местно на 10.12 (UTC — 09.12) → прозорецът е от 04.12');
  {
    const h = env(GD, [].concat(NORMAL, IN6, D4), '2026-12-10T00:30:00+02:00'); await open(h);
    const mats = earlyMats(h);
    ok('00:30: 20004 (04.12 = today()−6 по местна дата) е вътре', mats.indexOf('20004') >= 0, mats.join(','));
    ok('00:30: 20006 (03.12 = today()−7 по местна дата) е вън — не по UTC деня', mats.indexOf('20006') < 0, mats.join(','));
  }

  section('в. Обект само със стари сторна и без свръхсторно → няма #mn-over');
  {
    const h = env(GD, [].concat(NORMAL, OUT7, OLD), NOON); await open(h);
    ok('няма #mn-over', !h.doc.getElementById('mn-over'));
    ok('таблицата „Дневен“ е на място, с ⚠ на старите', !!h.doc.getElementById('mn-daily') && /⚠ сторно преди минуса/.test(rowState(h, 'm17279') || ''));
    h.w.mnSetView('bymat'); await ticks(4);
    ok('„По артикул“: също няма #mn-over', !h.doc.getElementById('mn-over') && !!h.doc.getElementById('mn-bymat'));
  }

  section('г. Обект със свръхсторно → то се вижда цяло, независимо от датите');
  {
    const h = env(GD, [].concat(NORMAL, OVER, OLD), NOON); await open(h);
    const ov = h.doc.getElementById('mn-over');
    ok('#mn-over има „956 над 955“ и 99002 (10–11.10)', !!ov && ov.textContent.indexOf('956 над 955') >= 0 && ov.textContent.indexOf('99002') >= 0);
    ok('без сторно в 7-те дни → няма #mn-early', !h.doc.getElementById('mn-early'));
    const h2 = env(GD, [].concat(NORMAL, OVER, OLD, IN6), NOON); await open(h2);
    ok('свръхсторно + сторно в 7-те дни → и двете части, без 17279', !!h2.doc.getElementById('mn-over') && earlyMats(h2).join(',') === '20006' && h2.doc.getElementById('mn-over').textContent.indexOf('99002') >= 0);
  }

  section('д. Офис (admin) — в конкретен обект и във „Всички обекти“ → всички сторна');
  {
    const h = env(ADMIN, [].concat(NORMAL, IN6, OUT7, OLD), NOON); await open(h);
    ok('admin е в конкретен обект (не „Всички“)', h.w.mnStore === 'Гоце Делчев' && !h.w.mnIsAll(), h.w.mnStore);
    ok('admin / обект: #mn-early има 17279, 20006, 20007', earlyMats(h).join(',') === '17279,20006,20007', earlyMats(h).join(','));
    h.w.mnSetStore(h.w.MN_ALL); await ticks(10);
    ok('admin е във „Всички обекти“', h.w.mnIsAll());
    ok('admin / Всички: #mn-early има 17279, 20006, 20007', earlyMats(h).join(',') === '17279,20006,20007', earlyMats(h).join(','));
    ok('admin / Всички: колоната „Обект“ е в карето', !!h.doc.querySelector('#mn-early tr.mn-early-row td.mn-store'));
    const h2 = env(ADMIN, [].concat(NORMAL, OUT7, OLD), NOON); await open(h2);
    ok('admin само със стари: карето е там (17279, 20007)', !!h2.doc.getElementById('mn-over') && earlyMats(h2).join(',') === '17279,20007', earlyMats(h2).join(','));
  }

  section('е. calc.early не се реже — същият масив, същият брой');
  {
    const h = env(GD, [].concat(NORMAL, IN6, OUT7, OLD), NOON); await open(h);
    const calc = h.w.mnCompute(h.w.mnMovs, h.w.mnThresholds);
    const before = calc.early, n = before.length, snap = before.slice();
    ok('calc.early има и трите двойки (обектът)', n === 3, String(n));
    h.w.mnBodyHtml(calc);
    ok('след mnBodyHtml: calc.early е същият обект, същият брой и същите елементи',
      calc.early === before && calc.early.length === n && snap.every((e, i) => calc.early[i] === e));
    const out = h.w.mnEarlyRecent(calc.early);
    ok('mnEarlyRecent връща нов масив, без да пипа входа', out !== calc.early && calc.early.length === 3 && out.length === 1);
    ok('mnEarlyRecent(null) → []', Array.isArray(h.w.mnEarlyRecent(null)) && h.w.mnEarlyRecent(null).length === 0);
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
