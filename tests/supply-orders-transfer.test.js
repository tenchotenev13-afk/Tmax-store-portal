/* Зареждане — „🚚 За трансфер“, етап 2 (supply-orders-transfer-schema.sql, 27.12.2026).

   Сборът за склада, „трансферът е направен“, отмяната, „🚚 Пътува“ при обекта,
   Excel и „🕘 4 седмици“. Екраните работят върху ЕДНА таблица в паметта
   (fixtures/supply-orders-db.js), кликовете са истински.

   ГРАНИЦИ: не вижда живата база и лейаута.
   Пускане: node tests/supply-orders-transfer.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks, realClick, btn } = H;
const { store, UPDATABLE } = require('./fixtures/supply-orders-db');
const ROOT = path.resolve(process.argv[2] || '.');

const STORE = { email: 'sl@temax.bg', display_name: 'Иван Сливен', role: 'store', store_name: 'Сливен' };
const SUPPLY = { email: 's@temax.bg', display_name: 'Полина', role: 'supply', store_name: 'Централен офис' };
const ACC = { email: 'acc@temax.bg', display_name: 'Счетоводител', role: 'accounting', store_name: 'Централен офис' };
const TPL = { id: 'tf', name: 'Подови настилки', slug: 'floor-lm', col1_label: 'Места', col2_label: 'За поръчка', target_stores: ['Петрич', 'Сливен'], active: true, sort_order: 0 };
const ITEMS = [
  { id: 'i4', template_id: 'tf', name: 'Балатум 4м.', active: true, sort_order: 1 },
  { id: 'i2', template_id: 'tf', name: 'Балатум 1.83м.', active: true, sort_order: 2 }
];
const DB = 'Логистичен склад Добрич', TG = 'Логистичен склад Търговище';

function env(user, db, extra) {
  const h = boot(Object.assign({ modules: ['pallets.js', 'supply.js'], user,
    data: { supply_templates: [TPL], supply_template_items: ITEMS, supply_entries: [], users: [{ store_name: 'Сливен' }, { store_name: 'Петрич' }] } }, extra || {}));
  const f = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (/\/rest\/v1\/supply_orders/.test(String(url))) {
      const i = init || {};
      return Promise.resolve(db.handle((i.method || 'GET').toUpperCase(), String(url), i.body ? JSON.parse(i.body) : null, i.headers));
    }
    return f(url, init);
  };
  h.toasts = [];
  h.w.toast = (m, c) => { h.toasts.push({ m, c }); };
  h.mod = h.doc.getElementById('mod-supply');
  h.open = async () => { h.w.loadSupply(); await ticks(10); };
  return h;
}
const W0 = boot({ modules: ['supply.js'], user: STORE }).w;
const wk = n => W0.supplyAddDays(W0.supplyWeekStart(), 7 * n);
const TODAY = W0.today();
const dm = w => w.slice(8, 10) + '.' + w.slice(5, 7);
const O = o => Object.assign({ template_id: 'tf', item_id: 'i4', store_name: 'Сливен', week_start: wk(0), qty: 3, source_kind: 'warehouse', source_name: DB }, o);
const T = (d, at) => ({ transfer_date: d, transferred_at: at || '2026-12-20T10:00:00.000Z', transferred_by: 'Полина' });
function fire(h, el, v) {
  const attr = el.getAttribute('oninput') || el.getAttribute('onchange');
  if (el.type === 'checkbox') el.checked = v; else el.value = v;
  h.w.__el = el;
  h.w.eval('(function(){' + attr + '}).call(window.__el)');
}
const box = (h, s) => Array.from(h.mod.querySelectorAll('.sup-ord-store')).find(r => r.querySelector('b').textContent === s);
const line = (h, id) => h.mod.querySelector('.sup-ord-line[data-order="' + id + '"]');
const wh = (h, n) => h.mod.querySelector('.sup-tr-wh[data-wh="' + n + '"]');
/* Таблицата на склада като текст: „Име|Петрич|Сливен|Общо“ и редовете. */
const grid = (h, n) => { const e = wh(h, n); return e ? Array.from(e.querySelectorAll('tr')).map(r => Array.from(r.children).map(c => c.textContent.trim()).join('|')).join(' / ') : ''; };
const last = h => (h.toasts[h.toasts.length - 1] || {}).m || '';
const lastC = h => (h.toasts[h.toasts.length - 1] || {}).c || '';
const exp = h => Array.from(h.mod.querySelectorAll('.sup-exp'));
const patches = db => db.log.filter(x => x.method === 'PATCH');
const tick = (h, n, s, on) => fire(h, Array.from(wh(h, n).querySelectorAll('.sup-tr-store')).find(c => c.parentNode.textContent.trim() === s), on);
const mark = async (h, n) => { realClick(h.w, wh(h, n).querySelector('.sup-tr-done')); await ticks(4); };

