/* sbGet / sbGetOk страницират сами (22.12.2026, сесия sbget-autopage).

   PostgREST реже всеки GET на 1000 реда БЕЗ грешка. Втори инцидент: Трансфери
   (14.12) — transfer_cargo_events минаха 1000, „получен“ отпадна, единиците
   стояха „в път“, а седмичният отчет ги броеше за застояли.

   ПРАВИЛОТО (shared.js, sbFetchRest):
     - без limit= и точно 1000 реда → още страници по 1000 до непълна;
     - limit= в заявката → нищо не се пипа (една заявка);
     - страниците са с детерминиран ред: без order= → order=id.asc (или ключа
       от SB_PAGE_KEYS), с order= без ключа → ключът като tiebreaker;
     - провал на страница → sbGet: toast + .partial; sbGetOk: ok:false;
     - rpc/ и sbGetAll — както досега.

   Фалшивият PostgREST тук е ЗЛОНАМЕРЕН нарочно: реже на 1000, уважава
   limit/offset/order, а редовете с равен ключ за сортиране (и всичко без
   order=) връща в РАЗЛИЧЕН ред при всяка заявка — точно както Postgres няма
   задължение да пази реда. Без tiebreaker страниците се припокриват.

   СЕКЦИЯ 9 (Трансфери + седмичен отчет) НЕ пази тази поправка: от 57376339
   (сесия transfers-1000-limit) transfers.js и report.js четат товари и
   отметки през sbGetAll / reportGetAll (limit= → автоматичното странициране
   не се включва). Мутант „без странициране“ върху 58b8ef8a: секция 9 минава,
   падат секции 1–8. Секция 9 остава като пазач на ТЯХНАТА поправка;
   sbGet / sbGetOk се пазят от секции 1–8 (решение на Тенчо 22.12).

   Пускане:  node tests/sbget-autopage.test.js .
*/
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks, realClick } = H;

