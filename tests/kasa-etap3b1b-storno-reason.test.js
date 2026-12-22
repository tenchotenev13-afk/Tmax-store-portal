/* Каса, етап 3б-1б (03.12.2026, сесия kasa-etap3b1b): вид на причината при
   сторно, клиентска заявка, № рекламация. Решения на Тенчо Р1–Р3 от 03.12 —
   claude/open/03-12-kasa-3b1b-storno-reason.md.

   Покрива (истински клик, harness-ът емулира kasa-api):
     1. „+ Нова“ с всеки от 6-те вида → storno_save с reason_kind и нулите
        за другите полета.
     2. Без вид → нито една заявка storno_save, червен toast.
     3. Клиентска поръчка: списъкът е САМО на обекта на сторното, последните
        120 дни (по-старите и чуждите ги няма), търсене по № / клиент /
        телефон / артикул; избор → client_order_id + in_num; без избор →
        отказ; „заявката не е в портала“ — ръчен номер без цифра → отказ,
        с цифра → client_order_id null.
     4. Рекламация без цифра → отказ; с цифра → complaint_no.
     5. ✏️ на стар ред без вид → изисква вид; ✏️ на ред със заявка — видът и
        изборът са попълнени и се пазят.
     6. Списъкът Сторно показва вида и номерата.
     7. История — видът и номерата са в клетката „Причина“ (22.12.2026, сесия
        storno-prichina-kolonite; без отделни колони), „—“ при ред без причина
        и вид, th = td, colspan = броя колони (admin 11, обект 10), ширините
        ≤ 100%. В Excel листа колоните остават отделни.
     8. Седмичният отчет — подсекцията „Сторна по клиентска поръчка и
        рекламация“ (Р3): всички такива, независимо от сумата (вкл. капаро),
        с номерата; стари редове без вид — не.
     9. „Причина“ е задължителна (22.12.2026): празна / само интервали → нито
        една заявка и червен toast — „+ Нова“ и ✏️ на стар ред без причина;
        с причина → storno_save с reason (trim).

   Мутационен кръг (03.12.2026; базата преди кръга — exit 0 и за този тест,
   и за deno handler.test.ts). 8 от 8 убити (exit ≠ 0):
     браузър (този тест) —
       М1 submitStornoForm без проверката на вида (rk.error)
       М2 заявките без филтъра по обект (store_name=eq.) в заявката
       М3 stornoHasDigit винаги true
       М4 История — клетката „Вид“ празна
     сървър (supabase/functions/kasa-api/handler.test.ts) —
       С1 без проверката „client_order_id е от обекта на сторното“
       С2 reason_kind без проверка срещу 6-те
       С3 четирите ключа винаги се пращат (null при липса) — старият клиент
          би трил записания вид при редакция
       С4 client_order_num от тялото вместо in_num от базата

   Мутационен кръг (22.12.2026, storno-prichina-kolonite; базата — exit 0).
   7 от 7 убити:
     браузър (този тест) — без гарда за причината; гардът без trim; старият
       colspan 14/13; само esc(reason) в клетката; без „—“; ширини над 100%.
     сървър (handler.test.ts) — без needText за reason.

   Пускане:  node tests/kasa-etap3b1b-storno-reason.test.js .
*/
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks, realClick, fire, dayOffset } = H;

const KR = 'Кърджали', SH = 'Шумен', CO = 'Централен офис';
const MGR = { id: 'u-kr', email: 'kr@temax.bg', display_name: 'Мениджър КР', role: 'manager', store_name: KR };
const ADMIN = { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: CO };
const Y = dayOffset(-1);
const OLD = '11111111-1111-4111-8111-111111111111';   /* стар ред без вид */
const WCO = '22222222-2222-4222-8222-222222222222';   /* ред със заявка */
const CO1 = 'c0000000-0000-4000-8000-000000000001', CO2 = 'c0000000-0000-4000-8000-000000000002',
      CO_OLD = 'c0000000-0000-4000-8000-000000000003', CO_SH = 'c0000000-0000-4000-8000-000000000004';
