/* Работен график — „📎 Документи“: документ през два месеца, напр. 31.12 – 10.01 (решение на Тенчо 30.12.2026; сесия
   grafik-korekcia-bez-odobrenie). Записват се два документа — по един за месец, с копие на файла. doc_* минават през ИСТИНСКИЯ
   supabase/functions/grafik-api/handler.ts върху база в паметта с двата месеца (както tests/grafik-dokumenti-2.test.js).
   node tests/grafik-dokument-dva-meseca.test.js . */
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
  TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tmax-grafik-dokument-dva-meseca-'));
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
  seasons: [Object.assign({ vtr_id: VT, months: { 1: 'З1', 12: 'З1' }, labels: {} }, nul)] });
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

/* Два месеца: m — { '2026-12': db, '2027-01': db }; документите, файловете и одитът са общи. */
const DEC = '2026-12', JAN = '2027-01';
const decFill = () => Array.from({ length: 31 }, (_, i) => ([0, 6].indexOf(new Date(Date.UTC(2026, 11, i + 1)).getUTCDay()) < 0 && [24, 25, 28].indexOf(i + 1) < 0 ? 'П' : ''));
function TWO() {
  const jan = DB(), dec = DB(); dec.letters = Object.fromEntries(STAFF.map(s => [s.id, decFill()]));
  dec.docs = jan.docs; dec.files = jan.files; dec.audit = jan.audit; dec.fail = jan.fail;
  dec.file = st => { const c = E.computeMonth(SETUP, DEC, STAFF.map(s => ({ staff: s, letters: dec.letters[s.id], locked: {} })), null, {});
    dec.snapshot = { header: { season: 'З1' }, hours_fill: true, rows: c.rows.map(r => ({ staff_id: r.staff.id, full_name: r.staff.full_name, short_name: r.staff.short_name, hours_per_day: r.staff.hours_per_day, codes: r.codes, target: r.target, official: r.official, trz_rules: true, trz_days: true, regime_shifts: true })) }; dec.status = st; };
  return { [DEC]: dec, [JAN]: jan };
}
const row2 = (m, ym) => Object.assign(mrow(m[ym]), { id: 'm-' + ym, month: ym + '-01' });
const rows2 = (m, ym) => rowsOf(m[ym]).map(r => Object.assign(r, { month_id: 'm-' + ym }));
function repo2(m) {
  const byId = id => m[id.slice(2)], r = repoOf(m[JAN]);
  const jan = m[JAN], S = { listDocs: async (st, mo) => jan.docs.filter(d => d.store_name === st && d.month === mo) };
  return Object.assign(r, S, {
    getMonth: async (s, mo) => m[mo.slice(0, 7)] ? row2(m, mo.slice(0, 7)) : null, ensureMonth: async (s, mo) => row2(m, mo.slice(0, 7)),
    listRows: async id => rows2(m, id.slice(2)), listChanges: async id => byId(id).changes, listFixes: async ids => [].concat.apply([], ids.map(id => byId(id).fixes)),
    upsertRows: async list => { if (jan.fail.rows) throw new Error('базата: rows'); list.forEach(x => { const db = byId(x.month_id), L = x.letters.slice(); while (L.length < 31) L.push(''); db.letters[x.staff_id] = L; db.ver[x.staff_id] = x.updated_at; db.saves++; }); },
  });
}

