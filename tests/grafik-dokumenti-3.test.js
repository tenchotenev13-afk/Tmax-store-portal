/* Работен график — „📎 Документи“, етап 3: „обработен“ от ТРЗ и броячите в „🏬 Обекти“ (26.12.2026, сесия grafik-dokumenti-3).
   ВСИЧКИ заявки към grafik-api минават през ИСТИНСКИЯ handler.ts (както в grafik-dokumenti-2.test.js) върху база в паметта — четири
   обекта с различен статус; броячът се сравнява с това, което панелът показва за същия човек, обект и месец.
   repo.ts, хранилището и времето на doc_summary — само на живо. Права и откази: handler.test.ts („документи 3: …“).
   МУТАЦИИ (26.12.2026): 34, живи 0. Сред убитите: (а) обектът трие обработен — сървър и екран; (б) броячът смята друго от панела — пет
   вида (без „Промени“, без поправките, договорите като двама души, черновата вместо подаденото, без чакащите); (в) ТРЗ с брояч при
   неподаден месец; (г) „Обработен“ за документ, който чака ТРЗ — сървър и екран; изтекъл ПИН (12): „Виж“ с празен раздел, второ качване — докато
   първото тече и след незаписано, запис / качване под заключен екран.
   node tests/grafik-dokumenti-3.test.js . */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), url = require('url'), nodeModule = require('module');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, fire, realClick, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const E = require(path.join(ROOT, 'grafik-engine.js'));
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));
const SETUP = Object.assign({}, F.setup, { season: 'З1', day_codes: [], extra_days: [], missing: [], sectors: [] });
const YM = '2027-01', DAYS = 31, STORE = 'Враца', OTHER = 'Шумен';           // 01.01.2027 е петък; 9–10 — събота и неделя
const sid = n => '00000000-0000-4000-8000-0000000000' + (10 + n), dd = n => (n < 10 ? '0' : '') + n;
const PAIR = '00000000-0000-4000-8000-0000000000aa';
const person = (n, o) => Object.assign({ id: sid(n), store_name: STORE, short_name: 'С' + n, full_name: 'Служител ' + n, contract_title: 'Продавач', sector_id: null, sort_order: n, hours_per_day: 8,
  hired_on: null, left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false }, o || {});
