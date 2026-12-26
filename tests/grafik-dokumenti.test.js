/* Работен график — „📎 Документи“ към отсъствия, етап 1 (25.12.2026, сесия grafik-dokumenti-1).
   Действията doc_* тук минават през ИСТИНСКИЯ supabase/functions/grafik-api/handler.ts (типовете се махат с
   node:module.stripTypeScriptTypes) върху база в паметта — правата не са преписани в мока. load_month / changes_list са
   подадени наготово. Истинското хранилище и базата не се пипат (repo.ts — само на живо). Още права: handler.test.ts.
   node tests/grafik-dokumenti.test.js .
   МУТАЦИИ (25.12.2026) — 14 от 14 убити: admin-регионалният губи „Изтрий“ (на екрана / на сървъра / само в чужд обект); doc_url дава линк на регионален на чужд обект (2 варианта); без маркера „без документ“;
   паднал doc_register показва „има документ“; маркерът се губи; регионалният качва и трие; уикендът къса периода; без „Промени“;
   без поправките на ТРЗ; панелът липсва на телефон; отваряне без одит. Оцелели: няма. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), url = require('url'), nodeModule = require('module');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, fire, realClick, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));
const SETUP = Object.assign({}, F.setup, { season: 'З1', day_codes: [], extra_days: [], missing: [], sectors: [] });
const YM = '2027-02', DAYS = 28, STORE = 'Враца', OTHER = 'Шумен';           // 01.02.2027 е понеделник
const sid = n => '00000000-0000-4000-8000-0000000000' + (10 + n);
const person = (n, o) => Object.assign({ id: sid(n), store_name: STORE, short_name: 'С' + n, full_name: 'Служител ' + n, contract_title: 'Продавач', sector_id: null, sort_order: n, hours_per_day: 8,
  hired_on: null, left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false }, o || {});
const fill = o => Array.from({ length: DAYS }, (_, i) => (o && o[i + 1] !== undefined ? o[i + 1] : i % 7 < 5 ? 'П' : ''));
const on = (a, b, L) => { const o = {}; for (let d = a; d <= b; d++) o[d] = L; return o; };
const PAIR = '00000000-0000-4000-8000-0000000000aa';
const STAFF = [person(1), person(2), person(3), person(4), person(5, { hours_per_day: 4, pair_id: PAIR, pair_part: 1 }), person(6, { hours_per_day: 4, pair_id: PAIR, pair_part: 2, full_name: 'Служител 5' })];
const LET = {
  [sid(1)]: fill(on(2, 4, 'Б')),                                             // 3 дни Б
  [sid(2)]: fill(Object.assign(on(1, 14, 'О'), on(16, 16, 'НО'))),           // О с два уикенда + НО
  [sid(3)]: fill(Object.assign(on(8, 8, 'Б'), on(10, 10, 'Б'))),             // Б, работен, Б → два периода
  [sid(4)]: fill(),
  [sid(5)]: fill(on(22, 23, 'О')), [sid(6)]: fill(on(22, 23, 'О')),
};
const U = (id, email, role, store, reg, stores) => ({ id: '00000000-0000-4000-8000-00000000000' + id, email, display_name: 'Човек ' + id, role, store_name: store, is_regional: !!reg, assigned_stores: stores || null, active: true });
const USERS = {
  manager: U(1, 'm@temax.bg', 'manager', STORE), regional: U(2, 'r@temax.bg', 'accounting', 'Централен офис', true, [STORE]),
  foreign: U(3, 'f@temax.bg', 'accounting', 'Централен офис', true, [OTHER]), trz: U(4, 't@temax.bg', 'trz', 'Централен офис'), admin: U(5, 'a@temax.bg', 'admin', 'Централен офис'),
  admreg: U(6, 'ar@temax.bg', 'admin', 'Централен офис', true, [STORE]), admregfar: U(7, 'af@temax.bg', 'admin', 'Централен офис', true, [OTHER]),   // admin и регионален: на обекта / на друг
};

/* Истинският handler.ts → временна папка с .mjs. */
let API = null, TMP = null;
async function loadApi() {
  process.env.PORTAL_SESSION_SECRET = 'test-secret-' + 'x'.repeat(48);
  globalThis.Deno = { env: { get: k => process.env[k] } };
  TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tmax-grafik-dokumenti-'));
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
}
/* SETUP → суровите таблици на grafik-api (resolveSetup ги сглобява обратно). */
const VT = SETUP.vtr_id, nul = { valid_from: null, valid_to: null };
const RAW = () => ({ storeCompany: [Object.assign({ company_id: 'c' }, nul)], companies: [{ id: 'c', name: 'Т' }], terms: [Object.assign({ company_id: 'c', vtr_id: VT }, nul)],
  codes: SETUP.codes.map(c => Object.assign({ vtr_id: VT }, nul, c)), letterMap: SETUP.letter_map.map(l => Object.assign({ vtr_id: VT }, nul, l)), hoursCodes: [], extraDays: [], regimes: [],
  seasons: [Object.assign({ vtr_id: VT, months: { 1: 'З1', 2: 'З1' }, labels: {} }, nul)] });
