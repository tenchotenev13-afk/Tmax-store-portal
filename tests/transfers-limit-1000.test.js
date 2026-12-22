/* Трансфери — отметките над 1000 реда (лимитът на PostgREST).

   На 22.12.2026 transfer_cargo_events беше 1537 реда, а четенията бяха
   sbGet(… order=created_at.asc) без страници: PostgREST реже на 1000 БЕЗ
   грешка и най-новите ~537 отметки не стигаха до браузъра. Сливен-0008
   (6 единици, получени на 14.12.2026) стоеше „в път“, „Получен“ даваше
   „вече е отбелязана“, а седмичният отчет го броеше за застоял 32 дни.

   Мокът е малък PostgREST: най-много 1000 реда на отговор, уважава
   limit/offset, order (няколко ключа), in.(…), eq. и or=(…). Без id за
   tiebreaker редовете с еднакъв created_at идват в РАЗЛИЧЕН ред за всяка
   страница — както при истинския.

   Данни: 40 транспорта до Троян с 1194 отметки „получен“ (по 30 с един и
   същ created_at) + целевият Сливен-0008 (6 единици) с 6-те си отметки
   НАЙ-НАКРАЯ — общо 1200. Първите 1000 по created_at не съдържат нито една
   от тях.

   Покрива: а) модула Трансфери (loadTransfers, admin) — единиците са
   получени, броячите „В път“ / „Застояли“ = 0; б) седмичния отчет
   (collectWeeklyReportData) — товарът не е застоял; в) известията на обекта
   (notifTransfersPending) — нищо за потвърждаване; г) llTrfGetIn
   (loading.js) — порция с над 1000 реда идва цяла; д) прекъснато четене →
   червен toast / .partial, не тихо празно.

   Мутационна проверка: върни sbGet на едно от местата → съответният раздел
   пада (виж claude/log/2026-12-22-transfers-1000-limit.md).

   Пускане:  node tests/transfers-limit-1000.test.js .
*/
process.env.TZ = 'Europe/Sofia';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks } = H;