const CMP = '33333333-3333-4333-8333-333333333333';   /* рекламация, върната за коментар */
const EMP = '44444444-4444-4444-8444-444444444444';   /* без причина и без вид, с пояснение */
const stamp = d => new Date(Date.now() + d * 86400000).toISOString();

function storno() {
  const items = id => [{ kind: 'returned', sap_code: '123456', article_name: 'Лампа', line_no: 1 }].map(i => Object.assign({ storno_id: id }, i));
  return {
    rows: [
      { id: OLD, store_name: KR, storno_date: Y, original_receipt_date: dayOffset(-5), returned_sum: 100, new_sum: 120,
        articles: '123456', article_name: 'Лампа', status: 'draft', reason: 'стара причина', created_at: Y + 'T12:00:00Z' },
      { id: WCO, store_name: KR, storno_date: Y, original_receipt_date: dayOffset(-5), returned_sum: 50, new_sum: 0,
        articles: '900001', article_name: 'Капаро', status: 'draft', reason: 'отказ', created_at: Y + 'T13:00:00Z',
        reason_kind: 'client_order', client_order_id: CO1, client_order_num: 'Кърджали-0042', complaint_no: null },
      { id: CMP, store_name: KR, storno_date: Y, original_receipt_date: dayOffset(-5), returned_sum: 30, new_sum: 30,
        articles: '123456', article_name: 'Лампа', status: 'returned', reason: 'счупена', created_at: Y + 'T14:00:00Z',
        reason_kind: 'complaint', complaint_no: '6314', return_reason: 'поясни', returned_by: 'ЦО' },
      { id: EMP, store_name: KR, storno_date: Y, original_receipt_date: dayOffset(-5), returned_sum: 20, new_sum: 20,
        articles: '123456', article_name: 'Лампа', status: 'resubmitted', reason: null, created_at: Y + 'T15:00:00Z',
        store_comment: 'пояснението', resubmitted_by: 'Мениджър КР' },
    ],
    items: [OLD, WCO, CMP, EMP].reduce((a, id) => a.concat(items(id)), []),
  };
}
function orders() {
  return [
    { id: CO1, store_name: KR, in_num: 'Кърджали-0042', customer_name: 'Иван Петров', phone: '0888 123 456', product: 'ШКАФ ALICE',
      items: [{ sap: '100476', product: 'ШКАФ ALICE' }], status: 'pending', date: dayOffset(-3), created_at: stamp(-3) },
    { id: CO2, store_name: KR, in_num: 'Кърджали-0050', customer_name: 'Мария Георгиева', phone: '0877 999 000', product: 'ГРАНИТ G687',
      items: [{ sap: '45504', product: 'ГРАНИТ ПЛОЧКА G687' }], status: 'done', date: dayOffset(-100), created_at: stamp(-100) },
    { id: CO_OLD, store_name: KR, in_num: 'Кърджали-0001', customer_name: 'Стар Клиент', phone: '0899', product: 'X',
      items: [], status: 'done', date: dayOffset(-130), created_at: stamp(-130) },
    { id: CO_SH, store_name: SH, in_num: 'Шумен-0269', customer_name: 'Чужд Клиент', phone: '0888 123 999', product: 'ШКАФ ALICE',
      items: [], status: 'pending', date: dayOffset(-2), created_at: stamp(-2) },
  ];
}

/* Мини-PostgREST (браузърът филтрира със заявката, не сървърът): eq / gte
   по колона — същото, което прави истинският PostgREST. Без филтъра по обект
   в заявката списъкът би показал и Шумен (мутант М2). */
function pg(rows) {
  return function (url) {
    const q = decodeURIComponent(String(url).split('?')[1] || '');
    const conds = q.split('&').map(p => p.match(/^([a-z_]+)=(eq|gte|lte).(.*)$/)).filter(Boolean);
    return rows.filter(r => conds.every(m => {
      const v = r[m[1]] == null ? '' : String(r[m[1]]);
      return m[2] === 'eq' ? v === m[3] : m[2] === 'gte' ? v >= m[3] : v <= m[3];
    }));
  };
}

