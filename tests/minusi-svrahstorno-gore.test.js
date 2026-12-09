/* „➖ Минуси“ — блокът „⚠ Свръхсторно — 956 над 955“ (#mn-over, с двете части:
   „Свръхсторно“ и „Сторно преди минуса“) е НАД таблицата с минусите, в двата
   изгледа, за обекта и за офиса. Сивите редове за грешки при зареждане
   (mn-od-err, mn-ur-err, mn-price-err, mn-preoc-catfail, mn-co-err) остават
   най-горе, над блока. Решение на Тенчо 07.12.2026 след писмо на Миглена
   („колегите не го виждат“ — блокът беше под всички артикули).

   Интеграционно в реда от index.html: client-orders.js, stock-returns.js,
   stock-differences.js, revaluation.js, revisions.js, notifications.js,
   minusi.js („чиста“ среда — разликите се зареждат, сиви редове няма).
   Средата „с грешка“ е без stock-differences.js → minusi.js не намира
   SD_CLOSED_STATUSES и вдига mnOdErr / mnUrErr по реалния път (mnLoadUr),
   не с ръчно вдигнат флаг.

   Мутационна проверка (07.12.2026) — всеки вариант е пуснат и е паднал:
     M1 блокът пак отдолу (`tbl += mnOverHtml(…)` — старият ред: сивите
        редове, таблицата, блокът) → exit 1, 20 ❌: „#mn-over е преди
        таблицата“ и „първият елемент / само #mn-over между…“ (2 роли ×
        2 изгледа × 2 среди) + четирите проверки след реалния клик;
     M2 блокът над сивите редове (`h = mnOverHtml(…) + h`) → exit 1, 12 ❌:
        „всеки сив ред … е над #mn-over“ и „между последния сив ред и
        таблицата е само #mn-over“ (2 роли × 2 изгледа) + четирите след клика.
   Чистият код: exit 0, 66 ✅.
*/
'use strict';

const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, section, report, ticks } = H;

const PLANTS = [['5519', 'Гоце Делчев'], ['7519', 'Гоце Делчев']].map(p => ({ plant: p[0], store_name: p[1] }));
const REASONS = ['клиентска поръчка (номер/дата)', 'последна бройка, липсва код']
  .map((l, i) => ({ id: i + 1, label: l, active: true, sort: i + 1, requires_note: i === 0 }));

const ADMIN = { email: 'm.pavlova@temax.bg', display_name: 'Миглена', role: 'admin', store_name: 'Централен офис' };
const GD = { email: 'managergdelchev@temax.bg', display_name: 'Управител ГД', role: 'manager', store_name: 'Гоце Делчев' };

const B = { store_name: 'Гоце Делчев', plant: '7519', uom: 'БР', doc_year: 2026 };
const mv = (id, material, desc, type, qty, date) =>
  Object.assign({ id, material, material_desc: desc, mvt_type: type, qty, mat_doc: 'D' + id, doc_item: '1', posting_date: date,
    real_code: null, reason_id: null, employee_name: null, note: null, filled_by: null, filled_at: null }, B);
/* Незакрит минус (таблицата има ред и в двата изгледа) + свръхсторно (99002:
   956 −3 над 955 +1) + сторно преди минуса (17279: 956 преди 2 дни, 955 вчера —
   от 09.12.2026 обектът вижда в карето само 955 от последните 7 дни, виж
   minusi-storno-7-dni.test.js; дотогава датите бяха 20.10 / 21.10). */
