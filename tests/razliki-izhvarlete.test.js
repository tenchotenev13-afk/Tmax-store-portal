/* Разлики към доставчици — пето решение „🗑️ Изхвърлете“ (type 'dispose').
   Сесия razliki-izhvarlete, 30.12.2026; решение на Тенчо по имейл на Цвети:
   стоката вече е изписана, обектът няма ход, редът се приключва с решението.

   а) бутонът е при ВСЯКА категория на доставчик; не е при Сторна; вижда го
      само който решава (не обектът, не складът, не ЦО зрител);
   б) истински клик → line_resolve, запис taken + completed_* = кой е натиснал;
      редът е приключен, не е в „Чакащи“; бланката се затваря, няма „За връщане“;
   в) обектът: „ИЗХВЪРЛЕНА“ в картата и в „Решени редове“, без нито един
      бутон за промяна (само печат); не е „чака вас“; чипът му е скрит;
   г) чипът „🗑️ Изхвърляне (N)“ брои и филтрира;
   д) Excel и печат дават думата;
   е) записът падне → червен тост, бутоните остават, редът не е приключен;
   ж) модалът ✏️: записът на такъв ред не променя типа; смяна от „Изхвърлете“
      отваря реда (pending, без completed_*); доставчик — опцията я има, Сторна — не;
   з) правилата за „дължимо от обекта“: rules.js и копията в двете едж функции;
   и) SQL: up и down се различават само по 'dispose'.

   Мутационна проверка (30.12.2026, всяка в отделно копие; чистият код — exit 0):
     М1 бутонът само при увредена стока → 12 ❌
     М2 обектът вижда бутона → 2 ❌
     М3 dispose дължим от обекта в rules.js → 2 ❌
     М4 / М5 същото в send-scheduled-report / bulletin-notify → 1 ❌ / 1 ❌
     М6 решението остава pending → 1 ❌
     М7 обектът не вижда реда в „Решени редове“ → 2 ❌
     М8 обектът има ✏️ на реда → 1 ❌
     М9 изборът от модала не приключва реда → 2 ❌
     М10 смяна от „Изхвърлете“ пази стария „кой / кога“ → 1 ❌
     М11 чипът брои друг тип → 1 ❌
     М12 думата остава „Взета“ → 5 ❌
   Оцелели: няма.

   Пускане:  node tests/razliki-izhvarlete.test.js .
*/
'use strict';
process.env.TZ = 'Europe/Sofia';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, realClick, ticks } = H;
const ROOT = process.argv[2] || path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');

const STORE = 'Шумен';
const U = {
  cveti: { id: 'u-c', email: 'ctrl@x', display_name: 'Контролинг', role: 'admin', store_name: 'Централен офис' },
  acc: { id: 'u-a', email: 'acc@x', display_name: 'Счетоводител', role: 'accounting', store_name: 'Централен офис' },
  viewer: { id: 'u-v', email: 'v@x', display_name: 'Снабдяване', role: 'supply', store_name: 'Централен офис' },
  wh: { id: 'u-w', email: 'w@x', display_name: 'Склад', role: 'logistics', store_name: 'Логистичен склад Търговище' },
  store: { id: 'u-s', email: 's@x', display_name: 'Управител Шумен', role: 'manager', store_name: STORE }
};
const REP = { id: 'r1', direction: 'supplier', store_name: STORE, counterpart: 'ДОСТАВЧИК', document_number: '180534244',
  doc_date: '2026-12-29', submitted_by: 'Управител Шумен', general_comment: '', photos: [], reviewed: false, created_at: '2026-12-29T08:00:00Z' };
const line = (id, o) => Object.assign({ id, report_id: 'r1', store_name: STORE, supplier: 'ДОСТАВЧИК', material_code: '3036' + id,
  material_name: 'АРТ-' + id, quantity: 1, quantity_supplier_doc: 1, quantity_received: 1, unit: 'бр', order_number: '4100215444',
  difference_category: 'damaged', type: null, status: 'new', attachments: [], comment: 'Увредена стока / липсват части' }, o || {});
const DISPOSED = { type: 'dispose', status: 'taken', resolved_by: 'Контролинг', resolved_at: '2026-12-30T12:00:00Z',
  completed_by: 'Контролинг', completed_at: '2026-12-30T12:00:00Z' };
const clone = x => JSON.parse(JSON.stringify(x));
const settle = async () => { for (let i = 0; i < 8; i++) await ticks(); };

