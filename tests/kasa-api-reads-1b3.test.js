/* Каса през kasa-api — етап 1б-3 (23.11.2026, сесия kasa-api-etap1b3);
   пренаписан за етап 3г (02.12.2026, сесия kasa-etap3g).

   Проектът: claude/kasa-api-dizajn.md (т.1, „Решено 19.11“ в т.7). Четенията
   R18–R22 (history.js), R23–R25 (daily-turnover.js) и R26–R27 (report.js)
   минават през едж функцията kasa-api. От етап 3г (02.12.2026) резервният
   път с публичния ключ е МАХНАТ: превключвателят app_settings.kasa_api_stores
   не се чете, kasaApiOn / kasaApiReady / previewKasaDoc и др. ги няма, а
   грешка от kasa-api излиза видимо (toast / червен ред / панел) — никога тих
   път към /rest/v1. Тестът проверява САМО kasa-api: действия и параметри,
   пренареждането на клиента, тавана, грешките — и съдържанието на екрана /
   Excel-а / писмото срещу fixtures (кои редове, суми, текст), не срещу
   някогашния стар път.

   Фалшивият kasa-api филтрира и подрежда като функцията: обхват по
   resolveScope, редът на KINDS (НЕ този на някогашните заявки — за да се
   види, че клиентът пренарежда), таван 400 дни през повече от един обект.
   Фалшивият REST (rest()) остава само като капан: всяка заявка към
   /rest/v1/kasa_* или /rest/v1/daily_turnover се брои и проверката пада.

   Покрива:
     1. История — търсене (R18–R20): редовете, подредбата, сумите на екрана;
        обект от менюто / целият обхват; accounting с assigned; периодът над
        400 дни и грешка от kasa-api → видима грешка.
     2. История — „👁 Преглед“ (R22) през doc_url, без anon ключ.
     3. История — Excel (R21): листовете и клетките срещу fixtures; грешка →
        файл няма, toast с причината.
     4. Вечерен оборот (R23–R25): обектът — само днес (oborot-no-history),
        30 дни за средното през kasa-api; ЦО — справката (admin / accounting
        без assigned — всички; с assigned — само своите, сървърът реже);
        грешка → съобщение, не празна форма; корекция с нова дата →
        проверката през kasa-api, заета дата / грешка → без PATCH.
     5. Отчети (R26–R27): дневната касова секция и седмичната кросмодулна
        срещу fixtures; controlling / регионален accounting / manager (403 →
        празно + toast); грешка → toast + „Непълни данни“ за сторното.
     6. Интеграция: kasa.js + kasa-docs.js + daily-turnover.js + history.js +
        report.js + notifications.js заедно, в реда от index.html; махнатите
        функции наистина ги няма.

   Чакане: until(условие, срок) — никога по брой тикове (урокът от 20.11).
   Мутационна проверка: claude/log/2026-11-23-kasa-api-etap1b3.md.

   Пускане:  node tests/kasa-api-reads-1b3.test.js .
*/
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, realClick, dayOffset } = H;

const KR = 'Кърджали', RD = 'Раднево', TR = 'Троян';
const U = {
  admin: { id: 'u-ad', email: 'ad@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' },
  acc: { id: 'u-ac', email: 'ac@temax.bg', display_name: 'Счетоводител', role: 'accounting', store_name: 'Централен офис' },
  accKR: { id: 'u-ak', email: 'ak@temax.bg', display_name: 'Регионален', role: 'accounting', store_name: 'Централен офис', assigned_stores: [KR], is_regional: true },
  ctrl: { id: 'u-ct', email: 'ct@temax.bg', display_name: 'Контролинг', role: 'controlling', store_name: 'Централен офис' },
  mgrKR: { id: 'u-kr', email: 'kr@temax.bg', display_name: 'Мениджър КР', role: 'manager', store_name: KR }
};

const D1 = dayOffset(-1), D2 = dayOffset(-2), D5 = dayOffset(-5), D20 = dayOffset(-20);
const ID = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
function rep(n, store, date, pos, status, extra) {
  return Object.assign({ id: ID(n), store_name: store, date: date, pos_number: pos, cashier_name: 'Касиер ' + n,
    status: status, cash_turnover: 100 + n, counted_cash: 100 + n, razlika: n % 3 === 0 ? -1.5 * n : 0,
    return_reason: null, returned_by: null, returned_at: null, ready_at: null,
    bills_100: n, bills_50: 2 * n, coins_1: 3, created_at: date + 'T08:0' + (n % 10) + ':00Z' }, extra || {});
}
/* ids нарочно в обратен ред на pos_number: редът на екрана (date.desc,id.desc)
   и този на kasa-api (date.desc,pos_number.asc,id.desc) се различават. */
