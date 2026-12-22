/* Разлики Р4 — размените D25–D29 минават САМО през razliki-api
   (сесия razliki-r4, 18.12.2026; план claude/spravochnici-razliki-dizajn.md
   т.1.2 / т.5, одобрен от Тенчо 18.12):
     D25 submitSwapLink / sdMarkSwapLine (swap_link) · D26 sdUnlinkSwap
     (swap_unlink) · D27 submitSwapSent (swap_sent) · D28 sdReceiveSwap
     (swap_receive) · D29 sdCloseSwap (swap_close).

   Истински клик по бутоните на рендера; емулацията на сървъра е в harness-а и
   смята със СЪЩИЯ rules.js като едж функцията (синхронът —
   tests/razliki-rules-sync.test.js, секция 11; функцията —
   supabase/functions/razliki-api/handler-r4.test.ts, Deno; SQL —
   tests/razliki-r4-schema.test.js). Твърденията:
     1.  складът: „🔗 Свържи с …“ → модал → ЕДНА заявка swap_link {id: липсата,
         from: излишъкът, qty, kind, note}; известието — САМО след успеха;
     2.  складът: ✖ Развържи → swap_unlink {id}; 🏁 Приключи → swap_close {id},
         тостът казва остатъка по отговора на сървъра (fates);
     3.  обектът-изпращач: „📄 ПУСНАТО В SAP“ / „🚚 ИЗПРАТЕНО КЪМ …“ → модал →
         swap_sent {id, sap, mode, date, note} (кой / кога — от сървъра);
         обектът-получател: „ПРИЕТО …“ → swap_receive {id};
     4.  друг склад: бутоните ги няма, а директното извикване на D26 / D29 → нула
         заявки (досега пазачът беше само „склад“);
     5.  403 / 400 → червен тост с текста от сървъра, модалът остава попълнен,
         известие няма; 401 (отказ от повторния вход) → модалът остава;
         409 → модалът се затваря и списъкът се опреснява;
     6.  във всички среди — НУЛА записа през /rest/v1 към stock_diff_swaps /
         stock_differences / differences_reports; в кода на шестте функции няма
         sbPatch / sbPost / sbPostReturn / sbDelete / sbGet.

   Мутационна проверка (18–22.12.2026, сесия razliki-r4; всеки мутант — една
   замяна в файла на worktree-а, после файлът е върнат и сверен байт по байт;
   чистата база — exit 0 на шестте: Deno handler-r4, razliki-rules-sync, този
   тест, razliki-r4-schema, sd-swap-link, razliki-razmyana-ostatak; „убит“ =
   exit ≠ 0 на поне един):
     М1  handler D25 без правото (403 от rzSwapLinkCheck)          → Deno
     М2  rules   D25 без „излишък → липса“                          → Deno
     М3  rules   D25 без „над наличното“                            → Deno
     М4  handler D25 сборът към rpc-то = 0                          → Deno
     М5  rules   D25 без „същият обект“                             → Deno
     М6  rules   D26/D29 „моят склад“ = кой да е склад              → синхрон
     М7  браузър D26 пазачът без „моят склад“                       → този тест
     М8  handler D26 без проверката за linked                       → Deno
     М9  rules   D27 страната from ↔ to                             → Deno
     М10 handler D27 условният запис без status = linked            → Deno
     М11 rules   D27 бележката не се дописва                        → Deno
     М12 rules   D27 sent_at при физическа = сега (без обяда)       → Deno
     М13 handler D28 страната „from“ вместо „to“                    → Deno
     М14 rules   D29 остатъкът не сваля отговора на склада          → Deno
     М15 rules   D29 „wait“ пише като „close“                       → Deno
     М16 handler D29 без сверката на реда (expect = {})             → Deno
     М17 handler D29 правото = кой да е склад                       → Deno
     М18 браузър D25 известие ПРЕДИ отговора                        → този тест
     М19 браузър D27 модалът се затваря и при провал                → този тест
     М20 браузър D28 провалът — тих (без тост)                      → този тест
     М21 браузър D29 известие и при провал                          → този тест
     М22 SQL     link без сверката на сбора (p_expect)              → razliki-r4-schema
     М23 SQL     unlink — delete ПРЕДИ swap_id = null               → razliki-r4-schema
     М24 SQL     close без razliki_report_close_if_done             → razliki-r4-schema
     М25 SQL     close без „моят склад“                             → razliki-r4-schema
     М26 SQL     link приема status от тялото                       → razliki-r4-schema
     М27 SQL     EXECUTE и за authenticated                         → razliki-r4-schema
   Първи кръг: 24/27. Оцелели М8, М17 (rpc-то пак отказва — двойна защита,
   тестът не различаваше слоя) и М22 (регексът хващаше 'changed' от клона за
   повторния опит). Затегнати: Deno — при отказ rpc-то не е викано изобщо;
   schema — return веднага след сверката на сбора. Втори кръг: 27/27, оцелели —
   няма. SQL мутантите — само статично (Deno емулира rpc-тата).

   Пускане:  node tests/razliki-r4.test.js .
*/
'use strict';
process.env.TZ = 'Europe/Sofia';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, realClick, btn, btnExact, ticks } = H;

