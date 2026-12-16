/* Разлики Р2 — действията на обекта и склада минават САМО през razliki-api
   (сесия razliki-r2, 16.12.2026; план claude/spravochnici-razliki-dizajn.md
   т.1.2 и т.5, решения 6, 7, 13; решение на Тенчо 16.12.2026):
     D4 sdSetStoreResponse · D5 submitStoreSentBack · D6 submitStoreLateReceive
     D7 sdConfirmInterstore (обектът и складът) · D8 sdMarkTaken
     D9 submitWarehouseResponse · D10 submitSDStockFixed · D11 submitSDToCO
     D23 sdStoreDeleteLine · D24 submitSDStoreDeleteReport (обектът).

   Истински клик по бутоните (от рендера на бланката / „Решени редове“);
   емулацията на сървъра е в harness-а и смята със СЪЩИЯ rules.js като едж
   функцията (синхронът — tests/razliki-rules-sync.test.js; самата функция —
   supabase/functions/razliki-api/handler-r2.test.ts, Deno). Твърденията:
     1–9. всяко действие: ЕДНА заявка към razliki-api с правилното действие,
          тяло без кой / кога / статус от браузъра, записът — via razliki-api;
          D6 / D7 по последния ред → бланката се затваря в СЪЩИЯ отговор
          (report_closed) — без втора заявка от браузъра;
     10. D24: редовете и бланката — първо (сървърът, една транзакция), после
         файловете от Storage; отказ → нито ред, нито файл;
     11. 403 / 409 → червен toast с причината, модалът остава отворен и
         попълнен, нищо не е записано;
     12. 401 session_expired → прозорецът за вход; отказ → модалът е
         попълнен; вход → същата заявка пак;
     13. във всички среди — НУЛА записа през /rest/v1 към differences_reports /
         stock_differences; и в кода на 10-те функции няма sbPatch / sbDelete.

   Мутационна проверка (16.12.2026, сесия razliki-r2; всеки мутант — върху
   файла в worktree-а, после файлът е върнат и сверен с cmp; чистият код —
   exit 0 навсякъде; всеки мутант — exit 1 на поне един тест):
     М1 rules  D4 без „страната на обекта“          → Deno 1 failed, синхрон 2 ❌
     М2 rules  D7 „Прието обратно“ без „моят склад“  → Deno 1 failed, синхрон 2 ❌
     М3 rules  D8 без обхвата (чужд обект)           → Deno 1 failed, синхрон 1 ❌
     М4 handler D9 без проверката на стойността      → Deno 1 failed
     М5 handler D24 без rzStoreReportDeletable       → Deno 1 failed
     М6а handler D6/D7 два отделни записа вместо rpc → Deno 2 failed
     М6б SQL rpc с EXCEPTION (глъта втория запис)    → razliki-r2-schema 1 ❌
     М7 браузър D4 пак през sbPatch                  → този тест 10 ❌
     М8 браузър D24 трие файловете ПРЕДИ сървъра     → този тест 2 ❌
     М9 rules  D23 без „последният ред“              → синхрон 2 ❌
   Оцелели: няма. Първият кръг откри дупка в синхрона (М2 и М9 оцеляха:
   return + sap_done падаше винаги на доставчиковата бланка, а бланка с един
   ред липсваше) — поправено в матрицата, кръгът е пуснат наново.

   Пускане:  node tests/razliki-r2.test.js .
*/
'use strict';
process.env.TZ = 'Europe/Sofia';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, realClick, btn, ticks, guard } = H;

