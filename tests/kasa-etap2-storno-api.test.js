/* Каса, етап 2 (26.11.2026, сесия kasa-etap2): сторното се трие и артикулите
   му се записват през kasa-api — браузърът няма DELETE за kasa_storno /
   kasa_storno_items и няма никакви права върху kasa_storno_items
   (kasa-etap2-schema.sql).

   Етап 3б-1а (03.12.2026): записът на бележката и артикулите (бившите т.3–6,
   storno_items_save) е в tests/kasa-etap3b1-storno-writes.test.js — тук
   остава само изтриването.

   Шпион на fetch на ВЪНШНО ниво (вижда и заявките, които harness-ът обслужва):
   нито един DELETE към /rest/v1/kasa_storno* при истински клик по 🗑.

   Покрива:
     1. 🗑 → confirm „да“ → kasa-api storno_delete {id} → „🗑 Изтрито“ и нов
        прочит на списъка; confirm „не“ → нищо.
     2. 🗑 при грешка на kasa-api (404) → червен toast с причината, БЕЗ
        резервен DELETE през REST.

   Пускане:  node tests/kasa-etap2-storno-api.test.js .
*/
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks, realClick, dayOffset } = H;

const KR = 'Кърджали';
const USER = { id: 'u-kr', email: 'kr@temax.bg', display_name: 'Мениджър КР', role: 'manager', store_name: KR };
const Y = dayOffset(-1);
const SID = '11111111-1111-4111-8111-111111111111';
const STORNO = [{ id: SID, store_name: KR, storno_date: Y, original_receipt_date: dayOffset(-5), returned_sum: 100, new_sum: 80,
  articles: '123456', status: 'draft', reason: 'Замяна', created_at: Y + 'T12:00:00Z',
  kasa_storno_items: [{ kind: 'returned', sap_code: '123456', article_name: 'Лампа', line_no: 1 },
    { kind: 'replacement', sap_code: '654321', article_name: 'Друга лампа', line_no: 1 }] }];
const ITEMS = [
  { id: 'i1', storno_id: SID, kind: 'returned', sap_code: '123456', article_name: 'Лампа', line_no: 1 },
  { id: 'i2', storno_id: SID, kind: 'replacement', sap_code: '654321', article_name: 'Друга лампа', line_no: 1 },
];

function env(opts) {
  opts = opts || {};
  const h = boot({
    modules: ['transport.js', 'client-orders.js', 'kasa.js', 'kasa-docs.js', 'daily-turnover.js', 'history.js', 'notifications.js'],
    user: Object.assign({}, USER),
    confirm: opts.confirm,
    data: {
      app_settings: [],
      kasa_reports: [], kasa_glavna: [], kasa_zoborot: [], kasa_documents: [], kasa_storno: STORNO.slice(),
      kasa_storno_items: ITEMS.slice(), daily_turnover: [], stores: [{ name: KR }],
      transport_orders: [], client_orders: [], loading_lists: [], loading_list_items: [], transfers: [], transfer_cargo: []
    }
  });
  const w = h.w;
  w.currentSession = 'sess-ok';
  w.transportOrders = []; w.clientOrders = [];
  const spy = { all: [], api: [], reply: opts.reply || {} };
  const inner = w.fetch;
  const res = o => ({ ok: o.status < 400, status: o.status, json: () => Promise.resolve(o.body), text: () => Promise.resolve(JSON.stringify(o.body)) });
  w.fetch = function (url, init) {
    const u = String(url);
    const method = ((init && init.method) || 'GET').toUpperCase();
    spy.all.push({ method: method, url: u, t: spy.all.length });
    if (u.indexOf('/functions/v1/kasa-api') >= 0) {
      const body = JSON.parse(init.body);
      spy.api.push(Object.assign({ t: spy.all.length - 1 }, body));
      if (spy.reply[body.action]) return Promise.resolve(res(spy.reply[body.action](body)));
      if (body.action === 'range') return Promise.resolve(res({ status: 200, body: { ok: true, kinds: { storno: { rows: STORNO, partial: false } } } }));
      if (body.action === 'storno_items') return Promise.resolve(res({ status: 200, body: { ok: true, storno_id: body.storno_id, items: ITEMS } }));
      if (body.action === 'storno_delete') return Promise.resolve(res({ status: 200, body: { ok: true, id: body.id, deleted: 1 } }));
      if (body.action === 'banner') return Promise.resolve(res({ status: 200, body: { ok: true, returned_reports: [] } }));
      return Promise.resolve(res({ status: 400, body: { ok: false, reason: 'bad_action', message: 'Непознато действие.' } }));
    }
    return inner.apply(this, arguments);
  };
  h.spy = spy;
  return h;
}
async function settle(n) { for (let i = 0; i < (n || 15); i++) await ticks(); }
const forbidden = h => h.spy.all.filter(c =>
  (c.method === 'DELETE' && /\/rest\/v1\/kasa_storno/.test(c.url)) ||
  (c.method !== 'GET' && /\/rest\/v1\/kasa_storno_items/.test(c.url)) ||
  (/\/rest\/v1\/kasa_storno_items/.test(c.url)));