(async function () {
  section('1. Сборът: само „от склад“, само неприключени, складовете поотделно, всички седмици');
  {
    const db = store([
      O({ qty: 3 }), O({ qty: 2, week_start: wk(-1) }), O({ qty: 4, store_name: 'Петрич' }),
      O({ item_id: 'i2', qty: 1, note: '3,5м <b>кит.</b>' }),
      O({ qty: 50, source_kind: 'supplier', source_name: 'К2' }),
      O({ qty: 60, week_start: wk(-2), arrived_at: '2026-12-20T10:00:00Z' }),
      O({ qty: 70, week_start: wk(-3), closed_at: '2026-12-20T10:00:00Z' }),
      O({ qty: 80, item_id: 'i2', store_name: 'Петрич', ...T(TODAY) }),
      O({ qty: 7, source_name: TG }),
      O({ qty: 5, week_start: wk(-6), store_name: 'Петрич' })
    ]);
    const p = env(SUPPLY, db); await p.open();
    ok('Добрич: по артикул и обект, с „Общо“', grid(p, DB) === 'Име|Петрич|Сливен|Общо / Балатум 4м.|9|5|14 / Балатум 1.83м.||1|1', grid(p, DB));
    ok('Търговище — отделно', grid(p, TG) === 'Име|Сливен|Общо / Балатум 4м.|7|7', grid(p, TG));
    ok('бутонът казва редове и бройки', /\(5 реда, 15 бр\.\)/.test(btn(wh(p, DB), 'Трансферът е направен').textContent), wh(p, DB).textContent);
    const n = Array.from(wh(p, DB).querySelectorAll('.sup-tr-note')).map(x => x.textContent);
    ok('ред над 4 седмици е в сбора, с предупреждение', n.some(x => x === '⚠ Балатум 4м. — Петрич, 5 бр. · от седмица ' + dm(wk(-6)) + ', обектът вече не го вижда'), n.join(' # '));
    ok('бележката се вижда, escape-ната', n.some(x => x === '💬 Балатум 1.83м. — Сливен, 1 бр.: 3,5м <b>кит.</b>'), n.join(' # '));
    const g = grid(p, DB);
    realClick(p.w, p.doc.getElementById('sup-week-prev')); await ticks(10);
    ok('сборът не зависи от избраната седмица', grid(p, DB) === g, grid(p, DB));
    ok('в „Поръчано“ за миналата седмица няма редове от по-нова', !line(p, 'o1') && !!line(p, 'o2'));
    ok('нито от извън прозореца', !line(p, 'o10'));
    const a = env(ACC, db); await a.open();
    ok('друга глобална роля вижда сбора, без отметки и бутони', grid(a, DB) === g && !a.mod.querySelector('.sup-tr input, .sup-tr button'));
    const e = env(SUPPLY, store()); await e.open();
    ok('без поръчки — без блок', !e.mod.querySelector('.sup-tr'));
    const f = env(SUPPLY, store([O({ source_kind: 'supplier', source_name: 'ЕМСА' })])); await f.open();
    const g2 = env(SUPPLY, store([O({ source_kind: 'supplier' })])); await g2.open();
    ok('доставчик, записан с името на склад, също не влиза', !g2.mod.querySelector('.sup-tr') && !!line(g2, 'o1'));
    ok('само от доставчик — без блок', !f.mod.querySelector('.sup-tr') && !!line(f, 'o1'));
  }

  section('2. Отметката: махнат обект и ред на колега остават за следващия');
  {
    const db = store([O({}), O({ item_id: 'i2', qty: 2 }), O({ qty: 4, store_name: 'Петрич' }), O({ qty: 7, source_name: TG, store_name: 'Петрич' })]);
    const p = env(SUPPLY, db); await p.open();
    const co = p.mod.querySelector('.sup-co-input'); co.value = 'незаписан коментар';
    realClick(p.w, btn(box(p, 'Сливен'), '+ ред'));
    fire(p, box(p, 'Сливен').querySelector('.sup-ord-qty'), '9');
    ok('по подразбиране всички обекти са отметнати, датата е днес', Array.from(wh(p, DB).querySelectorAll('.sup-tr-store')).every(c => c.checked) && wh(p, DB).querySelector('.sup-tr-date').value === TODAY);
    tick(p, DB, 'Петрич', false);
    ok('махнат обект: бутонът брои без него, „Общо“ остава пълно', /\(2 реда, 5 бр\.\)/.test(wh(p, DB).querySelector('.sup-tr-done').textContent) && grid(p, DB).indexOf('Балатум 4м.|4|3|7') > 0, grid(p, DB));
    ok('другият склад не е пипнат', wh(p, TG).querySelector('.sup-tr-store').checked);
    db.rows.push(Object.assign({ id: 'x1', arrived_at: null, closed_at: null, transferred_at: null }, O({ week_start: wk(-1), qty: 11 })));
    db.failWrite = true; await mark(p, DB);
    ok('провал: нищо не е сменено, махнатият обект остава махнат', lastC(p) === '#dc2626' && !db.rows[0].transferred_at && /\(2 реда, 5 бр\.\)/.test(wh(p, DB).querySelector('.sup-tr-done').textContent), last(p));
    db.failWrite = false; await mark(p, DB);
    const c = p.calls.confirm[p.calls.confirm.length - 1];
    ok('пита: склад, дата, брой, кой остава', c === 'Трансферът от Склад Добрич на ' + dm(TODAY) + ' е направен: 2 реда, 5 бр.? Остават за следващия: Петрич.', c);
    const r = db.rows;
    ok('в базата: дата, час, кой — еднакви за двата реда', [0, 1].every(i => r[i].transfer_date === TODAY && r[i].transferred_by === 'Полина') && !!r[0].transferred_at && r[0].transferred_at === r[1].transferred_at);
    ok('махнатият обект, другият склад и редът на колегата — без промяна', !r[2].transferred_at && !r[3].transferred_at && !r[4].transferred_at);
    ok('сборът е нулиран за тръгналите; Петрич стои, пак отметнат', grid(p, DB) === 'Име|Петрич|Общо / Балатум 4м.|4|4' && wh(p, DB).querySelector('.sup-tr-store').checked, grid(p, DB));
    ok('на реда пише „пътува“, дата и кой; без ✏️, с „Откажи“', line(p, 'o1').textContent.indexOf('🚚 пътува (трансфер ' + dm(TODAY) + ', Полина)') > 0 && !line(p, 'o1').querySelector('.sup-ord-edit') && !!line(p, 'o1').querySelector('.sup-ord-close'), line(p, 'o1').textContent);
    ok('незаписаните чернова и коментар са цели', box(p, 'Сливен').querySelector('.sup-ord-qty').value === '9' && co.isConnected && co.value === 'незаписан коментар');
    await p.open();
    ok('след презареждане редът на колегата е в сбора', grid(p, DB) === 'Име|Петрич|Сливен|Общо / Балатум 4м.|4|11|15', grid(p, DB));
    ok('само PATCH, без DELETE / POST', db.log.every(x => x.method === 'GET' || x.method === 'PATCH'));
    tick(p, DB, 'Петрич', false); tick(p, DB, 'Сливен', false);
    ok('без обекти бутонът е изключен', wh(p, DB).querySelector('.sup-tr-done').disabled);
    tick(p, DB, 'Петрич', true);
    ok('върната отметка', /\(1 ред, 4 бр\.\)/.test(wh(p, DB).querySelector('.sup-tr-done').textContent));
  }

  section('3. Отметката: дата, отказ, разминаване с колега, незаписана поправка');
  {
    const db = store([O({}), O({ item_id: 'i2', qty: 2 })]);
    const p = env(SUPPLY, db); await p.open();
    for (const d of ['', W0.supplyAddDays(TODAY, 8), W0.supplyAddDays(wk(-3), -1)]) {
      fire(p, wh(p, DB).querySelector('.sup-tr-date'), d); await mark(p, DB);
      ok('дата „' + d + '“ не се приема', patches(db).length === 0 && /Проверете датата/.test(last(p)));
    }
    const y = W0.supplyAddDays(TODAY, -1);
    ok('грешката казва границите', last(p).indexOf('от ' + dm(wk(-3)) + ' до ' + dm(W0.supplyAddDays(TODAY, 7))) > 0, last(p));
    fire(p, wh(p, DB).querySelector('.sup-tr-date'), y);
    realClick(p.w, line(p, 'o1').querySelector('.sup-ord-edit'));
    fire(p, line(p, 'o1').querySelector('.sup-ord-eq'), '8');
    ok('избраната дата остава след прерисуване', wh(p, DB).querySelector('.sup-tr-date').value === y);
    await mark(p, DB);
    ok('незаписана поправка спира отметката', patches(db).length === 0 && last(p).indexOf('незаписана поправка: Балатум 4м. — Сливен (седмица ' + dm(wk(0)) + ')') > 0, last(p));
    realClick(p.w, line(p, 'o1').querySelector('.sup-ord-ecancel'));
    db.rows[0].qty = 6; db.rows[1].arrived_at = '2026-12-27T08:00:00Z';
    await mark(p, DB);
    ok('пристигнал междувременно ред не се отбелязва и се казва', db.rows[0].transfer_date === y && !db.rows[1].transferred_at && /1 от 2 реда/.test(last(p)), last(p));
    ok('броят на колегата се вижда', /— 6 \(/.test(line(p, 'o1').textContent));
    const d2 = store([O({})]), q = env(SUPPLY, d2); await q.open();
    d2.rows[0].qty = 9; await mark(q, DB);
    ok('променен брой се казва', /колега е променил броя: Балатум 4м\. — Сливен: 9 бр\./.test(last(q)), last(q));
    const d3 = store([O({})]), n = env(SUPPLY, d3, { confirm: false }); await n.open(); await mark(n, DB);
    ok('отказ на въпроса → нищо', patches(d3).length === 0);
    const d4 = store([O({})]), a = env(SUPPLY, d4), b = env(SUPPLY, d4); await a.open(); await b.open();
    realClick(a.w, line(a, 'o1').querySelector('.sup-ord-edit')); fire(a, line(a, 'o1').querySelector('.sup-ord-eq'), '1');
    await mark(b, DB);
    realClick(a.w, line(a, 'o1').querySelector('.sup-ord-esave')); await ticks(4);
    ok('тръгнал ред не се поправя от стар екран', d4.rows[0].qty === 3 && /е тръгнал/.test(last(a)), last(a));
    const d5 = store([O({})]), e5 = env(SUPPLY, d5); await e5.open();
    realClick(e5.w, line(e5, 'o1').querySelector('.sup-ord-edit'));
    ok('започнатата поправка пази страницата', e5.w.portalHasUnsaved() === true);
    Object.assign(d5.rows[0], T(TODAY)); await e5.open();
    ok('тръгнал при колега: след презареждане няма форма за поправка и страницата не се пази', !line(e5, 'o1').querySelector('.sup-ord-eq') && e5.w.portalHasUnsaved() === false);
    const d6 = store([O({}), O({ qty: 4, store_name: 'Петрич' })]), e6 = env(SUPPLY, d6); await e6.open();
    ok('недокоснат сбор не пази страницата', e6.w.portalHasUnsaved() === false);
    tick(e6, DB, 'Петрич', false);
    ok('махнат обект = незаписана работа', e6.w.portalHasUnsaved() === true);
    Object.assign(d6.rows[0], T(TODAY)); await mark(e6, DB); await e6.open();
    ok('0 записани реда: махнатият обект остава махнат', !d6.rows[1].transferred_at && !wh(e6, DB).querySelector('.sup-tr-store').checked, grid(e6, DB));
    tick(e6, DB, 'Петрич', true); await mark(e6, DB);
    ok('след пълен успех страницата е свободна', !!d6.rows[1].transferred_at && e6.w.portalHasUnsaved() === false);
    const at = d4.rows[0].transferred_at; d4.rows[0].transferred_at = '2026-01-01T00:00:00.000Z';
    const c4 = env(SUPPLY, d4); await c4.open();
    ok('на нов екран тръгналият е без ✏️', !line(c4, 'o1').querySelector('.sup-ord-edit'));
    realClick(a.w, line(a, 'o1').querySelector('.sup-ord-ecancel')); await mark(a, DB);
    ok('вече тръгнал ред не се отбелязва втори път', d4.rows[0].transferred_at === '2026-01-01T00:00:00.000Z' && !!at && /0 от 1/.test(last(a)), last(a));
  }

  section('4. Отмяна: последният трансфер и един ред');
  {
    const db = store([O({ week_start: wk(-1), ...T(W0.supplyAddDays(TODAY, -7), '2026-12-10T10:00:00.000Z') }), O({}), O({ item_id: 'i2', qty: 2 }), O({ qty: 4, store_name: 'Петрич' })]);
    const p = env(SUPPLY, db); await p.open();
    await mark(p, DB);
    ok('блокът остава с „Няма нищо“ и последния трансфер', /Няма нищо за следващия/.test(wh(p, DB).textContent) && wh(p, DB).textContent.indexOf('Още пътуват от трансфера на ' + dm(TODAY) + ' (Полина): 3 реда, 9 бр.') > 0, wh(p, DB).textContent);
    realClick(p.w, line(p, 'o3').querySelector('.sup-ord-untr')); await ticks(4);
    ok('отмяна на един ред: само той, трите колони са празни', db.rows[2].transferred_at === null && db.rows[2].transfer_date === null && db.rows[2].transferred_by === null && !!db.rows[1].transferred_at && !!db.rows[3].transferred_at);
    ok('връща се в сбора и може да се поправя', grid(p, DB) === 'Име|Сливен|Общо / Балатум 1.83м.|2|2' && !!line(p, 'o3').querySelector('.sup-ord-edit'), grid(p, DB));
    db.rows[3].arrived_at = '2026-12-27T08:00:00Z';
    await p.open();
    realClick(p.w, wh(p, DB).querySelector('.sup-tr-undo')); await ticks(4);
    ok('отмяна на последния: пристигналият и предишният трансфер не се пипат', db.rows[1].transferred_at === null && !!db.rows[3].transferred_at && db.rows[0].transferred_at === '2026-12-10T10:00:00.000Z', last(p));
    ok('сборът е възстановен', grid(p, DB) === 'Име|Сливен|Общо / Балатум 4м.|3|3 / Балатум 1.83м.|2|2', grid(p, DB));
    const n = env(SUPPLY, db, { confirm: false }); await n.open(); const c = patches(db).length;
    realClick(n.w, wh(n, DB).querySelector('.sup-tr-undo')); await ticks(4);
    ok('отказ на въпроса → нищо', patches(db).length === c);
    db.rows[0].transferred_at = '2026-12-11T10:00:00.000Z';
    realClick(p.w, wh(p, DB).querySelector('.sup-tr-undo')); await ticks(4);
    ok('отбелязан наново от друг трансфер не се отменя от стар екран', db.rows[0].transferred_at === '2026-12-11T10:00:00.000Z' && /0 от 1/.test(last(p)), last(p));
    const o = env(SUPPLY, store([O({ week_start: wk(-9), ...T(wk(-5)) })])); await o.open();
    ok('трансфер отпреди 4 седмици вече не се предлага за отмяна', !o.mod.querySelector('.sup-tr'));
  }

  section('5. Нова поръчка за същото след трансфера');
  {
    const db = store([O({})]);
    const p = env(SUPPLY, db); await p.open();
    async function add(q) {
      realClick(p.w, btn(box(p, 'Сливен'), '+ ред'));
      const f = c => box(p, 'Сливен').querySelector(c);
      fire(p, f('.sup-ord-item'), 'i4'); fire(p, f('.sup-ord-qty'), q); fire(p, f('.sup-ord-src'), 'w:' + DB);
      realClick(p.w, btn(box(p, 'Сливен'), '💾 Запиши поръчаното')); await ticks(4);
    }
    await add('5');
    ok('преди трансфера — дубликат', db.rows.length === 1 && /вече е въведен/.test(last(p)));
    realClick(p.w, box(p, 'Сливен').querySelector('.sup-ord-del'));
    await mark(p, DB); await add('5');
    ok('след трансфера същият артикул / обект / седмица се приема', db.rows.length === 2 && db.rows[1].week_start === db.rows[0].week_start && db.rows[1].qty === 5, last(p));
    ok('в сбора е само новият, веднага', grid(p, DB) === 'Име|Сливен|Общо / Балатум 4м.|5|5', grid(p, DB));
    realClick(p.w, line(p, 'o1').querySelector('.sup-ord-untr')); await ticks(4);
    ok('отмяна при вече поръчано отново: отказ с обяснение, нищо не е сменено', !!db.rows[0].transferred_at && /вече е поръчан отново/.test(last(p)) && lastC(p) === '#dc2626', last(p));
    const s = env(STORE, db); await s.open();
    ok('обектът вижда и двата', exp(s).length === 2 && /Пътува/.test(exp(s)[0].textContent) !== /Пътува/.test(exp(s)[1].textContent));
    realClick(p.w, line(p, 'o1').querySelector('.sup-ord-close')); await ticks(4);
    ok('тръгнал ред може да се откаже', !!db.rows[0].closed_at && !db.rows[1].closed_at);
  }

  section('6. Обектът: „Пътува“, „Пристигна“ и 4-те седмици от трансфера');
  {
    const db = store([O({ week_start: wk(-6), qty: 1, ...T(wk(-3)) }), O({ week_start: wk(-6), item_id: 'i2', qty: 2, ...T(W0.supplyAddDays(wk(-3), -1)) }),
      O({ week_start: wk(-4), qty: 5 }), O({ qty: 4 }), O({ store_name: 'Петрич', qty: 9, ...T(TODAY) })]);
    const s = env(STORE, db); await s.open();
    const t = () => exp(s).map(x => x.querySelector('b').textContent).join(',');
    ok('трансфер от седмица −3 се вижда, от −4 — не; без трансфер — по поръчката', t() === '1,4', t());
    ok('надписът', exp(s)[0].textContent.indexOf('🚚 Пътува (трансфер ' + dm(wk(-3)) + '): 1 (Склад Добрич, седмица ' + dm(wk(-6)) + ')') === 0 && /^📦 Очаквано: 4/.test(exp(s)[1].textContent), exp(s)[0].textContent);
    const h0 = db.handle; db.handle = (m, u, b, hd) => m === 'GET' ? { ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(db.rows))) } : h0(m, u, b, hd);
    await s.open(); db.handle = h0;
    ok('същото и при заявка, върнала всичко', t() === '1,4', t());
    ok('сборът при обекта го няма', !s.mod.querySelector('.sup-tr'));
    realClick(s.w, btn(exp(s)[0], '✓ Пристигна')); await ticks(4);
    ok('„✓ Пристигна“ работи и след трансфера', !!db.rows[0].arrived_at && db.rows[0].arrived_by === 'Иван Сливен' && t() === '4');
    const d2 = store([O({ week_start: wk(-6), ...T(wk(-3)) })]), p = env(SUPPLY, d2); await p.open();
    ok('и в „Поръчано“ при Снабдяването — същият срок', !!line(p, 'o1'));
  }

  section('7. „🕘 4 седмици“ и Excel');
  {
    const db = store([O({ week_start: wk(-1), ...T(TODAY) }), O({ week_start: wk(-2), arrived_at: '2026-12-20T10:00:00Z', ...T(wk(-1)) }), O({ week_start: wk(-3) })]);
    const s = env(STORE, db); await s.open();
    realClick(s.w, s.mod.querySelector('.sup-hist-btn')); await ticks(6);
    const w = n => s.doc.querySelector('.sup-hist-week[data-week="' + wk(n) + '"]').textContent;
    ok('пътува', w(-1).indexOf('🚚 пътува (трансфер ' + dm(TODAY) + ')') > 0, w(-1));
    ok('пристигнало: с датата на трансфера, без „пътува“', w(-2).indexOf('· 🚚 трансфер ' + dm(wk(-1)) + ' · ✓ пристигна') > 0 && !/пътува/.test(w(-2)), w(-2));
    ok('без трансфер — без надпис', !/🚚/.test(w(-3)));

    async function xls(rows, setup) {
      const h = env(SUPPLY, store(rows)); await h.open(); if (setup) setup(h);
      const x = {};
      h.w.XLSX = { utils: { book_new: () => ({}), aoa_to_sheet: a => ({ a }), book_append_sheet: (wb, ws, n) => { x[n] = ws.a; } }, writeFile: () => {} };
      realClick(h.w, h.mod.querySelector('.sup-excel')); await ticks(2); return x;
    }
    const x = await xls([O({ note: 'кит.' }), O({ store_name: 'Петрич', qty: 4, week_start: wk(-6) }), O({ source_name: TG, qty: 7 }), O({ item_id: 'i2', ...T(TODAY) })], h => tick(h, DB, 'Петрич', false));
    const f = W0.fmtDate(TODAY);
    ok('лист „За трансфер“: складовете един под друг, пълен и при махнат обект', JSON.stringify(x['За трансфер']) === JSON.stringify([
      ['Склад Добрич — към ' + f], ['Име', 'Петрич', 'Сливен', 'Общо'], ['Балатум 4м.', 4, 3, 7],
      ['⚠ Балатум 4м. — Петрич, 4 бр. · от седмица ' + dm(wk(-6)) + ', обектът вече не го вижда'], ['Балатум 4м. — Сливен, 3 бр.: кит.'], [],
      ['Склад Търговище — към ' + f], ['Име', 'Сливен', 'Общо'], ['Балатум 4м.', 7, 7]]), JSON.stringify(x['За трансфер']));
    const po = x['Поръчано'], ci = po[0].indexOf('Трансфер');
    ok('колона „Трансфер“ в „Поръчано“', ci > 0 && po.filter(r => r[ci] === f).length === 1 && po.find(r => r[ci] === f)[1] === 'Балатум 1.83м.' && po[0].length === po[1].length, JSON.stringify(po));
    ok('матрицата не е пипната', JSON.stringify(x['Подови настилки']).indexOf('ранс') < 0);
    ok('всичко е тръгнало → без лист', !(await xls([O(T(TODAY))]))['За трансфер']);
  }

  section('8. Схемата');
  {
    const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8').split(/\r?\n/).filter(l => !/^\s*--/.test(l)).join('\n').toLowerCase().replace(/\s+/g, ' ');
    const up = rd('supply-orders-transfer-schema.sql'), dn = rd('supply-orders-transfer-schema-down.sql');
    const cols = ['transfer_date', 'transferred_at', 'transferred_by'];
    ok('трите колони, NULL, без default', /add column transfer_date date, add column transferred_at timestamptz, add column transferred_by text,/.test(up));
    ok('UPDATE за anon точно върху тях', up.indexOf('grant update (' + cols.join(', ') + ') on public.supply_orders to anon') > 0 && (up.match(/grant/g) || []).length === 1 && cols.every(c => UPDATABLE.indexOf(c) >= 0));
    ok('всички или никоя, и само от склад', /num_nulls\(transfer_date, transferred_at, transferred_by\) in \(0, 3\) and \(transferred_at is null or source_kind = 'warehouse'\)/.test(up));
    ok('индексът пропуска тръгналите', /where arrived_at is null and closed_at is null and transferred_at is null;/.test(up));
    ok('клиентът чете трите колони', cols.every(c => W0.SUPPLY_ORD_COLS.split(',').indexOf(c) >= 0));
    ok('rollback: проверка за повторени, колоните, старият индекс', dn.indexOf('raise exception') > 0 && dn.indexOf('raise exception') < dn.indexOf('drop index') && cols.every(c => dn.indexOf('drop column ' + c) > 0) && /where arrived_at is null and closed_at is null;\s*$/.test(dn));
  }

  report();
})().catch(e => { console.error(e); ok('тестът завърши без изключение', false, e && e.message); report(); });
