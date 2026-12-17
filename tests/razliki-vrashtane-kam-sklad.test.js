/* Разлики — „↩️ Върнете към склада по документ“ и сигналът за размяна без
   14-дневния прозорец (02.12.2026, сесия razliki-vrashtane-kam-sklad; решение
   на Тенчо 02.12 — складът без наличност иска излишъкът да му се върне ПО
   ДОКУМЕНТ, без физическо връщане).

   А. 1. Складът вижда „↩️ Върнете към склада по документ“ при излишък (без
         отговор) и на ред излишък return + no_stock; при липса — не.
      2. Изборът от no_stock: store_response*, zstr_number → null, историята се
         дописва в warehouse_comment.
      3. Обектът: „📄 ИЗПИСАНО КЪМ СКЛАДА“ → без номер не записва; с номер —
         store_response 'sent_back', номерът в return_order_number, push до
         склада.
      4. „📬 Прието обратно“ затваря реда; редът е в чипа „📬 За „Прието
         обратно““ и в баджа на склада.
      5. „Ход: …“ за двете състояния; „➡️ Към Контролинг“ — само на sent_back.
      6. Правило 7: картата („За връщ.“ — не), Excel („Поръчка за връщане“ —
         празно, номерът — в „Отговор на склада“, „Заявка ZSTR №“ — празно),
         печат, „📋 Действия на магазините“, report.js (reportWhDiffKind,
         reportMinusOdTurn), diffLineWaitsStore.
   Б. Размяна: двойка на 20 дни → сигнал и „🔗 Свържи“; същият обект / друг
      склад → не.

   Мутационна проверка (02.12.2026, мутант върху stock-differences.js /
   shared.js, файлът — върнат от копие и сверен с cmp; чистият код: exit 0):
     М1  без „Ход: обекта“ при send_back без отговор          → exit 1
     М2  бутонът и на липса return + no_stock (без 'excess')  → exit 1
     М3  „📄 ИЗПИСАНО КЪМ СКЛАДА“ записва без номер            → exit 1
     М4  чипът „📬 За „Прието обратно““ не брои sent_back     → exit 1
     М5  diffLineWaitsStore (shared.js) без 'send_back'       → exit 1
     М6  без историята в warehouse_comment при смяна от no_stock → exit 1
     М7  върнат 14-дневният прозорец в sdSwapCandidates       → exit 1
   7/7 убити; чистият код след възстановяването — exit 0.

   Пускане:  node tests/razliki-vrashtane-kam-sklad.test.js .
*/
process.env.TZ = 'Europe/Sofia';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, realClick, ticks } = H;

