/* Товарни листи ↔ Трансфери: чакащите в склада товари (сесия
   ll-chakashti-transferi, 18.12.2026; решение на Тенчо — товарният лист е
   мястото на склада).

   Пази се:
     а) склад Търговище, нова чернова → блок „⏳ Чакат в склада от Трансфери (N)"
        само с чакащите ТУК (всички единици разтоварени, без наследник):
        № трансфер, вид ×брой, следващ обект, бележка; товар в друг лист —
        сив, без бутон; разтоварен наполовина / с наследник / в Добрич — не;
     б) реален клик „➕ Добави в листа": carton → bulk, обект = следващата
        точка, коментар „Трансфер <№> · <вид> ×<брой> · <бележка>", стоковата
        → изходящ №; бутонът изчезва; втори път / чужд лист → отказ;
        обектът и видът са заключени;
     в) запис на черновата: transfer_cargo_id само на реда от Трансфери;
     г) „✕" маха реда → товарът е пак в блока;
     д) празен блок („Няма чакащи"); чужд склад (Добрич) не вижда товарите на
        Търговище; магазин няма блок;
     е) реален клик „📤 Изпрати към обектите": ЕДИН транспорт на лист
        (камион, от склада, тръгнал = sent_at, loading_list_id, маршрут по
        реда на листа), наследници с prev_cargo_id / оставащите точки /
        loading_item_id; видът на товара в Трансфери остава carton;
        повторно продължение не прави нищо ново; товарите изчезват от
        „Чакащи прехвърляне" (tfDueForStores + notifTransfersPending);
     ж) паднал запис на наследниците → червен toast + банер с
        „🔁 Продължи в Трансфери"; кликът го довършва със СЪЩИЯ транспорт;
     з) обектът отмята „✅ Получено" (реален клик) → „Получен" върху
        наследника (по единица), статус на транспорта → partial;
        „⛔ Неполучено" → „Проблем" (Липсва) с текста; „↩ Отмени" → „Решен";
     и) паднала втора заявка (отметката в Трансфери) → червен toast + маркер
        на реда; отметката в листа остава;
     к) картата в Трансфери: „📋 По товарен лист <дата>" → llOpenListById;
     л) седмичният отчет: ред с transfer_cargo_id не е „стока без документ".
   Интеграционно: shared.js + … + loading.js + transfers.js + notifications.js
   в реда от index.html.

   Мутационна проверка — виж края на файла (резултатите).

   Пускане:  node tests/ll-chakashti-transferi.test.js .
*/
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks, realClick, btn } = H;

const TG = 'Логистичен склад Търговище';
const DOB = 'Логистичен склад Добрич';
const WH_TG = { email: 'sklad.tg@temax.bg', display_name: 'Склад Търговище', role: 'sklad', store_name: TG, assigned_stores: [] };
const WH_DOB = { email: 'sklad.dob@temax.bg', display_name: 'Склад Добрич', role: 'sklad', store_name: DOB, assigned_stores: [] };
const VRATSA = { email: 'vratsa@temax.bg', display_name: 'Враца', role: 'store', store_name: 'Враца', assigned_stores: ['Враца'] };
const SEVL = { email: 'sevl@temax.bg', display_name: 'Севлиево', role: 'store', store_name: 'Севлиево', assigned_stores: ['Севлиево'] };

