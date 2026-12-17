/* Разлики между обекти, МО1в — „⚠️ Разлика“ на ПРЕХВЪРЛЕН товар в Трансфери
   (сесия razliki-mo1v-prehvarlen, 17.12.2026;
   claude/open/closed/17-12-razliki-mo1v-prehvarlen-tovar.md).

   Решение на Тенчо (17.12): при прехвърлен товар (transfer_cargo.prev_cargo_id)
   за разликата отговаря обектът, откъдето е ТРЪГНАЛ товарът — първото звено на
   веригата, не обектът, където е прехвърлен.

   Интеграционен: transport.js + bulletin.js + stock-returns.js +
   stock-differences.js + transfers.js в реда от index.html (harness).
   Истински клик по „⚠️ Разлика“ в картата и по „✅ Подай бланка“. razliki-api
   е емулиран със СЪЩИЯ supabase/functions/razliki-api/rules.js и със същия
   цикъл като bsCargoOrigin в handler.ts (rzBsChainNext → първото звено →
   rzBsTransferCheck) — тоест заявката от бутона минава сървърната сверка.

   Веригата (Кърджали е получателят, в ключа):
     ca1  Враца-0005 (Враца → Раднево), за Кърджали, през Раднево   — първо звено
     cb   Раднево-0020 (Раднево → Габрово), prev ca1, през Габрово   — средно звено
     cc   Габрово-0030 (Габрово → Кърджали), prev cb                 — последно
   плюс верига от 1 прехвърляне: c0 (Габрово, през Раднево) → c6 (Раднево).
   Твърденията:
     1. прехвърлен товар при получателя — <button> „⚠️ Разлика“ (cc и c6);
        старият текст „Прехвърлен товар — …“ го няма;
     2. tfDiffMode: изпращачът е първото звено — Враца за cc (не Габрово /
        Раднево), Габрово за c6 (не Раднево);
     3. звено с точка на прехвърляне (ca1, cb, c0) — без бутон;
     4. кликът → формата с изпращач Враца; подаването — ЕДНА заявка с
        transfer_id / transfer_cargo_id на ПОСЛЕДНИЯ товар (tc / cc),
        сървърът я приема; знакът „Има разлика“ — на cc, не на ca1 / cb;
        датата на документа — тръгването на ПЪРВОТО звено (ta, 08.12; при c6 —
        t0, 10.12), не на последния превоз (решение на Тенчо 17.12);
     5. изпращач сменен на прехвърлящия (Габрово) → сървърът отказва, нищо
        не е записано;
     6. верига по-дълга от 10 прехвърляния / кръг → без бутон (там сървърът
        дава 409; tfDiffOrigin = rzBsChainNext);
     7. роля / не тръгнал / извън ключа — както при обикновения товар (без бутон).

   Мутационна проверка (17.12.2026, сесия razliki-mo1v-prehvarlen; всеки
   мутант — един низ, сменен в worktree-а, после файлът е върнат от копие и
   сверен с cmp; чистият код — exit 0 за този тест, razliki-mo1v.test.js,
   razliki-rules-sync.test.js и Deno handler-mo1v.test.ts):
     S1 rules: прехвърленият — прекият изпращач    → Deno 5 ❌, този exit 1 ❌3
     S2 rules: без проверката за кръг               → Deno 1 ❌
     S3 rules: без тавана (10)                      → Deno 1 ❌, sync exit 1 ❌1
     S4 handler: липсващо звено = край на веригата   → Deno 1 ❌
     S5 rules: без „първото звено е обект“          → Deno 1 ❌
     S6 handler: изпращач от последното звено        → Deno 5 ❌
     B1 tfDiffMode: прехвърленият — прекият изпращач → този exit 1 ❌9, mo1v ❌2
     B2 tfDiffOrigin: без тавана                     → този ❌1, sync ❌1
     B3 tfDiffOrigin: предишното звено, не първото   → този ❌3, sync ❌1
     B4 tfDiffMode: бутон и на звено с точка         → този ❌3, mo1v ❌1
     B5 tfDiffOrigin: без превоза — пак изпращач     → sync ❌1
     B6 tfOpenDiff: датата от последния превоз       → този exit 1 ❌2
   Оцелели: няма (12 / 12). Този тест сам не хваща S2, S4, S5, S6, B5 — тях
   хващат Deno handler-mo1v.test.ts и razliki-rules-sync.test.js.

   Пускане:  node tests/razliki-mo1v-reship.test.js .
*/
'use strict';
process.env.TZ = 'Europe/Sofia';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, realClick, btn, ticks } = H;

