/* Зареждане — „Подови настилки“: „Мокет 2м.“ е изключен, „Мокет 1м.“ е нов (29.12.2026).

   Бланката е в състоянието след supply-moket-1m-data.sql: 13 реда, „Мокет 2м.“ с active=false.
   Редовете идват разбъркани и с изключения, за да се види, че клиентът сам реди и филтрира.
   Решение на Тенчо 29.12: в минала седмица със записи изключеният артикул е „(спрян)“ в
   матрицата, Excel и „🕘 4 седмици“; в бланката, „Попълни“ и „+ ред“ го няма.
   Минала = две седмици назад (на 29.12.2026 това е 14.12). Кликовете са истински.

   ГРАНИЦИ: SQL-ът се проверява само като текст, не се изпълнява; живата база не се вижда.
   Пускане: node tests/supply-moket-1m.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks, realClick, btn } = H;
const { store } = require('./fixtures/supply-orders-db');
const ROOT = path.join(__dirname, '..');

const STORE = { email: 'mo@temax.bg', display_name: 'Иван Монтана', role: 'store', store_name: 'Монтана' };
const POLINA = { email: 'p@temax.bg', display_name: 'Полина', role: 'supply', store_name: 'Централен офис' };
const TPL = { id: 'tf', name: 'Подови настилки', slug: 'floor-lm', col1_label: 'Места', col2_label: 'За поръчка', target_stores: ['Монтана'], active: true, sort_order: 1 };
const ACTIVE = ['Балатум 4м.', 'Балатум 3м.', 'Балатум 1.83м.', 'Мокет 4м.', 'Мокет 0.8м.', 'Мокет 1м.', 'Изкуствена трева 4м.', 'Изкуствена трева 2м.', 'Пътеки', 'Мушама', 'Протектор за маса', 'Постелка за баня'];
const SORT = [1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13];
const ITEMS = ACTIVE.map((n, k) => ({ id: 'i' + SORT[k], template_id: 'tf', sap_code: null, supplier: null, name: n, active: true, sort_order: SORT[k] }))
  .concat([{ id: 'i5', template_id: 'tf', sap_code: null, supplier: null, name: 'Мокет 2м.', active: false, sort_order: 5 }]).reverse();
const F1 = 'Попълни: балатум, мокет, трева, пътеки', F2 = 'Попълни: мушама, протектор, постелка';
const week = boot({ modules: ['supply.js'], user: STORE }).w.supplyWeekStart();
const back = k => boot({ modules: ['supply.js'], user: STORE }).w.supplyAddDays(week, -7 * k);
const OLD = back(2);
const ent = (wk, list) => list.map(x => (
  { id: wk + x[0], template_id: 'tf', item_id: x[0], store_name: 'Монтана', week_start: wk, qty1: 1, qty2: x[1], note: x[2] || null, created_by: 'Иван Монтана', created_at: wk + 'T08:00:00Z' }));
const ENTRIES = ent(week, [['i1', 2], ['i6', 3], ['i7', 4], ['i11', 5]]).concat(ent(OLD, [['i1', 7], ['i5', 9, 'сив'], ['i6', 3]]));
/* Празен запис (изчистени полета) не е „има записи“. */
const EMPTY = Object.assign(ent(back(1), [['i5', null]])[0], { qty1: null });

function env(user, entries) {
  const db = store();
  const h = boot({ modules: ['pallets.js', 'supply.js'], user,
    data: { supply_templates: [TPL], supply_template_items: ITEMS, supply_entries: entries, users: [{ store_name: 'Монтана' }] } });
  const f = h.w.fetch;
  h.posts = [];
  h.w.fetch = (url, init) => {
    const i = init || {}, m = (i.method || 'GET').toUpperCase();
    if (m === 'POST' && /\/supply_entries/.test(String(url))) h.posts.push(JSON.parse(i.body));
    if (!/\/rest\/v1\/supply_orders/.test(String(url))) return f(url, init);
    return Promise.resolve(db.handle(m, String(url), i.body ? JSON.parse(i.body) : null, i.headers));
  };
  h.w.toast = () => {};
  h.mod = h.doc.getElementById('mod-supply');
  h.open = async () => { h.w.loadSupply(); await ticks(10); };
  return h;
}

