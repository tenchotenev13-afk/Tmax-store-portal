/* Рамката по брандбука (print-blank.js, 31.12.2026) в трите документа, които излизат от
   фирмата: Клиентски, Транспорт (2 копия на лист, всяко със своя горна И долна част) и
   ППП (1 горна, 1 долна, прозорец about:blank). Вътрешните бланки са без нея.

   Видът на хартия НЕ се проверява тук — jsdom не смята лейаут. Потвърден е с PDF от
   headless Edge с реални заявки (31.12.2026).

   Мутации (31.12.2026), 9, всички убити, оцелели няма:
     a) без долната част на второто копие в transport.js;
     b) логото с един променен знак в print-blank.js;
     c) относителен адрес към шрифта (ППП е about:blank);
     d) без lang="bg" на долната част;
     e) смаляването за телефон извън @media screen;
     f) ППП без break-inside:avoid (рамката застъпва текста на втори лист);
     g) второто копие на Клиентски без рамка;
     h) „Печат“ без изчакване на шрифта;
     i) page-break avoid обратно на линията за рязане (.cp-cut).

   Пускане:  node tests/print-blank.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, realClick, guard, ticks, tsOffset } = H;

const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const LOGO_SHA = '79adff4f39ff61c2a57eba4e53ffa182f4f1815f717de00545ce991c26da40fd';
const SVG = 'data:image/svg+xml;base64,';
const FONT = 'fonts/Montserrat-brand.woff2';
const HEAD_TXT = 'Национален телефон: 0700 10 396Адрес: Централен офис, ул. „Македония“ №29-А,Варна 9002, България';

const ADMIN = { id: 'u1', email: 'admin@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис', assigned_stores: [] };
const TRANSPORT = { id: 'tr-1', store_name: 'Троян', customer_name: 'Иван Петров', address: 'ул. 1',
                    phone: '0888111222', product: 'ПАРКЕТ', qty: 1, date: '2026-12-26', status: 'pending' };
const ORDER = { id: 'o1', in_num: 'Троян-1', store_name: 'Троян', fulfiller: 'Габрово', status: 'pending',
                date: '2026-12-20', customer_name: 'Иван Петров', product: 'ПАРКЕТ', sap: '111', qty: 5, unit: 'кв.м',
                items: [{ product: 'ПАРКЕТ', sap: '111', qty: 5, unit: 'кв.м' }], created_at: tsOffset(-1) };
const PPP = { id: 'd-1', source: 'diff', store_name: 'Раднево', supplier: 'ЕЛМАК ЕООД', product_name: 'ЦИРКУЛЯР',
              sap_code: '20923', quantity: '7', order_number: '4100141066', status: 'pending', reason: 'Излишък', photos: [] };
const LIST = { id: 'L1', warehouse: 'Логистичен склад Търговище', list_date: '2026-09-02', status: 'sent',
               executed_by: 'Иван', created_by: 'Склад', created_at: '2026-09-02T06:00:00.000Z' };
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

/* Прави @media блокове: [условие, съдържание]. */
function media(css) {
  const out = []; let i = 0;
  while ((i = css.indexOf('@media', i)) >= 0) {
    const o = css.indexOf('{', i); let d = 1, j = o + 1;
    for (; j < css.length && d; j++) { if (css[j] === '{') d++; else if (css[j] === '}') d--; }
    out.push([css.slice(i + 6, o).trim(), css.slice(o + 1, j - 1)]); i = j;
  }
  return out;
}