const ROOT = process.argv[2] || path.join(__dirname, '..');
const RAW = fs.readFileSync(path.join(ROOT, 'supabase/functions/razliki-api/rules.js'), 'utf8');
const R = (() => {
  const sb = {};
  const names = RAW.match(/^export\s*\{([\s\S]*?)\}/m)[1].split(',').map(s => s.trim()).filter(Boolean);
  vm.runInNewContext(RAW.replace(/^export\s*\{[\s\S]*?\};?\s*$/m, '') + '\nthis.R={' + names.map(n => n + ':' + n).join(',') + '};', sb);
  return sb.R;
})();

const KEY = 'Търговище,Сливен,Кърджали';
const STORES = ['Враца', 'Габрово', 'Кърджали', 'Раднево', 'Търговище', 'Логистичен склад Добрич', 'Централен офис'];
const U = {
  kMgr: { id: 'u-k', email: 'k@x', display_name: 'Упр Кърджали', role: 'manager', store_name: 'Кърджали', assigned_stores: [] },
  kSkl: { id: 'u-ks', email: 'ks@x', display_name: 'Склад Кърджали', role: 'sklad', store_name: 'Кърджали', assigned_stores: [] },
  gab: { id: 'u-g', email: 'g@x', display_name: 'Упр Габрово', role: 'manager', store_name: 'Габрово', assigned_stores: [] },
  adm: { id: 'u-a', email: 'a@x', display_name: 'Админ', role: 'admin', store_name: 'Централен офис', assigned_stores: [] }
};
const TR = (id, num, from, end, day, o) => Object.assign({ id, transfer_num: num, from_store: from, mode: 'bus', depart_date: day, depart_time: '08:00',
  stops: [], end_store: end, departed_at: day + 'T06:30:00Z', created_at: day + 'T06:00:00Z' }, o || {});
const CG = (id, tid, pos, rec, o) => Object.assign({ id, transfer_id: tid, position: pos, kind: 'pallet', qty: 1, recipient_store: rec, transfer_points: [],
  note: null, goods_doc: null, claim_numbers: [], client_order_ids: [], transport_order_ids: [], loaded_at_store: null, prev_cargo_id: null }, o || {});
const TRANSFERS = [
  TR('ta', 'Враца-0005', 'Враца', 'Раднево', '2026-12-08'),
  TR('tb', 'Раднево-0020', 'Раднево', 'Габрово', '2026-12-10'),
  TR('tc', 'Габрово-0030', 'Габрово', 'Кърджали', '2026-12-15'),
  TR('t0', 'Габрово-0001', 'Габрово', 'Раднево', '2026-12-10'),
  TR('t4', 'Раднево-0015', 'Раднево', 'Кърджали', '2026-12-14'),
  TR('tp', 'Габрово-0040', 'Габрово', 'Кърджали', '2026-12-16', { departed_at: null })   /* не е тръгнал */
];
const CARGO = [
  CG('ca1', 'ta', 1, 'Кърджали', { transfer_points: ['Раднево'] }),
  CG('cb', 'tb', 1, 'Кърджали', { transfer_points: ['Габрово'], prev_cargo_id: 'ca1' }),
  CG('cc', 'tc', 1, 'Кърджали', { prev_cargo_id: 'cb', goods_doc: '80555111' }),
  CG('c0', 't0', 1, 'Кърджали', { transfer_points: ['Раднево'] }),
  CG('c6', 't4', 1, 'Кърджали', { prev_cargo_id: 'c0' }),
  CG('cpx', 't0', 2, 'Кърджали', { transfer_points: ['Раднево'] }),
  CG('cp', 'tp', 1, 'Кърджали', { prev_cargo_id: 'cpx' })
];
const EVENTS = [
  { id: 'e1', cargo_id: 'ca1', transfer_id: 'ta', event: 'unloaded', store_name: 'Раднево', unit: null, created_at: '2026-12-09T10:00:00Z' },
  { id: 'e2', cargo_id: 'cb', transfer_id: 'tb', event: 'unloaded', store_name: 'Габрово', unit: null, created_at: '2026-12-11T10:00:00Z' },
  { id: 'e3', cargo_id: 'c0', transfer_id: 't0', event: 'unloaded', store_name: 'Раднево', unit: null, created_at: '2026-12-11T10:00:00Z' },
  { id: 'e4', cargo_id: 'cpx', transfer_id: 't0', event: 'unloaded', store_name: 'Раднево', unit: null, created_at: '2026-12-11T10:00:00Z' }
];
const clone = x => JSON.parse(JSON.stringify(x));
const settle = async n => { for (let i = 0; i < (n || 16); i++) await ticks(); };