const STAFF = [person(1), person(2), person(3), person(4), person(5, { hours_per_day: 4, pair_id: PAIR, pair_part: 1 }), person(6, { hours_per_day: 4, pair_id: PAIR, pair_part: 2, full_name: 'Служител 5' })];
const fill = o => Array.from({ length: DAYS }, (_, i) => (o && o[i + 1] !== undefined ? o[i + 1] : [0, 6].indexOf(new Date(Date.UTC(2027, 0, i + 1)).getUTCDay()) < 0 && i ? 'П' : ''));
const on = (a, b, L) => { const o = {}; for (let d = a; d <= b; d++) o[d] = L; return o; };
let API = null, TMP = null;
async function loadApi() {
  process.env.PORTAL_SESSION_SECRET = 'test-secret-' + 'x'.repeat(48);
  globalThis.Deno = { env: { get: k => process.env[k] } };
  TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tmax-grafik-dokumenti-3-'));
  const put = (from, to) => {
    let s = fs.readFileSync(path.join(ROOT, 'supabase', 'functions', from), 'utf8');
    if (/\.ts$/.test(from)) s = nodeModule.stripTypeScriptTypes(s, { mode: 'transform' });
    fs.mkdirSync(path.dirname(path.join(TMP, to)), { recursive: true });
    fs.writeFileSync(path.join(TMP, to), s.replace(/(from\s+"\.{1,2}\/[^"]+)\.(ts|js)"/g, '$1.mjs"'));
  };
  put('_shared/session.ts', '_shared/session.mjs');
  ['handler.ts', 'pin-token.ts', 'egn.ts', 'grafik-engine.js', 'fix-rule.js', 'rest-rule.js'].forEach(f => put('grafik-api/' + f, 'grafik-api/' + f.replace(/\.(ts|js)$/, '.mjs')));
  const imp = f => import(url.pathToFileURL(path.join(TMP, f)).href);
  API = { h: await imp('grafik-api/handler.mjs'), s: await imp('_shared/session.mjs'), p: await imp('grafik-api/pin-token.mjs') };
  console.log = (l => function (x) { if (!/^\{"grafik_api"/.test(String(x))) l.apply(console, arguments); })(console.log);
}
const VT = SETUP.vtr_id, nul = { valid_from: null, valid_to: null };
const RAW = () => ({ storeCompany: [Object.assign({ company_id: 'c' }, nul)], companies: [{ id: 'c', name: 'Т' }], terms: [Object.assign({ company_id: 'c', vtr_id: VT }, nul)],
  codes: SETUP.codes.map(c => Object.assign({ vtr_id: VT }, nul, c)), letterMap: SETUP.letter_map.map(l => Object.assign({ vtr_id: VT }, nul, l)), hoursCodes: [], extraDays: [], regimes: [],
  seasons: [Object.assign({ vtr_id: VT, months: { 1: 'З1' }, labels: {} }, nul)] });

const WH = 'ТЦД 2', RET = 'Плевен', DRAFT = 'Шумен', STORES = [STORE, DRAFT, RET, WH, 'Централен офис'];
const sx = (s, n) => '00000000-0000-4000-8000-00000000' + (1 + STORES.indexOf(s)) + '0' + dd(n);
const staffOf = s => STAFF.map((x, i) => Object.assign({}, x, { id: sx(s, i + 1), store_name: s, pair_id: x.pair_id ? '00000000-0000-4000-8000-0000000000b' + STORES.indexOf(s) : null }));
/* 2 — Б 05–08; 4 — Б 05–07 + О 08; 5/6 — двата договора: Б 12–13. Общо 4 отсъствия. */
const letters = s => ({ [sx(s, 1)]: fill(), [sx(s, 2)]: fill(on(5, 8, 'Б')), [sx(s, 3)]: fill(), [sx(s, 4)]: fill(Object.assign(on(5, 7, 'Б'), { 8: 'О' })), [sx(s, 5)]: fill(on(12, 13, 'Б')), [sx(s, 6)]: fill(on(12, 13, 'Б')) });
const U = (id, email, role, store, reg, stores) => ({ id: '00000000-0000-4000-8000-00000000000' + id, email, display_name: 'Човек ' + id, role, store_name: store, is_regional: !!reg, assigned_stores: stores || null, active: true });
const USERS = { manager: U(1, 'm@temax.bg', 'manager', STORE), regional: U(2, 'r@temax.bg', 'accounting', 'Централен офис', true, [STORE, DRAFT]), trz: U(4, 't@temax.bg', 'trz', 'Централен офис'), admin: U(5, 'a@temax.bg', 'admin', 'Централен офис'),
  view: U(6, 'v@temax.bg', 'accounting', 'Централен офис'), admreg: U(7, 'af@temax.bg', 'admin', 'Централен офис', true, [DRAFT]) };
const snapOf = (s, L) => ({ header: { season: 'З1' }, hours_fill: true, rows: E.computeMonth(SETUP, YM, staffOf(s).map(x => ({ staff: x, letters: L[x.id], locked: {} })), null, {}).rows.map(r => ({ staff_id: r.staff.id, full_name: r.staff.full_name, short_name: r.staff.short_name,
  hours_per_day: r.staff.hours_per_day, codes: r.codes, target: r.target, official: r.official, trz_rules: true, trz_days: true, regime_shifts: true })) });
/* Враца — одобрен (с „Промени“ и поправка), Шумен — чернова, Плевен — върнат: подаденото е с 4 отсъствия, черновата — без; ТЦД 2 — без ВТР, без месец. */
function DB() {
  const db = { docs: [], files: {}, audit: [], months: {}, letters: {}, changes: [], fixes: [], staff: {}, n: 0, fail: {} };
  STORES.forEach(s => { db.staff[s] = s === 'Централен офис' ? [] : staffOf(s); db.letters[s] = letters(s); });
  const mo = (s, status, snapshot) => { db.months[s] = { id: 'm-' + STORES.indexOf(s), store_name: s, month: YM + '-01', status, submitted_at: snapshot ? '2026-12-20T08:00:00Z' : null, submitted_by_name: 'Х', snapshot }; };
  mo(STORE, 'approved', snapOf(STORE, db.letters[STORE])); mo(DRAFT, 'draft', null);
  const L = db.letters[RET], lt = {}; Object.keys(L).forEach(id => { lt[id] = { letters: L[id], locked: {} }; });
  mo(RET, 'draft', Object.assign(snapOf(RET, L), { reopened: { at: '2026-12-22T08:00:00Z', by: 'a', by_name: 'А', submitted_at: '2026-12-20T08:00:00Z', submitted_by: 'x', submitted_by_name: 'Х', comment: 'виж' }, letters: lt, staff: staffOf(RET) }));
  db.letters[RET] = {}; staffOf(RET).forEach(x => { db.letters[RET][x.id] = fill(); });
  db.changes = [{ id: 'c1', month_id: 'm-0', staff_id: sx(STORE, 1), day: 14, actual: 'Б', planned_letter: 'П', trz_done: false }];
  db.fixes = [{ id: 'f1', month_id: 'm-0', staff_id: sx(STORE, 3), day: 20, code: 'О', prev_code: 'Д1/З', reason: 'x' }];
  db.add = (s, n, type, a, b, o) => { const id = '00000000-0000-4000-8000-0000000009' + (10 + db.n++), p = '5a000000-0000-4000-8000-00000000000' + STORES.indexOf(s) + '/' + YM + '/' + id + '.pdf';
    const d = Object.assign({ id, store_name: s, month: YM + '-01', staff_id: sx(s, n), date_from: YM + '-' + dd(a), date_to: YM + '-' + dd(b), doc_type: type, file_path: p, file_name: 'тайна-' + db.n + '.pdf', uploaded_by: 'Обект', uploaded_at: '2027-01-12T08:00:00Z' }, o || {});
    db.docs.push(d); db.files[p] = { size: 5, mime: 'application/pdf' }; return d; };
  return db;
}
const DONE = { processed_by: 'Т', processed_at: '2027-01-20T10:00:00Z' };
function repoOf(db) {
  const M = id => Object.values(db.months).find(m => m.id === id), rows = s => Object.keys(db.letters[s]).map(id => ({ month_id: db.months[s] && db.months[s].id, staff_id: id, letters: db.letters[s][id], locked: {}, updated_at: '2027-01-01T08:00:00.000Z', updated_by: 'm@temax.bg' }));
  const sc = STORES.slice(0, 4).map(s => Object.assign({ store_name: s, company_id: s === WH ? 'w' : 'c' }, nul));
  const base = {
    getUser: async id => Object.values(USERS).find(u => u.id === id) || null, userNames: async () => ({}), pinGet: async () => ({ fails: 0, locked_until: null, blocked: false }),
    listAccess: async () => Object.keys(USERS).map(k => ({ id: k, list: k === 'trz' || k === 'view' ? k : 'edit', email: USERS[k].email, note: null })),
    storeNames: async () => STORES, storeId: async n => '5a000000-0000-4000-8000-00000000000' + STORES.indexOf(n), listStaff: async s => db.staff[s],
    adminList: async t => t === 'grafik_store_company' ? sc : t === 'companies' ? [{ id: 'c', name: 'Т' }, { id: 'w', name: 'Склад' }] : RAW().terms,
    setupRaw: async s => { if (db.fail.setup === s) throw new Error('базата'); return Object.assign(RAW(), { storeCompany: sc.filter(x => x.store_name === s), companies: [{ id: 'c', name: 'Т' }, { id: 'w', name: 'Склад' }] }); },
    getMonth: async (s, m) => m === YM + '-01' && db.months[s] || null, listMonths: async (m, list) => m !== YM + '-01' ? [] : Object.values(db.months).filter(x => list.indexOf(x.store_name) >= 0),
    listRows: async id => rows(M(id).store_name), listChanges: async id => db.changes.filter(c => c.month_id === id), listFixes: async ids => db.fixes.filter(f => ids.indexOf(f.month_id) >= 0),
    workFixLog: async () => [], fixAutoLast: async () => null, listOfficialGuests: async () => null, rowStats: async () => ({}), changeStats: async () => ({}), staffDates: async () => [], monthLetters: async () => [], monthChanges: async () => [],
    listDocs: async (s, m) => db.docs.filter(d => d.store_name === s && d.month === m).map(d => Object.assign({}, d)), getDoc: async id => db.docs.find(d => d.id === id) || null,
    getStaff: async ids => [].concat(...STORES.map(s => db.staff[s])).filter(x => ids.indexOf(x.id) >= 0), docSignUpload: async p => 'https://sb.test/put/' + p, docInfo: async p => db.files[p] || null, docSignUrl: async p => 'https://sb.test/sign/' + p,
    insertDoc: async f => { if (db.docs.some(d => d.file_path === f.file_path)) throw new API.h.HttpError(400, 'db_constraint', 'file_path'); const d = Object.assign({ id: '00000000-0000-4000-8000-0000000008' + (10 + db.n++), uploaded_at: '2027-01-12T08:00:00Z' }, f); db.docs.push(d); return d; },
    updateDoc: async (id, f, was, open) => { const d = db.docs.find(x => x.id === id && (x.apply_state || null) === was && (open === undefined || !x.processed_at === open)); return d ? Object.assign(d, f) : null; },
    deleteDoc: async (id, onlyOpen) => { const n = db.docs.length; db.docs = db.docs.filter(d => d.id !== id || (onlyOpen && d.processed_at)); return db.docs.length < n; },
    docRemove: async p => { delete db.files[p]; }, docFiles: async f => Object.keys(db.files).filter(p => p.indexOf(f + '/') === 0).map(p => ({ path: p, created_at: db.files[p].at || '2026-01-01T00:00:00Z' })),
    audit: async () => {}, gAudit: async e => { db.audit.push(e); },
  };
  return base;
}
async function open(who, db) {
  const user = USERS[who], S = { calls: [], hold: null };
  const h = boot({ modules: ['grafik-engine.js', 'kasa-docs.js', 'grafik.js'], user, data: {}, confirm: true, globals: { currentSession: 'x' } });
  h.w.localStorage.setItem('gr-official', '0');
  const session = await API.s.signSession({ uid: user.id, role: user.role, email: user.email });
  const iat = JSON.parse(Buffer.from(session.split('.')[0], 'base64url').toString()).iat, pin = (await API.p.signPinToken(user.id, iat, Math.floor(Date.now() / 1000))).token;
  const orig = h.w.fetch;
  h.w.fetch = async function (u, init) {
    if (String(u).indexOf('/put/') >= 0) { S.puts = (S.puts || 0) + 1; if (S.hold && S.hold.put) await S.hold.put; db.files[String(u).split('/put/')[1]] = { size: init.body.size, mime: 'application/pdf', at: new Date().toISOString() }; return { ok: true, status: 200, json: async () => ({}) }; }
    if (String(u).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const b = JSON.parse(init.body); S.calls.push(b);
    if (S.noPin === b.action) { S.noPin = null; delete b.pin_token; return API.h.handleGrafik(new Request('http://x/', { method: 'POST', body: JSON.stringify(Object.assign({}, b, { session })) }), () => repoOf(db)); }
    if (S.hold && S.hold[b.action]) await S.hold[b.action];
    if (S.err === b.action) return { ok: false, status: 500, json: async () => ({ ok: false, reason: 'internal', message: 'Вътрешна грешка.' }) };
    return API.h.handleGrafik(new Request('http://x/', { method: 'POST', body: JSON.stringify(Object.assign({}, b, { session, pin_token: pin })) }), () => repoOf(db));
  };
  h.toasts = []; const t0 = h.w.toast; h.w.toast = (m, c) => { h.toasts.push([m, c]); return t0(m, c); };
  h.doc.getElementById('mod-grafik').style.display = 'block';
  h.w.grStarted = true; h.w.grMonth = YM; if (who === 'manager') h.w.grStore = STORE;
  await guard('loadGrafik()', () => h.w.loadGrafik());
  const $ = id => h.doc.getElementById(id), T = { h, w: h.w, d: h.doc, S, db, $ };
  T.wait = async f => { for (let i = 0; i < 100 && !f(); i++) { await ticks(3); await new Promise(r => setTimeout(r, 5)); } };
  await T.wait(() => h.w.grMe && !h.w.grLocked() && (h.w.grData || h.w.grOverview));   // guard не чака обещанието
  T.idle = () => !!$('gr-docs') && !h.w.grLocked() && !/Зареждане|…\)/.test($('gr-docs').textContent) && !Object.keys(h.w.grDocBusy).length;
  T.cell = s => Array.from(h.doc.querySelectorAll('.gr-ov-docs')).find(x => x.getAttribute('data-store') === s);
  T.obekti = async () => { if (h.w.grView !== 'overview') await h.w.grSetView('overview'); await T.wait(() => h.w.grOvDocs && !h.w.grOvDocs.loading); };
  T.num = s => { const m = T.cell(s).textContent.match(/^⚠ (\d+) без документ · ⏳ (\d+) необработени · ✔ (\d+) обработени$/); return m ? m.slice(1).join() : T.cell(s).textContent; };
  /* Каквото ПАНЕЛЪТ показва: филтрите и зелените редове. */
  T.panelNum = () => { const n = f => $('gr-docs-bar').querySelector('[data-f="' + f + '"]').textContent.match(/\((\d+)\)/)[1]; return [n('no'), n('open'), h.doc.querySelectorAll('.gr-doc-done').length].join(); };
  T.panel = async s => { h.w.grStore = s; h.w.grView = 'docs'; h.w.grDocs = null; h.w.grDocsFilter = 'all'; await h.w.grLoadMonth(); await T.wait(T.idle); };
  T.btn = (el, t) => Array.from(el.querySelectorAll('button')).filter(b => b.textContent.trim() === t);
  T.go = async el => { const n = h.toasts.length; realClick(h.w, el); await T.wait(() => h.toasts.length > n && T.idle()); return h.toasts[n] || []; };
  T.api = (a, o) => h.w.grApi(a, o);
  return T;
}
const ev = (db, e, s) => db.audit.filter(x => x.event === e && x.success === (s !== false)).length;

(async () => {
  await loadApi();

  section('„Обработен“');
  {
    const db = DB(), d = db.add(STORE, 2, 'bolnichen', 5, 8), T = await open('trz', db); await T.panel(STORE);
    ok('ТРЗ: „✔ Обработен“; „⏳ Необработени (1)“', T.btn(T.$('gr-docs'), '✔ Обработен').length === 1 && /Необработени \(1\)/.test(T.$('gr-docs-bar').textContent), T.$('gr-docs-bar').textContent);
    await T.go(T.btn(T.$('gr-docs'), '✔ Обработен')[0]);
    ok('записан: кой и кога; одит', d.processed_by === 'Човек 4' && !!d.processed_at && ev(db, 'grafik_doc_process') === 1);
    ok('редът: „✔ обработен от ТРЗ · дата“ и „↩ Не е обработен“', /^✔ обработен от ТРЗ · \d\d\.\d\d\.\d{4}$/.test(T.d.querySelector('.gr-doc-done').textContent) && T.btn(T.$('gr-docs'), '↩ Не е обработен').length === 1 && !T.btn(T.$('gr-docs'), '✔ Обработен').length);
    realClick(T.w, T.d.querySelector('[data-f="open"]')); ok('филтър „Необработени“ — празен', !T.d.querySelector('.gr-doc-file') && /\(0\)/.test(T.d.querySelector('[data-f="open"]').textContent));
    const M = await open('manager', db); await M.panel(STORE);
    const del = M.d.querySelector('.gr-doc-del');
    ok('обектът: „Изтрий“ се вижда, неактивен, с обяснение', del && del.disabled && del.title === 'обработен от ТРЗ' && M.d.querySelector('.gr-doc-del-why').textContent === 'обработен от ТРЗ');
    ok('обектът вижда датата, без „Обработен“ / „Не е обработен“', !!M.d.querySelector('.gr-doc-done') && !M.d.querySelector('.gr-doc-done-btn,.gr-doc-undone'));
    const x = await M.api('doc_delete', { document_id: d.id });
    ok('и сървърът отказва триенето; файлът стои', x.status === 409 && x.data.reason === 'processed' && db.docs.length === 1 && !!db.files[d.file_path] && ev(db, 'grafik_doc_delete', false) === 1, JSON.stringify(x));
    const y = await M.api('doc_process', { document_id: d.id, done: false });
    ok('обектът не може да го върне сам', y.status === 403 && !!d.processed_at);
    const R = await open('regional', db); await R.panel(STORE);
    ok('регионалният вижда датата, без бутони', !!R.d.querySelector('.gr-doc-done') && !R.d.querySelector('.gr-doc-done-btn,.gr-doc-undone,.gr-doc-del') && (await R.api('doc_process', { document_id: d.id, done: false })).status === 403);
    await T.go((realClick(T.w, T.d.querySelector('[data-f="all"]')), T.d.querySelector('.gr-doc-undone')));
    ok('„↩ Не е обработен“ — веднага, без причина; одит', !d.processed_at && !d.processed_by && ev(db, 'grafik_doc_unprocess') === 1);
    await M.panel(STORE); await M.go(M.d.querySelector('.gr-doc-del'));
    ok('след връщането обектът трие', !db.docs.length && !db.files[d.file_path]);
    const a = db.add(STORE, 2, 'bolnichen', 5, 8, DONE), A = await open('admin', db); await A.panel(STORE);
    ok('admin: „Изтрий“ е активен и за обработен', !A.d.querySelector('.gr-doc-del').disabled); await A.go(A.d.querySelector('.gr-doc-del'));
    ok('…трие', db.docs.indexOf(a) < 0);
  }
  {
    const db = DB(), d = db.add(STORE, 1, 'bolnichen', 18, 19, { apply_state: 'pending_trz', applied_days: [] }), T = await open('trz', db); await T.panel(STORE);
    const b = T.d.querySelector('.gr-doc-done-btn');
    ok('чака ТРЗ: „Обработен“ е неактивен, с обяснение', b && b.disabled && /Приеми/.test(b.title));
    const x = await T.api('doc_process', { document_id: d.id, done: true });
    ok('и сървърът отказва', x.status === 409 && x.data.reason === 'pending_trz' && !d.processed_at, JSON.stringify(x));
  }
  {
    const db = DB(), d = db.add(STORE, 1, 'bolnichen', 18, 19, DONE), M = await open('manager', db); await M.panel(STORE);
    const x = await M.api('doc_apply', { document_id: d.id, plan: {} });
    ok('обработен, несъвпадащ: обектът няма „Предложи“, сървърът отказва (иначе би отворил триенето)', /не съвпада/.test(M.$('gr-docs').textContent) && !M.d.querySelector('.gr-doc-do') && x.data.reason === 'processed' && !!d.processed_at, JSON.stringify(x));
  }

  section('Броячите в „🏬 Обекти“ = панелът');
  const db = DB();
  db.add(STORE, 2, 'bolnichen', 5, 8, DONE); db.add(STORE, 5, 'bolnichen', 12, 13); db.add(STORE, 1, 'otpusk', 25, 26, { apply_state: 'pending_trz', applied_days: [] });
  db.add(DRAFT, 4, 'otpusk', 8, 8); db.add(RET, 2, 'bolnichen', 5, 8, DONE);
  /* Враца: 4 + Б от „Промени“ + О от поправка = 6 отсъствия, 2 с документ; Плевен: подаденото 4, черновата 0. */
  const WANT = { admin: { [STORE]: '4,2,1', [DRAFT]: '3,1,0', [RET]: '0,0,1', [WH]: '—' }, regional: { [STORE]: '4,2,1', [DRAFT]: '3,1,0' }, trz: { [STORE]: '4,2,1', [RET]: '3,0,1', [DRAFT]: '—', [WH]: '—' }, admreg: { [STORE]: '4,2,1', [DRAFT]: '3,1,0', [RET]: '0,0,1', [WH]: '—' } };   // admin, който е и регионален, вижда в „Обекти“ всички
  db.staff[WH].forEach(x => { db.letters[WH][x.id] = fill(); });
  for (const who of Object.keys(WANT)) {
    const T = await open(who, db); await T.obekti();
    const got = {}; T.d.querySelectorAll('.gr-ov-docs').forEach(c => { got[c.getAttribute('data-store')] = T.num(c.getAttribute('data-store')); });
    const srt = o => JSON.stringify(Object.keys(o).sort().map(k => [k, o[k]]));
    ok(who + ': точно неговите обекти, с верните числа', srt(got) === srt(WANT[who]), JSON.stringify(got));
    ok(who + ': едно действие за всички', T.S.calls.filter(c => c.action === 'doc_summary').length === 1);
    ok(who + ': без имена на хора и файлове', !/Служител \d|тайна|\.pdf/.test(T.$('gr-overview').textContent) && !/Служител \d|тайна/.test(JSON.stringify((await T.api('doc_summary', { month: YM })).data)));
    for (const s of Object.keys(got).filter(k => got[k] !== '—')) {
      await T.obekti(); const c = T.cell(s).querySelector('button'); T.w.grDocsFilter = 'no'; if (c) realClick(T.w, c); await T.wait(T.idle);
      ok(who + ', ' + s + ': кликът отваря панела; същите числа', !!c && T.w.grStore === s && T.w.grMonth === YM && T.w.grView === 'docs' && T.w.grDocsFilter === 'all' && T.panelNum() === got[s], T.$('gr-docs') && T.panelNum());
    }
  }
  {
    const T = await open('trz', db), r = (await T.api('doc_summary', { month: YM })).data.stores.map(s => s.store).sort().join();
    ok('ТРЗ: неподаденият месец не излиза и от сървъра', r === [STORE, RET].sort().join(), r);
    const V = await open('view', db); await V.obekti();
    ok('„преглед“: числата, без клик', V.num(STORE) === '4,2,1' && V.num(DRAFT) === '3,1,0' && !V.d.querySelector('.gr-ov-docs button') && !V.$('gr-docs-tab'));
    V.w.grOvDocsOpen(0); await ticks(5);
    ok('…и директно не отваря; панелът е отказан', V.w.grView === 'overview' && (await V.api('doc_list', { store: STORE, month: YM })).status === 403);
    ok('управителят няма броячите', (await (await open('manager', db)).api('doc_summary', { month: YM })).status === 403);
  }
  {
    const d2 = DB(); d2.months[WH] = { id: 'm-3', store_name: WH, month: YM + '-01', status: 'draft', submitted_at: null, snapshot: null };
    const T = await open('admin', d2); await T.obekti(); const a = T.num(WH);
    await T.panel(WH);
    ok('склад без ВТР с отсъствия: има брояч = панела', a === '4,0,0' && T.panelNum() === a, a + ' / ' + T.panelNum());
    d2.fail.setup = STORE; const e = console.error; console.error = () => {}; await T.obekti(); console.error = e;
    ok('един обект гърми — само неговият е „—“', T.cell(STORE).textContent === '—' && T.num(DRAFT) === '4,0,0', T.cell(STORE).textContent);
  }

  section('Зареждане и смяна на месеца');
  {
    let go; const T = await open('admin', db); T.S.hold = { doc_summary: new Promise(r => { go = r; }) };
    T.w.grSetView('overview'); await T.wait(() => T.w.grOvDocs && T.w.grOvDocs.loading);
    ok('„Обекти“ се показва преди броячите („…“)', !!T.$('gr-ov-tbl') && T.cell(STORE).textContent === '…');
    const box = T.d.querySelector('.gr-ov-sel'); if (box) box.checked = true;
    const row = T.$('gr-ov-0'); go(); T.S.hold = null; await T.wait(() => !T.w.grOvDocs.loading);
    ok('пълнят се само клетките — таблицата не се чертае наново', T.$('gr-ov-0') === row && T.num(STORE) === '4,2,1');
    let go2; T.S.hold = { overview: new Promise(r => { go2 = r; }) }; T.w.grGoMonth(1); await ticks(10);
    ok('друг месец: старите числа в „Обекти“ ги няма веднага', T.cell(STORE).textContent === '…', T.cell(STORE).textContent);
    go2(); T.S.hold = null; await T.wait(() => T.w.grOvDocs && !T.w.grOvDocs.loading); ok('новият месец — своите', T.num(STORE) === '0,0,0', T.num(STORE));
    let go3; T.S.hold = { doc_summary: new Promise(r => { go3 = r; }) }; T.w.grGoMonth(-1); await T.wait(() => T.w.grOvDocs && T.w.grOvDocs.loading);
    T.S.hold = null; T.w.grGoMonth(1); await T.wait(() => T.w.grOvDocs && !T.w.grOvDocs.loading && T.w.grOverview); go3(); await ticks(20);
    ok('закъснял отговор за другия месец не се показва', T.num(STORE) === '0,0,0', T.num(STORE));
    T.S.err = 'doc_summary'; await T.obekti(); await T.w.grLoadOverview(); await T.wait(() => !T.w.grOvDocs.loading);
    ok('паднали броячи: „—“, „Обекти“ работи', T.cell(STORE).textContent === '—' && /не се заредиха/.test(T.cell(STORE).innerHTML) && !!T.d.querySelector('.gr-ov-open'));
  }
  {
    let go, go2; const T = await open('admin', db); await T.panel(STORE);
    ok('панелът: „Без документ (4)“', /Без документ \(4\)/.test(T.$('gr-docs-bar').textContent));
    T.S.hold = { load_month: new Promise(r => { go = r; }), doc_list: new Promise(r => { go2 = r; }) }; T.w.grGoMonth(1); await ticks(10);
    const bar = () => T.$('gr-docs-bar').textContent;
    ok('смяна на месеца: „(…)“ вместо старото число', !/\(\d/.test(bar()) && /Без документ \(…\)/.test(bar()), bar());
    go(); await T.wait(() => !T.w.grLocked()); ok('…и докато идват документите', /Без документ \(…\)/.test(bar()) && !/\(\d/.test(bar()), bar());
    go2(); T.S.hold = null; await T.wait(T.idle); ok('после — числото на новия месец', /Без документ \(0\)/.test(bar()), bar());
  }

  section('Дребните');
  for (const [st, txt] of [['submitted', 'Графикът е подаден —'], ['approved_regional', 'Графикът е одобрен от регионалния —'], ['approved', 'Графикът е одобрен —']]) {
    const d = DB(); d.months[STORE].status = st; const T = await open('manager', d); await T.panel(STORE);
    realClick(T.w, T.$('gr-doc-new')); const set = (id, v) => { const e = T.$('gr-doc-' + id); e.value = v; fire(T.w, e, 'change'); };
    set('staff', sx(STORE, 1)); set('from', YM + '-18'); set('to', YM + '-19');
    ok(st + ': формата казва статуса', T.$('gr-doc-cmp').textContent.indexOf(txt) > 0, T.$('gr-doc-cmp').textContent);
  }
  {
    const d = DB(), x = d.add(STORE, 2, 'bolnichen', 5, 8), o = x.file_path.replace(x.id, '00000000-0000-4000-8000-0000000000f1'), n = x.file_path.replace(x.id, '00000000-0000-4000-8000-0000000000f2');
    d.files[o] = { size: 1 }; d.files[n] = { size: 1, at: new Date().toISOString() };
    const M = await open('manager', d); await M.panel(STORE); ok('обектът не вижда „файлове без запис“', !M.$('gr-docs-orphans'));
    const T = await open('trz', d); await T.panel(STORE);
    ok('ТРЗ: „файлове без запис: 1“ (новият още може да чака „Запиши пак“)', /файлове без запис: 1 /.test(T.$('gr-docs-orphans').textContent));
    await T.go(T.$('gr-docs-clean'));
    ok('„Изчисти“: само стария; записаният и новият остават', !d.files[o] && !!d.files[n] && !!d.files[x.file_path] && !T.$('gr-docs-orphans') && ev(d, 'grafik_doc_orphans_clean') === 1);
  }
  {
    const T = await open('trz', db), A = await open('admin', db); await T.panel(STORE); await A.panel(STORE);
    const m = T.w.grExportModel(), p = T.w.grPresenceModel(), s = JSON.stringify([m, p]);
    ok('Excel за ТРЗ и присъствената: нито документ, нито статус', !!m && !!p && !/processed|тайна|обработен|без документ/.test(s));
  }

  section('Изтекъл ПИН');
  {
    const d = DB(); d.add(STORE, 2, 'bolnichen', 5, 8); const T = await open('trz', d); await T.panel(STORE);
    const w = { closed: false, location: { href: '' }, close() { this.closed = true; } }; T.w.open = () => w; T.S.noPin = 'doc_url';
    realClick(T.w, T.btn(T.$('gr-docs'), 'Виж')[0]); await T.wait(() => T.w.grMe.unlocked === false); await ticks(5);
    ok('„Виж“: празният раздел се затваря; „Въведи ПИН и опитай пак“', w.closed && !w.location.href && T.h.toasts.some(t => /Въведи ПИН и опитай пак/.test(t[0]) && t[1] === '#dc2626') && !!T.$('gr-pin-mod'), JSON.stringify(T.h.toasts));
  }
  const pick = T => {
    realClick(T.w, T.btn(T.d.querySelector('.gr-doc-row[data-key^="' + sx(STORE, 2) + '"]'), 'Качи')[0]);
    const inp = T.$('gr-doc-in'); Object.defineProperty(inp, 'files', { value: [new T.w.File(['x'], 'док.pdf', { type: 'application/pdf' })], configurable: true }); fire(T.w, inp, 'change');
    return T.$('gr-doc-save');
  };
  const relog = async T => { T.w.grMeAt = 0; T.w.grView = 'docs'; await T.w.loadGrafik(); await T.wait(() => T.w.grMe.unlocked && T.idle()); };
  const said = T => T.h.toasts.filter(t => /Въведи ПИН и опитай пак/.test(t[0]) && t[1] === '#dc2626').length;
  {
    const d = DB(), T = await open('manager', d); await T.panel(STORE);
    T.S.noPin = 'doc_upload_url'; realClick(T.w, pick(T)); await T.wait(() => said(T));
    ok('изтекъл преди качването: казва се, нищо не е качено', said(T) === 1 && !T.S.puts && !d.docs.length && !T.w.grDocUp);
    await relog(T); await T.go(pick(T)); ok('…после минава, един документ', d.docs.length === 1 && T.S.puts === 1, JSON.stringify(T.h.toasts));
  }
  {
    const d = DB(), T = await open('manager', d); await T.panel(STORE);
    T.S.noPin = 'doc_register'; realClick(T.w, pick(T)); await T.wait(() => said(T)); await relog(T);
    ok('изтекъл след качването: червен маркер, не е записан', said(T) === 1 && !d.docs.length && !!T.d.querySelector('.gr-doc-pend'));
    realClick(T.w, pick(T)); await ticks(20);
    ok('същият файл не се качва втори път — праща към „🔁 Запиши пак“', T.S.puts === 1 && /вече е качен.*Запиши пак/.test(T.h.toasts.slice(-1)[0][0]), JSON.stringify(T.h.toasts.slice(-1)));
    await T.go(T.d.querySelector('.gr-doc-retry')); ok('…един документ', d.docs.length === 1 && Object.keys(d.files).length === 1 && !T.d.querySelector('.gr-doc-pend'));
  }
  for (const back of [false, true]) {
    let go; const d = DB(), T = await open('manager', d); await T.panel(STORE);
    T.S.hold = { put: new Promise(r => { go = r; }) }; realClick(T.w, pick(T)); await T.wait(() => T.S.puts === 1);
    T.w.grPinClear(); T.w.grPinLock();
    ok('заключен, докато се качва: нова версия не презарежда страницата', !!T.w.grUnsaved());
    if (back) {
      await relog(T); const b = pick(T);
      ok('отключен, докато старото още се качва: „Качи“ е неактивен, с обяснение', b.disabled && /още се качва/.test(T.$('gr-doc-upwait').textContent));
      T.w.grDocSend(false); await ticks(20); ok('…и второ качване не тръгва', T.S.puts === 1);
      go(); await T.wait(() => d.docs.length && T.idle()); ok('…първото се записва само, един документ', d.docs.length === 1 && T.S.puts === 1 && !T.w.grDocUp && !said(T) && !T.d.querySelector('.gr-doc-pend'), JSON.stringify(T.h.toasts));
    } else {
      const n = T.S.calls.length, inp = T.d.querySelector('#gr-pin-mod input'); inp.value = '12'; go(); await T.wait(() => said(T));
      ok('качи се под заключен екран: казва се, заявка не тръгва, написаният ПИН остава', said(T) === 1 && T.S.calls.length === n && T.d.querySelector('#gr-pin-mod input').value === '12' && !d.docs.length && !T.w.grDocUp);
      await relog(T); await T.go(T.d.querySelector('.gr-doc-retry')); ok('…„🔁 Запиши пак“ → един документ', d.docs.length === 1 && T.S.puts === 1);
    }
  }
  {
    let go; const d = DB(), T = await open('manager', d); await T.panel(STORE);
    T.S.hold = { doc_upload_url: new Promise(r => { go = r; }) }; realClick(T.w, pick(T)); await T.wait(() => T.S.calls.some(c => c.action === 'doc_upload_url'));
    T.w.grPinClear(); T.w.grPinLock(); go(); T.S.hold = null; await T.wait(() => said(T) || T.S.puts);
    ok('заключен, докато чака адреса: файлът не тръгва, казва се', !T.S.puts && said(T) === 1 && !T.w.grDocUp);
  }
  {
    let go; const d = DB(), T = await open('manager', d); await T.panel(STORE);
    T.S.hold = { put: new Promise(r => { go = r; }) }; realClick(T.w, pick(T)); await T.wait(() => T.S.puts === 1);
    T.w.grMe.email = 'drug@temax.bg'; go(); T.S.hold = null; await T.wait(() => said(T) || d.docs.length);
    ok('докато се качва, влиза друг човек: файлът не се записва от неговото име', !d.docs.length && said(T) === 1 && !T.S.calls.some(c => c.action === 'doc_register'));
  }
  {
    let go; const d = DB(), T = await open('manager', d); await T.panel(STORE); realClick(T.w, T.$('gr-doc-new'));
    for (const [k, v] of [['staff', sx(STORE, 4)], ['type', 'bolnichen'], ['from', YM + '-20'], ['to', YM + '-21']]) { const e = T.$('gr-doc-' + k); e.value = v; fire(T.w, e, 'change'); }
    { const inp = T.$('gr-doc-in'); Object.defineProperty(inp, 'files', { value: [new T.w.File(['x'], 'док.pdf', { type: 'application/pdf' })], configurable: true }); fire(T.w, inp, 'change'); }
    T.S.hold = { doc_register: new Promise(r => { go = r; }) }; const b = T.$('gr-doc-apply'); ok('има бутон за качване с нанасяне', !!b && !b.disabled, T.$('gr-docs').textContent.slice(0, 900)); realClick(T.w, b);
    await T.wait(() => T.S.calls.some(c => c.action === 'doc_register')); T.w.grPinClear(); T.w.grPinLock(); const n = T.S.calls.length;
    T.d.querySelector('#gr-pin-mod input').value = '12'; go(); T.S.hold = null; await T.wait(() => !T.w.grDocUp); await ticks(20);
    ok('записът мина, докато екранът е заключен: нищо не се презарежда, написаният ПИН остава, без маркер за повторен запис', d.docs.length === 1 && T.S.calls.length === n && T.d.querySelector('#gr-pin-mod input').value === '12' && !T.w.grDocPend().length, T.S.calls.slice(n).map(c => c.action).join());
  }
  fs.rmSync(TMP, { recursive: true, force: true });
  report();
})().catch(e => { console.error(e); process.exit(1); });
