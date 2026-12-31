/* Минуси → „📋 Дневен“ се побира в картата (Тенчо, 31.12.2026: „Запази“ и
   колоните на офиса отрязани вдясно). jsdom НЕ смята лейаут — тук се заковават
   мерките в генерирания HTML и логиката на горната лента; самата ширина е
   мерена в Edge с данните на Гоце Делчев (598 реда): най-малко 1598 → 1175 px
   (Контролинг), 1377 → 931 px (обект); мястото в картата при 1280 е ~1190.

   Мутационна проверка (31.12.2026) — резултатите са в края на коментара:
     M1 „Причина“ пак 180px → пада „width и max-width 125px“;
     M2 описанието без white-space:normal → пада „Описание“;
     M3 бутонът без title → пада „видим „Запази“ с title „Запиши““;
     M4 „код — име“ пак 170px → пада „max-width 95px“;
     M5 служител / бележка пак 110px → падат „80px“ и „90px“;
     M6 лентата винаги видима → падат „тясна таблица → скрита“ (двете);
     M7 картата без onscroll → пада с грешка от fire() (няма какво да се вика);
     M8 mnRenderBody не решава за лентата → пада „след търсене“;
     M9 лента и при един обект → падат двете „няма горна лента“.
   Оцелели няма.
*/
'use strict';

const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, fire, ok, section, report, ticks } = H;
const GD = { email: 'managergdelchev@temax.bg', display_name: 'Управител ГД', role: 'manager', store_name: 'Гоце Делчев' };
const ADMIN = { email: 'm.pavlova@temax.bg', display_name: 'Миглена', role: 'admin', store_name: 'Централен офис' };
const PLANTS = [{ plant: '7519', store_name: 'Гоце Делчев' }];
const REASONS = [{ id: 1, label: 'Клиентска поръчка', active: true, sort: 1, requires_note: true, excluded_from_revision: true },
  { id: 2, label: 'Не е преналепено', active: true, sort: 2, requires_note: false, excluded_from_revision: false }];
const PRICES = { '10001': { p: 2.5, u: 'БР' }, '10003': { p: 4, u: 'БР' }, '10004': { p: 3, u: 'БР' }, '20002': { p: 1.5, u: 'БР' }, '20003': { p: 9, u: 'БР' } };

let seq = 0;
const mv = (material, date, qty, extra) => Object.assign({
  id: 'mv-' + (++seq), plant: '7519', store_name: 'Гоце Делчев', material, material_desc: 'АРТИКУЛ ' + material,
  mvt_type: '955', qty, uom: 'БР', mat_doc: '49033' + String(seq).padStart(5, '0'), doc_item: '1', doc_year: 2026, posting_date: date,
  real_code: null, reason_id: null, employee_name: null, note: null, action: null, filled_by: null, filled_at: null, co_comment: null
}, extra || {});
const MOVS = () => { seq = 0; return [
  mv('10001', '2026-11-02', 5, { real_code: '20002', reason_id: 2 }),                 /* mv-1: остатък 3 → 7,50 / 4,50 / 3,00 */
  mv('10002', '2026-11-02', 1, { real_code: '20002', reason_id: 2 }),                 /* mv-2: без цена; заметнат 1,50 */
  mv('10003', '2026-11-03', 2, { uom: 'M2', real_code: '20002, 20003', reason_id: 2 }), /* mv-3: 8,00 ⚠ мярка; два кода → — */
  mv('10004', '2026-11-04', 1),                                                       /* mv-4: 3,00; без заметнат */
  mv('10001', '2026-11-05', -2, { mvt_type: '956' })                                  /* mv-5: 956 — закрива 2 от mv-1 */
]; };

