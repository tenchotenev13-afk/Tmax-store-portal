/* Зареждане — „📦 Поръчано“ по групи (29.12.2026, писмо на Полина).

   Балатум, мокет, трева и пътеки поръчва Полина; мушама, протектор и постелка —
   Силвия. Всяка попълва и записва само своето; двата екрана работят върху една
   таблица в паметта (fixtures/supply-orders-db.js). Заявките са като при Монтана,
   седмица 14.12.2026. Кликовете са истински.

   ГРАНИЦИ: не вижда живата база и лейаута (ширината на двата бутона на телефон).
   Пускане: node tests/supply-orders-groups.test.js . */
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks, realClick, btn } = H;
const { store } = require('./fixtures/supply-orders-db');

const STORE = { email: 'mo@temax.bg', display_name: 'Иван Монтана', role: 'store', store_name: 'Монтана' };
const POLINA = { email: 'p@temax.bg', display_name: 'Полина', role: 'supply', store_name: 'Централен офис' };
const SILVIA = { email: 's@temax.bg', display_name: 'Силвия', role: 'supply', store_name: 'Централен офис' };
const TPL = { id: 'tf', name: 'Подови настилки', slug: 'floor-lm', col1_label: 'Места', col2_label: 'За поръчка', target_stores: ['Монтана', 'Петрич'], active: true, sort_order: 0 };
/* Имената са точно от живата бланка (29.12.2026); последният е измислен нов артикул. */
const NAMES = ['Балатум 4м.', 'Балатум 3м.', 'Балатум 1.83м.', 'Мокет 4м.', 'Мокет 2м.', 'Мокет 0.8м.', 'Изкуствена трева 4м.', 'Изкуствена трева 2м.', 'Пътеки', 'Мушама', 'Протектор за маса', 'Постелка за баня', 'Ламинат'];
const ITEMS = NAMES.map((n, k) => ({ id: 'i' + k, template_id: 'tf', name: n, active: true, sort_order: k + 1 }));
const id = n => ITEMS[NAMES.indexOf(n)].id;
const WH = 'Логистичен склад Добрич';
const F1 = 'Попълни: балатум, мокет, трева, пътеки', F2 = 'Попълни: мушама, протектор, постелка', SAVE = '💾 Запиши поръчаното';
const MONTANA = { 'Балатум 4м.': 2, 'Балатум 3м.': 4, 'Балатум 1.83м.': 8, 'Мушама': 10, 'Протектор за маса': 2, 'Постелка за баня': 8 };

const week = boot({ modules: ['supply.js'], user: STORE }).w.supplyWeekStart();
const req = (o, s) => Object.keys(o).map((n, k) => ({ id: 'e' + s + k, template_id: 'tf', item_id: id(n), store_name: s, week_start: week, qty1: 5, qty2: o[n], note: null }));

function env(user, db, entries) {
  const h = boot({ modules: ['pallets.js', 'supply.js'], user,
    data: { supply_templates: [TPL], supply_template_items: ITEMS, supply_entries: entries, users: [{ store_name: 'Монтана' }, { store_name: 'Петрич' }] } });
  const f = h.w.fetch;
  h.w.fetch = (url, init) => {
    if (!/\/rest\/v1\/supply_orders/.test(String(url))) return f(url, init);
    const i = init || {};
    return Promise.resolve(db.handle((i.method || 'GET').toUpperCase(), String(url), i.body ? JSON.parse(i.body) : null, i.headers));
  };
  h.toasts = [];
  h.w.toast = m => { h.toasts.push(m); };
  h.mod = h.doc.getElementById('mod-supply');
  h.open = async () => { h.w.loadSupply(); await ticks(10); };
  h.box = s => Array.from(h.mod.querySelectorAll('.sup-ord-store')).find(r => r.querySelector('b').textContent === (s || 'Монтана'));
  h.click = async (t, s) => { realClick(h.w, btn(h.box(s), t)); await ticks(4); };
  h.drafts = s => Array.from(h.box(s).querySelectorAll('.sup-ord-draft'));
  h.names = s => h.drafts(s).map(d => { const e = d.querySelector('.sup-ord-item'); return e.value ? e.options[e.selectedIndex].text : ''; }).join('|');
  h.srcs = () => h.drafts().map(d => d.querySelector('.sup-ord-src').value).join('|');
  h.set = (n, cls, v) => {
    const el = h.drafts()[n].querySelector(cls), a = el.getAttribute('oninput') || el.getAttribute('onchange');
    el.value = v; h.w.__el = el; h.w.eval('(function(){' + a + '}).call(window.__el)');
  };
  h.last = () => h.toasts[h.toasts.length - 1] || '';
  return h;
}
const saved = db => db.rows.map(r => NAMES[+r.item_id.slice(1)] + ' ' + r.qty).join('|');
const P = 'Балатум 4м.|Балатум 3м.|Балатум 1.83м.', S = 'Мушама|Протектор за маса|Постелка за баня';