const F = {
  kasa_reports: [
    rep(9, KR, D1, 1, 'confirmed'), rep(8, KR, D1, 2, 'draft'), rep(7, KR, D1, 3, 'confirmed', { razlika: -12 }),
    rep(6, RD, D1, 1, 'confirmed', { razlika: 7.5 }), rep(5, TR, D1, 1, 'confirmed'),
    rep(4, KR, D2, 1, 'returned', { return_reason: 'Липсва Z', returned_by: 'Счетоводство', returned_at: D1 + 'T09:00:00Z' }),
    rep(3, RD, D5, 1, 'confirmed'),
    rep(2, TR, D20, 1, 'returned', { return_reason: 'Стара', returned_by: 'Счетоводство', returned_at: D20 + 'T09:00:00Z' })
  ],
  kasa_glavna: [
    { id: ID(21), store_name: KR, date: D1, status: 'confirmed', counted_cash: 50, slujebno: 0, sap_balance: 50, created_at: D1 + 'T18:00:00Z' },
    { id: ID(22), store_name: RD, date: D1, status: 'draft', counted_cash: 70, slujebno: 5, sap_balance: 60, created_at: D1 + 'T18:00:00Z' }
  ],
  kasa_zoborot: [
    { id: ID(31), store_name: KR, date: D1, status: 'confirmed', razlika: -3, created_at: D1 + 'T19:00:00Z' },
    { id: ID(32), store_name: RD, date: D1, status: 'draft', razlika: 0, created_at: D1 + 'T19:30:00Z' },
    { id: ID(33), store_name: KR, date: D2, status: 'returned', razlika: 4, return_reason: 'Равнение', returned_at: D1 + 'T09:00:00Z', created_at: D2 + 'T19:00:00Z' },
    { id: ID(34), store_name: TR, date: D20, status: 'returned', razlika: 1, return_reason: 'Стара', returned_at: D20 + 'T10:00:00Z', created_at: D20 + 'T19:00:00Z' }
  ],
  kasa_documents: [
    { id: ID(41), store_name: KR, date: D1, report_type: 'pos', doc_type: 'z_report', file_name: 'z1.pdf', file_url: '_______/' + D1 + '/z1.pdf', uploaded_by: 'Касиер', created_at: D1 + 'T10:00:00Z' },
    { id: ID(42), store_name: RD, date: D1, report_type: 'glavna', doc_type: 'other', file_name: 'g.jpg', file_url: '_______/' + D1 + '/g.jpg', uploaded_by: 'Касиер', created_at: D1 + 'T11:00:00Z' },
    { id: ID(43), store_name: TR, date: D2, report_type: 'zoborot', doc_type: 'other', file_name: 't.pdf', file_url: '_____/' + D2 + '/t.pdf', uploaded_by: 'Касиер', created_at: D2 + 'T11:00:00Z' }
  ],
  kasa_storno: [
    { id: ID(51), store_name: KR, storno_date: D1, returned_sum: 100, new_sum: 80, articles: '123456', status: 'draft', reason: 'Замяна', store_comment: null, created_at: D1 + 'T12:00:00Z',
      kasa_storno_items: [{ kind: 'returned', sap_code: '123456', article_name: 'Лампа', line_no: 1 }, { kind: 'new', sap_code: '123456', article_name: 'Лампа', line_no: 1 }] },
    { id: ID(52), store_name: RD, storno_date: D1, returned_sum: 50, new_sum: 50, articles: '234567', status: 'confirmed', reason: 'Грешка', store_comment: null, created_at: D1 + 'T13:00:00Z',
      kasa_storno_items: [{ kind: 'returned', sap_code: '234567', article_name: 'Стол', line_no: 1 }] },
    { id: ID(53), store_name: TR, storno_date: D2, returned_sum: 70, new_sum: 10, articles: '345678', status: 'returned', reason: 'Друго', store_comment: 'обяснение', created_at: D2 + 'T12:00:00Z',
      kasa_storno_items: [] },
    { id: ID(54), store_name: KR, storno_date: D2, returned_sum: 30, new_sum: 0, articles: '456789', status: 'draft', reason: 'Връщане', store_comment: null, created_at: D1 + 'T08:00:00Z',
      kasa_storno_items: [] }
  ],
  daily_turnover: [
    { id: ID(61), store_name: KR, date: dayOffset(0), total_turnover: 4321.09, cash_turnover: 3000.09, card_turnover: 1321, bank_turnover: 0, customers: 77, note: 'днешна-бележка', created_by: 'Мениджър КР', created_at: dayOffset(0) + 'T17:00:00Z' },
    { id: ID(62), store_name: KR, date: D1, total_turnover: 101.11, cash_turnover: 61.17, card_turnover: 39.94, bank_turnover: 0, customers: 10, note: 'минала-бележка', created_by: 'Мениджър КР', created_at: D1 + 'T17:00:00Z' },
    { id: ID(63), store_name: KR, date: D5, total_turnover: 105.55, cash_turnover: 65.57, card_turnover: 39.98, bank_turnover: 0, customers: 11, note: null, created_by: 'Мениджър КР', created_at: D5 + 'T17:00:00Z' },
    { id: ID(64), store_name: RD, date: dayOffset(0), total_turnover: 777.77, cash_turnover: 500, card_turnover: 277.77, bank_turnover: 0, customers: 30, note: null, created_by: 'Мениджър РД', created_at: dayOffset(0) + 'T17:30:00Z' },
    { id: ID(65), store_name: TR, date: dayOffset(0), total_turnover: 333.33, cash_turnover: 300, card_turnover: 33.33, bank_turnover: 0, customers: 5, note: null, created_by: 'Мениджър ТР', created_at: dayOffset(0) + 'T18:00:00Z' },
    { id: ID(66), store_name: KR, date: dayOffset(-40), total_turnover: 999.99, cash_turnover: 999.99, card_turnover: 0, bank_turnover: 0, customers: 1, note: null, created_by: 'Мениджър КР', created_at: dayOffset(-40) + 'T17:00:00Z' }
  ]
};
const PAST_OBOROT = ['101.11', '105.55', '61.17', '65.57', 'минала-бележка', '999.99'];

/* ── Сравнение като PostgREST ── */
function cmpBy(spec) {
  const keys = spec.map(s => { const p = s.split('.'); return { col: p[0], desc: p[1] === 'desc' }; });
  return (a, b) => {
    for (const k of keys) {
      const va = a[k.col], vb = b[k.col];
      if (va == null || vb == null) { if (va == null && vb == null) continue; return (va == null ? 1 : -1) * (k.desc ? -1 : 1); }
      if (String(va) !== String(vb)) return (String(va) < String(vb) ? -1 : 1) * (k.desc ? -1 : 1);
    }
    return 0;
  };
}
function rest(rows) {
  return function (url) {
    const q = decodeURIComponent(String(url).split('?')[1] || '');
    let out = rows.slice();
    let order = null;
    q.split('&').forEach(p => {
      if (/^order=/.test(p)) { order = p.slice(6).split(','); return; }
      const m = /^([a-z_0-9]+)=(eq|gte|lte|lt|in)\.(.*)$/.exec(p);
      if (!m || m[1] === 'select' || m[1] === 'limit' || m[1] === 'offset') return;
      const k = m[1], op = m[2], v = m[3];
      out = out.filter(r => {
        const x = r[k] == null ? 'null' : String(r[k]);
        if (op === 'eq') return x === v;
        if (op === 'gte') return x >= v;
        if (op === 'lte') return x <= v;
        if (op === 'lt') return x < v;
        return v.replace(/^\(|\)$/g, '').split(',').indexOf(x) >= 0;
      });
    });
    if (/(?:^|&)offset=[1-9]/.test(q)) return [];
    if (order) out.sort(cmpBy(order));
    return out.map(r => JSON.parse(JSON.stringify(r)));
  };
}