const ROOT = process.argv[2] || path.join(__dirname, '..');
const STORE = 'Враца';
const WH = 'Логистичен склад Добрич';
const BKT = 'https://xiwkdiqqplgdcrkewgtv.supabase.co/storage/v1/object/public/bulletin-files/';
const U = {
  store: { id: 'u-st', email: 'vraca@temax.bg', display_name: 'Управител Враца', role: 'manager', store_name: STORE, assigned_stores: [] },
  wh: { id: 'u-wh', email: 'wh@temax.bg', display_name: 'Склад Добрич', role: 'logistics', store_name: WH, assigned_stores: [] },
  admin: { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис', assigned_stores: [] }
};
const H1 = new Date(Date.now() - 3600e3).toISOString();
const IREP = (id, o) => Object.assign({ id, direction: 'interstore', store_name: STORE, counterpart: WH, document_number: '0', outbound_doc: '8012',
  doc_date: '2026-12-01', submitted_by: 'Управител Враца', reviewed: false, created_at: H1, photos: [] }, o || {});
const SREP = (id, o) => Object.assign({ id, direction: 'supplier', store_name: STORE, counterpart: 'ТЕСИ ООД', document_number: '180',
  doc_date: '2026-12-01', submitted_by: 'Управител Враца', reviewed: false, created_at: H1, photos: [] }, o || {});
const LN = (id, rid, o) => Object.assign({ id, report_id: rid, store_name: STORE, material_code: '47' + id.length, material_name: 'Артикул ' + id,
  quantity: 2, quantity_received: 1, type: null, status: 'new', warehouse_response: null, store_response: null, created_at: H1,
  created_by: 'Управител Враца', attachments: [] }, o || {});

const clone = x => JSON.parse(JSON.stringify(x));
const settle = async (n) => { for (let i = 0; i < (n || 14); i++) await ticks(); };
const ALL = [];

function env(user, reps, lines, o) {
  o = o || {};
  const h = boot({
    modules: ['transport.js', 'bulletin.js', 'stock-returns.js', 'stock-differences.js'],
    user, confirm: true, fail: o.fail, razliki: o.razliki,
    data: Object.assign({
      differences_reports: clone(reps), stock_differences: clone(lines), stock_returns: [], transport_orders: [],
      users: [{ store_name: STORE, display_name: 'Управител Враца', email: 'vraca@temax.bg', active: true }], contacts: [], stores: [],
      stock_diff_swaps: [], storno_notes: [], storno_note_replies: [], product_catalog: [], suppliers: []
    }, o.data || {})
  });
  h.colors = [];
  const t0 = h.w.toast;
  h.w.toast = (msg, c) => { h.colors.push([String(msg), c]); t0(msg, c); };
  h.w.sdData = clone(lines); h.w.diffReports = clone(reps);
  h.w.sdSwaps = []; h.w.sdNotes = []; h.w.transportOrders = []; h.w.sdReturnLinked = {};
  h.w.sdFilter = 'all'; h.w.sdTypeFilter = 'all'; h.w.sdStoreFilter = ''; h.w.sdSearch = '';
  h.w.sdDirTab = o.tab || 'interstore'; h.w.sdView = o.view || 'reports';
  h.w.sdShowDone = {};
  reps.forEach(r => { h.w.sdShowDone[r.id] = true; });
  h.w.sdStoreSubmitters = user.store_name === STORE ? { store: STORE, names: { 'Управител Враца': 1, 'vraca@temax.bg': 1 } } : { store: null, names: null };
  h.w.pushInterstoreDiff = () => Promise.resolve({ ok: true });
  h.w.loadStockDiff = () => {};               /* без презареждане — проверяваме записа */
  ALL.push(h);
  return h;
}
const red = h => h.colors.filter(c => c[1] === '#dc2626').map(c => c[0]);
const api = (h, a) => h.calls.razliki.filter(b => b.action === a);
const mod = h => h.doc.getElementById('mod-stock-diff');
const q = (h, sel) => mod(h).querySelector(sel);
const restWrites = h => h.calls.post.concat(h.calls.patch).concat((h.calls.del || []).map(u => ({ url: u })))
  .filter(c => /\/rest\/v1\/(differences_reports|stock_differences)\b/.test(String(c.url)) && c.via !== 'razliki-api' && String(c.url).indexOf('via=razliki-api') < 0);
const linePatches = (h, id) => h.calls.patch.filter(p => p.table === 'stock_differences' && p.url.indexOf('id=eq.' + id + '&') >= 0);
const keysOnly = (b, allowed) => Object.keys(b).every(k => ['action', 'session'].concat(allowed).indexOf(k) >= 0);
const NOWHO = ['store_response_by', 'store_response_at', 'completed_by', 'completed_at', 'to_co_by', 'to_co_at', 'status', 'warehouse_comment'];
const noWho = b => NOWHO.every(k => !(k in b));

(async () => {
  section('1. D4 обектът — „ПУСНАТО В SAP“, № ZSTR при излишък, „НЯМА НАЛИЧНОСТ“');
  {
    const R = IREP('i1');
    const h = env(U.store, [R], [LN('a1', 'i1', { difference_category: 'undelivered', warehouse_response: 'return' }),
      LN('a2', 'i1', { difference_category: 'excess', warehouse_response: 'return' }),
      LN('a3', 'i1', { difference_category: 'undelivered', warehouse_response: 'return' })]);
    h.w.renderStockDiff();
    const b1 = q(h, 'button[data-lid="a1"][onclick^="sdSetStoreResponse"]');
    if (ok('бутонът „ИЗПИСАНО В SAP“ е на реда', !!b1)) {
      realClick(h.w, b1); await settle();
      const r = api(h, 'line_store_response');
      ok('една заявка line_store_response', r.length === 1 && r[0].id === 'a1' && r[0].value === 'sap_done', JSON.stringify(r));
      ok('тяло без кой / кога', r[0] && keysOnly(r[0], ['id', 'value', 'comment', 'zstr']) && noWho(r[0]), JSON.stringify(r[0]));
      const p = linePatches(h, 'a1');
      ok('записът — via razliki-api, кой / кога от сървъра', p.length === 1 && p[0].via === 'razliki-api' &&
        p[0].body.store_response === 'sap_done' && p[0].body.store_response_by === 'Управител Враца' && !!p[0].body.store_response_at, JSON.stringify(p));
      ok('зелен toast „Записано“', h.colors.some(c => /Записано/.test(c[0]) && c[1] !== '#dc2626'));
    }
    h.w.renderStockDiff();
    const z = q(h, 'button[data-lid="a2"][onclick^="openStoreZstrModal"]');
    if (ok('излишък: бутонът отваря модала за № на заявката', !!z)) {
      realClick(h.w, z); await settle();
      h.doc.getElementById('sdzstr-number').value = ' 4500777 ';
      realClick(h.w, h.doc.getElementById('sdzstr-save')); await settle();
      const r = api(h, 'line_store_response').filter(x => x.id === 'a2');
      ok('№ ZSTR отива към сървъра', r.length === 1 && r[0].zstr === '4500777', JSON.stringify(r));
      ok('записан с номера, модалът е затворен', linePatches(h, 'a2')[0] && linePatches(h, 'a2')[0].body.zstr_number === '4500777' && !h.doc.getElementById('sdzstr-ov'));
    }
    h.w.renderStockDiff();
    const ns = q(h, 'button[data-lid="a3"][onclick^="openStoreNoStockModal"]');
    if (ok('бутонът „НЕ МОГА ДА ИЗПИША“', !!ns)) {
      realClick(h.w, ns); await settle();
      h.doc.getElementById('sdnostock-comment').value = ' нула в SAP ';
      realClick(h.w, btn(h.doc.getElementById('sdnostock-ov'), '💾 Запази')); await settle();
      const r = api(h, 'line_store_response').filter(x => x.id === 'a3');
      ok('no_stock с коментара', r.length === 1 && r[0].value === 'no_stock' && /нула в SAP/.test(r[0].comment), JSON.stringify(r));
      ok('коментарът — trim от сървъра', linePatches(h, 'a3')[0] && linePatches(h, 'a3')[0].body.store_response_comment === 'нула в SAP');
    }
  }

  section('2. D5 обектът — „📄 ИЗПИСАНО КЪМ СКЛАДА“');
  {
    const h = env(U.store, [IREP('i1')], [LN('b1', 'i1', { difference_category: 'excess', warehouse_response: 'send_back' })]);
    h.w.renderStockDiff();
    const b = q(h, 'button.sd-sent-back[data-lid="b1"]');
    if (ok('бутонът е на реда', !!b)) {
      realClick(h.w, b); await settle();
      h.doc.getElementById('sdsentback-number').value = '49001';
      h.doc.getElementById('sdsentback-comment').value = 'к';
      realClick(h.w, h.doc.getElementById('sdsentback-save')); await settle();
      const r = api(h, 'line_sent_back');
      ok('line_sent_back с № и коментар', r.length === 1 && r[0].number === '49001' && r[0].comment === 'к' && keysOnly(r[0], ['id', 'number', 'comment']), JSON.stringify(r));
      const p = linePatches(h, 'b1')[0];
      ok('записът: sent_back + № в return_order_number', p && p.body.store_response === 'sent_back' && p.body.return_order_number === '49001', JSON.stringify(p && p.body));
    }
  }

  section('3. D6 обектът — „📦 Получено междувременно“, последен ред → бланката е приключена в същия отговор');
  {
    const h = env(U.store, [IREP('i6')], [LN('c1', 'i6', { difference_category: 'undelivered' })]);
    h.w.renderStockDiff();
    const b = q(h, 'button[data-lid="c1"][onclick^="openStoreLateReceiveModal"]');
    if (ok('бутонът е на реда', !!b)) {
      realClick(h.w, b); await settle();
      h.doc.getElementById('sdlate-date').value = '2026-12-05';
      h.doc.getElementById('sdlate-doc').value = '77';
      realClick(h.w, btn(h.doc.getElementById('sdlate-ov'), '💾 Запази')); await settle();
      const r = api(h, 'line_late_receive');
      ok('line_late_receive с датата и документа (коментарът — от сървъра)', r.length === 1 && r[0].date === '2026-12-05' && r[0].doc === '77' && keysOnly(r[0], ['id', 'date', 'doc', 'note']), JSON.stringify(r));
      const p = linePatches(h, 'c1')[0];
      ok('редът: received + коментар „Получено междувременно на 05.12.2026 · док. 77“', p && p.body.status === 'received' &&
        p.body.store_response_comment === 'Получено междувременно на 05.12.2026 · док. 77', JSON.stringify(p && p.body));
      const rp = h.calls.patch.filter(x => x.table === 'differences_reports');
      ok('бланката е затворена в СЪЩИЯ отговор (via razliki-api, една заявка от браузъра)', rp.length === 1 && rp[0].via === 'razliki-api' && h.calls.razliki.length === 1, JSON.stringify(rp));
      ok('toast „Бланката е приключена“', h.colors.some(c => /Бланката е приключена/.test(c[0])));
    }
  }

  section('4. D7 обектът — „✅ ПРИЕТО“; складът — „📬 Прието обратно“');
  {
    const h = env(U.store, [IREP('i1')], [LN('d1', 'i1', { difference_category: 'undelivered', warehouse_response: 'sent' }), LN('d2', 'i1', {})]);
    h.w.renderStockDiff();
    const b = q(h, 'button[data-lid="d1"][data-as="store"]');
    if (ok('бутонът ПРИЕТО е на реда', !!b)) {
      realClick(h.w, b); await settle();
      const r = api(h, 'line_confirm');
      ok('line_confirm as=store', r.length === 1 && r[0].as === 'store' && keysOnly(r[0], ['id', 'as']), JSON.stringify(r));
      const p = linePatches(h, 'd1')[0];
      ok('записът: received + accepted, кой — обектът', p && p.body.status === 'received' && p.body.store_response === 'accepted' && p.body.completed_by === 'Управител Враца', JSON.stringify(p && p.body));
      ok('не е последен ред → бланката не се пипа', !h.calls.patch.some(x => x.table === 'differences_reports'));
    }
    const h2 = env(U.wh, [IREP('i1')], [LN('e1', 'i1', { difference_category: 'excess', warehouse_response: 'return', store_response: 'sap_done' })]);
    h2.w.renderStockDiff();
    const b2 = q(h2, 'button[data-lid="e1"][data-as="warehouse"]');
    if (ok('складът: бутонът „📬 Прието обратно“', !!b2)) {
      realClick(h2.w, b2); await settle();
      const r = api(h2, 'line_confirm');
      ok('line_confirm as=warehouse', r.length === 1 && r[0].as === 'warehouse', JSON.stringify(r));
      const p = linePatches(h2, 'e1')[0];
      ok('store_response не се пипа, кой — складът', p && !('store_response' in p.body) && p.body.completed_by === 'Склад Добрич', JSON.stringify(p && p.body));
      ok('последен ред → бланката е прегледана (само reviewed)', h2.calls.patch.some(x => x.table === 'differences_reports' && JSON.stringify(x.body) === '{"reviewed":true}'));
    }
  }

  section('5. D8 обектът — „📥 Заприходена“ в „Решени редове“');
  {
    const h = env(U.store, [SREP('s1')], [LN('f1', 's1', { type: 'writein', status: 'pending' })], { tab: 'supplier', view: 'lines' });
    h.w.renderStockDiff();
    const b = q(h, 'button[data-id="f1"][onclick^="sdMarkTaken"]');
    if (ok('бутонът е на реда', !!b)) {
      realClick(h.w, b); await settle();
      const r = api(h, 'line_mark_taken');
      ok('line_mark_taken само с id', r.length === 1 && keysOnly(r[0], ['id']), JSON.stringify(r));
      const p = linePatches(h, 'f1')[0];
      ok('записът: taken + кой / кога от сървъра', p && p.body.status === 'taken' && p.body.completed_by === 'Управител Враца' && !!p.body.completed_at, JSON.stringify(p && p.body));
    }
  }

  section('6. D9 складът — „⏳ Ще се изпрати…“ през модала');
  {
    const h = env(U.wh, [IREP('i1')], [LN('g1', 'i1', { difference_category: 'undelivered' })]);
    h.w.renderStockDiff();
    const b = q(h, 'button[data-lid="g1"][data-val="will_send"]');
    if (ok('бутонът на склада е на реда', !!b)) {
      realClick(h.w, b); await settle();
      h.doc.getElementById('whr-comment').value = 'до вторник';
      realClick(h.w, h.doc.getElementById('whr-ov').querySelector('button[onclick^="submitWarehouseResponse"]')); await settle();
      const r = api(h, 'line_wh_response');
      ok('line_wh_response will_send + коментар', r.length === 1 && r[0].value === 'will_send' && r[0].comment === 'до вторник' && keysOnly(r[0], ['id', 'value', 'comment']), JSON.stringify(r));
      const p = linePatches(h, 'g1')[0];
      ok('записът', p && p.body.warehouse_response === 'will_send' && p.body.warehouse_comment === 'до вторник', JSON.stringify(p && p.body));
    }
  }

  section('7. D10 складът — „✅ Наличността е оправена“');
  {
    const h = env(U.wh, [IREP('i1')], [LN('k1', 'i1', { difference_category: 'excess', warehouse_response: 'return', store_response: 'no_stock', store_response_at: '2026-12-14T08:00:00Z', store_response_comment: 'нула' })]);
    h.w.renderStockDiff();
    const b = q(h, 'button.sd-stock-fixed[data-lid="k1"]');
    if (ok('бутонът е на реда', !!b)) {
      realClick(h.w, b); await settle();
      h.doc.getElementById('sdfix-comment').value = 'ок';
      realClick(h.w, h.doc.getElementById('sdfix-save')); await settle();
      const r = api(h, 'line_stock_fixed');
      ok('line_stock_fixed с коментара (историята — от сървъра)', r.length === 1 && r[0].comment === 'ок' && keysOnly(r[0], ['id', 'comment']), JSON.stringify(r));
      const p = linePatches(h, 'k1')[0];
      ok('записът: отговорът на обекта нулиран, историята дописана', p && p.body.store_response === null &&
        /^✅ Наличността е оправена \d\d\.\d\d \(Склад Добрич\) — обектът беше отговорил „Няма наличност“ 14\.12: нула · ок$/.test(p.body.warehouse_comment), JSON.stringify(p && p.body));
    }
  }

  section('8. D11 складът — „➡️ Към Контролинг“');
  {
    const h = env(U.wh, [IREP('i1')], [LN('m1', 'i1', { difference_category: 'undelivered' })]);
    h.w.renderStockDiff();
    const b = q(h, 'button.sd-toco-btn[data-lid="m1"]');
    if (ok('бутонът е на реда', !!b)) {
      realClick(h.w, b); await settle();
      h.doc.getElementById('sdtoco-comment').value = ' защото ';
      realClick(h.w, h.doc.getElementById('sdtoco-save')); await settle();
      const r = api(h, 'line_to_co');
      ok('line_to_co с коментара', r.length === 1 && r[0].comment === 'защото' && keysOnly(r[0], ['id', 'comment']), JSON.stringify(r));
      const p = linePatches(h, 'm1')[0];
      ok('записът: to_co_* от сървъра', p && p.body.to_co_by === 'Склад Добрич' && p.body.to_co_comment === 'защото' && !!p.body.to_co_at, JSON.stringify(p && p.body));
    }
  }

  section('9. D23 обектът — 🗑 на свой ред от прясна бланка');
  {
    const h = env(U.store, [SREP('s2')], [LN('n1', 's2'), LN('n2', 's2')], { tab: 'supplier' });
    h.w.renderStockDiff();
    const b = q(h, 'button.sd-line-del[data-lid="n1"]');
    if (ok('бутонът 🗑 е на реда', !!b)) {
      realClick(h.w, b); await settle();
      const r = api(h, 'line_delete_own');
      ok('line_delete_own само с id', r.length === 1 && r[0].id === 'n1' && keysOnly(r[0], ['id']), JSON.stringify(r));
      ok('DELETE на реда — via razliki-api', h.calls.del.length === 1 && /stock_differences\?id=eq\.n1&via=razliki-api$/.test(h.calls.del[0]), h.calls.del.join(' | '));
      ok('toast „Редът е изтрит“', h.colors.some(c => /Редът е изтрит/.test(c[0])));
    }
  }

  section('10. D24 обектът — бланката: редове + бланка (сървърът), после файловете');
  {
    const R = SREP('s3', { photos: [{ url: BKT + 'differences/1_a.jpg', name: 'a' }] });
    const L1 = LN('o1', 's3', { attachments: [{ type: 'image', url: BKT + 'stock-differences/x.jpg', filename: 'x' }] });
    const h = env(U.store, [R], [L1, LN('o2', 's3')], { tab: 'supplier' });
    h.w.renderStockDiff();
    const b = q(h, 'button[onclick*="sdStoreDeleteReport"]');
    if (ok('бутонът „🗑 Изтрий бланката“', !!b)) {
      realClick(h.w, b); await settle();
      realClick(h.w, h.doc.getElementById('sdsd-go')); await settle(20);
      ok('една заявка report_delete_own', api(h, 'report_delete_own').length === 1 && keysOnly(api(h, 'report_delete_own')[0], ['id']));
      const d = h.calls.del;
      ok('ред: редове → бланка (via razliki-api) → 2 файла от Storage', d.length === 4 && /stock_differences\?report_id=eq\.s3&via=razliki-api/.test(d[0]) &&
        /differences_reports\?id=eq\.s3&via=razliki-api/.test(d[1]) && d.slice(2).every(u => u.indexOf('/storage/v1/object/bulletin-files/') >= 0), d.join(' | '));
      ok('зелен toast', h.colors.some(c => /Бланката е изтрита/.test(c[0]) && c[1] === '#16a34a'), JSON.stringify(h.colors));
    }
    const h2 = env(U.store, [R], [L1, LN('o2', 's3')], { tab: 'supplier', fail: { DELETE: { status: 409, body: { message: 'отказ от базата' }, url: /differences_reports/ } } });
    h2.w.renderStockDiff();
    realClick(h2.w, q(h2, 'button[onclick*="sdStoreDeleteReport"]')); await settle();
    realClick(h2.w, h2.doc.getElementById('sdsd-go')); await settle(20);
    ok('паднал втори запис → нищо не е изтрито (нито ред, нито файл)', h2.calls.del.length === 0, h2.calls.del.join(' | '));
    ok('червен toast с причината', red(h2).some(t => /Бланката НЕ е изтрита/.test(t) && /отказ от базата/.test(t)), red(h2).join(' | '));
  }

  section('11. 403 / 409 → червен toast, модалът остава попълнен, нищо не е записано');
  {
    for (const [st, msg] of [[403, 'Нямаш права за това действие'], [409, 'Редът вече е променен — списъкът е опреснен']]) {
      const h = env(U.store, [IREP('i1')], [LN('b1', 'i1', { difference_category: 'excess', warehouse_response: 'send_back' })],
        { razliki: b => b.action === 'line_sent_back' ? { status: st, body: { ok: false, reason: st === 403 ? 'forbidden' : 'conflict', message: msg } } : null });
      h.w.renderStockDiff();
      realClick(h.w, q(h, 'button.sd-sent-back[data-lid="b1"]')); await settle();
      h.doc.getElementById('sdsentback-number').value = '49001';
      realClick(h.w, h.doc.getElementById('sdsentback-save')); await settle();
      ok(st + ': червен toast с причината', red(h).some(t => t.indexOf(msg) >= 0), red(h).join(' | '));
      ok(st + ': модалът е отворен и попълнен', !!h.doc.getElementById('sdsentback-ov') && h.doc.getElementById('sdsentback-number').value === '49001');
      ok(st + ': нищо не е записано', h.calls.patch.length === 0);
    }
    /* Истинският отказ на правилата (емулацията на сървъра): складът натиска
       „ПРИЕТО“ вместо обекта — бутонът му го няма, функцията се вика направо. */
    const h = env(U.wh, [IREP('i1')], [LN('d1', 'i1', { difference_category: 'undelivered', warehouse_response: 'sent' })]);
    h.w.renderStockDiff();
    ok('складът няма бутона „ПРИЕТО“ на обекта', !q(h, 'button[data-lid="d1"][data-as="store"]'));
    h.w.sdConfirmInterstore('d1', 'store'); await settle();
    ok('директно извикване → 403 от сървъра, червен toast, 0 записа', red(h).some(t => /Нямаш права/.test(t)) && h.calls.patch.length === 0, red(h).join(' | '));
  }

  section('12. 401 — изтекла сесия по време на действие');
  {
    const expired = { status: 401, body: { ok: false, reason: 'session_expired', message: 'Сесията е изтекла — влез отново.' } };
    const L = LN('b1', 'i1', { difference_category: 'excess', warehouse_response: 'send_back' });
    const h = env(U.store, [IREP('i1')], [L], { razliki: () => expired });
    h.w.renderStockDiff();
    realClick(h.w, q(h, 'button.sd-sent-back[data-lid="b1"]')); await settle();
    h.doc.getElementById('sdsentback-number').value = '49001';
    realClick(h.w, h.doc.getElementById('sdsentback-save')); await settle();
    ok('прозорецът за вход е отворен', !!h.doc.getElementById('kasa-reauth'));
    realClick(h.w, h.doc.getElementById('kasa-reauth-cancel')); await settle(20);
    ok('отказ: модалът е отворен и попълнен', !!h.doc.getElementById('sdsentback-ov') && h.doc.getElementById('sdsentback-number').value === '49001');
    ok('отказ: червен toast, нищо не е записано', red(h).length === 1 && h.calls.patch.length === 0, red(h).join(' | '));
    let n = 0;
    const h2 = env(U.store, [IREP('i1')], [L], { razliki: () => (++n === 1 ? expired : null) });
    h2.w.kasaReauth = () => Promise.resolve();
    h2.w.renderStockDiff();
    realClick(h2.w, q(h2, 'button.sd-sent-back[data-lid="b1"]')); await settle();
    h2.doc.getElementById('sdsentback-number').value = '49001';
    realClick(h2.w, h2.doc.getElementById('sdsentback-save')); await settle(20);
    const r = api(h2, 'line_sent_back');
    ok('след входа същата заявка е пратена пак', r.length === 2 && JSON.stringify(Object.assign({}, r[0], { session: 0 })) === JSON.stringify(Object.assign({}, r[1], { session: 0 })), JSON.stringify(r));
    ok('и записът е направен, модалът — затворен', linePatches(h2, 'b1').length === 1 && !h2.doc.getElementById('sdsentback-ov'));
  }

  section('13. Нула записа през /rest/v1 по пътищата D4–D11, D23, D24 (обектът)');
  {
    const bad = [];
    ALL.forEach((h, i) => restWrites(h).forEach(c => bad.push(i + ': ' + c.url)));
    ok('във всички ' + ALL.length + ' среди — 0 записа извън razliki-api', bad.length === 0, bad.join(' | '));
    ok('и през razliki-api има записи (проверката не е празна)', ALL.some(h => h.calls.patch.some(c => c.via === 'razliki-api')) && ALL.some(h => h.calls.del.some(u => u.indexOf('via=razliki-api') >= 0)));
    const SD = fs.readFileSync(path.join(ROOT, 'stock-differences.js'), 'utf8');
    const body = name => { const i = SD.indexOf('\nfunction ' + name + '('); if (i < 0) return null; const j = SD.indexOf('\nfunction ', i + 10); return SD.slice(i, j < 0 ? undefined : j); };
    const FN = ['sdSetStoreResponse', 'submitStoreSentBack', 'submitStoreLateReceive', 'sdConfirmInterstore', 'sdMarkTaken',
      'submitWarehouseResponse', 'submitSDStockFixed', 'submitSDToCO', 'sdStoreDeleteLine', 'submitSDStoreDeleteReport'];
    const missing = FN.filter(f => !body(f));
    ok('десетте функции са намерени', missing.length === 0, missing.join(','));
    const leak = FN.filter(f => { const b = body(f) || ''; return /\bsb(Patch|Delete|Post|PostReturn|GetOk|Get)\s*\(|\/rest\/v1\//.test(b); });
    ok('в кода им няма sbPatch / sbDelete / sbPost / sbGet / /rest/v1', leak.length === 0, leak.join(','));
    const viaApi = FN.filter(f => /razlikiApi\('(line_|report_delete_own)/.test(body(f) || ''));
    ok('и десетте викат razlikiApi', viaApi.length === FN.length, FN.filter(f => viaApi.indexOf(f) < 0).join(','));
  }

  ALL.forEach(h => { try { h.close(); } catch (e) {} });
  report();
})().catch(e => { console.error(e); process.exit(1); });