(async function () {
  section('1. Монтана: Полина записва само своите, после Силвия — своите');
  {
    const db = store(), ent = req(MONTANA, 'Монтана');
    const p = env(POLINA, db, ent); await p.open();
    ok('два бутона на обект, старият го няма', p.box().querySelectorAll('.sup-ord-fill').length === 2 && !/Попълни от заявеното/.test(p.mod.textContent));
    await p.click(F1);
    ok('Полина: само трите балатума', p.names() === P, p.names());
    p.set(0, '.sup-ord-src', 'w:' + WH);
    await p.click(SAVE);
    ok('записани са трите, без източник за мушамата', saved(db) === 'Балатум 4м. 2|Балатум 3м. 4|Балатум 1.83м. 8', saved(db));
    ok('нищо не остава, съобщението е само за записаното', p.drafts().length === 0 && p.last() === '💾 Записано: 3 реда' && !p.w.portalHasUnsaved(), p.last());

    const s = env(SILVIA, db, ent); await s.open();
    await s.click(F2);
    ok('Силвия: само нейните три', s.names() === S, s.names());
    s.set(0, '.sup-ord-src', 's:К2');
    await s.click(SAVE);
    ok('общо шест реда, нейните от К2', db.rows.length === 6 && db.rows.slice(3).every(r => r.source_name === 'К2' && r.created_by === 'Силвия') && saved(db).endsWith('Мушама 10|Протектор за маса 2|Постелка за баня 8'), saved(db));
    await s.click(F1);
    ok('поръчаното от Полина не се попълва пак, казва се коя група', s.drafts().length === 0 && s.last() === 'Няма заявени количества за попълване: балатум, мокет, трева, пътеки', s.last());

    await p.open();
    const tr = Array.from(p.mod.querySelectorAll('.sup-tr-wh[data-wh="' + WH + '"] tbody tr')).map(r => Array.from(r.children).map(c => c.textContent.trim()).join('|'));
    ok('„За трансфер“: само трите от склада, верни бройки', tr.join(' / ') === 'Балатум 4м.|2|2 / Балатум 3м.|4|4 / Балатум 1.83м.|8|8', tr.join(' / '));
    const o = env(STORE, db, ent); await o.open();
    const e = Array.from(o.mod.querySelectorAll('.sup-exp')).map(x => x.textContent);
    ok('обектът вижда „Очаквано“ и за шестте', e.length === 6 && /Очаквано: 2 \(Склад Добрич/.test(e[0]) && e.some(x => /Очаквано: 10 \(К2/.test(x)), e.join(' / '));

    const x = { sheets: [], aoas: [] };
    p.w.XLSX = { utils: { book_new: () => ({}), aoa_to_sheet: a => { x.aoas.push(a); return {}; }, book_append_sheet: (wb, ws, n) => { x.sheets.push(n); } }, writeFile: () => {} };
    realClick(p.w, p.mod.querySelector('.sup-excel')); await ticks(2);
    ok('Excel: „Поръчано“ с шестте реда и „За трансфер“', x.sheets.join('|') === 'Подови настилки|Поръчано|За трансфер' && x.aoas[1].length === 7, x.sheets.join('|') + ' ' + x.aoas[1].length);
  }

  section('2. Двете групи заедно на един екран');
  {
    const db = store(), p = env(POLINA, db, req(MONTANA, 'Монтана')); await p.open();
    await p.click(F2); await p.click(F1);
    ok('второто попълване добавя, не трие', p.names() === S + '|' + P, p.names());
    await p.click(SAVE);
    ok('никъде няма източник → нищо не се записва', db.rows.length === 0 && /^Мушама: изберете източник/.test(p.last()), p.last());
    p.set(3, '.sup-ord-src', 's:К2');
    ok('източникът се разнася само в своята група', p.srcs() === '|||s:К2|s:К2|s:К2', p.srcs());
    p.set(0, '.sup-ord-note', 'за Силвия');
    p.set(4, '.sup-ord-qty', '0');
    await p.click(SAVE);
    ok('започнатата група се проверява изцяло', db.rows.length === 0 && /^Балатум 3м\.: въведете брой/.test(p.last()), p.last());
    p.set(4, '.sup-ord-qty', '4');
    p.set(5, '.sup-ord-src', '');
    await p.click(SAVE);
    ok('ред без източник в започната група спира записа', db.rows.length === 0 && /^Балатум 1\.83м\.: изберете източник/.test(p.last()), p.last());
    p.set(5, '.sup-ord-src', 's:ЕМСА');
    await p.click(SAVE);
    ok('записва се само започнатата група', saved(db) === 'Балатум 4м. 2|Балатум 3м. 4|Балатум 1.83м. 8', saved(db));
    ok('другата остава на екрана с въведеното', p.names() === S && p.drafts()[0].querySelector('.sup-ord-note').value === 'за Силвия', p.names());
    ok('съобщението казва колко са останали и кои', p.last() === '💾 Записано: 3 реда. Без източник, незаписани: 3 (мушама, протектор, постелка)', p.last());
    ok('останалото още пази страницата', p.w.portalHasUnsaved() === true);
    p.set(0, '.sup-ord-src', 's:К2');
    await p.click(SAVE);
    ok('после се записва и то, без повторение на първите', db.rows.length === 6 && p.drafts().length === 0 && db.rows[3].note === 'за Силвия', saved(db));
  }

  section('3. Обратно: Силвия записва, балатумът чака; провал пази всичко');
  {
    const db = store(), s = env(SILVIA, db, req(MONTANA, 'Монтана')); await s.open();
    await s.click(F1); await s.click(F2);
    s.set(3, '.sup-ord-src', 'other');
    s.set(3, '.sup-ord-other', 'Фирма');
    await s.click(SAVE);
    ok('„друг доставчик“ брои групата за започната, не се разнася', db.rows.length === 0 && /^Протектор за маса: изберете източник/.test(s.last()), s.last());
    s.set(4, '.sup-ord-src', 's:К2');
    db.failWrite = true;
    await s.click(SAVE);
    ok('провал: и шестте реда остават', db.rows.length === 0 && s.drafts().length === 6 && /Грешка/.test(s.last()), s.last());
    db.failWrite = false;
    await s.click(SAVE);
    ok('записани са само нейните', saved(db) === 'Мушама 10|Протектор за маса 2|Постелка за баня 8' && s.names() === P, saved(db));
  }

  {
    const db = store(), p = env(POLINA, db, req(MONTANA, 'Монтана')); await p.open();
    await p.click(F1); await p.click(F2);
    p.set(0, '.sup-ord-src', 's:К2');
    realClick(p.w, btn(p.box(), SAVE));
    p.set(3, '.sup-ord-item', ''); /* преди отговора на сървъра */
    await ticks(4);
    ok('артикулът на чакащ ред е изчистен, докато записът тече: екранът се обновява', db.rows.length === 3 && p.drafts().length === 3 && p.box().querySelectorAll('.sup-ord-line').length === 3 && /незаписани: 3 \(мушама/.test(p.last()), p.last());
  }

  section('4. „+ ред“ и границите');
  {
    const db = store(), p = env(POLINA, db, req({ 'Пътеки': 3, 'Ламинат': 5, 'Мушама': 1, 'Мокет 0.8м.': 2, 'Изкуствена трева 2м.': 9, 'Балатум 4м.': 0 }, 'Монтана')); await p.open();
    await p.click(F1);
    ok('пътеки, мокет, трева и НОВ артикул — в първата; нула — не', p.names() === 'Мокет 0.8м.|Изкуствена трева 2м.|Пътеки|Ламинат', p.names());
    await p.click(F1);
    ok('второ натискане не дублира', p.drafts().length === 4);
    await p.click('+ ред');
    p.set(0, '.sup-ord-src', 's:К2');
    ok('редът без артикул не получава източник', p.srcs() === 's:К2|s:К2|s:К2|s:К2|', p.srcs());
    await p.click(SAVE);
    ok('ред без артикул спира записа, с верния номер', db.rows.length === 0 && p.last() === 'Ред 5: изберете артикул', p.last());
    p.set(4, '.sup-ord-item', id('Мушама')); p.set(4, '.sup-ord-qty', '1');
    await p.click(SAVE);
    ok('ръчен ред от другата група без източник чака', db.rows.length === 4 && p.names() === 'Мушама' && /незаписани: 1 \(мушама/.test(p.last()), p.last());
    await p.click(F2);
    ok('„Попълни“ не повтаря ръчно въведения', p.drafts().length === 1);
  }
  {
    const db = store(), p = env(POLINA, db, req(MONTANA, 'Монтана')); await p.open();
    await p.click(F2); await p.click('+ ред');
    p.set(0, '.sup-ord-src', 's:К2');
    await p.click(SAVE);
    ok('номерът на реда е от екрана, не от записваните', p.last() === 'Ред 4: изберете артикул', p.last());
    const q = env(POLINA, store(), req(MONTANA, 'Монтана')); await q.open();
    await q.click(F1); await q.click(F2); await q.click('+ ред');
    q.set(3, '.sup-ord-src', 's:К2');
    await q.click(SAVE);
    ok('номерът остава от екрана и когато другата група се прескача', q.last() === 'Ред 7: изберете артикул', q.last());
    await q.click(F2, 'Петрич');
    ok('съобщението назовава втората група', q.last() === 'Няма заявени количества за попълване: мушама, протектор, постелка', q.last());
    await q.click(F1, 'Петрич');
    ok('обект без заявки: нищо не се попълва, Монтана не се пипа', q.drafts('Петрич').length === 0 && q.drafts().length === 7);
  }

  report();
})().catch(e => { console.error(e); ok('тестът завърши без изключение', false, e && e.message); report(); });