const ADMIN = { id: 'adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };
const TROYAN = { id: 'u-tr', email: 'troyan@temax.bg', display_name: 'Управител Троян', role: 'manager', store_name: 'Троян' };

function freeze(w, iso) {
  const Real = w.Date, ms = new Real(iso).getTime();
  w.Date = class extends Real {
    constructor(...a) { if (a.length === 0) super(ms); else super(...a); }
    static now() { return ms; }
  };
}

/* ── Данни ── */
const T = [], C = [], E = [];
const pad = n => String(n).padStart(4, '0');
for (let i = 0; i < 40; i++) {
  const tid = 'tf-' + pad(i), cid = 'cf-' + pad(i), qty = i < 39 ? 30 : 24;
  const day = '2026-12-' + String(1 + (i % 9)).padStart(2, '0');
  T.push({ id: tid, transfer_num: 'Пирдоп-' + pad(100 + i), from_store: 'Пирдоп', mode: 'bus', depart_date: day, depart_time: '08:00',
           departed_at: day + 'T06:00:00Z', stops: [], end_store: 'Троян', status: 'done', created_at: day + 'T05:00:00Z' });
  C.push({ id: cid, transfer_id: tid, position: 1, kind: 'pallet', qty: qty, recipient_store: 'Троян', transfer_points: [],
           loaded_at_store: null, prev_cargo_id: null, note: null, client_order_ids: [], transport_order_ids: [], claim_numbers: [], goods_doc: null,
           created_at: day + 'T05:00:00Z' });
  for (let u = 1; u <= qty; u++) {
    E.push({ id: 'ef-' + pad(i) + '-' + String(u).padStart(2, '0'), transfer_id: tid, cargo_id: cid, store_name: 'Троян', event: 'received',
             unit: u, resolves_id: null, photos: [], created_at: day + 'T10:00:00Z' });
  }
}
T.push({ id: 'tg', transfer_num: 'Сливен-0008', from_store: 'Сливен', mode: 'bus', depart_date: '2026-11-14', depart_time: '08:00',
         departed_at: '2026-11-14T06:00:00Z', stops: [], end_store: 'Троян', status: 'done', created_at: '2026-11-13T09:00:00Z' });
C.push({ id: 'cg', transfer_id: 'tg', position: 1, kind: 'pallet', qty: 6, recipient_store: 'Троян', transfer_points: [],
         loaded_at_store: null, prev_cargo_id: null, note: null, client_order_ids: [], transport_order_ids: [], claim_numbers: [], goods_doc: null,
         created_at: '2026-11-13T09:00:00Z' });
for (let u = 1; u <= 6; u++) {
  E.push({ id: 'eg-' + u, transfer_id: 'tg', cargo_id: 'cg', store_name: 'Троян', event: 'received', unit: u, resolves_id: null,
           photos: [], created_at: '2026-12-14T15:00:00Z' });
}

/* ── Мини-PostgREST с лимит 1000 ── */
function hash(s) { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }
function qs(url) { return decodeURIComponent(String(url).split('?')[1] || ''); }
function orMatch(q, row) {
  const m = /(?:^|&)or=\((.*?)\)(?=&|$)/.exec(q);
  if (!m) return true;
  return m[1].split(',').some(function (cond) {
    const p = /^([a-z_]+)\.(eq|cs)\.(.*)$/.exec(cond);
    if (!p) return false;
    if (p[2] === 'eq') return row[p[1]] === p[3];
    return (row[p[1]] || []).indexOf(p[3].replace(/^\{"|"\}$/g, '')) >= 0;
  });
}
function table(rowsAll, log) {
  return function (url) {
    const q = qs(url);
    log.push(q);
    let rows = rowsAll.filter(function (r) {
      const parts = q.split('&');
      for (const part of parts) {
        let m = /^([a-z_]+)=in\.\((.*)\)$/.exec(part);
        if (m && m[2].split(',').indexOf(String(r[m[1]])) < 0) return false;
        m = /^([a-z_]+)=eq\.(.*)$/.exec(part);
        if (m && String(r[m[1]]) !== m[2]) return false;
        m = /^([a-z_]+)=cs\.\{"(.*)"\}$/.exec(part);
        if (m && (r[m[1]] || []).indexOf(m[2]) < 0) return false;
      }
      return orMatch(q, r);
    });
    const off = Number((/(?:^|&)offset=(\d+)/.exec(q) || [])[1] || 0);
    const lim = Math.min(1000, Number((/(?:^|&)limit=(\d+)/.exec(q) || [])[1] || 1000));
    const keys = ((/(?:^|&)order=([^&]*)/.exec(q) || [])[1] || '').split(',').filter(Boolean).map(k => k.split('.'));
    rows.sort(function (a, b) {
      for (const [col, dir] of keys) {
        if (a[col] === b[col]) continue;
        const d = a[col] < b[col] ? -1 : 1;
        return dir === 'desc' ? -d : d;
      }
      return hash(a.id + '|' + off) - hash(b.id + '|' + off);
    });
    return rows.slice(off, off + lim).map(r => JSON.parse(JSON.stringify(r)));
  };
}

function env(user, opts) {
  opts = opts || {};
  const log = [];
  const h = boot({
    modules: opts.modules || ['bulletin.js', 'report.js', 'stock-differences.js', 'transfers.js', 'notifications.js'],
    user: user,
    fail: opts.failPage2
      ? { GET: { status: 500, body: { message: 'страница 2 падна' },
                 url: u => /transfer_cargo_events/.test(u) && /[?&]offset=[1-9]/.test(u) } }
      : undefined,
    data: Object.assign({
      users: ['Пирдоп', 'Троян', 'Сливен', 'Централен офис'].map(s => ({ store_name: s })),
      transfers: table(T, log), transfer_cargo: table(C, log), transfer_cargo_events: table(E, log),
      app_settings: [], client_orders: [], transport_orders: [], loading_lists: [], loading_list_items: [], stores: []
    }, opts.data || {})
  });
  h.log = log;
  return h;
}
async function settle() { for (let i = 0; i < 10; i++) await ticks(); }
const counter = (h, k) => { const b = h.doc.querySelector('.trf-counter[data-k="' + k + '"]'); return b ? Number(b.querySelector('.trf-counter-n').textContent) : null; };
const evPages = h => h.log.filter(q => /event|unit|resolves_id|cargo_id=in|transfer_id=in/.test(q));

(async function () {

  section('0) Пред-условие: сценарият наистина минава лимита');
  {
    ok('общо отметки = 1200', E.length === 1200, E.length);
    const first = table(E, [])('x?order=created_at.asc&limit=1000&offset=0');
    ok('първите 1000 по created_at НЕ съдържат отметка на Сливен-0008', !first.some(e => e.transfer_id === 'tg'));
  }

  section('а) Модулът Трансфери (admin): Сливен-0008 е получен, не „в път“');
  {
    const h = env(ADMIN);
    freeze(h.w, '2026-12-16T12:00:00');
    h.w.showModule('transfers');
    await settle();
    const evs = h.w.tfEvents || [];
    ok('всичките 1200 отметки в паметта, без дубликати', evs.length === 1200 && new Set(evs.map(e => e.id)).size === 1200,
      evs.length + ' / уникални ' + new Set(evs.map(e => e.id)).size);
    const c = (h.w.tfCargoById || {}).cg;
    ok('товарът на Сливен-0008 е зареден', !!c);
    const st = c && h.w.tfUnitsState(c, evs.filter(e => e.transfer_id === 'tg'), 'received', 'Троян');
    ok('и 6-те единици са получени (left = 0)', !!st && st.left.length === 0, st && JSON.stringify(st.left));
    ok('„В път“ = 0', counter(h, 'transit') === 0, String(counter(h, 'transit')));
    ok('„Застояли“ = 0', counter(h, 'stale') === 0, String(counter(h, 'stale')));
    ok('Сливен-0008 не е сред застоялите', !h.w.tfStaleItems('').some(x => x.c.id === 'cg'));
    const evQ = h.log.filter(q => /order=created_at\.asc,id\.asc/.test(q) && /transfer_id=in/.test(q));
    ok('отметките са на страници (offset=0 и offset=1000) с id за tiebreaker',
      evQ.some(q => /offset=0(&|$)/.test(q)) && evQ.some(q => /offset=1000(&|$)/.test(q)), evQ.length);
    ok('без червен toast при пълен отговор', !h.calls.toast.some(m => /Непълни данни/.test(m)), h.calls.toast.join(' | '));
    h.close();
  }

  section('б) Седмичният отчет: Сливен-0008 не е застоял');
  {
    const h = env(ADMIN, { data: {
      bulletins: [{ id: 'b-51', week_number: 51, year: 2026, status: 'published' }],
      bulletin_tasks: [], recurring_tasks: [], recurring_task_periods: [], recurring_task_skips: [],
      task_completions: [], report_snapshots: [], weekly_checklist_metrics: [], weekly_checklist: [],
      differences_reports: [], stock_differences: [], stock_returns: [], kasa_storno: [], kasa_zoborot: [],
      goods_transit: [], transport_pallets: []
    } });
    freeze(h.w, '2026-12-20T21:00:00');
    const data = await new Promise(res => { h.w.collectWeeklyReportData(res, ['Троян', 'Сливен', 'Пирдоп']); });
    const ts = data.cross && data.cross.transfersStale;
    ok('transfersStale е изчислен', !!ts, JSON.stringify(ts && { total: ts.total }));
    ok('застояли = 0 (нито Сливен-0008, нито пълнежът)', !!ts && ts.total === 0,
      ts && JSON.stringify((ts.byStore || []).map(g => g.store + ':' + g.items.map(i => i.num).join(','))));
    ok('без „Непълни данни“ за трансферите', !(data.cross.partial || []).some(p => /transfer/.test(p.table)),
      JSON.stringify(data.cross.partial));
    h.close();
  }

  section('в) Известията на обекта (Троян): нищо за потвърждаване');
  {
    const h = env(TROYAN);
    freeze(h.w, '2026-12-16T12:00:00');
    let due;
    h.w.notifTransfersPending(function (d) { due = d; });
    await settle();
    ok('notifTransfersPending върна данни', !!due);
    ok('Сливен-0008 не е сред „За получаване“', !!due && !due.confirmItems.some(x => x.c.id === 'cg'),
      due && JSON.stringify(due.confirmItems.map(x => x.c.id + ':' + x.left)));
    ok('брой за потвърждаване = 0', !!due && due.confirm === 0, due && String(due.confirm));
    h.close();
  }

  section('г) llTrfGetIn (Товарни листи): порция с над 1000 реда идва цяла');
  {
    const h = env(ADMIN, { modules: ['transport.js', 'stock-returns.js', 'stock-differences.js', 'transfers.js', 'loading.js'] });
    const r = await h.w.llTrfGetIn('transfer_cargo_events', 'cargo_id', C.map(c => c.id), 'order=created_at.asc,id.asc');
    ok('ok = true', !!r && r.ok === true, JSON.stringify(r && r.error));
    ok('1200 реда, без дубликати', !!r && r.rows.length === 1200 && new Set(r.rows.map(e => e.id)).size === 1200, r && r.rows.length);
    ok('отметките на Сливен-0008 са вътре (6)', !!r && r.rows.filter(e => e.cargo_id === 'cg').length === 6);
    const r2 = await h.w.llTrfGetIn('transfer_cargo', 'id', C.map(c => c.id), 'select=id,prev_cargo_id');
    ok('без order от извикващия → order=id.asc (детерминиран ред)', h.log.some(q => /select=id,prev_cargo_id&order=id\.asc&limit=1000&offset=0/.test(q)),
      h.log.filter(q => /prev_cargo_id/.test(q)).join(' | '));
    ok('и връща всичките 41 товара', r2.ok && r2.rows.length === 41, r2.rows && r2.rows.length);
    h.close();
  }

  section('д) Прекъсната втора страница → червен toast / {ok:false}, не тихо');
  {
    const h = env(ADMIN, { failPage2: true });
    freeze(h.w, '2026-12-16T12:00:00');
    h.w.showModule('transfers');
    await settle();
    ok('модулът показва червен toast „Непълни данни (transfer_cargo_events)“',
      h.calls.toast.some(m => /Непълни данни \(transfer_cargo_events\)/.test(m)), h.calls.toast.join(' | '));
    h.close();

    const g = env(ADMIN, { failPage2: true, modules: ['transport.js', 'stock-returns.js', 'stock-differences.js', 'transfers.js', 'loading.js'] });
    const r = await g.w.llTrfGetIn('transfer_cargo_events', 'cargo_id', C.map(c => c.id), 'order=created_at.asc,id.asc');
    ok('llTrfGetIn → ok:false', !!r && r.ok === false, JSON.stringify(r && { ok: r.ok, n: r.rows && r.rows.length }));
    g.close();
  }

  report();
})();