async function open(user, lines, o) {
  o = o || {};
  const rep = Object.assign({}, REP, o.rep || {});
  const db = { lines: clone(lines), reps: [rep] };
  const h = boot({ modules: ['transport.js', 'stock-returns.js', 'stock-differences.js'], user, confirm: true, fail: o.fail,
    data: { stock_differences: () => clone(db.lines), differences_reports: () => clone(db.reps), stock_returns: [], product_catalog: [],
      suppliers: [], transport_orders: [], stock_diff_swaps: [], users: [], contacts: [], storno_notes: [], storno_note_replies: [] } });
  h.db = db;
  h.w.sdData = clone(lines); h.w.diffReports = [clone(rep)]; h.w.sdSwaps = [];
  h.w.sdFilter = 'all'; h.w.sdTypeFilter = 'all'; h.w.sdStoreFilter = ''; h.w.sdSearch = '';
  h.w.sdDirTab = rep.direction; h.w.sdView = o.view || 'reports';
  await settle();
  h.w.sdView = o.view || 'reports';
  h.w.renderStockDiff();
  return h;
}
const btnsOf = (h, id) => Array.from(h.doc.querySelectorAll('#mod-stock-diff button'))
  .filter(b => b.dataset.id === id && /resolveDiffLine/.test(b.getAttribute('onclick') || ''));
const disposeBtn = (h, id) => btnsOf(h, id).find(b => /'dispose'/.test(b.getAttribute('onclick')));
const tr = (h, id) => h.doc.getElementById('sd-line-' + id);
const chip = (h, f) => Array.from(h.doc.querySelectorAll('#mod-stock-diff button[onclick^="setSDTypeFilter"]')).find(b => b.dataset.f === f);
const linePatch = h => h.calls.patch.filter(p => /stock_differences/.test(p.url)).map(p => p.body);

