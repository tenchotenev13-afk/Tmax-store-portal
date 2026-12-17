/* Разлики между обекти, МО1в — „⚠️ Разлика“ на товар в Трансфери (сесия
   razliki-mo1v, 17.12.2026; claude/razliki-mezhdu-obekti-dizajn.md т.10;
   решение на Тенчо 17.12 за прехвърления товар).

   Интеграционен: transport.js + bulletin.js + stock-returns.js +
   stock-differences.js + transfers.js, заредени в реда от
   index.html (harness). Истински клик по бутона в картата на трансфера и по
   „✅ Подай бланка“ във формата. razliki-api е емулиран със СЪЩИЯ
   supabase/functions/razliki-api/rules.js (rzBsSubmitCheck + rzBsTransferCheck),
   както handler.ts — тоест заявката от бутона минава сървърната сверка на
   изпращача по товара.
   Твърденията:
     1. бутон ИМА: manager / info на получателя в ключа (Кърджали), изпращач
        обект; дотоварен в Раднево → изпращач Раднево;
     2. бутон НЯМА (само <button>): получател извън ключа (Габрово); изпращач
        склад; чужд обект (изпращачът Враца); офис (admin); регионален с
        обекта в обхвата; транспорт, който не е тръгнал; звено с точка на
        прехвърляне. Прехвърленият товар (c6) — от 17.12 (сесия
        razliki-mo1v-prehvarlen) ИМА бутон с изпращач първото звено (Габрово,
        не Раднево); подробно — tests/razliki-mo1v-reship.test.js;
     3. кликът отваря формата: посока between_stores, изпращач, документ
        (goods_doc), дата (depart_date), редът „От Трансфери“;
     4. подаването: една заявка report_submit с transfer_id / transfer_cargo_id,
        сървърната сверка минава; смяна на изпращача → отказ от сървъра;
        смяна на посоката → transfer_* не се пращат;
     5. знакът: при бланка за товара — има, без нея — няма; ЕДНО четене на
        differences_reports при зареждане; след подаване — веднага; кликът
        води в Разлики → „Между обекти“ с котва към бланката (линк — само
        за страна по бланката и офиса; обект по маршрута — само текст);
     6. печатът не носи знака (решение т.5).

   Мутационна проверка (17.12.2026, сесия razliki-mo1v; всеки мутант — един
   низ, сменен в transfers.js / stock-differences.js в worktree-а, после
   файлът е върнат от копие и сверен с cmp; чистият код — exit 0, 42/42):
     М1 tfDiffMode без проверката на ключа                    → exit 1, ❌ 2
     М2 без „изпращачът е обект“ (склад получава бутон)        → exit 1, ❌ 1
     М3 прехвърленият товар — бутон вместо текста              → exit 1, ❌ 3
     М4 reportData без transfer_cargo_id                       → exit 1, ❌ 4
     М5 знакът чете по товар (sbGet в tfDiffMarkHtml)          → exit 1, ❌ 2
     М6 ролите без info                                        → exit 1, ❌ 1
     М7 без проверката „тръгнал“                               → exit 1, ❌ 1
     М8 изпращач на прехвърления = прекият (не по веригата)    → exit 1, ❌ 2
     М9 всеки обект, не само получателят                       → exit 1, ❌ 1
     М10 линкът на знака за всеки (не само страна по бланката)  → exit 1, ❌ 1
   Оцелели: няма.
   (М3 и М8 са за стария текст „Прехвърлен товар — …“, махнат на 17.12 в сесия
   razliki-mo1v-prehvarlen — мутациите за прехвърления товар са в хедъра на
   tests/razliki-mo1v-reship.test.js.)

   Пускане:  node tests/razliki-mo1v.test.js .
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
  kInfo: { id: 'u-ki', email: 'ki@x', display_name: 'Инфо Кърджали', role: 'info', store_name: 'Кърджали', assigned_stores: [] },
  gab: { id: 'u-g', email: 'g@x', display_name: 'Упр Габрово', role: 'manager', store_name: 'Габрово', assigned_stores: [] },
  vr: { id: 'u-v', email: 'v@x', display_name: 'Упр Враца', role: 'manager', store_name: 'Враца', assigned_stores: [] },
  adm: { id: 'u-a', email: 'a@x', display_name: 'Админ', role: 'admin', store_name: 'Централен офис', assigned_stores: [] },
  reg: { id: 'u-r', email: 'r@x', display_name: 'Рег Кърджали', role: 'accounting', store_name: 'Централен офис', assigned_stores: ['Кърджали'], is_regional: true }
};
const DEP = '2026-12-15T06:30:00Z';
const TR = (id, num, from, end, o) => Object.assign({ id, transfer_num: num, from_store: from, mode: 'bus', depart_date: '2026-12-15', depart_time: '08:00',
  stops: [], end_store: end, departed_at: DEP, created_at: '2026-12-15T06:00:00Z' }, o || {});
const CG = (id, tid, pos, rec, o) => Object.assign({ id, transfer_id: tid, position: pos, kind: 'pallet', qty: 1, recipient_store: rec, transfer_points: [],
  note: null, goods_doc: null, claim_numbers: [], client_order_ids: [], transport_order_ids: [], loaded_at_store: null, prev_cargo_id: null }, o || {});
const TRANSFERS = [
  TR('t1', 'Враца-0001', 'Враца', 'Кърджали', { stops: ['Раднево', 'Габрово'] }),
  TR('t2', 'Добрич-0001', 'Логистичен склад Добрич', 'Кърджали'),
  TR('t3', 'Враца-0002', 'Враца', 'Кърджали', { departed_at: null }),           /* не е тръгнал */
  TR('t0', 'Габрово-0001', 'Габрово', 'Раднево', { created_at: '2026-12-10T06:00:00Z', depart_date: '2026-12-10' }),
  TR('t4', 'Раднево-0015', 'Раднево', 'Кърджали', { created_at: '2026-12-14T06:00:00Z', depart_date: '2026-12-14' })
];
const CARGO = [
  CG('c1', 't1', 1, 'Кърджали', { goods_doc: '80489569' }),
  CG('c2', 't1', 2, 'Габрово', { kind: 'carton' }),
  CG('c3', 't1', 3, 'Кърджали', { loaded_at_store: 'Раднево', kind: 'bulk' }),
  CG('c4', 't2', 1, 'Кърджали'),
  CG('c5', 't3', 1, 'Кърджали'),
  CG('c0', 't0', 1, 'Кърджали', { transfer_points: ['Раднево'] }),               /* първото звено */
  CG('c6', 't4', 1, 'Кърджали', { prev_cargo_id: 'c0' })                          /* прехвърлен */
];
const EVENTS = [{ id: 'e0', cargo_id: 'c0', transfer_id: 't0', event: 'unloaded', store_name: 'Раднево', unit: null, created_at: '2026-12-11T10:00:00Z' }];
const REP1 = { id: 'rep1', direction: 'between_stores', transfer_cargo_id: 'c1', store_name: 'Кърджали', counterpart: 'Враца', created_at: '2026-12-16T09:00:00Z' };
const LN1 = { id: 'l1', report_id: 'rep1', store_name: 'Кърджали', supplier: 'Враца', material_code: '1000123', material_name: 'Душ система', quantity: 3,
  quantity_received: 1, type: null, status: 'new', difference_category: 'undelivered', created_at: '2026-12-16T09:00:00Z', created_by: 'Упр Кърджали', attachments: [] };
