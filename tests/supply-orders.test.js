/* Зареждане — „поръчано“ от Снабдяването (supply_orders, 27.12.2026).

   Двата екрана (ЦО и обект) работят върху ЕДНА таблица в паметта — store()
   долу повтаря филтрите на PostgREST, частичния уникален индекс и колонните
   права за UPDATE от supply-orders-schema.sql. Кликовете са истински.

   Мутации (27.12.2026, всяка поотделно върху копие; чистият код минава с
   exit 0): 35, всички убити — срок 3 / 5 седмици, филтри по обект и отказ,
   PATCH без „само неприключен“, 0 реда = успех, дубликат в клиента и 409,
   източник, избрана седмица, презареждане при „Пристигна“, права, esc,
   тире в празно поле, история, Excel.

   ГРАНИЦИ: не вижда живата база и лейаута (телефон).
   Пускане: node tests/supply-orders.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks, realClick, btn } = H;
const ROOT = path.resolve(process.argv[2] || '.');

const STORE = { email: 'sl@temax.bg', display_name: 'Иван Сливен', role: 'store', store_name: 'Сливен' };
const SUPPLY = { email: 's@temax.bg', display_name: 'Полина', role: 'supply', store_name: 'Централен офис' };
const ACC = { email: 'acc@temax.bg', display_name: 'Счетоводител', role: 'accounting', store_name: 'Централен офис' };
const TPL = { id: 'tf', name: 'Подови настилки', slug: 'floor-lm', col1_label: 'Места', col2_label: 'За поръчка', target_stores: ['Петрич', 'Сливен'], active: true, sort_order: 0 };
const TPL2 = { id: 'tc', name: 'Кабели на макара', slug: 'cables-reels', col1_label: 'Налична макара', col2_label: null, target_stores: ['Петрич', 'Сливен'], active: true, sort_order: 1 };
const ITEMS = [
  { id: 'i4', template_id: 'tf', name: 'Балатум 4м.', active: true, sort_order: 1 },
  { id: 'i2', template_id: 'tf', name: 'Балатум 1.83м.', active: true, sort_order: 2 },
  { id: 'ic', template_id: 'tc', sap_code: '23237', name: 'ПВВ-МБ1 2X1', active: true, sort_order: 1 }
];
const UPDATABLE = ['qty', 'expected_date', 'note', 'updated_by', 'updated_at', 'arrived_at', 'arrived_by', 'closed_at', 'closed_by'];
const WH = 'Логистичен склад Добрич';

/* supply_orders в паметта. */
function store(seed) {
  const db = { rows: (seed || []).map((r, n) => Object.assign({ id: 'o' + (n + 1), note: null, expected_date: null, arrived_at: null, closed_at: null, created_by: 'Полина', created_at: '2026-12-01T08:00:00Z' }, r)), seq: 100, log: [], failGet: false, failWrite: false };
  const key = r => [r.item_id, r.store_name, r.week_start, r.source_kind, String(r.source_name).toLowerCase()].join('|');
  const isOpen = r => !r.arrived_at && !r.closed_at;
  function match(url) {
    const qs = decodeURIComponent(url.split('?')[1] || '').split('&');
    return r => qs.every(p => {
      const m = p.match(/^(\w+)=(eq|gte|lte|in|is)\.(.*)$/);
      if (!m) return true;
      const v = r[m[1]];
      if (m[2] === 'eq') return String(v) === m[3];
      if (m[2] === 'gte') return v >= m[3];
      if (m[2] === 'lte') return v <= m[3];
      if (m[2] === 'in') return m[3].replace(/^\(|\)$/g, '').split(',').indexOf(String(v)) >= 0;
      return v === null || v === undefined;
    });
  }
  db.handle = function (method, url, body, headers) {
    db.log.push({ method, url: decodeURIComponent(url), body, prefer: (headers || {}).Prefer || '' });
    const res = (st, b) => ({ ok: st < 400, status: st, json: () => Promise.resolve(JSON.parse(JSON.stringify(b))), text: () => Promise.resolve(JSON.stringify(b)) });
    if (method === 'GET') return db.failGet ? res(500, { message: 'boom' }) : res(200, db.rows.filter(match(url)));
    if (db.failWrite) return res(500, { message: 'boom' });
    const min = !/return=representation/.test((headers || {}).Prefer || '');
    if (method === 'POST') {
      const add = [].concat(body).map(b => Object.assign({ id: 'o' + (++db.seq), arrived_at: null, closed_at: null, created_at: new Date().toISOString() }, b));
      const seen = db.rows.filter(isOpen).map(key);
      for (const a of add) { if (seen.indexOf(key(a)) >= 0) return res(409, { code: '23505', message: 'duplicate key' }); seen.push(key(a)); }
      db.rows = db.rows.concat(add);
      return res(201, min ? null : add);
    }
    if (method === 'PATCH') {
      const bad = Object.keys(body).filter(k => UPDATABLE.indexOf(k) < 0);
      if (bad.length) return res(403, { code: '42501', message: 'permission denied: ' + bad.join(',') });
      const hit = db.rows.filter(match(url)); hit.forEach(r => Object.assign(r, body));
      return res(200, min ? null : hit);
    }
    return res(403, { code: '42501', message: 'permission denied' });
  };
  return db;
}
function env(user, db, entries, extra) {
  const h = boot(Object.assign({ modules: ['pallets.js', 'supply.js'], user,
    data: { supply_templates: [TPL, TPL2], supply_template_items: ITEMS, supply_entries: entries || [], users: [{ store_name: 'Сливен' }, { store_name: 'Петрич' }] } }, extra || {}));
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
const wk = (() => { const h = boot({ modules: ['supply.js'], user: STORE }); const c = h.w.supplyWeekStart(); return n => h.w.supplyAddDays(c, 7 * n); })();
const dm = w => w.slice(8, 10) + '.' + w.slice(5, 7);
const O = (o) => Object.assign({ template_id: 'tf', item_id: 'i4', store_name: 'Сливен', week_start: wk(0), qty: 3, source_kind: 'warehouse', source_name: WH }, o);
/* Въвежда стойност и изпълнява inline oninput / onchange на полето (jsdom е outside-only). */
function fire(h, el, v) {
  const attr = el.getAttribute('oninput') || el.getAttribute('onchange');
  el.value = v;
  h.w.__el = el;
  h.w.eval('(function(){' + attr + '}).call(window.__el)');
  if (el.isConnected) el.dispatchEvent(new h.w.Event('input', { bubbles: true }));
}
const box = (h, s) => Array.from(h.mod.querySelectorAll('.sup-ord-store')).find(r => r.querySelector('b').textContent === s);
const last = h => (h.toasts[h.toasts.length - 1] || {}).m || '';
const exp = h => Array.from(h.mod.querySelectorAll('.sup-exp'));

(async function () {
  section('1. Целият път: Полина въвежда → обектът вижда → „✓ Пристигна“ → изчезва');
  {
    const db = store();
    const req = [{ id: 'e1', template_id: 'tf', item_id: 'i4', store_name: 'Сливен', week_start: wk(0), qty1: 5, qty2: 3, note: null },
      { id: 'e2', template_id: 'tf', item_id: 'i2', store_name: 'Сливен', week_start: wk(0), qty1: 5, qty2: 0, note: null }];
    const p = env(SUPPLY, db, req); await p.open();
    ok('блок „📦 Поръчано“ само за „Подови“, с двата обекта', p.mod.querySelectorAll('.sup-ord').length === 1 && p.mod.querySelectorAll('.sup-ord-store').length === 2);
    const co = p.mod.querySelector('.sup-co-input'); co.value = 'незаписан коментар';
    const matrix = p.mod.querySelector('.sup-matrix').textContent;
    realClick(p.w, btn(box(p, 'Сливен'), 'Попълни от заявеното'));
    let d = box(p, 'Сливен').querySelectorAll('.sup-ord-draft');
    ok('само артикулът с qty2 > 0, с броя му', d.length === 1 && d[0].querySelector('.sup-ord-item').value === 'i4' && d[0].querySelector('.sup-ord-qty').value === '3');
    ok('празните полета са наистина празни, не „—“', d[0].querySelector('.sup-ord-note').value === '' && d[0].querySelector('.sup-ord-date').getAttribute('value') === '' && d[0].querySelector('.sup-ord-src').value === '');
    ok('незаписаната чернова пази страницата', p.w.portalHasUnsaved() === true);
    realClick(p.w, btn(box(p, 'Сливен'), '💾 Запиши поръчаното')); await ticks(4);
    ok('без източник не се записва', db.rows.length === 0 && /изберете източник/.test(last(p)), last(p));
    realClick(p.w, btn(box(p, 'Сливен'), '+ ред'));
    d = box(p, 'Сливен').querySelectorAll('.sup-ord-draft');
    fire(p, d[1].querySelector('.sup-ord-item'), 'i4');
    fire(p, d[1].querySelector('.sup-ord-qty'), '2');
    fire(p, d[1].querySelector('.sup-ord-date'), '2027-01-04');
    fire(p, d[1].querySelector('.sup-ord-note'), '3,5м <b>кит.</b>');
    fire(p, d[0].querySelector('.sup-ord-src'), 'w:' + WH);
    d = box(p, 'Сливен').querySelectorAll('.sup-ord-draft');
    ok('източникът се слага и на реда без източник; въведеното остава', d[1].querySelector('.sup-ord-src').value === 'w:' + WH && d[1].querySelector('.sup-ord-qty').value === '2');
    realClick(p.w, btn(box(p, 'Сливен'), '💾 Запиши поръчаното')); await ticks(4);
    ok('ДУБЛИКАТ в черновата (същият артикул и източник) се отказва', db.rows.length === 0 && /вече е въведен/.test(last(p)), last(p));
    fire(p, box(p, 'Сливен').querySelectorAll('.sup-ord-src')[1], 's:К2');
    realClick(p.w, btn(box(p, 'Сливен'), '💾 Запиши поръчаното')); await ticks(4);
    const post = db.log.filter(x => x.method === 'POST');
    ok('ЕДИН POST с двата реда', post.length === 1 && post[0].body.length === 2);
    const a = db.rows[0] || {}, b = db.rows[1] || {};
    ok('ред 1: склад Добрич, 3, седмицата, автор', a.source_kind === 'warehouse' && a.source_name === WH && a.qty === 3 && a.week_start === wk(0) && a.store_name === 'Сливен' && a.created_by === 'Полина' && a.expected_date === null && a.note === null, JSON.stringify(a));
    ok('ред 2: ДВА източника за един артикул', b.item_id === 'i4' && b.source_kind === 'supplier' && b.source_name === 'К2' && b.expected_date === '2027-01-04', JSON.stringify(b));
    ok('черновата е махната, редовете се виждат', !box(p, 'Сливен').querySelector('.sup-ord-draft') && box(p, 'Сливен').querySelectorAll('.sup-ord-line').length === 2 && p.w.portalHasUnsaved() === false);
    ok('незаписаният коментар до тях е цял', co.isConnected && co.value === 'незаписан коментар');
    ok('матрицата и „Общо“ не са променени', p.mod.querySelector('.sup-matrix').textContent === matrix);

    const s = env(STORE, db); await s.open();
    const e = exp(s);
    ok('обектът: два реда „Очаквано“ под артикула', e.length === 2 && e.every(x => x.closest('td').textContent.indexOf('Балатум 4м.') === 0));
    ok('текстът: брой, склад, седмица', e[0] && e[0].textContent.indexOf('📦 Очаквано: 3 (Склад Добрич, седмица ' + dm(wk(0)) + ')') === 0, e[0] && e[0].textContent);
    ok('доставчик, дата, бележка — escape-ната', e[1] && e[1].textContent.indexOf('📦 Очаквано: 2 (К2, седмица ' + dm(wk(0)) + ') · доставка 04.01 · 3,5м <b>кит.</b>') === 0, e[1] && e[1].textContent);
    const q = s.doc.getElementById('sup-q2-i4'); q.value = '7';
    realClick(s.w, btn(e[0], '✓ Пристигна')); await ticks(4);
    ok('пита преди записа', s.calls.confirm.length === 1 && /Балатум 4м\. — 3 \(Склад Добрич\)/.test(s.calls.confirm[0]), s.calls.confirm[0]);
    ok('в базата: arrived_at / arrived_by само на този ред', !!db.rows[0].arrived_at && db.rows[0].arrived_by === 'Иван Сливен' && !db.rows[1].arrived_at);
    ok('редът изчезва, другият остава', exp(s).length === 1 && /К2/.test(exp(s)[0].textContent));
    ok('незаписаното количество във формата е цяло', q.isConnected && q.value === '7');
    await s.open();
    ok('и след презареждане', exp(s).length === 1);
    await p.open();
    ok('Полина вижда „✓ пристигна“ с името, без бутони на реда', /✓ пристигна .*Иван Сливен/.test(box(p, 'Сливен').textContent) && box(p, 'Сливен').querySelectorAll('.sup-ord-close').length === 1);
  }

  section('2. Четири седмици');
  {
    const db = store([O({ week_start: wk(0) }), O({ week_start: wk(-3), qty: 4 }), O({ week_start: wk(-4), qty: 5 }), O({ week_start: wk(-1), qty: 6, store_name: 'Петрич' })]);
    const s = env(STORE, db); await s.open();
    const t = exp(s).map(x => x.querySelector('b').textContent).join(',');
    ok('седмица −3 още се вижда, −4 е спряла, чужд обект — не; старите първи', t === '4,3', t);
    const all = db.handle; db.handle = (m, u, b, hd) => m === 'GET' ? { ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(db.rows))) } : all(m, u, b, hd);
    await s.open();
    ok('същото и ако базата върне всичко (филтърът е и в клиента)', exp(s).map(x => x.querySelector('b').textContent).join(',') === '4,3');
    db.handle = all;
    ok('базата не е променяна от показването', db.log.every(x => x.method === 'GET'));
    const p = env(SUPPLY, db); await p.open();
    ok('Полина вижда неприключеното от седмица −3 с датата, не и от −4', box(p, 'Сливен').textContent.indexOf('от седмица ' + dm(wk(-3))) >= 0 && box(p, 'Сливен').textContent.indexOf('от седмица ' + dm(wk(-4))) < 0);
  }

  section('3. Отказ и поправка от Полина');
  {
    const db = store([O({}), O({ item_id: 'i2', source_kind: 'supplier', source_name: 'ЕМСА', qty: 2 })]);
    const p = env(SUPPLY, db); await p.open();
    const line = id => box(p, 'Сливен').querySelector('[data-order="' + id + '"]');
    realClick(p.w, btn(line('o2'), '✏️'));
    ok('и при поправка', line('o2').querySelector('input[type=text]').value === '');
    fire(p, line('o2').querySelector('.sup-ord-eq'), '0');
    realClick(p.w, btn(line('o2'), '💾')); await ticks(4);
    ok('0 не се приема', db.rows[1].qty === 2 && /над 0/.test(last(p)));
    fire(p, line('o2').querySelector('.sup-ord-eq'), '9');
    realClick(p.w, btn(line('o2'), '💾')); await ticks(4);
    ok('поправен брой', db.rows[1].qty === 9 && db.rows[1].updated_by === 'Полина' && /— 9 \(ЕМСА\)/.test(line('o2').textContent), line('o2').textContent);
    realClick(p.w, btn(line('o1'), '✕ Откажи')); await ticks(4);
    ok('отказан: closed_at / closed_by, без триене', !!db.rows[0].closed_at && db.rows[0].closed_by === 'Полина' && db.rows.length === 2 && !db.log.some(x => x.method === 'DELETE'));
    ok('Полина го вижда зачеркнат', /✕ отказано/.test(line('o1').textContent) && !line('o1').querySelector('button'));
    const s = env(STORE, db); await s.open();
    ok('обектът не вижда отказания, вижда поправения', exp(s).length === 1 && /Очаквано: 9 \(ЕМСА/.test(exp(s)[0].textContent));
    realClick(p.w, btn(box(p, 'Сливен'), '+ ред'));
    const f = c => box(p, 'Сливен').querySelector(c);
    fire(p, f('.sup-ord-item'), 'i4'); fire(p, f('.sup-ord-qty'), '6'); fire(p, f('.sup-ord-src'), 'w:' + WH);
    realClick(p.w, btn(box(p, 'Сливен'), '💾 Запиши поръчаното')); await ticks(4);
    ok('след отказ същият артикул и източник се въвежда пак', db.rows.length === 3 && db.rows[2].qty === 6, last(p));
    const n = env(SUPPLY, store([O({})]), [], { confirm: false }); await n.open();
    realClick(n.w, btn(box(n, 'Сливен'), '✕ Откажи')); await ticks(4);
    ok('отказ на въпроса → нищо', !box(n, 'Сливен').querySelector('.sup-ord-state'));
  }

  section('4. Дубликат: запис от колега, приключен ред, повторна поръчка');
  {
    const db = store();
    const p = env(SUPPLY, db); await p.open();
    async function draft(src, other) {
      realClick(p.w, btn(box(p, 'Сливен'), '+ ред'));
      const f = c => box(p, 'Сливен').querySelector(c);
      fire(p, f('.sup-ord-item'), 'i4'); fire(p, f('.sup-ord-qty'), '1'); fire(p, f('.sup-ord-src'), src);
      if (other) fire(p, f('.sup-ord-other'), other);
      realClick(p.w, btn(box(p, 'Сливен'), '💾 Запиши поръчаното')); await ticks(4);
    }
    db.rows.push(Object.assign({ id: 'x1', arrived_at: null, closed_at: null }, O({ source_kind: 'supplier', source_name: 'К2' })));
    await draft('s:К2');
    ok('базата отказва (409) → червен toast, нищо не е записано, черновата остава', db.rows.length === 1 && /Нищо не е записано/.test(last(p)) && p.toasts[p.toasts.length - 1].c === '#dc2626' && !!box(p, 'Сливен').querySelector('.sup-ord-draft'), last(p));
    realClick(p.w, box(p, 'Сливен').querySelector('.sup-ord-del'));
    await p.open();
    const posts = db.log.filter(x => x.method === 'POST').length;
    await draft('other', ' k2 ');
    ok('„друг доставчик“ k2 = К2: отказ още в клиента, без заявка', db.rows.length === 1 && db.log.filter(x => x.method === 'POST').length === posts && /вече е въведен/.test(last(p)), last(p));
    realClick(p.w, box(p, 'Сливен').querySelector('.sup-ord-del'));
    db.rows[0].arrived_at = '2026-12-27T08:00:00Z';
    realClick(p.w, btn(box(p, 'Сливен'), '✕ Откажи')); await ticks(4);
    ok('вече пристигнал ред не се отказва (0 реда)', !db.rows[0].closed_at && /вече е приключен/.test(last(p)), last(p));
    await p.open();
    await draft('s:К2');
    ok('след „Пристигна“ същата поръчка се въвежда пак', db.rows.length === 2, last(p));
    await draft('other', 'Нов  Доставчик');
    ok('друг доставчик — свободно име, подредени интервали', db.rows.length === 3 && db.rows[2].source_kind === 'supplier' && db.rows[2].source_name === 'Нов Доставчик');
  }

  section('5. Провали и права');
  {
    const db = store([O({})]); db.failGet = true;
    const s = env(STORE, db); await s.open();
    ok('обект: формата стои, червен ред „не можа да се зареди“', !!s.doc.getElementById('sup-q2-i4') && s.mod.querySelectorAll('.sup-exp-err').length === 1);
    const p = env(SUPPLY, db); await p.open();
    ok('ЦО: матрицата стои, въвеждането е заключено', !!p.mod.querySelector('.sup-matrix') && !!p.mod.querySelector('.sup-ord-err') && !p.mod.querySelector('.sup-ord-add'));
    db.failGet = false;
    await s.open(); db.failWrite = true;
    realClick(s.w, btn(exp(s)[0], '✓ Пристигна')); await ticks(4);
    ok('провал при „Пристигна“: редът остава, червен toast', exp(s).length === 1 && /Грешка/.test(last(s)) && s.toasts[s.toasts.length - 1].c === '#dc2626');
    db.failWrite = false;
    const a = env(ACC, db); await a.open();
    ok('друга глобална роля: чете, без бутони, без обекти без поръчки', a.mod.querySelectorAll('.sup-ord-store').length === 1 && !a.mod.querySelector('.sup-ord button'));
    const a2 = env(ACC, store()); await a2.open();
    ok('без поръчки — без блок', !a2.mod.querySelector('.sup-ord'));
  }

  section('6. Избраната седмица и „🕘 4 седмици“');
  {
    const db = store([O({ week_start: wk(-1), arrived_at: '2026-12-20T10:00:00Z' }), O({ week_start: wk(-2), qty: 8, closed_at: '2026-12-20T10:00:00Z' })]);
    const p = env(SUPPLY, db); await p.open();
    ok('пристигналото от минала седмица не е в текущата', !/пристигна/.test(box(p, 'Сливен').textContent));
    ok('отказаното от по-стара седмица — също', !/отказано/.test(box(p, 'Сливен').textContent));
    realClick(p.w, p.doc.getElementById('sup-week-prev')); await ticks(10);
    ok('в своята седмица е там', /✓ пристигна/.test(box(p, 'Сливен').textContent));
    realClick(p.w, btn(box(p, 'Петрич'), '+ ред'));
    fire(p, box(p, 'Петрич').querySelector('.sup-ord-item'), 'i2'); fire(p, box(p, 'Петрич').querySelector('.sup-ord-qty'), '1'); fire(p, box(p, 'Петрич').querySelector('.sup-ord-src'), 's:ЕМСА');
    realClick(p.w, btn(box(p, 'Петрич'), '💾 Запиши поръчаното')); await ticks(4);
    ok('записва се за избраната седмица, не за текущата', db.rows[2] && db.rows[2].week_start === wk(-1) && db.rows[2].store_name === 'Петрич');
    const s = env(STORE, db, [{ id: 'e1', template_id: 'tf', item_id: 'i4', store_name: 'Сливен', week_start: wk(-2), qty1: 5, qty2: 3, note: null }]); await s.open();
    realClick(s.w, s.mod.querySelector('.sup-hist-btn')); await ticks(6);
    const w = n => s.doc.querySelector('.sup-hist-week[data-week="' + wk(n) + '"]');
    ok('история: поръчаното и пристигането — и без запис на обекта', /няма запис.*📦 Поръчано: 3 \(Склад Добрич\) · ✓ пристигна/.test(w(-1).textContent), w(-1).textContent);
    ok('история: отказаното не излиза, записът на обекта — да', !/Поръчано/.test(w(-2).textContent) && !!w(-2).querySelector('.sup-hist-q'));
    db.failGet = true;
    realClick(s.w, s.mod.querySelector('.sup-hist-btn')); await ticks(6);
    ok('история: провал на поръчаното се казва, записите стоят', !!s.doc.querySelector('.sup-hist-ord-err') && !!w(-2).querySelector('.sup-hist-q'));
  }

  section('7. Excel');
  {
    async function xls(rows, fail) {
      const db = store(rows); db.failGet = !!fail;
      const h = env(SUPPLY, db); await h.open();
      const x = { sheets: [], aoas: [] };
      h.w.XLSX = { utils: { book_new: () => ({}), aoa_to_sheet: a => { x.aoas.push(a); return {}; }, book_append_sheet: (wb, ws, n) => { x.sheets.push(n); } }, writeFile: () => {} };
      realClick(h.w, h.mod.querySelector('.sup-excel')); await ticks(2);
      x.toast = last(h); return x;
    }
    const a = await xls([O({ note: 'кит.' }), O({ item_id: 'i2', closed_at: '2026-12-20T10:00:00Z' }), O({ week_start: wk(-1), qty: 8 })]);
    ok('лист „Поръчано“', a.sheets.join('|') === 'Подови настилки|Поръчано', a.sheets.join('|'));
    const t = a.aoas[1] || [];
    ok('само тази седмица, без отказаното', t.length === 2 && t[1].slice(0, 4).join('|') === 'Сливен|Балатум 4м.|3|Склад Добрич' && t[1][5] === 'кит.', JSON.stringify(t));
    ok('главният лист няма колона „Поръчано“', a.aoas[0][0].join('|').indexOf('Поръчано') < 0);
    ok('без поръчки листът го няма', (await xls([])).sheets.join('|') === 'Подови настилки');
    ok('незаредено поръчано се казва', /без лист „Поръчано“/.test((await xls([], true)).toast));
  }

  section('8. Схемата');
  {
    const sql = fs.readFileSync(path.join(ROOT, 'supply-orders-schema.sql'), 'utf8').split(/\r?\n/).filter(l => !/^\s*--/.test(l)).join('\n').toLowerCase().replace(/\s+/g, ' ');
    const upd = (sql.match(/grant update \(([^)]*)\) on public\.supply_orders to anon/) || [, ''])[1].split(',').map(x => x.trim()).sort();
    ok('UPDATE за anon — точно колоните от този тест', JSON.stringify(upd) === JSON.stringify(UPDATABLE.slice().sort()), upd.join());
    ok('revoke all преди grant; без DELETE', sql.indexOf('revoke all on public.supply_orders from anon, authenticated') >= 0 && sql.indexOf('revoke all') < sql.indexOf('grant ') && !/delete/.test(sql));
    ok('частичен уникален индекс върху неприключените', /create unique index supply_orders_open_uq on public\.supply_orders \(item_id, store_name, week_start, source_kind, lower\(source_name\)\) where arrived_at is null and closed_at is null/.test(sql));
    const h = boot({ modules: ['supply.js'], user: STORE });
    const cols = h.w.SUPPLY_ORD_COLS.split(',');
    ok('всяка четена колона я има в таблицата', cols.every(c => new RegExp('[(,] ?' + c + ' (uuid|text|date|integer|timestamptz)').test(sql)), cols.join());
    ok('rollback файл', /^drop table public\.supply_orders;$/m.test(fs.readFileSync(path.join(ROOT, 'supply-orders-schema-down.sql'), 'utf8')));
  }

  report();
})().catch(e => { console.error(e); ok('тестът завърши без изключение', false, e && e.message); report(); });