/* razliki-api: rzBsSubmitCheck + (bsCargoOrigin) + rzBsTransferCheck. */
function api(h) {
  return b => {
    const u = Object.assign({ active: true }, h.w.currentUser);
    const deny = (st, msg) => ({ status: st, body: { ok: false, reason: st === 403 ? 'forbidden' : st === 409 ? 'conflict' : 'bad_request', message: msg } });
    if (b.action !== 'report_submit') return deny(400, 'Непознато действие.');
    const r = b.report || {};
    if (r.direction !== 'between_stores') { h.submitted.push(clone(b)); return { status: 200, body: { ok: true, report: Object.assign({ id: 'new-other' }, r), lines: 1 } }; }
    const d = R.rzBsSubmitCheck(u, r.store_name, r.counterpart, KEY, STORES);
    if (d) return deny(d.status, d.msg);
    const cargo = r.transfer_cargo_id ? CARGO.find(c => c.id === r.transfer_cargo_id) || null : null;
    const tr = cargo ? TRANSFERS.find(t => t.id === cargo.transfer_id) || null : null;
    let origin = null;
    if (cargo && cargo.prev_cargo_id) {
      const chain = [cargo];
      for (;;) {
        const st = R.rzBsChainNext(chain);
        if (st.error) { origin = st; break; }
        if (!st.next) break;
        const pc = CARGO.find(c => c.id === st.next);
        if (!pc) { origin = { error: { status: 409, msg: R.RZ_BS_CHAIN_MISSING } }; break; }
        chain.push(pc);
      }
      if (!origin) {
        const f = chain[chain.length - 1], ft = TRANSFERS.find(t => t.id === f.transfer_id);
        origin = ft ? { cargo: f, transfer: ft } : { error: { status: 409, msg: R.RZ_BS_CHAIN_MISSING } };
      }
    }
    const link = R.rzBsTransferCheck(r.store_name, r.counterpart, r.transfer_id || null, r.transfer_cargo_id || null, cargo, tr, origin, STORES);
    if (link.error) return deny(link.error.status, link.error.msg);
    h.submitted.push(clone(b));
    return { status: 200, body: { ok: true, report: Object.assign({ id: 'new-rep', created_at: '2026-12-17T09:00:00Z' }, r, link), lines: (b.lines || []).length } };
  };
}

function env(user, o) {
  o = o || {};
  let h;
  h = boot({
    modules: ['transport.js', 'bulletin.js', 'stock-returns.js', 'stock-differences.js', 'transfers.js'],
    user: Object.assign({ is_regional: false, notify_groups: [] }, user),
    confirm: true,
    razliki: b => api(h)(b),
    data: {
      users: STORES.map(s => ({ store_name: s })), stores: STORES.map(n => ({ name: n })),
      transfers: clone(o.transfers || TRANSFERS), transfer_cargo: clone(o.cargo || CARGO), transfer_cargo_events: clone(EVENTS),
      differences_reports: [], stock_differences: [],
      client_orders: [], transport_orders: [], stock_returns: [], stock_diff_swaps: [], storno_notes: [], storno_note_replies: [], loading_lists: [], loading_list_items: [], contacts: [], suppliers: [], product_catalog: [],
      app_settings: o.noKey ? [] : [{ key: 'between_stores_stores', value: KEY }]
    }
  });
  h.submitted = []; h.colors = [];
  const t0 = h.w.toast;
  h.w.toast = (msg, c) => { h.colors.push([String(msg), c]); t0(msg, c); };
  h.w.pushToPeople = () => Promise.resolve({ ok: true });
  h.w.sendEmail = () => Promise.resolve({ ok: true });
  return h;
}
const card = (h, cid) => h.doc.querySelector('.trf-card-cargo[data-c="' + cid + '"]');
/* „Няма бутон“ — гледаме САМО <button>. */
const diffBtn = (h, cid) => { const c = card(h, cid); return c ? Array.from(c.querySelectorAll('button')).find(b => /Разлика/.test(b.textContent)) || null : null; };
const red = h => h.colors.filter(c => c[1] === '#dc2626').map(c => c[0]);
const modeOf = (h, tid, cid) => h.w.tfDiffMode(h.w.tfFindTransfer(tid), (h.w.tfCargoByTransfer[tid] || []).find(c => c.id === cid), h.w.tfEventsOf(tid));
async function openCard(h, tid) {
  h.w.showModule('transfers'); await settle(24);
  h.w.openTransferCard(tid); await settle(8);
}
async function reopen(h, tid) { h.w.closeTransferCard(); h.w.openTransferCard(tid); await settle(8); }
async function fillAndSubmit(h) {
  const row = h.doc.querySelector('#diff-items .diff-item-row');
  row.querySelector('.di-sap').value = '1000123';
  row.querySelector('.di-name').value = 'Душ система';
  row.querySelector('.di-qty').value = '3';
  row.querySelector('.di-qty-real').value = '1';
  row.querySelector('.di-cat').value = 'undelivered';
  realClick(h.w, btn(h.doc.getElementById('diff-submit-ov'), '✅ Подай бланка')); await settle(24);
}

