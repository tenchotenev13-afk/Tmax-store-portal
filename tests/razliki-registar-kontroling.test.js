/* Разлики — групата 'controlling' пише в „🏷️ Проблемни артикули“
   (решение на Тенчо 03.12.2026; писмо на Цветелина Тенева 03.12 „Разлики от
   доставчик – Проблемни артикули“). sdPaCanWrite() приема и 'controlling',
   както 'razliki_co' / 'razliki_barcode'; логистичен склад — пак не.
   Ред от доставчик след запис в регистъра ОСТАВА ОТВОРЕН — блокът
   „✅ Приключи реда с това указание“ следва sdCanCloseInterstore (само
   междускладов) и не се разширява.

   Заредени: transport.js, bulletin.js, stock-returns.js, stock-differences.js
   — в реда от index.html (правило 8).

   а) само 'controlling', бланка към доставчик, ред wrong_barcode без запис →
      <button> „➕ В регистъра“; кликът → модалът, попълнен от реда; „Запази“
      → POST в problem_articles със source 'diff' и source_line_id; НЯМА блок
      „Приключи реда“ и НЯМА PATCH на реда;
   б) междускладов ред wrong_barcode → бутонът има; блокът „Приключи реда“ =
      sdCanCloseInterstore (за 'controlling' сам — не; за 'razliki_co' — да);
   в) без никоя от трите групи (admin) → няма <button> „➕ В регистъра“;
   г) логистичен склад с 'controlling' → няма бутон / модал;
   д) код, който вече е в регистъра → „🏷️ В регистъра“ за всички, без бутон;
   е) под-табът: само 'controlling' → „➕ Нов запис“, ✏️ и „✅ Затвори“
      (кликът на ✏️ отваря модала, „✅ Затвори“ → PATCH status closed).

   Мутационна проверка (03.12.2026, мутант върху stock-differences.js, файлът
   — върнат от копие и сверен с cmp; чистият код: exit 0, 61/61):
     М1  'controlling' не се приема в sdPaCanWrite             → 9 ❌
     М2  приема се и логистичен склад (без isLogisticsWarehouse) → 3 ❌
     М3  блокът „Приключи“ без sdCanCloseInterstore (и на доставчик) → 7 ❌
   Всички — exit 1.

   Пускане:  node tests/razliki-registar-kontroling.test.js .
*/
process.env.TZ = 'Europe/Sofia';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, realClick, ticks } = H;