const DB = () => ({ docs: [], files: {}, audit: [], n: 0 });
function repoOf(db) {
  return {
    /* Етап 2: сравнението с графика — черновата с LET (или opt.letters), без „Промени“ и поправки. */
    getMonth: async (st, m) => ({ id: 'm-1', store_name: st, month: m, status: 'draft', submitted_at: null, snapshot: null }), setupRaw: async () => RAW(), listStaff: async () => STAFF,
    listRows: async () => Object.keys(db.letters || LET).map(id => ({ staff_id: id, letters: (db.letters || LET)[id], locked: {} })),
    getUser: async id => Object.values(USERS).find(u => u.id === id) || null,
    listAccess: async () => Object.keys(USERS).map(k => ({ id: k, list: k === 'trz' ? 'trz' : 'edit', email: USERS[k].email, note: null })),
    storeNames: async () => [STORE, OTHER], storeId: async n => (n === STORE ? '5a000000-0000-4000-8000-000000000001' : '5a000000-0000-4000-8000-000000000002'),
    getStaff: async ids => STAFF.filter(s => ids.indexOf(s.id) >= 0),
    listDocs: async (st, m) => db.docs.filter(d => d.store_name === st && d.month === m), getDoc: async id => db.docs.find(d => d.id === id) || null,
    insertDoc: async f => { const d = Object.assign({ id: '00000000-0000-4000-8000-0000000001' + (10 + db.n++), uploaded_at: '2027-02-05T08:00:00Z' }, f); db.docs.push(d); return d; },
    deleteDoc: async id => { const n = db.docs.length; db.docs = db.docs.filter(d => d.id !== id); return db.docs.length < n; },
    docSignUpload: async p => 'https://sb.test/storage/v1/object/upload/sign/grafik-docs/' + p + '?token=t', docSignUrl: async p => 'https://sb.test/sign/' + p,
    docInfo: async p => db.files[p] || null, docRemove: async p => { delete db.files[p]; }, gAudit: async e => { db.audit.push(e); },
  };
}

