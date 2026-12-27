/* „За връщане" → „По разлики": бутон „🖨 ППП" — приемо-предавателен протокол
   за връщане към доставчик (Цветелина Тенева, писмо 17.12.2026).

     · бутонът е само в „По разлики", на всеки ред — и за взета / приключена,
       и за роля без право на редакция;
     · srPppHtml: полетата от реда; празно поле → празно, не „—" / null;
     · блокиран изскачащ прозорец → червен toast, не мълчание;
     · логото: абсолютен адрес (прозорецът е about:blank), alt, видимо и при печат.

   Мутации (27.12.2026), 6, всички убити, оцелели няма: бутон и в „По
   рекламации"; скрит при !canEdit; без escape на product_name; скрит при
   взета; мълчание при блокиран прозорец; винаги първият ред.
   Логото (28.12.2026), 5, всички убити, оцелели няма: относителен src; без <img>;
   .logo с display:none и .head с visibility:hidden в @media print; без alt.

   Пускане:  node tests/sr-ppp.test.js .
*/
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, realClick } = H;

const ADMIN = { email: 'c.teneva@temax.bg', display_name: 'Цветелина Тенева', role: 'admin', store_name: 'Централен офис', assigned_stores: [] };
const STORE = { email: 'radnevo@temax.bg', display_name: 'Склад Раднево', role: 'sklad', store_name: 'Раднево', assigned_stores: [] };
const VIEWER = { email: 'v@temax.bg', display_name: 'Само преглед', role: 'viewer', store_name: 'Раднево', assigned_stores: [] };

function row(o) {
  return Object.assign({ id: 'd-1', source: 'diff', store_name: 'Раднево', supplier: 'ЕЛМАК ЕООД',
    product_name: 'ЦИРКУЛЯР', sap_code: '20923', quantity: '7', order_number: '4100141066',
    purchase_order: null, id_euro: null, plant: '5521', doc_date: null, withdrawal_date: null,
    confirmed_date: null, status: 'pending', reason: 'Излишък от разлика', courier_info: '',
    control_comment: null, controller_comment: null, store_comment: null, expiry_date: null,
    diff_line_id: null, photos: [] }, o);
}
const ROWS = [row(), row({ id: 'd-2', product_name: 'ВЗЕТ', status: 'taken' }),
  row({ id: 'd-3', product_name: 'ПРИКЛЮЧЕН', status: 'completed' }),
  row({ id: 'c-1', source: 'complaint', product_name: 'РЕКЛАМАЦИЯ' })];

function env(user, tab) {
  const h = boot({ modules: ['stock-returns.js', 'stock-differences.js'], user, confirm: true,
    data: { stock_returns: ROWS, stock_differences: [], users: [{ store_name: 'Раднево' }] } });
  h.w.srData = JSON.parse(JSON.stringify(ROWS));
  h.w.srTab = tab; h.w.srFilter = 'all'; h.w.srStoreFilter = ''; h.w.srSupplierFilter = ''; h.w.srSearch = '';
  h.w.renderStockReturns();
  return h;
}
const mod = h => h.doc.getElementById('mod-stock-returns');
const trs = h => Array.from(mod(h).querySelectorAll('tbody tr'));
const ppp = el => Array.from(el.querySelectorAll('button')).filter(b => b.textContent.indexOf('ППП') >= 0);
/* Протоколът като документ: проверките са по клетка, не по подниз в целия HTML. */
const LOGO = 'https://portal.test/x/temax-logo.png';
const parse = (h, r) => new h.w.DOMParser().parseFromString(h.w.srPppHtml(r, LOGO), 'text/html');
/* Вижда ли се елементът при печат: страницата със правилата от @media print, извадени навън. */
function printShown(html) {
  const { JSDOM } = require('jsdom');
  const flat = html.replace(/@media print\{((?:[^{}]*\{[^{}]*\})*)\}/g, '$1');
  const w = new JSDOM(flat).window;
  const vis = el => {
    if (!el) return false;
    for (let x = el; x; x = x.parentElement) {
      const s = w.getComputedStyle(x);
      if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false;
    }
    return true;
  };
  const out = { logo: vis(w.document.querySelector('img')), button: vis(w.document.querySelector('.noprint button')) };
  w.close();
  return out;
}
const tds = d => Array.from(d.querySelectorAll('tbody td')).map(x => x.textContent);

