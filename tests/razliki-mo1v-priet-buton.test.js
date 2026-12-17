/* Разлики между обекти, МО1в — старият бутон „✅ Приета“ (sdMarkTaken) и
   статусът „⏳ НЕВЗЕТА“ на ред between_stores (проверка на живо 17.12;
   сесия razliki-mo1v-priet-buton). razliki-api отказва line_mark_taken за
   такъв ред (403), а при получателя бутонът стоеше до „✅ Прието“.

   Истински рендер на „Решени редове“ (renderStockDiff) и истински клик по 🖨.
   Твърденията:
     1. изпращач (ред без отговор) и получател (ред след send_next): в реда
        няма <button> с onclick sdMarkTaken и няма „НЕВЗЕТА“; бутоните
        sdBsSenderClick / sdBsConfirmClick са там; статусът е „Ход: …“;
     2. затворен ред (офис) — „✅ Затворено — …“, без sdMarkTaken;
     3. sdCanMarkTaken за ред between_stores С тип (офис) — false;
     4. печатът на бланка between_stores — без „НЕВЗЕТА“ / „ПРИЕТА“, с „Ход: …“
        и „✅ Затворено — …“;
     5. доставчик и междускладов (офис, ред „Сторнирано“, чакащ — етикетът по подразбиране) — „✅ Приета“ с
        onclick sdMarkTaken и „⏳ НЕВЗЕТА“, както досега; печатът — „НЕВЗЕТА“.

   Мутационна проверка (17.12.2026, сесия razliki-mo1v-priet-buton; всеки
   мутант — върху stock-differences.js в worktree-а, после файлът е върнат и
   сверен с cmp; чистият код — exit 0):
     М0 старият код (030e4f62)                              → 13 ❌
     М1 sdCanMarkTaken без изключението за between_stores    → този 6 ❌
     М2 баджът без клона „Ход:“ (връща „⏳ НЕВЗЕТА“)         → този 6 ❌
     М3 печатът без клона between_stores                     → този 3 ❌
     М4 sdBsOpenLabel винаги „⏳ Отворен“ (без хода)          → този 5 ❌
     М5 sdCanMarkTaken false за ВСИЧКИ посоки                 → този 2 ❌
     М6 баджът „Ход:“ за ВСИЧКИ посоки                        → този 2 ❌
   tests/razliki-mo1b-nahodki.test.js не хвана нито един (exit 0 при М1–М6).
   Оцелели срещу този тест: няма.

   Пускане:  node tests/razliki-mo1v-priet-buton.test.js .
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


const SREP = (id, o) => Object.assign({ id, direction: 'supplier', store_name: 'Враца', counterpart: 'ДОСТ', document_number: '77',
  doc_date: '2026-12-15', submitted_by: 'Упр Враца', reviewed: true, created_at: H1, photos: [] }, o || {});
const markBtns = tr => tr ? Array.from(tr.querySelectorAll('button')).filter(b => /sdMarkTaken/.test(b.getAttribute('onclick') || '')) : [];
const stTxt = tr => { const s = tr && tr.querySelector('.sd-st'); return s ? s.textContent : ''; };
const onclicks = (tr, re) => tr ? Array.from(tr.querySelectorAll('button')).filter(b => re.test(b.getAttribute('onclick') || '')) : [];
const printTxt = h => { const p = h.doc.getElementById('mod-print'); return p ? p.textContent : ''; };
const printOf = (h, id) => {
  const b = row(h, id) && row(h, id).querySelector('button[onclick^="loadDiffPrint"]');
  if (!b) return null;
  realClick(h.w, b);
  return printTxt(h);
};

(async () => {
  section('1. Изпращач и получател — ред „Между обекти“ без стария бутон и статус');
  {
    const reps = [BREP('r1')];
    const lines = [LN('l1', 'r1')];
    const h = env(U.snd, reps, lines);
    h.w.renderStockDiff();
    const tr = row(h, 'l1');
    ok('изпращачът вижда реда (#sd-line-l1)', !!tr);
    ok('…без <button> с onclick sdMarkTaken', !!tr && markBtns(tr).length === 0, tr && tr.innerHTML.slice(0, 0));
    ok('…без „НЕВЗЕТА“ в реда', !!tr && !/НЕВЗЕТА/.test(tr.textContent));
    ok('…без „✅ Приета“ в реда', !!tr && !/Приета/.test(tr.textContent));
    ok('…бутоните sdBsSenderClick са там (3)', onclicks(tr, /^sdBsSenderClick\(/).length === 3);
    ok('…статусът е „Ход: изпращача — Враца“', /^Ход: изпращача — Враца$/.test(stTxt(tr).trim()), stTxt(tr));
    const pt = printOf(h, 'l1');
    ok('печат от реда (🖨): без „НЕВЗЕТА“, с „Ход: изпращача — Враца“', pt !== null && !/НЕВЗЕТА/.test(pt) && /Ход: изпращача — Враца/.test(pt), pt === null ? 'няма 🖨' : '');
  }
  {
    const reps = [BREP('r1')];
    const lines = [LN('l2', 'r1', { sender_response: 'send_next' })];
    const h = env(U.rec, reps, lines);
    h.w.renderStockDiff();
    const tr = row(h, 'l2');
    ok('получателят вижда реда (#sd-line-l2)', !!tr);
    ok('…без <button> с onclick sdMarkTaken', !!tr && markBtns(tr).length === 0);
    ok('…без „НЕВЗЕТА“ и без „✅ Приета“', !!tr && !/НЕВЗЕТА/.test(tr.textContent) && !/Приета/.test(tr.textContent));
    ok('…бутонът sdBsConfirmClick („✅ Прието“) е там', onclicks(tr, /^sdBsConfirmClick\(/).length === 1 &&
      /Прието/.test(onclicks(tr, /^sdBsConfirmClick\(/)[0].textContent));
    ok('…статусът е „Ход: получателя — Търговище“', /^Ход: получателя — Търговище$/.test(stTxt(tr).trim()), stTxt(tr));
  }

  section('2. Затворен ред (офис) и правилото sdCanMarkTaken');
  {
    const reps = [BREP('r1')];
    const lines = [LN('l4', 'r1', { status: 'received', sender_response: 'send_next', receiver_confirm: 'accepted',
      completed_by: 'Управител Сливен', completed_at: '2026-12-17T11:06:10Z' }),
      LN('l5', 'r1', { type: 'return', status: 'pending', sender_response: 'send_next' })];
    const h = env(U.ctl, reps, lines);
    h.w.renderStockDiff();
    const tr = row(h, 'l4');
    ok('офисът вижда затворения ред', !!tr);
    ok('…статусът е „✅ Затворено — прието от Управител Сливен · 17.12“', /✅ Затворено — прието от Управител Сливен · 17\.12/.test(stTxt(tr)), stTxt(tr));
    ok('…без sdMarkTaken и без „ПРИЕТА“ / „НЕВЗЕТА“', !!tr && markBtns(tr).length === 0 && !/ПРИЕТА|НЕВЗЕТА/.test(tr.textContent));
    ok('sdCanMarkTaken: ред between_stores С тип (офис) → false', h.w.sdCanMarkTaken(h.w.sdData.find(x => x.id === 'l5')) === false);
    const tr5 = row(h, 'l5');
    ok('ред between_stores с тип, ако е в таблицата — без sdMarkTaken и без „НЕВЗЕТА“',
      !tr5 || (markBtns(tr5).length === 0 && !/НЕВЗЕТА/.test(tr5.textContent)), tr5 ? stTxt(tr5) : 'не е в таблицата');
    const pt = printOf(h, 'l4');
    ok('печат: „✅ Затворено — прието от Управител Сливен“, без „ПРИЕТА“', pt !== null && /✅ Затворено — прието от Управител Сливен/.test(pt) && !/ПРИЕТА/.test(pt));
    ok('печат: отвореният ред — „Ход: получателя — Търговище“, без „НЕВЗЕТА“', pt !== null && /Ход: получателя — Търговище/.test(pt) && !/НЕВЗЕТА/.test(pt));
    ok('Excel/Минуси баджът (sdRowStatusBadge с посока) — „Ход:“, без бланка — „⏳ Отворен“',
      /Ход: получателя — Търговище/.test(h.w.sdRowStatusBadge(h.w.sdData.find(x => x.id === 'l5'), 'between_stores')) &&
      /⏳ Отворен/.test(h.w.sdRowStatusBadge({ id: 'z', report_id: 'няма', status: 'pending', type: null }, 'between_stores')));
  }

  section('3. Други посоки — без промяна');
  {
    const reps = [SREP('s1'), SREP('i1', { direction: 'interstore', counterpart: 'Логистичен склад Добрич' })];
    const lines = [LN('x1', 's1', { type: 'storno', status: 'pending', store_name: 'Враца', difference_category: null }),
      LN('y1', 'i1', { type: 'storno', status: 'pending', store_name: 'Враца', difference_category: null })];
    const hs = env(U.ctl, reps, lines, { tab: 'supplier' });
    hs.w.renderStockDiff();
    const tx = row(hs, 'x1');
    ok('доставчик: редът е в таблицата', !!tx);
    ok('доставчик: „✅ Приета“ с onclick sdMarkTaken', markBtns(tx).length === 1 && markBtns(tx)[0].textContent === '✅ Приета', tx ? tx.textContent.slice(0, 80) : '');
    ok('доставчик: статус „⏳ НЕВЗЕТА“', stTxt(tx).trim() === '⏳ НЕВЗЕТА', stTxt(tx));
    const px = printOf(hs, 'x1');
    ok('доставчик: печатът — „⏳ НЕВЗЕТА“', px !== null && /⏳ НЕВЗЕТА/.test(px));
    const hi = env(U.ctl, reps, lines, { tab: 'interstore' });
    hi.w.renderStockDiff();
    const ty = row(hi, 'y1');
    ok('междускладов: редът е в таблицата', !!ty);
    ok('междускладов: „✅ Приета“ с onclick sdMarkTaken', markBtns(ty).length === 1 && markBtns(ty)[0].textContent === '✅ Приета');
    ok('междускладов: статус „⏳ НЕВЗЕТА“', stTxt(ty).trim() === '⏳ НЕВЗЕТА', stTxt(ty));
  }

  ALL.forEach(x => { try { x.close(); } catch (e) {} });
  report();
})().catch(e => { console.error(e); process.exit(1); });