(async () => {
  section('1–3. Прехвърлен товар при получателя — бутон; изпращачът е първото звено; звената с точка — без бутон');
  {
    const h = env(U.kMgr);
    await openCard(h, 'tc');
    const cc = card(h, 'cc');
    ok('cc (2 прехвърляния) — има <button> „⚠️ Разлика“', !!cc && !!diffBtn(h, 'cc'));
    ok('…без стария текст „Прехвърлен товар — …“', !!cc && !cc.querySelector('.trf-diff-reship') && !/Прехвърлен товар —/.test(cc.textContent));
    ok('tfDiffMode(cc) — изпращач Враца (първото звено), не Габрово / Раднево', (modeOf(h, 'tc', 'cc') || {}).sender === 'Враца', JSON.stringify(modeOf(h, 'tc', 'cc')));
    await reopen(h, 't4');
    ok('c6 (1 прехвърляне) — има бутон, изпращач Габрово (не Раднево)', !!diffBtn(h, 'c6') && (modeOf(h, 't4', 'c6') || {}).sender === 'Габрово');
    await reopen(h, 'tb');
    ok('cb (средно звено, през Габрово) — без бутон', !!card(h, 'cb') && !diffBtn(h, 'cb'));
    await reopen(h, 'ta');
    ok('ca1 (първо звено, през Раднево) — без бутон', !!card(h, 'ca1') && !diffBtn(h, 'ca1'));
    await reopen(h, 't0');
    ok('c0 (през Раднево) — без бутон', !!card(h, 'c0') && !diffBtn(h, 'c0'));
    await reopen(h, 'tp');
    ok('прехвърлен, но транспортът не е тръгнал (cp) — без бутон', !!card(h, 'cp') && !diffBtn(h, 'cp'));
    h.close();
  }
  {
    const h = env(U.kSkl);
    await openCard(h, 'tc');
    ok('sklad на Кърджали — също има бутона на cc', !!diffBtn(h, 'cc'));
    h.close();
  }
  for (const [name, u, o] of [['Габрово (прехвърлящият, не получател)', U.gab], ['офис (admin)', U.adm], ['ключът липсва', U.kMgr, { noKey: true }]]) {
    const h = env(u, o);
    await openCard(h, 'tc');
    ok(name + ' — картата е, бутон няма', !!card(h, 'cc') && !diffBtn(h, 'cc'));
    h.close();
  }

  section('4. Кликът → формата с изпращач Враца; заявката — товарът, който обектът е получил');
  {
    const h = env(U.kMgr);
    await openCard(h, 'tc');
    realClick(h.w, diffBtn(h, 'cc')); await settle(24);
    ok('формата е отворена', !!h.doc.getElementById('diff-submit-ov'));
    const cp = h.doc.getElementById('diff-counterpart');
    ok('посока between_stores, изпращач Враца', h.doc.getElementById('diff-direction').value === 'between_stores' && !!cp && cp.value === 'Враца', cp && cp.value);
    ok('документ = goods_doc на последния товар (80555111)', h.doc.getElementById('diff-docnum').value === '80555111');
    const dd = h.doc.getElementById('diff-docdate').value;
    ok('дата = тръгването на ПЪРВОТО звено (Враца-0005, 2026-12-08), не на последния превоз (2026-12-15)', dd === '2026-12-08', dd);
    const line = h.doc.getElementById('diff-bs-transfer');
    ok('редът „От Трансфери: Габрово-0030 · #1 …“', !!line && /От Трансфери: Габрово-0030 · #1/.test(line.textContent), line && line.textContent);
    await fillAndSubmit(h);
    const s = h.calls.razliki.filter(b => b.action === 'report_submit');
    ok('една заявка report_submit', s.length === 1, s.length);
    ok('…с transfer_id tc и transfer_cargo_id cc (последния), изпращач Враца', !!s[0] && s[0].report.transfer_id === 'tc' && s[0].report.transfer_cargo_id === 'cc' &&
      s[0].report.counterpart === 'Враца' && s[0].report.store_name === 'Кърджали', JSON.stringify(s[0] && s[0].report));
    ok('сървърната сверка по веригата минава — бланката е приета', h.submitted.length === 1 && !h.doc.getElementById('diff-submit-ov'), JSON.stringify(red(h)));
    ok('знакът „Има разлика“ — на cc', !!card(h, 'cc') && !!card(h, 'cc').querySelector('.trf-diff-mark'));
    h.close();
  }
  {
    const h = env(U.kMgr);
    await openCard(h, 't4');
    realClick(h.w, diffBtn(h, 'c6')); await settle(24);
    const dd = h.doc.getElementById('diff-docdate') && h.doc.getElementById('diff-docdate').value;
    ok('c6: изпращач Габрово, дата = тръгването на първото звено (Габрово-0001, 2026-12-10), не 2026-12-14',
      h.doc.getElementById('diff-counterpart').value === 'Габрово' && dd === '2026-12-10', dd);
    h.close();
  }
  {
    const h = env(U.kMgr);
    await openCard(h, 'tc');
    realClick(h.w, diffBtn(h, 'cc')); await settle(24);
    h.doc.getElementById('diff-counterpart').value = 'Габрово';
    await fillAndSubmit(h);
    ok('изпращач сменен на прехвърлящия (Габрово) → сървърът отказва, нищо не е записано', h.submitted.length === 0 &&
      red(h).some(m => /Прехвърленият товар е тръгнал от Враца — изпращачът е Враца, не Габрово/.test(m)), JSON.stringify(red(h)));
    h.close();
  }

  section('5. Верига над тавана / кръг — без бутон (сървърът дава 409)');
  {
    /* 11 прехвърляния: d0 → d1 → … → d11 (последният тръгнал към Кърджали). */
    const tr = clone(TRANSFERS).concat([TR('td0', 'Враца-0100', 'Враца', 'Раднево', '2026-11-01'), TR('tdx', 'Раднево-0100', 'Раднево', 'Кърджали', '2026-12-15')]);
    const build = n => {
      const cg = [CG('d0', 'td0', 1, 'Кърджали', { transfer_points: ['Раднево'] })];
      for (let k = 1; k <= n; k++) cg.push(CG('d' + k, 'tdx', k, 'Кърджали', { prev_cargo_id: 'd' + (k - 1), transfer_points: k < n ? ['Раднево'] : [] }));
      return clone(CARGO).concat(cg);
    };
    let h = env(U.kMgr, { transfers: tr, cargo: build(10) });
    await openCard(h, 'tdx');
    ok('10 прехвърляния — бутон, изпращач Враца', !!diffBtn(h, 'd10') && (modeOf(h, 'tdx', 'd10') || {}).sender === 'Враца', JSON.stringify(modeOf(h, 'tdx', 'd10')));
    ok('= сървърът: rzBsChainNext приема 10', R.rzBsChainNext(build(10).filter(c => /^d/.test(c.id)).reverse().slice(0, 11)).done === true);
    h.close();
    h = env(U.kMgr, { transfers: tr, cargo: build(11) });
    await openCard(h, 'tdx');
    ok('11 прехвърляния — без бутон', !!card(h, 'd11') && !diffBtn(h, 'd11'));
    h.close();
  }
  {
    const cyc = clone(CARGO).concat([CG('y1', 't4', 2, 'Кърджали', { prev_cargo_id: 'y2' }), CG('y2', 't0', 3, 'Раднево', { prev_cargo_id: 'y1' })]);
    const h = env(U.kMgr, { cargo: cyc });
    await openCard(h, 't4');
    ok('кръг (y1 ↔ y2) — картата е, бутон няма', !!card(h, 'y1') && !diffBtn(h, 'y1'));
    h.close();
  }

  report();
})();