(async function () {
  section('1) Файловете');
  ok('temax-logo-slogan.svg е изчистеният оригинал (SHA-256)', sha(fs.readFileSync(path.join(ROOT, 'temax-logo-slogan.svg'))) === LOGO_SHA);
  const woff = fs.readFileSync(path.join(ROOT, FONT));
  ok('шрифтът е woff2, а SHA-256 и размерът са вписани във fonts/README.md', woff.toString('latin1', 0, 4) === 'wOF2' &&
    read('fonts/README.md').indexOf(sha(woff)) >= 0 && read('fonts/README.md').indexOf(String(woff.length).replace(/(\d)(?=(\d{3})+$)/g, '$1 ')) >= 0);
  ok('лицензът OFL е до шрифта', /SIL Open Font License/i.test(read('fonts/OFL-Montserrat.txt')));
  ok('index.html: print-blank.js е веднага след shared.js',
    /<script src="shared\.js"><\/script>\n<script src="print-blank\.js"><\/script>/.test(read('index.html')));
  const sw = read('sw.js');
  ['print-blank.js', 'temax-logo-slogan.svg', FONT].forEach(f => ok('sw.js кешира ' + f, sw.indexOf("'/Tmax-store-portal/" + f + "'") >= 0));
  const users = fs.readdirSync(ROOT).filter(f => /\.js$/.test(f) && /\bpb(Css|Top|Bottom|Half|Page)\(/.test(read(f))).sort();
  ok('рамката е само в трите документа', users.join() === 'client-orders.js,print-blank.js,stock-returns.js,transport.js', users.join());

  const h = boot({
    modules: ['transport.js', 'client-orders.js', 'transfers.js', 'pallets.js', 'bulletin.js',
              'stock-returns.js', 'stock-differences.js', 'loading.js'],
    user: ADMIN,
    data: { loading_lists: [LIST], loading_list_items: [ITEM], transport_orders: [TRANSPORT], transfers: [TRANSFER],
            transfer_cargo: [CARGO], transfer_cargo_events: [], differences_reports: [REP], stock_differences: [LINE],
            client_orders: [ORDER], stock_returns: [], goods_transit: [], contacts: [], users: [], stores: [] }
  });
  const w = h.w, wrap = h.doc.getElementById('mod-print');
  w.showModule = function () {};
  const base = w.location.href;

  /* Общото за трите: n горни и n долни части, с точния текст, логото и шрифта. */
  function frame(name, root, n) {
    const tops = Array.from(root.querySelectorAll('.pb-top')), bots = Array.from(root.querySelectorAll('.pb-bot'));
    ok(name + ': ' + n + ' горна и ' + n + ' долна част', tops.length === n && bots.length === n, tops.length + ' / ' + bots.length);
    ok(name + ': текстът горе', tops.length > 0 && tops.every(t => t.textContent === HEAD_TXT), tops[0] && tops[0].textContent);
    ok(name + ': „Строителни хипермаркети“ и www.temax.bg долу, без връзка', bots.length > 0 && bots.every(b =>
      b.querySelector('.pb-slogan').textContent === 'Строителни хипермаркети' &&
      b.querySelector('.pb-site').textContent === 'www.temax.bg' && !b.querySelector('a')));
    ok(name + ': lang="bg" на всяка част', tops.concat(bots).length === 2 * n && tops.concat(bots).every(x => x.getAttribute('lang') === 'bg'));
    const src = tops.map(t => (t.querySelector('img') || { getAttribute: () => '' }).getAttribute('src') || '');
    ok(name + ': логото е SVG data URI с верния SHA-256', src.length === n && src.every(s => s.indexOf(SVG) === 0 &&
      sha(Buffer.from(s.slice(SVG.length), 'base64')) === LOGO_SHA));
    ok(name + ': старото PNG лого го няма', root.querySelectorAll('img').length === n && root.innerHTML.indexOf('data:image/png') < 0);
    const css = Array.from(root.querySelectorAll('style')).map(s => s.textContent).join('');
    const url = (css.match(/@font-face\{[^}]*url\('([^']+)'\)/) || [])[1] || '';
    ok(name + ': @font-face с абсолютен адрес до шрифта', /^https?:\/\//.test(url) && url === new URL(FONT, base).href, url);
    ok(name + ': цветът излиза и без „Фонова графика“', /print-color-adjust:exact/.test(css));
    return css;
  }
  /* Тесен екран: zoom само в @media screen, никъде в печата или извън @media. */
  function narrow(name, css, cls) {
    const m = media(css), zoom = m.filter(x => /zoom:/.test(x[1]));
    ok(name + ': смаляването е само в @media screen and (max-width)', zoom.length > 10 && zoom.every(x => /^screen and \(max-width:\d+px\)$/.test(x[0])) &&
      (css.match(/zoom:/g) || []).length === zoom.length, zoom.length);
    const at = px => { let z = 1; zoom.forEach(x => { if (px <= +x[0].match(/\d+/)[0]) z = +x[1].match(new RegExp('^\\.' + cls + '\\{zoom:([\\d.]+);\\}$'))[1]; }); return z; };
    const side = cls === 'pb-sheet' ? 32 : 0;
    const bad = []; for (let px = 300; px <= 1000; px++) { const free = px - side - (px > 640 ? 17 : 0); if (at(px) * 794 > free && free < 794) bad.push(px); }
    ok(name + ': от 300 до 1000px листът се събира в ширината', bad.length === 0, bad.slice(0, 8).join());
    ok(name + ': на 375px е смален, на 1280px е в цял размер', at(375) < .5 && at(375) > .35 && at(1280) === 1, at(375));
  }

  section('2) Клиентски и Транспорт — 2 копия, всяко самостоятелна бланка');
  function halves(name, inner) {
    const css = frame(name, wrap, 2);
    const hs = Array.from(wrap.querySelectorAll('.pb-half'));
    ok(name + ': всяко копие има своя горна част, съдържание и долна част', hs.length === 2 && hs.every(x =>
      x.querySelectorAll('.pb-top').length === 1 && x.querySelectorAll('.pb-bot').length === 1 && x.querySelectorAll(inner).length === 1));
    const cut = Array.from(wrap.querySelectorAll('.cp-cut,.p-cut'));
    ok(name + ': рязането е между двете копия', cut.length === 1 && cut[0].previousElementSibling === hs[0] && cut[0].nextElementSibling === hs[1]);
    const pr = media(css).filter(x => x[0] === 'print').map(x => x[1]).join('');
    ok(name + ': @page A4, margin 0', /@page\{size:A4 portrait;margin:0;\}/.test(pr) && (css.match(/@page/g) || []).length === 1);
    /* Дълга заявка: копието не се разрязва между листовете. avoid на линията за рязане
       слепва двете копия и Chromium реже второто по средата (видяно в PDF, 31.12.2026). */
    ok(name + ': копието не се дели, а линията за рязане не слепва двете', /\.pb-half\{[^}]*page-break-inside:avoid;/.test(css) &&
      !/(before|after):avoid/.test(css));
    const mm = +(css.match(/\.pb-half\{[^}]*min-height:([\d.]+)mm/) || [])[1];
    ok(name + ': 2 копия + 4mm рязане < 297mm', mm > 140 && 2 * mm + 4 < 297, mm);
    narrow(name, css, 'pb-sheet');
  }
  /* Бутонът чака шрифта: първо fonts.ready, после печат. */
  async function printBtn(name, win, doc) {
    let go, n = 0; Object.defineProperty(doc, 'fonts', { configurable: true, value: { ready: new Promise(r => { go = r; }) } });
    win.print = () => { n++; };
    const b = Array.from(doc.querySelectorAll('button')).find(x => /Принтирай/.test(x.textContent));
    realClick(win, b); await ticks();
    const before = n; go(); await ticks();
    ok(name + ': „Печат“ чака шрифта, после печата веднъж', before === 0 && n === 1, before + ' / ' + n);
  }
  w.clientOrders = [Object.assign({ _status: w.calcStatus(null, 'pending'), _days: 1 }, ORDER)];
  if (guard('Клиентски: рендерът минава', () => w.loadPrint('o1'))) { halves('Клиентски', '.cp-card'); await printBtn('Клиентски', w, h.doc); }
  wrap.innerHTML = '';
  w.transportOrders = [TRANSPORT];
  if (guard('Транспорт: рендерът минава', () => w.loadTransportPrint('tr-1'))) { halves('Транспорт', '.p-half'); await printBtn('Транспорт', w, h.doc); }

  section('3) ППП — цял лист, в прозорец about:blank');
  {
    let html = ''; w.srData = [PPP];
    w.open = () => ({ document: { write: s => { html += s; }, close: () => {} }, focus: () => {} });
    w.srPrintPpp('d-1');
    const { JSDOM } = require('jsdom');
    const p = new JSDOM(html, { runScripts: 'dangerously' }).window;
    const css = frame('ППП', p.document.documentElement, 1);
    ok('ППП: съдържанието е между горната и долната част', !!p.document.querySelector('.pb-page .pb-body h1') && !!p.document.querySelector('.pb-body .signs'));
    ok('ППП: @page margin 0; рамката е fixed при печат (на всеки лист)', /@page\{size:A4 portrait;margin:0;\}/.test(css) &&
      media(css).some(x => x[0] === 'print' && /\.pb-top,\.pb-bot\{position:fixed;\}/.test(x[1])));
    ok('ППП: мястото за рамката се повтаря на всеки лист (40 / 30mm)',
      /\.pb-gap-top\{display:table-header-group;break-inside:avoid;\}\.pb-gap-top>div\{height:40mm;\}/.test(css) &&
      /\.pb-gap-bot\{display:table-footer-group;break-inside:avoid;\}\.pb-gap-bot>div\{height:30mm;\}/.test(css));
    narrow('ППП', css, 'pb-page');
    await printBtn('ППП', p, p.document);
    p.close();
  }

  section('4) Вътрешните бланки — без новата рамка');
  async function inner(name, fn) {
    wrap.innerHTML = ''; guard(name + ': рендерът минава', fn); await ticks(); await ticks();
    ok(name + ': има бланка, няма рамка', wrap.querySelectorAll('img').length > 0 && !wrap.querySelector('[class^="pb-"]') && wrap.innerHTML.indexOf(SVG) < 0);
  }
  w.llLists = [LIST]; w.llItems = [ITEM]; w.diffReports = [REP]; w.sdData = [LINE];
  await inner('Зареждане', () => w.llPrint('L1'));
  await inner('Разлики', () => w.loadDiffPrint('rep-1'));
  await inner('Трансфери', () => w.renderTransferPrint(TRANSFER, [CARGO], {}));
  h.close();
  report();
})().catch(e => { console.error(e); process.exit(1); });