const ROOT = process.argv[2] || path.join(__dirname, '..');
const SD = fs.readFileSync(path.join(ROOT, 'stock-differences.js'), 'utf8');
const WH = 'Логистичен склад Търговище';
const WD = 'Логистичен склад Добрич';
const clone = x => JSON.parse(JSON.stringify(x));
const settle = async () => { for (let i = 0; i < 10; i++) await ticks(); };

const rep = o => Object.assign({ id: 'rep-x', direction: 'interstore', store_name: 'Петрич', counterpart: WH, document_number: '4600',
  doc_date: '2026-12-10', submitted_by: 'Управител', general_comment: '', photos: [], reviewed: false, created_at: '2026-12-10T09:00:00.000Z' }, o);
const line = o => Object.assign({ id: 'l-x', report_id: 'rep-x', store_name: 'Петрич', supplier: null, material_code: '000123', material_name: 'ЩУЦЕР МЕТАЛЕН',
  quantity: 20, quantity_received: 0, quantity_supplier_doc: null, order_number: null, confirmed_date: null, comment: null, resolution_comment: null,
  attachments: [], credit_note_issued: false, difference_category: 'undelivered', unit: 'бр.', status: 'new', type: null, resolved_by: null,
  resolved_at: null, completed_by: null, completed_at: null, store_corrected_at: null, warehouse_response: null, warehouse_comment: null,
  store_response: null, store_response_by: null, store_response_at: null, store_response_comment: null, swap_id: null,
  created_at: '2026-12-10T09:00:00.000Z' }, o);
const swap = o => Object.assign({ id: 'sw-1', from_line_id: 'l-ex', to_line_id: 'l-sh', from_store: 'Гоце Делчев', to_store: 'Петрич',
  warehouse: WH, material_code: '123', material_name: 'ЩУЦЕР МЕТАЛЕН', qty: 20, status: 'linked', kind: 'doc', transport_mode: null,
  sap_doc_num: null, note: 'от склада', created_by: 'Склад Търговище', created_at: '2026-12-12T09:00:00.000Z', sent_by: null, sent_at: null,
  received_by: null, received_at: null, closed_by: null, closed_at: null }, o);

const REP_EX = rep({ id: 'rep-ex', store_name: 'Гоце Делчев' });
const REP_SH = rep({ id: 'rep-sh', store_name: 'Петрич' });
const L_EX = line({ id: 'l-ex', report_id: 'rep-ex', store_name: 'Гоце Делчев', material_code: '123', difference_category: 'excess', quantity: 10, quantity_received: 30 }); // излишък 20
const L_SH = line({ id: 'l-sh', report_id: 'rep-sh', store_name: 'Петрич' });   // липса 20
const L_EX2 = line({ id: 'l-ex2', report_id: 'rep-ex', store_name: 'Гоце Делчев', material_code: '999', material_name: 'ДРУГ' });
const L_SH2 = line({ id: 'l-sh2', report_id: 'rep-sh', store_name: 'Петрич', material_code: '888', material_name: 'ТРЕТИ' });

const U = {
  wh: { id: 'u-wh', email: 'sklad.tg@temax.bg', display_name: 'Склад Търговище', role: 'sklad', store_name: WH, assigned_stores: [] },
  wd: { id: 'u-wd', email: 'sklad.db@temax.bg', display_name: 'Склад Добрич', role: 'sklad', store_name: WD, assigned_stores: [] },
  gd: { id: 'u-gd', email: 'gd@temax.bg', display_name: 'Управител ГД', role: 'manager', store_name: 'Гоце Делчев', assigned_stores: [] },
  pe: { id: 'u-pe', email: 'pe@temax.bg', display_name: 'Управител Петрич', role: 'manager', store_name: 'Петрич', assigned_stores: [] }
};