(async () => {
  section('а) бутонът');
  const CATS = ['damaged', 'undelivered', 'excess', 'wrong_item', 'wrong_barcode', 'pack_mismatch', null];
  const LC = CATS.map((c, i) => line('c' + i, { difference_category: c }));
  for (const who of ['cveti', 'acc']) {
    const h = await open(U[who], LC);
    CATS.forEach((c, i) => ok(who + ': бутон при категория ' + c, !!disposeBtn(h, 'c' + i) && disposeBtn(h, 'c' + i).textContent === '🗑️ Изхвърлете'));
  }
  for (const who of ['store', 'wh', 'viewer']) {
    const h = await open(U[who], LC);
    ok(who + ': няма бутон', !/Изхвърлете/.test(h.doc.getElementById('mod-stock-diff').innerHTML) && !btnsOf(h, 'c0').length);
  }
  const hw = await open(U.cveti, [line('c0')], { rep: { direction: 'wrong_receipt' } });
  ok('Сторна: няма бутон', btnsOf(hw, 'c0').length > 0 && !disposeBtn(hw, 'c0'));

  section('б) клик → приключен с решението');
  let h = await open(U.cveti, [line('1')]);
  realClick(h.w, disposeBtn(h, '1'));
  await settle();
  ok('действието е line_resolve с dispose', h.calls.razliki.some(b => b.action === 'line_resolve' && b.type === 'dispose' && b.id === '1'));
  const p = linePatch(h)[0] || {};
  ok('taken + кой / кога е натиснал', p.type === 'dispose' && p.status === 'taken' && p.completed_by === 'Контролинг' && !!p.completed_at &&
    p.resolved_by === 'Контролинг' && p.completed_at === p.resolved_at, JSON.stringify(p));
  ok('количеството не се пипа', !('quantity' in p));
  ok('бланката се затваря', h.calls.patch.some(x => /differences_reports/.test(x.url) && x.body.reviewed === true));
  ok('няма запис в „За връщане“', !h.calls.post.some(x => /stock_returns/.test(x.url || '')));
  const L2 = [line('1', DISPOSED), line('2', { type: 'writein', status: 'pending' })];
  h = await open(U.cveti, L2, { view: 'rows', rep: { reviewed: true } });
  ok('приключен: sdIsClosed, не чака отметка', h.w.sdIsClosed(L2[0]) && !h.w.sdRowAwaitsMark(L2[0]));
  ok('редът не е в „Чакащи“, а в „Приключени“', h.w.sdTableRows({ status: 'pending' }).map(r => r.id).join() === '2' &&
    h.w.sdTableRows({ status: 'taken' }).map(r => r.id).join() === '1');
  ok('таблицата: „🗑️ ИЗХВЪРЛЕНА“', /🗑️ ИЗХВЪРЛЕНА/.test(tr(h, '1').querySelector('.sd-st').textContent));
  ok('таблицата: няма бутон за втора стъпка', !/sdMarkTaken/.test(tr(h, '1').innerHTML));

  section('в) обектът — само статус');
  h = await open(U.store, L2);
  const c = h.doc.getElementById('diff-rep-r1');
  ok('карта: „ИЗХВЪРЛЕНА“', !!c && /🗑️ ИЗХВЪРЛЕНА/.test(c.textContent));
  h = await open(U.store, L2, { view: 'rows', rep: { reviewed: true } });
  ok('„Решени редове“: редът се вижда', !!tr(h, '1') && /🗑️ ИЗХВЪРЛЕНА/.test(tr(h, '1').textContent));
  const bs = tr(h, '1') ? Array.from(tr(h, '1').querySelectorAll('button')).map(b => b.getAttribute('onclick')) : ['няма ред'];
  ok('единственият бутон на реда е печатът', bs.length === 1 && /loadDiffPrint/.test(bs[0]), bs.join(' | '));
  ok('чакащото Заприхождаване — с бутона си, както досега', /sdMarkTaken/.test(tr(h, '2').innerHTML));
  ok('не е ход на обекта (sdStoreMustAct)', !h.w.sdStoreMustAct(L2[0]) && !h.w.sdStoreMustAct(Object.assign({}, L2[0], { status: 'pending' })));
  ok('чипът „Изхвърляне“ е скрит като „Не са фактурирани“', !chip(h, 'dispose') && !!chip(h, 'writein'));

  section('г) чипът');
  const L3 = L2.concat([line('3', DISPOSED), line('4', { type: 'not_invoiced', status: 'pending' })]);
  h = await open(U.cveti, L3, { view: 'rows', rep: { reviewed: true } });
  ok('„🗑️ Изхвърляне (2)“', !!chip(h, 'dispose') && chip(h, 'dispose').textContent === '🗑️ Изхвърляне (2)');
  ok('стои веднага след „Не са фактурирани (1)“', chip(h, 'dispose').previousElementSibling === chip(h, 'not_invoiced') && /\(1\)/.test(chip(h, 'not_invoiced').textContent));
  ok('чакащ „Не са фактурирани“ — и „🗑️ Изхвърлете“ в таблицата', !!disposeBtn(h, '4') && btnsOf(h, '4').length === 3);
  realClick(h.w, chip(h, 'dispose'));
  ok('клик → само двата реда', !!tr(h, '1') && !!tr(h, '3') && !tr(h, '2') && !tr(h, '4'));
  ok('чиповете по статус говорят за изхвърляне', /🗑️ Изхвърлена \(2\)/.test(h.doc.getElementById('mod-stock-diff').textContent));

  section('д) Excel и печат');
  const aoa = h.w.sdExcelRows([L3[0]]);
  const col = n => aoa[1][aoa[0].indexOf(n)];
  ok('Excel „Статус“ = ИЗХВЪРЛЕНА', col('Статус') === 'ИЗХВЪРЛЕНА', JSON.stringify(aoa));
  ok('Excel: типът е дума, не „dispose“', aoa[1].indexOf('Изхвърляне') >= 0 && aoa[1].indexOf('dispose') < 0);
  h.w.loadDiffPrint('r1');
  await settle();
  const pr = h.doc.getElementById('mod-print').textContent;
  ok('печат: „🗑️ ИЗХВЪРЛЕНА“ и типът', /🗑️ ИЗХВЪРЛЕНА/.test(pr) && /🗑️ Изхвърляне/.test(pr) && !/dispose/.test(pr));

  section('е) паднал запис');
  h = await open(U.cveti, [line('1')], { fail: { PATCH: u => /stock_differences/.test(u) } });
  const toasts = []; const ot = h.w.toast; h.w.toast = (m, col2) => { toasts.push([m, col2]); return ot(m, col2); };
  realClick(h.w, disposeBtn(h, '1'));
  await settle();
  ok('червен тост „Грешка при запис“', toasts.some(t => /Грешка при запис/.test(t[0]) && t[1] === '#dc2626'), JSON.stringify(toasts));
  ok('няма зелено „Записано“', !toasts.some(t => /✅/.test(t[0])));
  h.w.renderStockDiff();
  ok('редът остава нерешен, с петте бутона', !h.w.sdData[0].type && h.w.sdData[0].status === 'new' && btnsOf(h, '1').length === 5);

  section('ж) модалът ✏️');
  h = await open(U.cveti, L2, { view: 'rows', rep: { reviewed: true } });
  h.w.openSDModal('1'); await settle();
  const sel = () => h.doc.getElementById('sd-type');
  ok('отваря се на „🗑️ Изхвърлете“', sel().value === 'dispose' && sel().selectedOptions[0].textContent === '🗑️ Изхвърлете');
  ok('статусът е заключен, с обяснение', h.doc.getElementById('sd-status').disabled && !!h.doc.querySelector('[data-dispose-locked]'));
  h.w.submitSD(); await settle();
  let b = linePatch(h).pop() || {};
  ok('запис без промяна: пак dispose / taken', b.type === 'dispose' && b.status === 'taken', JSON.stringify(b));
  h = await open(U.cveti, L2, { view: 'rows', rep: { reviewed: true } });
  h.w.openSDModal('1'); await settle(); sel().value = 'writein'; h.w.submitSD(); await settle();
  b = linePatch(h).pop() || {};
  ok('смяна → Заприхождаване: чака обекта, без стар „кой / кога“', b.type === 'writein' && b.status === 'pending' && b.completed_by === null && b.completed_at === null, JSON.stringify(b));
  h = await open(U.cveti, L2, { view: 'rows', rep: { reviewed: true } });
  h.w.openSDModal('2'); await settle(); sel().value = 'dispose'; h.w.submitSD(); await settle();
  b = linePatch(h).pop() || {};
  ok('избор на „Изхвърлете“ от модала → приключен', b.type === 'dispose' && b.status === 'taken' && b.completed_by === 'Контролинг', JSON.stringify(b));
  h = await open(U.cveti, [line('9', { type: 'storno', status: 'taken' })], { view: 'rows', rep: { reviewed: true, direction: 'wrong_receipt' } });
  h.w.openSDModal('9'); await settle();
  ok('Сторна: опцията я няма', !sel().querySelector('option[value="dispose"]'));

  section('з) „дължимо от обекта“ — сървърът и копията');
  const R = (() => {
    const raw = read('supabase/functions/razliki-api/rules.js');
    const names = raw.match(/^export\s*\{([\s\S]*?)\}/m)[1].split(',').map(x => x.trim()).filter(Boolean);
    const sb = {};
    require('vm').runInNewContext(raw.replace(/^export\s*\{[\s\S]*?\};?\s*$/m, '') + '\nthis.R={' + names.join(',') + '};', sb);
    return sb.R;
  })();
  const pend = line('p', { type: 'dispose', status: 'pending' });
  [U.store, U.cveti].forEach(u => ok('rules.js: ' + u.role + ' не отбелязва dispose (и при pending)', R.rzCanMarkTaken(u, pend, REP, false) === false));
  ok('rules.js: Заприхождаване — отбелязва се, както досега', R.rzCanMarkTaken(U.store, line('p', { type: 'writein', status: 'pending' }), REP, false) === true);
  const back = R.rzResolvePatch(U.cveti, line('1', DISPOSED), 'writein', { nowIso: 'T' }).patch;
  ok('rules.js: смяна ОТ dispose с бутона — pending, следата се маха', back.status === 'pending' && back.completed_by === null && back.completed_at === null);
  const SV = R.rzLineSave(U.cveti, line('1', { type: 'missing', status: 'taken', completed_by: 'Стар', completed_at: 'С' }), REP,
    { store_name: STORE, material_name: 'А', type: 'dispose', status: 'taken' }, { nowIso: 'T' }).patch;
  ok('rules.js: приключен друг тип → dispose: кой / кога са новите', SV.completed_by === 'Контролинг' && SV.completed_at === 'T');
  ok('rules.js: dispose при Сторна през модала → отказ', !!R.rzLineSave(U.cveti, line('1'), { id: 'x', direction: 'wrong_receipt' },
    { store_name: STORE, material_name: 'А', type: 'dispose' }, { nowIso: 'T' }).error);
  ['bulletin-notify', 'send-scheduled-report'].forEach(f => {
    const s = read('supabase/functions/' + f + '/index.ts');
    const fns = ['sdIsClosed', 'sdIsTaken', 'sdIsCompleted', 'sdRowAwaitsMark', 'sdStatusWords'].map(n => {
      const i = s.indexOf('\nfunction ' + n + '('); return i < 0 ? '' : s.slice(i, /\}\n/.test(s.slice(i, s.indexOf('\n', i + 1) + 1)) ? s.indexOf('\n', i + 1) : s.indexOf('\n}', i) + 2);
    }).join('\n');
    const X = {};
    require('vm').runInNewContext("var SD_CLOSED_STATUSES=['received','taken','capitalized','completed'];" + fns +
      '\nthis.a=sdRowAwaitsMark;this.w=typeof sdStatusWords==="function"?sdStatusWords:null;', X);
    ok(f + ': dispose не е дължим', X.a({ type: 'dispose', status: 'pending' }) === false && X.a({ type: 'writein', status: 'pending' }) === true);
    if (X.w) ok(f + ': думата е „Изхвърлена“', X.w('dispose').taken === 'Изхвърлена');
  });

  section('и) SQL');
  const code = f => read(f).split('\n').filter(l => !/^--/.test(l)).join('\n');
  const up = code('razliki-izhvarlete-schema.sql'), down = code('razliki-izhvarlete-schema-down.sql');
  ok("up = down + 'dispose', нищо друго", up !== down && up.replace(", 'dispose')", ')') === down);
  ok('само една функция, без пипане на права и таблици', (up.match(/create or replace function/gi) || []).length === 1 && !/\b(grant|revoke|alter table|drop)\b/i.test(up));

  report();
})().catch(e => { console.error(e); process.exit(1); });