async function open(who, m, opt) {
  const ym = (opt && opt.ym) || JAN, db = m[JAN];
  opt = opt || {};
  const user = USERS[who], S = { calls: [] };
  const h = boot({ modules: ['grafik-engine.js', 'kasa-docs.js', 'grafik.js'], user, data: {}, confirm: true, globals: { currentSession: 'x' } });
  h.w.matchMedia = q => ({ matches: !!opt.phone && /max-width: 767px/.test(q), addListener() {}, addEventListener() {} });
  h.w.localStorage.setItem('gr-official', '0');
  const session = await API.s.signSession({ uid: user.id, role: user.role, email: user.email });
  const iat = JSON.parse(Buffer.from(session.split('.')[0], 'base64url').toString()).iat, pin = (await API.p.signPinToken(user.id, iat, Math.floor(Date.now() / 1000))).token;
  const orig = h.w.fetch, reply = (st, b) => Promise.resolve({ ok: st === 200, status: st, json: () => Promise.resolve(JSON.parse(JSON.stringify(b))) });
  const filed = () => m[ym].status !== 'draft', fixer = who === 'trz' || who === 'admin';
  h.w.fetch = function (u, init) {
    u = String(u);
    if (u.indexOf('/object/upload/sign/grafik-docs/') >= 0) { db.files[u.split('/grafik-docs/')[1].split('?')[0]] = { size: init.body.size, mime: init.headers['Content-Type'] }; if (S.onPut) S.onPut(); return reply(200, {}); }
    if (u.indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const b = JSON.parse(init.body), a = b.action;
    S.calls.push(b);
    if (a === 'me') return reply(200, { ok: true, kind: user.is_regional ? 'regional' : who, can_admin: who === 'admin', name: user.display_name, email: user.email, unlocked: true, stores: [{ name: STORE, can_edit: who !== 'trz' && who !== 'admregfar', in_scope: true }] });
    if (a === 'overview') return reply(200, { ok: true, month: b.month + '-01', stores: [{ store: STORE, status: m[ym].status }] });
    if (a === 'load_month') return reply(200, { ok: true, store: b.store, month: b.month + '-01', can_edit: !filed() && who !== 'trz' && who !== 'admregfar', status: m[ym].status, state: 'x', staff: STAFF, setup: SETUP, prev_rows: [], prev_month: null, month_row: row2(m, ym),
      fixes: filed() ? m[ym].fixes : [], fix_names: {}, work_fixes: [], reopened: db.reopened || null, can_work_fix: filed() && who !== 'trz' && who !== 'admregfar', can_fix: fixer && (m[ym].status === 'approved' || m[ym].status === 'approved_regional'), rows: rows2(m, ym) });
    if (a === 'changes_list') return reply(200, { ok: true, rows: m[ym].changes, names: {}, trip_stores: [] });
    if (S.deny && S.deny[0] === a && S.deny[1] === b.month) { S.deny = null; return Promise.reject(new Error('мрежа')); }
    if (S.stop && S.stop[0] === a && S.stop[1] === b.month) { S.stop = null; return reply(400, { ok: false, reason: 'bad_file', message: 'Проба: отказ.' }); }
    if (/^doc_|^save_rows$|^fix_set$/.test(a)) return API.h.handleGrafik(new Request('http://x/', { method: 'POST', body: JSON.stringify(Object.assign({}, b, { session, pin_token: pin })) }), () => repo2(m));
    return reply(200, { ok: true, rows: [], names: {} });
  };
  h.toasts = []; const t0 = h.w.toast; h.w.toast = (m, c) => { h.toasts.push([m, c]); return t0(m, c); };
  h.doc.getElementById('mod-grafik').style.display = 'block';
  h.w.grStarted = true; h.w.grMonth = ym;
  await guard('loadGrafik()', () => h.w.loadGrafik()); await ticks(10);
  const $ = id => h.doc.getElementById(id), T = { h, w: h.w, d: h.doc, S, db, m, $ };
  T.wait = async f => { for (let i = 0; i < 100 && !f(); i++) { await ticks(3); await new Promise(r => setTimeout(r, 5)); } };
  T.panel = () => $('gr-docs');
  T.idle = () => !!T.panel() && !/Зареждане/.test(T.panel().textContent) && !Object.keys(h.w.grDocBusy).length;
  T.set = (id, v) => { const e = $('gr-doc-' + id); e.value = v; fire(h.w, e, 'change'); };
  T.form = (n, type, a, b, file) => {
    realClick(h.w, $('gr-doc-new')); T.set('staff', sid(n)); T.set('type', type); T.set('from', a); T.set('to', b);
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
const RED = '#dc2626', NY = ['2026-12-31', '2027-01-10'];
const docsTxt = db => db.docs.map(d => [d.month.slice(0, 7), d.date_from, d.date_to, d.apply_state || '-'].join(' ')).sort().join(' | ');
const ready = T => T.wait(() => T.$('gr-doc-oth') && !/сравнява се/.test(T.$('gr-doc-oth').textContent));

(async () => {
  await loadApi();

  section('Чернови: отпуск 31.12 – 10.01 от януари — веднъж, и в двата месеца');
  {
    const m = TWO(), T = await open('manager', m);
    T.form(1, 'otpusk', NY[0], NY[1]); await ready(T);
    ok('двата месеца са с отделно сравнение', /януари/i.test(T.$('gr-doc-cur').textContent) && /декември/i.test(T.$('gr-doc-oth').textContent) && /31\.12/.test(T.$('gr-doc-oth').textContent), T.$('gr-doc-oth').textContent);
    ok('бутонът казва какво ще стане и в двата', /04–08\.01/.test(T.$('gr-doc-apply').textContent) && /31\.12/.test(T.$('gr-doc-apply').textContent) && !T.$('gr-doc-apply').disabled, T.$('gr-doc-apply').textContent);
    const t = await T.go(T.$('gr-doc-apply'));
    ok('два реда, всеки в своя месец', docsTxt(T.db) === '2026-12 2026-12-31 2026-12-31 applied | 2027-01 2027-01-01 2027-01-10 applied', docsTxt(T.db));
    ok('файлът е качен два пъти, на различни места', Object.keys(T.db.files).length === 2 && new Set(T.db.docs.map(d => d.file_path)).size === 2);
    ok('„О“ е нанесен и в двата графика, почивните дни остават почивка', days(m[DEC], 1, 'О') === '31' && days(m[JAN], 1, 'О') === '4,5,6,7,8' && m[JAN].letters[sid(1)][8] === '', days(m[DEC], 1, 'О') + ' / ' + days(m[JAN], 1, 'О'));
    ok('зелено съобщение; формата е затворена; без маркер „не е записан“', t[1] !== RED && !T.$('gr-doc-form') && !T.q('.gr-doc-pend'), JSON.stringify(T.h.toasts));
    ok('редът показва целия период', /31\.12\.2026 – 10\.01\.2027/.test(T.q('.gr-doc-span').textContent), T.panel().textContent);
    const D = await open('manager', m, { ym: DEC });
    ok('…и в декември', !!D.q('.gr-doc-span') && /31\.12\.2026 – 10\.01\.2027/.test(D.q('.gr-doc-span').textContent), D.panel().textContent);
  }

  section('От декември; декември е подаден → предложение до ТРЗ, януари се нанася');
  {
    const m = TWO(); m[DEC].file('approved');
    const T = await open('manager', m, { ym: DEC }), snap = JSON.stringify(m[DEC].snapshot);
    T.form(1, 'otpusk', NY[0], NY[1]); await ready(T);
    ok('казва, че частта в подадения месец отива до ТРЗ', /предложение до ТРЗ/.test(T.$('gr-doc-cur').textContent) && !/ТРЗ/.test(T.$('gr-doc-oth').textContent), T.$('gr-doc-cur').textContent);
    await T.go(T.$('gr-doc-apply'));
    ok('декември чака ТРЗ, януари е нанесен', docsTxt(T.db) === '2026-12 2026-12-31 2026-12-31 pending_trz | 2027-01 2027-01-01 2027-01-10 applied', docsTxt(T.db));
    ok('официалният за декември не е пипнат', JSON.stringify(m[DEC].snapshot) === snap && !m[DEC].fixes.length && days(m[DEC], 1, 'О') === '');
  }

  section('Без промяна в графика');
  {
    const m = TWO(), T = await open('manager', m);
    T.form(1, 'otpusk', NY[0], NY[1]); await ready(T); await T.go(T.$('gr-doc-keep'));
    ok('двата документа са качени, графиците са същите', T.db.docs.length === 2 && !m[DEC].saves && !m[JAN].saves && T.db.docs.every(d => /31\.12|04–08\.01/.test(d.mismatch_note)), JSON.stringify(T.db.docs.map(d => d.mismatch_note)));
  }

  section('Половината падна — казва се кой месец липсва и се довършва без повторение');
  {
    const m = TWO(), T = await open('manager', m);
    T.form(1, 'otpusk', NY[0], NY[1]); await ready(T);
    T.S.stop = ['doc_register', JAN]; const n = T.h.toasts.length; realClick(T.w, T.$('gr-doc-apply'));
    await T.wait(() => T.h.toasts.length > n && T.idle());
    ok('декември е записан, януари — не; формата остава', docsTxt(T.db) === '2026-12 2026-12-31 2026-12-31 applied' && !!T.$('gr-doc-form') && /записан — остава/.test(T.$('gr-doc-oth').textContent) && T.h.toasts.some(x => x[1] === RED), docsTxt(T.db) + JSON.stringify(T.h.toasts));
    ok('датите и човекът са заключени, докато не се довърши', T.$('gr-doc-to').disabled && T.$('gr-doc-staff').disabled);
    await T.go(T.$('gr-doc-apply'));
    ok('довършен: по един ред за месец', docsTxt(T.db) === '2026-12 2026-12-31 2026-12-31 applied | 2027-01 2027-01-01 2027-01-10 applied', docsTxt(T.db));
  }
  {
    const m = TWO(), T = await open('manager', m);
    T.form(1, 'otpusk', NY[0], NY[1]); await ready(T);
    T.S.stop = ['doc_upload_url', JAN]; const t = await T.go(T.$('gr-doc-apply'));
    ok('отказ за единия месец преди качването → нищо не е записано никъде', t[1] === RED && /Нищо не е записано/.test(t[0]) && !T.db.docs.length && !Object.keys(T.db.files).length && !m[DEC].saves, t[0]);
  }
  {
    const m = TWO(), T = await open('manager', m);
    T.form(1, 'otpusk', NY[0], NY[1]); await ready(T);
    T.S.deny = ['doc_register', DEC]; const n = T.h.toasts.length; realClick(T.w, T.$('gr-doc-apply'));
    await T.wait(() => T.h.toasts.length > n && T.idle()); await ticks(5);
    ok('паднала връзка за другия месец: последното съобщение е червено и назовава месеца', /декември/i.test(T.h.toasts[T.h.toasts.length - 1][0]) && T.h.toasts[T.h.toasts.length - 1][1] === RED, JSON.stringify(T.h.toasts));
    const D = await open('manager', m, { ym: DEC });
    D.w.sessionStorage.setItem('grDocPending', T.w.sessionStorage.getItem('grDocPending')); D.w.grDocsShow();
    ok('…в декември чака „🔁 Запиши пак“', !!D.q('.gr-doc-retry'));
    await D.go(D.q('.gr-doc-retry'));
    ok('…и след него са двата', T.db.docs.length === 2, docsTxt(T.db));
  }

  section('Граници');
  {
    const m = TWO(), T = await open('manager', m);
    T.form(1, 'otpusk', '2027-01-05', '2027-01-08'); await ticks(10);
    ok('в един месец — както досега, без въпрос за другия', !T.$('gr-doc-two') && !T.acts('doc_plan').length && !!T.$('gr-doc-apply'));
    T.form(1, 'otpusk', '2026-12-31', '2027-02-02');
    ok('три месеца — не', !!T.$('gr-doc-miss') && /два съседни месеца/.test(T.$('gr-doc-miss').textContent));
    T.form(1, 'otpusk', '2026-12-28', '2026-12-31');
    ok('изцяло в друг месец — не', !!T.$('gr-doc-miss'));
    T.form(1, 'otpusk', NY[1], NY[0]);
    ok('„от“ след „до“ — не', /„От“ е след „до“/.test(T.$('gr-doc-miss').textContent));
    T.S.stop = ['doc_plan', DEC]; T.form(1, 'otpusk', NY[0], NY[1]); await ready(T);
    ok('сравнението падне ли — не се качва наполовина, има „Опитай пак“', /не се зареди/.test(T.$('gr-doc-oth').textContent) && T.$('gr-doc-keep').disabled && !!T.$('gr-doc-oth-again'), T.$('gr-doc-oth').textContent);
    realClick(T.w, T.$('gr-doc-oth-again')); await ready(T); await T.wait(() => !T.$('gr-doc-keep').disabled);
    ok('…и след него може', !T.$('gr-doc-keep').disabled);
  }
  fs.rmSync(TMP, { recursive: true, force: true });
  report();
})().catch(e => { console.error(e); process.exit(1); });