const NORMAL = [mv('n1', '17273', 'СИЛИКОН', '955', 1, '2026-10-14')];
const OVER = [mv('o1', '99002', 'СВРЪХ', '955', 1, '2026-10-10'), mv('o2', '99002', 'СВРЪХ', '956', -3, '2026-10-11')];
const dAgo = n => { const x = new Date(); x.setDate(x.getDate() - n); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
const EARLY = [mv('e1', '17279', 'ПЯНА', '956', -1, dAgo(2)), mv('e2', '17279', 'ПЯНА', '955', 1, dAgo(1))];

const MODS_CLEAN = ['client-orders.js', 'stock-returns.js', 'stock-differences.js', 'revaluation.js', 'revisions.js', 'notifications.js', 'minusi.js'];
const MODS_ERR = ['revaluation.js', 'revisions.js', 'minusi.js'];
const GREY = ['mn-od-err', 'mn-ur-err', 'mn-price-err', 'mn-preoc-catfail', 'mn-co-err'];

function resp(status, body) {
  const t = body == null ? '' : JSON.stringify(body);
  return Promise.resolve({ ok: status < 300, status, json: () => t ? Promise.resolve(JSON.parse(t)) : Promise.reject(new SyntaxError('empty')), text: () => Promise.resolve(t) });
}
function env(user, movs, mods) {
  const h = boot({ modules: mods, user, data: {} });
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
const FOLLOWS = 4; /* Node.DOCUMENT_POSITION_FOLLOWING */
const before = (a, b) => !!a && !!b && !!(a.compareDocumentPosition(b) & FOLLOWS);
const table = h => h.doc.getElementById(h.w.mnView === 'bymat' ? 'mn-bymat' : 'mn-daily');
const greys = h => GREY.map(id => h.doc.getElementById(id)).filter(Boolean);
/* Таблицата е в обвивка (div) — прякото дете на #mn-body, което я съдържа. */
const topOf = el => { while (el && el.parentNode && el.parentNode.id !== 'mn-body') el = el.parentNode; return el; };
const tag = (usr, view, envName) => usr.role + ' / ' + view + ' / ' + envName;

(async function run() {

  section('а+б. #mn-over е над таблицата — двата изгледа, обект и офис (чиста среда)');
  for (const usr of [GD, ADMIN]) {
    const h = env(usr, NORMAL.concat(OVER, EARLY), MODS_CLEAN); await open(h);
    ok(usr.role + ': чистата среда е без сиви редове (иначе не проверява „първи“)', greys(h).length === 0, greys(h).map(e => e.id).join(','));
    for (const view of ['daily', 'bymat']) {
      h.w.mnSetView(view); await ticks(4);
      const ov = h.doc.getElementById('mn-over'), t = table(h), body = h.doc.getElementById('mn-body');
      ok(tag(usr, view, 'чиста') + ': #mn-over има и двете части (99002 и „Сторно преди минуса“ 17279)',
        !!ov && ov.textContent.indexOf('956 над 955') >= 0 && ov.textContent.indexOf('99002') >= 0 && !!ov.querySelector('#mn-early') && ov.textContent.indexOf('17279') >= 0);
      ok(tag(usr, view, 'чиста') + ': таблицата е на място', !!t && t.querySelectorAll('tbody tr').length > 0);
      ok(tag(usr, view, 'чиста') + ': #mn-over е преди таблицата в DOM', before(ov, t));
      ok(tag(usr, view, 'чиста') + ': първият елемент в #mn-body е #mn-over', !!body && body.firstElementChild === ov && ov.nextElementSibling === topOf(t), body && body.firstElementChild && body.firstElementChild.id);
    }
  }

  section('в. Със сив ред за грешка — сивият ред е над #mn-over, блокът — над таблицата');
  for (const usr of [GD, ADMIN]) {
    const h = env(usr, NORMAL.concat(OVER, EARLY), MODS_ERR); await open(h);
    for (const view of ['daily', 'bymat']) {
      h.w.mnSetView(view); await ticks(4);
      const ov = h.doc.getElementById('mn-over'), t = table(h), g = greys(h);
      ok(tag(usr, view, 'грешка') + ': има сив ред „Разликите не се заредиха“', !!h.doc.getElementById('mn-od-err'));
      if (view === 'daily') ok(tag(usr, view, 'грешка') + ': в „Дневен“ и „Стоката на път / разликите…“', !!h.doc.getElementById('mn-ur-err'));
      ok(tag(usr, view, 'грешка') + ': всеки сив ред (' + g.map(e => e.id).join(', ') + ') е над #mn-over', g.length > 0 && g.every(e => before(e, ov)));
      ok(tag(usr, view, 'грешка') + ': #mn-over е преди таблицата', before(ov, t));
      ok(tag(usr, view, 'грешка') + ': между последния сив ред и таблицата е само #mn-over', !!g.length && h.doc.getElementById('mn-body').children[g.length] === ov && ov.nextElementSibling === topOf(t),
        Array.from(h.doc.getElementById('mn-body').children).map(e => e.id || e.tagName).join(' > '));
    }
  }

  section('г. Без свръхсторно — #mn-over го няма, таблицата е както преди');
  for (const usr of [GD, ADMIN]) {
    for (const [envName, mods] of [['чиста', MODS_CLEAN], ['грешка', MODS_ERR]]) {
      const h = env(usr, NORMAL, mods); await open(h);
      for (const view of ['daily', 'bymat']) {
        h.w.mnSetView(view); await ticks(4);
        const t = table(h), body = h.doc.getElementById('mn-body');
        ok(tag(usr, view, envName) + ': няма #mn-over', !h.doc.getElementById('mn-over'));
        const calc = h.w.mnCompute(h.w.mnMovs, h.w.mnThresholds);
        const tblHtml = view === 'bymat' ? h.w.mnByMatHtml(h.w.mnViewRows(calc)) : h.w.mnDailyHtml(h.w.mnViewRows(calc));
        const out = h.w.mnBodyHtml(calc);
        ok(tag(usr, view, envName) + ': mnBodyHtml = сивите редове + таблицата (същият низ като преди)',
          out.slice(-tblHtml.length) === tblHtml && /^(<div id="mn-[a-z-]+" style="color:#94a3b8;[^"]*">[^<]*<\/div>)*$/.test(out.slice(0, out.length - tblHtml.length)));
        ok(tag(usr, view, envName) + ': таблицата е веднага след сивите редове', !!t && body.children[greys(h).length] === topOf(t));
      }
    }
  }

  section('д. Реален клик по превключвателя на изгледа → блокът пак е отгоре');
  for (const usr of [GD, ADMIN]) {
    const h = env(usr, NORMAL.concat(OVER, EARLY), MODS_ERR); await open(h);
    realClick(h.w, h.doc.getElementById('mn-v-bymat')); await ticks(4);
    ok(usr.role + ': клик „📦 Незакрити по артикул“ → изгледът е bymat', h.w.mnView === 'bymat' && !!h.doc.getElementById('mn-bymat'));
    let ov = h.doc.getElementById('mn-over');
    ok(usr.role + ': след клика #mn-over е над #mn-bymat и под сивите редове', before(ov, h.doc.getElementById('mn-bymat')) && greys(h).every(e => before(e, ov)));
    realClick(h.w, h.doc.getElementById('mn-v-daily')); await ticks(4);
    ov = h.doc.getElementById('mn-over');
    ok(usr.role + ': клик „📋 Дневен“ → #mn-over е над #mn-daily и под сивите редове',
      h.w.mnView === 'daily' && before(ov, h.doc.getElementById('mn-daily')) && greys(h).length > 0 && greys(h).every(e => before(e, ov)));
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