function resp(status, body) {
  const t = body == null ? '' : JSON.stringify(body);
  return Promise.resolve({ ok: status < 300, status, json: () => t ? Promise.resolve(JSON.parse(t)) : Promise.reject(new SyntaxError('empty')), text: () => Promise.resolve(t) });
}
function install(h, db) {
  h.w.fetch = function (url, init) {
    const m = ((init && init.method) || 'GET').toUpperCase();
    const u = String(url);
    const tbl = (u.match(/\/rest\/v1\/([a-z_]+)/) || [])[1];
    const q = decodeURIComponent(u.split('?')[1] || '');
    const body = init && init.body ? JSON.parse(init.body) : null;
    db.log.push({ m, tbl, q, body });
    if (m === 'GET') {
      if (tbl === 'app_settings') return resp(200, [{ key: 'minus_stores', value: 'Гоце Делчев' }]);
      if (tbl === 'minus_plants') return resp(200, PLANTS);
      if (tbl === 'minus_reasons') return resp(200, REASONS);
      if (tbl === 'minus_movements') {
        if (/offset=[1-9]/.test(q)) return resp(200, []);
        return resp(200, db.movs.map(x => Object.assign({}, x)));
      }
      if (tbl === 'product_catalog') {
        if (db.priceFail) return resp(500, { message: 'boom' });
        const codes = ((q.match(/sap_code=in\.\(([^)]*)\)/) || [])[1] || '').split(',').map(s => s.replace(/^"|"$/g, ''));
        return resp(200, codes.filter(c => PRICES[c]).map(c => ({ sap_code: c, sale_price: PRICES[c].p, sale_price_unit: PRICES[c].u })));
      }
      return resp(200, []);
    }
    if (m === 'PATCH') {
      const id = (q.match(/id=eq\.([^&]+)/) || [])[1];
      if (tbl === 'minus_movements') db.movs.filter(x => x.id === id).forEach(x => Object.assign(x, body));
      return resp(204, null);
    }
    return resp(405, { message: 'not in fake' });
  };
}
function env(user, o) {
  const h = boot({ modules: ['client-orders.js', 'revaluation.js', 'revisions.js', 'notifications.js', 'minusi.js'], user, data: {} });
  const db = Object.assign({ movs: MOVS(), log: [] }, o || {});
  install(h, db);
  h.cap = null;
  h.w.XLSX = { utils: { book_new: () => ({}), aoa_to_sheet: aoa => ({ aoa }), book_append_sheet: (wb, ws) => { h.cap = ws.aoa; } }, writeFile: () => {} };
  return { h, db };
}
async function open(h) { await h.w.loadMinusi(); for (let i = 0; i < 8; i++) await ticks(); }
const px = (el, p) => el ? el.style[p] : null;
/* Лейаут за логиката на лентата: картата е 1244 px, съдържанието — w. */
function size(h, w) {
  const c = h.doc.getElementById('mn-daily-card');
  Object.defineProperty(c, 'clientWidth', { configurable: true, value: 1244 });
  Object.defineProperty(c, 'scrollWidth', { configurable: true, value: w });
}

