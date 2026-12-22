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
   Товар ВЪРХУ единица (сесия ll-trf-varhu-palet, 18.12.2026):
     о) палет / руло → без избор, отделна единица; кашон / насип → избор
        „⬆ Върху <вид> N от M · <обект> · <стокови>" + „Отделно място"; без
        единици за обекта — само „Отделно място" с обяснение (в б); върху
        палет 1 → нов ред със същия №, номерацията не мърда; два товара;
        обектът заключен, видът не (но не насип); запис — редовете в базата;
     п) повторно отваряне разпознава товарите отгоре; „✕ Махни" трие само
        реда на товара;
     р) изпращане → наследник за всеки товар отгоре; „+ Трансфер" в прегледа,
        HTML печата, PDF-а, писмото; етикет и PDF етикет „+ 2 от Трансфери";
     с) обектът: „✅ Целият палет" → „Получен" за двата; „⛔ Неполучен целия
        палет" → „Проблем" за двата, „↩ Отмени" → „Решен"; частичен провал
        → червен toast + маркер само на падналия ред.
     у) признакът и TF_KINDS: думите за кашон / насип в коментара са тези,
        които llTrfTopComment разпознава; нов вид пада.
     т) крайни случаи на „отгоре" (по вида в коментара, не по позиция):
        т1 ✕ на единствения чип на палета; т1б собственият ред изчезва от
        базата — кашонът не става собствен (заключване, коментар, изпращане,
        отметки); т2 складов коментар = коментара на кашона; т3 обърнат ред
        в базата, вкл. палет от Трансфери + кашон отгоре; т4 два кашона,
        махане на първия (нов и записан).
   Интеграционно: shared.js + … + loading.js + transfers.js + notifications.js
   в реда от index.html.

   Мутационна проверка — виж края на файла (резултатите).

   Пускане:  node tests/ll-chakashti-transferi.test.js .
