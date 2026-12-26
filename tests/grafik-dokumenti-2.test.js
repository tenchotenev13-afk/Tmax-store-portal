/* Работен график — „📎 Документи“, етап 2: дати, сравнение с графика, предложение до ТРЗ (25.12.2026, сесия grafik-dokumenti-2).
   doc_*, save_rows и поправките минават през ИСТИНСКИЯ supabase/functions/grafik-api/handler.ts (типовете се махат с
   node:module.stripTypeScriptTypes) върху база в паметта; load_month чете същата база. repo.ts и хранилището — само на живо.
   Още права и откази: handler.test.ts („документи 2: …“).
   МУТАЦИИ (25.12.2026): 52, живи 3 — равностойни (втора преграда: needStore в save_rows, updateDoc с очакван статус; контролата).
   Сред убитите: admin-регионален губи Нанеси / Приеми в чужд обект; кодът и на почивен ден; подаден месец → направо в работния;
   „Приеми“ преди регионалния; обектът вижда „Приеми“; документът заобикаля отказа за О в почивен ден.
   node tests/grafik-dokumenti-2.test.js . */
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
/* 1 — без отсъствие; 2 — Б 05–08; 3 — работна събота 16.01; 4 — Б 05–07 + О 08; 5/6 — един човек с два договора. */
const LET = () => ({ [sid(1)]: fill(), [sid(2)]: fill(on(5, 8, 'Б')), [sid(3)]: fill({ 16: 'ЛД' }), [sid(4)]: fill(Object.assign(on(5, 7, 'Б'), { 8: 'О' })), [sid(5)]: fill(), [sid(6)]: fill().map(x => x ? 'В' : '') });
const U = (id, email, role, store, reg, stores) => ({ id: '00000000-0000-4000-8000-00000000000' + id, email, display_name: 'Човек ' + id, role, store_name: store, is_regional: !!reg, assigned_stores: stores || null, active: true });
const USERS = { manager: U(1, 'm@temax.bg', 'manager', STORE), regional: U(2, 'r@temax.bg', 'accounting', 'Централен офис', true, [STORE]), trz: U(4, 't@temax.bg', 'trz', 'Централен офис'), admin: U(5, 'a@temax.bg', 'admin', 'Централен офис'),
  admregfar: U(7, 'af@temax.bg', 'admin', 'Централен офис', true, [OTHER]) };