const ALL = [];
function env(user, o) {
  o = o || {};
  const lines = o.lines || [L_EX, L_SH, L_EX2, L_SH2];
  const reps = o.reports || [REP_EX, REP_SH];
  const swaps = o.swaps || [];
  const h = boot({
    modules: ['transport.js', 'stock-returns.js', 'stock-differences.js'],
    user, confirm: true, fail: o.fail, razliki: o.razliki,
    data: { stock_differences: clone(lines), differences_reports: clone(reps), stock_diff_swaps: clone(swaps), stock_returns: [],
      transport_orders: [], users: [], stores: [{ name: 'Петрич' }, { name: 'Гоце Делчев' }], contacts: [] }
  });
  h.colors = [];
  const t0 = h.w.toast;
  h.w.toast = (msg, c) => { h.colors.push([String(msg), c]); t0(msg, c); };
  h.w.sdData = clone(lines); h.w.diffReports = clone(reps); h.w.sdSwaps = clone(swaps);
  h.w.transportOrders = [];
  h.w.sdFilter = 'pending'; h.w.sdTypeFilter = 'all'; h.w.sdStoreFilter = ''; h.w.sdSearch = ''; h.w.sdDirTab = 'interstore';
  h.w.invalidateStoreCaches(); h.w.invalidateSuppliersCache();
  h.pushes = [];
  h.w.pushInterstoreDiff = (t, title, msg) => { h.pushes.push([t, title, msg]); return Promise.resolve({ ok: true }); };
  h.loads = 0;
  h.w.loadStockDiff = () => { h.loads++; };   /* без презареждане — проверяваме записа */
  h.seq = [];
  const orig = h.w.fetch;
  h.w.fetch = (url, init) => { h.seq.push(((init && init.method) || 'GET').toUpperCase() + ' ' + url); return orig(url, init); };
  ALL.push(h);
  return h;
}
const red = h => h.colors.filter(c => c[1] === '#dc2626').map(c => c[0]);
const green = h => h.colors.filter(c => c[1] !== '#dc2626').map(c => c[0]);
const api = (h, a) => h.calls.razliki.filter(b => !a || b.action === a);
const restWrites = h => h.seq.filter(s => /^(POST|PATCH|DELETE) .*\/rest\/v1\/(stock_diff_swaps|stock_differences|differences_reports)/.test(s));
const rowOf = (h, lineId) => {
  const card = h.doc.getElementById(lineId === 'l-ex' ? 'diff-rep-rep-ex' : 'diff-rep-rep-sh');
  return card ? Array.prototype.find.call(card.querySelectorAll('tr'), tr => tr.textContent.indexOf('ЩУЦЕР') >= 0) || null : null;
};
const cell = tr => tr && tr.cells[tr.cells.length - 1];
const ERR = (st, msg, reason) => () => ({ status: st, body: { ok: false, reason: reason || (st === 403 ? 'forbidden' : st === 409 ? 'conflict' : 'bad_request'), message: msg } });