*/
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks, realClick, btn, fire } = H;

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
      /* Като PostgREST: масовият INSERT иска еднакви ключове във всеки обект,
         иначе 400 PGRST102 и нищо не се записва (ll-trf-keys-fix, 18.12.2026). */
      if (Array.isArray(body) && body.length > 1) {
        const sig = o => Object.keys(o || {}).sort().join(',');
        if (body.some(o => sig(o) !== sig(body[0]))) {
          h.pgrst102 = (h.pgrst102 || 0) + 1;
          return resp(400, { code: 'PGRST102', details: null, hint: null, message: 'All object keys must match' });
        }
      }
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

  section('у) Признакът „отгоре" ползва думите на TF_KINDS (transfers.js)');
  {
    /* Коментарът се пише с tfKindLabel (TF_KINDS), а се разпознава с
       llTrfTopComment (loading.js). Разминат ли се етикетите — напр. „Кашон"
       стане „Кашони" в TF_KINDS — кашонът отгоре тихо става собствен товар
       на палета. Нов вид в TF_KINDS също пада тук: решава се изрично дали
       ляга отгоре. */
    const h = env();
    const kinds = h.w.TF_KINDS.map(k => k[0]);
    const TOP = { carton: true, bulk: true, pallet: false, roll: false };
    ok('TF_KINDS са точно pallet / roll / bulk / carton', kinds.slice().sort().join() === Object.keys(TOP).sort().join(), JSON.stringify(kinds));
    h.w.TF_KINDS.forEach(function (k) {
      const c = h.w.llTrfComment({ transfer_num: 'Шумен-0001' }, { kind: k[0], qty: 2, note: 'бележка' });
      ok('„' + k[1] + '" (' + k[0] + '): коментарът „' + c + '" → отгоре = ' + TOP[k[0]],
        c.indexOf(' · ' + k[1] + ' ×2') > 0 && h.w.llTrfTopComment(c) === TOP[k[0]]);
    });
  }

  section('б) „➕ Добави в листа" — carton → bulk, заключен ред, без дубли');
  {
    const h = env();
    h.w.llNewList();
    await settle();
    const before = h.w.llDraft.units.length;
    const b1 = blk(h).querySelector('[data-ll-trf="CB"] button');
    realClick(h.w, b1);
    /* Кашон → избор (ll-trf-varhu-palet, 18.12); за Севлиево единици няма —
       само „Отделно място" с обяснение. */
    const pk = blk(h).querySelector('[data-ll-trf-pick="CB"]');
    ok('кашон → изборът е на екрана, нищо не е добавено още', !!pk && !h.w.llDraft.units.some(x => x.transfer_cargo_id === 'CB'));
    ok('без единици за Севлиево → само „Отделно място" + обяснение', !!pk && !!pk.querySelector('[data-ll-trf-pick-none]') &&
      /Севлиево/.test(pk.querySelector('[data-ll-trf-pick-none]').textContent) && !pk.querySelector('[data-ll-trf-on]') && !!pk.querySelector('[data-ll-trf-sep]'));
    realClick(h.w, pk.querySelector('[data-ll-trf-sep]'));
    ok('изборът се затваря', !blk(h).querySelector('[data-ll-trf-pick]'));
    const u = h.w.llDraft.units.filter(x => x.transfer_cargo_id === 'CB')[0];
    if (ok('единица с transfer_cargo_id CB', !!u)) {
      ok('carton → bulk', u.kind === 'bulk', u.kind);
      ok('обект Севлиево', u.store_name === 'Севлиево', u.store_name);
      ok('коментар „Трансфер Шумен-0001 · Кашон ×2 · Плочки <b>"', u.warehouse_comment === 'Трансфер Шумен-0001 · Кашон ×2 · Плочки <b>', u.warehouse_comment);
      ok('без стокова → без изходящ №', (u.docs || []).length === 0);
      ok('зае празно място, не добави нов ред', h.w.llDraft.units.length === before && h.w.llDraft.units[0] === u);
    }
    realClick(h.w, blk(h).querySelector('[data-ll-trf="CA"] button'));
    ok('палет → без избор', !blk(h).querySelector('[data-ll-trf-pick]'));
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
    ok('обикновените редове носят transfer_cargo_id: null (еднакви ключове — PGRST102)',
      ins.filter(r => r.store_name === 'Враца' && /ИЗХ/.test(r.purchase_doc || '')).every(r => ('transfer_cargo_id' in r) && r.transfer_cargo_id === null));
    const rb = ins.filter(r => r.transfer_cargo_id === 'CB')[0];
    ok('CB: kind bulk, Севлиево', rb && rb.kind === 'bulk' && rb.store_name === 'Севлиево');
    ok('без червен toast', !h.red().length, JSON.stringify(h.red()));
  }

  section('ф) Масов INSERT с ред от Трансфери + обикновен палет — еднакви ключове (PGRST102)');
  {
    /* Живо 18.12.2026 (Търговище): нов обикновен ред + ред от Трансфери в
       един sbPost → 400 PGRST102, листът „⚠️ непълен запис“ с 0 реда. */
    async function saveCase(label, setup) {
      const h = env();
      h.w.llNewList();
      await settle();
      setup(h);
      h.toasts.length = 0;
      h.w.llSaveDraft();
      await settle(16);
      const lid = h.w.llCurrentId;
      const pp = posts(h, 'loading_list_items');
      const body = pp.length ? pp[pp.length - 1].body : [];
      const sigs = (Array.isArray(body) ? body : [body]).map(o => Object.keys(o).sort().join(','));
      const rows = h.db.loading_list_items.filter(r => String(r.list_id) === String(lid));
      ok(label + ': без PGRST102 (еднакви ключове в масива)', !h.pgrst102 && sigs.every(x => x === sigs[0]) && sigs.length >= 2, JSON.stringify(sigs));
      ok(label + ': редовете са в базата, листът не е „непълен“', rows.length === sigs.length && !(h.w.llIncompleteSaves || {})[lid], rows.length + '/' + sigs.length);
      ok(label + ': без червен toast', !h.red().length, JSON.stringify(h.red()));
      return rows;
    }
    const free = h => h.w.llDraft.units.findIndex(u => h.w.llFreeSlot(u));
    const r1 = await saveCase('кашон върху обикновен палет', function (h) {
      const i = free(h);
      h.w.llSetRowField(i, 'store_name', 'Севлиево');
      h.w.llDraft.units[i].docs = ['ИЗХ-7'];
      h.w.renderLoadingLists();
      realClick(h.w, blk(h).querySelector('[data-ll-trf="CB"] button'));
      const on = blk(h).querySelector('[data-ll-trf-pick="CB"] [data-ll-trf-on="' + i + '"]');
      ok('изборът предлага палета за Севлиево', !!on);
      if (on) realClick(h.w, on);
    });
    ok('кашон върху палет: ИЗХ-7 с null, CB на същия палет', r1.some(r => r.purchase_doc === 'ИЗХ-7' && r.transfer_cargo_id === null) &&
      r1.some(r => r.transfer_cargo_id === 'CB' && r.kind === 'pallet' && r.store_name === 'Севлиево'), JSON.stringify(r1.map(r => [r.kind, r.purchase_doc, r.transfer_cargo_id])));
    const r2 = await saveCase('кашон „Отделно място“ + обикновен палет', function (h) {
      const i = free(h);
      h.w.llSetRowField(i, 'store_name', 'Враца');
      h.w.llDraft.units[i].docs = ['ИЗХ-8'];
      h.w.renderLoadingLists();
      realClick(h.w, blk(h).querySelector('[data-ll-trf="CB"] button'));
      const sep = blk(h).querySelector('[data-ll-trf-pick="CB"] [data-ll-trf-sep]');
      ok('„Отделно място“ е на екрана', !!sep);
      if (sep) realClick(h.w, sep);
    });
    ok('отделно място: ИЗХ-8 с null, CB е насип за Севлиево', r2.some(r => r.purchase_doc === 'ИЗХ-8' && r.transfer_cargo_id === null) &&
      r2.some(r => r.transfer_cargo_id === 'CB' && r.kind === 'bulk' && r.store_name === 'Севлиево'), JSON.stringify(r2.map(r => [r.kind, r.purchase_doc, r.transfer_cargo_id])));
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

  /* ═══ ВЪРХУ ЕДИНИЦА (ll-trf-varhu-palet, 18.12.2026) ═══ */
  const topSeed = () => {
    const db = seed();
    db.transfer_cargo.push(
      { id: 'CG', transfer_id: 'T1', position: 4, kind: 'carton', qty: 3, recipient_store: 'Враца', transfer_points: [TG], note: 'Фаянс', goods_doc: 'СТ-77', client_order_ids: [], transport_order_ids: [], claim_numbers: [], prev_cargo_id: null, loaded_at_store: null },
      { id: 'CH', transfer_id: 'T2', position: 5, kind: 'bulk', qty: 1, recipient_store: 'Враца', transfer_points: [TG], note: null, goods_doc: null, client_order_ids: [], transport_order_ids: [], claim_numbers: [], prev_cargo_id: null, loaded_at_store: null },
      { id: 'CI', transfer_id: 'T2', position: 6, kind: 'roll', qty: 1, recipient_store: 'Враца', transfer_points: [TG], note: 'Мокет', goods_doc: null, client_order_ids: [], transport_order_ids: [], claim_numbers: [], prev_cargo_id: null, loaded_at_store: null });
    const ev = (id, cid, tid, unit) => ({ id: id, cargo_id: cid, transfer_id: tid, store_name: TG, event: 'unloaded', unit: unit, created_at: '2026-12-12T08:00:00Z' });
    db.transfer_cargo_events.push(ev('EG1', 'CG', 'T1', 1), ev('EG2', 'CG', 'T1', 2), ev('EG3', 'CG', 'T1', 3), ev('EH1', 'CH', 'T2', 1), ev('EI1', 'CI', 'T2', 1));
    return db;
  };
  const unitIdx = (h, pred) => h.w.llDraft.units.findIndex(pred);
  const trfBtn = (h, cid) => blk(h).querySelector('[data-ll-trf="' + cid + '"] button');
  const pick = (h, cid) => blk(h).querySelector('[data-ll-trf-pick="' + cid + '"]');
  const topDb = topSeed();

  section('о) Палет / руло — без избор; кашон / насип — избор „Върху …"');
  let topListId = null;
  {
    const h = env({ db: topDb });
    h.w.llNewList();
    await settle();
    realClick(h.w, trfBtn(h, 'CI'));
    ok('руло → без избор, отделна единица руло 1', !pick(h, 'CI') && h.w.llDraft.units.some(u => u.transfer_cargo_id === 'CI' && u.kind === 'roll' && u.pallet_no === 1));
    /* два палета за Враца, ръчно */
    const free = () => h.w.llDraft.units.findIndex(u => h.w.llFreeSlot(u));
    let i1 = free(); h.w.llSetRowField(i1, 'store_name', 'Враца'); h.w.llDraft.units[i1].docs = ['ИЗХ-1'];
    let i2 = free(); h.w.llSetRowField(i2, 'store_name', 'Враца'); h.w.llDraft.units[i2].docs = ['ИЗХ-2'];
    const p1 = h.w.llDraft.units[i1], p2 = h.w.llDraft.units[i2];
    ok('палети 1 и 2 за Враца', p1.kind === 'pallet' && p1.pallet_no === 1 && p2.pallet_no === 2, [p1.pallet_no, p2.pallet_no].join());
    h.w.renderLoadingLists();
    const nUnits = h.w.llDraft.units.length;
    realClick(h.w, trfBtn(h, 'CG'));
    const pk = pick(h, 'CG');
    if (ok('кашон → изборът е на екрана', !!pk)) {
      const opts = Array.from(pk.querySelectorAll('[data-ll-trf-on]')).map(b => b.textContent);
      ok('3 цели: палет 1, палет 2, руло 1 (всички за Враца)', opts.length === 3, JSON.stringify(opts));
      ok('етикет „Палет 1 от 2 · Враца · ИЗХ-1"', opts.some(t => /Палет 1 от 2 · Враца · ИЗХ-1/.test(t)), JSON.stringify(opts));
      ok('етикет „Руло 1 от 1 · Враца · без стокова"', opts.some(t => /Руло 1 от 1 · Враца · без стокова/.test(t)), JSON.stringify(opts));
      ok('последна опция „Отделно място"', !!pk.querySelector('[data-ll-trf-sep]') && !pk.querySelector('[data-ll-trf-pick-none]'));
      realClick(h.w, pk.querySelector('[data-ll-trf-on="' + i1 + '"]'));
    }
    ok('CG е върху палет 1', (p1.trfTop || []).length === 1 && p1.trfTop[0].cid === 'CG' && p1.trfTop[0].doc === 'СТ-77' &&
      p1.trfTop[0].comment === 'Трансфер Шумен-0001 · Кашон ×3 · Фаянс', JSON.stringify(p1.trfTop));
    ok('нов номер НЕ е раздаден, номерацията не мърда', p1.pallet_no === 1 && p2.pallet_no === 2 && h.w.llDraft.units.length === nUnits &&
      !h.w.llDraft.units.some(u => u.transfer_cargo_id === 'CG'));
    ok('CG изчезва от блока (в черновата е)', !trfBtn(h, 'CG'));
    realClick(h.w, trfBtn(h, 'CH'));
    ok('насип → изборът е на екрана', !!pick(h, 'CH'));
    realClick(h.w, pick(h, 'CH').querySelector('[data-ll-trf-on="' + i1 + '"]'));
    ok('два товара върху палет 1 (CG, CH)', p1.trfTop.map(t => t.cid).join() === 'CG,CH');
    const row = mod(h).querySelector('tr[data-ll-unit="' + i1 + '"]');
    ok('редакторът: два реда „+ Трансфер …" с „✕ Махни"', !!row && row.querySelectorAll('[data-ll-trf-top]').length === 2 &&
      /\+ Трансфер Шумен-0001 · Кашон ×3/.test(row.textContent) && /\+ Трансфер Габрово-0005 · Насип ×1/.test(row.textContent) &&
      row.querySelectorAll('[data-ll-trf-top-rm]').length === 2, row && row.textContent.slice(0, 200));
    ok('обектът е заключен (select disabled), видът — не; насипът в него е disabled',
      !!row && h.doc.getElementById('ll-st-' + i1).disabled && !row.querySelector('select[onchange*="kind"]').disabled &&
      row.querySelector('select[onchange*="kind"] option[value="bulk"]').disabled);
    h.w.llSetRowField(i1, 'store_name', 'Севлиево');
    ok('смяна на обекта → отказ', p1.store_name === 'Враца');
    h.w.llSetRowField(i1, 'kind', 'bulk');
    ok('вид → насип → отказ', p1.kind === 'pallet');
    /* запис */
    h.toasts.length = 0;
    h.w.llSaveDraft();
    await settle(16);
    topListId = h.w.llCurrentId;
    const rows = topDb.loading_list_items.filter(r => String(r.list_id) === String(topListId));
    const rG = rows.find(r => r.transfer_cargo_id === 'CG'), rH = rows.find(r => r.transfer_cargo_id === 'CH');
    ok('CG — нов ред на палет 1: pallet/1/Враца, стокова СТ-77, коментарът', !!rG && rG.kind === 'pallet' && rG.pallet_no === 1 && rG.store_name === 'Враца' &&
      rG.purchase_doc === 'СТ-77' && rG.warehouse_comment === 'Трансфер Шумен-0001 · Кашон ×3 · Фаянс', JSON.stringify(rG));
    ok('CH — ред на палет 1 без стокова', !!rH && rH.pallet_no === 1 && rH.purchase_doc === null && rH.warehouse_comment === 'Трансфер Габрово-0005 · Насип ×1');
    ok('палетът си пази ИЗХ-1 без transfer_cargo_id', rows.some(r => r.purchase_doc === 'ИЗХ-1' && r.pallet_no === 1 && !r.transfer_cargo_id));
    ok('палет 2 и руло 1 непокътнати', rows.some(r => r.purchase_doc === 'ИЗХ-2' && r.pallet_no === 2) && rows.some(r => r.transfer_cargo_id === 'CI' && r.kind === 'roll'));
    ok('5 реда, без червен toast', rows.length === 5 && !h.red().length, rows.length + ' ' + JSON.stringify(h.red()));

    section('п) Повторно отваряне и „✕ Махни" — само редът на товара');
    h.w.llOpenEdit(topListId);
    await settle();
    const j = unitIdx(h, u => u.kind === 'pallet' && u.pallet_no === 1 && u.store_name === 'Враца');
    const u1 = h.w.llDraft.units[j];
    ok('след зареждане: палет 1 с docs [ИЗХ-1] и два товара отгоре', !!u1 && JSON.stringify(u1.docs) === '["ИЗХ-1"]' &&
      (u1.trfTop || []).map(t => t.cid).join() === 'CG,CH' && !u1.transfer_cargo_id, u1 && JSON.stringify([u1.docs, u1.trfTop]));
    ok('рулото от Трансфери си е собствено (не „отгоре")', h.w.llDraft.units.some(u => u.transfer_cargo_id === 'CI' && !(u.trfTop || []).length));
    ok('CG/CH не са в блока като свободни', !trfBtn(h, 'CG') && !trfBtn(h, 'CH'));
    const rmH = mod(h).querySelectorAll('tr[data-ll-unit="' + j + '"] [data-ll-trf-top-rm]')[1];
    realClick(h.w, rmH);
    ok('махнат CH — единицата остава, CG стои', h.w.llDraft.units[j] === u1 && u1.trfTop.map(t => t.cid).join() === 'CG' && u1.pallet_no === 1);
    ok('CH е пак свободен в блока', !!trfBtn(h, 'CH'));
    h.w.llSaveDraft();
    await settle(16);
    const rows2 = topDb.loading_list_items.filter(r => String(r.list_id) === String(topListId));
    ok('в базата: редът на CH е изтрит, CG и ИЗХ-1 стоят', !rows2.some(r => r.transfer_cargo_id === 'CH') && rows2.some(r => r.transfer_cargo_id === 'CG') &&
      rows2.some(r => r.purchase_doc === 'ИЗХ-1'), JSON.stringify(rows2.map(r => [r.purchase_doc, r.transfer_cargo_id])));
    /* пак отгоре, за изпращането */
    h.w.llOpenEdit(topListId);
    await settle();
    realClick(h.w, trfBtn(h, 'CH'));
    const j2 = unitIdx(h, u => u.kind === 'pallet' && u.pallet_no === 1 && u.store_name === 'Враца');
    realClick(h.w, pick(h, 'CH').querySelector('[data-ll-trf-on="' + j2 + '"]'));
    h.w.llSaveDraft();
    await settle(16);
    ok('CH пак върху палет 1 в базата', topDb.loading_list_items.some(r => String(r.list_id) === String(topListId) && r.transfer_cargo_id === 'CH' && r.pallet_no === 1));
  }

  section('р) Изпращане → продължение за всеки товар отгоре; печат, PDF, етикет, писмо');
  {
    const h = env({ db: topDb });
    h.w.loadLoadingLists();
    await settle();
    h.w.llOpenView(topListId);
    await settle();
    const vw = mod(h).textContent;
    ok('прегледът на склада: „+ Трансфер" и за двата', /\+ Трансфер Шумен-0001 · Кашон ×3/.test(vw) && /\+ Трансфер Габрово-0005 · Насип ×1/.test(vw));
    realClick(h.w, btn(mod(h), 'Изпрати към обектите'));
    await settle(24);
    const body = posts(h, 'transfer_cargo').reduce((a, p) => a.concat(p.body), []);
    ok('3 наследника: CG, CH (отгоре) и CI', ['CG', 'CH', 'CI'].every(c => body.some(r => r.prev_cargo_id === c)) && body.length === 3, JSON.stringify(body.map(r => r.prev_cargo_id)));
    const items = topDb.loading_list_items.filter(r => String(r.list_id) === String(topListId));
    const sG = body.find(r => r.prev_cargo_id === 'CG');
    ok('CG: loading_item_id = неговият ред, видът остава carton ×3', !!sG && sG.loading_item_id === items.find(r => r.transfer_cargo_id === 'CG').id && sG.kind === 'carton' && sG.qty === 3);
    ok('без червен toast', !h.red().length, JSON.stringify(h.red()));
    /* изпратен лист: коментарът на реда отгоре е само за четене (от него се разпознава) */
    h.w.llOpenView(topListId);
    await settle();
    const idG0 = items.find(r => r.transfer_cargo_id === 'CG').id, idX = items.find(r => r.purchase_doc === 'ИЗХ-1').id;
    ok('прегледът: коментарът на реда отгоре не се редактира, на обикновения — да', !h.doc.getElementById('ll-vwc-' + idG0) && !!h.doc.getElementById('ll-vwc-' + idX));
    /* „🖨 Опис" на палет 1 */
    h.w.llPrint(topListId, 'Враца', '1');
    const op = h.doc.getElementById('mod-print');
    ok('Опис: изходящ № ИЗХ-1 без СТ-77, ред „Отгоре" с двата товара', !!op && /ИЗХ-1/.test(op.textContent) && !/СТ-77/.test(op.textContent) &&
      !!op.querySelector('[data-ll-trf-top]') && /Кашон ×3/.test(op.querySelector('[data-ll-trf-top]').textContent) && /Насип ×1/.test(op.querySelector('[data-ll-trf-top]').textContent),
      op && op.textContent.slice(0, 300));
    /* HTML печат */
    h.w.llPrint(topListId);
    const pr = h.doc.getElementById('mod-print');
    const tops = pr ? Array.from(pr.querySelectorAll('[data-ll-trf-top]')).map(x => x.textContent) : [];
    ok('HTML печат: два реда „+ Трансфер"', tops.length === 2 && tops.some(t => /Кашон ×3/.test(t)) && tops.some(t => /Насип ×1/.test(t)), JSON.stringify(tops));
    const heads = pr ? Array.from(pr.querySelectorAll('[data-ll-unit-head]')).map(x => x.textContent) : [];
    ok('заглавието на палет 1: изходящи ИЗХ-1, без СТ-77', heads.some(t => /ИЗХ-1/.test(t) && !/СТ-77/.test(t)), JSON.stringify(heads));
    /* PDF */
    const rec = [];
    function Doc() {}
    Doc.prototype.addFileToVFS = Doc.prototype.addFont = Doc.prototype.setFont = Doc.prototype.setFontSize = Doc.prototype.addPage = function () {};
    Doc.prototype.splitTextToSize = function (t) { return [String(t)]; };
    Doc.prototype.text = function (t) { rec.push(String(t)); };
    Doc.prototype.output = function () { return 'data:application/pdf;base64,UERG'; };
    h.w.jspdf = { jsPDF: Doc };
    h.w.llPdfFont = () => Promise.resolve('Rk9OVA==');
    const L = topDb.loading_lists.find(l => String(l.id) === String(topListId));
    await h.w.llBuildPdf(L, items, 'Враца');
    ok('PDF: „+ Трансфер Шумен-0001 · Кашон ×3 · стокова СТ-77" и „+ Трансфер Габрово-0005 · Насип ×1"',
      rec.some(t => /\+ Трансфер Шумен-0001 · Кашон ×3 {2}· стокова СТ-77/.test(t)) && rec.some(t => /\+ Трансфер Габрово-0005 · Насип ×1/.test(t)), JSON.stringify(rec.filter(t => /Трансфер|изходящ/.test(t))));
    ok('PDF: товарите отгоре не са „изходящ №"', !rec.some(t => /изходящ № СТ-77/.test(t)));
    /* етикет (QR библиотеката в jsdom я няма — фалшива) */
    h.w.llLoadQrLib = () => Promise.resolve();
    h.w.llQrSvg = () => '<svg></svg>';
    h.w.llQrMatrix = () => [[true]];
    await h.w.llLabels(topListId, 'pallet|1|Враца');
    await settle();
    const lt = h.doc.getElementById('mod-print').querySelector('[data-ll-label-trf]');
    ok('етикетът на палет 1: „+ 2 от Трансфери"', !!lt && /\+ 2 от Трансфери/.test(lt.textContent), lt && lt.textContent);
    const u2 = h.w.llPickLabelUnits(topListId, 'pallet|2|Враца').units[0];
    ok('палет 2 (без товар отгоре) — без реда', !!u2 && !u2.trf);
    /* етикетът като PDF */
    const lrec = [];
    function LDoc() {
      return new Proxy({}, { get: (t, k) => k === 'text' ? (s => { lrec.push(String(s)); })
        : (k === 'splitTextToSize' ? (s => [String(s)]) : (k === 'output' ? (() => 'data:application/pdf;base64,UERG') : (() => {}))) });
    }
    h.w.jspdf = { jsPDF: LDoc };
    h.w.llLoadPdfLib = () => Promise.resolve();
    const pk1 = h.w.llPickLabelUnits(topListId, 'pallet|1|Враца');
    await h.w.llBuildLabelsPdf(pk1.list, pk1.units).catch(e => lrec.push('ГРЕШКА ' + e.message));
    ok('PDF етикет: „+ 2 от Трансфери"', lrec.some(t => /\+ 2 от Трансфери/.test(t)), JSON.stringify(lrec.slice(0, 12)));
    /* писмото до обекта */
    if (typeof h.w.emailWrap !== 'function') h.w.emailWrap = x => x;   /* email.js не е зареден тук */
    const mail = h.w.llSentHtmlFor(L, 'Враца', items.filter(r => r.store_name === 'Враца'), 0);
    ok('писмото до обекта: „+ Трансфер" за двата', (mail.match(/data-ll-trf-top/g) || []).length === 2);
  }

  section('с) Обектът отмята палета → за ВСЕКИ товар отгоре; частичен провал — на глас');
  {
    const db = JSON.parse(JSON.stringify(topDb));
    const h = env({ db: db, user: VRATSA });
    h.w.loadLoadingLists();
    await settle(14);
    const card = mod(h).textContent;
    ok('заглавието на палет 1: „1 документ · + 2 от Трансфери"', /Палет 1 от 2 · Враца · изходящи: ИЗХ-1 · 1 документ · \+ 2 от Трансфери/.test(card), card.slice(0, 300));
    ok('картата на обекта: „+ Трансфер" за двата', /\+ Трансфер Шумен-0001 · Кашон ×3/.test(card) && /\+ Трансфер Габрово-0005 · Насип ×1/.test(card));
    const all = mod(h).querySelector('button[onclick^="llMarkPalletReceived"][data-p="1"][data-k="pallet"]');
    if (ok('бутон „✅ Целият палет"', !!all)) { realClick(h.w, all); await settle(24); }
    const sG = db.transfer_cargo.find(c => c.prev_cargo_id === 'CG'), sH = db.transfer_cargo.find(c => c.prev_cargo_id === 'CH');
    const evs = posts(h, 'transfer_cargo_events').reduce((a, p) => a.concat(p.body), []);
    ok('„Получен" за CG (3 единици) и CH (1)', evs.filter(e => e.cargo_id === sG.id && e.event === 'received').length === 3 &&
      evs.filter(e => e.cargo_id === sH.id && e.event === 'received').length === 1, JSON.stringify(evs.map(e => [e.cargo_id, e.event, e.unit])));
    ok('без червен toast', !h.red().length, JSON.stringify(h.red()));
  }
  {
    const db = JSON.parse(JSON.stringify(topDb));
    const h = env({ db: db, user: VRATSA });
    const sG = db.transfer_cargo.find(c => c.prev_cargo_id === 'CG'), sH = db.transfer_cargo.find(c => c.prev_cargo_id === 'CH');
    h.w.loadLoadingLists();
    await settle(14);
    const pc = mod(h).querySelector('input[id$="-pallet-1"][id^="ll-pc-"]');
    if (pc) pc.value = 'Палетът липсва';
    realClick(h.w, mod(h).querySelector('button[onclick^="llMarkPalletMissing"][data-p="1"][data-k="pallet"]'));
    await settle(24);
    const ev1 = posts(h, 'transfer_cargo_events').reduce((a, p) => a.concat(p.body), []);
    ok('„Неполучен целия палет" → „Проблем" за CG и CH', ev1.some(e => e.cargo_id === sG.id && e.event === 'problem') && ev1.some(e => e.cargo_id === sH.id && e.event === 'problem'),
      JSON.stringify(ev1.map(e => [e.cargo_id, e.event])));
    const items = db.loading_list_items.filter(r => String(r.list_id) === String(topListId));
    ['CG', 'CH'].forEach(c => {
      const id = items.find(r => r.transfer_cargo_id === c).id;
      realClick(h.w, mod(h).querySelector('button[onclick^="llUnmarkMissing"][data-id="' + id + '"]'));
    });
    await settle(24);
    const ev2 = posts(h, 'transfer_cargo_events').reduce((a, p) => a.concat(p.body), []);
    ok('„↩ Отмени" → „Решен" за CG и CH', ev2.some(e => e.cargo_id === sG.id && e.event === 'resolved') && ev2.some(e => e.cargo_id === sH.id && e.event === 'resolved'),
      JSON.stringify(ev2.map(e => [e.cargo_id, e.event])));
  }
  {
    const db = JSON.parse(JSON.stringify(topDb));
    const sH = db.transfer_cargo.find(c => c.prev_cargo_id === 'CH');
    const h = env({ db: db, user: VRATSA });
    h.failIf = (m, t, url) => m === 'POST' && t === 'transfer_cargo_events' && h.log[h.log.length - 1].body.some(e => e.cargo_id === sH.id);
    h.w.loadLoadingLists();
    await settle(14);
    realClick(h.w, mod(h).querySelector('button[onclick^="llMarkPalletReceived"][data-p="1"][data-k="pallet"]'));
    await settle(24);
    const items = db.loading_list_items.filter(r => String(r.list_id) === String(topListId));
    const idH = items.find(r => r.transfer_cargo_id === 'CH').id, idG = items.find(r => r.transfer_cargo_id === 'CG').id;
    ok('палетът е отметнат в листа', items.filter(r => r.pallet_no === 1 && r.kind === 'pallet' && r.store_name === 'Враца').every(r => r.received));
    ok('частичен провал → червен toast', h.red().some(m => /Трансфери НЕ е обновен/.test(m)), JSON.stringify(h.red()));
    ok('маркерът е на реда на CH, не на CG', !!h.w.llTrfRowFail[idH] && !h.w.llTrfRowFail[idG] && !!mod(h).querySelector('[data-ll-trf-fail]'));
  }

  /* ═══ КРАЙНИ СЛУЧАИ НА „ОТГОРЕ" (проверка 18.12, след прегледа на Тенчо) ═══ */
  /* Нова чернова: палет 1 (ИЗХ-1) и палет 2 (ИЗХ-2) за Враца; товарите cids
     отгоре на палет 1 с реални кликове; preComment — складов коментар на
     палет 1, въведен през полето преди това. Връща {h, db, listId}. */
  async function buildTop(cids, preComment) {
    const db = topSeed();
    const h = env({ db: db });
    h.w.llNewList();
    await settle();
    const free = () => h.w.llDraft.units.findIndex(u => h.w.llFreeSlot(u));
    const i1 = free(); h.w.llSetRowField(i1, 'store_name', 'Враца'); h.w.llDraft.units[i1].docs = ['ИЗХ-1'];
    const i2 = free(); h.w.llSetRowField(i2, 'store_name', 'Враца'); h.w.llDraft.units[i2].docs = ['ИЗХ-2'];
    h.w.renderLoadingLists();
    if (preComment != null) {
      const ta = h.doc.getElementById('ll-wc-' + i1);
      ta.value = preComment; fire(h.w, ta, 'input');
    }
    for (const c of cids) {
      realClick(h.w, trfBtn(h, c));
      realClick(h.w, pick(h, c).querySelector('[data-ll-trf-on="' + i1 + '"]'));
    }
    h.w.llSaveDraft();
    await settle(16);
    return { h: h, db: db, listId: h.w.llCurrentId };
  }
  const p1Of = h => h.w.llDraft.units.find(u => u.kind === 'pallet' && Number(u.pallet_no) === 1 && u.store_name === 'Враца');
  const rowsOf = (db, lid) => db.loading_list_items.filter(r => String(r.list_id) === String(lid));
  async function reopen(h, lid) { h.w.llOpenEdit(lid); await settle(); return p1Of(h); }

  section('т1) Палет с кашон отгоре — складът маха единствения си номер (✕ на чипа)');
  {
    const { h, db, listId } = await buildTop(['CG']);
    let u = await reopen(h, listId);
    const i = h.w.llDraft.units.indexOf(u);
    realClick(h.w, mod(h).querySelector('[data-ll-doc-chip="' + i + '-0"] button'));
    ok('чипът е махнат, кашонът стои отгоре', (u.docs || []).length === 0 && u.trfTop.map(t => t.cid).join() === 'CG' && !u.transfer_cargo_id);
    h.w.llSaveDraft();
    await settle(16);
    const r1 = rowsOf(db, listId).filter(r => r.kind === 'pallet' && Number(r.pallet_no) === 1);
    ok('в базата: собственият ред остава (без документ, без товар) + редът на CG', r1.length === 2 &&
      r1.some(r => !r.transfer_cargo_id && !r.purchase_doc) && r1.some(r => r.transfer_cargo_id === 'CG'), JSON.stringify(r1.map(r => [r.purchase_doc, r.transfer_cargo_id])));
    u = await reopen(h, listId);
    ok('след отваряне: CG пак „отгоре", единицата не е „от Трансфери"', u.trfTop.map(t => t.cid).join() === 'CG' && !u.transfer_cargo_id &&
      u.warehouse_comment === '', JSON.stringify([u.transfer_cargo_id, u.warehouse_comment, u.trfTop]));
  }

  section('т1б) Собственият ред на палета изчезва от базата — кашонът не става „собствен"');
  {
    const { h, db, listId } = await buildTop(['CG', 'CH']);
    db.loading_list_items = db.loading_list_items.filter(r => !(String(r.list_id) === String(listId) && r.kind === 'pallet' && Number(r.pallet_no) === 1 && !r.transfer_cargo_id));
    const h2 = env({ db: db });
    h2.w.loadLoadingLists();
    await settle();
    const u = await reopen(h2, listId);
    const i = h2.w.llDraft.units.indexOf(u);
    ok('единицата: без собствен товар, двата отгоре, коментарът НЕ е на кашона', !!u && !u.transfer_cargo_id && u.trfTop.map(t => t.cid).join() === 'CG,CH' &&
      !/Трансфер/.test(u.warehouse_comment || '') && (u.docs || []).length === 0, u && JSON.stringify([u.transfer_cargo_id, u.warehouse_comment, u.trfTop]));
    const row = mod(h2).querySelector('tr[data-ll-unit="' + i + '"]');
    ok('заключване: само обектът (видът е свободен), значка „отгоре", не „от Трансфери"', !!row && h2.doc.getElementById('ll-st-' + i).disabled &&
      !row.querySelector('select[onchange*="kind"]').disabled && !!row.querySelector('[data-ll-trf-unit-top]') && !row.querySelector('[data-ll-trf-unit]'));
    h2.w.llBackToList && h2.w.llBackToList();
    /* изпращане направо от прегледа (единицата в базата е само от двата реда отгоре) */
    h2.w.llOpenView(listId);
    await settle();
    realClick(h2.w, btn(mod(h2), 'Изпрати към обектите'));
    await settle(24);
    const body = posts(h2, 'transfer_cargo').reduce((a, p) => a.concat(p.body), []);
    ok('изпращане: наследници за CG и CH', body.some(r => r.prev_cargo_id === 'CG') && body.some(r => r.prev_cargo_id === 'CH'), JSON.stringify(body.map(r => r.prev_cargo_id)));
    const hs = env({ db: db, user: VRATSA });
    hs.w.loadLoadingLists();
    await settle(14);
    const card = mod(hs).textContent;
    ok('обектът: „без документ · + 2 от Трансфери", изходящи — без стоковата', /Палет 1 от 2 · Враца · без документ · \+ 2 от Трансфери/.test(card) && !/изходящи: СТ-77/.test(card), card.slice(0, 260));
    realClick(hs.w, mod(hs).querySelector('button[onclick^="llMarkPalletReceived"][data-p="1"][data-k="pallet"]'));
    await settle(24);
    const sG = db.transfer_cargo.find(c => c.prev_cargo_id === 'CG'), sH = db.transfer_cargo.find(c => c.prev_cargo_id === 'CH');
    const evs = posts(hs, 'transfer_cargo_events').reduce((a, p) => a.concat(p.body), []);
    ok('отметки: „Получен" за CG и CH', evs.some(e => e.cargo_id === sG.id && e.event === 'received') && evs.some(e => e.cargo_id === sH.id && e.event === 'received'));
  }

  section('т2) Складовият коментар на палета съвпада дума по дума с този на кашона');
  {
    const same = 'Трансфер Шумен-0001 · Кашон ×3 · Фаянс';
    const { h, db, listId } = await buildTop(['CG'], same);
    const r1 = rowsOf(db, listId).filter(r => r.kind === 'pallet' && Number(r.pallet_no) === 1);
    ok('двата реда са с еднакъв коментар в базата', r1.length === 2 && r1.every(r => r.warehouse_comment === same));
    const u = await reopen(h, listId);
    ok('CG остава „отгоре" (не става собствен товар), ИЗХ-1 си е чип', u.trfTop.map(t => t.cid).join() === 'CG' && !u.transfer_cargo_id &&
      JSON.stringify(u.docs) === '["ИЗХ-1"]' && u.warehouse_comment === same, JSON.stringify([u.transfer_cargo_id, u.docs, u.trfTop]));
    const i = h.w.llDraft.units.indexOf(u);
    ok('видът не е заключен', !mod(h).querySelector('tr[data-ll-unit="' + i + '"] select[onchange*="kind"]').disabled);
    const hs = env({ db: db, user: VRATSA });
    ok('за обекта: редът на CG е „+ Трансфер", заглавието — 1 документ',
      Object.keys(hs.w.llTrfTopMap(rowsOf(db, listId))).length === 1 && hs.w.llTrfDocCountText(r1) === '1 документ · + 1 от Трансфери');
  }

  section('т3) Запис и ново отваряне — редът в базата не е редът по позиция');
  {
    const { h, db, listId } = await buildTop(['CG', 'CH']);
    const mine = rowsOf(db, listId).slice().sort((a, b) => a.position - b.position);
    ok('позициите: редовете на палета преди товарите отгоре', mine.findIndex(r => r.transfer_cargo_id === 'CG') > mine.findIndex(r => r.purchase_doc === 'ИЗХ-1'));
    db.loading_list_items.reverse();
    const h2 = env({ db: db });
    h2.w.loadLoadingLists();
    await settle();
    const u = await reopen(h2, listId);
    ok('обърнат ред в базата → CG, CH пак отгоре, по позиция', u.trfTop.map(t => t.cid).join() === 'CG,CH' && JSON.stringify(u.docs) === '["ИЗХ-1"]' && !u.transfer_cargo_id);
    /* единица от палет от Трансфери (собствен) + кашон отгоре */
    const db3 = topSeed();
    const h3 = env({ db: db3 });
    h3.w.llNewList();
    await settle();
    realClick(h3.w, trfBtn(h3, 'CA'));
    const ia = h3.w.llDraft.units.findIndex(x => x.transfer_cargo_id === 'CA');
    realClick(h3.w, trfBtn(h3, 'CG'));
    realClick(h3.w, pick(h3, 'CG').querySelector('[data-ll-trf-on="' + ia + '"]'));
    h3.w.llSaveDraft();
    await settle(16);
    const lid3 = h3.w.llCurrentId;
    db3.loading_list_items.reverse();
    h3.w.llOpenEdit(lid3);
    await settle();
    const ua = h3.w.llDraft.units.find(x => x.store_name === 'Враца' && x.kind === 'pallet');
    ok('палет от Трансфери (CA, собствен, заключен) + CG отгоре — различени и след обърнат ред', !!ua && ua.transfer_cargo_id === 'CA' &&
      ua.trfTop.map(t => t.cid).join() === 'CG' && /Палет ×1/.test(ua.warehouse_comment), ua && JSON.stringify([ua.transfer_cargo_id, ua.trfTop, ua.warehouse_comment]));
  }

  section('т4) Два кашона върху палет — махане на първия, вторият остава отгоре');
  {
    const db = topSeed();
    const h = env({ db: db });
    h.w.llNewList();
    await settle();
    const i1 = h.w.llDraft.units.findIndex(u => h.w.llFreeSlot(u));
    h.w.llSetRowField(i1, 'store_name', 'Враца'); h.w.llDraft.units[i1].docs = ['ИЗХ-1'];
    h.w.renderLoadingLists();
    ['CG', 'CH'].forEach(c => { realClick(h.w, trfBtn(h, c)); realClick(h.w, pick(h, c).querySelector('[data-ll-trf-on="' + i1 + '"]')); });
    realClick(h.w, mod(h).querySelectorAll('tr[data-ll-unit="' + i1 + '"] [data-ll-trf-top-rm]')[0]);
    const u = h.w.llDraft.units[i1];
    ok('махнат CG (първият) → CH остава отгоре', u.trfTop.map(t => t.cid).join() === 'CH' && !!trfBtn(h, 'CG'));
    h.w.llSaveDraft();
    await settle(16);
    const lid = h.w.llCurrentId;
    ok('в базата само CH', rowsOf(db, lid).filter(r => r.transfer_cargo_id).map(r => r.transfer_cargo_id).join() === 'CH');
    const u2 = await reopen(h, lid);
    ok('след отваряне CH е пак отгоре, палетът — с ИЗХ-1', u2.trfTop.map(t => t.cid).join() === 'CH' && JSON.stringify(u2.docs) === '["ИЗХ-1"]' && !u2.transfer_cargo_id);
    /* махане на първия СЛЕД запис (с id) → изтрит, вторият стои */
    const h2 = env({ db: db });
    h2.w.loadLoadingLists(); await settle();
    let w = await reopen(h2, lid);
    const j = h2.w.llDraft.units.indexOf(w);
    realClick(h2.w, trfBtn(h2, 'CG')); realClick(h2.w, pick(h2, 'CG').querySelector('[data-ll-trf-on="' + j + '"]'));
    h2.w.llSaveDraft(); await settle(16);
    w = await reopen(h2, lid);
    ok('отгоре: CH, CG (по позиция)', w.trfTop.map(t => t.cid).join() === 'CH,CG');
    realClick(h2.w, mod(h2).querySelectorAll('tr[data-ll-unit="' + h2.w.llDraft.units.indexOf(w) + '"] [data-ll-trf-top-rm]')[0]);
    h2.w.llSaveDraft(); await settle(16);
    w = await reopen(h2, lid);
    ok('записаният първи (CH) е изтрит, CG остава отгоре', w.trfTop.map(t => t.cid).join() === 'CG' &&
      rowsOf(db, lid).filter(r => r.transfer_cargo_id).map(r => r.transfer_cargo_id).join() === 'CG');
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
     7) tfComputeStatus без tfStatusEvents (статусът не се връща, н) → ПАДА (1)
   Втори кръг (18.12.2026, ll-trf-varhu-palet; чистият код — exit 0, 138 проверки; след прегледа — 141):
     8) llTrfTopRows връща []  (товарите отгоре не се разпознават)   → ПАДА (2)
     9) llDraftFlat не записва редовете отгоре                     → ПАДА (5)
    10) кашон / насип без избор (добавя се направо)                 → ПАДА (2)
    11) llTrfInDraft без товарите отгоре (два пъти в листа)          → ПАДА (2)
   Трети кръг (крайните случаи; чистият код — exit 0, 161 проверки):
    12) старото правило (първи ред по позиция + различен коментар)   → ПАДА (6: т1б, т2)
    13) признакът приема и палет / руло                            → ПАДА (4: т3, р)
    14) TF_KINDS: „Кашон" → „Кашони" (transfers.js)                → ПАДА (у — секцията е
        в началото, за да хване разминаването, преди по-късните да гръмнат) */