const acts = (h, a) => h.spy.api.filter(c => c.action === a);
const findBtn = (root, txt) => Array.from(root.querySelectorAll('button')).find(b => b.textContent.trim() === txt || b.textContent.indexOf(txt) >= 0);
async function openList(h) {
  h.w.kasaView = 'storno';
  h.w.loadStorno();
  await settle();
  return h.doc.getElementById('mod-kasa');
}

(async function main() {
  /* ─────────────────────────────────────────────── */
  section('1. 🗑 → storno_delete през kasa-api');
  {
    const h = env();
    const root = await openList(h);
    const del = findBtn(root, '🗑');
    ok('🗑 е в списъка', !!del);
    const before = h.spy.all.length;
    realClick(h.w, del, '🗑');
    await settle();
    const d = acts(h, 'storno_delete');
    ok('kasa-api storno_delete — веднъж', d.length === 1, JSON.stringify(d));
    ok('… с id на бележката', d[0] && d[0].id === SID);
    ok('… с пропуска', d[0] && d[0].session === 'sess-ok');
    ok('toast „🗑 Изтрито“', h.calls.toast.some(m => /Изтрито/.test(m)), h.calls.toast.join(' | '));
    ok('списъкът се чете наново (range след изтриването)', h.spy.api.some(c => c.action === 'range' && c.t > before));
    ok('НУЛА DELETE / запис към /rest/v1/kasa_storno*', forbidden(h).length === 0, JSON.stringify(forbidden(h)));
    ok('нула DELETE изобщо през REST', h.calls.del.length === 0, h.calls.del.join(', '));
  }
  {
    const h = env({ confirm: false });
    const root = await openList(h);
    realClick(h.w, findBtn(root, '🗑'), '🗑 (отказ)');
    await settle();
    ok('confirm „не“ → нито kasa-api, нито REST', acts(h, 'storno_delete').length === 0 && h.calls.del.length === 0);
  }

  /* ─────────────────────────────────────────────── */
  section('2. 🗑 при грешка на kasa-api — без резервен DELETE');
  {
    const h = env({ reply: { storno_delete: () => ({ status: 404, body: { ok: false, reason: 'not_found', message: 'Няма такава сторно бележка във вашия обхват.' } }) } });
    const root = await openList(h);
    realClick(h.w, findBtn(root, '🗑'), '🗑');
    await settle();
    ok('червен toast с причината', h.calls.toast.some(m => /Грешка при изтриване: Няма такава сторно бележка/.test(m)), h.calls.toast.join(' | '));
    ok('няма „Изтрито“', !h.calls.toast.some(m => /Изтрито/.test(m)));
    ok('НУЛА DELETE към /rest/v1/kasa_storno*', forbidden(h).length === 0 && h.calls.del.length === 0);
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
