/* Логото в трите вътрешни бланки за печат (26.12.2026) — прозрачен фон,
   PNG 199×96, ВГРАДЕНО base64 (външен <img src> може да не се дозареди преди
   диалога за печат). Низът е копие в трите файла нарочно; тестът пази
   копията еднакви и старото лого да не се върне.

   От 31.12.2026 бланките са три, не пет: Клиентски и Транспорт излизат от фирмата
   и носят рамката по брандбука със SVG логото (print-blank.js,
   tests/print-blank.test.js); тук се пази само PNG-то да не се върне при тях.

   Рендират се и трите: Зареждане (товарен лист), Разлики, Трансфери. Видът на
   хартия не се проверява тук — jsdom не смята лейаут.

   Мутации (26.12.2026) — всички събарят теста, оцелели няма:
     a) старият низ обратно само в transfers.js;
     b) старото margin-left:8mm (без резерв вдясно) в transfers.js.
   (Трите върху client-orders.js и transport.js отпаднаха с бланките им.)

   Резервът вдясно (секция 3): Трансфери са точно 190mm = 718.1px,
   колкото е печатното поле, и без резерв браузърът реже края на „Х“
   (PDF от headless Edge, 26.12.2026). ПРОВЕРКАТА Е ПО CSS, НЕ РЕАЛЕН РЕНДЕР:
   пази правилото, не доказва вида на листа. Зареждане и Разлики са с отстъп
   16px, излизат от полето и браузърът ги смалява — там логото е цяло.

   Пускане:  node tests/print-logo.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, guard, ticks } = H;

const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const FILES = ['loading.js', 'stock-differences.js', 'transfers.js'];
const BRAND = ['client-orders.js', 'transport.js'];   // рамката по брандбука, без PNG
const OLD = 'AAAC4AAAAqCAIAAAB';            // IHDR на старото лого (46×42)
const SHA = 'cf9c0ef8b0fcb3dae4f04af1774b919f3a496d4239f8918987109db8ce7b9dc4';
const PREFIX = 'data:image/png;base64,';

const ADMIN = { id: 'u1', email: 'admin@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };
const WH = 'Логистичен склад Търговище';
const LIST = { id: 'L1', warehouse: WH, list_date: '2026-09-02', status: 'sent', executed_by: 'Иван',
               created_by: 'Склад', created_at: '2026-09-02T06:00:00.000Z' };
const ITEM = { id: 'a1', list_id: 'L1', position: 1, kind: 'pallet', pallet_no: 1, pallet_total: 1,
               purchase_doc: 'D-1', store_name: 'Петрич', created_at: '2026-09-02T06:00:00.000Z' };
const TRANSFER = { id: 'k1', transfer_num: 'Козлодуй-0015', from_store: 'Козлодуй', mode: 'bus',
                   depart_date: '2026-12-26', stops: ['Враца'], end_store: 'Монтана', status: 'planned',
                   created_at: '2026-12-25T08:00:00Z', created_by: 'Склад Козлодуй' };
const CARGO = { id: 'c1', transfer_id: 'k1', position: 1, kind: 'pallet', qty: 1, recipient_store: 'Монтана', transfer_points: [] };
const REP = { id: 'rep-1', direction: 'supplier', store_name: 'Раднево', counterpart: 'ТЕСИ ООД',
              document_number: '1', doc_date: '2026-12-20', submitted_by: 'Склад', general_comment: '',
              created_at: '2026-12-20T08:00:00.000Z', photos: [], reviewed: false };
const LINE = { id: 'l-1', report_id: 'rep-1', store_name: 'Раднево', supplier: 'ТЕСИ ООД', material_code: '111',
               material_name: 'АРТИКУЛ', quantity: 5, quantity_received: 2, type: 'return', status: 'pending', attachments: [] };

(async function () {

  section('1) Низът във файловете');
  const roots = fs.readdirSync(ROOT).filter(f => /\.js$/.test(f)).concat('index.html');
  const withOld = roots.filter(f => read(f).indexOf(OLD) >= 0);
  ok('старото лого го няма в нито един .js в корена и в index.html (' + roots.length + ' файла)',
    roots.length > 30 && withOld.length === 0, withOld.join(', '));
  const found = FILES.map(f => read(f).match(/data:image\/png;base64,[A-Za-z0-9+\/=]+/g) || []);
  FILES.forEach((f, i) => {
    ok(f + ': точно едно вградено PNG', found[i].length === 1, found[i].length);
    const b = Buffer.from((found[i][0] || '').slice(PREFIX.length), 'base64');
    ok(f + ': PNG, IHDR 199×96', b.length > 33 && b.toString('hex', 0, 8) === '89504e470d0a1a0a' &&
      b.toString('latin1', 12, 16) === 'IHDR' && b.readUInt32BE(16) === 199 && b.readUInt32BE(20) === 96);
    ok(f + ': SHA-256 на новото лого', crypto.createHash('sha256').update(b).digest('hex') === SHA);
  });
  BRAND.forEach(f => ok(f + ': няма вградено PNG и старото лого го няма',
    read(f).indexOf(PREFIX) < 0 && read(f).indexOf(OLD) < 0));
  ok('трите копия са идентични', new Set(found.map(m => m[0])).size === 1);
  /* Еталонът за рендера идва от SHA-то, не от „какъвто и да е низът": вярното копие. */
  const LOGO = found.map(m => m[0]).find(s => s &&
    crypto.createHash('sha256').update(Buffer.from(s.slice(PREFIX.length), 'base64')).digest('hex') === SHA);

  section('2) Бланките съдържат <img> с новото лого');
  const h = boot({
    modules: ['transport.js', 'client-orders.js', 'transfers.js', 'pallets.js', 'bulletin.js',
              'stock-returns.js', 'stock-differences.js', 'loading.js'],
    user: ADMIN,
    data: {
      loading_lists: [LIST], loading_list_items: [ITEM], transport_orders: [],
      transfers: [TRANSFER], transfer_cargo: [CARGO], transfer_cargo_events: [],
      differences_reports: [REP], stock_differences: [LINE], client_orders: [],
      stock_returns: [], goods_transit: [], contacts: [], users: [], stores: []
    }
  });
  const w = h.w;
  w.showModule = function () {};
  const wrap = h.doc.getElementById('mod-print');
  async function blank(name, copies, cls, fn) {
    wrap.innerHTML = '';
    guard(name + ': рендерът минава', fn);
    await ticks(); await ticks();
    const imgs = Array.from(wrap.querySelectorAll('img')).filter(i => i.getAttribute('src') === LOGO);
    ok(name + ': ' + copies + ' × <img> с новото лого', !!LOGO && imgs.length === copies, imgs.length);
    ok(name + ': alt и размерът са както досега', imgs.length > 0 && imgs.every(i => i.getAttribute('alt') === 'TeMAX' &&
      i.className === cls && new RegExp('\\.' + cls + '\\{height:24pt;width:auto;').test(wrap.innerHTML)));
  }

  w.llLists = [LIST]; w.llItems = [ITEM];
  await blank('Зареждане', 1, 'lp-logo', () => w.llPrint('L1'));
  await blank('Зареждане — опис на палет', 1, 'lp-logo', () => w.llPrint('L1', '', '1'));
  w.diffReports = [REP]; w.sdData = [LINE];
  await blank('Разлики', 1, 'dp-logo', () => w.loadDiffPrint('rep-1'));
  await blank('Трансфери', 1, 'tf-logo', () => w.renderTransferPrint(TRANSFER, [CARGO], {}));

  section('3) Място вдясно от логото (CSS, не рендер)');
  function rightMm(html, cls) {
    const rule = (html.match(new RegExp('\\.' + cls + '\\{([^}]*)\\}')) || [])[1] || '';
    const m = rule.match(/(?:^|;)margin:0 ([\d.]+)mm 0 [\d.]+mm(?:;|$)/);
    return m ? parseFloat(m[1]) : 0;
  }
  w.renderTransferPrint(TRANSFER, [CARGO], {});
  ok('Трансфери: поне 1mm вдясно от логото', rightMm(wrap.innerHTML, 'tf-logo') >= 1, rightMm(wrap.innerHTML, 'tf-logo'));
  h.close();

  report();
})().catch(e => { console.error(e); process.exit(1); });