/* ── Фикстура ─────────────────────────────────────────────────────────── */
function seed() {
  const T = [
    { id: 'T1', transfer_num: 'Шумен-0001', from_store: 'Шумен', mode: 'bus', stops: [], end_store: TG, status: 'partial', created_at: '2026-12-10T08:00:00Z', departed_at: '2026-12-10T09:00:00Z', depart_date: '2026-12-10' },
    { id: 'T2', transfer_num: 'Габрово-0005', from_store: 'Габрово', mode: 'bus', stops: [], end_store: TG, status: 'partial', created_at: '2026-12-11T08:00:00Z', departed_at: '2026-12-11T09:00:00Z', depart_date: '2026-12-11' },
    { id: 'T3', transfer_num: 'Варна-0002', from_store: 'Варна', mode: 'bus', stops: [], end_store: DOB, status: 'partial', created_at: '2026-12-11T08:00:00Z', departed_at: '2026-12-11T09:00:00Z', depart_date: '2026-12-11' }
  ];
  const C = [
    /* A: палет → Враца, чака в TG */
    { id: 'CA', transfer_id: 'T1', position: 1, kind: 'pallet', qty: 1, recipient_store: 'Враца', transfer_points: [TG], note: 'Мивки', goods_doc: '180111', client_order_ids: [], transport_order_ids: [], claim_numbers: ['R-1'], prev_cargo_id: null, loaded_at_store: null },
    /* B: кашон ×2 → през TG и Севлиево до Сливен, чака в TG */
    { id: 'CB', transfer_id: 'T1', position: 2, kind: 'carton', qty: 2, recipient_store: 'Сливен', transfer_points: [TG, 'Севлиево'], note: 'Плочки <b>', goods_doc: null, client_order_ids: [], transport_order_ids: [], claim_numbers: [], prev_cargo_id: null, loaded_at_store: null },
    /* C: разтоварена 1 от 2 единици — още НЕ чака */
    { id: 'CC', transfer_id: 'T2', position: 1, kind: 'bulk', qty: 2, recipient_store: 'Добрич', transfer_points: [TG], note: null, goods_doc: null, client_order_ids: [], transport_order_ids: [], claim_numbers: [], prev_cargo_id: null, loaded_at_store: null },
    /* D: разтоварен, но вече продължен (наследник CD2) */
    { id: 'CD', transfer_id: 'T2', position: 2, kind: 'roll', qty: 1, recipient_store: 'Шумен', transfer_points: [TG], note: null, goods_doc: null, client_order_ids: [], transport_order_ids: [], claim_numbers: [], prev_cargo_id: null, loaded_at_store: null },
    { id: 'CD2', transfer_id: 'T9', position: 1, kind: 'roll', qty: 1, recipient_store: 'Шумен', transfer_points: [], prev_cargo_id: 'CD' },
    /* E: чака в Добрич */
    { id: 'CE', transfer_id: 'T3', position: 1, kind: 'pallet', qty: 1, recipient_store: 'Бургас', transfer_points: [DOB], note: 'ДОБРИЧ-ТОВАР', goods_doc: null, client_order_ids: [], transport_order_ids: [], claim_numbers: [], prev_cargo_id: null, loaded_at_store: null },
    /* F: чака в TG, но вече е в друг лист (LX) */
    { id: 'CF', transfer_id: 'T2', position: 3, kind: 'roll', qty: 1, recipient_store: 'Габрово', transfer_points: [TG], note: 'ДРУГ-ЛИСТ', goods_doc: null, client_order_ids: [], transport_order_ids: [], claim_numbers: [], prev_cargo_id: null, loaded_at_store: null }
  ];
  const ev = (id, cid, tid, store, unit) => ({ id: id, cargo_id: cid, transfer_id: tid, store_name: store, event: 'unloaded', unit: unit, created_at: '2026-12-12T08:00:00Z' });
  const E = [
    ev('E1', 'CA', 'T1', TG, 1), ev('E2', 'CB', 'T1', TG, 1), ev('E3', 'CB', 'T1', TG, 2),
    ev('E4', 'CC', 'T2', TG, 1), ev('E5', 'CD', 'T2', TG, 1), ev('E6', 'CE', 'T3', DOB, 1), ev('E7', 'CF', 'T2', TG, 1)
  ];
  const LX = { id: 'LX', warehouse: TG, list_date: '2026-12-15', status: 'draft', created_at: '2026-12-15T08:00:00Z', sent_at: null };
  const I = [{ id: 'IX', list_id: 'LX', position: 1, kind: 'roll', store_name: 'Габрово', purchase_doc: null, transfer_cargo_id: 'CF', received: false, missing: false, created_at: '2026-12-15T08:00:00Z' }];
  return { transfers: T, transfer_cargo: C, transfer_cargo_events: E, loading_lists: [LX], loading_list_items: I,
           loading_list_products: [], loading_list_photos: [] };
}

