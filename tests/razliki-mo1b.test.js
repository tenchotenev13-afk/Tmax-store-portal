/* Разлики между обекти, МО1б — подаване от Разлики и пълен кръг до
   затваряне (сесия razliki-mo1b, 16.12.2026; claude/razliki-mezhdu-obekti-dizajn.md
   т.8, т.10 и раздел „Решения“; решение на Тенчо 16.12: ключът
   between_stores_stores решава само кой ПОДАВА, изпращач извън ключа вижда и
   отговаря).

   Истински клик по бутоните (рендерът на бланката / формата). Сървърът
   (razliki-api) е емулиран тук със СЪЩИЯ supabase/functions/razliki-api/rules.js
   (rzBs*), както handler.ts; синхронът браузър ↔ rules.js е в
   tests/razliki-rules-sync.test.js, секция 7, а самата функция — в
   supabase/functions/razliki-api/handler-mo1a.test.ts (Deno). Твърденията:
     1. подаване (Търговище ← Враца, изпращач ИЗВЪН ключа): една заявка
        report_submit, нула записа през /rest/v1; push + имейл до manager +
        sklad на изпращача; „друг артикул“ → отказ без заявка; обект извън
        ключа няма опцията;
     2. изпращачът извън ключа: вижда бланката (sdLoadBsExtra по counterpart),
        бутоните по вида; „🚚 Изпращам…“ → bs_sender_respond, само push до
        получателя;
     3. „Не съм съгласен“ без коментар → отказ без заявка; с коментар →
        заявка, push + имейл до регионалните на двата обекта + controlling;
     4. получателят: „✅ Прието“ / „📄 Изписано“ според отговора →
        bs_receiver_confirm, push до изпращача;
     5. „✅ Приключи“ на ескалиран ред (controlling): без коментар → отказ;
        с коментар → bs_close, push до двата обекта;
     6. „няма такъв бутон“ (само <button>): получателят няма бутоните на
        изпращача и обратно; регионален на трети обект няма „Приключи“;
        неескалиран ред няма „Приключи“;
     7. „Ход:“, срок, надписът при затворен ред по посока; подтабът;
     8. Excel носи изпращач / получател / отговор / потвърждение;
     9. интеграция: stock-differences.js + report.js + minusi.js в реда от
        index.html — етикетът в Минуси, „Днес“ / отчетът не гърмят с новата
        посока.

   Мутационна проверка (16.12.2026, сесия razliki-mo1b; всеки мутант — върху
   stock-differences.js в worktree-а, после файлът е върнат и сверен с cmp;
   чистият код — exit 0 на двата теста; „синхрон“ = razliki-rules-sync):
     М1 бутоните на изпращача без „изпращач ли е“      → този 1, синхрон 1
     М2 „Не съм съгласен“ без задължителен коментар      → този 1, синхрон 1
     М3 получателят — двата бутона без оглед на отговора → този 1, синхрон 1
     М4 отговор на изпращача → и имейл до получателя     → този 1
     М5 изпращачът не зарежда бланките си (sdLoadBsExtra) → този 1
     М6 подаване без проверката на категорията            → този 1
     М7 „Приключи“ за всеки регионален                    → този 1, синхрон 1
     М8 затворен ред — пак „📬 ПРИЕТА“                     → този 1
     М9 ключът не се гледа при подаване                   → синхрон 1 (тук — не:
        формата крие опцията, а емулацията на сървъра отказва сама)
   Оцелели: няма.

   Пускане:  node tests/razliki-mo1b.test.js .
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
const STORES = ['Враца', 'Търговище', 'Сливен', 'Кърджали', 'Габрово', 'Логистичен склад Добрич', 'Централен офис'];
const U = {
  rec: { id: 'u-t', email: 't@x', display_name: 'Упр Търговище', role: 'manager', store_name: 'Търговище', assigned_stores: [] },
  recSk: { id: 'u-ts', email: 'ts@x', display_name: 'Склад Търговище', role: 'sklad', store_name: 'Търговище', assigned_stores: [] },
  snd: { id: 'u-v', email: 'v@x', display_name: 'Упр Враца', role: 'manager', store_name: 'Враца', assigned_stores: [] },
  sndSk: { id: 'u-vs', email: 'vs@x', display_name: 'Склад Враца', role: 'sklad', store_name: 'Враца', assigned_stores: [] },
  gab: { id: 'u-g', email: 'g@x', display_name: 'Упр Габрово', role: 'manager', store_name: 'Габрово', assigned_stores: [] },
  regT: { id: 'u-rt', email: 'rt@x', display_name: 'Рег Търговище', role: 'accounting', store_name: 'Централен офис', assigned_stores: ['Търговище', 'Шумен'], is_regional: true, notify_groups: ['regional'] },
  regV: { id: 'u-rv', email: 'rv@x', display_name: 'Рег Враца', role: 'accounting', store_name: 'Централен офис', assigned_stores: ['Враца'], is_regional: true, notify_groups: ['regional'] },
  regX: { id: 'u-rx', email: 'rx@x', display_name: 'Рег Габрово', role: 'accounting', store_name: 'Централен офис', assigned_stores: ['Габрово'], is_regional: true, notify_groups: ['regional'] },
  ctl: { id: 'u-c', email: 'c@x', display_name: 'Контролинг', role: 'admin', store_name: 'Централен офис', assigned_stores: [], notify_groups: ['controlling'] }
};
const USERS = Object.keys(U).map(k => Object.assign({ active: true, is_regional: false, notify_groups: [] }, U[k]));
const H1 = new Date(Date.now() - 3600e3).toISOString();
const BREP = (id, o) => Object.assign({ id, direction: 'between_stores', store_name: 'Търговище', counterpart: 'Враца', document_number: '804',
  doc_date: '2026-12-15', submitted_by: 'Упр Търговище', reviewed: false, created_at: H1, photos: [] }, o || {});
const LN = (id, rid, o) => Object.assign({ id, report_id: rid, store_name: 'Търговище', supplier: 'Враца', material_code: '1000' + id.length,
  material_name: 'Артикул ' + id, quantity: 3, quantity_received: 1, type: null, status: 'new', difference_category: 'undelivered',
  created_at: H1, created_by: 'Упр Търговище', attachments: [] }, o || {});
const clone = x => JSON.parse(JSON.stringify(x));
const settle = async n => { for (let i = 0; i < (n || 16); i++) await ticks(); };
const ALL = [];

/* razliki-api: report_submit (between_stores) и bs_* — по rules.js, както handler.ts. */
function api(h) {
  return b => {
    const u = h.w.currentUser;
    const a = String(b.action || '');
    const deny = (st, msg) => ({ status: st, body: { ok: false, reason: st === 403 ? 'forbidden' : 'bad_request', message: msg } });
    const lineCtx = () => {
      const l = clone(h.w.sdData.find(x => String(x.id) === String(b.id)) || null);
      const rp = l ? clone(h.w.diffReports.find(x => x.id === l.report_id) || null) : null;
      return { l, rp };
    };
    const now = { nowIso: '2026-12-16T09:00:00Z' };
    if (a === 'report_submit') {
      const r = b.report || {};
      if (r.direction !== 'between_stores') return deny(400, 'тестът очаква between_stores');
      const d = R.rzBsSubmitCheck(u, r.store_name, r.counterpart, KEY, STORES);
      if (d) return deny(d.status, d.msg);
      for (const it of b.lines || []) { const c = R.rzBsLineCheck(it.difference_category); if (c) return deny(c.status, c.msg); }
      h.submitted.push(clone(b));
      return { status: 200, body: { ok: true, report: Object.assign({ id: 'new-rep', created_at: '2026-12-16T09:00:00Z' }, r), lines: b.lines.length } };
    }
    if (a === 'bs_sender_respond') {
      const { l, rp } = lineCtx();
      const allowed = R.rzBsSenderValues(u, l, rp);
      if (!allowed.length) return deny(R.rzBsIsSender(u, rp) ? 409 : 403, 'Нямаш права за това действие');
      if (allowed.indexOf(b.value) < 0) return deny(400, 'Този отговор не е за този вид разлика.');
      const out = R.rzBsSenderPatch(u, b.value, b.comment, now);
      if (out.error) return deny(out.error.status, out.error.msg);
      h.patches.push({ action: a, id: b.id, patch: out.patch });
      return { status: 200, body: { ok: true, row: Object.assign({}, l, out.patch) } };
    }
    if (a === 'bs_receiver_confirm') {
      const { l, rp } = lineCtx();
      const allowed = R.rzBsConfirmValues(u, l, rp);
      if (allowed.indexOf(b.value) < 0) return deny(403, 'Нямаш права за това действие');
      const out = R.rzBsConfirmPatch(u, b.value, now);
      h.patches.push({ action: a, id: b.id, patch: out.patch });
      return { status: 200, body: { ok: true, row: Object.assign({}, l, out.patch), report_closed: true } };
    }
    if (a === 'bs_close') {
      const { l, rp } = lineCtx();
      if (!R.rzBsIsCloser(u, rp) || !l.escalated_at) return deny(403, 'Нямаш права за това действие');
      const out = R.rzBsClosePatch(u, b.comment, now);
      if (out.error) return deny(out.error.status, out.error.msg);
      h.patches.push({ action: a, id: b.id, patch: out.patch });
      return { status: 200, body: { ok: true, row: Object.assign({}, l, out.patch), report_closed: true } };
    }
    return deny(400, 'Непознато действие.');
  };
}