function env(user) {
  const S = storno();
  const h = boot({
    modules: ['transport.js', 'client-orders.js', 'kasa.js', 'kasa-docs.js', 'daily-turnover.js', 'history.js', 'notifications.js'],
    user: Object.assign({}, user || MGR),
    data: {
      app_settings: [], kasa_reports: [], kasa_glavna: [], kasa_zoborot: [], kasa_documents: [],
      kasa_storno: S.rows, kasa_storno_items: S.items, daily_turnover: [], stores: [{ name: KR }, { name: SH }],
      transport_orders: [], client_orders: pg(orders()), loading_lists: [], loading_list_items: [], transfers: [], transfer_cargo: [],
      users: [{ store_name: KR }, { store_name: SH }]
    }
  });
  h.w.currentSession = 'sess-ok';
  h.w.pushToRole = function () {};
  h.w.transportOrders = []; h.w.clientOrders = [];
  return h;
}
async function settle(n) { for (let i = 0; i < (n || 20); i++) await ticks(); }
const findBtn = (root, txt) => Array.from(root.querySelectorAll('button')).find(b => b.textContent.trim() === txt || b.textContent.indexOf(txt) >= 0);
const saves = h => h.calls.post.concat(h.calls.patch).filter(c => c.action === 'storno_save');
const lastSave = h => { const s = saves(h); return s[s.length - 1] || null; };
const coGets = h => h.calls.get.filter(u => u.indexOf('/rest/v1/client_orders?') >= 0);
const $ = (h, id) => h.doc.getElementById(id);

async function openList(h) {
  h.w.kasaView = 'storno';
  h.w.loadStorno();
  await settle();
  return $(h, 'mod-kasa');
}
async function newForm(h) {
  const root = await openList(h);
  realClick(h.w, findBtn(root, '+ Нова сторно бележка'), '+ Нова');
  await settle();
  $(h, 'sf-ret-code-0').value = '555111';
  $(h, 'sf-returned_sum').value = '42.50';
  $(h, 'sf-new_sum').value = '50';
  $(h, 'sf-original_receipt_date').value = dayOffset(-3);
  $(h, 'sf-reason').value = 'не пасва';
  return root;
}
function setKind(h, k) {
  const sel = $(h, 'sf-reason_kind');
  sel.value = k;
  fire(h.w, sel, 'change');
}
async function clickSave(h, root) {
  realClick(h.w, findBtn(root, '💾 Запази'), '💾 Запази');
  await settle();
}
async function editRow(h, id) {
  const root = await openList(h);
  const btn = Array.from(root.querySelectorAll('button')).find(b => (b.getAttribute('onclick') || '') === "openStornoForm('" + id + "')");
  realClick(h.w, btn, '✏️ ' + id.slice(0, 4));
  await settle();
  return root;
}

/* Празна и само с интервали причина: без заявка, червен toast, формата остава. */
async function refuses(h, root, name) {
  const red = []; const t0 = h.w.toast;
  h.w.toast = function (m, c) { red.push([m, c]); return t0.apply(this, arguments); };
  for (const v of ['', '   ']) {
    red.length = 0;
    $(h, 'sf-reason').value = v;
    await clickSave(h, root);
    const w = name + ', причина ' + JSON.stringify(v);
    ok(w + ' → няма storno_save', saves(h).length === 0, JSON.stringify(saves(h)));
    ok(w + ' → червен toast „Впиши причина за сторното“', red.length === 1 && red[0][0] === 'Впиши причина за сторното' && red[0][1] === '#dc2626', JSON.stringify(red));
    ok(w + ' → формата остава отворена', !!$(h, 'sf-reason'));
  }
  h.w.toast = t0;
}
const histReasons = card => card ? Array.from(card.querySelectorAll('td.h-storno-reason')).map(t => t.textContent) : [];
function checkHistTable(who, card, cols) {
  const ths = card ? Array.from(card.querySelectorAll('thead th')) : [];
  const trs = card ? Array.from(card.querySelectorAll('tbody tr')) : [];
  const spans = trs.filter(tr => tr.children.length === 1).map(tr => tr.children[0].getAttribute('colspan'));
  const data = trs.filter(tr => tr.children.length > 1).map(tr => tr.children.length);
  ok(who + ': th = ' + cols, ths.length === cols, String(ths.length));
  ok(who + ': td на всеки от 4-те реда = th', data.length === 4 && data.every(n => n === ths.length), data.join());
  ok(who + ': colspan на „Причина за връщане“ и „Пояснение“ = th', spans.length === 2 && spans.every(n => n === String(ths.length)), spans.join());
  const sum = ths.reduce((a, t) => a + (parseFloat((/width:([\d.]+)%/.exec(t.getAttribute('style') || '') || [])[1]) || 0), 0);
  ok(who + ': ширините на колоните ≤ 100%', sum > 0 && sum <= 100, String(sum));
}