/* ── Фалшив kasa-api — филтрира и подрежда като handler.ts ── */
const KINDS = {
  reports: { t: 'kasa_reports', d: 'date', o: ['date.desc', 'pos_number.asc', 'id.desc'] },
  glavna: { t: 'kasa_glavna', d: 'date', o: ['date.desc', 'id.desc'] },
  zoborot: { t: 'kasa_zoborot', d: 'date', o: ['date.desc', 'created_at.desc', 'id.desc'] },
  documents: { t: 'kasa_documents', d: 'date', o: ['date.desc', 'store_name.asc', 'created_at.desc', 'id.desc'] },
  storno: { t: 'kasa_storno', d: 'storno_date', o: ['storno_date.desc', 'created_at.desc', 'id.desc'] },
  oborot: { t: 'daily_turnover', d: 'date', o: ['date.desc', 'store_name.asc', 'id.desc'] }
};
function scopeOf(u) {
  const a = Array.isArray(u.assigned_stores) ? u.assigned_stores : [];
  if (u.role === 'admin') return { stores: 'all', report: 'all', acts: ['day', 'range', 'storno_items', 'banner', 'report_rows', 'doc_url'] };
  if (u.role === 'accounting') { const s = a.length ? a : 'all'; return { stores: s, report: s, acts: ['day', 'range', 'storno_items', 'banner', 'report_rows', 'doc_url'] }; }
  if (u.role === 'controlling') return { stores: [u.store_name], report: 'all', acts: ['report_rows', 'banner'] };
  if (u.role === 'kasa' || u.role === 'manager') return { stores: [u.store_name], report: [u.store_name], acts: ['day', 'range', 'storno_items', 'banner', 'doc_url'] };
  return { stores: [u.store_name], report: [u.store_name], acts: ['banner'] };
}
const inS = (s, v) => s === 'all' || s.indexOf(v) >= 0;
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const err = (status, reason, message) => ({ status: status, body: { ok: false, reason: reason, message: message } });
function apiReply(body, user) {
  const sc = scopeOf(user);
  /* Етап 3в (02.12.2026): корекцията на оборота — ЦО admin/accounting; заета дата → 409. */
  if (body.action === "oborot_edit" && (user.role === "admin" || user.role === "accounting") && user.store_name === "Централен офис") {
    const row = F.daily_turnover.find(x => x.id === body.id && inS(sc.stores, x.store_name));
    if (!row) return err(404, "not_found", "Няма такъв запис във вашия обхват.");
    if (body.date && F.daily_turnover.some(x => x.store_name === row.store_name && x.date === body.date && x.id !== row.id)) {
      return err(409, "conflict", "За тази дата вече има подаден оборот от този обект.");
    }
    return { status: 200, body: { ok: true, id: row.id, store: row.store_name, date: body.date || row.date, saved: 1 } };
  }
  if (sc.acts.indexOf(body.action) < 0) return err(403, 'forbidden', 'Нямате достъп до касовите данни.');
  const copy = r => JSON.parse(JSON.stringify(r));
  if (body.action === 'range') {
    let st = sc.stores;
    if (body.store) { if (!inS(sc.stores, body.store)) return err(403, 'forbidden_store', 'Нямате достъп до касата на този обект.'); st = [body.store]; }
    if ((st === 'all' || st.length > 1) && days(body.from, body.to) > 400) return err(400, 'range_too_long', 'Периодът е над 400 дни — избери по-къс или един обект.');
    const out = {};
    for (const k of body.kinds) {
      const d = KINDS[k];
      if (body.cols && !(k === 'reports' && body.cols === 'denoms')) return err(400, 'bad_request', 'Невалиден избор на колони.');
      out[k] = { rows: F[d.t].filter(r => inS(st, r.store_name) && r[d.d] >= body.from && r[d.d] <= body.to).sort(cmpBy(d.o)).map(copy), partial: false };
    }
    return { status: 200, body: { ok: true, from: body.from, to: body.to, kinds: out } };
  }
  if (body.action === 'doc_url') {
    const r = F.kasa_documents.find(x => x.id === body.document_id && inS(sc.stores, x.store_name));
    if (!r) return err(404, 'not_found', 'Няма такъв документ във вашия обхват.');
    return { status: 200, body: { ok: true, url: 'https://signed.example/' + r.id, expires_in: 300, file_name: r.file_name } };
  }
  if (body.action === 'report_rows') {
    const st = sc.report;
    const pick = (t, f, cols) => F[t].filter(r => inS(st, r.store_name) && f(r)).map(r => { const o = {}; cols.forEach(c => { o[c] = r[c] === undefined ? null : r[c]; }); return o; });
    if (body.kind === 'daily_kasa') {
      const retZ = pick('kasa_zoborot', r => r.status === 'returned', ['store_name', 'date', 'razlika', 'status', 'return_reason', 'returned_at']);
      const dates = Array.from(new Set(retZ.map(r => r.date)));
      return { status: 200, body: { ok: true, kind: 'daily_kasa', day: body.day,
        returned_reports: pick('kasa_reports', r => r.status === 'returned', ['store_name', 'date', 'pos_number', 'razlika', 'status', 'return_reason', 'returned_at']),
        returned_zoborot: retZ,
        fix_reports: pick('kasa_reports', r => dates.indexOf(r.date) >= 0, ['store_name', 'date', 'status']),
        day_reports: pick('kasa_reports', r => r.date === body.day, ['store_name', 'date', 'pos_number', 'razlika', 'status']),
        day_zoborot: pick('kasa_zoborot', r => r.date === body.day, ['store_name', 'date', 'razlika', 'status']) } };
    }
    if (body.kind === 'cross_kasa') {
      return { status: 200, body: { ok: true, kind: 'cross_kasa',
        storno: pick('kasa_storno', r => r.created_at >= body.from_stamp && (!body.to_stamp || r.created_at < body.to_stamp), ['store_name', 'status']),
        zoborot: pick('kasa_zoborot', r => r.date >= body.from_iso && (!body.to_iso || r.date <= body.to_iso), ['store_name', 'status']),
        storno_week: body.to_iso ? pick('kasa_storno', r => r.storno_date >= body.from_iso && r.storno_date <= body.to_iso,
          ['store_name', 'storno_date', 'returned_sum', 'new_sum', 'articles', 'reason', 'store_comment', 'status']) : [] } };
    }
    return err(400, 'bad_request', 'Невалиден вид отчет (kind).');
  }
  return err(400, 'bad_action', 'Непознато действие.');
}

const MODULES = ['transport.js', 'client-orders.js', 'bulletin.js', 'today.js', 'kasa.js', 'kasa-docs.js', 'daily-turnover.js',
  'history.js', 'report.js', 'notifications.js'];
const KASA_TABLES = ['kasa_reports', 'kasa_glavna', 'kasa_zoborot', 'kasa_documents', 'kasa_storno', 'kasa_storno_items', 'daily_turnover'];
const ALL = [];   /* всички среди — за общата проверка накрая */
/* app_settings НАРОЧНО носи стария ключ kasa_api_stores с частичен списък:
   ако някой код го прочете и тръгне по „стария път“, REST капанът го хваща. */
function env(user) {
  const data = { app_settings: [{ key: 'kasa_api_stores', value: 'Раднево' }],
    stores: [{ name: KR }, { name: RD }, { name: TR }, { name: 'Централен офис' }],
    users: [{ store_name: KR }, { store_name: RD }, { store_name: TR }, { store_name: 'Централен офис' }],
    transport_orders: [], client_orders: [], loading_lists: [], loading_list_items: [], transfers: [], transfer_cargo: [] };
  Object.keys(F).forEach(t => { data[t] = rest(F[t]); });
  const h = boot({ modules: MODULES, user: Object.assign({}, user), data: data, confirm: true });
  const w = h.w;
  w.currentSession = 'sess-ok';
  w.transportOrders = []; w.clientOrders = [];
  const api = { calls: [], fail: null, opened: [], files: [] };
  const orig = w.fetch;
  const res = o => ({ ok: o.status < 400, status: o.status, json: () => Promise.resolve(o.body), text: () => Promise.resolve(JSON.stringify(o.body)) });
  w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/kasa-api') >= 0) {
      const body = JSON.parse(init.body);
      api.calls.push(body);
      if (api.fail) return Promise.resolve(res(api.fail));
      return Promise.resolve(res(apiReply(body, w.currentUser)));
    }
    return orig.apply(this, arguments);
  };
  w.open = function () { const tab = { location: { href: '' }, closed: false, close() { this.closed = true; } }; api.opened.push({ args: [].slice.call(arguments), tab: tab }); return tab; };
  /* SheetJS: листовете се записват като масиви — проверката е по съдържание. */
  w.XLSX = { utils: { book_new: () => ({ sheets: [] }), aoa_to_sheet: a => ({ aoa: JSON.parse(JSON.stringify(a)) }),
    book_append_sheet: (wb, ws, name) => { wb.sheets.push({ name: name, aoa: ws.aoa, cols: ws['!cols'] || null }); } },
    writeFile: (wb, f) => { api.files.push({ name: f, sheets: wb.sheets }); } };
  h.api = api;
  ALL.push(h);
  return h;
}
async function until(cond, ms) {
  const end = Date.now() + (ms || 5000);
  while (Date.now() < end) { try { if (cond()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 20)); }
  try { return !!cond(); } catch (e) { return false; }
}
const restGets = (h, t) => h.calls.get.filter(u => u.indexOf('/rest/v1/' + t + '?') >= 0 || u.endsWith('/rest/v1/' + t));
const noKasaRest = h => KASA_TABLES.every(t => restGets(h, t).length === 0);
const kasaRestInfo = h => KASA_TABLES.map(t => t + ':' + restGets(h, t).length).filter(x => !/:0$/.test(x)).join(', ') || 'нула';
const apiActs = (h, a) => h.api.calls.filter(c => c.action === a);
const tail2 = rows => rows.map(r => String(r.id).slice(-2)).join();
/* Очакваното се смята ОТ FIXTURES, независимо от кода на портала. */
const exp = (t, f, order) => F[t].filter(f).sort(cmpBy(order));
const inRange = (col, from, to) => r => r[col] >= from && r[col] <= to;
const sumRaz = rows => Math.round(rows.reduce((s, r) => s + (Number(r.razlika) || 0), 0) * 100) / 100;
const shorter = r => Math.round(((Number(r.new_sum) || 0) - (Number(r.returned_sum) || 0)) * 100) / 100 < 0;
const ERR500 = { status: 500, body: { ok: false, reason: 'internal', message: 'Вътрешна грешка.' } };