function env(user, reps, lines, o) {
  o = o || {};
  const uFull = Object.assign({ is_regional: false, notify_groups: [] }, user);
  let h;
  h = boot({
    modules: o.modules || ['transport.js', 'bulletin.js', 'stock-returns.js', 'stock-differences.js'],
    user: uFull, confirm: true,
    razliki: b => api(h)(b),
    data: Object.assign({
      differences_reports: clone(reps), stock_differences: clone(lines), stock_returns: [], transport_orders: [],
      users: clone(USERS), contacts: [], stores: STORES.map(n => ({ name: n })), suppliers: [],
      stock_diff_swaps: [], storno_notes: [], storno_note_replies: [], product_catalog: [],
      app_settings: [{ key: 'between_stores_stores', value: KEY }]
    }, o.data || {})
  });
  h.submitted = []; h.patches = []; h.pushes = []; h.mails = [];
  h.colors = [];
  const t0 = h.w.toast;
  h.w.toast = (msg, c) => { h.colors.push([String(msg), c]); t0(msg, c); };
  h.w.pushToPeople = (names, title, text) => { h.pushes.push({ names: names.slice().sort(), text }); return Promise.resolve({ ok: true }); };
  h.w.sendEmail = (to, subj, html) => { h.mails.push({ to: to.slice().sort(), subj, html }); return Promise.resolve({ ok: true }); };
  h.w.sdData = clone(lines); h.w.diffReports = clone(reps);
  h.w.sdSwaps = []; h.w.sdNotes = []; h.w.sdReturnLinked = {};
  h.w.sdFilter = 'all'; h.w.sdTypeFilter = 'all'; h.w.sdStoreFilter = ''; h.w.sdSearch = '';
  h.w.sdDirTab = o.tab || 'between_stores'; h.w.sdView = o.view || 'reports';
  h.w.sdShowDone = {}; reps.forEach(r => { h.w.sdShowDone[r.id] = true; });
  h.w.sdStoreSubmitters = { store: uFull.store_name, names: { [uFull.display_name]: 1 } };
  h.w.sdMe = { groups: h.w.sdParseArr(uFull.notify_groups), is_regional: uFull.is_regional === true, stores: h.w.sdParseArr(uFull.assigned_stores) };
  h.w.sdBsKeyStores = KEY.split(',');
  h.w.sdBsAllStores = STORES.slice();
  h.w.allStoresCache = STORES.slice();
  if (!o.realLoad) h.w.loadStockDiff = () => {};
  ALL.push(h);
  return h;
}
const red = h => h.colors.filter(c => c[1] === '#dc2626').map(c => c[0]);
const calls = (h, a) => h.calls.razliki.filter(b => b.action === a);
const mod = h => h.doc.getElementById('mod-stock-diff');
const q = (h, sel) => mod(h).querySelector(sel);
/* „Няма такъв бутон“ — гледаме САМО <button>. */
const buttons = (h, cls) => Array.from(mod(h).querySelectorAll('button.' + cls));
const restWrites = h => h.calls.post.concat(h.calls.patch).concat((h.calls.del || []).map(u => ({ url: u })))
  .filter(c => /\/rest\/v1\/(differences_reports|stock_differences)\b/.test(String(c.url)) && c.via !== 'razliki-api');