(async function main() {
  /* ─────────────────────────────────────────────── */
  section('1. „+ Нова“ с всеки от простите видове → storno_save с reason_kind');
  for (const k of ['wrong_buy', 'exchange', 'deposit', 'other']) {
    const h = env();
    const root = await newForm(h);
    setKind(h, k);
    ok(k + ': полетата за заявка и рекламация са скрити', $(h, 'sf-co-box').style.display === 'none' && $(h, 'sf-cmp-box').style.display === 'none');
    await clickSave(h, root);
    const s = lastSave(h);
    ok(k + ': storno_save — веднъж, insert', saves(h).length === 1 && s.body.id && h.calls.post.length === 1, JSON.stringify(saves(h).length));
    const b = (s && s.body) || {};
    ok(k + ': reason_kind и null за другите', b.reason_kind === k && b.client_order_id === null && b.client_order_num === null && b.complaint_no === null,
      JSON.stringify([b.reason_kind, b.client_order_id, b.client_order_num, b.complaint_no]));
    ok(k + ': „запазена!“', h.calls.toast.some(m => /запазена!/.test(m)), h.calls.toast.join(' | '));
    h.close();
  }

  /* ─────────────────────────────────────────────── */
  section('2. Без вид → нито една заявка, червен toast');
  {
    const h = env();
    const root = await newForm(h);
    await clickSave(h, root);
    ok('няма storno_save', saves(h).length === 0, JSON.stringify(saves(h)));
    ok('toast „Избери вид на причината“', h.calls.toast.some(m => /Избери вид на причината/.test(m)), h.calls.toast.join(' | '));
    ok('формата остава отворена', !!$(h, 'sf-reason_kind'));
    h.close();
  }

  /* ─────────────────────────────────────────────── */
  section('3. Клиентска поръчка: избор (само обекта, 120 дни, търсене), ръчен номер');
  {
    const h = env();
    const root = await newForm(h);
    setKind(h, 'client_order');
    await settle();
    ok('полето за заявка е видимо', $(h, 'sf-co-box').style.display === '');
    const g = coGets(h);
    ok('заявките — една заявка, по обекта на сторното и created_at ≥ преди 120 дни', g.length === 1 &&
      decodeURIComponent(g[0]).indexOf('store_name=eq.' + KR) >= 0 && /created_at=gte\./.test(g[0]), g.join(' | '));
    const shown = () => Array.from($(h, 'sf-co-list').querySelectorAll('.sf-co-opt')).map(e => e.getAttribute('data-id'));
    ok('списъкът: само двете заявки на Кърджали от последните 120 дни (без старата и без Шумен)',
      shown().sort().join() === [CO1, CO2].sort().join(), shown().join());
    const search = q => { const el = $(h, 'sf-co-search'); el.value = q; fire(h.w, el, 'input'); return shown().join(); };
    ok('търсене по № (0050)', search('0050') === CO2);
    ok('търсене по клиент (иван)', search('иван') === CO1);
    ok('търсене по телефон без интервали (0877999)', search('0877999') === CO2);
    ok('търсене по артикул (гранит)', search('гранит') === CO2);
    ok('търсене по SAP на артикул (100476)', search('100476') === CO1);
    ok('търсене по клиента на Шумен — нищо', search('Чужд') === '');
    search('');
    /* Без избор → отказ */
    await clickSave(h, root);
    ok('без избрана заявка → няма storno_save', saves(h).length === 0);
    ok('…toast „Избери клиентската заявка“', h.calls.toast.some(m => /Избери клиентската заявка/.test(m)), h.calls.toast.join(' | '));
    /* Избор с клик */
    realClick(h.w, $(h, 'sf-co-list').querySelector('.sf-co-opt[data-id="' + CO1 + '"]'), 'заявка 0042');
    await settle();
    ok('избраната се показва', /Кърджали-0042/.test($(h, 'sf-co-picked').textContent), $(h, 'sf-co-picked').textContent);
    await clickSave(h, root);
    const b = (lastSave(h) || {}).body || {};
    ok('storno_save: client_order + id + in_num, без рекламация', saves(h).length === 1 && b.reason_kind === 'client_order' &&
      b.client_order_id === CO1 && b.client_order_num === 'Кърджали-0042' && b.complaint_no === null, JSON.stringify(b));
    h.close();
  }
  {
    const h = env();
    const root = await newForm(h);
    setKind(h, 'client_order');
    await settle();
    const man = $(h, 'sf-co-manual');
    man.checked = true; fire(h.w, man, 'change');
    await settle();
    ok('квадратчето → полето за ръчен номер, търсенето скрито', $(h, 'sf-co-num-box').style.display === '' && $(h, 'sf-co-search-box').style.display === 'none');
    $(h, 'sf-co-num').value = 'няма номер';
    await clickSave(h, root);
    ok('ръчен номер без цифра → няма storno_save', saves(h).length === 0);
    ok('…toast „поне една цифра“', h.calls.toast.some(m => /клиентската заявка \(поне една цифра\)/.test(m)), h.calls.toast.join(' | '));
    $(h, 'sf-co-num').value = '  Р-12 ';
    await clickSave(h, root);
    const b = (lastSave(h) || {}).body || {};
    ok('ръчен с цифра → client_order_id null, номерът с trim', saves(h).length === 1 && b.reason_kind === 'client_order' &&
      b.client_order_id === null && b.client_order_num === 'Р-12', JSON.stringify(b));
    h.close();
  }

  /* ─────────────────────────────────────────────── */
  section('4. Рекламация — поне една цифра');
  {
    const h = env();
    const root = await newForm(h);
    setKind(h, 'complaint');
    ok('полето „№ рекламация“ е видимо', $(h, 'sf-cmp-box').style.display === '' && $(h, 'sf-co-box').style.display === 'none');
    $(h, 'sf-complaint_no').value = 'протокол';
    await clickSave(h, root);
    ok('без цифра → няма storno_save', saves(h).length === 0);
    ok('…toast за рекламацията', h.calls.toast.some(m => /рекламацията \(поне една цифра\)/.test(m)), h.calls.toast.join(' | '));
    $(h, 'sf-complaint_no').value = ' 6314 ';
    await clickSave(h, root);
    const b = (lastSave(h) || {}).body || {};
    ok('с цифра → complaint_no, без заявка', saves(h).length === 1 && b.reason_kind === 'complaint' && b.complaint_no === '6314' &&
      b.client_order_id === null && b.client_order_num === null, JSON.stringify(b));
    h.close();
  }

  /* ─────────────────────────────────────────────── */
  section('5. ✏️: стар ред без вид изисква вид; ред със заявка — попълнен');
  {
    const h = env();
    const root = await editRow(h, OLD);
    ok('формата е отворена, видът е празен', /Редактирай/.test(root.textContent) && $(h, 'sf-reason_kind').value === '');
    await clickSave(h, root);
    ok('без вид → няма storno_save', saves(h).length === 0);
    ok('…toast „Избери вид“', h.calls.toast.some(m => /Избери вид на причината/.test(m)));
    setKind(h, 'exchange');
    await clickSave(h, root);
    const s = lastSave(h);
    ok('с вид → storno_save update на същия ред', saves(h).length === 1 && s.action === 'storno_save' && h.calls.patch.length === 1 &&
      /id=eq\./.test(s.url) && s.url.indexOf(OLD) >= 0 && s.body.reason_kind === 'exchange', s && s.url);
    h.close();
  }
  {
    const h = env();
    const root = await editRow(h, WCO);
    ok('видът е „клиентска поръчка“', $(h, 'sf-reason_kind').value === 'client_order');
    ok('изборът е попълнен (Кърджали-0042), квадратчето — не', /Кърджали-0042/.test($(h, 'sf-co-picked').textContent) && !$(h, 'sf-co-manual').checked);
    await clickSave(h, root);
    const b = (lastSave(h) || {}).body || {};
    ok('запис без промяна пази заявката', b.client_order_id === CO1 && b.client_order_num === 'Кърджали-0042', JSON.stringify(b));
    h.close();
  }

  /* ─────────────────────────────────────────────── */
  section('6. Списъкът Сторно показва вида и номера');
  {
    const h = env();
    const root = await openList(h);
    const txt = root.textContent;
    ok('„Клиентска поръчка“ и „Кл. заявка: Кърджали-0042“', /Клиентска поръчка/.test(txt) && /Кл\. заявка: Кърджали-0042/.test(txt), txt.slice(0, 400));
    ok('старият ред — без бадж, с причината', /стара причина/.test(txt));
    h.close();
  }

  /* ─────────────────────────────────────────────── */
  section('7. История — таблица и Excel');
  {
    const h = env(ADMIN);
    h.calls.files = [];
    h.w.XLSX = { utils: { book_new: () => ({ sheets: [] }), aoa_to_sheet: a => ({ aoa: JSON.parse(JSON.stringify(a)) }),
      book_append_sheet: (wb, ws, name) => { wb.sheets.push({ name: name, aoa: ws.aoa }); } },
      writeFile: (wb, f) => { h.calls.files.push({ name: f, sheets: wb.sheets }); } };
    h.w.loadHistory();
    await settle(40);
    $(h, 'h-from').value = dayOffset(-10); $(h, 'h-to').value = dayOffset(0); $(h, 'h-type').value = 'storno';
    const btnEl = Array.prototype.find.call(h.doc.querySelectorAll('button'), b => /runHistorySearch/.test(b.getAttribute('onclick') || ''));
    realClick(h.w, btnEl, 'Търси');
    await settle(60);
    const card = $(h, 'h-storno-card');
    const ths = card ? Array.from(card.querySelectorAll('thead th')).map(t => t.textContent.trim()) : [];
    ok('без отделни колони Вид / Кл. заявка / № рекламация — след „Причина“ е „Реална замяна“',
      ths.slice(5, 7).join('|') === 'Причина|Реална замяна' && !ths.some(t => /^(Вид|Кл\. заявка|№ рекламация)$/.test(t)), ths.join('|'));
    const cells = histReasons(card);
    const cell = re => cells.find(t => re.test(t)) || '';
    ok('„Причина“ при заявка: вид + текст + номер', /Клиентска поръчка/.test(cell(/отказ/)) && /Кл\. заявка: Кърджали-0042/.test(cell(/отказ/)), JSON.stringify(cells));
    ok('„Причина“ при рекламация: вид + текст + номер', /Рекламация/.test(cell(/счупена/)) && /Рекламация №: 6314/.test(cell(/счупена/)), JSON.stringify(cells));
    ok('стар ред с причина без вид — само текстът', cells.indexOf('стара причина') >= 0, JSON.stringify(cells));
    ok('ред без причина и без вид → „—“', cells.length === 4 && cells.indexOf('—') >= 0, JSON.stringify(cells));
    checkHistTable('admin', card, 11);
    ok('admin: последната колона е „Действие“', ths[10] === 'Действие', ths.join('|'));
    h.w.exportKasaToExcel();
    await settle(80);
    const sh = (h.calls.files[0] && h.calls.files[0].sheets || []).find(s => s.name === 'Сторно бележки');
    ok('Excel: лист „Сторно бележки“', !!sh, JSON.stringify(h.calls.files.map(f => f.sheets.map(s => s.name))) + ' | ' + h.calls.toast.join(' | '));
    if (sh) {
      const hd = sh.aoa[0];
      const i = hd.indexOf('Вид на причината');
      ok('Excel: „Вид на причината“, „Клиентска заявка“, „№ рекламация“ след „Причина“', i === hd.indexOf('Причина') + 1 &&
        hd[i + 1] === 'Клиентска заявка' && hd[i + 2] === '№ рекламация', hd.join('|'));
      const r = sh.aoa.find(x => x[i + 1] === 'Кърджали-0042');
      ok('Excel: редът със заявката — вид и номер', !!r && r[i] === 'Клиентска поръчка', JSON.stringify(r));
      const tot = sh.aoa[sh.aoa.length - 1];
      ok('Excel: ОБЩО — „с по-малка сума“ под „Разлика (EUR)“', tot[0] === 'ОБЩО' && /с по-малка сума/.test(tot[hd.indexOf('Разлика (EUR)')]), JSON.stringify(tot));
      ok('Excel: всеки ред е с ширината на заглавието', sh.aoa.filter(x => x.length).every(x => x.length === hd.length), sh.aoa.map(x => x.length).join());
    }
    h.close();
  }

  {
    /* Обектът няма „Действие“ → 10 колони. */
    const h = env();
    h.w.loadHistory();
    await settle(40);
    $(h, 'h-from').value = dayOffset(-10); $(h, 'h-to').value = dayOffset(0); $(h, 'h-type').value = 'storno';
    realClick(h.w, Array.from(h.doc.querySelectorAll('button')).find(b => /runHistorySearch/.test(b.getAttribute('onclick') || '')), 'Търси');
    await settle(60);
    checkHistTable('обект', $(h, 'h-storno-card'), 10);
    h.close();
  }

  /* ─────────────────────────────────────────────── */
  section('9. „Причина“ е задължителна — „+ Нова“ и ✏️ на стар ред без причина');
  {
    const h = env();
    const root = await newForm(h);
    const lbl = $(h, 'sf-reason').parentNode.querySelector('label');
    ok('етикетът е „Причина (коментар на обекта) *“', lbl.textContent === 'Причина (коментар на обекта) *', lbl.textContent);
    setKind(h, 'exchange');
    await refuses(h, root, 'нова');
    $(h, 'sf-reason').value = '  малък размер ';
    await clickSave(h, root);
    const s = lastSave(h);
    ok('нова с причина → storno_save insert с reason (trim)', saves(h).length === 1 && h.calls.post.length === 1 && s.body.reason === 'малък размер', JSON.stringify(s && s.body));
    h.close();
  }
  {
    const h = env();
    const root = await editRow(h, EMP);
    ok('✏️: полето е истински празно (не „—“)', $(h, 'sf-reason').value === '', $(h, 'sf-reason').value);
    setKind(h, 'exchange');
    await refuses(h, root, '✏️');
    $(h, 'sf-reason').value = 'дописана';
    await clickSave(h, root);
    const s = lastSave(h);
    ok('✏️ с причина → storno_save update на същия ред', saves(h).length === 1 && h.calls.patch.length === 1 && s.url.indexOf(EMP) >= 0 && s.body.reason === 'дописана',
      JSON.stringify(s && s.body));
    h.close();
  }

  /* ─────────────────────────────────────────────── */
  section('8. Седмичният отчет — „Сторна по клиентска поръчка и рекламация“ (Р3)');
  {
    const WEEK = { from: '2026-09-07', to: '2026-09-13' };
    const st = (id, store, kind, extra) => Object.assign({ id: id, store_name: store, storno_date: '2026-09-09', returned_sum: 100, new_sum: 100,
      articles: '123456', status: 'draft', reason: 'р-' + id, store_comment: null, created_at: '2026-09-09T10:00:00.000Z', reason_kind: kind,
      client_order_num: null, complaint_no: null }, extra || {});
    const ROWS = [
      st('a', 'Враца', 'client_order', { client_order_num: 'Враца-0291', articles: '900001', new_sum: 0 }),  /* капаро — влиза */
      st('b', 'Враца', 'complaint', { complaint_no: '6314' }),
      st('c', 'Шумен', 'client_order', { client_order_num: 'Р-12', storno_date: '2026-09-07' }),
      st('d', 'Шумен', 'exchange'),
      st('e', 'Добрич', null),                                                                               /* стар ред без вид */
      st('f', 'Добрич', 'complaint', { complaint_no: '77', storno_date: '2026-09-14' }),                      /* извън седмицата */
    ];
    const h = boot({
      modules: ['kasa.js', 'bulletin.js', 'report.js'],
      user: ADMIN,
      data: {
        users: ['Враца', 'Шумен', 'Добрич'].map(s => ({ store_name: s })),
        bulletins: [], bulletin_tasks: [], recurring_tasks: [], recurring_task_periods: [], recurring_task_skips: [],
        task_completions: [], report_snapshots: [], app_settings: [], weekly_checklist_metrics: [], weekly_checklist: [],
        differences_reports: [], stock_differences: [], stock_returns: [], kasa_zoborot: [], goods_transit: [],
        transport_pallets: [], client_orders: [], transport_orders: [], kasa_storno: pg(ROWS)
      }
    });
    h.w.currentSession = 'sess-ok';
    const Real = h.w.Date, fixedMs = new Real('2026-09-13T21:00:00').getTime();
    h.w.Date = class extends Real {
      constructor(...a) { if (a.length === 0) super(fixedMs); else super(...a); }
      static now() { return fixedMs; }
    };
    const cross = await new Promise(res => { h.w.collectCrossModuleWeeklySummary(res, WEEK, null); });
    const tg = cross && cross.stornoTagged;
    ok('stornoTagged: 3 (2 по поръчка, 1 по рекламация) — без замяната, без стария, без 14.09',
      !!tg && tg.total === 3 && tg.clientOrder === 2 && tg.complaint === 1, JSON.stringify(tg));
    ok('по обект: Враца (2), Шумен (1)', !!tg && tg.byStore.map(g => g.store + g.items.length).join() === 'Враца2,Шумен1',
      tg && tg.byStore.map(g => g.store + g.items.length).join());
    const html = h.w.reportStornoTaggedHtml(cross);
    ok('HTML: заглавието с броя', /Сторна по клиентска поръчка и рекламация \(3 бр\.: 2 по клиентска поръчка, 1 по рекламация\)/.test(html), html.slice(0, 300));
    ok('HTML: номерата Враца-0291, 6314, Р-12', ['Враца-0291', '6314', 'Р-12'].every(n => html.indexOf(n) >= 0));
    ok('HTML: капарото (нова 0) е вътре — независимо от сумата', /Враца-0291/.test(html) && cross.stornoShort && cross.stornoShort.total === 0,
      JSON.stringify(cross.stornoShort));
    ok('подвижен прозорец (без седмица) → null и празен HTML', h.w.reportStornoTaggedHtml({ stornoTagged: null }) === '');
    ok('празна седмица → „Няма сторна …“', /Няма сторна по клиентска поръчка или рекламация/.test(
      h.w.reportStornoTaggedHtml({ stornoTagged: { total: 0, clientOrder: 0, complaint: 0, byStore: [] } })));
    /* Мястото в писмото: веднага след „по-малка нова сума“. */
    const src = require('fs').readFileSync(require('path').join(process.argv[2] || '.', 'report.js'), 'utf8');
    ok('в писмото — след reportStornoShortHtml', src.indexOf('  h += reportStornoShortHtml(cross);\n  h += reportStornoTaggedHtml(cross);\n') >= 0);
    h.close();
  }

  report();
})();