async function open(who, opt) {
  opt = opt || {};
  const db = opt.db || DB(); if (opt.letters) db.letters = opt.letters; const user = USERS[who], S = { calls: [], puts: [], db }, filed = !!opt.snapshot, let_ = opt.letters || LET;
  const store = who === 'foreign' ? OTHER : STORE;
  const h = boot({ modules: ['grafik-engine.js', 'kasa-docs.js', 'grafik.js'], user, data: {}, confirm: opt.confirm !== false, globals: { currentSession: 'x' } });
  h.w.matchMedia = q => ({ matches: !!opt.phone && /max-width: 767px/.test(q), addListener() {}, addEventListener() {} });
  h.w.localStorage.setItem('gr-official', '0');
  h.opened = [];
  h.w.open = u => { const w = { closed: false, location: { href: u }, close() { this.closed = true; } }; h.opened.push(w); return w; };
  const session = await API.s.signSession({ uid: user.id, role: user.role, email: user.email });
  const iat = JSON.parse(Buffer.from(session.split('.')[0], 'base64url').toString()).iat, pin = (await API.p.signPinToken(user.id, iat, Math.floor(Date.now() / 1000))).token;
  const orig = h.w.fetch, reply = (st, b) => Promise.resolve({ ok: st === 200, status: st, json: () => Promise.resolve(JSON.parse(JSON.stringify(b))) });
  h.w.fetch = function (u, init) {
    u = String(u);
    if (u.indexOf('/object/upload/sign/grafik-docs/') >= 0) {
      S.puts.push(init);
      if (S.putFail) return reply(500, {});
      db.files[u.split('/grafik-docs/')[1].split('?')[0]] = { size: init.body.size, mime: init.headers['Content-Type'] };
      return reply(200, {});
    }
    if (u.indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const b = JSON.parse(init.body), a = b.action;
    S.calls.push(b);
    if (a === 'me') return reply(200, { ok: true, kind: user.is_regional ? 'regional' : who, can_admin: who === 'admin', name: user.display_name, email: user.email, unlocked: true, stores: [{ name: store, can_edit: who !== 'trz' && who !== 'admregfar', in_scope: true }] });
    if (a === 'overview') return reply(200, { ok: true, month: b.month + '-01', stores: [{ store, status: 'approved' }] });
    if (a === 'load_month') return reply(200, { ok: true, store: b.store, month: b.month + '-01', can_edit: !filed, status: filed ? 'approved' : 'draft', state: 'x', staff: opt.staff || STAFF, setup: SETUP, prev_rows: [], prev_month: null,
      month_row: { id: 'm-1', store_name: b.store, month: b.month + '-01', status: filed ? 'approved' : 'draft', snapshot: opt.snapshot || null }, fixes: opt.fixes || [], fix_names: {}, work_fixes: [],
      rows: Object.keys(let_).map(id => ({ staff_id: id, letters: let_[id], locked: {} })) });
    if (a === 'changes_list') return reply(200, { ok: true, rows: opt.changes || [], names: {}, trip_stores: [] });
    if (/^doc_/.test(a)) {
      if (S.failReg && a === 'doc_register') return reply(500, { ok: false, reason: 'internal', message: 'Вътрешна грешка.' });
      return API.h.handleGrafik(new Request('http://x/', { method: 'POST', body: JSON.stringify(Object.assign({}, b, { session, pin_token: pin })) }), () => repoOf(db));
    }
    return reply(200, { ok: true, rows: [], names: {} });
  };
  h.toasts = []; const t0 = h.w.toast; h.w.toast = (m, c) => { h.toasts.push([m, c]); return t0(m, c); };
  h.doc.getElementById('mod-grafik').style.display = 'block';
  h.w.grStarted = true; h.w.grMonth = YM;
  await guard('loadGrafik()', () => h.w.loadGrafik()); await ticks(10);
  const T = { h, w: h.w, d: h.doc, S, db };
  T.wait = async f => { for (let i = 0; i < 100 && !f(); i++) { await ticks(3); await new Promise(r => setTimeout(r, 5)); } };
  T.acts = a => S.calls.filter(c => c.action === a);
  T.tab = () => h.doc.getElementById('gr-docs-tab');
  T.rows = () => Array.from(h.doc.querySelectorAll('.gr-doc-row'));
  T.row = k => T.rows().find(r => r.getAttribute('data-key') === k);
  T.st = k => T.row(k).querySelector('.gr-doc-st').textContent;
  T.btn = (el, txt) => Array.from(el.querySelectorAll('button')).filter(b => b.textContent.trim() === txt);
  T.panel = () => h.doc.getElementById('gr-docs');
  T.loaded = () => !!T.panel() && !/Зареждане/.test(T.panel().textContent);
  T.docs = async () => { if (h.w.grView !== 'grid') { h.w.grView = 'grid'; await h.w.grLoadMonth(); await ticks(10); } realClick(h.w, T.tab()); await T.wait(T.loaded); };
  T.pick = async (k, name, type, size) => {
    realClick(h.w, T.btn(T.row(k), 'Качи')[0]);               // етап 2: „Качи“ отваря формата с датите от отсъствието
    const inp = h.doc.getElementById('gr-doc-in'); T.accept = inp.getAttribute('accept');
    T.form = ['staff', 'type', 'from', 'to'].map(x => h.doc.getElementById('gr-doc-' + x).value).join();
    const f = new h.w.File(['x'], name, { type }); if (size) Object.defineProperty(f, 'size', { value: size });
    Object.defineProperty(inp, 'files', { value: [f], configurable: true });
    const n = h.toasts.length; fire(h.w, inp, 'change');
    const go = h.doc.getElementById('gr-doc-save'); T.cmp = h.doc.getElementById('gr-doc-cmp').textContent;
    if (go && !go.disabled) realClick(h.w, go);
    await T.wait(() => h.toasts.length > n && !Object.keys(h.w.grDocBusy).length && T.loaded());
  };
  return T;
}
const K1 = sid(1) + '|Б|2|4';
const people = (w, st) => { const m = w.grPeopleModel({ stores: [Object.assign({ store: STORE, company: 'Т', setup: SETUP }, st)] }, YM), c = n => w.GR_PEOPLE_HEAD.indexOf(n); return m.rows.map(r => [r[c('Б дни')], r[c('О дни')], r[c('НО дни')]].join('/')); };
/* Панелът: дни по вид за човек (двойката — еднаква на двата договора, затова се сравнява с всеки от тях). */
const panel = (w, staff) => staff.map(s => ['Б', 'О', 'Н'].map(v => w.grDocsAbs().filter(a => a.ids.indexOf(s.id) >= 0 && a.v === v).reduce((n, a) => n + a.days, 0)).join('/'));

(async () => {
  await loadApi();

  section('Отсъствията = отчета по хора');
  {
    const T = await open('manager'); await T.docs();
    const rep = people(T.w, { status: 'draft', filed: false, staff: STAFF, rows: Object.keys(LET).map(id => ({ staff_id: id, letters: LET[id], locked: {} })) });
    ok('чернова: дните Б / О / НО са същите за всеки ред', JSON.stringify(panel(T.w, STAFF)) === JSON.stringify(rep) && rep[0] === '3/0/0' && rep[1] === '0/10/1' && rep[2] === '2/0/0', JSON.stringify([panel(T.w, STAFF), rep]));
    ok('периодите: 3 дни Б — един; О през уикенд — един; Б, работен, Б — два; двата договора — един', T.rows().map(r => r.getAttribute('data-key').slice(37)).join() === 'Б|2|4,О|1|12,Н|16|16,Б|8|8,Б|10|10,О|22|23', T.rows().map(r => r.getAttribute('data-key').slice(37)).join());
    ok('редът: име, период, дни, вид, „⚠ без документ“', /Служител 1.*02–04\.02 · 3 дни.*Болничен.*⚠ без документ/.test(T.row(K1).textContent), T.row(K1).textContent);
    ok('маркерът „без документ“ е на всеки ред', T.rows().every(r => r.querySelector('.gr-doc-st').textContent === '⚠ без документ'));
  }
  {
    const E = require(path.join(ROOT, 'grafik-engine.js')), calc = E.computeMonth(SETUP, YM, STAFF.map(s => ({ staff: s, letters: LET[s.id], locked: {} })), null, {});
    const snapshot = { header: {}, hours_fill: true, rows: calc.rows.map(r => ({ staff_id: r.staff.id, full_name: r.staff.full_name, hours_per_day: r.staff.hours_per_day, codes: r.codes, target: r.target, official: r.official, trz_rules: true, trz_days: true, regime_shifts: true })) };
    const changes = [{ id: 'c1', staff_id: sid(4), day: 9, actual: 'Б', planned_letter: 'П' }, { id: 'c2', staff_id: sid(1), day: 4, actual: 'П', planned_letter: 'Б' }], fixes = [{ id: 'f1', staff_id: sid(4), day: 17, code: 'О', prev_code: 'Д1/З' }];
    const T = await open('regional', { snapshot, changes, fixes }); await T.docs();
    const rep = people(T.w, { status: 'approved', filed: true, staff: STAFF, snapshot, changes, fixes });
    ok('подаден: и „Промени“, и поправките на ТРЗ — пак същите', JSON.stringify(panel(T.w, STAFF)) === JSON.stringify(rep) && rep[3] === '1/1/0' && rep[0] === '2/0/0', JSON.stringify([panel(T.w, STAFF), rep]));
  }

  section('Обектът качва, вижда, трие');
  const db = DB();
  {
    const T = await open('manager', { db }); await T.docs();
    await T.pick(K1, 'болничен.jpg', 'image/jpeg');
    ok('„Качи“ отваря формата с човека, вида и датите на отсъствието; accept — снимка и PDF', T.form === [sid(1), 'bolnichen', YM + '-02', YM + '-04'].join() && T.accept === 'image/*,application/pdf', T.form);
    ok('графикът съвпада — само се прикачва', /съвпада/.test(T.cmp) && !/⚠/.test(T.cmp), T.cmp);
    ok('doc_upload_url → PUT → doc_register', T.S.calls.map(c => c.action).filter(a => /^doc_(u|r)/.test(a)).join() === 'doc_upload_url,doc_register' && T.S.puts.length === 1 && !/apikey|authorization/i.test(JSON.stringify(T.S.puts[0].headers)));
    ok('записан за човека, периода и вида', db.docs.length === 1 && [db.docs[0].staff_id, db.docs[0].date_from, db.docs[0].date_to, db.docs[0].doc_type, db.docs[0].month].join() === [sid(1), YM + '-02', YM + '-04', 'bolnichen', YM + '-01'].join(), JSON.stringify(db.docs));
    ok('„✔ има документ“ само на този ред', T.st(K1) === '✔ има документ' && T.rows().filter(r => /✔ има/.test(r.textContent)).length === 1);
    ok('Качи, Виж, Изтрий', T.btn(T.row(K1), 'Качи').length === 1 && T.btn(T.row(K1), 'Виж').length === 1 && T.btn(T.row(K1), 'Изтрий').length === 1);
    realClick(T.w, T.d.querySelector('#gr-docs-bar [data-f="no"]'));
    ok('филтър „Без документ“', T.rows().length === 5 && !T.row(K1));
    realClick(T.w, T.d.querySelector('#gr-docs-bar [data-f="yes"]'));
    ok('филтър „С документ“', T.rows().length === 1 && !!T.row(K1));
    const n = T.acts('doc_upload_url').length; realClick(T.w, T.d.querySelector('#gr-docs-bar [data-f="all"]'));
    await T.pick(K1, 'голям.jpg', 'image/jpeg', 15 * 1024 * 1024 + 1); await T.pick(K1, 'x.heic', 'image/heic');
    ok('над 15 MB и HEIC не тръгват', T.acts('doc_upload_url').length === n && T.h.toasts.slice(-2).every(t => t[1] === '#dc2626'), JSON.stringify(T.h.toasts.slice(-2)));
    T.S.putFail = true; await T.pick(K1, 'b.pdf', 'application/pdf');
    ok('паднало качване: червено, без doc_register и без маркер', T.h.toasts.pop()[1] === '#dc2626' && T.acts('doc_register').length === 1 && !T.d.querySelector('.gr-doc-pend'));
  }

  section('Регионалният, ТРЗ, admin');
  for (const who of ['regional', 'trz', 'admin', 'admreg', 'admregfar']) {
    const T = await open(who, { db }); await T.docs();
    const row = T.row(K1), w = USERS[who].role === 'admin' ? 1 : 0;
    ok(who + ': „Виж“ — да; „Качи“ / „Изтрий“ — ' + (w ? 'да' : 'не'), T.btn(row, 'Виж').length === 1 && T.btn(T.panel(), 'Качи').length === (w ? 6 : 0) && T.btn(T.panel(), 'Изтрий').length === w);
    realClick(T.w, T.btn(row, 'Виж')[0]); await T.wait(() => /sign/.test(T.h.opened[0].location.href));
    ok(who + ': отваря файла в нов раздел', T.h.opened.length === 1 && T.h.opened[0].location.href === 'https://sb.test/sign/' + db.docs[0].file_path, T.h.opened[0].location.href);
    ok(who + ': отварянето е в одита', db.audit.some(e => e.event === 'grafik_doc_open' && e.success && e.user_email === USERS[who].email && e.details.document_id === db.docs[0].id));
  }
  for (const who of ['admreg', 'admregfar']) {
    const T = await open(who); await T.docs(); await T.pick(K1, 'болничен.jpg', 'image/jpeg');
    const up = T.db.docs.length;
    realClick(T.w, T.btn(T.row(K1), 'Изтрий')[0]); await T.wait(() => !T.db.docs.length && T.row(K1) && /без/.test(T.st(K1)));
    ok(who + ': admin, който е и регионален — качва и трие наистина', up === 1 && !T.db.docs.length && T.st(K1) === '⚠ без документ', JSON.stringify(T.h.toasts));
  }
  {
    const T = await open('foreign', { db });
    await T.w.grDocOpen(db.docs[0].id);
    ok('регионален на чужд обект: doc_url отказва, няма линк', T.h.opened.length === 1 && T.h.opened[0].closed && !T.h.opened[0].location.href && /Нямате достъп до този документ/.test(T.h.toasts.map(t => t[0]).join()), JSON.stringify(T.h.toasts));
    ok('отказът е в одита', db.audit.some(e => e.event === 'grafik_doc_open' && !e.success && e.user_email === USERS.foreign.email));
    const r = await T.w.grApi('doc_list', { store: STORE, month: YM }), x = await T.w.grApi('doc_delete', { document_id: db.docs[0].id });
    ok('…и списъкът, и триенето', r.status === 403 && x.status === 403 && db.docs.length === 1);
  }

  section('Паднал doc_register');
  {
    const T = await open('manager'); await T.docs();
    T.S.failReg = true; await T.pick(K1, 'болничен.jpg', 'image/jpeg');
    const row = T.row(K1);
    ok('червен toast', T.h.toasts.slice(-1)[0][1] === '#dc2626' && /НЕ е записан/.test(T.h.toasts.slice(-1)[0][0]));
    ok('червен маркер „не е записан — опитай пак“', /не е записан — опитай пак/.test(row.textContent) && /#dc2626/.test(row.querySelector('.gr-doc-pend').getAttribute('style')));
    ok('НЕ изглежда като „има документ“', !/има документ/.test(row.textContent) && T.btn(row, 'Виж').length === 0);
    realClick(T.w, T.d.querySelector('#gr-docs-bar [data-f="no"]')); ok('остава и във филтъра „Без документ“', !!T.row(K1));
    T.S.failReg = false; realClick(T.w, T.row(K1).querySelector('.gr-doc-retry')); await T.wait(() => T.db.docs.length && !Object.keys(T.w.grDocBusy).length && T.loaded());
    realClick(T.w, T.d.querySelector('#gr-docs-bar [data-f="all"]'));
    ok('„🔁 Запиши пак“ → има документ, без ново качване', T.st(K1) === '✔ има документ' && !T.d.querySelector('.gr-doc-pend') && T.S.puts.length === 1);
    realClick(T.w, T.btn(T.row(K1), 'Изтрий')[0]); await T.wait(() => !T.db.docs.length && T.row(K1) && /без/.test(T.st(K1)));
    ok('„Изтрий“ маха реда и файла', !T.db.docs.length && !Object.keys(T.db.files).length && T.st(K1) === '⚠ без документ');
  }

  section('Телефон; празен месец; графикът е сменен след качването');
  {
    const T = await open('manager', { phone: true });
    T.w.grView = 'grid'; await T.w.grLoadMonth(); await ticks(10);
    ok('таблицата е само преглед', !!T.d.getElementById('gr-mob') && !T.d.getElementById('gr-grid'));
    await T.docs();
    ok('панелът се отваря на тесен екран, с „Качи“', !!T.panel() && !T.d.getElementById('gr-mob') && T.btn(T.panel(), 'Качи').length === 6);
    await T.pick(K1, 'снимка.jpg', 'image/jpeg');
    ok('качването работи', T.st(K1) === '✔ има документ');
  }
  {
    const T = await open('manager', { db, letters: Object.fromEntries(STAFF.map(s => [s.id, fill()])) }); await T.docs();
    ok('без отсъствия: филтрите и „Обнови“ стоят', T.rows().length === 0 && T.d.querySelectorAll('#gr-docs-bar button').length === 5 && !!T.d.getElementById('gr-doc-new') && !!T.d.getElementById('gr-docs-empty'));
    const rest = T.d.getElementById('gr-docs-rest');
    ok('документ без отсъствие остава видим и може да се изтрие', !!rest && /Служител 1/.test(rest.textContent) && T.btn(rest, 'Изтрий').length === 1);
  }
  fs.rmSync(TMP, { recursive: true, force: true });
  report();
})().catch(e => { console.error(e); process.exit(1); });
