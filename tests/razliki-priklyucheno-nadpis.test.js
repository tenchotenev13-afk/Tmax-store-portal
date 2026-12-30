/* Разлики — приключеният междускладов ред изглежда приключен (сесия
   razliki-priklyucheno-nadpis, 30.12.2026; повод: Меги 16.12 и 29.12).

   а) received ред → „✅ Приключено · кой · кога“, без „📬 Получено“;
   б) междускладова бланка 2/2 → „✅ Приключена“; 1/2 и 0/2 → „📬 N/2 потвърдени“;
      складът не вижда насочения ред: 1/1 видими при отворен скрит ред —
      НЕ е „Приключена“; затвори ли се и той — е;
   в) бланка между обекти 2/2 → „📬 2/2 затворени“;
   г) приключен от ЦО (sdClosedByCO) → само „✅ Приключено от …“;
   д) таблицата „Решени редове“: received → „📬 ПРИЕТА“ + „кой · кога“ (и при
      приключен от ЦО); Excel „Статус“ — без промяна;
   е) без completed_by → само „📬 ПРИЕТА“; без completed_at → само кой;
   ж) ред „Между обекти“ и отворен ред → без втори ред;
   з) складът затваря ред с истински клик → надписът в картата се сменя.

   Мутационна проверка (30.12.2026, върху stock-differences.js, файлът върнат
   и сверен с cmp; чистият код — exit 0):
     М1 „📬 Получено“ върнато → exit 1, 8 ❌
     М2 „Приключена“ при doneCount < totalCount → exit 1, 13 ❌
     М3 „Приключена“ и при repIsBs → exit 1, 2 ❌
     М4 без проверката за скрит от склада ред → exit 1, 1 ❌
     М5 без клона sdClosedByCO → exit 1, 2 ❌
     М6 таблицата без втория ред → exit 1, 4 ❌
     М7 втори ред и при „Между обекти“ → exit 1, 1 ❌
     М8 вторият ред в самия sdRowStatusBadge (Excel) → exit 1, 3 ❌
   Оцелели: няма.

   Пускане:  node tests/razliki-priklyucheno-nadpis.test.js .
*/
'use strict';
process.env.TZ = 'Europe/Sofia';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, realClick, ticks } = H;

