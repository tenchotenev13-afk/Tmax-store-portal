/* Минуси — името на заметнатия код и коментарът на офиса за обекта
   (09.12.2026, сесия minusi-ime-zametnat).

   Повод: писма 07–08.12 (Миглена, Теодор — Шумен 102558 вместо 101558; Враца,
   Силистра). Теодор 08.12: „като въведат артикулния номер на заметнатия
   продукт да им изкарва името и да видят какво въвеждат“. Решения на Тенчо
   08.12 и 09.12:
     1. под „Заметнат код“ — „код — име“ от product_catalog за всеки код от
        mnRevRealCodes(стойността), при писане (пауза 400 ms) и при напускане;
        липсващ код → червено „няма такъв код“; „НЕ ИЗПОЛЗВАЙ“ — червено;
     2. попълнен / заключен ред — името се вижда в реда, за обекта и за офиса;
     3. без цени; записът не се спира;
     4. паднало четене → сиво „имената не се заредиха“, без toast, записът
        работи;
     6. „Коментар (офис)“ — обектът го вижда само за четене под реда
        („💬 Офис: …“), без поле и без 💾; офисът — без промяна.

   Часовникът е закован на 09.12.2026 10:00 UTC. Фикстура, обект Шумен:
     A  M1  празен, незакрит                     → пише 101558 (а), (г)
     B  M2  празен, незакрит                     → пише 102558 / 9999999 (а)
     D  M3  попълнен днес, „38554 и 38619“       → два реда (б)
     E  M4  попълнен вчера, 101558, коментар     → заключен, името (в, е, ж)
     F  M5  955 + 956 — закрит, 94465            → обект: заключен; admin: пише (в, е)
     G  M6  попълнен днес, без коментар          → без „💬“ (ж)

   Мутационна проверка (09.12.2026) — всеки вариант пуснат и паднал:
     M1 името не се показва (mnNameHtml връща '')             → падат (а, б, в, е)
     M2 липсващ код без червения надпис                       → падат (а)
     M3 паднало четене спира записа (проверка в mnSave)       → падат (г)
     M4 обектът не тегли co_comment                           → падат (ж)
   Пускане: node tests/minusi-ime-zametnat.test.js . */
'use strict';

const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, fire, ok, section, report, ticks } = H;