let API = null, TMP = null;
async function loadApi() {
  process.env.PORTAL_SESSION_SECRET = 'test-secret-' + 'x'.repeat(48);
  globalThis.Deno = { env: { get: k => process.env[k] } };
  TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tmax-grafik-dokumenti-2-'));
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
/* status: draft → подаден: снимката е от двигателя, както grSnapshot. */
function DB(status, letters) {
  const db = { docs: [], files: {}, audit: [], fixes: [], changes: [], letters: letters || LET(), ver: {}, locked: {}, status: 'draft', snapshot: null, n: 0, saves: 0, fail: {} };
  db.file = st => {
    const c = E.computeMonth(SETUP, YM, STAFF.map(s => ({ staff: s, letters: db.letters[s.id], locked: {} })), null, {});
    db.snapshot = { header: { season: 'З1' }, hours_fill: true, rows: c.rows.map(r => ({ staff_id: r.staff.id, full_name: r.staff.full_name, short_name: r.staff.short_name, hours_per_day: r.staff.hours_per_day, codes: r.codes, target: r.target, official: r.official, trz_rules: true, trz_days: true, regime_shifts: true })) };
    db.status = st;
  };
  if (status) db.file(status);
  return db;
}
const mrow = db => ({ id: 'm-1', store_name: STORE, month: YM + '-01', status: db.status, submitted_at: db.snapshot ? db.sent || '2026-01-02T08:00:00Z' : null, snapshot: db.snapshot });
const rowsOf = db => Object.keys(db.letters).map(id => ({ month_id: 'm-1', staff_id: id, letters: db.letters[id], locked: db.locked[id] || {}, updated_at: db.ver[id] || '2027-01-01T08:00:00.000Z', updated_by: 'm@temax.bg' }));
function repoOf(db) {
  const die = k => { if (db.fail[k]) throw new Error('базата: ' + k); };
  return {
    getUser: async id => Object.values(USERS).find(u => u.id === id) || null, userNames: async () => ({}),
    listAccess: async () => Object.keys(USERS).map(k => ({ id: k, list: k === 'trz' ? 'trz' : 'edit', email: USERS[k].email, note: null })),
    storeNames: async () => [STORE, OTHER], storeId: async n => (n === STORE ? '5a000000-0000-4000-8000-000000000001' : '5a000000-0000-4000-8000-000000000002'),
    getStaff: async ids => STAFF.filter(s => ids.indexOf(s.id) >= 0), listStaff: async () => STAFF, letterSet: async () => Array.from(new Set(SETUP.letter_map.map(l => l.letter))),
    getMonth: async () => mrow(db), ensureMonth: async () => mrow(db), setupRaw: async () => RAW(), listRows: async () => rowsOf(db), listChanges: async () => db.changes, workFixLog: async () => [],
    upsertRows: async list => { die('rows'); db.saves++; list.forEach(r => { const L = r.letters.slice(); while (L.length < DAYS) L.push(''); db.letters[r.staff_id] = L; db.ver[r.staff_id] = r.updated_at; }); },
    insertFix: async f => { const x = Object.assign({ id: 'fx' + db.n++ }, f); db.fixes.push(x); return x; },
    listFixes: async () => db.fixes.map(f => Object.assign({}, f)), deleteFixes: async ids => { db.fixes = db.fixes.filter(f => ids.indexOf(f.id) < 0); return ids.length; },
    upsertFixes: async list => { die('fixes'); return list.map(f => { let x = db.fixes.find(y => y.staff_id === f.staff_id && y.day === f.day); if (x) Object.assign(x, f); else db.fixes.push(x = Object.assign({ id: 'fx' + db.n++ }, f)); return x; }); },
    listDocs: async (st, m) => db.docs.filter(d => d.store_name === st && d.month === m), getDoc: async id => db.docs.find(d => d.id === id) || null,
    insertDoc: async f => { die('doc'); const d = Object.assign({ id: '00000000-0000-4000-8000-0000000001' + (10 + db.n++), uploaded_at: '2027-01-12T08:00:00Z' }, f); db.docs.push(d); return d; },
    updateDoc: async (id, f, was) => { const d = db.docs.find(x => x.id === id && (x.apply_state || null) === was); return d ? Object.assign(d, f) : null; },
    deleteDoc: async id => { const n = db.docs.length; db.docs = db.docs.filter(d => d.id !== id); return db.docs.length < n; },
    docSignUpload: async p => 'https://sb.test/storage/v1/object/upload/sign/grafik-docs/' + p + '?token=t', docSignUrl: async p => 'https://sb.test/sign/' + p,
    docInfo: async p => db.files[p] || null, docRemove: async p => { delete db.files[p]; }, audit: async () => {}, gAudit: async e => { die('audit'); db.audit.push(e); },
  };
}

async function open(who, db, opt) {
  opt = opt || {};
  const user = USERS[who], S = { calls: [] };
  const h = boot({ modules: ['grafik-engine.js', 'kasa-docs.js', 'grafik.js'], user, data: {}, confirm: true, globals: { currentSession: 'x' } });
  h.w.matchMedia = q => ({ matches: !!opt.phone && /max-width: 767px/.test(q), addListener() {}, addEventListener() {} });
  h.w.localStorage.setItem('gr-official', '0');
  const session = await API.s.signSession({ uid: user.id, role: user.role, email: user.email });
  const iat = JSON.parse(Buffer.from(session.split('.')[0], 'base64url').toString()).iat, pin = (await API.p.signPinToken(user.id, iat, Math.floor(Date.now() / 1000))).token;
  const orig = h.w.fetch, reply = (st, b) => Promise.resolve({ ok: st === 200, status: st, json: () => Promise.resolve(JSON.parse(JSON.stringify(b))) });
  const filed = () => db.status !== 'draft', fixer = who === 'trz' || who === 'admin';
  h.w.fetch = function (u, init) {
    u = String(u);
    if (u.indexOf('/object/upload/sign/grafik-docs/') >= 0) { db.files[u.split('/grafik-docs/')[1].split('?')[0]] = { size: init.body.size, mime: init.headers['Content-Type'] }; if (S.onPut) S.onPut(); return reply(200, {}); }
    if (u.indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const b = JSON.parse(init.body), a = b.action;
    S.calls.push(b);
    if (a === 'me') return reply(200, { ok: true, kind: user.is_regional ? 'regional' : who, can_admin: who === 'admin', name: user.display_name, email: user.email, unlocked: true, stores: [{ name: STORE, can_edit: who !== 'trz' && who !== 'admregfar', in_scope: true }] });
    if (a === 'overview') return reply(200, { ok: true, month: b.month + '-01', stores: [{ store: STORE, status: db.status }] });
    if (a === 'load_month') return reply(200, { ok: true, store: b.store, month: b.month + '-01', can_edit: !filed() && who !== 'trz' && who !== 'admregfar', status: db.status, state: 'x', staff: STAFF, setup: SETUP, prev_rows: [], prev_month: null, month_row: mrow(db),
      fixes: filed() ? db.fixes : [], fix_names: {}, work_fixes: [], reopened: db.reopened || null, can_work_fix: filed() && who !== 'trz' && who !== 'admregfar', can_fix: fixer && (db.status === 'approved' || db.status === 'approved_regional'), rows: rowsOf(db) });
    if (a === 'changes_list') return reply(200, { ok: true, rows: db.changes, names: {}, trip_stores: [] });
    if (/^doc_|^save_rows$|^fix_set$/.test(a)) return API.h.handleGrafik(new Request('http://x/', { method: 'POST', body: JSON.stringify(Object.assign({}, b, { session, pin_token: pin })) }), () => repoOf(db));
    return reply(200, { ok: true, rows: [], names: {} });
  };
  h.toasts = []; const t0 = h.w.toast; h.w.toast = (m, c) => { h.toasts.push([m, c]); return t0(m, c); };
  h.doc.getElementById('mod-grafik').style.display = 'block';
  h.w.grStarted = true; h.w.grMonth = YM;
  await guard('loadGrafik()', () => h.w.loadGrafik()); await ticks(10);
  const $ = id => h.doc.getElementById(id), T = { h, w: h.w, d: h.doc, S, db, $ };
  T.wait = async f => { for (let i = 0; i < 100 && !f(); i++) { await ticks(3); await new Promise(r => setTimeout(r, 5)); } };
  T.panel = () => $('gr-docs');
  T.idle = () => !!T.panel() && !/Зареждане/.test(T.panel().textContent) && !Object.keys(h.w.grDocBusy).length;
  T.set = (id, v) => { const e = $('gr-doc-' + id); e.value = v; fire(h.w, e, 'change'); };
  T.form = (n, type, a, b, file) => {
    realClick(h.w, $('gr-doc-new')); T.set('staff', sid(n)); T.set('type', type); T.set('from', YM + '-' + dd(a)); T.set('to', YM + '-' + dd(b));
    if (file === false) return;
    const inp = $('gr-doc-in'); Object.defineProperty(inp, 'files', { value: [new h.w.File(['x'], 'док.pdf', { type: 'application/pdf' })], configurable: true }); fire(h.w, inp, 'change');
  };
  T.free = (el, v) => { el.value = v; fire(h.w, el, 'change'); };
  T.go = async el => { const n = h.toasts.length; realClick(h.w, el); await T.wait(() => h.toasts.length > n && T.idle()); return h.toasts[n] || []; };
  T.state = () => Array.from(h.doc.querySelectorAll('.gr-doc-state')).map(x => x.textContent).join(' | ');
  T.q = s => h.doc.querySelector(s);
  T.acts = a => S.calls.filter(c => c.action === a);
  h.w.grView = 'grid'; await h.w.grLoadMonth(); await ticks(10);
  realClick(h.w, $('gr-docs-tab')); await T.wait(T.idle);
  return T;
}
const days = (db, n, L) => db.letters[sid(n)].map((x, i) => x === L ? i + 1 : 0).filter(Boolean).join();
const ev = (db, e, s) => db.audit.filter(x => x.event === e && x.success === (s !== false)).length;
const fixes = db => db.fixes.map(f => f.staff_id.slice(-2) + ':' + f.day + ':' + f.code).sort().join();
const RED = '#dc2626';
/* Копчетата, които човекът вижда — само <button>: „Приеми“ го има и в обяснителен текст. */
const btn = (T, re) => Array.from(T.panel().querySelectorAll('button')).filter(b => re.test(b.textContent));

(async () => {
  await loadApi();

  section('Чернова: нанасяне');
  {
    const db = DB(), T = await open('manager', db), was = db.letters[sid(1)].slice();
    T.form(1, 'bolnichen', 5, 11, false);
    ok('без файл — не може да се качи', T.$('gr-doc-apply').disabled && T.$('gr-doc-keep').disabled);
    T.form(1, 'bolnichen', 5, 11);
    ok('сравнението: само дните със смяна', /\+ Б на 05–08, 11\.01/.test(T.$('gr-doc-cmp').textContent) && /Нанеси Б на 05–08, 11\.01/.test(T.$('gr-doc-apply').textContent), T.$('gr-doc-cmp').textContent);
    ok('до потвърждението нищо не е тръгнало', !T.acts('doc_upload_url').length && !db.saves);
    const t = await T.go(T.$('gr-doc-apply'));
    ok('Б само на работните дни; събота и неделя — почивка; останалото същото', days(db, 1, 'Б') === '5,6,7,8,11' && db.letters[sid(1)][8] === '' && db.letters[sid(1)][9] === '' && db.letters[sid(1)].every((x, i) => x === 'Б' || x === was[i]), db.letters[sid(1)].join());
    ok('документът е „applied“, без бележка; зелен toast', db.docs.length === 1 && db.docs[0].apply_state === 'applied' && !db.docs[0].mismatch_note && t[1] !== RED && !T.state(), JSON.stringify([db.docs, t, T.state()]));
    ok('одит на нанасянето; един запис в графика', ev(db, 'grafik_doc_apply') === 1 && db.saves === 1);
    ok('екранът е със сменения график', T.w.grRows[sid(1)].letters[4] === 'Б' && /✔ има документ/.test(T.panel().textContent));
    ok('извън панела няма следа от документа', !/док\.pdf|чака ТРЗ/.test((T.w.grSetView('grid'), T.d.getElementById('mod-grafik').textContent)));
  }
  {
    const db = DB(), T = await open('manager', db);
    T.form(2, 'bolnichen', 5, 10);
    ok('съвпада (и през уикенда): само „Качи“', !!T.$('gr-doc-save') && !T.$('gr-doc-apply') && !T.$('gr-doc-keep'));
    await T.go(T.$('gr-doc-save'));
    ok('нищо в графика не се пипа', db.docs.length === 1 && !db.docs[0].apply_state && !db.docs[0].mismatch_note && db.saves === 0);
  }

  section('Чернова: ден в повече („− ден“)');
  {
    const db = DB(), T = await open('manager', db);
    T.form(2, 'bolnichen', 5, 7);
    ok('„− 08.01“; без избор на смяна не се нанася', /− 08\.01/.test(T.$('gr-doc-cmp').textContent) && T.$('gr-doc-apply').disabled && !T.$('gr-doc-keep').disabled);
    const opts = Array.from(T.q('.gr-doc-free').options).map(o => o.textContent);
    ok('изборът: смени и почивка, без отсъствия', opts.indexOf('ЛД') > 0 && opts.indexOf('почивка') > 0 && !opts.some(o => ['Б', 'О', 'НО', 'О4'].indexOf(o) >= 0), opts.join());
    T.free(T.q('.gr-doc-free'), '=ЛД'); await T.go(T.$('gr-doc-apply'));
    ok('освободеният ден е с избраната смяна', days(db, 2, 'Б') === '5,6,7' && db.letters[sid(2)][7] === 'ЛД' && !db.docs[0].mismatch_note);
  }
  {
    const db = DB(), T = await open('manager', db);
    T.form(2, 'bolnichen', 5, 7); await T.go(T.$('gr-doc-keep'));
    ok('без промяна: видима бележка, графикът е същият', db.docs[0].mismatch_note === '− 08.01' && /графикът не съвпада: − 08\.01/.test(T.state()) && db.saves === 0 && days(db, 2, 'Б') === '5,6,7,8', T.state());
    T.free(T.q('.gr-doc-state .gr-doc-free'), '='); await T.go(T.q('.gr-doc-do'));
    ok('после „Нанеси“ от реда — почивка', db.letters[sid(2)][7] === '' && db.docs[0].apply_state === 'applied' && !T.state(), T.state());
  }
  {
    const db = DB(), T = await open('manager', db);
    T.form(4, 'bolnichen', 4, 8); await T.go(T.$('gr-doc-apply'));
    ok('друго отсъствие в периода не се сменя, казва се', days(db, 4, 'Б') === '4,5,6,7' && db.letters[sid(4)][7] === 'О' && /друго отсъствие на 08\.01/.test(db.docs[0].mismatch_note));
  }

  {
    const db = DB(null, Object.assign(LET(), { [sid(1)]: fill().map(() => '') })), T = await open('manager', db);
    T.form(1, 'bolnichen', 5, 7);
    ok('празен ред: не „съвпада“, а „няма смени“', /⚠.*няма смени/.test(T.$('gr-doc-cmp').textContent), T.$('gr-doc-cmp').textContent);
    await T.go(T.$('gr-doc-save')); ok('…с бележка към документа', /няма смени/.test(db.docs[0].mismatch_note) && /няма смени/.test(T.state()));
  }

  {
    const plan = (o, a, b) => { const p = E.docPlan({ setup: SETUP, ym: YM, type: 'bolnichen', from: YM + '-' + dd(a), to: YM + '-' + dd(b), filed: false, rows: [{ staff_id: 'x', vals: fill(o) }] }); return [p.set, p.drop].map(l => l.map(c => c.day).join()).join('|'); };
    ok('отделен болничен по-късно в месеца не е „в повече“', plan(Object.assign(on(5, 6, 'Б'), on(20, 21, 'Б')), 5, 6) === '|', plan(Object.assign(on(5, 6, 'Б'), on(20, 21, 'Б')), 5, 6));
    ok('същият болничен през уикенда — в повече е понеделникът', plan(Object.assign(on(5, 8, 'Б'), { 11: 'Б' }), 5, 8) === '|11', plan(Object.assign(on(5, 8, 'Б'), { 11: 'Б' }), 5, 8));
  }

  section('Чернова: отказ и грешка');
  {
    const db = DB(), T = await open('manager', db), was = JSON.stringify(db.letters);
    T.form(3, 'otpusk', 14, 18); const t = await T.go(T.$('gr-doc-apply'));
    ok('О в събота със смяна: отказът на ръчното въвеждане, преди качването', t[0].indexOf(': 16.01 (събота) е със смяна — махни смяната в графика и нанеси пак. Нищо не е записано.') > 0 && t[1] === RED && !db.docs.length && !Object.keys(db.files).length && JSON.stringify(db.letters) === was, t[0]);
    ok('формата остава', !!T.$('gr-doc-form'));
    db.locked[sid(1)] = { 6: 'Д5/З' }; T.form(1, 'bolnichen', 5, 7);
    ok('заключен код 🔒 — отказ', /🔒 на 06\.01/.test((await T.go(T.$('gr-doc-apply')))[0]) && JSON.stringify(db.letters) === was);
  }
  {
    const db = DB(), T = await open('manager', db);
    T.form(1, 'bolnichen', 5, 7); db.fail.rows = true; const t = await T.go(T.$('gr-doc-apply'));
    ok('записът в графика пада: червено, „графикът НЕ е променен — опитай пак“', t[1] === RED && /качен, графикът НЕ е променен — опитай пак/.test(t[0]) && /❌ документът е качен, графикът НЕ е променен — опитай пак/.test(T.state()), JSON.stringify([t, T.state()]));
    ok('маркерът е червен; никъде няма „успешно“', T.q('.gr-doc-state').style.color === 'rgb(220, 38, 38)' && T.h.toasts.every(x => x[1] === RED && !/✅/.test(x[0])) && !/✔ нанес|✅/.test(T.state()), JSON.stringify(T.h.toasts));
    ok('не изглежда нанесен; отказът е в одита', db.docs.length === 1 && !db.docs[0].apply_state && !days(db, 1, 'Б') && ev(db, 'grafik_doc_apply', false) === 1);
    db.fail.rows = false; await T.go(T.q('.gr-doc-do'));
    ok('„Нанеси“ пак — минава, червеното го няма', days(db, 1, 'Б') === '5,6,7' && db.docs[0].apply_state === 'applied' && !T.state());
  }
  {
    const db = DB(), T = await open('manager', db);
    T.form(1, 'bolnichen', 5, 7); T.S.onPut = () => { db.letters[sid(1)][5] = 'ЛД'; };
    const t = await T.go(T.$('gr-doc-apply'));
    ok('графикът е сменен, докато се качва: отказ, без ред и без файл', /сменен междувременно/.test(t[0]) && !db.docs.length && !Object.keys(db.files).length && !days(db, 1, 'Б') && !T.q('.gr-doc-pend'), t[0]);
  }

  section('Подаден месец: предложение');
  const db = DB('submitted'), snap = JSON.stringify(db.snapshot), let0 = JSON.stringify(db.letters);
  {
    const T = await open('manager', db);
    T.form(1, 'bolnichen', 5, 11);
    ok('бутонът казва „Предложи на ТРЗ“', /^Предложи на ТРЗ: Б на/.test(T.$('gr-doc-apply').textContent), T.$('gr-doc-apply').textContent);
    await T.go(T.$('gr-doc-apply'));
    ok('нищо в работния и официалния', db.docs[0].apply_state === 'pending_trz' && !db.fixes.length && !db.saves && JSON.stringify(db.letters) === let0 && JSON.stringify(db.snapshot) === snap);
    ok('обектът вижда „чака ТРЗ“, без „Приеми“ и без филтъра', /⏳ чака ТРЗ/.test(T.state()) && !btn(T, /Приеми|Откажи/).length && !T.q('[data-f="prop"]') && ev(db, 'grafik_doc_propose') === 1);
    const r = await T.w.grApi('doc_review', { document_id: db.docs[0].id, decision: 'reject', reason: 'x' });
    ok('обектът не може да реши и направо', r.status === 403 && db.docs[0].apply_state === 'pending_trz');
  }
  {
    const T = await open('trz', db); realClick(T.w, T.q('[data-f="prop"]'));
    ok('ТРЗ: „Предложения (1)“; „Приеми“ се вижда, но е неактивен, с обяснение', /\(1\)/.test(T.q('[data-f="prop"]').textContent) && btn(T, /Приеми/).length === 1 && btn(T, /Приеми/)[0].disabled && T.q('.gr-doc-wait').textContent === 'Приеми — след одобрението на регионалния');
    const r = await T.w.grApi('doc_review', { document_id: db.docs[0].id, decision: 'accept', key: '' });
    ok('и сървърът отказва преди регионалния', r.status === 409 && r.data.reason === 'fix_status' && !db.fixes.length);
  }
  {
    const T = await open('regional', db);
    ok('регионалният вижда статуса, не приема', /чака ТРЗ/.test(T.state()) && !btn(T, /Приеми|Откажи/).length && !T.$('gr-doc-new'));
  }
  db.status = 'approved_regional';
  for (const who of ['manager', 'regional']) {
    const T = await open(who, db), r = await T.w.grApi('doc_review', { document_id: db.docs[0].id, decision: 'accept', key: '' });
    ok(who + ': и след регионалния — без <button> „Приеми“ / „Откажи“; сървърът отказва', /чака ТРЗ/.test(T.state()) && !btn(T, /Приеми|Откажи/).length && r.status === 403 && !db.fixes.length, btn(T, /./).map(b => b.textContent).join());
  }
  {
    const T = await open('trz', db);
    db.fail.fixes = true; const t = await T.go(T.q('.gr-doc-accept'));
    ok('поправките падат: червено, предложението пак чака', t[1] === RED && db.docs[0].apply_state === 'pending_trz' && !db.docs[0].reviewed_by && !db.fixes.length && /чака ТРЗ/.test(T.state()), JSON.stringify([t, db.docs[0]]));
    db.fail.fixes = false; await T.go(T.q('.gr-doc-accept'));
    ok('„Приеми“ → поправки точно за работните дни, с кода отпреди', fixes(db) === '11:11:Б,11:5:Б,11:6:Б,11:7:Б,11:8:Б' && db.fixes.every(f => f.prev_code && f.prev_code !== 'Б' && !/болнич|документ|\d/i.test(f.reason)), fixes(db));
    ok('същият механизъм: масова поправка в одита; „прието“', ev(db, 'grafik_official_fixes_bulk') === 1 && ev(db, 'grafik_doc_accept') >= 1 && /✔ прието от ТРЗ/.test(T.state()) && !/не съвпада/.test(T.state()), T.state());
    ok('работният и снимката — непипнати', JSON.stringify(db.letters) === let0 && JSON.stringify(db.snapshot) === snap);
  }
  {
    const T = await open('manager', db); T.w.grSetView('grid'); await ticks(5);
    ok('в работния: лентата „Приложи в работния“', !!T.$('gr-trzabs') && /05–08, 11\.01|5–8, 11\.01/.test(T.$('gr-trzabs').textContent), T.$('gr-trzabs') && T.$('gr-trzabs').textContent);
  }

  {
    db.fixes = []; const T = await open('manager', db);
    ok('приет документ с махнати поправки: не е „прието“, предлага се пак', !/прието/.test(T.state()) && /не съвпада/.test(T.state()) && !!T.q('.gr-doc-do'), T.state());
    await T.go(T.q('.gr-doc-do')); ok('…и минава', db.docs[0].apply_state === 'pending_trz', JSON.stringify(T.h.toasts));
  }

  section('Подаден: отказ, ден в повече, двата договора, „Промени“');
  {
    const db = DB('approved'), M = await open('manager', db);
    M.form(2, 'bolnichen', 5, 7); M.free(M.q('.gr-doc-free'), '=Д5/З'); await M.go(M.$('gr-doc-apply'));
    const T = await open('trz', db);
    ok('ТРЗ вижда освободения ден и кода', /08\.01 → Д5\/З/.test(T.state()), T.state());
    realClick(T.w, T.q('.gr-doc-reject')); const t = await T.go(T.q('.gr-doc-reject-go'));
    ok('отказ без причина — не минава', /причина/.test(t[0]) && db.docs[0].apply_state === 'pending_trz' && !T.acts('doc_review').length);
    const r = await T.w.grApi('doc_review', { document_id: db.docs[0].id, decision: 'reject', reason: '  ' });
    ok('…и на сървъра', r.status === 400 && r.data.reason === 'reason');
    const inp = T.q('.gr-doc-reason'); inp.value = 'Грешен месец'; fire(T.w, inp, 'input'); await T.go(T.q('.gr-doc-reject-go'));
    const M2 = await open('manager', db);
    ok('обектът вижда причината; документът остава прикачен; официалният е същият', /отказано от ТРЗ: Грешен месец/.test(M2.state()) && db.docs.length === 1 && Object.keys(db.files).length === 1 && !db.fixes.length && /Виж/.test(M2.panel().textContent) && ev(db, 'grafik_doc_reject') === 1 && !M2.q('.gr-doc-do'), M2.state());
    db.sent = new Date(Date.now() + 60000).toISOString(); const M3 = await open('manager', db);
    M3.free(M3.q('.gr-doc-state .gr-doc-free'), '=Д5/З'); await M3.go(M3.q('.gr-doc-do'));
    ok('след ново подаване отказаният документ се предлага пак', db.docs[0].apply_state === 'pending_trz' && !db.docs[0].reject_reason && /чака ТРЗ/.test(M3.state()), JSON.stringify([db.docs[0], M3.h.toasts]));
    db.reopened = { at: 'x' }; const T4 = await open('trz', db);
    ok('върнат месец: ТРЗ не вижда предложение за решаване', /върнат в чернова/.test(T4.state()) && !T4.q('.gr-doc-accept') && /\(0\)/.test(T4.q('[data-f="prop"]').textContent), T4.state());
  }
  {
    const db = DB('approved'), M = await open('manager', db);
    M.form(5, 'bolnichen', 5, 6); await M.go(M.$('gr-doc-apply'));
    const T = await open('admin', db); await T.go(T.q('.gr-doc-accept'));
    ok('човек с два договора — поправка и на двата', fixes(db) === '15:5:Б,15:6:Б,16:5:Б,16:6:Б', fixes(db));
  }
  {
    const db = DB('approved'); db.changes = [{ id: 'c1', staff_id: sid(1), day: 5, actual: 'Б', planned_letter: 'П' }];
    const M = await open('manager', db); M.form(1, 'bolnichen', 5, 5);
    ok('ден, който вече е „Б“ в „✎ Промени“ — съвпада', !!M.$('gr-doc-save'));
  }
  {
    const db = DB('approved'), M = await open('manager', db);
    M.form(1, 'bolnichen', 5, 7); await M.go(M.$('gr-doc-apply'));
    const T = await open('trz', db); db.fixes.push({ id: 'z', month_id: 'm-1', staff_id: sid(1), day: 6, code: 'О', prev_code: 'Д1/З', reason: 'друго' });
    const t = await T.go(T.q('.gr-doc-accept'));
    ok('официалният е друг от показания: нито един ден не се записва', /сменен междувременно/.test(t[0]) && db.fixes.length === 1 && db.docs[0].apply_state === 'pending_trz', t[0]);
  }

  section('Върнат в чернова; телефон; admin, регионален на друг обект');
  {
    const db = DB('submitted'), M = await open('manager', db);
    M.form(1, 'bolnichen', 5, 7); await M.go(M.$('gr-doc-apply'));
    db.status = 'draft'; const T = await open('manager', db, { phone: true });
    ok('предложението остава; „Нанеси“ — и от телефон', db.docs[0].apply_state === 'pending_trz' && T.q('.gr-doc-do').textContent === 'Нанеси Б на 05–07.01');
    await T.go(T.q('.gr-doc-do'));
    ok('нанесено в черновата', days(db, 1, 'Б') === '5,6,7' && db.docs[0].apply_state === 'applied');
    T.w.grSetView('grid'); await ticks(5);
    ok('таблицата на телефона е само преглед', !!T.$('gr-mob') && !T.$('gr-grid'));
  }
  {
    const db = DB(), T = await open('admregfar', db);
    T.form(1, 'bolnichen', 5, 7);
    ok('admin, регионален на друг обект: „Нанеси“ в чужда чернова', !!T.$('gr-doc-apply') && !T.$('gr-doc-ro'));
    await T.go(T.$('gr-doc-apply'));
    ok('…нанася наистина', days(db, 1, 'Б') === '5,6,7' && db.docs[0].apply_state === 'applied', JSON.stringify(T.h.toasts));
  }
  {
    const db = DB('submitted'), T = await open('admregfar', db);
    T.form(1, 'bolnichen', 5, 7); await T.go(T.$('gr-doc-apply'));
    ok('…предлага; „Приеми“ е неактивен преди регионалния', db.docs[0].apply_state === 'pending_trz' && btn(T, /Приеми/).length === 1 && btn(T, /Приеми/)[0].disabled);
    db.status = 'approved_regional'; const A = await open('admregfar', db);
    ok('…след регионалния „Приеми“ е активен', btn(A, /Приеми/).length === 1 && !btn(A, /Приеми/)[0].disabled);
    await A.go(btn(A, /Приеми/)[0]);
    ok('…приема', db.docs[0].apply_state === 'accepted' && fixes(db) === '11:5:Б,11:6:Б,11:7:Б', JSON.stringify(A.h.toasts));
    A.form(2, 'bolnichen', 5, 9 - 2); await A.go(A.$('gr-doc-keep')); A.free(A.q('.gr-doc-state .gr-doc-free'), '='); await A.go(A.q('.gr-doc-do'));
    realClick(A.w, btn(A, /Откажи/)[0]); const inp = A.q('.gr-doc-reason'); inp.value = 'Не'; fire(A.w, inp, 'input'); await A.go(A.q('.gr-doc-reject-go'));
    ok('…отказва', db.docs[1].apply_state === 'rejected' && db.docs[1].reject_reason === 'Не', JSON.stringify([db.docs[1], A.h.toasts]));
    const n = db.docs.length; await A.go(A.q('.gr-doc-del'));
    ok('…трие', db.docs.length === n - 1, JSON.stringify(A.h.toasts));
  }

  /* Решение на Тенчо 25.12.2026: за документите няма отделно правило — клетка със смяна в събота, неделя или на празник получава от документа
     точно това, което получава от ръчното въвеждане на същия код. Чернова: редакцията в мрежата; подаден: ръчната поправка на ТРЗ. */
  section('Почивен / празничен ден със смяна: документът = ръчното въвеждане');
  {
    const L = () => Object.assign(LET(), { [sid(1)]: fill({ 1: 'ЛД', 16: 'ЛД', 17: 'ЛД' }) }), at = db => db.letters[sid(1)].slice();
    /* В събота и неделя двигателят не слага смяна в официалния — слага я ТРЗ; тук е в подадената снимка. */
    const official = day => { const db = DB('approved', L()), c = db.snapshot.rows.find(x => x.staff_id === sid(1)).codes; raw[day] = c[day - 1]; c[day - 1] = c[12]; return db; }, raw = {};
    const name = { 1: 'петък, празник', 13: 'сряда', 16: 'събота', 17: 'неделя' };
    for (const [type, letter, code] of [['bolnichen', 'Б', 'Б'], ['otpusk', 'О', 'О'], ['drugo', 'НО', 'Н']]) for (const day of [1, 13, 16, 17]) {
      const a = DB(null, L()), M = await open('manager', a), was = at(a)[day - 1], may = letter === 'Б' || day === 13;
      M.w.grSetView('grid'); await ticks(5);
      M.w.grSel = { r: M.w.grVisible.findIndex(s => s.id === sid(1)), d: day - 1 }; M.w.grEdit = letter; const n0 = M.h.toasts.length;
      M.w.grCommitEdit(); await M.w.grFlush(); await ticks(5);
      const b = DB(null, L()), D = await open('manager', b);
      D.form(1, type, day, day); const t = await D.go(D.$('gr-doc-apply')), mt = (M.h.toasts[n0] || [''])[0];
      ok('чернова, ' + letter + ', ' + name[day] + ': ' + (may ? 'и двата пътя го пишат' : 'и двата пътя отказват, смяната остава'),
        JSON.stringify(at(a)) === JSON.stringify(at(b)) && at(b)[day - 1] === (may ? letter : was) && (may || (/почивен или празничен ден/.test(mt) && t[0].indexOf('0'.repeat(day < 10 ? 1 : 0) + day + '.01 (' + (day === 1 ? 'празник' : name[day]) + ') е със смяна — махни смяната в графика и нанеси пак.') > 0 && !b.docs.length)), JSON.stringify([at(a)[day - 1], at(b)[day - 1], mt, t]));
      if (!may) {
        const l = at(a); l[day - 1] = letter; const s = await M.w.grApi('save_rows', { store: STORE, month: YM, rows: [{ staff_id: sid(1), letters: l }] });
        ok('…и сървърът отказва ръчния запис със същата причина', s.status === 400 && s.data.reason === 'rest_absence' && D.acts('doc_upload_url').length === 1 && !D.acts('doc_register').length, JSON.stringify(s));
      }
      const c = official(day), Z = await open('trz', c), h = await Z.w.grApi('fix_set', { store: STORE, month: YM, staff_id: sid(1), day, code, reason: 'ръчно' });
      const e = official(day), O = await open('manager', e);
      O.form(1, type, day, day); await O.go(O.$('gr-doc-apply')); const Y = await open('trz', e); if (Y.q('.gr-doc-accept')) await Y.go(Y.q('.gr-doc-accept'));
      const v = db => db.fixes.map(f => [f.staff_id, f.day, f.code, f.prev_code].join()).join('|');
      ok('одобрен, ' + code + ', ' + name[day] + ': приетият документ = ръчната поправка на ТРЗ', h.status === 200 && c.fixes.length === 1 && v(c) === v(e), JSON.stringify([h.data, v(c), v(e), Y.h.toasts]));
    }
    ok('в официалния събота и неделя са почивка, празникът със смяна е работен', raw[1] !== '' && raw[16] === '' && raw[17] === '' && raw[13] !== '', JSON.stringify(raw));
    const q = DB('approved', L()), Q = await open('manager', q); Q.form(1, 'bolnichen', 16, 17);
    ok('…и документът не предлага нищо за тях', !Q.$('gr-doc-apply') && !!Q.$('gr-doc-save'));
    const w = DB(null, L()), W = await open('manager', w), w0 = JSON.stringify(w.letters); W.form(1, 'otpusk', 13, 18); const wt = await W.go(W.$('gr-doc-apply'));
    ok('отпуск през два почивни дни със смяна: спира целият период, казва и двата', wt[0].indexOf(': 16.01 (събота), 17.01 (неделя) са със смяна — махни смените в графика и нанеси пак.') > 0 && JSON.stringify(w.letters) === w0 && !w.docs.length, wt[0]);
    w.letters[sid(1)][15] = ''; w.letters[sid(1)][16] = ''; const W2 = await open('manager', w); W2.form(1, 'otpusk', 13, 18); await W2.go(W2.$('gr-doc-apply'));
    ok('…след махането минава: О на работните дни, почивката остава', days(w, 1, 'О') === '13,14,15,18' && w.letters[sid(1)][15] === '', days(w, 1, 'О'));
    const db = DB(null, L()), T = await open('manager', db); T.form(1, 'bolnichen', 16, 16);
    ok('Б в почивен ден: сивият ред на ръчното въвеждане го има и тук', T.q('#gr-doc-form .gr-rest-doc') && T.q('#gr-doc-form .gr-rest-doc').textContent === T.w.GR_REST_DOC_TXT);
    T.form(1, 'bolnichen', 13, 13); ok('…в работен ден — няма го', !T.q('#gr-doc-form .gr-rest-doc'));
  }
  {
    /* Проверката в grafik-pin.test.js (т.11) не вижда събитията на документите — те минават през docEvt / docEntry / docById. */
    const src = fs.readFileSync(path.join(ROOT, 'supabase', 'functions', 'grafik-api', 'handler.ts'), 'utf8'), T = await open('admin', DB());
    const evs = Array.from(new Set(src.match(/"grafik_doc_[a-z_]+"/g).map(x => x.slice(1, -1)))), miss = evs.filter(e => !T.w.GR_AUDIT_LABEL[e]);
    ok('всяко събитие grafik_doc_* има етикет в „Кой отваря“ (' + evs.length + ')', evs.length === 10 && !miss.length, evs.join() + ' / ' + miss.join());
  }
  fs.rmSync(TMP, { recursive: true, force: true });
  report();
})().catch(e => { console.error(e); process.exit(1); });