(async function run() {
  section('1. Обектът — мерките на колоните');
  {
    const { h } = env(GD); await open(h);
    const d = h.doc, all = s => Array.from(d.querySelectorAll('#mn-daily ' + s));
    const desc = all('.mn-desc');
    ok('„Описание“: 4 реда, max-width 180px и white-space:normal', desc.length === 4 && desc.every(x => px(x, 'maxWidth') === '180px' && px(x, 'whiteSpace') === 'normal'), desc.map(x => x.getAttribute('style')).join('|'));
    ok('описанието е вътре', desc[0].textContent.indexOf('АРТИКУЛ 1000') === 0, desc[0].textContent);
    const names = all('.mn-names');
    ok('„код — име“: max-width 95px и white-space:normal', names.length === 4 && names.every(x => px(x, 'maxWidth') === '95px' && px(x, 'whiteSpace') === 'normal'));
    const sel = all('select[id^="mn-reason-"]');
    ok('„Причина“: width и max-width 125px', sel.length === 4 && sel.every(x => px(x, 'width') === '125px' && px(x, 'maxWidth') === '125px'));
    ok('… целият текст остава в title', d.getElementById('mn-reason-mv-1').title === 'Не е преналепено', d.getElementById('mn-reason-mv-1').title);
    ok('„Заметнат код“ — 85px', all('input[id^="mn-code-"]').length === 4 && all('input[id^="mn-code-"]').every(x => px(x, 'width') === '85px'));
    ok('„Име на служител“ — 80px', all('input[id^="mn-emp-"]').length === 4 && all('input[id^="mn-emp-"]').every(x => px(x, 'width') === '80px'));
    ok('„Бележка“ — 90px', all('input[id^="mn-note-"]').length === 4 && all('input[id^="mn-note-"]').every(x => px(x, 'width') === '90px'));
    const b = all('td.mn-act button');
    ok('бутонът: видим „Запази“ с title „Запиши“ на всеки ред', b.length === 4 && b.every(x => x.title === 'Запиши' && x.textContent === 'Запази'), b.map(x => x.outerHTML).join('|'));
    ok('колоната с бутона се пренася (без nowrap)', all('td.mn-act').every(x => px(x, 'whiteSpace') !== 'nowrap'));
    const css = Array.from(d.querySelectorAll('#mn-body style')).map(x => x.textContent).join('');
    ok('отстъпът и пренасянето на заглавията важат само за #mn-daily', /^#mn-daily th,#mn-daily td\{padding-left:4px;padding-right:4px;\}#mn-daily th\{white-space:normal;\}$/.test(css), css);
    ok('колоните и редът им са същите', all('thead th').map(x => x.textContent).join('|') === 'Материал|Описание|Дата|Количество|Състояние|Заметнат код|Причина|Име на служител|Бележка|');
    ok('един обект → няма горна лента', !d.getElementById('mn-hscroll'));
    realClick(h.w, b[0]); await ticks(4);
    ok('клик на бутона записва своя ред (mn-act е в реда му)', !!b[0].closest('tr').getAttribute('data-mn-id') && h.calls.toast.length > 0, h.calls.toast.join('|'));
    h.close();
  }

  section('2. Контролинг, един обект — 14 колони, без горна лента');
  {
    const { h } = env(ADMIN); await open(h);
    ok('14 колони', h.doc.querySelectorAll('#mn-daily thead th').length === 14, h.doc.querySelectorAll('#mn-daily thead th').length);
    ok('няма горна лента', !h.doc.getElementById('mn-hscroll'));
    h.close();
  }

  section('3. „Всички обекти“ — горната лента');
  {
    const { h } = env(ADMIN); await open(h);
    h.w.mnSetStore('__all__'); for (let i = 0; i < 10; i++) await ticks();
    const bar = h.doc.getElementById('mn-hscroll'), card = h.doc.getElementById('mn-daily-card');
    ok('лентата е точно НАД картата', !!bar && !!card && bar.nextElementSibling === card);
    size(h, 1244); h.w.mnTopScroll();
    ok('тясна таблица → скрита', bar.style.display === 'none', bar.style.display);
    size(h, 1400); h.w.dispatchEvent(new h.w.Event('resize'));
    ok('широка (след смяна на прозореца) → видима, широка колкото съдържанието', bar.style.display === 'block' && bar.firstChild.style.width === '1400px', bar.outerHTML);
    bar.scrollLeft = 90; fire(h.w, bar, 'scroll');
    ok('скрол на горната мести долната', card.scrollLeft === 90, card.scrollLeft);
    card.scrollLeft = 30; fire(h.w, card, 'scroll');
    ok('скрол на долната мести горната', bar.scrollLeft === 30, bar.scrollLeft);
    size(h, 1244); h.w.mnTopScroll();
    ok('пак тясна → пак скрита', bar.style.display === 'none');
    /* Прерисуване (търсене) — решава се наново върху новата карта. */
    const E = h.w.Element.prototype;
    const sw = Object.getOwnPropertyDescriptor(E, 'scrollWidth'), cw = Object.getOwnPropertyDescriptor(E, 'clientWidth');
    Object.defineProperty(E, 'scrollWidth', { configurable: true, get: () => 1500 });
    Object.defineProperty(E, 'clientWidth', { configurable: true, get: () => 1244 });
    h.w.mnSetSearch('1000');
    ok('след търсене → лентата е видима сама', h.doc.getElementById('mn-hscroll').style.display === 'block');
    h.w.mnRender();
    ok('след пълно рисуване → също', h.doc.getElementById('mn-hscroll').style.display === 'block');
    Object.defineProperty(E, 'scrollWidth', sw); Object.defineProperty(E, 'clientWidth', cw);
    h.w.mnSetView('bymat');
    ok('„Незакрити по артикул“ — без лента и без новите мерки', !h.doc.getElementById('mn-hscroll') && !!h.doc.getElementById('mn-bymat') && !h.doc.querySelector('#mn-body style'));
    h.close();
  }

  report();
})();