function mv(id, material, posting, extra) {
  return Object.assign({ id: id, store_name: 'Шумен', plant: '5550', material: material, material_desc: 'ТЕСТ ' + material,
    mvt_type: '955', qty: 1, uom: 'БР', mat_doc: 'D' + id, doc_item: '1', doc_year: 2026, posting_date: posting,
    real_code: null, reason_id: null, employee_name: null, note: null, action: null, filled_by: null, filled_at: null,
    co_comment: null }, extra || {});
}
const F = (ts, more) => Object.assign({ reason_id: 2, employee_name: 'Иван', filled_by: 'Управител Шумен', filled_at: ts }, more || {});
const MOVS = [
  mv('A', 'M1', '2026-12-01'),
  mv('B', 'M2', '2026-12-02'),
  mv('D', 'M3', '2026-12-03', F('2026-12-09T07:00:00Z', { real_code: '38554 и 38619' })),
  mv('E', 'M4', '2026-12-04', F('2026-12-08T09:00:00Z', { real_code: '101558', co_comment: 'Провери прием 05.12' })),
  mv('F', 'M5', '2026-11-20', F('2026-11-21T09:00:00Z', { real_code: '94465' })),
  mv('F956', 'M5', '2026-11-25', { mvt_type: '956', qty: -1 }),
  mv('G', 'M6', '2026-12-05', F('2026-12-09T08:00:00Z', { real_code: '38554' }))
];
const REASONS = [{ id: 2, label: 'последна бройка', active: true, sort: 2, requires_note: false, excluded_from_revision: false }];
const CAT = {
  '101558': 'EPS ПАНЕЛ 3D ГНАЙС 4016 СИВ 100/50/2-2БР',
  '102558': 'НЕ ИЗПОЛЗВАЙ',
  '94465': 'УПЛЪТНИТЕЛ ЗА ПРОЗОРЦИ ДУНАПРЕН 5М 90411',
  '38554': 'ТЕСТ ИМЕ 38554',
  '38619': 'ТЕСТ ИМЕ 38619'
};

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
    db.urls.push({ m: m, tbl: tbl, q: q });
    if (m === 'PATCH') { db.patches.push({ tbl, q, body: JSON.parse(init.body) }); return resp(200, []); }
    if (m !== 'GET') return resp(405, { message: 'not in fake' });
    if (tbl === 'app_settings') return resp(200, [{ key: 'minus_stores', value: 'Шумен' }]);
    if (tbl === 'minus_plants') return resp(200, [{ plant: '5550', store_name: 'Шумен' }]);
    if (tbl === 'minus_reasons') return resp(200, REASONS);
    if (tbl === 'minus_uom_thresholds') return resp(200, []);
    if (tbl === 'minus_uploads') return resp(200, []);
    if (tbl === 'minus_movements') {
      if (/offset=[1-9]/.test(q)) return resp(200, []);
      /* Каквото поиска select-ът — без co_comment, ако не е поискан (като PostgREST). */
      const want = (q.match(/select=([^&]*)/) || [])[1] || '';
      return resp(200, db.movs.map(x => {
        const o = Object.assign({}, x);
        if (want.split(',').indexOf('co_comment') < 0) delete o.co_comment;
        return o;
      }));
    }
    if (tbl === 'product_catalog') {
      const codes = ((q.match(/sap_code=in\.\(([^)]*)\)/) || [])[1] || '').split(',').map(s => s.replace(/"/g, '')).filter(Boolean);
      if (/product_name/.test(q)) {
        db.cat.push({ q: q, codes: codes });
        if (db.catFail) return resp(500, { message: 'boom' });
        return resp(200, codes.filter(c => CAT[c] != null).map(c => ({ sap_code: c, product_name: CAT[c] })));
      }
      if (/sale_price/.test(q)) return resp(200, codes.map(c => ({ sap_code: c, sale_price: 12.34, sale_price_unit: 'БР' })));
      return resp(200, []);
    }
    return resp(200, []);
  };
}
function pinClock(w, iso) {
  const RealDate = w.Date;
  const FIXED = new RealDate(iso).getTime();
  w.Date = class extends RealDate {
    constructor(...a) { if (a.length === 0) super(FIXED); else super(...a); }
    static now() { return FIXED; }
  };
}
const SU = { email: 'managershumen@temax.bg', display_name: 'Управител Шумен', role: 'manager', store_name: 'Шумен' };
const AD = { email: 'admin@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };
const J = x => JSON.stringify(x);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function env(user, store, opts) {
  const db = { movs: MOVS, patches: [], cat: [], urls: [], catFail: !!(opts && opts.catFail) };
  const h = boot({ modules: ['revaluation.js', 'revisions.js', 'minusi.js'], user: user, data: {} });
  install(h, db);
  pinClock(h.w, '2026-12-09T10:00:00Z');
  h.toasts = [];
  const orig = h.w.toast;
  h.w.toast = (m, c) => { h.toasts.push({ m: m, c: c }); return orig(m, c); };
  h.w.mnOnlyUnfilled = false; h.w.mnOnlyOpen = false; h.w.mnOnlyPreoc = false; h.w.mnSearch = '';
  if (store) h.w.mnStore = store;
  await h.w.loadMinusi(); await ticks(10);
  return { h, db };
}
const doc = h => h.w.document;
const row = (h, id) => doc(h).getElementById('mn-row-' + id);
const inp = (h, p, id) => doc(h).getElementById(p + id);
const box = (h, id) => doc(h).getElementById('mn-name-' + id);
const boxTxt = (h, id) => { const b = box(h, id); return b ? b.textContent.replace(/\s+/g, ' ').trim() : '<няма кутия>'; };
const lines = (h, id) => { const b = box(h, id); return b ? Array.from(b.querySelectorAll('.mn-name')).map(d => d.textContent) : []; };
const saveBtn = (h, id) => { const r = row(h, id); return r ? Array.from(r.querySelectorAll('button')).filter(b => b.textContent.trim() === 'Запази')[0] || null : null; };
const RED = /#b91c1c/i;
async function typeCode(h, id, v) {
  const el = inp(h, 'mn-code-', id);
  el.value = v;
  fire(h.w, el, 'input');
  await sleep(460); await ticks(8);
}

(async function main() {
  section('а) обект пише в „Заметнат код“ → името под полето');
  {
    const { h, db } = await env(SU);
    ok('полето на A е активно и с oninput', inp(h, 'mn-code-', 'A') && !inp(h, 'mn-code-', 'A').disabled && !!inp(h, 'mn-code-', 'A').getAttribute('oninput'));
    ok('кутията на A е празна преди писане', boxTxt(h, 'A') === '', boxTxt(h, 'A'));
    const el = inp(h, 'mn-code-', 'A');
    el.value = '101558'; fire(h.w, el, 'input'); await ticks(4);
    ok('преди паузата (400 ms) — кутията още е празна', boxTxt(h, 'A') === '', boxTxt(h, 'A'));
    await sleep(460); await ticks(8);
    ok('след паузата — „101558 — EPS ПАНЕЛ 3D ГНАЙС …“', boxTxt(h, 'A') === '101558 — EPS ПАНЕЛ 3D ГНАЙС 4016 СИВ 100/50/2-2БР', boxTxt(h, 'A'));
    ok('името не е червено', !RED.test(box(h, 'A').innerHTML), box(h, 'A').innerHTML);

    await typeCode(h, 'B', '102558');
    ok('102558 → „НЕ ИЗПОЛЗВАЙ“', boxTxt(h, 'B') === '102558 — НЕ ИЗПОЛЗВАЙ', boxTxt(h, 'B'));
    ok('„НЕ ИЗПОЛЗВАЙ“ — в червено', RED.test(box(h, 'B').innerHTML) && !!box(h, 'B').querySelector('.mn-name-bad'), box(h, 'B').innerHTML);

    /* Без пауза — при напускане на полето (blur) веднага. */
    const eb = inp(h, 'mn-code-', 'B');
    eb.value = '9999999'; fire(h.w, eb, 'blur'); await ticks(8);
    ok('9999999 (при blur) → „няма такъв код“', boxTxt(h, 'B') === '9999999 — няма такъв код', boxTxt(h, 'B'));
    ok('„няма такъв код“ — в червено', RED.test(box(h, 'B').innerHTML) && !!box(h, 'B').querySelector('.mn-name-none'), box(h, 'B').innerHTML);
    eb.value = ''; fire(h.w, eb, 'blur'); await ticks(4);
    ok('изтрито поле → празна кутия', boxTxt(h, 'B') === '', boxTxt(h, 'B'));
    ok('без toast', h.toasts.length === 0, J(h.toasts));
  }

  section('б) два кода в полето → два реда');
  {
    const { h } = await env(SU);
    ok('D (при зареждане, „38554 и 38619“) — два реда', J(lines(h, 'D')) === J(['38554 — ТЕСТ ИМЕ 38554', '38619 — ТЕСТ ИМЕ 38619']), J(lines(h, 'D')));
    await typeCode(h, 'A', '38554 и 38619');
    ok('A след писане — два реда', J(lines(h, 'A')) === J(['38554 — ТЕСТ ИМЕ 38554', '38619 — ТЕСТ ИМЕ 38619']), J(lines(h, 'A')));
  }

  section('в) попълнен ред → името в реда, за обекта и за admin');
  {
    const { h } = await env(SU);
    ok('обект: E (попълнен вчера) — името', boxTxt(h, 'E') === '101558 — EPS ПАНЕЛ 3D ГНАЙС 4016 СИВ 100/50/2-2БР', boxTxt(h, 'E'));
    ok('обект: F (закрит) — името', boxTxt(h, 'F') === '94465 — УПЛЪТНИТЕЛ ЗА ПРОЗОРЦИ ДУНАПРЕН 5М 90411', boxTxt(h, 'F'));
    ok('обект: G (попълнен днес) — името', boxTxt(h, 'G') === '38554 — ТЕСТ ИМЕ 38554', boxTxt(h, 'G'));
    const a = await env(AD, 'Шумен');
    ok('admin: E — името', boxTxt(a.h, 'E') === '101558 — EPS ПАНЕЛ 3D ГНАЙС 4016 СИВ 100/50/2-2БР', boxTxt(a.h, 'E'));
    ok('admin: F (закрит, пише) — името под полето', !!inp(a.h, 'mn-code-', 'F') && !inp(a.h, 'mn-code-', 'F').disabled && boxTxt(a.h, 'F') === '94465 — УПЛЪТНИТЕЛ ЗА ПРОЗОРЦИ ДУНАПРЕН 5М 90411', boxTxt(a.h, 'F'));
    ok('admin: D — два реда', lines(a.h, 'D').length === 2, J(lines(a.h, 'D')));
    /* „Всички обекти“ — офисът без полета (само за четене) → пак името. */
    const v = await env(AD, '__all__');
    ok('admin „Всички обекти“: E без поле, името е в реда', !inp(v.h, 'mn-code-', 'E') && boxTxt(v.h, 'E') === '101558 — EPS ПАНЕЛ 3D ГНАЙС 4016 СИВ 100/50/2-2БР', boxTxt(v.h, 'E'));
  }

  section('г) паднало четене на каталога → сив надпис, „Запази“ работи');
  {
    const { h, db } = await env(SU, null, { catFail: true });
    ok('E (при зареждане) — „имената не се заредиха“', boxTxt(h, 'E') === 'имената не се заредиха', boxTxt(h, 'E'));
    ok('надписът е сив, не червен', /#94a3b8/.test(box(h, 'E').innerHTML) && !RED.test(box(h, 'E').innerHTML), box(h, 'E').innerHTML);
    await typeCode(h, 'A', '101558');
    ok('A след писане — „имената не се заредиха“', boxTxt(h, 'A') === 'имената не се заредиха', boxTxt(h, 'A'));
    ok('без toast за каталога', h.toasts.length === 0, J(h.toasts));
    const sel = inp(h, 'mn-reason-', 'A');
    sel.value = '2'; fire(h.w, sel, 'change');
    realClick(h.w, saveBtn(h, 'A'), 'Запази A');
    await ticks(8);
    const p = db.patches.filter(x => x.q.indexOf('id=eq.A') >= 0);
    ok('PATCH тръгна за A с кода 101558', p.length === 1 && p[0].body.real_code === '101558' && p[0].body.reason_id === 2, J(db.patches));
    /* Каталогът се оправи → следващото писане чете пак и показва името. */
    db.catFail = false;
    const a2 = inp(h, 'mn-code-', 'A');
    if (a2) { a2.value = '101558 '; fire(h.w, a2, 'blur'); await ticks(8); }
    ok('след като каталогът се оправи — името', a2 && boxTxt(h, 'A') === '101558 — EPS ПАНЕЛ 3D ГНАЙС 4016 СИВ 100/50/2-2БР', boxTxt(h, 'A'));
  }

  section('д) без цени — четенето на имената не иска sale_price');
  {
    const { h, db } = await env(SU);
    await typeCode(h, 'A', '101558');
    ok('имената са четени', db.cat.length >= 1, J(db.cat));
    ok('всяко четене на имената е select=sap_code,product_name', db.cat.every(c => /select=sap_code,product_name(&|$)/.test(c.q) && !/sale_price/.test(c.q)), J(db.cat.map(c => c.q)));
    ok('обектът не иска sale_price никъде', !db.urls.some(x => /sale_price/.test(x.q)), J(db.urls.filter(x => /sale_price/.test(x.q))));
    const a = await env(AD, 'Шумен');
    ok('admin: цените се четат (12,34 €)', /12,34/.test(doc(a.h).getElementById('mn-daily').textContent));
    const t = Array.from(doc(a.h).querySelectorAll('.mn-names')).map(b => b.textContent).join(' | ');
    ok('admin: в имената няма цена / €', t.length > 0 && !/€|12,34|12\.34/.test(t), t);
    ok('admin: четенето на имената пак е без sale_price', a.db.cat.every(c => !/sale_price/.test(c.q)), J(a.db.cat.map(c => c.q)));
    /* На порции до 100 кода на заявка. */
    const many = []; for (let i = 0; i < 150; i++) many.push(String(200000 + i));
    const n0 = db.cat.length;
    await h.w.mnNameFetch(many); await ticks(4);
    const got = db.cat.slice(n0);
    ok('150 кода → 2 заявки, всяка ≤ 100', got.length === 2 && got.every(c => c.codes.length <= 100), J(got.map(c => c.codes.length)));
    ok('липсващите се кешират (няма второ четене)', (await h.w.mnNameFetch(many), db.cat.length === n0 + 2), db.cat.length);
  }

  section('е) заключен ред → името се вижда, полето е disabled');
  {
    const { h } = await env(SU);
    ok('E — полето е disabled, без „Запази“', inp(h, 'mn-code-', 'E').disabled && !saveBtn(h, 'E'));
    ok('E — името под заключеното поле', boxTxt(h, 'E') === '101558 — EPS ПАНЕЛ 3D ГНАЙС 4016 СИВ 100/50/2-2БР', boxTxt(h, 'E'));
    ok('F (закрит) — disabled и името', inp(h, 'mn-code-', 'F').disabled && /^94465 — /.test(boxTxt(h, 'F')), boxTxt(h, 'F'));
    ok('E — „🔒 попълнено на 08.12“', (row(h, 'E').querySelector('.mn-lock') || {}).textContent === '🔒 попълнено на 08.12');
  }

  section('ж) обектът вижда „💬 Офис: …“ само за четене');
  {
    const { h, db } = await env(SU);
    const mq = db.urls.filter(x => x.tbl === 'minus_movements' && x.m === 'GET');
    ok('обектът тегли co_comment', mq.length > 0 && mq.every(x => /select=[^&]*co_comment/.test(x.q)), J(mq.map(x => x.q)));
    ok('и без sale_price в select-а', mq.every(x => !/sale_price/.test(x.q)));
    const ro = doc(h).querySelectorAll('.mn-cocmt-ro');
    ok('точно един надпис „💬 Офис“', ro.length === 1, ro.length);
    ok('текстът — „💬 Офис: Провери прием 05.12“', ro[0] && ro[0].textContent === '💬 Офис: Провери прием 05.12', ro[0] && ro[0].textContent);
    const sub = ro[0] && ro[0].closest('tr');
    ok('под реда на E (следващият ред)', sub && sub.getAttribute('data-mn-of') === 'E' && sub.previousElementSibling === row(h, 'E'));
    ok('без надпис на G (няма коментар)', !(row(h, 'G').nextElementSibling && row(h, 'G').nextElementSibling.classList.contains('mn-cocmt-ro-row')));
    ok('няма поле за co_comment при обекта', !doc(h).querySelector('[id^="mn-cocmt-"]') && !doc(h).querySelector('#mod-minusi textarea'));
    ok('няма 💾 за коментара', !doc(h).querySelector('.mn-cocmt-save') && !Array.from(doc(h).querySelectorAll('#mod-minusi button')).some(b => /💾/.test(b.textContent)));
    ok('няма оранжевите колони', !doc(h).querySelector('.mn-val-h'));
    /* Текстът се ескейпва. */
    const e2 = await (async () => {
      const save = MOVS[3].co_comment; MOVS[3].co_comment = '<b>x</b>';
      try { return await env(SU); } finally { MOVS[3].co_comment = save; }
    })();
    const r2 = doc(e2.h).querySelector('.mn-cocmt-ro');
    ok('коментарът е ескейпнат', r2 && r2.textContent === '💬 Офис: <b>x</b>' && !r2.querySelector('b'), r2 && r2.innerHTML);
  }

  section('з) офисът — полето и 💾 както преди, и на заключен ред');
  {
    const { h, db } = await env(AD, 'Шумен');
    ok('admin: без „💬 Офис“ надпис', !doc(h).querySelector('.mn-cocmt-ro'));
    const f = inp(h, 'mn-cocmt-', 'E');
    ok('admin: полето за коментар на E с текста', f && f.value === 'Провери прием 05.12', f && f.value);
    /* От 09.12.2026 (сесия minusi-admin-i-sedmichen, А1) admin коригира попълнен
       незакрит ред в конкретен обект — E е с поле за кода и „Запази“. */
    ok('E — admin коригира (незакрит попълнен: поле за кода и „Запази“)', !!inp(h, 'mn-code-', 'E') && !inp(h, 'mn-code-', 'E').disabled && !!saveBtn(h, 'E'));
    const btn = row(h, 'E').querySelector('.mn-cocmt-save');
    ok('💾 е там', !!btn);
    f.value = 'нов коментар';
    realClick(h.w, btn, '💾 E');
    await ticks(6);
    const p = db.patches.filter(x => x.q.indexOf('id=eq.E') >= 0);
    ok('PATCH само на co_comment (заключването не го спира)', p.length === 1 && J(p[0].body) === J({ co_comment: 'нов коментар' }), J(db.patches));
  }

  report();
})();