/* История: отваря таба, попълва формата и търси; връща екрана, когато е готов. */
async function histSearch(user, f, opts) {
  opts = opts || {};
  const h = env(user);
  h.w.loadHistory();
  await until(() => !!h.doc.getElementById('h-from'));
  h.doc.getElementById('h-from').value = f.from;
  h.doc.getElementById('h-to').value = f.to;
  const sel = h.doc.getElementById('h-store');
  if (f.store) { await until(() => sel.options.length > 1); sel.value = f.store; }
  h.doc.getElementById('h-type').value = f.type || 'all';
  if (opts.fail) h.api.fail = opts.fail;
  const btnEl = Array.prototype.find.call(h.doc.querySelectorAll('button'), b => /runHistorySearch/.test(b.getAttribute('onclick') || ''));
  if (btnEl) realClick(h.w, btnEl); else h.w.runHistorySearch();
  const out = () => h.doc.getElementById('h-results');
  const want = opts.wait || (() => { const o = out(); return o && !/Зареждане/.test(o.textContent) && (/Прикачени документи/.test(o.innerHTML) || /Грешка|не се заредиха/.test(o.innerHTML) || opts.noDocs); });
  await until(want);
  await until(() => false, opts.extra || 80);  /* закъснели добавки (секцията с документите) — краен срок, не условие */
  h.out = out() ? out().innerHTML : '';
  h.txt = out() ? out().textContent : '';
  return h;
}