/* ── Мини-PostgREST ───────────────────────────────────────────────────── */
const DB_TABLES = ['transfers', 'transfer_cargo', 'transfer_cargo_events', 'loading_lists', 'loading_list_items', 'loading_list_products', 'loading_list_photos'];
const UNIQUE = { transfer_cargo: 'prev_cargo_id', loading_list_items: 'transfer_cargo_id', transfers: 'loading_list_id' };
function splitTop(s) {
  const out = []; let depth = 0, cur = '', q = false;
  for (const ch of s) {
    if (ch === '"') q = !q;
    if (!q && (ch === '(' || ch === '{')) depth++;
    if (!q && (ch === ')' || ch === '}')) depth--;
    if (ch === ',' && depth === 0 && !q) { out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}
function cond(row, col, op) {
  const v = row[col];
  let m;
  if ((m = /^eq\.(.*)$/.exec(op))) return v != null && String(v) === m[1];
  if ((m = /^neq\.(.*)$/.exec(op))) return String(v) !== m[1];
  if ((m = /^in\.\((.*)\)$/.exec(op))) return splitTop(m[1]).map(x => x.replace(/^"|"$/g, '')).indexOf(String(v)) >= 0;
  if ((m = /^cs\.\{(.*)\}$/.exec(op))) return splitTop(m[1]).map(x => x.replace(/^"|"$/g, '')).every(x => (v || []).indexOf(x) >= 0);
  if (op === 'is.null') return v == null;
  if (op === 'not.is.null') return v != null;
  return true;
}
function parseQ(url) {
  const qs = String(url).split('?')[1] || '';
  return qs.split('&').filter(Boolean).map(p => { const k = p.indexOf('='); const d = s => { try { return decodeURIComponent(s); } catch (e) { return s; } }; return [d(p.slice(0, k)), d(p.slice(k + 1))]; });
}
function filterRows(rows, url) {
  const q = parseQ(url);
  let out = rows.slice();
  let off = 0, select = '';
  q.forEach(([k, v]) => {
    if (k === 'select') { select = v; return; }
    if (k === 'order' || k === 'limit') return;
    if (k === 'offset') { off = +v; return; }
    if (k === 'or') {
      const parts = splitTop(v.replace(/^\(|\)$/g, ''));
      out = out.filter(r => parts.some(p => { const i = p.indexOf('.'); return cond(r, p.slice(0, i), p.slice(i + 1)); }));
      return;
    }
    if (k.indexOf('.') >= 0) return;
    out = out.filter(r => cond(r, k, v));
  });
  if (off > 0) return [];
  return out.map(r => /loading_list_products\(/.test(select) ? Object.assign({}, r, { loading_list_products: [] }) : Object.assign({}, r));
}
function resp(status, body) {
  return Promise.resolve({ ok: status < 300, status: status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)), headers: { get: () => null } });
}

function env(opts) {
  opts = opts || {};
  const db = opts.db || seed();
  const h = boot({
    modules: ['client-orders.js', 'transport.js', 'bulletin.js', 'stock-returns.js',
              'stock-differences.js', 'report.js', 'loading.js', 'transfers.js', 'notifications.js'],
    user: opts.user || WH_TG, confirm: true,
    data: {
      app_settings: [], client_orders: [], goods_transit: [], transfer_counters: [],
      users: [{ store_name: 'Враца' }, { store_name: 'Севлиево' }, { store_name: 'Сливен' }, { store_name: 'Габрово' }, { store_name: TG }],
      stores: [], contacts: [], transport_orders: [], stock_differences: [], differences_reports: [], stock_returns: []
    },
    globals: { LL_PHOTO_MIN: 0 }
  });
  h.db = db; h.log = []; h.failIf = null; h.seq = 0;
  const inner = h.w.fetch;
  h.w.fetch = function (url, init) {
    const m = ((init || {}).method || 'GET').toUpperCase();
    const mt = /\/rest\/v1\/([a-z_]+)/.exec(String(url));
    const table = mt && mt[1];
    if (!table || DB_TABLES.indexOf(table) < 0) return inner(url, init);
    let body = null; try { body = init && init.body ? JSON.parse(init.body) : null; } catch (e) {}
    h.log.push({ m: m, table: table, url: decodeURIComponent(String(url)), body: body });
    if (h.failIf && h.failIf(m, table, String(url))) return resp(500, { message: 'boom' });
    const rows = db[table] = db[table] || [];
    if (m === 'GET') return resp(200, filterRows(rows, url));
    if (m === 'POST') {
      const list = (Array.isArray(body) ? body : [body]).map(b => {
        const r = Object.assign({ id: table + '-n' + (++h.seq), created_at: new Date().toISOString() }, b);
        if (table === 'transfers') r.transfer_num = r.from_store + '-' + String(100 + h.seq);
        return r;
      });
      const u = UNIQUE[table];
      if (u) for (const r of list) {
        if (r[u] != null && (rows.some(x => x[u] === r[u]) || list.filter(x => x[u] === r[u]).length > 1))
          return resp(409, { code: '23505', message: 'duplicate key value violates unique constraint' });
      }
      list.forEach(r => rows.push(r));
      const rep = /return=representation/.test(JSON.stringify((init || {}).headers || {}));
      return resp(201, rep ? list : null);
    }
    if (m === 'PATCH') {
      const hit = filterRows(rows, url).map(r => r.id);
      rows.forEach(r => { if (hit.indexOf(r.id) >= 0) Object.assign(r, body); });
      return resp(204, null);
    }
    if (m === 'DELETE') {
      const hit = filterRows(rows, url).map(r => r.id);
      db[table] = rows.filter(r => hit.indexOf(r.id) < 0);
      return resp(204, null);
    }
    return inner(url, init);
  };
  h.toasts = [];
  const orig = h.w.toast;
  h.w.toast = function (msg, c) { h.toasts.push({ msg: msg, col: c }); return orig(msg, c); };
  h.red = () => h.toasts.filter(t => t.col === '#dc2626').map(t => t.msg);
  return h;
}
const mod = h => h.doc.getElementById('mod-loading');
const blk = h => h.doc.getElementById('ll-trf-block');
const posts = (h, t) => h.log.filter(x => x.m === 'POST' && x.table === t);
async function settle(n) { for (let k = 0; k < (n || 10); k++) await ticks(); }

(async function () {

  section('а) Търговище, нова чернова — блокът с чакащите тук');
  {
    const h = env();
    h.w.llNewList();
    await settle();
    const b = blk(h);
    if (ok('блокът е на екрана', !!b)) {
      ok('заглавие с брой 2 (A, B; F е в друг лист)', /Чакат в склада от Трансфери \(2\)/.test(b.textContent), b.textContent.slice(0, 90));
      const ra = b.querySelector('[data-ll-trf="CA"]'), rb = b.querySelector('[data-ll-trf="CB"]');
      if (ok('ред A', !!ra)) {
        ok('A: № · вид ×брой · следващ · бележка', /Шумен-0001 #1/.test(ra.textContent) && /Палет ×1/.test(ra.textContent) &&
          /Враца/.test(ra.textContent) && /Мивки/.test(ra.textContent), ra.textContent);
      }
      if (ok('ред B', !!rb)) {
        ok('B: следващ обект = първата ОСТАВАЩА точка (Севлиево)', /Севлиево/.test(rb.textContent) && !/Сливен/.test(rb.textContent), rb.textContent);
        ok('B: Кашон ×2', /Кашон ×2/.test(rb.textContent), rb.textContent);
        ok('бележката е ескейпната', !rb.querySelector('b') && /Плочки <b>/.test(rb.textContent));
      }
      ok('C (наполовина разтоварен) го няма', !b.querySelector('[data-ll-trf="CC"]'));
      ok('D (с наследник) го няма', !b.querySelector('[data-ll-trf="CD"]'));
      ok('E (чака в Добрич) го няма', !b.querySelector('[data-ll-trf="CE"]') && b.textContent.indexOf('ДОБРИЧ-ТОВАР') < 0);
      const rf = b.querySelector('[data-ll-trf="CF"]');
      ok('F е сив „вече в друг товарен лист", без бутон', !!rf && !!rf.querySelector('[data-ll-trf-other]') && !rf.querySelector('button'));
      ok('над „📦 Редове"', !!(mod(h).querySelector('tr[data-ll-unit]').compareDocumentPosition(b) & 2));
    }
  }

  section('б) „➕ Добави в листа" — carton → bulk, заключен ред, без дубли');
  {
    const h = env();
    h.w.llNewList();
    await settle();
    const before = h.w.llDraft.units.length;
    const b1 = blk(h).querySelector('[data-ll-trf="CB"] button');
    realClick(h.w, b1);
    const u = h.w.llDraft.units.filter(x => x.transfer_cargo_id === 'CB')[0];
    if (ok('единица с transfer_cargo_id CB', !!u)) {
      ok('carton → bulk', u.kind === 'bulk', u.kind);
      ok('обект Севлиево', u.store_name === 'Севлиево', u.store_name);
      ok('коментар „Трансфер Шумен-0001 · Кашон ×2 · Плочки <b>"', u.warehouse_comment === 'Трансфер Шумен-0001 · Кашон ×2 · Плочки <b>', u.warehouse_comment);
      ok('без стокова → без изходящ №', (u.docs || []).length === 0);
      ok('зае празно място, не добави нов ред', h.w.llDraft.units.length === before && h.w.llDraft.units[0] === u);
    }
    realClick(h.w, blk(h).querySelector('[data-ll-trf="CA"] button'));
    const ua = h.w.llDraft.units.filter(x => x.transfer_cargo_id === 'CA')[0];
    ok('A: pallet 1:1, стоковата 180111 → изходящ №', !!ua && ua.kind === 'pallet' && JSON.stringify(ua.docs) === '["180111"]', ua && JSON.stringify(ua.docs));
    ok('добавените изчезват от блока, броят е 0', !blk(h).querySelector('[data-ll-trf="CA"] button') &&
      !blk(h).querySelector('[data-ll-trf="CB"]') && /\(0\)/.test(blk(h).textContent), blk(h).textContent.slice(0, 80));
    h.toasts.length = 0;
    h.w.llTrfAdd('CB');
    ok('втори път → „вече е в листа"', h.toasts.some(t => /вече е в листа/.test(t.msg)) &&
      h.w.llDraft.units.filter(x => x.transfer_cargo_id === 'CB').length === 1);
    h.w.llTrfAdd('CF');
    ok('товар от друг лист → червен отказ', h.red().some(m => /друг товарен лист/.test(m)) && !h.w.llDraft.units.some(x => x.transfer_cargo_id === 'CF'));
    const i = h.w.llDraft.units.indexOf(u);
    const row = mod(h).querySelector('tr[data-ll-unit="' + i + '"]');
    ok('видът и обектът са disabled', !!row && row.querySelectorAll('select[disabled]').length === 2);
    ok('значка „🔁 от Трансфери"', !!row && !!row.querySelector('[data-ll-trf-unit]'));
    h.w.llSetRowField(i, 'store_name', 'Враца');
    ok('смяна на обекта → отказ, остава Севлиево', u.store_name === 'Севлиево');

    section('в) Запис на черновата — transfer_cargo_id само на реда от Трансфери');
    h.toasts.length = 0;
    h.w.llDraft.units[2].store_name = 'Враца';
    h.w.llDraft.units[2].docs = ['ИЗХ-9', 'ИЗХ-10'];
    h.w.llSaveDraft();
    await settle(14);
    const ins = posts(h, 'loading_list_items').reduce((a, p) => a.concat(p.body), []);
    ok('4 реда записани', ins.length === 4, ins.length);
    const withT = ins.filter(r => r.transfer_cargo_id);
    ok('точно 2 реда с transfer_cargo_id (CB, CA)', withT.length === 2 &&
      withT.map(r => r.transfer_cargo_id).sort().join() === 'CA,CB', JSON.stringify(withT.map(r => r.transfer_cargo_id)));
    ok('обикновените редове НЕ носят ключа', ins.filter(r => r.store_name === 'Враца' && /ИЗХ/.test(r.purchase_doc || '')).every(r => !('transfer_cargo_id' in r)));
    const rb = ins.filter(r => r.transfer_cargo_id === 'CB')[0];
    ok('CB: kind bulk, Севлиево', rb && rb.kind === 'bulk' && rb.store_name === 'Севлиево');
    ok('без червен toast', !h.red().length, JSON.stringify(h.red()));
  }

  section('г) „✕" маха реда → товарът е пак в блока');
  {
    const h = env();
    h.w.llNewList();
    await settle();
    realClick(h.w, blk(h).querySelector('[data-ll-trf="CA"] button'));
    const i = h.w.llDraft.units.findIndex(x => x.transfer_cargo_id === 'CA');
    const x = mod(h).querySelector('tr[data-ll-unit="' + i + '"] button[title="Махни реда"]');
    realClick(h.w, x);
    ok('редът е махнат', !h.w.llDraft.units.some(u => u.transfer_cargo_id === 'CA'));
    ok('A е пак с бутон в блока', !!blk(h).querySelector('[data-ll-trf="CA"] button'));
  }

  section('д) Празен блок; чужд склад; магазин');
  {
    const db = seed();
    db.transfer_cargo = db.transfer_cargo.filter(c => c.id !== 'CA' && c.id !== 'CB' && c.id !== 'CF');
    const h = env({ db: db });
    h.w.llNewList();
    await settle();
    ok('празно → „Няма чакащи товари от Трансфери" и (0)', !!blk(h) && !!blk(h).querySelector('[data-ll-trf-empty]') && /\(0\)/.test(blk(h).textContent),
      blk(h) && blk(h).textContent);
    const h2 = env({ user: WH_DOB });
    h2.w.llNewList();
    await settle();
    const t2 = blk(h2) ? blk(h2).textContent : '';
    ok('Добрич вижда своя E, не A/B/F на Търговище', /ДОБРИЧ-ТОВАР/.test(t2) && !/Мивки|Плочки|ДРУГ-ЛИСТ/.test(t2), t2.slice(0, 160));
    const h3 = env({ user: VRATSA });
    ok('магазин: llTrfBlockHtml() е празен', h3.w.llTrfBlockHtml() === '');
  }

  section('е) Изпращане → един транспорт на лист и наследници');
  const shared = seed();
  shared.loading_lists.push({ id: 'L1', warehouse: TG, list_date: '2026-12-18', status: 'draft', executed_by: 'Петър', created_at: '2026-12-18T07:00:00Z', sent_at: null });
  shared.loading_list_items.push(
    { id: 'I1', list_id: 'L1', position: 1, kind: 'pallet', pallet_no: 1, pallet_total: 1, store_name: 'Враца', purchase_doc: '180111', transfer_cargo_id: 'CA', warehouse_comment: 'Трансфер Шумен-0001 · Палет ×1 · Мивки', received: false, missing: false, created_at: 'x' },
    { id: 'I2', list_id: 'L1', position: 2, kind: 'pallet', pallet_no: 2, pallet_total: 2, store_name: 'Враца', purchase_doc: 'ИЗХ-1', received: false, missing: false, created_at: 'x' },
    { id: 'I3', list_id: 'L1', position: 3, kind: 'bulk', store_name: 'Севлиево', purchase_doc: null, transfer_cargo_id: 'CB', warehouse_comment: 'Трансфер Шумен-0001 · Кашон ×2', received: false, missing: false, created_at: 'x' });
  {
    const h = env({ db: shared });
    h.w.loadLoadingLists();
    await settle();
    h.w.llOpenView('L1');
    const sendB = btn(mod(h), 'Изпрати към обектите');
    if (ok('бутон „📤 Изпрати към обектите"', !!sendB)) {
      realClick(h.w, sendB);
      await settle(20);
    }
    const tp = posts(h, 'transfers');
    ok('ЕДИН POST към transfers', tp.length === 1, tp.length);
    const t = tp[0] && tp[0].body;
    if (ok('транспортът', !!t)) {
      ok('камион, без рег. номер, от склада', t.mode === 'truck' && t.plate_no === null && t.from_store === TG, JSON.stringify(t));
      ok('loading_list_id = L1', t.loading_list_id === 'L1');
      ok('тръгнал = sent_at на листа, статус sent', !!t.departed_at && t.departed_at === shared.loading_lists.find(l => l.id === 'L1').sent_at && t.status === 'sent');
      ok('маршрут по реда на листа: Враца → Севлиево', JSON.stringify(t.stops) === '["Враца"]' && t.end_store === 'Севлиево', JSON.stringify([t.stops, t.end_store]));
      ok('дата = датата на листа, шофьор = товарил', t.depart_date === '2026-12-18' && t.driver === 'Петър');
    }
    const cp = posts(h, 'transfer_cargo');
    const body = cp[0] ? cp[0].body : [];
    ok('наследниците — един POST, 2 реда', cp.length === 1 && body.length === 2, JSON.stringify(body).slice(0, 200));
    const sa = body.find(r => r.prev_cargo_id === 'CA'), sb = body.find(r => r.prev_cargo_id === 'CB');
    ok('A: без точки, до Враца, loading_item_id I1, рекламацията пази', !!sa && sa.transfer_points.length === 0 && sa.recipient_store === 'Враца' && sa.loading_item_id === 'I1' && JSON.stringify(sa.claim_numbers) === '["R-1"]');
    ok('B: оставащите точки [Севлиево], получател Сливен, видът остава carton ×2', !!sb && JSON.stringify(sb.transfer_points) === '["Севлиево"]' &&
      sb.recipient_store === 'Сливен' && sb.kind === 'carton' && sb.qty === 2);
    ok('обикновеният ред I2 не създава товар', !body.some(r => r.loading_item_id === 'I2'));
    ok('зелен toast за Трансфери', h.toasts.some(x => /продължават в Трансфери/.test(x.msg)));
    ok('без червен toast', !h.red().length, JSON.stringify(h.red()));
    /* повторно — нищо ново */
    const n0 = h.log.filter(x => x.m === 'POST').length;
    await h.w.llTrfContinue(shared.loading_lists.find(l => l.id === 'L1'), shared.loading_list_items.filter(i => i.list_id === 'L1'));
    ok('повторното продължение не пише нищо', h.log.filter(x => x.m === 'POST').length === n0);
    /* изчезват от „Чакащи прехвърляне" */
    await h.w.llTrfLoad(TG);
    ok('блокът вече не съдържа A и B', !h.w.llTrf.items.some(x => x.c.id === 'CA' || x.c.id === 'CB'), JSON.stringify(h.w.llTrf.items.map(x => x.c.id)));
    let due = null;
    h.w.notifTransfersPending(function (d) { due = d; });
    await settle(12);
    ok('notifTransfersPending: CA/CB не са сред чакащите при склада', !!due && !due.reshipItems.some(x => x.c.id === 'CA' || x.c.id === 'CB'),
      due && JSON.stringify(due.reshipItems.map(x => x.c.id)));
  }

  section('ж) Паднал запис на наследниците → банер и „🔁 Продължи в Трансфери"');
  {
    const db = seed();
    db.loading_lists.push({ id: 'L2', warehouse: TG, list_date: '2026-12-18', status: 'draft', executed_by: null, created_at: 'x', sent_at: null });
    db.loading_list_items.push({ id: 'J1', list_id: 'L2', position: 1, kind: 'pallet', store_name: 'Враца', purchase_doc: '180111', transfer_cargo_id: 'CA', received: false, missing: false, created_at: 'x' });
    const h = env({ db: db });
    h.failIf = (m, t) => m === 'POST' && t === 'transfer_cargo';
    h.w.loadLoadingLists();
    await settle();
    h.w.llOpenView('L2');
    realClick(h.w, btn(mod(h), 'Изпрати към обектите'));
    await settle(20);
    ok('листът е изпратен', db.loading_lists.find(l => l.id === 'L2').status === 'sent');
    ok('червен toast „НЕ са продължени"', h.red().some(m => /НЕ са продължени/.test(m)), JSON.stringify(h.red()));
    h.w.llOpenView('L2');
    await settle();
    const ban = mod(h).querySelector('[data-ll-trf-chain]');
    ok('банерът е в прегледа', !!ban);
    h.failIf = null;
    const rb = ban && btn(ban, 'Продължи в Трансфери');
    if (ok('бутон „🔁 Продължи в Трансфери"', !!rb)) { realClick(h.w, rb); await settle(20); }
    ok('транспортът НЕ е създаден втори път', posts(h, 'transfers').length === 1, posts(h, 'transfers').length);
    ok('наследникът е записан', db.transfer_cargo.some(c => c.prev_cargo_id === 'CA'));
    ok('банерът изчезва', !mod(h).querySelector('[data-ll-trf-chain]'));
  }

  section('з) Обектът отмята → отметки в Трансфери');
  {
    const h = env({ db: shared, user: VRATSA });
    h.w.loadLoadingLists();
    await settle(14);
    const succA = shared.transfer_cargo.find(c => c.prev_cargo_id === 'CA');
    const rcv = mod(h).querySelector('button[onclick^="llMarkReceived"][data-id="I1"]');
    if (ok('бутон „✅ Получено" на реда от Трансфери', !!rcv)) { realClick(h.w, rcv); await settle(20); }
    const ep = posts(h, 'transfer_cargo_events');
    const e = ep[0] && ep[0].body[0];
    ok('„Получен" върху наследника, единица 1, от Враца', !!e && e.event === 'received' && e.cargo_id === succA.id && e.unit === 1 && e.store_name === 'Враца', JSON.stringify(e));
    const tr = shared.transfers.find(t => t.loading_list_id === 'L1');
    ok('статус на транспорта → partial', tr && tr.status === 'partial', tr && tr.status);
    /* обикновеният ред I2 не пише в Трансфери */
    realClick(h.w, mod(h).querySelector('button[onclick^="llMarkReceived"][data-id="I2"]'));
    await settle(14);
    ok('обикновеният ред I2 не пише в Трансфери (пак една отметка)', posts(h, 'transfer_cargo_events').length === 1, posts(h, 'transfer_cargo_events').length);
    ok('без червен toast', !h.red().length, JSON.stringify(h.red()));
  }
  {
    const h = env({ db: shared, user: SEVL });
    h.w.loadLoadingLists();
    await settle(14);
    const succB = shared.transfer_cargo.find(c => c.prev_cargo_id === 'CB');
    const inp = h.doc.getElementById('ll-sc-I3');
    if (inp) inp.value = 'Липсва един кашон';
    const miss = mod(h).querySelector('button[onclick^="llMarkMissing"][data-id="I3"]');
    if (ok('бутон „⛔ Неполучено"', !!miss)) { realClick(h.w, miss); await settle(20); }
    const pe = posts(h, 'transfer_cargo_events')[0];
    const p = pe && pe.body[0];
    ok('„Проблем" (missing) с текста, от Севлиево', !!p && p.event === 'problem' && p.problem_kind === 'missing' && p.comment === 'Липсва един кашон' &&
      p.cargo_id === succB.id && p.store_name === 'Севлиево' && p.unit === null, JSON.stringify(p));
    const un = mod(h).querySelector('button[onclick^="llUnmarkMissing"][data-id="I3"]');
    if (ok('бутон „↩ Отмени"', !!un)) { realClick(h.w, un); await settle(20); }
    const re = posts(h, 'transfer_cargo_events')[1];
    const r = re && re.body[0];
    const probId = shared.transfer_cargo_events.find(x => x.event === 'problem' && x.cargo_id === succB.id).id;
    ok('„Решен" към проблема', !!r && r.event === 'resolved' && r.resolves_id === probId, JSON.stringify(r));
  }

  section('и) Паднала втора заявка → червен toast + маркер на реда');
  {
    const db = JSON.parse(JSON.stringify(shared));
    db.loading_list_items.forEach(i => { if (i.id === 'I1') { i.received = false; } });
    const sA = db.transfer_cargo.find(c => c.prev_cargo_id === 'CA');
    db.transfer_cargo_events = db.transfer_cargo_events.filter(e => !(e.cargo_id === sA.id && e.event === 'received'));
    const h = env({ db: db, user: VRATSA });
    h.failIf = (m, t) => m === 'POST' && t === 'transfer_cargo_events';
    h.w.loadLoadingLists();
    await settle(14);
    realClick(h.w, mod(h).querySelector('button[onclick^="llMarkReceived"][data-id="I1"]'));
    await settle(20);
    ok('редът в листа е отметнат', db.loading_list_items.find(i => i.id === 'I1').received === true);
    ok('червен toast „Трансфери НЕ е обновен"', h.red().some(m => /Трансфери НЕ е обновен/.test(m)), JSON.stringify(h.red()));
    ok('маркер на реда', !!mod(h).querySelector('[data-ll-trf-fail]'));
  }

  section('к) Картата в Трансфери: „📋 По товарен лист <дата>"');
  {
    const h = env({ db: shared });
    const t = shared.transfers.find(x => x.loading_list_id === 'L1');
    const html = h.w.tfLoadingListHtml(t);
    ok('текст с датата 18.12.2026', /По товарен лист 18\.12\.2026/.test(html), html);
    ok('без връзка → празно', h.w.tfLoadingListHtml({ id: 'x' }) === '');
    const box = h.doc.createElement('div'); box.innerHTML = html; h.doc.body.appendChild(box);
    let opened = null;
    h.w.llOpenListById = function (id) { opened = id; };
    realClick(h.w, box.querySelector('a.trf-ll'));
    ok('кликът вика llOpenListById(L1)', opened === 'L1', opened);
  }

  section('м) Товар, прехвърлен в Трансфери по друг транспорт, докато листът е чернова');
  {
    const db = seed();
    db.transfer_cargo.push({ id: 'CA-OTHER', transfer_id: 'T-OTHER', position: 1, kind: 'pallet', qty: 1, recipient_store: 'Враца', transfer_points: [], prev_cargo_id: 'CA' });
    db.loading_lists.push({ id: 'L3', warehouse: TG, list_date: '2026-12-18', status: 'draft', created_at: 'x', sent_at: null });
    db.loading_list_items.push({ id: 'K1', list_id: 'L3', position: 1, kind: 'pallet', store_name: 'Враца', purchase_doc: '180111', transfer_cargo_id: 'CA', received: false, missing: false, created_at: 'x' });
    const h = env({ db: db });
    h.w.loadLoadingLists();
    await settle();
    h.w.llOpenView('L3');
    realClick(h.w, btn(mod(h), 'Изпрати към обектите'));
    await settle(20);
    ok('червен toast „вече е прехвърлен … с друг транспорт“ с обекта', h.red().some(m => /вече е прехвърлен/.test(m) && /Враца/.test(m)), JSON.stringify(h.red()));
    ok('нищо ново в Трансфери', posts(h, 'transfers').length === 0 && posts(h, 'transfer_cargo').length === 0);
  }

  section('н) „↩ Отмени“ на „Неполучено“ → в Трансфери не е получен и статусът се връща');
  {
    const db = seed();
    db.loading_lists.push({ id: 'L4', warehouse: TG, list_date: '2026-12-18', status: 'draft', created_at: 'x', sent_at: null });
    db.loading_list_items.push({ id: 'M1', list_id: 'L4', position: 1, kind: 'bulk', store_name: 'Севлиево', purchase_doc: null, transfer_cargo_id: 'CB', received: false, missing: false, created_at: 'x' });
    const hw = env({ db: db });
    hw.w.loadLoadingLists();
    await settle();
    hw.w.llOpenView('L4');
    realClick(hw.w, btn(mod(hw), 'Изпрати към обектите'));
    await settle(20);
    const tr = db.transfers.find(t => t.loading_list_id === 'L4');
    const succ = db.transfer_cargo.find(c => c.prev_cargo_id === 'CB');
    const st = (w) => w.tfComputeStatus(tr, db.transfer_cargo.filter(c => c.transfer_id === tr.id), db.transfer_cargo_events.filter(e => e.transfer_id === tr.id)).status;
    ok('след изпращане: Изпратен', !!tr && tr.status === 'sent' && st(hw.w) === 'sent', tr && tr.status);
    const h = env({ db: db, user: SEVL });
    h.w.loadLoadingLists();
    await settle(14);
    const inp = h.doc.getElementById('ll-sc-M1');
    if (inp) inp.value = 'Няма го';
    realClick(h.w, mod(h).querySelector('button[onclick^="llMarkMissing"][data-id="M1"]'));
    await settle(20);
    ok('след „Неполучено“: Частично изпълнен (записан и в transfers.status)', st(h.w) === 'partial' && tr.status === 'partial', st(h.w) + ' / ' + tr.status);
    realClick(h.w, mod(h).querySelector('button[onclick^="llUnmarkMissing"][data-id="M1"]'));
    await settle(20);
    const evs = db.transfer_cargo_events.filter(e => e.cargo_id === succ.id);
    ok('товарът НЕ е получен в Трансфери', !h.w.tfCargoDone(succ, evs) && !evs.some(e => e.event === 'received'));
    ok('няма отворен проблем', h.w.tfOpenProblems(succ, evs).length === 0);
    ok('статусът се връща на Изпратен (сметнат и записан)', st(h.w) === 'sent' && tr.status === 'sent', st(h.w) + ' / ' + tr.status);
    ok('без провал към Трансфери', !h.red().some(m => /НЕ е обновен/.test(m)) && !mod(h).querySelector('[data-ll-trf-fail]'), JSON.stringify(h.red()));
  }

  section('л) Седмичният отчет — ред от Трансфери не е „стока без документ"');
  {
    const h = env();
    ok('с transfer_cargo_id → не', h.w.reportLlRowNoDoc({ store_name: 'Враца', kind: 'bulk', purchase_doc: null, clears_doc: null, transfer_cargo_id: 'CB' }) === false);
    ok('без → да', h.w.reportLlRowNoDoc({ store_name: 'Враца', kind: 'bulk', purchase_doc: null, clears_doc: null }) === true);
  }

  report();
})().catch(function (e) { console.error(e); process.exit(1); });

/* Мутационна проверка (18.12.2026; чистият код — exit 0, 77 проверки), брой ❌ в скоби:
     1) llTrfKind връща вида както е (carton не става bulk)      → ПАДА (2)
     2) llTrfFree без проверката „в друг лист“ (товар в два листа) → ПАДА (7)
     3) llTrfOnStoreMark поглъща провала (без toast)               → ПАДА (2)
     4) llSendList не вика llTrfContinue                           → ПАДА (8)
     5) предикатът без склада и без наследника                     → ПАДА (5)
     6) без предупреждението за наследник в друг транспорт (м)      → ПАДА (1)
     7) tfComputeStatus без tfStatusEvents (статусът не се връща, н) → ПАДА (1) */