const WH = 'Логистичен склад Търговище';
const STORE = 'Карлово';
const U = {
  admin: { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' },
  wh:    { id: 'u-wh', email: 'wh@temax.bg', display_name: 'Склад Търговище', role: 'logistics', store_name: WH },
  wh2:   { id: 'u-wh2', email: 'wh2@temax.bg', display_name: 'Склад Пловдив', role: 'logistics', store_name: 'Логистичен склад Пловдив' },
  store: { id: 'u-st', email: 'karlovo@temax.bg', display_name: 'Управител Карлово', role: 'manager', store_name: STORE }
};
const DBU = ['u-adm', 'u-wh', 'u-wh2', 'u-st'].map(id => ({ id, notify_groups: [], is_regional: false, assigned_stores: [] }));
const REP = { id: 'r1', direction: 'interstore', store_name: STORE, counterpart: WH, document_number: 'Dr1', doc_date: '2026-11-17',
  submitted_by: 'Карлово', general_comment: '', photos: [], reviewed: false, created_at: '2026-11-17T08:00:00Z' };
const line = (id, cat, extra) => Object.assign({ id, report_id: 'r1', store_name: STORE, supplier: WH, material_code: 'S' + id,
  material_name: 'АРТ ' + id, quantity: 2, unit: 'бр', difference_category: cat, type: null, status: 'new',
  warehouse_response: null, store_response: null, return_order_number: null, attachments: [],
  created_at: '2026-11-17T08:00:00Z' }, extra || {});

const NS = { warehouse_response: 'return', store_response: 'no_stock', store_response_by: 'Карлово',
  store_response_at: '2026-10-20T09:00:00Z', store_response_comment: 'SAP отказва — наличност 0',
  warehouse_comment: 'Пуснете ZSTR', zstr_number: null };
const NOW_ISO = new Date().toISOString();
const L = {
  e1:  line('e1', 'excess'),                                                   /* излишък без отговор */
  u1:  line('u1', 'undelivered'),                                              /* липса без отговор */
  n1:  line('n1', 'excess', NS),                                               /* излишък return + no_stock */
  n2:  line('n2', 'undelivered', NS),                                          /* липса return + no_stock */
  sb1: line('sb1', 'excess', { warehouse_response: 'send_back' }),             /* чака обекта */
  sb2: line('sb2', 'excess', { warehouse_response: 'send_back', store_response: 'sent_back', store_response_by: 'Управител Карлово',
        store_response_at: NOW_ISO, store_response_comment: 'изписано с 311', return_order_number: 'D-777' })
};
const ALL = Object.keys(L).map(k => L[k]);

const settle = async () => { for (let i = 0; i < 8; i++) await ticks(); };
const clone = x => JSON.parse(JSON.stringify(x));

function env(user, opts) {
  opts = opts || {};
  const h = boot({
    modules: ['transport.js', 'stock-returns.js', 'stock-differences.js', 'report.js'],
    user, confirm: true, fail: opts.fail,
    data: {
      stock_differences: clone(opts.lines || ALL), stock_returns: [], product_catalog: [], suppliers: [],
      transport_orders: [], stock_diff_swaps: [], users: DBU, contacts: [],
      differences_reports: clone(opts.reports || [REP]), storno_notes: [], storno_note_replies: []
    }
  });
  h.push = [];
  h.w.pushInterstoreDiff = (target, title, msg) => { h.push.push({ target, title, msg }); return Promise.resolve({ ok: true }); };
  return h;
}
async function render(h, lines, reports) {
  h.w.sdData = clone(lines || ALL);
  h.w.diffReports = clone(reports || [REP]);
  h.w.sdSwaps = [];
  h.w.sdFilter = 'all'; h.w.sdTypeFilter = 'all'; h.w.sdStoreFilter = ''; h.w.sdSearch = '';
  h.w.sdDirTab = 'interstore'; h.w.sdView = 'reports';
  h.w.sdShowDone = { r1: true };
  await h.w.sdLoadMe(); await settle();
  h.w.renderStockDiff();
}
const row = (h, id) => {
  const rows = h.doc.querySelectorAll('[id^="diff-rep-"] tr');
  return Array.prototype.find.call(rows, tr => { const td = tr.querySelectorAll('td')[1]; return td && td.textContent.replace(/[^\wА-я ]/g, '').trim() === 'АРТ ' + id; }) || null;
};
const btns = (h, id) => { const r = row(h, id); return r ? Array.prototype.slice.call(r.querySelectorAll('button')) : []; };
const btnTexts = (h, id) => btns(h, id).map(b => b.textContent.trim());
const btnBy = (h, id, re) => btns(h, id).find(b => re.test(b.textContent)) || null;
const turn = (h, id) => { const r = row(h, id); const t = r ? r.querySelector('.sd-turn') : null; return t ? t.textContent : null; };
const toasts = h => h.calls.toast.join(' | ');
const sdPatches = h => h.calls.patch.filter(x => x.table === 'stock_differences');
const ddmm = iso => { const d = new Date(iso); return ('0' + d.getDate()).slice(-2) + '.' + ('0' + (d.getMonth() + 1)).slice(-2); };
const lineOf = (h, id) => h.w.sdData.find(x => x.id === id);
const SB_RE = /^(✓ )?↩️ Върнете към склада по документ$/;

(async function run() {

  section('0. Редовете се намират');
  {
    const h = env(U.wh);
    await render(h);
    Object.keys(L).forEach(id => ok('ред ' + id + ' е в картата на склада', !!row(h, id)));
    h.close();
  }

  section('1. Склад: бутонът „↩️ Върнете към склада по документ“');
  {
    const h = env(U.wh);
    await render(h);
    ok('излишък без отговор (e1) — ДА', !!btnBy(h, 'e1', SB_RE), btnTexts(h, 'e1').join(' / '));
    ok('e1 — до „📝 Пуснете заявка ZSTR тип 4“ и „📄 Изписано по система“ (трети избор)',
      ['📝 Пуснете заявка ZSTR тип 4', '📄 Изписано по система', '↩️ Върнете към склада по документ'].every(t => btnTexts(h, 'e1').indexOf(t) >= 0), btnTexts(h, 'e1').join(' / '));
    ok('липса без отговор (u1) — не', !btnBy(h, 'u1', SB_RE), btnTexts(h, 'u1').join(' / '));
    ok('излишък return + no_stock (n1) — ДА', !!btnBy(h, 'n1', SB_RE), btnTexts(h, 'n1').join(' / '));
    ok('n1 — до „✅ Наличността е оправена“', !!btnBy(h, 'n1', /Наличността е оправена/));
    ok('липса return + no_stock (n2) — не (оправена — да)', !btnBy(h, 'n2', SB_RE) && !!btnBy(h, 'n2', /Наличността е оправена/), btnTexts(h, 'n2').join(' / '));
    ok('sb1 — активен (✓)', btnTexts(h, 'sb1').indexOf('✓ ↩️ Върнете към склада по документ') >= 0, btnTexts(h, 'sb1').join(' / '));
    ok('sdCanSendBackFromNoStock: n1 true, n2 false, e1 false',
      h.w.sdCanSendBackFromNoStock(lineOf(h, 'n1'), h.w.diffReports[0]) === true &&
      h.w.sdCanSendBackFromNoStock(lineOf(h, 'n2'), h.w.diffReports[0]) === false &&
      h.w.sdCanSendBackFromNoStock(lineOf(h, 'e1'), h.w.diffReports[0]) === false);
    h.close();
  }
  for (const [name, u] of [['обект', U.store], ['admin', U.admin], ['чужд склад', U.wh2]]) {
    const h = env(u);
    await render(h);
    ok(name + ': без бутона на e1 и n1', !btnBy(h, 'e1', SB_RE) && !btnBy(h, 'n1', SB_RE), btnTexts(h, 'n1').join(' / '));
    h.close();
  }

  section('1б. Склад: изборът на излишък без отговор (e1) — обичайният модал');
  {
    const h = env(U.wh);
    await render(h);
    realClick(h.w, btnBy(h, 'e1', SB_RE)); await settle();
    const ov = h.doc.getElementById('whr-ov');
    ok('модалът е отворен със заглавие „↩️ Върнете…“', !!ov && /Върнете към склада по документ/.test(ov.textContent));
    h.doc.getElementById('whr-comment').value = 'нямаме наличност';
    realClick(h.w, ov.querySelector('button[data-val]')); await settle();
    const p = sdPatches(h)[0] || { body: {} };
    ok('PATCH warehouse_response=send_back + коментар', p.body.warehouse_response === 'send_back' && p.body.warehouse_comment === 'нямаме наличност', JSON.stringify(p.body));
    ok('store_response не се праща (нямаше отговор)', !('store_response' in p.body));
    ok('push до обекта', h.push.length === 1 && h.push[0].target === STORE && /Върнете към склада по документ/.test(h.push[0].msg), JSON.stringify(h.push));
    h.close();
  }

  section('2. Склад: от „Няма наличност“ (n1) — нулиране и история');
  {
    const h = env(U.wh);
    await render(h);
    realClick(h.w, btnBy(h, 'n1', SB_RE)); await settle();
    const ov = h.doc.getElementById('whr-ov');
    ok('модалът е отворен', !!ov);
    ok('полето за коментар е празно (досегашният остава отгоре)', h.doc.getElementById('whr-comment').value === '', h.doc.getElementById('whr-comment').value);
    h.doc.getElementById('whr-comment').value = '  ще го заприходим  ';
    const before = new Date().toISOString();
    realClick(h.w, ov.querySelector('button[data-val]')); await settle();
    const ps = sdPatches(h);
    ok('точно един PATCH', ps.length === 1, JSON.stringify(h.calls.patch));
    const b = (ps[0] || { body: {} }).body;
    ok('warehouse_response → send_back', b.warehouse_response === 'send_back');
    ok('store_response* → null', b.store_response === null && b.store_response_by === null && b.store_response_at === null && b.store_response_comment === null, JSON.stringify(b));
    ok('zstr_number → null', b.zstr_number === null);
    ok('return_order_number не се праща (обектът не беше изписвал)', !('return_order_number' in b));
    const exp = 'Пуснете ZSTR\n↩️ Върнете към склада по документ ' + ddmm(before) + ' (Склад Търговище) — обектът беше отговорил „Няма наличност“ 20.10: SAP отказва — наличност 0 · ще го заприходим';
    ok('warehouse_comment = досегашният + историята', b.warehouse_comment === exp, JSON.stringify(b.warehouse_comment));
    h.close();
  }
  {
    const h = env(U.store);
    await render(h);
    h.w.openWarehouseResponseModal('n1', 'send_back');
    const ov = h.doc.getElementById('whr-ov');
    if (ov) h.doc.getElementById('whr-comment').value = 'x';
    h.w.submitWarehouseResponse('u1', 'send_back'); await settle();
    ok('send_back на липса (u1) — отказ, 0 PATCH', sdPatches(h).length === 0, JSON.stringify(h.calls.patch));
    h.close();
  }

  section('3. Обект: „📄 ИЗПИСАНО КЪМ СКЛАДА“ (sb1)');
  {
    const h = env(U.store);
    await render(h);
    const b = btnBy(h, 'sb1', /ИЗПИСАНО КЪМ СКЛАДА/);
    ok('обектът вижда бутона', !!b, btnTexts(h, 'sb1').join(' / '));
    ok('без „ЗАЯВКАТА Е ПУСНАТА“ / „НЯМА НАЛИЧНОСТ“ на sb1', !btnTexts(h, 'sb1').some(t => /ЗАЯВКАТА|НЯМА НАЛИЧНОСТ/.test(t)), btnTexts(h, 'sb1').join(' / '));
    ok('„Ход: обекта — да изпише количеството към склада по документ“', turn(h, 'sb1') === 'Ход: обекта — да изпише количеството към склада по документ', turn(h, 'sb1'));
    ok('банерът казва „📄 ИЗПИСАНО КЪМ СКЛАДА“', /ИЗПИСАНО КЪМ СКЛАДА/.test((h.doc.getElementById('sd-waiting-note') || { textContent: '' }).textContent) || !h.doc.getElementById('sd-waiting-note'));
    realClick(h.w, b); await settle();
    ok('модалът е отворен', !!h.doc.getElementById('sdsentback-ov'));
    realClick(h.w, h.doc.getElementById('sdsentback-save')); await settle();
    ok('без номер: 0 PATCH, червен toast', sdPatches(h).length === 0 && /номера на документа/.test(toasts(h)), toasts(h));
    ok('без номер: модалът остава', !!h.doc.getElementById('sdsentback-ov'));
    h.doc.getElementById('sdsentback-number').value = '   ';
    realClick(h.w, h.doc.getElementById('sdsentback-save')); await settle();
    ok('само интервали: 0 PATCH', sdPatches(h).length === 0);
    h.doc.getElementById('sdsentback-number').value = '  4900012345 ';
    h.doc.getElementById('sdsentback-comment').value = 'изписано с 311';
    realClick(h.w, h.doc.getElementById('sdsentback-save')); await settle();
    const ps = sdPatches(h);
    ok('с номер: точно един PATCH', ps.length === 1, JSON.stringify(h.calls.patch));
    const p = (ps[0] || { body: {} }).body;
    ok('store_response = sent_back', p.store_response === 'sent_back');
    ok('return_order_number = номерът (изрязан)', p.return_order_number === '4900012345', p.return_order_number);
    ok('store_response_by / _at', p.store_response_by === 'Управител Карлово' && !!p.store_response_at);
    ok('коментарът — store_response_comment', p.store_response_comment === 'изписано с 311');
    ok('zstr_number → null, warehouse_response не се праща', p.zstr_number === null && !('warehouse_response' in p));
    ok('push до склада', h.push.length === 1 && h.push[0].target === WH, JSON.stringify(h.push));
    ok('push заглавие „↩️ Разлика: изписано към склада в Карлово · документ № 4900012345“',
      h.push[0] && h.push[0].title === '↩️ Разлика: изписано към склада в Карлово · документ № 4900012345', h.push[0] && h.push[0].title);
    h.close();
  }
  {
    const h = env(U.wh);
    await render(h);
    h.w.openStoreSentBackModal('sb1');
    ok('склад: модалът на обекта не се отваря', !h.doc.getElementById('sdsentback-ov'));
    const r = await h.w.submitStoreSentBack('sb1');
    ok('склад: записът на обекта → false, 0 PATCH', r === false && sdPatches(h).length === 0);
    ok('склад: на sb1 няма „📬 Прието обратно“', !btnBy(h, 'sb1', /Прието обратно/));
    ok('склад: на sb1 няма „➡️ Към Контролинг“ (ходът е на обекта)', !btnBy(h, 'sb1', /Към Контролинг/) &&
      h.w.sdCanToCO(lineOf(h, 'sb1'), h.w.diffReports[0]) === false);
    h.close();
  }

  section('4. Склад: „📬 Прието обратно“ (sb2), чип и бадж');
  {
    const h = env(U.wh);
    await render(h);
    ok('„Ход: склада — „📬 Прието обратно““', turn(h, 'sb2') === 'Ход: склада — „📬 Прието обратно“', turn(h, 'sb2'));
    ok('отговорът на обекта с номера', /Изписано към склада · документ № D-777/.test(row(h, 'sb2').textContent), row(h, 'sb2').textContent);
    ok('„➡️ Към Контролинг“ има (ходът е на склада)', !!btnBy(h, 'sb2', /Към Контролинг/));
    ok('чип: sdWhChipKind = takeback', h.w.sdWhChipKind(lineOf(h, 'sb2'), h.w.diffReports[0]) === 'takeback');
    ok('чип: sb1 (без отговор на обекта) — не', h.w.sdWhChipKind(lineOf(h, 'sb1'), h.w.diffReports[0]) === null);
    ok('чипът „📬 За „Прието обратно““ брои sb2', h.w.sdWhChipLines(h.w.diffReports).takeback.map(l => l.id).indexOf('sb2') >= 0);
    const pb = btnBy(h, 'sb2', /Прието обратно/);
    ok('бутонът „📬 Прието обратно“ е там', !!pb, btnTexts(h, 'sb2').join(' / '));
    realClick(h.w, pb); await settle();
    const p = (sdPatches(h).find(x => /id=eq\.sb2/.test(x.url)) || { body: {} }).body;
    ok('PATCH status=received + completed_by/at', p.status === 'received' && p.completed_by === 'Склад Търговище' && !!p.completed_at, JSON.stringify(p));
    ok('store_response не се пипа', !('store_response' in p));
    ok('push до обекта „📬 Разлика: прието обратно в …“', h.push.some(x => x.target === STORE && /прието обратно/.test(x.title)), JSON.stringify(h.push));
    h.close();
  }
  {
    /* Баджът на склада — бланка само с sb2 се брои, само с sb1 — не. */
    const h = env(U.wh);
    await render(h, [L.sb2]);
    ok('бадж: бланка с sent_back → 1', h.w.sdUnreviewedCountFor([clone(REP)], [clone(L.sb2)], []) === 1);
    ok('бадж: бланка само с send_back без отговор → 0', h.w.sdUnreviewedCountFor([clone(REP)], [clone(L.sb1)], []) === 0);
    h.close();
  }

  section('5. Ход: … и бутоните на обекта/ЦО по двете състояния');
  {
    const h = env(U.admin);
    await render(h);
    const t1 = h.w.sdInterstoreTurn(lineOf(h, 'sb1'), h.w.diffReports[0]);
    const t2 = h.w.sdInterstoreTurn(lineOf(h, 'sb2'), h.w.diffReports[0]);
    ok('sb1 → who store', t1 && t1.who === 'store' && t1.text === 'обекта — да изпише количеството към склада по документ', JSON.stringify(t1));
    ok('sb2 → who warehouse', t2 && t2.who === 'warehouse' && t2.text === 'склада — „📬 Прието обратно“', JSON.stringify(t2));
    ok('admin: без бутона на обекта и без „Прието обратно“', !btnBy(h, 'sb1', /ИЗПИСАНО КЪМ СКЛАДА/) && !btnBy(h, 'sb2', /Прието обратно/));
    ok('diffLineWaitsStore: sb1 true, sb2 false', h.w.diffLineWaitsStore(lineOf(h, 'sb1')) === true && h.w.diffLineWaitsStore(lineOf(h, 'sb2')) === false);
    h.close();
  }

  section('6. Правило 7 — картата, Excel, печат, „Действия“, report.js');
  {
    const h = env(U.wh);
    await render(h);
    /* „За връщ.“ е в изгледа „Редове“ (колона Поръчки). Контролата: същият
       ред като доставчиков ПОКАЗВА номера — иначе проверката минава винаги. */
    const ordText = (hx, dir) => {
      /* „Решени / Приети редове“ — приключен ред на прегледана бланка. */
      const rp = Object.assign(clone(REP), { direction: dir, reviewed: true });
      hx.w.sdData = [Object.assign(clone(L.sb2), { status: 'received', completed_by: 'Склад Търговище', completed_at: NOW_ISO }, dir === 'supplier' ? { type: 'return' } : {})]; hx.w.diffReports = [rp];
      hx.w.sdDirTab = dir; hx.w.sdView = 'rows'; hx.w.sdFilter = 'all';
      hx.w.renderStockDiff();
      const tr = hx.doc.getElementById('sd-line-sb2');
      const td = tr ? tr.querySelector('.sd-c-ord') : null;
      return td ? td.textContent : null;
    };
    const hAdm = env(U.admin); await render(hAdm);
    const oi = ordText(hAdm, 'interstore'), os = ordText(hAdm, 'supplier');
    ok('картата (Редове): доставчиков ред показва „За връщ.“ D-777 (контрола)', os !== null && os.indexOf('D-777') >= 0, String(os));
    ok('картата (Редове): междускладов — „За връщ.“ НЕ показва номера', oi !== null && oi.indexOf('D-777') < 0, String(oi));
    hAdm.close();
    await render(h);
    const aoa = h.w.sdExcelRows([lineOf(h, 'sb2')]);
    const hd = aoa[0], r = aoa[1];
    const col = n => r[hd.indexOf(n)];
    ok('Excel: „Поръчка за връщане“ — празно', col('Поръчка за връщане') === '', JSON.stringify(col('Поръчка за връщане')));
    ok('Excel: „Заявка ZSTR №“ — празно', col('Заявка ZSTR №') === '', JSON.stringify(col('Заявка ZSTR №')));
    ok('Excel: „Отговор на склада“ — „↩️ Върнете…“ + „Изписано към склада · документ № D-777“',
      /Върнете към склада по документ/.test(col('Отговор на склада')) && /Изписано към склада · документ № D-777/.test(col('Отговор на склада')), col('Отговор на склада'));
    const acts = h.w.sdCollectActions().map(x => x.what).join(' | ');
    ok('„📋 Действия на магазините“ — „📄 Изписано към склада · документ № D-777“', /📄 Изписано към склада · документ № D-777 · АРТ sb2/.test(acts), acts);
    h.w.renderDiffPrint(h.w.diffReports[0]);
    const pr = h.doc.getElementById('mod-print');
    const sbx = pr ? pr.querySelector('.dp-sentback') : null;
    ok('печат: „📄 Изписано към склада · документ № D-777“', !!sbx && sbx.textContent === '📄 Изписано към склада · документ № D-777', sbx && sbx.textContent);
    ok('report.js reportWhDiffKind: sb2 → takeback, sb1 → null',
      h.w.reportWhDiffKind(lineOf(h, 'sb2'), h.w.diffReports[0], false) === 'takeback' &&
      h.w.reportWhDiffKind(lineOf(h, 'sb1'), h.w.diffReports[0], false) === null);
    h.close();
  }
  {
    /* Офисът (canReviewDiff) в ✏️ на междускладов ред — полето „Поръчка за
       връщане“ го няма и submitSD не праща return_order_number. */
    const h = env(U.admin);
    await render(h);
    h.w.sdEditId = 'sb2';
    const html = h.w.sdModalHtml();
    ok('✏️ на междускладов ред: без „Поръчка за връщане“', html.indexOf('Поръчка за връщане') < 0 && html.indexOf('sd-return-order') < 0);
    h.w.sdEditId = null;
    h.close();
  }

  section('6б. „За връщане“: документът към склада НЕ става ПВ-ЕВР');
  {
    const h = env(U.admin);
    await render(h);
    const post = () => h.calls.post.filter(x => x.table === 'stock_returns').slice(-1)[0];
    const bodyOf = p => p ? (Array.isArray(p.body) ? p.body[0] : p.body) : {};
    /* Р3а (17.12.2026): line_return_add — сървърът чете РЕДА от базата (тук —
       w.sdData) и сам сглобява реда в „За връщане“; редът вече е тип „Връщане“. */
    h.w.sdData.forEach(x => { if (x.id === L.sb2.id) x.type = 'return'; });
    await new Promise(res => h.w.autoCreateReturnFromDiff(Object.assign(clone(L.sb2), { type: 'return' }), res)); await settle();
    const pi = post();
    ok('междускладов ред → purchase_order null', !!pi && bodyOf(pi).purchase_order === null, JSON.stringify(pi && pi.body));
    h.w.diffReports.push(Object.assign(clone(REP), { id: 'rs', direction: 'supplier', counterpart: 'ТЕСИ ООД' }));
    h.w.sdData.push(Object.assign(clone(L.sb2), { id: 'sup1', report_id: 'rs', type: 'return' }));
    await new Promise(res => h.w.autoCreateReturnFromDiff(Object.assign(clone(L.sb2), { id: 'sup1', report_id: 'rs', type: 'return' }), res)); await settle();
    const ps = post();
    ok('доставчиков ред (контрола) → purchase_order = номерът', !!ps && ps !== pi && bodyOf(ps).purchase_order === 'D-777', JSON.stringify(ps && ps.body));
    h.close();
  }

  section('Б. Размяна без 14-дневния прозорец');
  {
    const RK = { id: 'rk', direction: 'interstore', store_name: 'Карлово', counterpart: WH, document_number: 'K1', doc_date: '2026-11-12',
      submitted_by: 'Карлово', general_comment: '', photos: [], reviewed: false, created_at: '2026-11-12T08:00:00Z' };
    const RV = Object.assign({}, RK, { id: 'rv', store_name: 'Враца', document_number: 'V1', created_at: '2026-12-02T08:00:00Z' });
    const RV2 = Object.assign({}, RV, { id: 'rv2', counterpart: 'Логистичен склад Пловдив' });
    const RK2 = Object.assign({}, RK, { id: 'rk2', created_at: '2026-12-02T08:00:00Z' });
    const ln = (id, rep, store, cat, at) => Object.assign(line(id, cat), { report_id: rep, store_name: store, material_code: '93334', created_at: at });
    const K = ln('k1', 'rk', 'Карлово', 'excess', '2026-11-12T08:00:00Z');
    const V = ln('v1', 'rv', 'Враца', 'undelivered', '2026-12-02T08:00:00Z');
    {
      const h = env(U.wh, { lines: [K, V], reports: [RK, RV] });
      await render(h, [K, V], [RK, RV]);
      h.w.sdShowDone = { rk: true, rv: true }; h.w.renderStockDiff();
      ok('20 дни: кандидат за k1', h.w.sdSwapCandidates(lineOf(h, 'k1')).length === 1);
      ok('20 дни: кандидат за v1', h.w.sdSwapCandidates(lineOf(h, 'v1')).length === 1);
      const bs = h.doc.querySelectorAll('#mod-stock-diff [data-swap="opposite"]');
      ok('20 дни: сигналът на двата реда', bs.length === 2, String(bs.length));
      ok('сигналът носи датите', bs[0] && /\d\d\.\d\d\.2026/.test(bs[0].textContent), bs[0] && bs[0].textContent);
      const link = Array.prototype.find.call(h.doc.querySelectorAll('#mod-stock-diff button'), b => /🔗 Свържи с/.test(b.textContent));
      ok('бутон „🔗 Свържи“', !!link);
      h.close();
    }
    {
      const K2 = ln('k2', 'rk2', 'Карлово', 'undelivered', '2026-12-02T08:00:00Z');
      const h = env(U.wh, { lines: [K, K2], reports: [RK, RK2] });
      await render(h, [K, K2], [RK, RK2]);
      ok('същият обект — не', h.w.sdSwapCandidates(lineOf(h, 'k1')).length === 0);
      h.close();
    }
    {
      const V2 = ln('v2', 'rv2', 'Враца', 'undelivered', '2026-12-02T08:00:00Z');
      const h = env(U.wh, { lines: [K, V2], reports: [RK, RV2] });
      await render(h, [K, V2], [RK, RV2]);
      ok('друг склад — не', h.w.sdSwapCandidates(lineOf(h, 'k1')).length === 0);
      h.close();
    }
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