Object.assign(REP1, { document_number: '80489569', doc_date: '2026-12-15', submitted_by: 'Упр Кърджали', reviewed: false, photos: [] });
const clone = x => JSON.parse(JSON.stringify(x));
const settle = async n => { for (let i = 0; i < (n || 16); i++) await ticks(); };

function api(h) {
  return b => {
    const u = Object.assign({ active: true }, h.w.currentUser);
    const deny = (st, msg) => ({ status: st, body: { ok: false, reason: st === 403 ? 'forbidden' : 'bad_request', message: msg } });
    if (b.action !== 'report_submit') return deny(400, 'Непознато действие.');
    const r = b.report || {};
    if (r.direction !== 'between_stores') { h.submitted.push(clone(b)); return { status: 200, body: { ok: true, report: Object.assign({ id: 'new-other' }, r), lines: 1 } }; }
    const d = R.rzBsSubmitCheck(u, r.store_name, r.counterpart, KEY, STORES);
    if (d) return deny(d.status, d.msg);
    const cargo = r.transfer_cargo_id ? CARGO.find(c => c.id === r.transfer_cargo_id) || null : null;
    const tr = cargo ? TRANSFERS.find(t => t.id === cargo.transfer_id) || null : (r.transfer_id ? TRANSFERS.find(t => t.id === r.transfer_id) || null : null);
    /* = bsCargoOrigin в handler.ts — веригата до първото звено (МО1в). */
    let origin = null;
    if (cargo && cargo.prev_cargo_id) {
      const chain = [cargo];
      for (;;) { const st = R.rzBsChainNext(chain); if (st.error) { origin = st; break; } if (!st.next) break;
        const pc = CARGO.find(c => c.id === st.next); if (!pc) { origin = { error: { status: 409, msg: R.RZ_BS_CHAIN_MISSING } }; break; } chain.push(pc); }
      if (!origin) { const f = chain[chain.length - 1]; const ft = TRANSFERS.find(t => t.id === f.transfer_id);
        origin = ft ? { cargo: f, transfer: ft } : { error: { status: 409, msg: R.RZ_BS_CHAIN_MISSING } }; }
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
      transfers: clone(TRANSFERS), transfer_cargo: clone(CARGO), transfer_cargo_events: clone(EVENTS),
      differences_reports: clone(o.reps || []), stock_differences: clone(o.lines || []),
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
const diffGets = h => h.calls.get.filter(u => /\/differences_reports\?/.test(u));
async function openCard(h, tid) {
  h.w.showModule('transfers'); await settle(24);
  h.w.openTransferCard(tid); await settle(8);
}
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
  section('1. Бутон ИМА — получателят в ключа (Кърджали), изпращач обект');
  {
    const h = env(U.kMgr);
    await openCard(h, 't1');
    ok('manager на Кърджали: „⚠️ Разлика“ на c1 (Враца → Кърджали)', !!diffBtn(h, 'c1'));
    ok('…и на c3 (дотоварен в Раднево)', !!diffBtn(h, 'c3'));
    ok('c2 е за Габрово — без бутон при Кърджали', !diffBtn(h, 'c2'));
    ok('tfDiffMode на c3 — изпращач Раднево', (h.w.tfDiffMode(h.w.tfFindTransfer('t1'), CARGO[2], h.w.tfEventsOf('t1')) || {}).sender === 'Раднево');
    h.close();
  }
  {
    const h = env(U.kInfo);
    await openCard(h, 't1');
    ok('info на Кърджали — също има бутона', !!diffBtn(h, 'c1'));
    h.close();
  }

  section('2. Бутон НЯМА');
  {
    const h = env(U.gab);
    await openCard(h, 't1');
    ok('Габрово (извън ключа) — c2 за него, без бутон', !!card(h, 'c2') && !diffBtn(h, 'c2'));
    h.close();
  }
  {
    const h = env(U.kMgr, { noKey: true });
    await openCard(h, 't1');
    ok('ключът липсва → без бутон и при Кърджали', !!card(h, 'c1') && !diffBtn(h, 'c1'));
    h.close();
  }
  {
    const h = env(U.kMgr);
    await openCard(h, 't2');
    ok('изпращач склад (Лог. склад Добрич) — без бутон', !!card(h, 'c4') && !diffBtn(h, 'c4'));
    h.w.closeTransferCard(); h.w.openTransferCard('t3'); await settle(8);
    ok('транспортът не е тръгнал — без бутон', !!card(h, 'c5') && !diffBtn(h, 'c5'));
    h.w.closeTransferCard(); h.w.openTransferCard('t0'); await settle(8);
    ok('звено с точка на прехвърляне (c0, през Раднево) — без бутон', !!card(h, 'c0') && !diffBtn(h, 'c0'));
    h.w.closeTransferCard(); h.w.openTransferCard('t4'); await settle(8);
    const c6 = card(h, 'c6');
    ok('прехвърлен товар (c6) — ИМА <button> „Разлика“ (от 17.12, razliki-mo1v-prehvarlen)', !!c6 && !!diffBtn(h, 'c6'));
    ok('…изпращачът е първото звено — Габрово, не Раднево', (h.w.tfDiffMode(h.w.tfFindTransfer('t4'), CARGO[6], h.w.tfEventsOf('t4')) || {}).sender === 'Габрово');
    ok('…и старият текст „Прехвърлен товар — …“ го няма', !!c6 && !c6.querySelector('.trf-diff-reship') && !/Прехвърлен товар —/.test(c6.textContent));
    h.close();
  }
  for (const [name, u] of [['чужд обект (изпращачът Враца)', U.vr], ['офис (admin)', U.adm], ['регионален с Кърджали в обхвата', U.reg]]) {
    const h = env(u);
    await openCard(h, 't1');
    ok(name + ' — картата е, бутон няма', !!card(h, 'c1') && !diffBtn(h, 'c1') && !diffBtn(h, 'c3'));
    h.close();
  }
  {
    /* Прехвърлен, веригата не е заредена докрай → без бутон (не знаем изпращача). */
    const h = env(U.kMgr);
    await openCard(h, 't4');
    h.w.tfCargoById = {}; h.w.renderTransferCard();
    ok('непълна верига → без бутон и без текст', !!card(h, 'c6') && !diffBtn(h, 'c6') && !card(h, 'c6').querySelector('.trf-diff-reship'));
    h.close();
  }

  section('3–4. Кликът отваря формата; подаването носи превоза и товара');
  {
    const h = env(U.kMgr);
    await openCard(h, 't1');
    realClick(h.w, diffBtn(h, 'c1')); await settle(24);
    const ov = h.doc.getElementById('diff-submit-ov');
    ok('формата е отворена', !!ov);
    const dir = h.doc.getElementById('diff-direction');
    ok('посока between_stores', !!dir && dir.value === 'between_stores', dir && dir.value);
    const cp = h.doc.getElementById('diff-counterpart');
    ok('изпращач Враца (редактируем select)', !!cp && cp.value === 'Враца' && cp.tagName === 'SELECT' && !cp.disabled, cp && cp.value);
    ok('документ = goods_doc 80489569', h.doc.getElementById('diff-docnum').value === '80489569');
    ok('дата = depart_date 2026-12-15', h.doc.getElementById('diff-docdate').value === '2026-12-15');
    const line = h.doc.getElementById('diff-bs-transfer');
    ok('редът „От Трансфери: Враца-0001 · #1 …“', !!line && /От Трансфери: Враца-0001 · #1/.test(line.textContent), line && line.textContent);
    await fillAndSubmit(h);
    const s = h.calls.razliki.filter(b => b.action === 'report_submit');
    ok('една заявка report_submit', s.length === 1, s.length);
    ok('…с transfer_id t1 и transfer_cargo_id c1, посока / получател / изпращач', s[0] && s[0].report.transfer_id === 't1' && s[0].report.transfer_cargo_id === 'c1' &&
      s[0].report.direction === 'between_stores' && s[0].report.store_name === 'Кърджали' && s[0].report.counterpart === 'Враца', JSON.stringify(s[0] && s[0].report));
    ok('сървърната сверка (rzBsTransferCheck) минава — бланката е приета', h.submitted.length === 1 && !h.doc.getElementById('diff-submit-ov'), JSON.stringify(red(h)));
    ok('знакът се появява веднага на c1', !!card(h, 'c1') && !!card(h, 'c1').querySelector('.trf-diff-mark'));
    ok('…и не на c3', !card(h, 'c3').querySelector('.trf-diff-mark'));
    h.close();
  }
  {
    const h = env(U.kMgr);
    await openCard(h, 't1');
    realClick(h.w, diffBtn(h, 'c3')); await settle(24);
    ok('c3 (дотоварен) — изпращач Раднево, документ празен', h.doc.getElementById('diff-counterpart').value === 'Раднево' && h.doc.getElementById('diff-docnum').value === '');
    await fillAndSubmit(h);
    const s = h.calls.razliki.filter(b => b.action === 'report_submit');
    ok('c3: заявката с transfer_cargo_id c3, приета', s.length === 1 && s[0].report.transfer_cargo_id === 'c3' && h.submitted.length === 1, JSON.stringify(red(h)));
    h.close();
  }
  {
    const h = env(U.kMgr);
    await openCard(h, 't1');
    realClick(h.w, diffBtn(h, 'c1')); await settle(24);
    h.doc.getElementById('diff-counterpart').value = 'Габрово';
    await fillAndSubmit(h);
    ok('сменен изпращач → сървърът отказва („Изпращачът на товара е Враца“), формата остава',
      h.submitted.length === 0 && !!h.doc.getElementById('diff-submit-ov') && red(h).some(m => /Изпращачът на товара е Враца/.test(m)), JSON.stringify(red(h)));
    h.close();
  }
  {
    const h = env(U.kMgr);
    await openCard(h, 't1');
    realClick(h.w, diffBtn(h, 'c1')); await settle(24);
    const dir = h.doc.getElementById('diff-direction');
    dir.value = 'supplier'; h.w.updateDiffCounterpartLabel(); await settle(8);
    ok('смяна на посоката → редът „От Трансфери“ се скрива', h.doc.getElementById('diff-bs-transfer').style.display === 'none');
    h.w.closeDiffSubmitModal();
    ok('затваряне → връзката се нулира', h.w.sdBsTransferLink === null);
    h.w.openDiffSubmitModal();
    ok('нова празна форма — без реда „От Трансфери“', !h.doc.getElementById('diff-bs-transfer'));
    h.close();
  }

  section('5. Знакът „Има разлика“');
  {
    const h = env(U.adm, { reps: [REP1], lines: [LN1] });
    await openCard(h, 't1');
    const m = card(h, 'c1') && card(h, 'c1').querySelector('.trf-diff-mark');
    ok('бланка за c1 → знак на c1 (вижда и офисът)', !!m && /Има разлика/.test(m.textContent));
    ok('c3 без бланка → без знак', !card(h, 'c3').querySelector('.trf-diff-mark'));
    const g = diffGets(h);
    ok('ЕДНО четене на differences_reports при зареждане (по посока и transfer_cargo_id)', g.length === 1 &&
      /direction=eq\.between_stores/.test(g[0]) && /transfer_cargo_id=not\.is\.null/.test(g[0]), JSON.stringify(g));
    h.w.closeTransferCard(); h.w.openTransferCard('t2'); await settle(8); h.w.closeTransferCard(); h.w.openTransferCard('t1'); await settle(8);
    ok('отваряне на други карти — без нови четения', diffGets(h).length === 1, diffGets(h).length);
    realClick(h.w, card(h, 'c1').querySelector('.trf-diff-mark a')); await settle(16);
    const sc = (h.calls.scrollIntoView || []).map(x => x.id);
    ok('кликът → Разлики, подтаб „Между обекти“, „Бланки за преглед“, скрол до бланката (diff-rep-rep1)',
      h.w.sdDirTab === 'between_stores' && h.w.sdView === 'reports' && !!h.doc.getElementById('diff-rep-rep1') && sc.indexOf('diff-rep-rep1') >= 0,
      [h.w.sdDirTab, h.w.sdView, JSON.stringify(sc)].join('/'));
    h.close();
  }
  {
    const h = env(U.kMgr);
    await openCard(h, 't1');
    ok('без бланки — без знак никъде', !h.doc.querySelector('.trf-diff-mark'));
    h.close();
  }
  {
    const h = env(U.gab, { reps: [REP1], lines: [LN1] });
    await openCard(h, 't1');
    const m = card(h, 'c1') && card(h, 'c1').querySelector('.trf-diff-mark');
    ok('обект по маршрута (Габрово, не е страна по бланката) — знакът е, но без линк към Разлики', !!m && /Има разлика/.test(m.textContent) && !m.querySelector('a'));
    h.close();
  }
  {
    const h = env(U.kMgr, { reps: [REP1], lines: [LN1] });
    await openCard(h, 't1');
    const m = card(h, 'c1') && card(h, 'c1').querySelector('.trf-diff-mark');
    ok('получателят (страна) — знакът с линк', !!m && !!m.querySelector('a'));
    h.close();
  }

  section('6. Печатът — без знака (решение т.5)');
  {
    const h = env(U.adm, { reps: [REP1] });
    await openCard(h, 't1');
    h.w.printTransfer('t1'); await settle(8);
    const txt = (h.doc.getElementById('mod-print') || {}).textContent || '';
    ok('печатът е нарисуван и не носи „Има разлика“', txt.indexOf('Враца-0001') >= 0 && txt.indexOf('Има разлика') < 0);
    h.close();
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