(async () => {
  section('1. D25 „🔗 Свържи“ — модал → една заявка swap_link; известие след успеха');
  {
    const h = env(U.wh);
    h.w.renderStockDiff();
    const b = btn(rowOf(h, 'l-sh'), 'Свържи');
    if (ok('складът вижда „🔗 Свържи с …“', !!b)) {
      realClick(h.w, b);
      h.doc.getElementById('sdswap-qty').value = '15';
      h.doc.getElementById('sdswap-note').value = 'с буса';
      h.doc.querySelector('#sdswap-ov input[value="physical"]').checked = true;
      realClick(h.w, btnExact(h.doc.getElementById('sdswap-ov'), '🔗 Свържи'));
      await settle();
      const a = api(h, 'swap_link');
      ok('една заявка swap_link {id: l-sh, from: l-ex, qty 15, kind physical, note}', a.length === 1 &&
        JSON.stringify([a[0].id, a[0].from, a[0].qty, a[0].kind, a[0].note]) === JSON.stringify(['l-sh', 'l-ex', 15, 'physical', 'с буса']), JSON.stringify(a));
      ok('нула записа през /rest/v1', restWrites(h).length === 0, JSON.stringify(restWrites(h)));
      ok('емулацията: размяната (тялото по rules.js) + swap_id', h.calls.post.filter(p => /stock_diff_swaps/.test(p.url)).length === 1 &&
        h.calls.post[0].body.warehouse === WH && h.calls.post[0].body.created_by === 'Склад Търговище', JSON.stringify(h.calls.post));
      ok('модалът е затворен, тост за успех', !h.doc.getElementById('sdswap-ov') && green(h).indexOf('🔗 Размяната е свързана') >= 0, JSON.stringify(h.colors));
      ok('известие до двата обекта — след записа', h.pushes.length === 2 && h.pushes.every(p => /размяна Гоце Делчев → Петрич/.test(p[1])), JSON.stringify(h.pushes));
      ok('локално: размяната е в sdSwaps, swap_id на липсата', h.w.sdSwaps.length === 1 && h.w.sdData.find(l => l.id === 'l-sh').swap_id === h.w.sdSwaps[0].id);
      ok('списъкът се опреснява', h.loads === 1);
    }
  }
  {
    /* 403 от сървъра → червен тост с текста, модалът остава попълнен, без известие. */
    const h = env(U.wh, { razliki: ERR(403, 'Нямаш права за това действие') });
    h.w.renderStockDiff();
    realClick(h.w, btn(rowOf(h, 'l-sh'), 'Свържи'));
    h.doc.getElementById('sdswap-qty').value = '7';
    realClick(h.w, btnExact(h.doc.getElementById('sdswap-ov'), '🔗 Свържи'));
    await settle();
    ok('403 → червен тост „Размяната НЕ е записана: Нямаш права…“', red(h).indexOf('Размяната НЕ е записана: Нямаш права за това действие') >= 0, JSON.stringify(h.colors));
    ok('403 → модалът остава попълнен', !!h.doc.getElementById('sdswap-ov') && h.doc.getElementById('sdswap-qty').value === '7');
    ok('403 → без известие, без локална размяна, без презареждане', h.pushes.length === 0 && h.w.sdSwaps.length === 0 && h.loads === 0);
  }
  {
    /* 401 и отказ от повторния вход → модалът остава. */
    let reauth = 0;
    const h = env(U.wh, { razliki: ERR(401, 'Сесията е изтекла — влез отново.', 'session_expired') });
    h.w.kasaReauth = () => { reauth++; return Promise.reject(new Error('Сесията е изтекла.')); };
    h.w.renderStockDiff();
    realClick(h.w, btn(rowOf(h, 'l-sh'), 'Свържи'));
    h.doc.getElementById('sdswap-qty').value = '9';
    realClick(h.w, btnExact(h.doc.getElementById('sdswap-ov'), '🔗 Свържи'));
    await settle();
    ok('401 → прозорецът за вход', reauth === 1);
    ok('401 → модалът остава попълнен, червен тост', !!h.doc.getElementById('sdswap-ov') && h.doc.getElementById('sdswap-qty').value === '9' && red(h).length === 1, JSON.stringify(h.colors));
    ok('401 → без известие', h.pushes.length === 0);
  }
  {
    /* 409 → модалът се затваря, списъкът се опреснява. */
    const h = env(U.wh, { razliki: ERR(409, 'Редът вече е променен — списъкът е опреснен') });
    h.w.renderStockDiff();
    realClick(h.w, btn(rowOf(h, 'l-sh'), 'Свържи'));
    realClick(h.w, btnExact(h.doc.getElementById('sdswap-ov'), '🔗 Свържи'));
    await settle();
    ok('409 → червен тост, модалът затворен, опресняване', red(h).length === 1 && !h.doc.getElementById('sdswap-ov') && h.loads === 1, JSON.stringify(h.colors));
    ok('409 → без известие', h.pushes.length === 0);
  }
  {
    /* Проверките преди заявката остават (същият текст) — нула заявки. */
    const h = env(U.wh);
    h.w.renderStockDiff();
    realClick(h.w, btn(rowOf(h, 'l-sh'), 'Свържи'));
    h.doc.getElementById('sdswap-qty').value = '21';
    realClick(h.w, btnExact(h.doc.getElementById('sdswap-ov'), '🔗 Свържи'));
    await settle();
    ok('над наличното → червен тост, нула заявки', api(h).length === 0 && red(h).some(t => /над наличното за размяна \(20\)/.test(t)), JSON.stringify(h.colors));
  }
  {
    /* Стара размяна без swap_id (⚠): „Свържи“ = повторен опит, без модал, {id, from}. */
    const h = env(U.wh, { swaps: [swap()] });
    h.w.renderStockDiff();
    realClick(h.w, btn(rowOf(h, 'l-sh'), 'Свържи'));
    await settle();
    const a = api(h, 'swap_link');
    ok('повторен опит: без модал, swap_link {id, from} без количество', !h.doc.getElementById('sdswap-ov') && a.length === 1 && a[0].id === 'l-sh' &&
      a[0].from === 'l-ex' && !('qty' in a[0]), JSON.stringify(a));
    ok('повторен опит: само swap_id (без нова размяна), нула през /rest/v1', h.calls.post.length === 0 && h.calls.patch.length === 1 &&
      h.calls.patch[0].body.swap_id === 'sw-1' && restWrites(h).length === 0, JSON.stringify(h.calls.patch));
    ok('повторен опит: без ново известие', h.pushes.length === 0);
  }

  section('2. D26 ✖ Развържи и D29 🏁 Приключи — една заявка; „моят склад“');
  {
    const h = env(U.wh, { lines: [L_EX, line(Object.assign({}, L_SH, { swap_id: 'sw-1' })), L_EX2, L_SH2], swaps: [swap()] });
    h.w.renderStockDiff();
    realClick(h.w, btn(cell(rowOf(h, 'l-sh')), '✖ Развържи'));
    await settle();
    ok('swap_unlink {id: sw-1}, нула през /rest/v1', api(h, 'swap_unlink').length === 1 && api(h, 'swap_unlink')[0].id === 'sw-1' && restWrites(h).length === 0, JSON.stringify(h.calls.razliki));
    ok('локално — размяната я няма, swap_id = null; известие „отменена“', h.w.sdSwaps.length === 0 && h.w.sdData.find(l => l.id === 'l-sh').swap_id === null &&
      h.pushes.length === 2 && /Размяна отменена/.test(h.pushes[0][1]), JSON.stringify(h.pushes));
  }
  {
    const h = env(U.wh, { lines: [L_EX, line(Object.assign({}, L_SH, { swap_id: 'sw-1' })), L_EX2, L_SH2], swaps: [swap()],
      razliki: ERR(409, 'Размяната вече е променена — списъкът е опреснен') });
    h.w.renderStockDiff();
    realClick(h.w, btn(cell(rowOf(h, 'l-sh')), '✖ Развържи'));
    await settle();
    ok('D26 409 → червен тост с причината, размяната остава, без известие', red(h).indexOf('Развързването НЕ мина: Размяната вече е променена — списъкът е опреснен') >= 0 &&
      h.w.sdSwaps.length === 1 && h.pushes.length === 0 && h.loads === 1, JSON.stringify(h.colors));
  }
  {
    const L_SH5 = line(Object.assign({}, L_SH, { quantity: 5, swap_id: 'sw-1' }));   // липса 5, размяна 5 → покрита; излишък 20 → остават 15
    const h = env(U.wh, { lines: [L_EX, L_SH5, L_EX2, L_SH2], swaps: [swap({ qty: 5, status: 'received', sent_at: '2026-12-13T10:00:00Z', received_at: '2026-12-14T10:00:00Z' })] });
    h.w.renderStockDiff();
    realClick(h.w, btn(cell(rowOf(h, 'l-sh')), '🏁 Приключи размяната'));
    await settle();
    ok('swap_close {id: sw-1}, нула през /rest/v1', api(h, 'swap_close').length === 1 && api(h, 'swap_close')[0].id === 'sw-1' && restWrites(h).length === 0, JSON.stringify(h.calls.razliki));
    ok('тостът — по fates от сървъра („остават 15 при Гоце Делчев“)', green(h).indexOf('🏁 Размяната е приключена · остават 15 при Гоце Делчев') >= 0, JSON.stringify(h.colors));
    ok('известие „приключена“ до двата обекта — след успеха', h.pushes.length === 2 && h.pushes.every(p => /Размяна приключена/.test(p[1])), JSON.stringify(h.pushes));
    ok('локално — closed', h.w.sdSwaps[0].status === 'closed' && h.w.sdSwaps[0].closed_by === 'Склад Търговище');
  }
  {
    const h = env(U.wh, { swaps: [swap({ status: 'received' })], razliki: ERR(500, 'Вътрешна грешка.', 'internal') });
    h.w.renderStockDiff();
    realClick(h.w, btn(cell(rowOf(h, 'l-sh')), '🏁 Приключи размяната'));
    await settle();
    ok('D29 провал → „Размяната НЕ е приключена: …“, без известие, размяната — received', red(h).indexOf('Размяната НЕ е приключена: Вътрешна грешка.') >= 0 &&
      h.pushes.length === 0 && h.w.sdSwaps[0].status === 'received', JSON.stringify(h.colors));
  }
  {
    /* Друг склад: бутоните ги няма; директното извикване — нула заявки. */
    const h = env(U.wd, { swaps: [swap(), swap({ id: 'sw-2', status: 'received', to_line_id: 'l-sh2' })] });
    h.w.renderStockDiff();
    ok('Добрич: няма ✖ / 🏁 в документа', !/sdUnlinkSwap\(|sdCloseSwap\(/.test(h.doc.body.innerHTML));
    h.w.sdUnlinkSwap('sw-1'); h.w.sdCloseSwap('sw-2');
    await settle();
    ok('Добрич: директно sdUnlinkSwap / sdCloseSwap → нула заявки, нула confirm', api(h).length === 0 && h.calls.confirm.length === 0, JSON.stringify(h.calls.razliki));
  }

  section('3. D27 изпращачът и D28 получателят — swap_sent / swap_receive');
  {
    const h = env(U.gd, { swaps: [swap()] });
    h.w.renderStockDiff();
    const b = btn(cell(rowOf(h, 'l-ex')), '📄 ПУСНАТО В SAP');
    if (ok('изпращачът вижда „📄 ПУСНАТО В SAP“', !!b)) {
      realClick(h.w, b);
      h.doc.getElementById('sdsent-sap').value = ' 4900333 ';
      h.doc.getElementById('sdsent-note').value = 'пуснато';
      realClick(h.w, btnExact(h.doc.getElementById('sdsent-ov'), '📄 Пуснато в SAP'));
      await settle();
      const a = api(h, 'swap_sent');
      ok('swap_sent {id, sap, mode null, date null, note}', a.length === 1 && JSON.stringify([a[0].id, a[0].sap, a[0].mode, a[0].date, a[0].note]) ===
        JSON.stringify(['sw-1', '4900333', null, null, 'пуснато']), JSON.stringify(a));
      ok('без sent_by / sent_at от браузъра; нула през /rest/v1', !('sent_by' in a[0]) && !('sent_at' in a[0]) && restWrites(h).length === 0);
      const body = h.calls.patch[0] && h.calls.patch[0].body;
      ok('емулацията: тялото по rules.js (дописана бележка, без transport_mode)', !!body && body.note === 'от склада · пуснато' && !('transport_mode' in body) && body.sent_by === 'Управител ГД', JSON.stringify(body));
      ok('известие до получателя и склада — с документа', h.pushes.length === 2 && h.pushes.every(p => /док\. 4900333/.test(p[2])), JSON.stringify(h.pushes));
      ok('модалът е затворен, тост', !h.doc.getElementById('sdsent-ov') && green(h).indexOf('📄 Пуснато в SAP') >= 0);
    }
  }
  {
    const h = env(U.gd, { swaps: [swap({ kind: 'physical' })] });
    h.w.renderStockDiff();
    realClick(h.w, btn(cell(rowOf(h, 'l-ex')), 'ИЗПРАТЕНО КЪМ ПЕТРИЧ'));
    h.doc.getElementById('sdsent-sap').value = '4900';
    realClick(h.w, btnExact(h.doc.getElementById('sdsent-ov'), '🚚 Изпратено'));
    await settle();
    ok('физическа без превоз → червен тост, нула заявки', api(h).length === 0 && red(h).indexOf('Изберете превоз — бус или камион') >= 0);
    h.doc.querySelector('#sdsent-ov input[value="van"]').checked = true;
    h.doc.getElementById('sdsent-date').value = '2026-12-17';
    realClick(h.w, btnExact(h.doc.getElementById('sdsent-ov'), '🚚 Изпратено'));
    await settle();
    const a = api(h, 'swap_sent');
    ok('физическа: swap_sent с mode van и date 2026-12-17', a.length === 1 && a[0].mode === 'van' && a[0].date === '2026-12-17', JSON.stringify(a));
    ok('емулацията: sent_at = обяд по София', h.calls.patch[0] && h.calls.patch[0].body.sent_at === new Date('2026-12-17T12:00:00').toISOString(), JSON.stringify(h.calls.patch));
  }
  {
    const h = env(U.gd, { swaps: [swap()], razliki: ERR(400, 'Въведете SAP номер на документа') });
    h.w.renderStockDiff();
    realClick(h.w, btn(cell(rowOf(h, 'l-ex')), '📄 ПУСНАТО В SAP'));
    h.doc.getElementById('sdsent-sap').value = '1';
    realClick(h.w, btnExact(h.doc.getElementById('sdsent-ov'), '📄 Пуснато в SAP'));
    await settle();
    ok('D27 400 → тост, модалът остава попълнен, без известие', red(h).indexOf('Изпращането НЕ е записано: Въведете SAP номер на документа') >= 0 &&
      !!h.doc.getElementById('sdsent-ov') && h.doc.getElementById('sdsent-sap').value === '1' && h.pushes.length === 0, JSON.stringify(h.colors));
  }
  {
    const h = env(U.pe, { swaps: [swap({ status: 'sent', sent_at: '2026-12-17T10:00:00Z', sap_doc_num: '4900' })] });
    h.w.renderStockDiff();
    const b = btn(cell(rowOf(h, 'l-sh')), '📄 ПРИЕТО В SAP');
    if (ok('получателят вижда „📄 ПРИЕТО В SAP“', !!b)) {
      realClick(h.w, b);
      await settle();
      ok('swap_receive {id} — само id', api(h, 'swap_receive').length === 1 && JSON.stringify(Object.keys(api(h, 'swap_receive')[0]).sort()) === JSON.stringify(['action', 'id', 'session']), JSON.stringify(api(h)));
      ok('нула през /rest/v1; received_by — от сървъра', restWrites(h).length === 0 && h.w.sdSwaps[0].received_by === 'Управител Петрич');
      ok('известие „прието“ до изпращача и склада', h.pushes.length === 2 && h.pushes.every(p => /прието в Петрич/.test(p[1])), JSON.stringify(h.pushes));
    }
  }
  {
    const h = env(U.pe, { swaps: [swap({ status: 'sent', sent_at: '2026-12-17T10:00:00Z' })], razliki: ERR(403, 'Нямаш права за това действие') });
    h.w.renderStockDiff();
    realClick(h.w, btn(cell(rowOf(h, 'l-sh')), '📄 ПРИЕТО В SAP'));
    await settle();
    ok('D28 403 → тост с причината, без известие, статусът — sent', red(h).indexOf('Приемането НЕ е записано: Нямаш права за това действие') >= 0 &&
      h.pushes.length === 0 && h.w.sdSwaps[0].status === 'sent', JSON.stringify(h.colors));
  }

  section('4. Кодът — нула директни записи по размените');
  {
    const body = name => { const i = SD.indexOf('function ' + name + '('); const j = SD.indexOf('\nfunction ', i + 10); return i < 0 ? '' : SD.slice(i, j); };
    ['submitSwapLink', 'sdMarkSwapLine', 'sdUnlinkSwap', 'sdCloseSwap', 'submitSwapSent', 'sdReceiveSwap'].forEach(n => {
      const b = body(n);
      ok(n + ': има тяло и вика razlikiApi, без sbPatch / sbPost / sbPostReturn / sbDelete / sbGet', !!b && /razlikiApi\('swap_/.test(b) &&
        !/\bsb(Patch|Post|PostReturn|Delete|Get|GetOk)\(/.test(b));
    });
    ok('stock-differences.js: нито един запис към stock_diff_swaps с публичния ключ', !/sb(Patch|Post|PostReturn|Delete)\('stock_diff_swaps'/.test(SD));
    ok('пазачите на D26 / D29 — „моят склад“ (s.warehouse === currentUser.store_name)',
      /function sdUnlinkSwap\(swapId\)\{[\s\S]*?s\.warehouse!==currentUser\.store_name\) return;/.test(SD) &&
      /function sdCloseSwap\(swapId\)\{[\s\S]*?s\.warehouse!==currentUser\.store_name\) return;/.test(SD));
  }

  section('5. Във всички среди — нула записа през /rest/v1');
  ok('нито една от ' + ALL.length + ' среди не пише в stock_diff_swaps / stock_differences / differences_reports през /rest/v1',
    ALL.every(h => restWrites(h).length === 0), JSON.stringify(ALL.map(restWrites).filter(x => x.length)));

  ALL.forEach(h => { try { h.close(); } catch (e) { /* затворен */ } });
  report();
})();