(async function main() {
  /* ─────────────────────────────────────────────────────────── */
  section('1. История — търсене (R18–R20) през kasa-api');
  {
    const F1 = { from: D20, to: D1, type: 'all' };
    const b = await histSearch(U.admin, F1);
    const rngB = apiActs(b, 'range').filter(c => c.from === D20 && c.to === D1);
    ok('ЕДНА заявка range за reports+storno и една за documents, без store',
      rngB.filter(c => c.kinds.join() === 'reports,storno').length === 1 && rngB.filter(c => c.kinds.join() === 'documents').length === 1 &&
      rngB.every(c => c.store === undefined), JSON.stringify(rngB.map(c => c.kinds)));
    ok('0 REST заявки към касовите таблици', noKasaRest(b), kasaRestInfo(b));

    const expRep = exp('kasa_reports', inRange('date', D20, D1), ['date.desc', 'id.desc']);
    const apiOrder = exp('kasa_reports', inRange('date', D20, D1), KINDS.reports.o);
    ok('(fixtures) редът на kasa-api се различава от реда на екрана — иначе проверката за пренареждане е празна',
      tail2(expRep) !== tail2(apiOrder), tail2(expRep) + ' / ' + tail2(apiOrder));
    ok('ПОС отчетите в паметта: всички 8 от периода, пренаредени date.desc,id.desc (не реда на kasa-api)',
      tail2(b.w.histData.kasa) === tail2(expRep) && expRep.length === 8, tail2(b.w.histData.kasa));
    ok('екранът: „' + expRep.length + ' ПОС отчета / –' + Math.abs(sumRaz(expRep)).toFixed(2) + ' EUR разлика“ (сбор от fixtures)',
      b.txt.indexOf('ПОС отчета / –' + Math.abs(sumRaz(expRep)).toFixed(2) + ' EUR разлика') >= 0, sumRaz(expRep));
    ok('екранът: касиерът на всеки от 8-те ПОС отчета (от fixtures)', expRep.every(r => b.txt.indexOf(r.cashier_name) >= 0),
      expRep.filter(r => b.txt.indexOf(r.cashier_name) < 0).map(r => r.cashier_name).join(', '));

    const expSt = exp('kasa_storno', inRange('storno_date', D20, D1), ['storno_date.desc', 'id.desc']);
    ok('сторното в паметта: ' + expSt.length + ' реда, storno_date.desc,id.desc, с вложените артикули (STORNO_SELECT)',
      tail2(b.w.histData.storno) === tail2(expSt) && b.w.histData.storno.find(r => r.id === ID(51)).kasa_storno_items.length === 2,
      tail2(b.w.histData.storno) + ' / ' + tail2(expSt));
    const nShort = expSt.filter(shorter).length;
    ok('екранът: „Сторно бележки (' + expSt.length + ')“ и „⚠️ ' + nShort + ' с по-малка сума на новата покупка“ (stornoIndicator от kasa.js)',
      b.txt.indexOf('Сторно бележки (' + expSt.length + ')') >= 0 && b.txt.indexOf('⚠️ ' + nShort + ' с по-малка сума на новата покупка') >= 0 && nShort === 3);
    ok('екранът: артикулите на сторното (Лампа / 123456)', /Лампа|123456/.test(b.out));
    const expDocs = exp('kasa_documents', inRange('date', D20, D1), KINDS.documents.o);
    ok('документите: „Прикачени документи (' + expDocs.length + ')“ и всеки файл от fixtures',
      b.txt.indexOf('Прикачени документи (' + expDocs.length + ')') >= 0 && expDocs.every(d => b.txt.indexOf(d.file_name) >= 0) && expDocs.length === 3);

    /* Един обект от падащото меню */
    const d = await histSearch(U.admin, { from: D20, to: D1, type: 'kasa', store: KR });
    const expKR = exp('kasa_reports', r => r.store_name === KR && inRange('date', D20, D1)(r), ['date.desc', 'id.desc']);
    ok('admin + обект Кърджали от менюто → range със store=Кърджали, 0 REST',
      apiActs(d, 'range').some(x => x.store === KR && x.kinds.join() === 'reports') && noKasaRest(d), kasaRestInfo(d));
    ok('…редовете са точно тези на Кърджали (' + tail2(expKR) + '), документите — само z1.pdf',
      tail2(d.w.histData.kasa) === tail2(expKR) && /z1\.pdf/.test(d.txt) && !/g\.jpg|t\.pdf/.test(d.txt), tail2(d.w.histData.kasa));
    /* Троян — някога „извън ключа“ → стария път; ключът вече не се чете */
    const e = await histSearch(U.admin, { from: D20, to: D1, type: 'kasa', store: TR });
    const expTR = exp('kasa_reports', r => r.store_name === TR && inRange('date', D20, D1)(r), ['date.desc', 'id.desc']);
    ok('admin + обект Троян (някога извън ключа) → kasa-api store=Троян, 0 REST към kasa_* / daily_turnover',
      apiActs(e, 'range').some(x => x.store === TR && x.from === D20) && noKasaRest(e), kasaRestInfo(e));
    ok('…редовете са на Троян (' + tail2(expTR) + '), включително върнатият отпреди 20 дни',
      tail2(e.w.histData.kasa) === tail2(expTR) && expTR.every(r => e.txt.indexOf(r.cashier_name) >= 0) && !/Кърджали/.test(e.w.histData.kasa.map(r => r.store_name).join()));
    /* „— Всички —“ — някога при частичен ключ → стария път */
    const g = await histSearch(U.admin, { from: D20, to: D1, type: 'kasa' });
    ok('admin + „— Всички —“ → kasa-api за целия обхват (без store), 0 REST',
      apiActs(g, 'range').some(x => x.from === D20 && x.store === undefined) && noKasaRest(g), kasaRestInfo(g));
    ok('…и трите обекта са на екрана', [KR, RD, TR].every(s => g.txt.indexOf(s) >= 0) && g.w.histData.kasa.length === 8);

    /* accounting с assigned = [Кърджали] — сървърът реже до своя обект */
    const q = await histSearch(U.accKR, { from: D20, to: D1, type: 'all' });
    const expStKR = exp('kasa_storno', r => r.store_name === KR && inRange('storno_date', D20, D1)(r), ['storno_date.desc', 'id.desc']);
    ok('accounting с assigned [Кърджали] → kasa-api за целия обхват (без store), 0 REST',
      apiActs(q, 'range').some(x => x.from === D20 && x.store === undefined) && noKasaRest(q), kasaRestInfo(q));
    ok('…ПОС и сторно — точно тези на Кърджали; Раднево и Троян ги няма на екрана',
      tail2(q.w.histData.kasa) === tail2(expKR) && tail2(q.w.histData.storno) === tail2(expStKR) && !/Раднево|Троян/.test(q.txt),
      tail2(q.w.histData.kasa) + ' | ' + tail2(q.w.histData.storno));

    /* Период над 400 дни през всички обекти → видима грешка, не празна таблица */
    const t = await histSearch(U.admin, { from: dayOffset(-500), to: D1, type: 'kasa' }, { noDocs: true });
    ok('над 400 дни (всички обекти) → „Грешка при зареждане.“ + причината, не „няма записи“',
      /Грешка при зареждане\. Периодът е над 400 дни/.test(t.out), t.out.slice(0, 200));
    ok('…и при грешката — 0 REST (няма тих резервен път)', noKasaRest(t), kasaRestInfo(t));
    /* Грешка от kasa-api при търсене */
    const x = await histSearch(U.admin, { from: D20, to: D1, type: 'all' }, { fail: ERR500, noDocs: true });
    ok('грешка от kasa-api → съобщение с причината + червен toast; таблица с „0“ няма',
      /Грешка при зареждане\. Вътрешна грешка\./.test(x.out) && x.calls.toast.some(m => /не се заредиха: Вътрешна грешка/.test(m)) && !/<table/.test(x.out));
    ok('…и 0 REST към касовите таблици', noKasaRest(x), kasaRestInfo(x));
  }

  /* ─────────────────────────────────────────────────────────── */
  section('2. История — „👁 Преглед“ (R22)');
  {
    const b = await histSearch(U.admin, { from: D20, to: D1, type: 'kasa' });
    const btns = Array.prototype.filter.call(b.doc.querySelectorAll('#h-results button'), x => /Преглед/.test(x.textContent));
    ok('бутоните носят id на реда, не път — винаги histPreviewDocById', btns.length === 3 &&
      btns.every(x => x.dataset.id && !x.dataset.path && x.getAttribute('onclick') === 'histPreviewDocById(this.dataset.id)'), String(btns.length));
    ok('нито един бутон с data-path / previewKasaDoc; пътят на файла не е в DOM-а',
      !/data-path=|previewKasaDoc/.test(b.out) && !F.kasa_documents.some(dd => b.out.indexOf(dd.file_url) >= 0));
    const before = b.calls.get.length;
    realClick(b.w, btns[0]);
    await until(() => b.api.opened.length > 0);
    const du = apiActs(b, 'doc_url');
    ok('клик → doc_url с document_id и нов раздел с подписания линк',
      du.length === 1 && du[0].document_id === btns[0].dataset.id && b.api.opened[0].args[0] === 'https://signed.example/' + btns[0].dataset.id);
    ok('нито заявка към /storage/v1/ (anon ключът не тръгва)', !b.calls.get.slice(before).some(u => /storage\/v1/.test(u)));
    /* Грешка в секцията с документите → видимо съобщение */
    const h = env(U.admin);
    h.w.loadHistory();
    await until(() => !!h.doc.getElementById('h-from'));
    h.doc.getElementById('h-from').value = D20; h.doc.getElementById('h-to').value = D1; h.doc.getElementById('h-type').value = 'kasa';
    h.w.runHistorySearch();
    await until(() => { const o = h.doc.getElementById('h-results'); return o && /<table/.test(o.innerHTML); });
    h.api.fail = ERR500;
    /* renderHistoryResults пуска документите наново — този път kasa-api пада */
    h.w.renderHistoryResults();
    await until(() => !!h.doc.getElementById('h-docs-err'));
    ok('грешка при документите → „⚠️ Документите не се заредиха“, не липсваща секция', !!h.doc.getElementById('h-docs-err') &&
      /Вътрешна грешка/.test(h.doc.getElementById('h-docs-err').textContent));
    ok('…и 0 REST към kasa_documents', noKasaRest(h), kasaRestInfo(h));
  }

  /* ─────────────────────────────────────────────────────────── */
  section('3. История — Excel (R21)');
  async function excel(user, f, fail) {
    const h = await histSearch(user, f);
    if (fail) h.api.fail = fail;
    const n0 = h.api.calls.length;
    h.w.exportKasaToExcel();
    await until(() => h.api.files.length > 0 || h.calls.toast.some(m => /Excel не е създаден|Грешка при генериране/.test(m)), 4000);
    h.newCalls = h.api.calls.slice(n0);
    return h;
  }
  {
    const F1 = { from: D20, to: D1, type: 'all' };
    const b = await excel(U.admin, F1);
    ok('файлът е създаден', b.api.files.length === 1, b.calls.toast.join(' | '));
    ok('storno; zoborot+glavna+documents в една заявка; reports с cols=denoms',
      b.newCalls.some(c => c.action === 'range' && c.kinds.join() === 'storno') &&
      b.newCalls.some(c => c.action === 'range' && c.kinds.join() === 'zoborot,glavna,documents') &&
      b.newCalls.some(c => c.action === 'range' && c.kinds.join() === 'reports' && c.cols === 'denoms'),
      JSON.stringify(b.newCalls.map(c => [c.kinds, c.cols])));
    ok('0 REST заявки към касовите таблици за Excel-а', noKasaRest(b), kasaRestInfo(b));
    if (b.api.files.length) {
      const sh = name => (b.api.files[0].sheets.find(s => s.name === name) || { aoa: [] }).aoa;
      const names = b.api.files[0].sheets.map(s => s.name);
      ok('листовете: по един за обект + Обобщение + Сторно бележки + Документи',
        [KR, RD, TR, 'Обобщение', 'Сторно бележки', 'Документи'].every(n => names.indexOf(n) >= 0), names.join(', '));
      /* Сторно: storno_date.desc, store_name.asc, id.desc — изчислено от fixtures */
      const expX = exp('kasa_storno', inRange('storno_date', D20, D1), ['storno_date.desc', 'store_name.asc', 'id.desc']);
      const st = sh('Сторно бележки');
      const body = st.slice(1, 1 + expX.length);
      /* 3б-1б (03.12.2026): след „Причина“ — 3 нови колони, „Сума нов“ е на индекс 10, ОБЩО — на 11. */
      ok('„Сторно бележки“: редовете в реда storno_date.desc,store_name.asc,id.desc (дата + обект + суми от fixtures)',
        JSON.stringify(body.map(r => [r[0], r[2], r[4], r[10]])) === JSON.stringify(expX.map(r => [r.storno_date, r.store_name, r.returned_sum, r.new_sum])),
        JSON.stringify(body.map(r => [r[0], r[2], r[4], r[10]])));
      const tot = st[st.length - 1] || [];
      ok('„Сторно бележки“: ред ОБЩО — „' + expX.length + ' бележки“, „⚠️ ' + expX.filter(shorter).length + ' с по-малка сума“',
        tot[0] === 'ОБЩО' && tot[1] === expX.length + ' бележки' && tot[11] === '⚠️ ' + expX.filter(shorter).length + ' с по-малка сума', JSON.stringify(tot));
      const expD = exp('kasa_documents', inRange('date', D20, D1), KINDS.documents.o);
      const dc = sh('Документи').slice(1);
      ok('„Документи“: файловете в реда date.desc,store_name.asc (z1.pdf, g.jpg, t.pdf)',
        dc.map(r => r[4]).join() === expD.map(r => r.file_name).join() && dc.length === 3, dc.map(r => r[4]).join());
      /* Обобщение: брой и сбор на разликата по обект — от fixtures */
      const sm = sh('Обобщение');
      const expRows = [KR, RD, TR].map(s => { const rr = F.kasa_reports.filter(r => r.store_name === s && inRange('date', D20, D1)(r)); return [s, rr.length, sumRaz(rr)]; });
      const got = [KR, RD, TR].map(s => { const r = sm.find(x => x[0] === s) || []; return [r[0], r[1], r[7]]; });
      ok('„Обобщение“: ПОС отчети и разлика по обект = fixtures', JSON.stringify(got) === JSON.stringify(expRows), JSON.stringify(got) + ' / ' + JSON.stringify(expRows));
      const all = F.kasa_reports.filter(inRange('date', D20, D1));
      const so = sm.find(x => x[0] === 'ОБЩО') || [];
      ok('„Обобщение“: ОБЩО ' + all.length + ' отчета, разлика ' + sumRaz(all), so[1] === all.length && so[7] === sumRaz(all), JSON.stringify(so));
    }
    const c = await excel(U.admin, F1, ERR500);
    ok('грешка от kasa-api → файл НЯМА, toast „… Excel не е създаден.“', c.api.files.length === 0 &&
      c.calls.toast.some(m => /Вътрешна грешка\. Excel не е създаден\./.test(m)), c.calls.toast.join(' | '));
    ok('…и 0 REST към касовите таблици', noKasaRest(c), kasaRestInfo(c));
  }

  /* ─────────────────────────────────────────────────────────── */
  section('4. Вечерен оборот (R23–R25)');
  async function oborot(user, fail) {
    const h = env(user);
    if (fail) h.api.fail = fail;
    h.w.kasaView = 'oborot';
    h.w.loadOborot();
    await until(() => { const m = h.doc.getElementById('mod-kasa'); return m && /Вечерен оборот|kasa-api-err/.test(m.innerHTML); });
    await until(() => false, 60);
    h.html = (h.doc.getElementById('mod-kasa') || {}).innerHTML || '';
    h.txt = (h.doc.getElementById('mod-kasa') || {}).textContent || '';
    return h;
  }
  {
    const T0 = dayOffset(0);
    const b = await oborot(U.mgrKR);
    const rb = apiActs(b, 'range');
    ok('обектът → kasa-api range oborot, store=Кърджали, от днес−29 до 2099-12-31',
      rb.length === 1 && rb[0].kinds.join() === 'oborot' && rb[0].store === KR && rb[0].from === dayOffset(-29) && rb[0].to === '2099-12-31',
      JSON.stringify(rb));
    ok('0 REST към daily_turnover (и към kasa_*)', noKasaRest(b), kasaRestInfo(b));
    ok('само днес: днешният запис (4321.09, „днешна-бележка“) е на екрана', /4[\s ]?321[,.]09/.test(b.txt) && /днешна-бележка/.test(b.html), b.txt.slice(0, 200));
    ok('минали дни НЕ се показват (oborot-no-history) — нито едно минало число', PAST_OBOROT.every(m => b.txt.indexOf(m) < 0),
      PAST_OBOROT.filter(m => b.txt.indexOf(m) >= 0).join(', '));
    const exp30 = exp('daily_turnover', r => r.store_name === KR && r.date >= dayOffset(-29), KINDS.oborot.o);
    const past = exp30.filter(r => r.date !== T0);
    const avg = past.reduce((s, r) => s + r.total_turnover, 0) / past.length;
    ok('30-те дни за средното в паметта: ' + tail2(exp30) + ' (без 40-дневния), средно ' + avg.toFixed(2) + ' без днешния',
      tail2(b.w.oborotRecent) === tail2(exp30) && Math.abs(b.w.dtAvg30() - avg) < 1e-9 && exp30.length === 3,
      tail2(b.w.oborotRecent) + '; средно ' + b.w.dtAvg30());
    const e = await oborot(U.mgrKR, ERR500);
    ok('грешка → съобщение „Касовите данни не се заредиха“ в таба, НЕ празна форма за въвеждане',
      !!e.doc.getElementById('kasa-api-err') && !e.doc.getElementById('dt-total') && !/dt-total/.test(e.html) && /Вътрешна грешка/.test(e.txt), e.html.slice(0, 160));
    ok('…и 0 REST (няма тих резервен път)', noKasaRest(e), kasaRestInfo(e));

    /* ЦО */
    const expCO = exp('daily_turnover', r => r.date === T0, KINDS.oborot.o);
    const cb = await oborot(U.admin);
    ok('ЦО admin → range oborot за днешния ден, без store; 0 REST',
      apiActs(cb, 'range').some(x => x.kinds.join() === 'oborot' && x.from === T0 && x.to === T0 && x.store === undefined) && noKasaRest(cb), kasaRestInfo(cb));
    ok('ЦО admin: справката — днешните записи на трите обекта (4321.09 / 777.77 / 333.33)',
      tail2(cb.w.oborotCORows) === tail2(expCO) && expCO.length === 3 && ['4321[,.]09', '777[,.]77', '333[,.]33'].every(m => new RegExp(m).test(cb.txt.replace(/[\s ]/g, ''))),
      tail2(cb.w.oborotCORows));
    const ca = await oborot(U.acc);
    ok('ЦО accounting без assigned → kasa-api без store, и трите обекта (сървърът дава всички)',
      apiActs(ca, 'range').some(x => x.from === T0 && x.store === undefined) && tail2(ca.w.oborotCORows) === tail2(expCO) && noKasaRest(ca), kasaRestInfo(ca));
    const cd = await oborot(U.accKR);
    const expCOkr = expCO.filter(r => r.store_name === KR);
    ok('ЦО accounting с assigned [Кърджали] → kasa-api (някога — старият път по цялата верига), 0 REST',
      apiActs(cd, 'range').some(x => x.kinds.join() === 'oborot' && x.from === T0 && x.store === undefined) && noKasaRest(cd), kasaRestInfo(cd));
    ok('…сървърът реже: в справката е само Кърджали (4321.09), без 777.77 / 333.33',
      tail2(cd.w.oborotCORows) === tail2(expCOkr) && /4321[,.]09/.test(cd.txt.replace(/[\s ]/g, '')) && !/777[,.]77|333[,.]33/.test(cd.txt.replace(/[\s ]/g, '')),
      tail2(cd.w.oborotCORows));
    const cf = await oborot(U.admin, ERR500);
    ok('ЦО: грешка → панелът „Касовите данни не се заредиха“, не празна справка; 0 REST',
      !!cf.doc.getElementById('kasa-api-err') && /Вътрешна грешка/.test(cf.txt) && noKasaRest(cf), cf.html.slice(0, 160));

    /* R25 — корекция с нова дата */
    async function edit(newDate, fail) {
      const h = await oborot(U.admin);
      h.w.openOborotEdit(ID(64));
      await until(() => !!h.doc.getElementById('dt-ed-date'));
      h.doc.getElementById('dt-ed-date').value = newDate;
      if (fail) h.api.fail = fail;
      const n0 = h.api.calls.length;
      h.w.submitOborotEdit();
      await until(() => h.calls.toast.some(m => /вече има подаден|не се заредиха|Корекцията/.test(m)));
      await until(() => false, 40);
      /* Етап 3в: корекцията е oborot_edit през kasa-api, не PATCH към REST. */
      h.newApi = h.api.calls.slice(n0); h.newPatch = h.newApi.filter(c => c.action === "oborot_edit");
      return h;
    }
    const e1 = await edit(D1);
    /* след успешен PATCH справката се презарежда (втори range за деня) — броим само проверката */
    ok('свободна дата → проверката през kasa-api (store=Раднево, from=to=новата дата), после oborot_edit с новата дата',
      e1.newApi.length >= 2 && e1.newApi[0].store === RD && e1.newApi[0].from === D1 && e1.newApi[0].to === D1 && e1.newPatch.length === 1 &&
      e1.newPatch[0].date === D1 && e1.newPatch[0].id === ID(64) && !("store_name" in e1.newPatch[0].fields) && noKasaRest(e1),
      JSON.stringify(e1.newApi));
    F.daily_turnover.push({ id: ID(67), store_name: RD, date: D2, total_turnover: 1, cash_turnover: 1, card_turnover: 0, bank_turnover: 0, customers: 1, created_at: D2 + 'T17:00:00Z' });
    const e2 = await edit(D2);
    ok('заета дата → „вече има подаден оборот“, oborot_edit НЯМА',
      e2.newPatch.length === 0 && e2.calls.toast.some(m => /вече има подаден/.test(m)) && e2.newApi.some(c => c.store === RD && c.from === D2));
    F.daily_turnover.pop();
    const e3 = await edit(D1, ERR500);
    ok('грешка при проверката → oborot_edit НЯМА, toast с причината, формата остава, бутонът се отключва',
      e3.newPatch.length === 0 && e3.calls.toast.some(m => /не се заредиха: Вътрешна грешка/.test(m)) && !!e3.doc.getElementById('dt-ed-date') && e3.w.oborotSubmitting === false);
    ok('…и при грешката — 0 REST към daily_turnover', noKasaRest(e3), kasaRestInfo(e3));
  }

  /* ─────────────────────────────────────────────────────────── */
  section('5. Отчети (R26–R27) през report_rows');
  function daily(h, day, scope) {
    return new Promise(res => h.w.collectDailyKasaSection(res, day, scope, 5)).then(x => JSON.parse(JSON.stringify(x)));
  }
  function cross(h, win, scope) {
    return new Promise(res => h.w.collectCrossModuleWeeklySummary(res, win, scope)).then(x => JSON.parse(JSON.stringify(x)));
  }
  const WIN = { from: D5, to: D1 };
  /* Обобщението по статус — както в отчета, смятано от fixtures */
  const bucket = rows => ({ total: rows.length, draft: rows.filter(r => r.status === 'draft').length,
    returned: rows.filter(r => r.status === 'returned').length, confirmed: rows.filter(r => r.status === 'confirmed').length });
  {
    const b = env(U.admin);
    const db = await daily(b, D1, null);
    const rr = apiActs(b, 'report_rows');
    ok('дневна касова секция: ЕДНА заявка report_rows daily_kasa с day, 0 REST към касата', rr.length === 1 && rr[0].kind === 'daily_kasa' && rr[0].day === D1 &&
      noKasaRest(b), JSON.stringify(rr) + ' ' + kasaRestInfo(b));
    /* Върнати на D1: ПОС № 1 от D2 (Липсва Z) и Равнението от D2 (Кърджали) */
    ok('върнати днес: Кърджали — ПОС № 1 („Липсва Z“) и Равнение (разлика 4)',
      JSON.stringify(db.returned.map(x => [x.store, x.type, x.razlika, x.return_reason]).sort()) ===
      JSON.stringify([[KR, 'ПОС № 1', 0, 'Липсва Z'], [KR, 'Равнение', 4, 'Равнение']]), JSON.stringify(db.returned));
    ok('натрупани от по-рано: Троян — 2 (ПОС + Равнение от ' + D20 + ')',
      JSON.stringify(db.returnedBacklog) === JSON.stringify([{ store: TR, count: 2, oldestDate: D20 }]), JSON.stringify(db.returnedBacklog));
    const expOver = F.kasa_reports.filter(r => r.date === D1 && r.status !== 'returned' && Math.abs(r.razlika) >= 5)
      .map(r => [r.store_name, 'ПОС № ' + r.pos_number, r.razlika]).sort((x, y) => Math.abs(y[2]) - Math.abs(x[2]));
    ok('над прага 5: ' + expOver.map(x => x[0] + ' ' + x[1] + ' ' + x[2]).join('; ') + ' (Равненията на D1 са под прага)',
      JSON.stringify(db.overThreshold.map(x => [x.store, x.type, x.razlika])) === JSON.stringify(expOver) && expOver.length === 3,
      JSON.stringify(db.overThreshold));

    const cb = await cross(b, WIN, null);
    const rc = apiActs(b, 'report_rows').filter(c => c.kind === 'cross_kasa');
    ok('кросмодулна: ЕДНА report_rows cross_kasa с прозореца (from/to stamp и iso)', rc.length === 1 && rc[0].from_iso === D5 && rc[0].to_iso === D1 &&
      /^\d{4}-\d{2}-\d{2}T/.test(rc[0].from_stamp) && /^\d{4}-\d{2}-\d{2}T/.test(rc[0].to_stamp));
    const W = b.w.reportCrossWindow(WIN);
    const expStW = F.kasa_storno.filter(r => r.created_at >= W.fromStamp && r.created_at < W.toStamp);
    const expZoW = F.kasa_zoborot.filter(r => r.date >= D5 && r.date <= D1);
    const bs = bucket(expStW);
    ok('кросмодулна: сторно по статус = fixtures ' + JSON.stringify(bs),
      cb.storno.total === bs.total && cb.storno.draft === bs.draft && cb.storno.returned === bs.returned && cb.storno.confirmed === bs.confirmed && bs.total === 4,
      JSON.stringify(cb.storno));
    ok('кросмодулна: равнение по статус = fixtures ' + JSON.stringify(bucket(expZoW)), JSON.stringify(cb.zoborot) === JSON.stringify(bucket(expZoW)), JSON.stringify(cb.zoborot));
    const expShort = F.kasa_storno.filter(r => r.storno_date >= D5 && r.storno_date <= D1 && shorter(r));
    const shDiff = Math.round(expShort.reduce((s, r) => s + r.returned_sum - r.new_sum, 0) * 100) / 100;
    ok('„по-малка нова сума“: ' + expShort.length + ' бележки, ' + shDiff + ' € — Кърджали 2, Троян 1',
      cb.stornoShort && cb.stornoShort.total === expShort.length && cb.stornoShort.diff === shDiff &&
      JSON.stringify(cb.stornoShort.byStore.map(g => [g.store, g.count])) === JSON.stringify([[KR, 2], [TR, 1]]), JSON.stringify(cb.stornoShort));
    ok('без „Непълни данни“ при успех', Array.isArray(cb.partial) && cb.partial.length === 0, JSON.stringify(cb.partial));
    const today1 = await cross(b, null, null);
    const W0 = b.w.reportCrossWindow(null);
    ok('„Днес“ (подвижен прозорец, без to) → cross_kasa без to_iso / to_stamp',
      apiActs(b, 'report_rows').some(c => c.kind === 'cross_kasa' && c.to_iso === null && c.to_stamp === null));
    ok('„Днес“: сторно / равнение от последните 7 дни = fixtures; „по-малка сума“ няма (няма седмица)',
      today1.storno.total === F.kasa_storno.filter(r => r.created_at >= W0.fromStamp).length &&
      JSON.stringify(today1.zoborot) === JSON.stringify(bucket(F.kasa_zoborot.filter(r => r.date >= W0.fromISO))) && today1.stornoShort === null,
      JSON.stringify([today1.storno, today1.zoborot]));

    /* Кой минава по новия път — всички; сървърът решава обхвата */
    const ct = env(U.ctrl);
    const cc = await cross(ct, null, null);
    ok('controlling → report_rows (решение 4), обхват „всички“: същите числа като от fixtures',
      apiActs(ct, 'report_rows').length === 1 && JSON.stringify(cc.zoborot) === JSON.stringify(today1.zoborot) && cc.storno.total === today1.storno.total && noKasaRest(ct),
      JSON.stringify([cc.storno, cc.zoborot]));
    const rg = env(U.accKR);
    const x1 = await cross(rg, null, [KR]);
    const stKR = F.kasa_storno.filter(r => r.store_name === KR && r.created_at >= W0.fromStamp);
    ok('регионален accounting [Кърджали], scope [Кърджали] → report_rows; сторно/равнение само на Кърджали',
      apiActs(rg, 'report_rows').length === 1 && noKasaRest(rg) && x1.storno.total === stKR.length &&
      JSON.stringify(x1.zoborot) === JSON.stringify(bucket(F.kasa_zoborot.filter(r => r.store_name === KR && r.date >= W0.fromISO))),
      JSON.stringify([x1.storno, x1.zoborot]));
    ok('…rowsRead.kasa_storno = прочетените от kasa-api (само Кърджали — сървърът реже)',
      x1.rowsRead && x1.rowsRead.kasa_storno === stKR.length, JSON.stringify(x1.rowsRead));
    const sec = rg.w.buildCrossModuleSectionHtml(x1, true);
    ok('…секцията в писмото е изградена и не споменава Раднево / Троян', typeof sec === 'string' && sec.length > 100 && !/Раднево|Троян/.test(sec), sec.length + ' знака');
    const rg2 = env(U.accKR);
    const d2 = await daily(rg2, D1, null);
    ok('accounting с assigned, БЕЗ scope → report_rows (някога — старият път по цялата верига), 0 REST',
      apiActs(rg2, 'report_rows').length === 1 && noKasaRest(rg2), kasaRestInfo(rg2));
    ok('…сървърът реже: в дневната секция са само редове на Кърджали',
      d2.returned.concat(d2.overThreshold).concat(d2.returnedBacklog).every(x => x.store === KR) && d2.overThreshold.length === 2 && d2.returnedBacklog.length === 0,
      JSON.stringify(d2));
    const mg = env(U.mgrKR);
    const dm = await daily(mg, D1, null);
    ok('manager → report_rows се вика (някога — стария път), сървърът отказва 403',
      apiActs(mg, 'report_rows').length === 1 && noKasaRest(mg), kasaRestInfo(mg));
    ok('…резултатът е празен и има червен toast „… за отчета не се заредиха: Нямате достъп …“',
      dm.returned.length === 0 && dm.overThreshold.length === 0 && dm.returnedBacklog.length === 0 &&
      mg.calls.toast.filter(m => /за отчета не се заредиха: Нямате достъп/.test(m)).length === 1, mg.calls.toast.join(' | '));

    /* Грешка */
    const f = env(U.admin);
    f.api.fail = ERR500;
    const cf = await cross(f, WIN, null);
    ok('грешка → „Непълни данни“ за сторното (cross.partial) + ЕДИН червен toast, а не тихи нули',
      cf.partial.some(p => p.table === 'kasa_storno') && cf.partial.some(p => p.table === 'kasa_storno_week') &&
      f.calls.toast.filter(m => /за отчета не се заредиха/.test(m)).length === 1, JSON.stringify(cf.partial) + ' ' + f.calls.toast.join(' | '));
    ok('грешка: една заявка report_rows за целия колектор; 0 REST към касата', apiActs(f, 'report_rows').length === 1 && noKasaRest(f), kasaRestInfo(f));
    const df = await daily(f, D1, null);
    ok('дневна секция при грешка → празна + toast', df.returned.length === 0 && df.overThreshold.length === 0 &&
      f.calls.toast.some(m => /за отчета не се заредиха/.test(m)));
    ok('непозната заявка в колектора → reportKasaPart = null (тестът я хваща, не тръгва тихо по REST)',
      f.w.reportKasaPart('daily_kasa', 'kasa_glavna', 'x=1') === null && f.w.reportKasaPart('cross_kasa', 'kasa_storno', 'created_at=gte.x') === 'storno');
  }

  /* ─────────────────────────────────────────────────────────── */
  section('6. Интеграция: шестте файла заедно, в реда от index.html');
  {
    const h = env(U.admin);
    ['kasaApi', 'kasaApiRange', 'kasaRangeGet', 'kasaApiFailPanel', 'kasaApiCatch', 'kasaOpenDocById', 'stornoIndexItems', 'stornoIndicator',
      'runHistorySearch', 'exportKasaToExcel', 'histKasaSorter', 'histPreviewDocById', 'loadOborot', 'oborotRangeGet', 'submitOborotEdit',
      'collectDailyKasaSection', 'collectCrossModuleWeeklySummary', 'reportKasaReader', 'showLoginBanner']
      .forEach(f => ok('глобалната ' + f + ' е функция', typeof h.w[f] === 'function'));
    ['kasaApiOn', 'kasaApiReady', 'kasaApiLoadStores', 'kasaApiParseStores', 'reportKasaApiOn', 'previewKasaDoc', 'getSignedUrl', 'openKasaDoc']
      .forEach(f => ok('махнатата в 3г ' + f + ' я няма', typeof h.w[f] === 'undefined'));
    ok('STORNO_SELECT (kasa.js) е низ с вложените артикули', typeof h.w.STORNO_SELECT === 'string' && /kasa_storno_items/.test(h.w.STORNO_SELECT));
    const s = h.w.histKasaSorter(['date.desc', 'id.desc'])([{ date: null, id: 'b' }, { date: '2026-01-01', id: 'a' }, { date: '2026-01-02', id: 'c' }, { date: '2026-01-01', id: 'd' }]);
    ok('сортирането е като PostgREST: desc — NULL първи, после по дата, после id', s.map(x => x.id).join() === 'b,c,d,a', s.map(x => x.id).join());
    const s2 = h.w.histKasaSorter(['store_name.asc'])([{ store_name: null, i: 1 }, { store_name: 'Б', i: 2 }, { store_name: 'А', i: 3 }, { store_name: 'Б', i: 4 }]);
    ok('asc — NULL последен, стабилно при равни', s2.map(x => x.i).join() === '3,2,4,1', s2.map(x => x.i).join());
    /* Обща проверка по всички среди от теста */
    const allGets = [].concat.apply([], ALL.map(e => e.calls.get));
    ok('във ВСИЧКИ ' + ALL.length + ' среди: 0 REST заявки към kasa_* / daily_turnover',
      ALL.every(noKasaRest), ALL.map(kasaRestInfo).filter(x => x !== 'нула').join(' | '));
    ok('…и нито една заявка не чете app_settings.kasa_api_stores (превключвателят не се чете)',
      !allGets.some(u => /kasa_api_stores/.test(decodeURIComponent(u))), allGets.filter(u => /kasa_api_stores/.test(decodeURIComponent(u))).join(' '));
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