const WH = 'Логистичен склад Търговище';
const U = {
  cveti: { id: 'u-ct', email: 'c.teneva@temax.bg', display_name: 'Цветелина Тенева', role: 'admin', store_name: 'Централен офис' },
  acc:   { id: 'u-ac', email: 'ctrl2@temax.bg', display_name: 'Друг Контролинг', role: 'accounting', store_name: 'Централен офис', assigned_stores: [] },
  migl:  { id: 'u-mp', email: 'm.pavlova@temax.bg', display_name: 'Миглена Павлова', role: 'accounting', store_name: 'Централен офис', assigned_stores: [] },
  admin: { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' },
  wh:    { id: 'u-wh', email: 'wh@temax.bg', display_name: 'Склад Търговище', role: 'logistics', store_name: WH },
  store: { id: 'u-st', email: 'karlovo@temax.bg', display_name: 'Управител Карлово', role: 'manager', store_name: 'Карлово' }
};
const DBU = [
  { id: 'u-ct', notify_groups: ['controlling'], is_regional: false, assigned_stores: [] },
  { id: 'u-ac', notify_groups: ['controlling'], is_regional: false, assigned_stores: [] },
  { id: 'u-mp', notify_groups: ['controlling', 'razliki_co'], is_regional: false, assigned_stores: [] },
  { id: 'u-adm', notify_groups: [], is_regional: false, assigned_stores: [] },
  { id: 'u-wh', notify_groups: ['controlling'], is_regional: false, assigned_stores: [] },
  { id: 'u-st', notify_groups: [], is_regional: false, assigned_stores: [] }
];
const pa = (id, code, name, extra) => Object.assign({ id, material_code: code, material_name: name, reads_as_code: null, reads_as_name: null,
  store_action: 'за преналепяне', note: null, photos: [], valid_from: '2026-11-20', status: 'active', source: 'seed' }, extra || {});
const PA = [
  pa('p1', '62081', 'СТОЛ PVC MEGA БЯЛ'),
  pa('p2', '93601', 'АРТИКУЛ В РЕГИСТЪРА'),
  pa('p9', '11111', 'СТАР ЗАПИС', { status: 'closed', closed_by: 'Миглена Павлова', closed_at: '2026-11-01T10:00:00Z' })
];
const REPS = [
  { id: 'r1', direction: 'interstore', store_name: 'Карлово', counterpart: WH, document_number: 'D1', doc_date: '2026-12-02', submitted_by: 'Карлово', general_comment: '', photos: [], reviewed: false, created_at: '2026-12-02T08:00:00Z' },
  { id: 'r2', direction: 'supplier', store_name: 'Карлово', counterpart: 'ТЕСИ ООД', document_number: 'D2', doc_date: '2026-12-03', submitted_by: 'Карлово', general_comment: '', photos: [], reviewed: false, created_at: '2026-12-03T08:00:00Z' }
];
const ln = (id, rid, code, cat, extra) => Object.assign({ id, report_id: rid, store_name: 'Карлово', supplier: rid === 'r1' ? WH : 'ТЕСИ ООД', material_code: code,
  material_name: 'АРТ ' + id, quantity: 2, unit: 'бр', difference_category: cat, type: null, status: 'new', comment: null,
  warehouse_response: null, store_response: null, attachments: [] }, extra || {});
const LINES = [
  ln('s1', 'r2', '55555', 'wrong_barcode', { comment: 'баркодът чете друг' }), /* доставчик, няма запис → бутон */
  ln('s2', 'r2', '93601', 'wrong_barcode'),                                    /* доставчик, код в регистъра → надпис */
  ln('i1', 'r1', '77777', 'wrong_barcode'),                                    /* междускладов, няма запис → бутон */
  ln('i2', 'r1', '62081', 'wrong_barcode')                                     /* междускладов, код в регистъра → надпис */
];
const DIR_OF = { s1: 'supplier', s2: 'supplier', i1: 'interstore', i2: 'interstore' };

const settle = async () => { for (let i = 0; i < 8; i++) await ticks(); };
const clone = x => JSON.parse(JSON.stringify(x));

function env(user) {
  return boot({
    modules: ['transport.js', 'bulletin.js', 'stock-returns.js', 'stock-differences.js'],
    user, confirm: true,
    data: {
      stock_differences: clone(LINES), differences_reports: clone(REPS), stock_returns: [], product_catalog: [], suppliers: [],
      transport_orders: [], stock_diff_swaps: [], users: DBU, storno_notes: [], storno_note_replies: [],
      contacts: [{ name: WH }, { name: 'ТЕСИ ООД' }],
      problem_articles: () => clone(PA)
    }
  });
}
async function open(h) {
  h.w.sdView = 'reports';
  h.w.loadStockDiff(); await settle();
  h.w.sdShowDone = { r1: true, r2: true };
  h.w.renderStockDiff(); await settle();
}
const row = (h, id) => {
  if (h.w.sdDirTabsActive() && h.w.sdView === 'reports' && h.w.sdDirTab !== DIR_OF[id]) { h.w.sdDirTab = DIR_OF[id]; h.w.renderStockDiff(); }
  return Array.prototype.find.call(h.doc.querySelectorAll('[id^="diff-rep-"] tr'), tr => {
    const td = tr.querySelectorAll('td')[1]; return td && td.textContent.indexOf('АРТ ' + id) === 0;
  }) || null;
};
/* Само <button> — надписът „🏷️ В регистъра“ е <span>. */
const addBtn = (h, id) => { const r = row(h, id); return r ? Array.prototype.find.call(r.querySelectorAll('button'), b => /В регистъра/.test(b.textContent)) || null : null; };
const label = (h, id) => { const r = row(h, id); return r ? r.querySelector('.sd-pa-in') : null; };
const paPosts = h => h.calls.post.filter(p => p.table === 'problem_articles');
const sdPatches = h => h.calls.patch.filter(p => p.table === 'stock_differences');
const findLine = (h, id) => h.w.sdData.filter(x => x.id === id)[0];
const findRep = (h, id) => h.w.diffReports.filter(x => x.id === id)[0];

(async function run() {

  section('а) само controlling — ред от доставчик → регистъра, редът остава отворен');
  for (const [name, u] of [['Цвети (admin + controlling)', U.cveti], ['accounting + controlling', U.acc]]) {
    const h = env(u);
    await open(h);
    ok(name + ': sdPaCanWrite() = true', h.w.sdPaCanWrite() === true);
    const b = addBtn(h, 's1');
    ok(name + ': s1 (доставчик) — <button> „➕ В регистъра“', !!b && b.tagName === 'BUTTON');
    ok(name + ': s1 — без надпис', !label(h, 's1'));
    if (!b) { h.close(); continue; }
    realClick(h.w, b); await ticks();
    const v = id => (h.doc.getElementById(id) || {}).value;
    ok(name + ': модалът е отворен', !!h.doc.getElementById('sdpa-ov'));
    ok(name + ': попълнен от реда (код, име, бележка)', v('sdpa-code') === '55555' && v('sdpa-name') === 'АРТ s1' && v('sdpa-note') === 'баркодът чете друг',
      JSON.stringify([v('sdpa-code'), v('sdpa-name'), v('sdpa-note')]));
    ok(name + ': НЯМА блок „Приключи реда“', !h.doc.getElementById('sdpa-close-box') && !/Приключи реда/.test(h.doc.getElementById('sdpa-ov').textContent));
    realClick(h.w, h.doc.getElementById('sdpa-save')); await settle();
    const p = paPosts(h)[0];
    ok(name + ': точно 1 POST в problem_articles', paPosts(h).length === 1, String(paPosts(h).length));
    ok(name + ': source diff, source_line_id = s1, код 55555, active', !!p && p.body.source === 'diff' && p.body.source_line_id === 's1' &&
      p.body.material_code === '55555' && p.body.status === 'active' && p.body.created_by === u.display_name, p && JSON.stringify(p.body));
    ok(name + ': НЯМА PATCH на реда (stock_differences)', sdPatches(h).length === 0, JSON.stringify(sdPatches(h)));
    ok(name + ': модалът е затворен след запис', !h.doc.getElementById('sdpa-ov'));
    h.close();
  }

  section('б) междускладов ред — бутонът има; „Приключи реда“ = sdCanCloseInterstore');
  for (const [name, u, expectBox] of [['само controlling (Цвети)', U.cveti, false], ['razliki_co (Миглена)', U.migl, true]]) {
    const h = env(u);
    await open(h);
    const b = addBtn(h, 'i1');
    ok(name + ': i1 (междускладов) — <button> „➕ В регистъра“', !!b);
    const can = h.w.sdCanCloseInterstore(findLine(h, 'i1'), findRep(h, 'r1'));
    ok(name + ': sdCanCloseInterstore(i1) = ' + expectBox, can === expectBox, String(can));
    if (b) {
      realClick(h.w, b); await ticks();
      const box = h.doc.getElementById('sdpa-close-box');
      ok(name + ': блокът „Приключи реда“ ' + (expectBox ? 'има' : 'няма') + ' (= sdCanCloseInterstore)', !!box === can && !!box === expectBox);
      h.doc.getElementById('sdpa-ov').remove();
    }
    /* Ред от доставчик — блокът никога (и за razliki_co). */
    const bs = addBtn(h, 's1');
    if (bs) {
      realClick(h.w, bs); await ticks();
      ok(name + ': s1 (доставчик) — без блок „Приключи реда“', !h.doc.getElementById('sdpa-close-box'));
      h.doc.getElementById('sdpa-ov').remove();
    } else ok(name + ': s1 — бутонът липсва', false);
    ok(name + ': sdPaCloseCandidates(s1, r2) — празно', h.w.sdPaCloseCandidates(findLine(h, 's1'), findRep(h, 'r2')).length === 0);
    h.close();
  }

  section('в) без никоя от трите групи (admin) — няма <button>');
  {
    const h = env(U.admin);
    await open(h);
    ok('admin: sdPaCanWrite() = false', h.w.sdPaCanWrite() === false);
    ['s1', 'i1'].forEach(id => ok('admin: ' + id + ' — няма <button> „➕ В регистъра“', !!row(h, id) && !addBtn(h, id)));
    h.close();
  }
  {
    const h = env(U.store);
    await open(h);
    ok('обект: s1 — няма <button>', !!row(h, 's1') && !addBtn(h, 's1'));
    h.close();
  }

  section('г) логистичен склад с controlling — няма бутон');
  {
    const h = env(U.wh);
    await open(h);
    ok('склад: групите на sdMe съдържат controlling', (h.w.sdMe.groups || []).indexOf('controlling') >= 0, JSON.stringify(h.w.sdMe.groups));
    ok('склад: sdPaCanWrite() = false', h.w.sdPaCanWrite() === false);
    ok('склад: sdPaLineHtml(s1 / i1) — без бутон', !/<button/.test(h.w.sdPaLineHtml(LINES[0])) && !/<button/.test(h.w.sdPaLineHtml(LINES[2])));
    const all = Array.prototype.filter.call(h.doc.querySelectorAll('button'), b => /openSDPaFromLine/.test(b.getAttribute('onclick') || ''));
    ok('склад: 0 бутона „➕ В регистъра“ на екрана', all.length === 0, String(all.length));
    h.w.openSDPaFromLine('i1'); await ticks();
    ok('склад: openSDPaFromLine направо — без модал', !h.doc.getElementById('sdpa-ov'));
    h.close();
  }

  section('д) код вече в регистъра — „🏷️ В регистъра“ за всички, без бутон');
  for (const [name, u] of [['Цвети', U.cveti], ['Миглена', U.migl], ['admin', U.admin], ['обект', U.store]]) {
    const h = env(u);
    await open(h);
    ['s2', 'i2'].forEach(id => {
      const l = label(h, id);
      ok(name + ': ' + id + ' — надпис „🏷️ В регистъра“, не <button>', !!l && /🏷️ В регистъра/.test(l.textContent) && l.tagName !== 'BUTTON' && !l.closest('button'));
      ok(name + ': ' + id + ' — без бутон', !addBtn(h, id));
    });
    h.close();
  }

  section('е) под-табът — само controlling: „➕ Нов запис“, ✏️, „✅ Затвори“');
  {
    const h = env(U.cveti);
    h.w.loadStockDiff(); await settle();
    realClick(h.w, h.doc.querySelector('button[data-sd-view="problems"]')); await settle();
    ok('„➕ Нов запис“ — има', !!h.doc.getElementById('sd-pa-new'));
    const edits = h.doc.querySelectorAll('#sd-pa-body button.sd-pa-edit'), closes = h.doc.querySelectorAll('#sd-pa-body button.sd-pa-close');
    ok('✏️ на 2-та активни записа', edits.length === 2, String(edits.length));
    ok('„✅ Затвори“ на 2-та активни записа', closes.length === 2 && /Затвори/.test(closes[0].textContent), String(closes.length));
    realClick(h.w, h.doc.getElementById('sd-pa-new')); await ticks();
    ok('„➕ Нов запис“ → модалът', !!h.doc.getElementById('sdpa-ov') && /Нов проблемен артикул/.test(h.doc.getElementById('sdpa-ov').textContent));
    h.doc.getElementById('sdpa-ov').remove();
    realClick(h.w, edits[0]); await ticks();
    ok('✏️ → модал за редакция', !!h.doc.getElementById('sdpa-ov') && /✏️ Проблемен артикул/.test(h.doc.getElementById('sdpa-ov').textContent));
    h.doc.getElementById('sdpa-ov').remove();
    const cid = closes[0].getAttribute('data-id');
    realClick(h.w, h.doc.querySelector('#sd-pa-body button.sd-pa-close[data-id="' + cid + '"]')); await settle();
    const pp = h.calls.patch.filter(p => p.table === 'problem_articles');
    ok('„✅ Затвори“ → 1 PATCH status closed, closed_by Цвети', pp.length === 1 && pp[0].body.status === 'closed' && pp[0].body.closed_by === 'Цветелина Тенева', JSON.stringify(pp));
    h.close();
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