const WH = 'Логистичен склад Търговище';
const STORE = 'Дупница';
const U = {
  admin: { id: 'u-adm', email: 'adm@x', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' },
  wh: { id: 'u-wh', email: 'wh@x', display_name: 'Логистика 2', role: 'logistics', store_name: WH },
  store: { id: 'u-st', email: 'st@x', display_name: 'Управител Дупница', role: 'manager', store_name: STORE }
};
const rep = (dir) => ({ id: 'r1', direction: dir || 'interstore', store_name: STORE, counterpart: dir ? 'Враца' : WH,
  document_number: '180525111', doc_date: '2026-12-03', submitted_by: STORE, general_comment: '', photos: [],
  reviewed: false, created_at: '2026-12-03T08:00:00Z' });
const line = (id, extra) => Object.assign({ id, report_id: 'r1', store_name: STORE, supplier: WH, material_code: 'S' + id,
  material_name: 'АРТ ' + id, quantity: 2, unit: 'бр', difference_category: 'excess', type: null, status: 'new',
  warehouse_response: null, store_response: null, attachments: [] }, extra || {});
const AT = '2026-12-04T05:20:42.973Z';
const DONE = { status: 'received', warehouse_response: 'return', store_response: 'sap_done', completed_by: 'Логистика 2', completed_at: AT };
const CO = Object.assign({}, DONE, { completed_by: 'Меги', resolution_comment: 'Решено' });
const settle = async () => { for (let i = 0; i < 8; i++) await ticks(); };
const clone = x => JSON.parse(JSON.stringify(x));

async function open(user, lines, r) {
  const h = boot({
    modules: ['transport.js', 'stock-returns.js', 'stock-differences.js'], user, confirm: true,
    data: { stock_differences: clone(lines), stock_returns: [], product_catalog: [], suppliers: [], transport_orders: [],
      stock_diff_swaps: [], users: [], contacts: [], differences_reports: [clone(r || rep())], storno_notes: [], storno_note_replies: [] }
  });
  h.w.pushInterstoreDiff = () => Promise.resolve({ ok: true });
  h.w.sdData = clone(lines);
  h.w.diffReports = [clone(r || rep())];
  h.w.sdSwaps = [];
  h.w.sdFilter = 'all'; h.w.sdTypeFilter = 'all'; h.w.sdStoreFilter = ''; h.w.sdSearch = '';
  h.w.sdDirTab = (r || rep()).direction; h.w.sdView = 'reports';
  h.w.sdShowDone = { r1: true };
  await settle();
  h.w.renderStockDiff();
  return h;
}
const card = h => h.doc.getElementById('diff-rep-r1');
const text = h => card(h) ? card(h).textContent : '';
const row = (h, id) => Array.from(card(h) ? card(h).querySelectorAll('tr') : []).find(tr => tr.textContent.indexOf('АРТ ' + id) >= 0);
/* Значката е единственият span с title за редовете на бланката. */
const badge = h => Array.from(card(h) ? card(h).querySelectorAll('span[title]') : [])
  .find(s => /редове (от|в) /i.test(s.getAttribute('title')));

(async function () {
  section('а) Ред: „✅ Приключено · кой · кога“');
  for (const [name, u] of [['офис', U.admin], ['склад', U.wh], ['обект', U.store]]) {
    const h = await open(u, [line('a1', DONE), line('a2')]);
    const t = row(h, 'a1') ? row(h, 'a1').textContent : '';
    ok(name + ': кой и кога', t.indexOf('✅ Приключено · Логистика 2 · ' + h.w.sdFmtDateTime(AT)) >= 0, t);
    ok(name + ': без „📬 Получено“', !!t && t.indexOf('📬 Получено') < 0, t);
    ok(name + ': отвореният ред — без „Приключено“', !!row(h, 'a2') && row(h, 'a2').textContent.indexOf('✅ Приключено') < 0);
    h.close();
  }
  {
    const h = await open(U.admin, [line('a1', { status: 'received', warehouse_response: 'sent', store_response: 'accepted' })]);
    const t = row(h, 'a1') ? row(h, 'a1').textContent : '';
    ok('без кой / кога — само „✅ Приключено“', t.indexOf('✅ Приключено') >= 0 && !/Приключено ·|undefined|null/.test(t), t);
    h.close();
  }

  section('б) Значката на междускладовата бланка');
  for (const [name, u] of [['офис', U.admin], ['склад', U.wh], ['обект', U.store]]) {
    for (const [ls, exp] of [
      [[line('a1', DONE), line('a2', DONE)], '✅ Приключена'],
      [[line('a1', DONE), line('a2')], '📬 1/2 потвърдени'],
      [[line('a1'), line('a2')], '📬 0/2 потвърдени']]) {
      const h = await open(u, ls), b = badge(h);
      ok(name + ': ' + exp, !!b && b.textContent === exp, b ? b.textContent : text(h).slice(0, 200));
      ok(name + ': title', !!b && (b.title === 'Всички редове от бланката са приключени') === (exp === '✅ Приключена'), b && b.title);
      h.close();
    }
  }
  {
    const routed = x => line('p1', Object.assign({ difference_category: 'pack_mismatch' }, x || {}));
    let h = await open(U.wh, [line('a1', DONE), routed()]);
    ok('склад: насоченият ред не се вижда', !!card(h) && !row(h, 'p1'));
    ok('склад: отворен скрит ред → „📬 1/1 потвърдени“', !!badge(h) && badge(h).textContent === '📬 1/1 потвърдени', badge(h) && badge(h).textContent);
    h.close();
    h = await open(U.wh, [line('a1', DONE), routed({ status: 'received', completed_by: 'Меги', completed_at: AT, resolution_comment: 'ок' })]);
    ok('склад: и скритият е затворен → „✅ Приключена“', !!badge(h) && badge(h).textContent === '✅ Приключена', badge(h) && badge(h).textContent);
    h.close();
  }

  section('в) Между обекти — непроменена');
  {
    const bs = { status: 'received', receiver_confirm: 'accepted', supplier: 'Враца', completed_by: 'Дупница', completed_at: AT };
    const h = await open(U.admin, [line('a1', bs), line('a2', bs)], rep('between_stores'));
    ok('„📬 2/2 затворени“', !!badge(h) && badge(h).textContent === '📬 2/2 затворени', badge(h) ? badge(h).textContent : text(h).slice(0, 200));
    ok('без „✅ Приключена“', !!card(h) && text(h).indexOf('✅ Приключена') < 0);
    h.close();
  }

  section('г) Приключен от ЦО — „Приключено от …“');
  {
    const h = await open(U.admin, [line('a1', CO), line('a2')]);
    const t = row(h, 'a1') ? row(h, 'a1').textContent : '';
    ok('„✅ Приключено от Меги“', t.indexOf('✅ Приключено от Меги') >= 0, t);
    ok('без „✅ Приключено ·“', !!t && t.indexOf('✅ Приключено ·') < 0, t);
    h.close();
  }

  section('д) Таблицата: „📬 ПРИЕТА“ + кой · кога');
  const table = async (lines, r) => {
    const h = await open(U.admin, lines, Object.assign(r || rep(), { reviewed: true }));
    const b = h.doc.querySelector('[data-sd-view="rows"]');
    realClick(h.w, b); await settle();
    h.cell = id => h.doc.querySelector('#sd-line-' + id + ' .sd-c-status');
    return h;
  };
  {
    /* Редът на Петрич от писмото на Меги, 29.12. */
    const P = { status: 'received', warehouse_response: 'send_back', store_response: 'sent_back', completed_by: 'Логистика 2', completed_at: '2026-12-29T08:22:00Z' };
    const h = await table([line('t1', P), line('t2', CO), line('t3', { status: 'received' }), line('t4', { status: 'received', completed_by: 'Логистика 2' })]);
    const tx = id => h.cell(id) ? h.cell(id).textContent : 'НЯМА РЕД';
    ok('„📬 ПРИЕТА“ и „Логистика 2 · 29.12.2026“', tx('t1') === '📬 ПРИЕТАЛогистика 2 · 29.12.2026', tx('t1'));
    ok('вторият ред е отделен елемент под баджа', !!h.cell('t1') && !!h.cell('t1').querySelector('.sd-st + .sd-st-who'));
    ok('приключен от ЦО — „Меги“, без коментара', tx('t2').indexOf('📬 ПРИЕТАМеги · ') === 0 && tx('t2').indexOf('Решено') < 0, tx('t2'));
    const xs = h.w.sdExcelRows(h.w.sdData.slice(0, 1)).map(a => Array.from(a));
    const last = xs[xs.length - 1];
    ok('Excel: „Статус“ е само „ПРИЕТА“, без името', last.indexOf('ПРИЕТА') >= 0 && !last.some(x => /Логистика 2/.test(String(x))), JSON.stringify(last));

    section('е) Липсващи данни');
    ok('без completed_by — само „📬 ПРИЕТА“', tx('t3') === '📬 ПРИЕТА', tx('t3'));
    ok('без completed_at — кой, без „ · “', tx('t4') === '📬 ПРИЕТАЛогистика 2', tx('t4'));

    section('ж) Без втори ред');
    ok('отворен ред', h.w.sdRowClosedByHtml(line('x', { completed_by: 'Логистика 2' })) === '');
    h.close();
  }
  {
    const h = await table([line('b1', { status: 'received', receiver_confirm: 'accepted', supplier: 'Враца', completed_by: 'Дупница', completed_at: AT })], rep('between_stores'));
    ok('„Между обекти“ — „✅ Затворено — …“, без втори ред', !!h.cell('b1') && h.cell('b1').textContent.indexOf('✅ Затворено') === 0 && !h.cell('b1').querySelector('.sd-st-who'), h.cell('b1') && h.cell('b1').textContent);
    h.close();
  }

  section('з) Складът затваря реда с клик');
  {
    const h = await open(U.wh, [line('a1', { warehouse_response: 'return', store_response: 'sap_done' }), line('a2')]);
    const b = Array.from(row(h, 'a1').querySelectorAll('button')).find(x => x.textContent.indexOf('Прието обратно') >= 0);
    if (ok('бутонът „📬 Прието обратно“', !!b)) {
      realClick(h.w, b); await settle();
      const p = h.calls.patch.find(x => x.table === 'stock_differences');
      ok('PATCH received', !!p && p.body.status === 'received', JSON.stringify(h.calls.patch));
      Object.assign(h.w.sdData.find(x => x.id === 'a1'), p ? p.body : {});
      h.w.renderStockDiff();
      ok('редът вече е „✅ Приключено · Логистика 2“', row(h, 'a1').textContent.indexOf('✅ Приключено · Логистика 2') >= 0, row(h, 'a1').textContent);
    }
    h.close();
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