(async function run() {
  section('1. Къде има бутон');
  {
    const h = env(ADMIN, 'diff');
    ok('„По разлики": 3 реда, по един бутон „ППП" на ред (и взета, и приключена)',
      trs(h).length === 3 && trs(h).every(tr => ppp(tr).length === 1), trs(h).map(tr => ppp(tr).length).join(','));
    h.close();
    const c = env(ADMIN, 'complaint');
    ok('„По рекламации": редът е там, бутон „ППП" няма', trs(c).length === 1 && ppp(mod(c)).length === 0, trs(c).length + ' / ' + ppp(mod(c)).length);
    c.close();
    const v = env(VIEWER, 'diff');
    ok('фикстурата: ролята няма право на редакция', !v.w.canEditSR());
    ok('без право на редакция: „ППП" е на всеки ред и е единственият бутон',
      trs(v).length === 3 && trs(v).every(tr => ppp(tr).length === 1 && tr.querySelectorAll('button').length === 1),
      trs(v).map(tr => tr.querySelectorAll('button').length).join(','));
    v.close();
  }

  section('2. srPppHtml — съдържание');
  {
    const h = env(STORE, 'diff');
    const d = parse(h, row()), t = d.body.textContent;
    ok('заглавие и подзаглавие', d.querySelector('h1').textContent === 'ПРИЕМО-ПРЕДАВАТЕЛЕН ПРОТОКОЛ' && t.indexOf('за връщане на стока към доставчик') >= 0);
    ok('датата е празна линия', t.indexOf('Дата: ____________') >= 0);
    ok('Предал: ТеМАХ — обект Раднево', t.indexOf('Предал: ТеМАХ — обект Раднево') >= 0, t);
    ok('Приел: ЕЛМАК ЕООД', t.indexOf('Приел: ЕЛМАК ЕООД') >= 0, t);
    ok('колоните', Array.from(d.querySelectorAll('th')).map(x => x.textContent).join('|') === '№|SAP код|Артикул|К-во|М.ед.|Поръчка');
    ok('редът', tds(d).join('|') === '1|20923|ЦИРКУЛЯР|7|бр.|4100141066', tds(d).join('|'));
    ok('причината', t.indexOf('Причина: Излишък от разлика') >= 0);
    ok('два блока подписи', d.querySelectorAll('.sign').length === 2 && (t.match(/\(име, подпис\)/g) || []).length === 2);
    const css = d.querySelector('style').textContent;
    ok('бутонът за печат е скрит при печат; A4', /window\.print\(\)/.test(d.querySelector('.noprint button').getAttribute('onclick')) &&
      /@media print\{\.noprint\{display:none;\}/.test(css) && /@page\{size:A4/.test(css));

    const img = d.querySelectorAll('.head img');
    ok('логото: едно, в заглавния блок, с подадения адрес и alt', img.length === 1 && img[0].getAttribute('src') === LOGO &&
      img[0].getAttribute('alt') === 'ТеМАХ' && !!d.querySelector('.head h1'));
    ok('логото е 14 мм, горе вляво', /\.logo\{position:absolute;left:0;top:0;height:14mm;\}/.test(css));
    /* Печатните правила се прилагат наистина: @media print се разгръща и се гледа изчисленият стил. */
    const shown = printShown(h.w.srPppHtml(row(), LOGO));
    ok('при печат логото се вижда, бутонът — не', shown.logo && !shown.button, JSON.stringify(shown));

    const e = parse(h, row({ supplier: null, reason: null, sap_code: null, product_name: null, quantity: null, order_number: undefined }));
    const et = e.body.textContent;
    ok('празни полета → празни клетки, не „—"', tds(e).join('|') === '1||||бр.|', tds(e).join('|'));
    ok('без доставчик → линия', /Приел: _{10,}/.test(et), et);
    ok('няма null / undefined', !/null|undefined/.test(h.w.srPppHtml(row({ supplier: null, reason: null, sap_code: null, product_name: null, quantity: null, order_number: undefined }))));
    ok('няма ред „Причина:"', et.indexOf('Причина:') < 0);

    const bad = '<script>alert(1)</script>';
    ['product_name', 'supplier', 'store_name', 'sap_code', 'quantity', 'order_number', 'reason'].forEach(f => {
      const x = parse(h, row({ [f]: bad }));
      ok(f + ' с <script> е escape-нат', !x.querySelector('script') && x.body.textContent.indexOf(bad) >= 0);
    });
    h.close();
  }

  section('3. Клик на „ППП"');
  {
    const h = env(STORE, 'diff');
    const out = { html: '', closed: 0 };
    h.w.open = () => ({ document: { write: s => { out.html += s; }, close: () => { out.closed++; } }, focus: () => {} });
    realClick(h.w, ppp(trs(h)[1])[0]);
    ok('в прозореца е протоколът на СЪЩИЯ ред', tds(new h.w.DOMParser().parseFromString(out.html, 'text/html'))[2] === 'ВЗЕТ' && out.html.indexOf('ВЗЕТ') >= 0 && out.closed === 1);
    const src = (new h.w.DOMParser().parseFromString(out.html, 'text/html').querySelector('img') || { getAttribute: () => '' }).getAttribute('src');
    ok('логото в прозореца е с абсолютен адрес до портала', /^https?:\/\//.test(src) && /\/temax-logo\.png$/.test(src) &&
      src === new URL('temax-logo.png', h.w.location.href).href, src);
    ok('без toast', h.calls.toast.length === 0, h.calls.toast.join(' | '));
    ok('нищо не се записва', h.calls.post.length === 0 && h.calls.patch.length === 0);

    const seen = [];
    h.w.toast = (m, c) => seen.push([m, c]);
    h.w.open = () => null;
    realClick(h.w, ppp(trs(h)[0])[0]);
    ok('блокиран прозорец → един червен toast', seen.length === 1 && seen[0][1] === '#dc2626' &&
      seen[0][0] === 'Браузърът блокира прозореца — разреши изскачащите прозорци за портала', JSON.stringify(seen));
    h.close();
  }
  report();
})().catch(e => { console.error(e); process.exit(1); });