(async function () {
  section('1. Обектът: бланката');
  {
    const s = env(STORE, []); await s.open();
    const q = Array.from(s.mod.querySelectorAll('input[id^="sup-q2-"]')).map(e => e.id.slice(7));
    const names = q.map(id => ITEMS.find(i => i.id === id).name);
    ok('12 реда в реда на бланката, „Мокет 1м.“ веднага след „Мокет 0.8м.“', names.join('|') === ACTIVE.join('|'), names.join('|'));
    ok('„Мокет 1м.“ се вижда, „Мокет 2м.“ — никъде', s.mod.textContent.includes('Мокет 1м.') && !s.mod.textContent.includes('Мокет 2м.'));
    s.doc.getElementById('sup-q2-i7').value = '6';
    realClick(s.w, btn(s.mod, '💾 Запази')); await ticks(10);
    const p = [].concat.apply([], s.posts);
    ok('заявка за „Мокет 1м.“ се записва на неговия ред', p.length === 1 && p[0].item_id === 'i7' && p[0].qty2 === 6, JSON.stringify(p));
  }

  section('2. Снабдяването: матрица, „Попълни“, „+ ред“');
  {
    const p = env(POLINA, ENTRIES); await p.open();
    const box = () => p.mod.querySelector('.sup-ord-store');
    const drafts = () => Array.from(box().querySelectorAll('.sup-ord-item')).map(e => (e.value ? e.options[e.selectedIndex].text : ''));
    const click = async t => { realClick(p.w, btn(box(), t)); await ticks(4); };
    ok('матрицата: има „Мокет 1м.“, няма „Мокет 2м.“', p.mod.textContent.includes('Мокет 1м.') && !p.mod.textContent.includes('Мокет 2м.'));
    await click(F2);
    ok('бутонът на Силвия: без мокет', drafts().join('|') === 'Мушама', drafts().join('|'));
    await click(F1);
    ok('бутонът на Полина: „Мокет 1м.“ след 0.8м., без „Мокет 2м.“', drafts().join('|') === 'Мушама|Балатум 4м.|Мокет 0.8м.|Мокет 1м.', drafts().join('|'));
    await click('+ ред');
    const sel = Array.from(box().querySelectorAll('.sup-ord-item')).pop();
    const opts = Array.from(sel.options).slice(1).map(o => o.text);
    ok('„+ ред“: същите 12 артикула', opts.join('|') === ACTIVE.join('|'), opts.join('|'));
    /* Първата група е и за непознатите — затова се иска изрично съвпадение по име. */
    const hit = p.w.eval('SUPPLY_ORD_GROUPS').map(g => g.names.some(n => 'Мокет 1м.'.indexOf(n) === 0));
    ok('„Мокет 1м.“ е изрично в групата на Полина, не по подразбиране', hit[0] === true && hit[1] === false, hit.join());
  }

  section('3. Минала седмица със записи за „Мокет 2м.“');
  {
    const p = env(POLINA, ENTRIES.concat([EMPTY])); await p.open();
    const x = { sheets: {} };
    p.w.XLSX = { utils: { book_new: () => ({}), aoa_to_sheet: a => a, book_append_sheet: (wb, ws, n) => { x.sheets[n] = ws; } }, writeFile: () => {} };
    const prev = async () => { realClick(p.w, p.doc.getElementById('sup-week-prev')); await ticks(10); };
    const excel = async () => { x.sheets = {}; realClick(p.w, p.mod.querySelector('.sup-excel')); await ticks(2); return x.sheets; };
    const names = () => Array.from(p.mod.querySelectorAll('.sup-matrix tbody .sup-name-c')).map(e => e.textContent);
    let sh = await excel();
    ok('текуща седмица без записи: няма го и в Excel', !JSON.stringify(sh).includes('Мокет 2м.') && JSON.stringify(sh).includes('Мокет 1м.'));
    await prev();
    ok('седмица само с празен запис: няма го', names().length === 12 && !p.mod.textContent.includes('Мокет 2м.'), names().join('|'));
    await prev();
    const n = names();
    ok('матрицата: „Мокет 2м. (спрян)“ на своето място', n.length === 13 && n[4] === 'Мокет 2м. (спрян)' && n[3] === 'Мокет 4м.' && n[5] === 'Мокет 0.8м.', n.join('|'));
    const row = p.mod.querySelector('.sup-matrix tr[data-item="i5"]');
    const cells = Array.from(row.querySelectorAll('.sup-cell,.sup-total')).map(e => e.textContent).join('|');
    ok('с числата от обекта и в „Общо“', cells === '1|9|1|9', cells);
    ok('само спреният носи „(спрян)“', n.filter(t => /спрян/.test(t)).length === 1);
    sh = await excel();
    const er = sh['Подови настилки'].find(r => /Мокет 2м/.test(r[1]));
    ok('Excel: същият ред и коментарът му', !!er && er.slice(1).join('|') === 'Мокет 2м. (спрян)||1|9|1|9' && sh['Коментари'][1][2] === 'Мокет 2м. (спрян)', JSON.stringify(er) + JSON.stringify(sh['Коментари']));
    const box = () => p.mod.querySelector('.sup-ord-store');
    for (const b of [F1, F2, '+ ред']) { const el = btn(box(), b); realClick(p.w, el); await ticks(4); }
    const sel = Array.from(box().querySelectorAll('.sup-ord-item'));
    ok('„Попълни“ не го взима и в тази седмица', sel.map(e => (e.value ? e.options[e.selectedIndex].text : '')).join('|') === 'Балатум 4м.|Мокет 0.8м.|', sel.map(e => e.value).join('|'));
    ok('„+ ред“ не го предлага', Array.from(sel[0].options).slice(1).map(o => o.text).join('|') === ACTIVE.join('|'));
  }

  section('4. Обектът: „🕘 4 седмици“');
  {
    const s = env(STORE, ENTRIES.concat([EMPTY])); await s.open();
    ok('бланката: няма го, макар да има минали записи', s.mod.querySelectorAll('input[id^="sup-q2-"]').length === 12 && !s.mod.textContent.includes('Мокет 2м.'));
    const open = async id => { realClick(s.w, btn(s.doc.getElementById('sup-q2-' + id).closest('tr'), '4 седмици')); await ticks(8); return s.doc.getElementById('sup-hist-ov'); };
    let ov = await open('i1');
    const st = ov.querySelectorAll('.sup-hist-stopped');
    ok('в прозореца: „Мокет 2м. (спрян)“ само със седмицата със записи', st.length === 1 && st[0].textContent.indexOf('Мокет 2м. (спрян)') === 0 &&
      Array.from(st[0].querySelectorAll('.sup-hist-week')).map(e => e.getAttribute('data-week')).join() === OLD, st.length ? st[0].textContent : 'няма');
    ok('с числата и коментара', st.length === 1 && Array.from(st[0].querySelectorAll('.sup-hist-q')).map(e => e.textContent).join('|') === 'Места: 1|За поръчка: 9' && /сив/.test(st[0].textContent));
    const own = Array.from(ov.querySelectorAll('.sup-hist > .sup-hist-week')).map(e => e.textContent);
    ok('самият артикул: четирите му седмици с неговите числа', own.length === 4 && /За поръчка: 7/.test(own[1]) && own.filter(t => /няма запис/.test(t)).length === 3, own.join(' / '));
    const c = env(STORE, ent(OLD, [['i1', 7]]).concat([EMPTY])); await c.open();
    realClick(c.w, btn(c.doc.getElementById('sup-q2-i1').closest('tr'), '4 седмици')); await ticks(8);
    ov = c.doc.getElementById('sup-hist-ov');
    ok('без записи за спрения: няма такъв блок', /За поръчка: 7/.test(ov.textContent) && !ov.querySelector('.sup-hist-stopped') && !ov.textContent.includes('Мокет 2м.'));
  }

  section('5. SQL-ът с данните (като текст)');
  {
    const code = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/--.*$/gm, '');
    const up = code('supply-moket-1m-data.sql'), down = code('supply-moket-1m-data-down.sql');
    ok('нищо не се трие; „Мокет 2м.“ само се изключва', !/\bdelete\b/i.test(up) && /set active = false\s+where template_id = tid and name = 'Мокет 2м\.'/.test(up));
    ok('новият ред е след „Мокет 0.8м.“, без SAP код, активен', /name = 'Мокет 0\.8м\.' and active;/.test(up) && /values \(tid, null, 'Мокет 1м\.', null, true, pos \+ 1\)/.test(up));
    ok('rollback: проверка за записи и поръчки преди триенето', down.indexOf('supply_entries where item_id = iid') > 0 && down.indexOf('supply_orders where item_id = iid') > 0 &&
      down.indexOf('supply_orders where item_id = iid') < down.indexOf('delete from') && /set active = true where template_id = tid and name = 'Мокет 2м\.'/.test(down));
  }

  report();
})().catch(e => { console.error(e); ok('тестът завърши без изключение', false, e && e.message); report(); });