const ADMIN = { id: 'adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };

/* ── Мини-PostgREST с max-rows = 1000 ─────────────────────────────────── */
let seed = 1;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
function params(url) {
  const out = {};
  (url.split('?')[1] || '').split('&').forEach(p => { const i = p.indexOf('='); if (i > 0) out[p.slice(0, i)] = decodeURIComponent(p.slice(i + 1)); });
  return out;
}
function pgrest(rows, opts) {
  opts = opts || {};
  return function (url) {
    const p = params(url);
    let r = rows.slice();
    if (opts.filter) r = r.filter(row => opts.filter(row, p));
    /* Неопределен ред: разбъркано при всяка заявка. Сортирането е стабилно,
       значи равните по order= остават разбъркани — като в Postgres. */
    r = shuffle(r);
    if (p.order) {
      const keys = p.order.split(',').map(s => { const x = s.split('.'); return { c: x[0], d: x[1] === 'desc' ? -1 : 1 }; });
      r.sort((a, b) => {
        for (const k of keys) { const A = a[k.c], B = b[k.c]; if (A < B) return -k.d; if (A > B) return k.d; }
        return 0;
      });
    }
    const off = Number(p.offset || 0);
    const lim = Math.min(p.limit != null ? Number(p.limit) : 1000, 1000);
    return r.slice(off, off + lim).map(x => Object.assign({}, x));
  };
}
const mkRows = (n, extra) => Array.from({ length: n }, (_, i) => Object.assign({ id: 'r' + String(i).padStart(5, '0'), created_at: '2026-12-01T00:00:00Z', n: i }, extra ? extra(i) : {}));
const uniq = a => new Set(a).size === a.length;
const getsTo = (h, t) => h.calls.get.filter(u => u.indexOf('/rest/v1/' + t + '?') >= 0 || /\/rest\/v1\/[^?]+$/.test(u) && u.endsWith('/' + t));

function env(data, extra) {
  return boot(Object.assign({ modules: [], user: ADMIN, data: data }, extra || {}));
}

/* ── Портал Трансфери + отчет: 1200 събития, последното е „получен“ ────── */
function freeze(w, iso) {
  const Real = w.Date, ms = new Real(iso).getTime();
  w.Date = class extends Real {
    constructor(...a) { if (a.length === 0) super(ms); else super(...a); }
    static now() { return ms; }
  };
}
function inList(p, col) { const v = p[col]; const m = v && /^in\.\((.*)\)$/.exec(v); return m ? m[1].split(',') : null; }
function byCols(cols) {
  return function (row, p) {
    for (const c of cols) { const l = inList(p, c); if (l && l.indexOf(String(row[c])) < 0) return false; const e = p[c] && /^eq\.(.*)$/.exec(p[c]); if (e && String(row[c]) !== e[1]) return false; }
    return true;
  };
}
/* „в път“ от 01.12 до 22.12 = 21 дни → застоял, ако „получен“ се изгуби. */
const TF = [{ id: 't1', transfer_num: 'Логистика 2-0001', from_store: 'Логистика 2', mode: 'bus', depart_date: '2026-12-01', depart_time: '08:00',
  stops: [], end_store: 'Сливен', status: 'planned', created_at: '2026-12-01T05:00:00Z' }];
const CG = [1, 2, 3, 4, 5, 6].map(i => ({ id: 'u' + i, transfer_id: 't1', position: i, kind: 'pallet', qty: 1, recipient_store: 'Сливен',
  transfer_points: [], note: null, client_order_ids: [], transport_order_ids: [], claim_numbers: [], goods_doc: null }))
  .concat([{ id: 'nz', transfer_id: 't1', position: 7, kind: 'pallet', qty: 1, recipient_store: 'Сливен', transfer_points: [], note: null,
    client_order_ids: [], transport_order_ids: [], claim_numbers: [], goods_doc: null }]);
/* 1194 шумови събития върху „nz“ (проблем/решен, като в живите данни
   много отметки) + 6 „получен“ за u1..u6 — най-късните, т.е. отвъд 1000-ия. */
const EV = [];
for (let i = 0; i < 1194; i++) {
  const ts = new Date(Date.UTC(2026, 11, 2, 0, 0, i)).toISOString();
  EV.push({ id: 'e' + String(i).padStart(5, '0'), transfer_id: 't1', cargo_id: 'nz', store_name: 'Сливен',
    event: i % 2 ? 'resolved' : 'problem', resolves_id: i % 2 ? 'e' + String(i - 1).padStart(5, '0') : null, problem_kind: 'damaged', created_at: ts, photos: [] });
}
EV.push({ id: 'e99999', transfer_id: 't1', cargo_id: 'nz', store_name: 'Сливен', event: 'received', created_at: '2026-12-14T09:00:00Z', photos: [] });
[1, 2, 3, 4, 5, 6].forEach(i => EV.push({ id: 'z' + i, transfer_id: 't1', cargo_id: 'u' + i, store_name: 'Сливен', event: 'received',
  created_at: '2026-12-14T10:00:0' + i + 'Z', photos: [] }));

function envTransfers(user) {
  const h = boot({
    modules: ['bulletin.js', 'report.js', 'stock-differences.js', 'transfers.js'],
    user: user,
    data: {
      users: ['Сливен', 'Логистика 2', 'Централен офис'].map(s => ({ store_name: s })),
      transfers: pgrest(TF, { filter: byCols(['id']) }),
      transfer_cargo: pgrest(CG, { filter: byCols(['id', 'transfer_id', 'prev_cargo_id']) }),
      transfer_cargo_events: pgrest(EV, { filter: byCols(['transfer_id']) }),
      app_settings: [], client_orders: [], transport_orders: [], loading_lists: [], loading_list_items: []
    }
  });
  freeze(h.w, '2026-12-22T12:00:00');
  return h;
}
function envReport() {
  const h = boot({
    modules: ['bulletin.js', 'report.js'],
    user: ADMIN,
    data: {
      users: ['Сливен', 'Централен офис'].map(s => ({ store_name: s })),
      bulletins: [{ id: 'b-51', week_number: 51, year: 2026, status: 'published' }],
      bulletin_tasks: [], recurring_tasks: [], recurring_task_periods: [], recurring_task_skips: [],
      task_completions: [], report_snapshots: [], app_settings: [], weekly_checklist_metrics: [], weekly_checklist: [],
      differences_reports: [], stock_differences: [], stock_returns: [], kasa_storno: [], kasa_zoborot: [],
      goods_transit: [], transport_pallets: [], client_orders: [], transport_orders: [],
      transfers: pgrest(TF, { filter: byCols(['id']) }),
      transfer_cargo: pgrest(CG, { filter: byCols(['id', 'transfer_id']) }),
      transfer_cargo_events: pgrest(EV, { filter: byCols(['transfer_id']) })
    }
  });
  freeze(h.w, '2026-12-20T21:00:00');
  return h;
}

(async function () {

  section('1. 2500 реда без limit= → всичките, без дубли');
  {
    const ROWS = mkRows(2500);
    const h = env({ big: pgrest(ROWS) });
    const r = await h.w.sbGet('big', 'select=id,n');
    ok('sbGet връща 2500', r.length === 2500, String(r.length));
    ok('без дублирани id', uniq(r.map(x => x.id)));
    ok('без .partial', !r.partial);
    ok('без toast', h.calls.toast.length === 0, JSON.stringify(h.calls.toast));
    const pages = h.calls.get.slice(1);
    ok('страниците са с order=id.asc и limit=1000&offset=', pages.length === 3 && pages.every(u => /order=id\.asc&limit=1000&offset=\d+$/.test(u)), pages.join(' | '));
    const g = await h.w.sbGetOk('big', 'select=id,n');
    ok('sbGetOk: ok:true и 2500 уникални', g.ok && g.rows.length === 2500 && uniq(g.rows.map(x => x.id)), g.ok + ' ' + (g.rows || []).length);
    h.close();
  }

  section('2. order= без id → id.asc като tiebreaker; равни created_at');
  {
    const ROWS = mkRows(2500);   /* всички с ЕДНО И СЪЩО created_at */
    const h = env({ big: pgrest(ROWS) });
    const r = await h.w.sbGet('big', 'order=created_at.desc');
    ok('2500 уникални при равни ключове', r.length === 2500 && uniq(r.map(x => x.id)), r.length + ' уникални=' + new Set(r.map(x => x.id)).size);
    ok('заявката е order=created_at.desc,id.asc', h.calls.get.slice(1).every(u => u.indexOf('order=created_at.desc,id.asc&limit=1000') >= 0), h.calls.get.join(' | '));
    h.close();
  }

  section('3. order= вече с id → първата страница се ползва, без повторна');
  {
    const ROWS = mkRows(2500);
    const h = env({ big: pgrest(ROWS) });
    const r = await h.w.sbGet('big', 'order=id.desc');
    ok('2500, подредени id.desc', r.length === 2500 && r[0].id === 'r02499' && r[2499].id === 'r00000', r.length + ' ' + (r[0] || {}).id);
    ok('3 заявки (0 / 1000 / 2000), без повторна първа', h.calls.get.length === 3 && /offset=1000$/.test(h.calls.get[1]), h.calls.get.join(' | '));
    h.close();
  }

  section('4. limit= → непипнато, една заявка');
  {
    const h = env({ big: pgrest(mkRows(2500)) });
    const r = await h.w.sbGet('big', 'select=id&limit=50');
    ok('50 реда', r.length === 50, String(r.length));
    ok('една заявка, URL-ът е точно поисканият', h.calls.get.length === 1 && /\/big\?select=id&limit=50$/.test(h.calls.get[0]), h.calls.get.join(' | '));
    const r2 = await h.w.sbGet('big', 'limit=1000&offset=0');
    ok('limit=1000 с точно 1000 реда → пак една заявка', r2.length === 1000 && h.calls.get.length === 2, String(h.calls.get.length));
    h.close();
  }

  section('5. граничен случай: 999 и точно 1000 реда');
  {
    const h = env({ a: pgrest(mkRows(999)), b: pgrest(mkRows(1000)) });
    const r999 = await h.w.sbGet('a', 'select=id');
    ok('999 → 999, една заявка', r999.length === 999 && getsTo(h, 'a').length === 1, r999.length + ' / ' + getsTo(h, 'a').length);
    const r1000 = await h.w.sbGet('b', 'select=id');
    ok('1000 → 1000 уникални', r1000.length === 1000 && uniq(r1000.map(x => x.id)), String(r1000.length));
    ok('1000 → проверено със следваща страница', getsTo(h, 'b').length >= 2, getsTo(h, 'b').join(' | '));
    const g = await h.w.sbGetOk('b', 'select=id');
    ok('sbGetOk 1000 → ok:true, 1000', g.ok && g.rows.length === 1000);
    h.close();
  }

  section('6. таблица без id → първичният ключ (app_settings → key)');
  {
    const ROWS = Array.from({ length: 1500 }, (_, i) => ({ key: 'k' + String(i).padStart(5, '0'), value: String(i) }));
    const h = env({ app_settings: pgrest(ROWS) });
    const r = await h.w.sbGet('app_settings', 'select=key,value');
    ok('1500 уникални ключа', r.length === 1500 && uniq(r.map(x => x.key)), String(r.length));
    ok('order=key.asc, никъде id', h.calls.get.slice(1).every(u => /order=key\.asc&limit=/.test(u) && !/id\.asc/.test(u)), h.calls.get.join(' | '));
    h.close();
  }

  section('7. провал на втора страница → .partial / ok:false, toast');
  {
    const h = env({ big: pgrest(mkRows(2500)) }, { fail: { GET: /offset=1000/ } });
    const r = await h.w.sbGet('big', 'order=id.asc');
    ok('sbGet връща събраното (1000)', Array.isArray(r) && r.length === 1000, String(r && r.length));
    ok('масивът е .partial', r.partial === true);
    ok('toast за непълно', h.calls.toast.length === 1 && /първите 1000/.test(JSON.stringify(h.calls.toast)), JSON.stringify(h.calls.toast));
    const g = await h.w.sbGetOk('big', 'order=id.asc');
    ok('sbGetOk → ok:false', g.ok === false && g.status === 500, JSON.stringify({ ok: g.ok, status: g.status }));
    ok('sbGetOk → rows с събраното, .partial', g.rows && g.rows.length === 1000 && g.rows.partial === true);
    ok('sbGetOk не показва toast', h.calls.toast.length === 1);
    const rs = await h.w.sbGet('big', 'order=id.asc', true);
    ok('silent → без нов toast, но .partial', rs.partial === true && h.calls.toast.length === 1);
    h.close();
  }

  section('7б. ред, вмъкнат между страниците → без дубли');
  {
    const ROWS = mkRows(2500);
    const base = pgrest(ROWS);
    let n = 0;
    const h = env({ big: function (url) {
      /* След първата подредена страница някой вмъква ред най-отпред по id —
         всичко се измества с един и ред r00999 идва и на втората страница. */
      if (/offset=1000/.test(url) && !n++) ROWS.unshift({ id: 'a-new', created_at: '2026-12-01T00:00:00Z', n: -1 });
      return base(url);
    } });
    const r = await h.w.sbGet('big', 'order=id.asc');
    ok('без дублирани id', uniq(r.map(x => x.id)), r.length + ' уникални=' + new Set(r.map(x => x.id)).size);
    ok('2500 реда (вмъкнатият не е в обхвата на първата страница)', r.length === 2500, String(r.length));
    h.close();
  }

  section('8. rpc/ и sbGetAll — както досега');
  {
    /* harness: tableOf('/rest/v1/rpc/x') → 'rpc' */
    const h = env({ rpc: mkRows(1000), big: pgrest(mkRows(2500)) });
    const r = await h.w.sbGet('rpc/x', '');
    ok('rpc/ с 1000 реда → една заявка', r.length === 1000 && h.calls.get.length === 1, String(h.calls.get.length));
    const before = h.calls.get.length;
    const all = await h.w.sbGetAll('big', 'order=id.asc');
    const urls = h.calls.get.slice(before);
    ok('sbGetAll: 2500, 3 заявки', all.length === 2500 && urls.length === 3, all.length + ' / ' + urls.length);
    ok('sbGetAll: URL-ите са като преди (order=id.asc&limit=1000&offset=N, без добавено)', urls.every((u, i) => u.endsWith('/big?order=id.asc&limit=1000&offset=' + i * 1000)), urls.join(' | '));
    h.close();
  }

  section('9. Трансфери: 1200 събития, последните са „получен“ → не „в път“, не застояли');
  {
    const h = envTransfers(ADMIN);
    h.w.showModule('transfers'); await ticks(); await ticks(); await ticks(); await ticks();
    const evs = h.w.tfEvents || [];
    ok('всичките 1201 събития са заредени', evs.length === EV.length, evs.length + ' / ' + EV.length);
    const states = [1, 2, 3, 4, 5, 6].map(i => {
      const c = (h.w.tfCargoById || {})['u' + i];
      return c ? h.w.tfCargoStateText(TF[0], c, evs.filter(e => e.cargo_id === c.id)) : '—';
    });
    /* Положителна проверка: без „получен“ текстът е „още не е тръгнал“ /
       „в път“ — отрицателна по „в път“ би минала и срещу стария код. */
    ok('u1..u6 са „✅ получен в Сливен“', states.every(s => s.indexOf('✅ получен в Сливен') === 0), states.join(' | '));
    const b = h.doc.querySelector('.trf-counter[data-k="stale"]');
    const n = b ? Number(b.querySelector('.trf-counter-n').textContent) : null;
    ok('брояч „Застояли“ = 0', n === 0, String(n));
    h.close();
  }
  {
    const h = envReport();
    const data = await new Promise(res => { h.w.collectWeeklyReportData(res, ['Сливен']); });
    const ts = data.cross && data.cross.transfersStale;
    ok('отчетът: transfersStale е изчислен', !!ts, JSON.stringify(ts && { total: ts.total }));
    ok('отчетът: 0 застояли (6-те единици са получени)', ts && ts.total === 0, JSON.stringify(ts && ts.byStore));
    h.close();
  }

  report();
})();
