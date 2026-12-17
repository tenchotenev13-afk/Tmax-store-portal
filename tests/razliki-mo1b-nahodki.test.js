/* Разлики между обекти, МО1б — трите находки от проверката на живо на 17.12
   (claude/open/17-12-razliki-mo1b-nahodki.md; сесия razliki-mo1b-nahodki).

   Истински клик по бутоните (рендерът на подтаба / формата). Сървърът
   (razliki-api) е емулиран със СЪЩИЯ supabase/functions/razliki-api/rules.js,
   както в tests/razliki-mo1b.test.js. Твърденията:
     1. „Решени редове“ на подтаба „Между обекти“ (изгледът, който казваше
        „Нищо не чака вас тук“): обектът вижда редовете, по които е на ход —
        изпращачът без отговор, получателят след отговор (не disagree);
        не ги вижда, когато ходът е на другия / ескалиран / затворен;
        бутонът на изпращача е в реда и след отговора редът изчезва от него;
        офисът и подтабът „Доставчици“ — без промяна;
     2. „📝 Подай бланка“ от подтаба „Между обекти“ → посоката е
        between_stores; от „Доставчици“ → не е; изпращач извън ключа (без
        опцията) → посоката е съществуваща опция, не празна;
     3. „Дошло 0“ → в заявката quantity_received 0, празно → null; старият път
        (доставчик) — същото; смяна на посоката пази 0 във формата;
     4. решение „Връщане“ при документ 3: получено 0 и 1 → „Получено е
        по-малко от документа …“; получено 3 → „няма разлика“; празно →
        „не е попълнено“; „Липса“ при 0 → количество 3 без предупреждение.
   „Няма такъв ред / бутон“ гледа само конкретния елемент (#sd-line-<id>,
   button.sd-bs-*), не целия контейнер.

   Мутационна проверка (17.12.2026, сесия razliki-mo1b-nahodki; всеки мутант —
   върху stock-differences.js в worktree-а, после файлът е върнат и сверен с
   cmp; чистият код — exit 0):
     М1 sdBsMyTurn винаги false (находка 1 върната)      → този 1
     М2 sdBsMyTurn без „чия страна“                       → този 1
     М3 филтърът „без тип“ без изключението за хода        → този 1
     М4 без бутоните на изпращача / получателя в реда      → този 1
     М5 „Подай бланка“ без посоката (находка 2 върната)    → този 1
     М6 посоката без sdBsCanSubmitAny (празен select)       → този 1
     М7 sdQtyOrNull = parseFloat||null (находка 3 върната) → този 1
     М8 само collectDiffItemsForRedraw върнат              → този 1
     М9 празно поле → 0 вместо null                        → този 1
     М10 старият избор на текст при „Връщане“ (без wLess)   → този 1 (stock-diff-resolve-qty — 0)
   tests/razliki-mo1b.test.js не хвана нито един (exit 0 и при деветте) —
   той не гледа „Решени редове“ на обекта, бутона от подтаба и нулата.
   Оцелели срещу този тест: няма.

   Пускане:  node tests/razliki-mo1b-nahodki.test.js .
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
  snd: { id: 'u-v', email: 'v@x', display_name: 'Упр Враца', role: 'manager', store_name: 'Враца', assigned_stores: [] },
  gab: { id: 'u-g', email: 'g@x', display_name: 'Упр Габрово', role: 'manager', store_name: 'Габрово', assigned_stores: [] },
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

function api(h) {
  return b => {
    const u = h.w.currentUser;
    const a = String(b.action || '');
    const deny = (st, msg) => ({ status: st, body: { ok: false, reason: st === 403 ? 'forbidden' : 'bad_request', message: msg } });
    if (a === 'report_submit') {
      const r = b.report || {};
      if (r.direction === 'between_stores') {
        const d = R.rzBsSubmitCheck(u, r.store_name, r.counterpart, KEY, STORES);
        if (d) return deny(d.status, d.msg);
      }
      return { status: 200, body: { ok: true, report: Object.assign({ id: 'new-rep', created_at: '2026-12-17T09:00:00Z' }, r), lines: (b.lines || []).length } };
    }
    if (a === 'bs_sender_respond') {
      const l = clone(h.w.sdData.find(x => String(x.id) === String(b.id)) || null);
      const rp = l ? clone(h.w.diffReports.find(x => x.id === l.report_id) || null) : null;
      const allowed = R.rzBsSenderValues(u, l, rp);
      if (allowed.indexOf(b.value) < 0) return deny(403, 'Нямаш права за това действие');
      const out = R.rzBsSenderPatch(u, b.value, b.comment, { nowIso: '2026-12-17T09:00:00Z' });
      return { status: 200, body: { ok: true, row: Object.assign({}, l, out.patch) } };
    }
    return deny(400, 'Непознато действие.');
  };
}

function env(user, reps, lines, o) {
  o = o || {};
  const uFull = Object.assign({ is_regional: false, notify_groups: [] }, user);
  let h;
  h = boot({
    modules: ['transport.js', 'bulletin.js', 'stock-returns.js', 'stock-differences.js'],
    user: uFull, confirm: true,
    razliki: b => api(h)(b),
    data: {
      differences_reports: clone(reps), stock_differences: clone(lines), stock_returns: [], transport_orders: [],
      users: clone(USERS), contacts: [], stores: STORES.map(n => ({ name: n })), suppliers: [],
      stock_diff_swaps: [], storno_notes: [], storno_note_replies: [], product_catalog: [],
      app_settings: [{ key: 'between_stores_stores', value: KEY }]
    }
  });
  h.colors = [];
  const t0 = h.w.toast;
  h.w.toast = (msg, c) => { h.colors.push([String(msg), c]); t0(msg, c); };
  h.w.pushToPeople = () => Promise.resolve({ ok: true });
  h.w.sendEmail = () => Promise.resolve({ ok: true });
  h.w.sdData = clone(lines); h.w.diffReports = clone(reps);
  h.w.sdSwaps = []; h.w.sdNotes = []; h.w.sdReturnLinked = {};
  h.w.sdFilter = 'all'; h.w.sdTypeFilter = 'all'; h.w.sdStoreFilter = ''; h.w.sdSearch = '';
  h.w.sdDirTab = o.tab || 'between_stores'; h.w.sdView = o.view || 'rows';
  h.w.sdShowDone = {}; reps.forEach(r => { h.w.sdShowDone[r.id] = true; });
  h.w.sdStoreSubmitters = { store: uFull.store_name, names: { [uFull.display_name]: 1 } };
  h.w.sdMe = { groups: h.w.sdParseArr(uFull.notify_groups), is_regional: uFull.is_regional === true, stores: h.w.sdParseArr(uFull.assigned_stores) };
  h.w.sdBsKeyStores = KEY.split(',');
  h.w.sdBsAllStores = STORES.slice();
  h.w.allStoresCache = STORES.slice();
  h.w.loadStockDiff = () => {};
  ALL.push(h);
  return h;
}
const calls = (h, a) => h.calls.razliki.filter(b => b.action === a);
const mod = h => h.doc.getElementById('mod-stock-diff');
const row = (h, id) => h.doc.getElementById('sd-line-' + id);
const rowBtns = (h, id, cls) => { const tr = row(h, id); return tr ? Array.from(tr.querySelectorAll('button.' + cls)) : []; };

(async () => {
  section('1. „Решени редове“ на подтаба „Между обекти“ — редовете на ход');
  {
    /* Изпращачът (Враца): l1 без отговор (негов ход), l2 с отговор (ход на получателя),
       l3 ескалиран, l4 затворен. */
    const reps = [BREP('r1')];
    const lines = [LN('l1', 'r1'), LN('l2', 'r1', { sender_response: 'send_next' }),
      LN('l3', 'r1', { sender_response: 'disagree', escalated_at: H1, escalation_reason: 'disagree' }),
      LN('l4', 'r1', { status: 'received', sender_response: 'accept_by_doc', receiver_confirm: 'written_off' })];
    const h = env(U.snd, reps, lines);
    h.w.renderStockDiff();
    ok('изпращачът вижда реда без отговор (#sd-line-l1)', !!row(h, 'l1'));
    ok('…не вижда реда с отговор (ход на получателя)', !row(h, 'l2'));
    ok('…не вижда ескалирания ред', !row(h, 'l3'));
    const vals = rowBtns(h, 'l1', 'sd-bs-send').map(b => b.dataset.val).sort().join(',');
    ok('в реда са бутоните на изпращача', vals === 'accept_by_doc,disagree,send_next', vals);
    ok('в реда е „Ход: изпращача — Враца“', !!row(h, 'l1') && /Ход: изпращача — Враца/.test(row(h, 'l1').textContent));
    ok('изгледът „Решени редове“ брои 1', /Решени редове \(1\)/.test(h.doc.querySelector('button[data-sd-view="rows"]').textContent),
      h.doc.querySelector('button[data-sd-view="rows"]').textContent);
    realClick(h.w, rowBtns(h, 'l1', 'sd-bs-send').find(b => b.dataset.val === 'send_next')); await settle();
    const r = calls(h, 'bs_sender_respond');
    ok('кликът от реда → една заявка bs_sender_respond', r.length === 1 && r[0].id === 'l1' && r[0].value === 'send_next', JSON.stringify(r));
    h.w.renderStockDiff();
    ok('след отговора изпращачът не вижда реда там (#sd-line-l1)', !row(h, 'l1'));
  }
  {
    /* Получателят (Търговище): l2 с отговор send_next (негов ход), l1 без отговор
       (ход на изпращача), l3 ескалиран. */
    const reps = [BREP('r1')];
    const lines = [LN('l1', 'r1'), LN('l2', 'r1', { sender_response: 'send_next' }),
      LN('l3', 'r1', { sender_response: 'disagree', escalated_at: H1, escalation_reason: 'disagree' })];
    const h = env(U.rec, reps, lines);
    h.w.renderStockDiff();
    ok('получателят вижда отговорения ред (#sd-line-l2)', !!row(h, 'l2'));
    ok('…с бутона „✅ Прието“ в реда', rowBtns(h, 'l2', 'sd-bs-confirm').map(b => b.dataset.val).join(',') === 'accepted');
    ok('…не вижда реда без отговор (ход на изпращача)', !row(h, 'l1'));
    ok('…не вижда ескалирания (disagree) ред', !row(h, 'l3'));
    ok('получателят няма бутоните на изпращача в реда', rowBtns(h, 'l2', 'sd-bs-send').length === 0);
  }
  {
    /* Трети обект и офис — без промяна. */
    const reps = [BREP('r1')];
    const lines = [LN('l1', 'r1'), LN('l2', 'r1', { sender_response: 'send_next' })];
    const hg = env(U.gab, reps, lines);
    hg.w.renderStockDiff();
    ok('трети обект (Габрово) не вижда редовете', !row(hg, 'l1') && !row(hg, 'l2'));
    const ho = env(U.ctl, reps, lines);
    ho.w.renderStockDiff();
    ok('офисът: отворените редове без тип — не са в „Решени редове“ (както преди)', !row(ho, 'l1') && !row(ho, 'l2'));
  }
  {
    /* Подтаб „Доставчици“ на обекта — заприхождаване, което чака, още се вижда. */
    const reps = [{ id: 's1', direction: 'supplier', store_name: 'Враца', counterpart: 'ДОСТ', reviewed: true, created_at: H1 }, BREP('r1')];
    const lines = [LN('x1', 's1', { type: 'writein', status: 'pending', store_name: 'Враца' }), LN('l1', 'r1')];
    const h = env(U.snd, reps, lines, { tab: 'supplier' });
    h.w.renderStockDiff();
    ok('„Доставчици“: заприхождаването е там (#sd-line-x1)', !!row(h, 'x1'));
    ok('„Доставчици“: редът „Между обекти“ не е там', !row(h, 'l1'));
  }

  section('2. „📝 Подай бланка“ — посоката според подтаба');
  {
    const h = env(U.rec, [], [], { tab: 'between_stores', view: 'reports' });
    h.w.renderStockDiff();
    realClick(h.w, btn(mod(h), '📝 Подай бланка')); await settle();
    const dir = h.doc.getElementById('diff-direction');
    ok('от „Между обекти“ → between_stores', !!dir && dir.value === 'between_stores', dir && dir.value);
    ok('…и списъкът е „Обект изпращач“', /Обект изпращач/.test((h.doc.getElementById('diff-counterpart-label') || {}).textContent || ''));
  }
  {
    const h = env(U.rec, [], [], { tab: 'supplier', view: 'reports' });
    h.w.renderStockDiff();
    realClick(h.w, btn(mod(h), '📝 Подай бланка')); await settle();
    const dir = h.doc.getElementById('diff-direction');
    ok('от „Доставчици“ → не е between_stores', !!dir && dir.value !== 'between_stores', dir && dir.value);
  }
  {
    /* Враца е извън ключа, но има бланка като изпращач — подтабът е видим, опцията я няма. */
    const h = env(U.snd, [BREP('r1')], [LN('l1', 'r1')], { tab: 'between_stores', view: 'reports' });
    h.w.renderStockDiff();
    realClick(h.w, btn(mod(h), '📝 Подай бланка')); await settle();
    const dir = h.doc.getElementById('diff-direction');
    const opts = dir ? Array.from(dir.options).map(o => o.value) : [];
    ok('изпращач извън ключа: посоката е съществуваща опция, не празна', !!dir && dir.value !== '' && opts.indexOf(dir.value) >= 0 && opts.indexOf('between_stores') < 0, dir && dir.value);
  }

  section('3. „Дошло 0“ → 0, празно → null');
  async function submitBs(real) {
    const h = env(U.rec, [], [], { tab: 'between_stores', view: 'reports' });
    h.w.renderStockDiff();
    realClick(h.w, btn(mod(h), '📝 Подай бланка')); await settle();
    h.doc.getElementById('diff-counterpart').value = 'Враца';
    h.doc.getElementById('diff-docnum').value = '80489569';
    const r = h.doc.querySelector('#diff-items .diff-item-row');
    r.querySelector('.di-sap').value = '1000123';
    r.querySelector('.di-name').value = 'Душ система';
    r.querySelector('.di-qty').value = '3';
    r.querySelector('.di-qty-real').value = real;
    r.querySelector('.di-cat').value = 'undelivered';
    realClick(h.w, btn(h.doc.getElementById('diff-submit-ov'), '✅ Подай бланка')); await settle();
    const s = calls(h, 'report_submit');
    return s.length === 1 ? s[0].lines[0] : null;
  }
  {
    const l0 = await submitBs('0');
    ok('„Между обекти“, дошло 0 → quantity_received === 0', !!l0 && l0.quantity_received === 0, JSON.stringify(l0));
    const le = await submitBs('');
    ok('„Между обекти“, празно → quantity_received === null', !!le && le.quantity_received === null, JSON.stringify(le));
    const l2 = await submitBs('2');
    ok('„Между обекти“, 2 → 2', !!l2 && l2.quantity_received === 2, JSON.stringify(l2));
  }
  {
    /* Старият път — същата функция за редовете при доставчик. */
    const h = env(U.rec, [], [], { tab: 'supplier', view: 'reports' });
    h.w.renderStockDiff();
    realClick(h.w, btn(mod(h), '📝 Подай бланка')); await settle();
    const dir = h.doc.getElementById('diff-direction');
    dir.value = 'supplier'; h.w.updateDiffCounterpartLabel(); await settle();
    const r = h.doc.querySelector('#diff-items .diff-item-row');
    r.querySelector('.di-name').value = 'Артикул';
    r.querySelector('.di-qty').value = '4';
    r.querySelector('.di-qty-real').value = '0';
    ok('доставчик: „Реално получено“ 0 → 0', h.w.collectDiffItems()[0].qtyReal === 0, JSON.stringify(h.w.collectDiffItems()));
    r.querySelector('.di-qty-real').value = '';
    ok('доставчик: празно → null', h.w.collectDiffItems()[0].qtyReal === null);
    r.querySelector('.di-qty-real').value = '0';
    dir.value = 'interstore'; h.w.updateDiffCounterpartLabel(); await settle();
    const r2 = h.doc.querySelector('#diff-items .diff-item-row');
    ok('смяна на посоката пази 0 във „Реално“', r2.querySelector('.di-qty-real').value === '0', r2.querySelector('.di-qty-real').value);
    ok('…и количеството по документ (4)', r2.querySelector('.di-qty').value === '4');
  }

  section('4. Решение „Връщане“ — текстът при получено < документа (документ 3)');
  {
    const W_EMPTY = '⚠️ Реално получено не е попълнено — количеството остава по документ';
    const W_SAME = '⚠️ По данни няма разлика (получено = по документ) — количеството остава по документ';
    const W_LESS = '⚠️ Получено е по-малко от документа — няма излишък за връщане; количеството остава по документ.';
    const SREP = { id: 'rep-s', direction: 'supplier', store_name: 'Враца', counterpart: 'ДОСТ', document_number: '180489966',
      doc_date: '2026-12-15', submitted_by: 'Склад Враца', general_comment: '', photos: [], reviewed: false, created_at: H1 };
    const decide = async (received, type) => {
      const line = { id: 'l-r', report_id: 'rep-s', store_name: 'Враца', supplier: 'ДОСТ', material_code: '111', material_name: 'АРТИКУЛ',
        quantity: '3', quantity_supplier_doc: '3', quantity_received: received, order_number: null, comment: null, resolution_comment: null,
        attachments: [], credit_note_issued: false, type: null, status: 'new', created_at: H1 };
      const h = boot({ modules: ['stock-returns.js', 'stock-differences.js'], user: { email: 'c@x', display_name: 'Цветелина Тенева', role: 'admin',
        store_name: 'Централен офис', assigned_stores: ['Враца'] }, confirm: true,
        data: { stock_differences: [clone(line)], differences_reports: [clone(SREP)], stock_returns: [], users: [] } });
      ALL.push(h);
      h.w.sdData = [clone(line)]; h.w.diffReports = [clone(SREP)];
      h.w.sdFilter = 'all'; h.w.sdTypeFilter = 'all'; h.w.sdDirTab = 'supplier'; h.w.sdView = 'reports';
      h.w.loadStockDiff = () => {};
      h.w.renderStockDiff();
      const label = type === 'return' ? '↩️ Връщане' : '❓ Липса';
      const b = Array.from(h.doc.querySelectorAll('button[data-id="l-r"]')).find(x => /resolveDiffLine/.test(x.getAttribute('onclick') || '') && x.textContent.indexOf(label) >= 0);
      if (!b) return { err: 'няма бутон ' + label };
      realClick(h.w, b); await settle();
      const pl = h.calls.patch.filter(x => /stock_differences/.test(x.url));
      return { t: h.calls.toast.join(' | '), patch: pl.length ? pl[pl.length - 1].body : null };
    };
    const r0 = await decide('0', 'return');
    ok('„Връщане“, получено 0 → „по-малко от документа“', !!r0.t && r0.t.indexOf(W_LESS) >= 0 && r0.t.indexOf(W_SAME) < 0, r0.err || r0.t);
    ok('…без количество в записа', !!r0.patch && !('quantity' in r0.patch), JSON.stringify(r0.patch));
    const r1 = await decide('1', 'return');
    ok('„Връщане“, получено 1 → „по-малко от документа“', !!r1.t && r1.t.indexOf(W_LESS) >= 0 && r1.t.indexOf(W_SAME) < 0, r1.err || r1.t);
    const r3 = await decide('3', 'return');
    ok('„Връщане“, получено = документ → „няма разлика“', !!r3.t && r3.t.indexOf(W_SAME) >= 0 && r3.t.indexOf(W_LESS) < 0, r3.err || r3.t);
    const rn = await decide(null, 'return');
    ok('„Връщане“, празно → „не е попълнено“', !!rn.t && rn.t.indexOf(W_EMPTY) >= 0 && rn.t.indexOf(W_LESS) < 0, rn.err || rn.t);
    const rm = await decide('0', 'missing');
    ok('„Липса“, получено 0 → количество 3, без предупреждение', !!rm.patch && rm.patch.quantity === 3 && rm.t.indexOf('⚠️') < 0, rm.err || (rm.t + ' ' + JSON.stringify(rm.patch)));
  }

  ALL.forEach(x => { try { x.close(); } catch (e) {} });
  report();
})().catch(e => { console.error(e); process.exit(1); });