(async () => {
  section('1. Подаване: Търговище (в ключа) ← Враца (извън ключа)');
  {
    const h = env(U.rec, [], [], { tab: 'between_stores' });
    h.w.renderStockDiff();
    realClick(h.w, btn(mod(h), '📝 Подай бланка')); await settle();
    const dir = h.doc.getElementById('diff-direction');
    const opt = dir && Array.from(dir.options).find(o => o.value === 'between_stores');
    if (ok('опцията „↔️ Между обекти“ е във формата', !!opt)) {
      dir.value = 'between_stores'; h.w.updateDiffCounterpartLabel(); await settle();
      const cp = h.doc.getElementById('diff-counterpart');
      const names = Array.from(cp.options).map(o => o.value).filter(Boolean);
      ok('изпращачът: само обекти, без склад / ЦО / получателя', names.indexOf('Враца') >= 0 && names.indexOf('Търговище') < 0 &&
        names.indexOf('Логистичен склад Добрич') < 0 && names.indexOf('Централен офис') < 0, names.join(','));
      ok('надписът е „Обект изпращач“, без ИД № и без „Поръчка №“', /Обект изпращач/.test(h.doc.getElementById('diff-counterpart-label').textContent) &&
        !h.doc.getElementById('diff-outbound') && !h.doc.getElementById('diff-order-num'));
      cp.value = 'Враца';
      h.doc.getElementById('diff-docnum').value = '80489569';
      const row = h.doc.querySelector('#diff-items .diff-item-row');
      row.querySelector('.di-sap').value = '1000123';
      row.querySelector('.di-name').value = 'Душ система';
      row.querySelector('.di-qty').value = '3';
      row.querySelector('.di-qty-real').value = '1';
      ok('колоните са „по документ“ / „дошло“', /По документ/.test(row.textContent) && /Реално дошло/.test(row.textContent));
      const cat = row.querySelector('.di-cat');
      ok('категориите: липса / излишък / друг артикул / повредено', ['undelivered', 'excess', 'wrong_item', 'damaged'].every(v => Array.from(cat.options).some(o => o.value === v)) &&
        !Array.from(cat.options).some(o => o.value === 'wrong_barcode' || o.value === 'pallet_inbound'));
      /* „Друг артикул“ → отказ ПРЕДИ заявката. */
      cat.value = 'wrong_item';
      realClick(h.w, btn(h.doc.getElementById('diff-submit-ov'), '✅ Подай бланка')); await settle();
      ok('„друг артикул“ → червен toast „два реда“, нула заявки', calls(h, 'report_submit').length === 0 && red(h).some(m => /два реда/.test(m)), JSON.stringify(red(h)));
      cat.value = 'undelivered';
      realClick(h.w, btn(h.doc.getElementById('diff-submit-ov'), '✅ Подай бланка')); await settle();
      const s = calls(h, 'report_submit');
      ok('една заявка report_submit — посока, получател, изпращач', s.length === 1 && s[0].report.direction === 'between_stores' &&
        s[0].report.store_name === 'Търговище' && s[0].report.counterpart === 'Враца' && s[0].report.outbound_doc === null, JSON.stringify(s[0] && s[0].report));
      ok('редът: SAP, категория, по документ / дошло', s[0] && s[0].lines.length === 1 && s[0].lines[0].material_code === '1000123' &&
        s[0].lines[0].difference_category === 'undelivered' && s[0].lines[0].quantity === 3 && s[0].lines[0].quantity_received === 1, JSON.stringify(s[0] && s[0].lines));
      ok('нула записа през /rest/v1', restWrites(h).length === 0, JSON.stringify(restWrites(h)));
      ok('формата е затворена, зелен toast „Враца ще отговори“', !h.doc.getElementById('diff-submit-ov') && h.colors.some(c => /Враца ще отговори/.test(c[0])));
      ok('push до manager + sklad на изпращача (Враца)', h.pushes.length === 1 && JSON.stringify(h.pushes[0].names) === JSON.stringify(['Склад Враца', 'Упр Враца']), JSON.stringify(h.pushes));
      ok('имейл до същите', h.mails.length === 1 && JSON.stringify(h.mails[0].to) === JSON.stringify(['v@x', 'vs@x']) && /Враца → Търговище/.test(h.mails[0].subj), JSON.stringify(h.mails));
    }
  }
  {
    const h = env(U.snd, [], [], { tab: 'supplier' });
    h.w.renderStockDiff();
    realClick(h.w, btn(mod(h), '📝 Подай бланка')); await settle();
    const dir = h.doc.getElementById('diff-direction');
    ok('обект извън ключа (Враца) — без опцията „Между обекти“', !!dir && !Array.from(dir.options).some(o => o.value === 'between_stores'));
    ok('…и без подтаба, докато няма бланка', !Array.from(mod(h).querySelectorAll('button[data-dir]')).some(b => b.dataset.dir === 'between_stores'));
  }

  section('2. Изпращачът ИЗВЪН ключа (Враца) — вижда бланката и отговаря');
  {
    const reps = [BREP('r1')];
    const lines = [LN('l1', 'r1'), LN('l2', 'r1', { difference_category: 'excess' }), LN('l3', 'r1', { difference_category: 'damaged' })];
    /* Основното четене е по store_name (Враца) — бланката идва само от sdLoadBsExtra (counterpart). */
    const h = env(U.snd, [], [], { realLoad: true, data: {
      differences_reports: url => /direction=eq\.between_stores/.test(url) && /counterpart=eq\.%D0%92%D1%80%D0%B0%D1%86%D0%B0/.test(url) ? clone(reps) : [],
      stock_differences: url => /report_id=in\.\(r1\)/.test(url) ? clone(lines) : []
    } });
    h.w.loadStockDiff(); await settle(30);
    h.w.sdDirTab = 'between_stores'; h.w.sdMe = { groups: [], is_regional: false, stores: [] }; h.w.renderStockDiff();
    ok('бланката (Търговище ← Враца) е заредена при изпращача', h.w.diffReports.some(r => r.id === 'r1') && h.w.sdData.length === 3);
    ok('подтабът „↔️ Разлики между обекти“ се вижда', Array.from(mod(h).querySelectorAll('button[data-dir]')).some(b => b.dataset.dir === 'between_stores'));
    ok('картата е на екрана', !!q(h, '#diff-rep-r1'));
    const vals = id => buttons(h, 'sd-bs-send').filter(b => b.dataset.lid === id).map(b => b.dataset.val).sort().join(',');
    ok('липса: Изпращам / Приемете по документ / Не съм съгласен', vals('l1') === 'accept_by_doc,disagree,send_next', vals('l1'));
    ok('излишък: Върнете / Задръжте / Не съм съгласен', vals('l2') === 'disagree,keep,return_next', vals('l2'));
    ok('повредено: замяна / корекция в SAP / Не съм съгласен', vals('l3') === 'accept_by_doc,disagree,send_next' &&
      /замяна/.test(buttons(h, 'sd-bs-send').find(b => b.dataset.lid === 'l3' && b.dataset.val === 'send_next').textContent));
    ok('изпращачът НЯМА бутоните на получателя и „Приключи“', buttons(h, 'sd-bs-confirm').length === 0 && buttons(h, 'sd-bs-close').length === 0);
    ok('„Ход: изпращача — Враца“ и срокът', /Ход: изпращача — Враца/.test(q(h, '#diff-rep-r1').textContent) && /Срок за отговор|Срокът за отговор изтече/.test(q(h, '#diff-rep-r1').textContent));
    ok('изпращачът няма ✏️ / 🗑 по реда', !q(h, 'button[onclick^="openSDCorrectModal"]') && !q(h, 'button.sd-line-del') && !q(h, 'button.sd-store-del-rep'));
    h.w.loadStockDiff = () => {};
    realClick(h.w, buttons(h, 'sd-bs-send').find(b => b.dataset.lid === 'l1' && b.dataset.val === 'send_next')); await settle();
    const r = calls(h, 'bs_sender_respond');
    ok('една заявка bs_sender_respond {id, value}', r.length === 1 && r[0].id === 'l1' && r[0].value === 'send_next' && !('sender_response_by' in r[0]), JSON.stringify(r));
    ok('записът — от сървъра (кой / кога)', h.patches[0] && h.patches[0].patch.sender_response === 'send_next' && h.patches[0].patch.sender_response_by === 'Упр Враца');
    ok('само push до получателя (Търговище), без имейл', h.pushes.length === 1 && JSON.stringify(h.pushes[0].names) === JSON.stringify(['Склад Търговище', 'Упр Търговище']) && h.mails.length === 0, JSON.stringify(h.pushes));
    ok('нула записа през /rest/v1', restWrites(h).length === 0);
  }

  section('3. „Не съм съгласен“ — без коментар отказ, с коментар ескалира');
  {
    const h = env(U.sndSk, [BREP('r1')], [LN('l1', 'r1')]);
    h.w.renderStockDiff();
    realClick(h.w, buttons(h, 'sd-bs-send').find(b => b.dataset.val === 'disagree')); await settle();
    const ov = h.doc.getElementById('sdbs-ov');
    if (ok('модалът с полето за коментар е отворен', !!ov && !!h.doc.getElementById('sdbs-comment'))) {
      h.doc.getElementById('sdbs-comment').value = '   ';
      realClick(h.w, h.doc.getElementById('sdbs-ok')); await settle();
      ok('празен коментар → червен toast, нула заявки, модалът остава', calls(h, 'bs_sender_respond').length === 0 &&
        red(h).some(m => /Впиши защо не си съгласен/.test(m)) && !!h.doc.getElementById('sdbs-ov'), JSON.stringify(red(h)));
      h.doc.getElementById('sdbs-comment').value = 'Изпратено е цялото количество';
      realClick(h.w, h.doc.getElementById('sdbs-ok')); await settle();
      const r = calls(h, 'bs_sender_respond');
      ok('заявка disagree с коментара', r.length === 1 && r[0].value === 'disagree' && r[0].comment === 'Изпратено е цялото количество', JSON.stringify(r));
      ok('сървърът ескалира веднага (escalated_at, disagree)', h.patches[0] && !!h.patches[0].patch.escalated_at && h.patches[0].patch.escalation_reason === 'disagree');
      const p = h.pushes[0] || { names: [] };
      ok('push: получателят + регионалните на ДВАТА обекта + controlling (без регионален на трети обект)',
        JSON.stringify(p.names) === JSON.stringify(['Контролинг', 'Рег Враца', 'Рег Търговище', 'Склад Търговище', 'Упр Търговище'].sort()), JSON.stringify(p.names));
      ok('имейл: регионалните на двата обекта + controlling', h.mails.length === 1 && JSON.stringify(h.mails[0].to) === JSON.stringify(['c@x', 'rt@x', 'rv@x']), JSON.stringify(h.mails));
      ok('модалът е затворен', !h.doc.getElementById('sdbs-ov'));
    }
  }

  section('4. Получателят — „✅ Прието“ / „📄 Изписано“ според отговора');
  {
    const h = env(U.recSk, [BREP('r1')], [LN('l1', 'r1', { sender_response: 'send_next', sender_response_by: 'Упр Враца', sender_response_at: H1 }),
      LN('l2', 'r1', { difference_category: 'excess', sender_response: 'keep' }), LN('l3', 'r1', { sender_response: 'disagree', escalated_at: H1, escalation_reason: 'disagree', sender_response_comment: 'не' })]);
    h.w.renderStockDiff();
    const c = id => buttons(h, 'sd-bs-confirm').filter(b => b.dataset.lid === id).map(b => b.dataset.val).join(',');
    ok('send_next → само „✅ Прието“; keep → само „📄 Изписано“; disagree → нищо', c('l1') === 'accepted' && c('l2') === 'written_off' && c('l3') === '', [c('l1'), c('l2'), c('l3')].join('|'));
    ok('получателят НЯМА бутоните на изпращача и „Приключи“', buttons(h, 'sd-bs-send').length === 0 && buttons(h, 'sd-bs-close').length === 0);
    ok('отговорът на изпращача и „Ход: получателя“ са в картата', /Изпращачът:\s*🚚 Изпращам със следващия превоз/.test(q(h, '#diff-rep-r1').textContent) && /Ход: получателя — Търговище/.test(q(h, '#diff-rep-r1').textContent));
    ok('ескалираният ред: „Ход: регионален / Контролинг (изпращачът не е съгласен)“', /Ход: регионален \/ Контролинг \(изпращачът не е съгласен\)/.test(q(h, '#diff-rep-r1').textContent));
    ok('след отговора — без ✏️ / 🗑 на реда и без 🗑 на бланката', !q(h, 'button[data-lid="l1"][onclick^="openSDCorrectModal"]') && !q(h, 'button.sd-line-del[data-lid="l1"]') && !q(h, 'button.sd-store-del-rep'));
    realClick(h.w, buttons(h, 'sd-bs-confirm').find(b => b.dataset.lid === 'l1')); await settle();
    const r = calls(h, 'bs_receiver_confirm');
    ok('една заявка bs_receiver_confirm {id, value: accepted}', r.length === 1 && r[0].id === 'l1' && r[0].value === 'accepted', JSON.stringify(r));
    ok('сървърът затваря реда (received, completed_by)', h.patches[0] && h.patches[0].patch.status === 'received' && h.patches[0].patch.completed_by === 'Склад Търговище');
    ok('push до изпращача (Враца), без имейл', h.pushes.length === 1 && JSON.stringify(h.pushes[0].names) === JSON.stringify(['Склад Враца', 'Упр Враца']) && h.mails.length === 0, JSON.stringify(h.pushes));
    h.w.renderStockDiff();
    ok('затвореният ред: „✅ Затворено — прието от Склад Търговище“', /✅ Затворено — прието от Склад Търговище/.test(q(h, '#diff-rep-r1').textContent));
  }

  {
    /* Подателят (Упр Търговище): ред БЕЗ отговор — ✏️ и 🗑; ред С отговор — нито едното (= rzBsStoreLocked, 403 на сървъра). */
    const h = env(U.rec, [BREP('r1')], [LN('l1', 'r1', { created_by: 'Упр Търговище' }), LN('l2', 'r1', { sender_response: 'send_next', created_by: 'Упр Търговище' }), LN('l3', 'r1', { created_by: 'Упр Търговище' })]);
    h.w.sdStoreSubmitters = { store: 'Търговище', names: { 'Упр Търговище': 1, 't@x': 1 } };
    h.w.renderStockDiff();
    ok('подателят: ред без отговор — ✏️ и 🗑', !!q(h, 'button[data-lid="l1"][onclick^="openSDCorrectModal"]') && !!q(h, 'button.sd-line-del[data-lid="l1"]'));
    ok('подателят: ред с отговор — без ✏️ и без 🗑; бланката — без 🗑', !q(h, 'button[data-lid="l2"][onclick^="openSDCorrectModal"]') && !q(h, 'button.sd-line-del[data-lid="l2"]') && !q(h, 'button.sd-store-del-rep'));
    h.w.openSDCorrectModal('l2'); await settle();
    ok('пряко отваряне на ✏️ след отговора → червен toast, без модал', !h.doc.getElementById('sdc-ov') && red(h).some(m => /Изпращачът вече е отговорил/.test(m)));
  }

  section('5. „✅ Приключи“ — Контролинг на ескалиран ред');
  {
    const L = [LN('l1', 'r1', { sender_response: 'disagree', escalated_at: H1, escalation_reason: 'disagree' }), LN('l2', 'r1')];
    const h = env(U.ctl, [BREP('r1')], L);
    h.w.renderStockDiff();
    ok('бутонът е САМО на ескалирания ред', buttons(h, 'sd-bs-close').map(b => b.dataset.lid).join(',') === 'l1');
    ok('Контролингът няма бутоните на изпращача / получателя', buttons(h, 'sd-bs-send').length === 0 && buttons(h, 'sd-bs-confirm').length === 0);
    realClick(h.w, buttons(h, 'sd-bs-close')[0]); await settle();
    realClick(h.w, h.doc.getElementById('sdbs-ok')); await settle();
    ok('без коментар → червен toast, нула заявки', calls(h, 'bs_close').length === 0 && red(h).some(m => /Впиши как е приключено/.test(m)));
    h.doc.getElementById('sdbs-comment').value = 'Уредено по телефона — изписано';
    realClick(h.w, h.doc.getElementById('sdbs-ok')); await settle();
    const r = calls(h, 'bs_close');
    ok('една заявка bs_close {id, comment}', r.length === 1 && r[0].id === 'l1' && r[0].comment === 'Уредено по телефона — изписано', JSON.stringify(r));
    ok('push до двата обекта (manager + sklad)', h.pushes.length === 1 && JSON.stringify(h.pushes[0].names) === JSON.stringify(['Склад Враца', 'Склад Търговище', 'Упр Враца', 'Упр Търговище']), JSON.stringify(h.pushes));
    h.w.sdData[0].status = 'received'; h.w.sdData[0].completed_by = 'Контролинг'; h.w.sdData[0].resolution_comment = 'Уредено';
    h.w.renderStockDiff();
    ok('надпис „✅ Затворено — приключено от Контролинг — Уредено“', /✅ Затворено — приключено от Контролинг/.test(q(h, '#diff-rep-r1').textContent) && /Уредено/.test(q(h, '#diff-rep-r1').textContent));
  }
  {
    const L = [LN('l1', 'r1', { sender_response: 'disagree', escalated_at: H1, escalation_reason: 'disagree' })];
    const hv = env(U.regV, [BREP('r1')], L);
    hv.w.renderStockDiff();
    ok('регионалният на ИЗПРАЩАЧА има „Приключи“', buttons(hv, 'sd-bs-close').length === 1);
    const hx = env(U.regX, [BREP('r1')], L);
    hx.w.renderStockDiff();
    ok('регионален на трети обект — без „Приключи“ (само <button>)', buttons(hx, 'sd-bs-close').length === 0 && !Array.from(mod(hx).querySelectorAll('button')).some(b => /Приключи$/.test(b.textContent.trim()) && b.dataset.lid === 'l1'));
  }

  section('6. Подтабът и чужд обект');
  {
    const h = env(U.gab, [], [], { tab: 'between_stores' });
    h.w.renderStockDiff();
    ok('Габрово (извън ключа, без бланка) — без подтаба; подтабът пада на „Доставчици“',
      !Array.from(mod(h).querySelectorAll('button[data-dir]')).some(b => b.dataset.dir === 'between_stores') && h.w.sdDirTab === 'supplier');
    const ho = env(U.ctl, [], [], { tab: 'supplier' });
    ho.w.renderStockDiff();
    ok('офисът вижда подтаба винаги', Array.from(mod(ho).querySelectorAll('button[data-dir]')).some(b => b.dataset.dir === 'between_stores'));
  }

  section('7. Решени редове и Excel');
  {
    const L = [LN('l1', 'r1', { status: 'received', sender_response: 'keep', sender_response_by: 'Упр Враца', sender_response_at: H1,
      receiver_confirm: 'written_off', completed_by: 'Упр Търговище', completed_at: H1, difference_category: 'excess' })];
    const h = env(U.ctl, [BREP('r1', { reviewed: true })], L, { view: 'rows' });
    h.w.renderStockDiff();
    const tr = mod(h).querySelector('#sd-line-l1');
    ok('затвореният ред е в „Решени редове“ с надпис по посока', !!tr && /Затворено — изписано от Упр Търговище/.test(tr.textContent));
    ok('без ✏️ (редакция през line_save) и без ✉️ до доставчик', !tr.querySelector('button[onclick^="openSDModal"]') && !tr.querySelector('button[onclick^="openDiffEmailModal"]'));
    const aoa = h.w.sdExcelRows(h.w.sdTableRows());
    const hd = aoa[0], row = aoa[1] || [];
    const col = n => row[hd.indexOf(n)];
    ok('Excel: колоните на новата посока', ['Изпращач', 'Получател', 'Отговор на изпращача', 'Потвърждение / затваряне'].every(n => hd.indexOf(n) >= 0), hd.join('|'));
    ok('Excel: стойностите', col('Изпращач') === 'Враца' && col('Получател') === 'Търговище' && /^Задръжте го · Упр Враца/.test(col('Отговор на изпращача')) &&
      /^Затворено — изписано от Упр Търговище/.test(col('Потвърждение / затваряне')), JSON.stringify([col('Изпращач'), col('Получател'), col('Отговор на изпращача'), col('Потвърждение / затваряне')]));
    const hs = env(U.ctl, [{ id: 's1', direction: 'supplier', store_name: 'Враца', counterpart: 'ДОСТ', reviewed: true, created_at: H1 }], [LN('x1', 's1', { type: 'writein', status: 'taken', store_name: 'Враца' })], { view: 'rows', tab: 'supplier' });
    hs.w.renderStockDiff();
    let pe = null;
    try { h.w.renderDiffPrint(h.w.diffReports[0]); } catch (e) { pe = e; }
    const pr = h.doc.getElementById('mod-print');
    ok('печатът на бланката: подзаглавие от регистъра, „Обект изпращач“, без грешка', !pe && !!pr && /Разлика при трансфер между обекти/.test(pr.textContent) && /Враца/.test(pr.textContent), pe && pe.stack);
    ok('Excel без бланка „Между обекти“ — без новите колони', hs.w.sdExcelRows(hs.w.sdTableRows())[0].indexOf('Изпращач') < 0);
  }

  section('8. Интеграция: stock-differences.js + report.js + minusi.js (редът от index.html)');
  {
    const h = env(U.ctl, [BREP('r1')], [LN('l1', 'r1')], { modules: ['bulletin.js', 'stock-returns.js', 'stock-differences.js', 'report.js', 'minusi.js'] });
    ok('report.js и minusi.js са заредени след stock-differences.js', typeof h.w.reportMinusOdGroup === 'function' && typeof h.w.mnOdBuild === 'function');
    ok('Минуси: етикетът на посоката е от регистъра', h.w.diffDirShortLabel('between_stores') === '↔️ Между обекти');
    let threw = null;
    try {
      const line = Object.assign(LN('l1', 'r1'), { differences_reports: BREP('r1') });
      const g = h.w.reportMinusOdGroup([{ mvt_type: '955', store_name: 'Търговище', material: '10002', posting_date: '2026-12-10' }], [line], [], ['Търговище']);
      ok('reportMinusOdGroup не гърми с новата посока (ред с dir between_stores)', g.total === 1 && g.stores[0].items[0].diffs[0].dir === 'between_stores');
      const od = h.w.mnOdBuild([line]);
      ok('mnOdBuild — отвореният ред влиза с посоката си', Object.keys(od).length === 1);
      ok('sdRowStatusBadge за затворен ред „Между обекти“ — по посока', /Затворено — прието/.test(h.w.sdRowStatusBadge({ status: 'received', receiver_confirm: 'accepted', completed_by: 'X' }, 'between_stores')));
      ok('sdRowStatusBadge за затворен междускладов — „📬 ПРИЕТА“ както преди', /📬 ПРИЕТА/.test(h.w.sdRowStatusBadge({ status: 'received' }, 'interstore')));
    } catch (e) { threw = e; }
    ok('нищо не хвърля', !threw, threw && threw.stack);
    ok('sdReviewedPatch: „Между обекти“ не вдига email_pending', (() => { h.w.diffReports = [BREP('r1')]; return !('email_pending' in h.w.sdReviewedPatch('r1')); })());
  }

  ALL.forEach(x => { try { x.close(); } catch (e) {} });
  report();
})().catch(e => { console.error(e); process.exit(1); });
