/* Работен график — „📎“ в „👥 Персонал“: документи на персонала (30.12.2026, сесия grafik-dokumenti-personal).
   sdoc_*, staff_list и staff_save минават през ИСТИНСКИЯ grafik-api/handler.ts върху база в паметта — правата не са преписани в мока.
   Още права, одитът и гонките: handler.test.ts („документи на персонала: …“, Deno). Истинското хранилище и базата не се пипат.
   node tests/grafik-dokumenti-personal.test.js .
   МУТАЦИИ: (30.12.2026, този файл + handler.test.ts) — 7 от 7 убити: чужд обект вижда списъка / отваря файл по id; ТРЗ без достъп; „Напуснал на“ се слага сам;
   качилият трие обработен; отваряне без одит; клик по фона подминава затварянето. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), url = require('url'), nodeModule = require('module');
const { boot, fire, realClick, ok, guard, section, report, ticks } = require('../.claude/skills/tmax-jsdom-test/harness');
const ROOT = path.resolve(process.argv[2] || '.'), rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));
const SETUP = Object.assign({}, F.setup, { season: 'З1', day_codes: [], extra_days: [], missing: [], sectors: [] });
const YM = '2027-02', STORE = 'Враца', OTHER = 'Шумен', PAIR = '00000000-0000-4000-8000-0000000000aa';
const sid = n => '00000000-0000-4000-8000-0000000000' + (10 + n);
const person = (n, o) => Object.assign({ id: sid(n), store_name: STORE, short_name: 'С' + n, full_name: 'Служител ' + n, contract_title: 'Продавач', sector_id: null, sort_order: n, hours_per_day: 8,
  hired_on: null, left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false }, o || {});
const STAFF = () => [person(1), person(2, { hired_on: '2027-02-10' }), person(5, { hours_per_day: 4, pair_id: PAIR, pair_part: 1 }), person(6, { hours_per_day: 4, pair_id: PAIR, pair_part: 2 }), person(9, { store_name: OTHER })];
const U = (id, email, role, store, reg, stores) => ({ id: '00000000-0000-4000-8000-00000000000' + id, email, display_name: 'Човек ' + id, role, store_name: store, is_regional: !!reg, assigned_stores: stores || null, active: true });
const USERS = {
  manager: U(1, 'm@temax.bg', 'manager', STORE), regional: U(2, 'r@temax.bg', 'accounting', 'Централен офис', true, [STORE]), foreign: U(3, 'f@temax.bg', 'manager', OTHER),
  trz: U(4, 't@temax.bg', 'trz', 'Централен офис'), admin: U(5, 'a@temax.bg', 'admin', 'Централен офис'), view: U(6, 'v@temax.bg', 'accounting', 'Централен офис'), viewer: U(7, 's@temax.bg', 'sklad', STORE),
};
/* Истинският handler.ts → временна папка с .mjs. */
let API = null, TMP = null;
async function loadApi() {
  process.env.PORTAL_SESSION_SECRET = 'test-secret-' + 'x'.repeat(48);
  globalThis.Deno = { env: { get: k => process.env[k] } };
  TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tmax-grafik-dokumenti-personal-'));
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
const DB = () => ({ staff: STAFF(), sdocs: [], files: {}, audit: [], n: 0 });
function repoOf(db) {
  const SID = { [STORE]: '5a000000-0000-4000-8000-000000000001', [OTHER]: '5a000000-0000-4000-8000-000000000002' };
  return {
    getUser: async id => Object.values(USERS).find(u => u.id === id) || null, storeNames: async () => [STORE, OTHER], storeId: async n => SID[n], setupRaw: async () => RAW(),
    listAccess: async () => Object.keys(USERS).map(k => ({ id: k, list: k === 'trz' ? 'trz' : k === 'view' ? 'view' : 'edit', email: USERS[k].email, note: null })),
    listStaff: async st => db.staff.filter(s => s.store_name === st).map(s => Object.assign({}, s)), getStaff: async ids => db.staff.filter(s => ids.indexOf(s.id) >= 0).map(s => Object.assign({}, s)),
    updateStaff: async (id, f) => { const s = db.staff.find(x => x.id === id); return Object.assign(s, f); }, audit: async () => {}, gAudit: async e => { db.audit.push(e); },
    sdocList: async st => db.sdocs.filter(d => d.store_name === st), sdocGet: async id => db.sdocs.find(d => d.id === id) || null, sdocCount: async () => db.sdocs.filter(d => !d.processed_at).length,
    sdocInbox: async (done, n) => { const l = db.sdocs.filter(d => !!d.processed_at === done); return { rows: l.slice(0, n), count: l.length }; },
    sdocInsert: async f => { const d = Object.assign({ processed_by: null, processed_at: null, uploaded_at: '2027-02-05T08:00:' + String(10 + db.n++) + 'Z' }, f); db.sdocs.push(d); return d; },
    sdocUpdate: async (id, f, open) => { const d = db.sdocs.find(x => x.id === id && !x.processed_at === open); return d ? Object.assign(d, f) : null; },
    sdocDelete: async (id, open) => { const n = db.sdocs.length; db.sdocs = db.sdocs.filter(d => d.id !== id || (open && !!d.processed_at)); return db.sdocs.length < n; },
    docSignUpload: async p => 'https://sb.test/up/grafik-docs/' + p + '?token=t', docSignUrl: async p => 'https://sb.test/sign/' + p, docInfo: async p => db.files[p] || null,
    docRemove: async p => { delete db.files[p]; }, docFiles: async f => Object.keys(db.files).filter(p => p.indexOf(f + '/') === 0).map(p => ({ path: p, created_at: db.files[p].at || new Date().toISOString() })),
  };
}
async function open(who, db, opt) {
  opt = opt || {};
  const user = USERS[who], S = { calls: [], puts: 0 }, store = who === 'foreign' ? OTHER : STORE, kind = user.is_regional ? 'regional' : who === 'foreign' ? 'manager' : who;
  const h = boot({ modules: ['grafik-engine.js', 'kasa-docs.js', 'grafik.js'], user, data: {}, confirm: true, globals: { currentSession: 'x' } });
  h.w.localStorage.setItem('gr-official', '0'); h.opened = [];
  h.w.open = u => { const w = { closed: false, location: { href: u }, close() { this.closed = true; } }; h.opened.push(w); return w; };
  const session = await API.s.signSession({ uid: user.id, role: user.role, email: user.email });
  const iat = JSON.parse(Buffer.from(session.split('.')[0], 'base64url').toString()).iat, pin = (await API.p.signPinToken(user.id, iat, Math.floor(Date.now() / 1000))).token;
  const orig = h.w.fetch, reply = (st, b) => Promise.resolve({ ok: st === 200, status: st, json: () => Promise.resolve(JSON.parse(JSON.stringify(b))) });
  h.w.fetch = function (u, init) {
    u = String(u);
    if (u.indexOf('/up/grafik-docs/') >= 0) { S.puts++; db.files[u.split('/grafik-docs/')[1].split('?')[0]] = { size: init.body.size, mime: init.headers['Content-Type'] }; return reply(200, {}); }
    if (u.indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const b = JSON.parse(init.body), a = b.action; S.calls.push(b);
    if (a === 'me') return reply(200, { ok: true, kind, can_admin: who === 'admin', name: user.display_name, email: user.email, unlocked: true, stores: [{ name: store, can_edit: ['trz', 'view', 'viewer'].indexOf(who) < 0, in_scope: true }] });
    if (a === 'overview') return reply(200, { ok: true, month: b.month + '-01', stores: [{ store, status: who === 'trz' ? null : 'draft' }] });
    if (a === 'load_month') return reply(200, { ok: true, store: b.store, month: b.month + '-01', can_edit: true, status: 'draft', state: 'x', staff: db.staff.filter(s => s.store_name === b.store), setup: SETUP, prev_rows: [], prev_month: null,
      month_row: { id: 'm-1', store_name: b.store, month: b.month + '-01', status: 'draft', snapshot: null }, fixes: [], fix_names: {}, work_fixes: [], rows: [] });
    if (/^(sdoc_|staff_list$|staff_save$)/.test(a)) {
      if (S.fail === a) return reply(500, { ok: false, reason: 'internal', message: 'Вътрешна грешка.' });
      return API.h.handleGrafik(new Request('http://x/', { method: 'POST', body: JSON.stringify(Object.assign({}, b, { session, pin_token: pin })) }), () => repoOf(db));
    }
    return reply(200, { ok: true, rows: [], names: {}, staff: [] });
  };
  h.toasts = []; const t0 = h.w.toast; h.w.toast = (m, c) => { h.toasts.push(m); return t0(m, c); };
  h.doc.getElementById('mod-grafik').style.display = 'block'; h.w.grStarted = true; h.w.grMonth = YM;
  await guard('loadGrafik()', () => h.w.loadGrafik()); await ticks(10);
  const T = { w: h.w, S, h, $: x => h.doc.getElementById(x), all: q => Array.from(h.doc.querySelectorAll(q)) };
  T.wait = async f => { for (let i = 0; i < 150 && !f(); i++) { await ticks(3); await new Promise(r => setTimeout(r, 5)); } return !!f(); };
  T.pers = async () => { h.w.grStore = store; realClick(h.w, T.all('button').filter(b => b.textContent === '👥 Персонал')[0]); await T.wait(() => T.$('gr-staff') && !/⏳/.test(T.$('gr-staff').textContent)); };
  T.btn = n => { const r = T.$('gr-st-' + sid(n)); return r && r.querySelector('.gr-sd-btn'); };
  T.show = n => { realClick(h.w, T.btn(n)); return T.$('gr-sd-body').textContent; };
  T.go = async el => { const n = h.toasts.length; realClick(h.w, el); await T.wait(() => h.toasts.length > n); await T.wait(() => !h.w.grDocBusy.sdoc && !/⏳ Зареждане/.test((T.$('gr-sd-body') || {}).textContent || '')); await ticks(20); return h.toasts.slice(n).join(' | '); };
  T.fill = (type, date, name, mime) => {
    realClick(h.w, T.$('gr-sd-new')); T.$('gr-sd-type').value = type; fire(h.w, T.$('gr-sd-type'), 'change'); T.$('gr-sd-date').value = date; fire(h.w, T.$('gr-sd-date'), 'change');
    const i = T.$('gr-sd-in'); Object.defineProperty(i, 'files', { value: [new h.w.File(['x'], name || 'a.pdf', { type: mime || 'application/pdf' })], configurable: true }); fire(h.w, i, 'change');
  };
  T.up = async (type, date) => { T.fill(type, date); return T.go(T.$('gr-sd-save')); };
  T.acts = a => S.calls.filter(c => c.action === a);
  T.docs = () => T.all('#gr-sd-list .gr-sd-doc');
  return T;
}

const ev = (T, el, t) => el.dispatchEvent(new T.w.MouseEvent(t, { bubbles: true, cancelable: true }));   // истинско събитие — до слушателя в shared.js

(async () => {
  await loadApi();
  section('1. Качване от обекта и от ТРЗ; кой вижда');
  const db = DB();
  { const T = await open('manager', db); await T.pers();
    ok('бутонът е на всеки ред и при 0 документа', T.btn(1).textContent === '📎 0' && !!T.btn(2) && !!T.btn(5));
    ok('празен списък с „Качи“', /Няма качени документи/.test(T.show(1)) && !!T.$('gr-sd-new'));
    realClick(T.w, T.$('gr-sd-new')); ok('без вид, дата и файл — „Запиши“ е неактивен', T.$('gr-sd-save').disabled && T.w.portalHasUnsaved()); realClick(T.w, T.$('gr-sd-cancel'));
    ok('отказана форма — не е „незаписана работа“', !T.w.portalHasUnsaved());
    T.fill('dogovor', '2027-02-01', 'x.heic', 'image/heic'); ok('HEIC — отказ, без заявка', T.$('gr-sd-save').disabled && !T.S.puts && /JPG, PNG или PDF/.test(T.h.toasts.join())); realClick(T.w, T.$('gr-sd-cancel'));
    const t = await T.up('dogovor', '2027-02-01');
    ok('обектът качи договор', /е записан/.test(t) && db.sdocs.length === 1 && db.sdocs[0].doc_type === 'dogovor' && db.sdocs[0].store_name === STORE, t);
    ok('вижда се в прозореца и в броя; „чака ТРЗ“; няма предложение за напускане', T.docs().length === 1 && T.btn(1).textContent === '📎 1' && /Трудов договор · от 01\.02\.2027.*чака ТРЗ/.test(T.docs()[0].textContent) && !T.$('gr-sd-left'), T.$('gr-sd-body').textContent);
    ok('своя може да изтрие; „Обработен“ няма', !!T.docs()[0].querySelector('.gr-sd-del') && !T.docs()[0].querySelector('.gr-sd-proc'));
    ok('след записа — без „незаписана работа“', !T.w.portalHasUnsaved()); }
  { const T = await open('trz', db); await T.pers(); T.show(1);
    ok('ТРЗ вижда документа на обекта, без подаден месец', T.docs().length === 1 && !T.acts('load_month').length);
    const t = await T.up('sporazumenie', '2027-02-03'); ok('ТРЗ качва; документът му е обработен', /е записан/.test(t) && db.sdocs.length === 2 && !!db.sdocs[1].processed_at && T.docs().length === 2, t); }
  { const T = await open('regional', db); await T.pers(); T.show(1);
    ok('регионалният вижда двата, без „Изтрий“ на чуждите', T.docs().length === 2 && !T.all('#gr-sd-list .gr-sd-del').length);
    await T.up('drugo', '2027-02-04'); ok('…и качва; своя може да изтрие', db.sdocs.length === 3 && T.all('#gr-sd-list .gr-sd-del').length === 1); }
  { const T = await open('admin', db); await T.pers(); T.show(1); ok('admin вижда всички, с „Изтрий“ и „Обработен“', T.docs().length === 3 && T.all('#gr-sd-list .gr-sd-del').length === 3 && T.all('#gr-sd-list .gr-sd-proc').length === 3); }
  for (const who of ['view', 'viewer']) { const T = await open(who, db); await T.pers(); const r = await T.w.grApi('sdoc_list', { store: STORE });
    ok(who + ': няма колона, сървърът отказва', !T.all('.gr-sd-btn').length && !T.acts('sdoc_list').filter(c => c !== T.acts('sdoc_list').slice(-1)[0]).length && r.status === 403); }
  { const T = await open('foreign', db); await T.pers(); const r = await T.w.grApi('sdoc_list', { store: STORE }), o = await T.w.grApi('sdoc_url', { document_id: db.sdocs[0].id });
    ok('управител на друг обект: своят — празен; чуждият — 403 за списък и файл', T.btn(9).textContent === '📎 0' && r.status === 403 && o.status === 403 && !o.data.url); }

  section('2. „Прекратяване“ → „Напуснал на“ — само с клик');
  for (const who of ['manager', 'trz', 'regional']) { const d = DB(), T = await open(who, d); await T.pers(); T.show(1);
    realClick(T.w, T.$('gr-sd-new')); ok(who + ': полето е „В сила от“', /В сила от/.test(T.$('gr-sd-date-lbl').textContent)); realClick(T.w, T.$('gr-sd-cancel'));
    T.fill('prekratyavane', '2027-02-12'); ok('…при „Прекратяване“ — „Последен ден на работа“', T.$('gr-sd-date-lbl').textContent === 'Последен ден на работа *');
    await T.go(T.$('gr-sd-save'));
    const b = T.$('gr-sd-left-btn'); ok('…предлага датата, но НЕ я слага', !!b && b.textContent === 'Сложи „Напуснал на“ 12.02.2027' && d.staff[0].left_on === null && !T.acts('staff_save').length);
    const t = await T.go(b), c = T.acts('staff_save')[0]; ok('…с клик — записана, само това поле', d.staff[0].left_on === '2027-02-12' && Object.keys(c.fields).join() === 'left_on' && /12\.02\.2027 — записано/.test(t), t);
    await T.wait(() => T.$('gr-st-' + sid(1)) && /12\.02\.2027/.test(T.$('gr-st-' + sid(1)).textContent)); ok('…вижда се на реда; предложението изчезва', /12\.02\.2027/.test(T.$('gr-st-' + sid(1)).textContent) && !T.$('gr-sd-left')); }
  { const d = DB(), T = await open('manager', d); await T.pers(); T.show(5); await T.up('prekratyavane', '2027-02-12');
    ok('два договора: текст, без бутон', /2 договора/.test(T.$('gr-sd-left').textContent) && !T.$('gr-sd-left-btn')); realClick(T.w, T.all('#gr-sd-body button').filter(b => b.textContent === 'Затвори')[0]);
    ok('…документът се вижда и от другия ред, с договора', T.btn(6).textContent === '📎 1' && /⚭ 1-ви договор/.test(T.show(6)));
    T.w.grSdClose(); T.show(2); await T.up('prekratyavane', '2027-02-05'); ok('дата преди назначаването: предупреждение, без бутон', /преди „Назначен на“/.test(T.$('gr-sd-left').textContent) && !T.$('gr-sd-left-btn')); }

  section('3. Отваряне и одит');
  { const T = await open('trz', db); await T.pers(); T.show(1); const n = db.audit.length; realClick(T.w, T.all('#gr-sd-list .gr-sd-view')[0]); await T.wait(() => T.h.opened[0] && /sign/.test(T.h.opened[0].location.href));
    ok('„Виж“ — подписан адрес от сървъра, с ред в одита', /^https:\/\/sb\.test\/sign\//.test(T.h.opened[0].location.href) && db.audit.slice(n).some(e => e.event === 'grafik_sdoc_open' && e.success && e.user_email === 't@temax.bg'));
    ok('екранът не знае пътя на файла', !/staff\//.test(JSON.stringify(T.w.grStX.sd)));
    ok('качванията са в одита, без името на файла', db.audit.filter(e => e.event === 'grafik_sdoc_upload').length === 3 && !/a\.pdf/.test(JSON.stringify(db.audit)));
    const lb = T.w.document && rd('grafik.js'); ok('събитията имат етикет в „Кой отваря“', ['view_sdocs', 'sdoc_open', 'sdoc_upload', 'sdoc_delete', 'sdoc_process', 'sdoc_unprocess', 'sdoc_orphans_clean'].every(k => lb.indexOf('grafik_' + k + ':') > 0));
    T.w.grPinLock(); ok('заключване по ПИН — имената на документите излизат от екрана', !/a\.pdf|Трудов договор/.test(T.h.doc.body.textContent)); }

  section('4. Списъкът на ТРЗ в „🏬 Обекти“');
  { const T = await open('trz', db); realClick(T.w, T.all('button').filter(b => b.textContent === '🏬 Обекти')[0]); await T.wait(() => T.$('gr-sd-box') && /нови/.test(T.$('gr-sd-box').textContent));
    ok('бутонът с броя на новите, и без подаден месец', T.$('gr-sd-box').textContent === '📎 Документи на персонала (⏳ 2 нови)', T.$('gr-sd-box') && T.$('gr-sd-box').textContent);
    realClick(T.w, T.$('gr-sd-box')); await T.wait(() => T.$('gr-sd-tbl')); const tr = () => T.all('#gr-sd-tbl tbody tr');
    ok('новите с обект и служител', tr().length === 2 && /Враца.*Служител 1.*Трудов договор/.test(tr()[0].textContent));
    await T.go(tr()[0].querySelector('.gr-sd-proc')); await T.wait(() => tr().length === 1 && /1 нови/.test(T.$('gr-sd-box').textContent)); ok('„✔ Обработен“ → излиза от новите, броят пада', tr().length === 1 && !!db.sdocs[0].processed_at && /1 нови/.test(T.$('gr-sd-box').textContent));
    realClick(T.w, T.all('#gr-sd-box-body .filter-btn')[1]); await T.wait(() => tr().length === 2); ok('в „Обработени“ — с „↩“', tr().length === 2 && /Не е обработен/.test(tr()[0].textContent)); }
  { const T = await open('regional', db); realClick(T.w, T.all('button').filter(b => b.textContent === '🏬 Обекти')[0]); await T.wait(() => T.$('gr-ov-tbl')); ok('регионалният няма бутона', !T.$('gr-sd-box') && !T.acts('sdoc_count').length); }

  section('5. Триене');
  { const T = await open('manager', db); await T.pers(); T.show(1); ok('обработеният — без „Изтрий“ за качилия го', !T.all('#gr-sd-list .gr-sd-del').length);
    const r = await T.w.grApi('sdoc_delete', { document_id: db.sdocs[0].id }); ok('…и сървърът отказва', r.status === 403 && db.sdocs.length === 3);
    await T.up('drugo', '2027-02-08'); const n = Object.keys(db.files).length, t = await T.go(T.all('#gr-sd-list .gr-sd-del')[0]); ok('своят необработен — изтрит с файла', /изтрит/.test(t) && db.sdocs.length === 3 && Object.keys(db.files).length === n - 1, t); }
  { const T = await open('trz', db); await T.pers(); T.show(1); await T.go(T.all('#gr-sd-list .gr-sd-doc[data-id="' + db.sdocs[0].id + '"] .gr-sd-del')[0]); ok('ТРЗ трие и обработен, с одит', db.sdocs.length === 2 && db.audit.some(e => e.event === 'grafik_sdoc_delete' && e.success && e.user_email === 't@temax.bg')); }

  section('6. Паднал запис; стар сървър; схемата');
  { const d = DB(), T = await open('manager', d); await T.pers(); T.show(1); T.S.fail = 'sdoc_register'; const t = await T.up('dogovor', '2027-02-01');
    ok('казва „НЕ е записан“, формата остава', /НЕ е записан/.test(t) && !!T.$('gr-sd-pend') && !d.sdocs.length); T.S.fail = '';
    await T.go(T.$('gr-sd-save')); ok('„🔁 Запиши пак“ — без второ качване', d.sdocs.length === 1 && T.S.puts === 1); }
  { const T = await open('manager', DB()); T.S.fail = 'sdoc_list'; await T.pers(); ok('списъкът не се зареди — ⚠, персоналът работи', T.all('.gr-st-sd').length === 4 && T.all('.gr-st-sd').every(x => x.textContent === '⚠')); }
  { const up = rd('grafik-dokumenti-personal-schema.sql').replace(/--[^\n]*/g, ''), dn = rd('grafik-dokumenti-personal-schema-down.sql').replace(/--[^\n]*/g, '');
    ok('миграцията: RLS без политики, revoke, без grant и cascade; rollback', /enable row level security/.test(up) && /revoke all on table public\.grafik_staff_documents from public, anon, authenticated;/.test(up) && !/create policy|\bgrant\b|cascade/i.test(up) && /drop table if exists public\.grafik_staff_documents;/.test(dn));
    ok('видовете в базата, сървъра и екрана са едни и същи', (up.match(/doc_type in \(([^)]*)\)/)[1].match(/\w+/g) || []).join() === API.h.SDOC_TYPES.join() && Object.keys((await open('manager', DB())).w.GR_SD_TYPE).join() === API.h.SDOC_TYPES.join());
    ok('не е в огледалото; браузърът не чете таблицата', rd('tools/mirror-key/mirror-tables.txt').indexOf('grafik_staff_documents') < 0 && !fs.readdirSync(ROOT).filter(f => /\.js$/.test(f)).some(f => /grafik_staff_documents/.test(rd(f)))); }

  section('7. Клик извън прозореца');
  { const d = DB(), T = await open('manager', d), bg = x => { ev(T, T.$(x), 'mousedown'); ev(T, T.$(x), 'click'); }, on = x => T.$(x).classList.contains('open'); let asked = 0, yes = false; T.w.confirm = () => { asked++; return yes; };
    await T.pers(); T.show(1); T.fill('dogovor', '2027-02-01'); bg('gr-sd-modal'); ok('незаписан документ: пита; „не“ → остава с въведеното', asked === 1 && on('gr-sd-modal') && T.$('gr-sd-type').value === 'dogovor' && /a\.pdf/.test(T.$('gr-sd-fname').textContent) && T.w.portalHasUnsaved());
    ev(T, T.$('gr-sd-note'), 'mousedown'); ev(T, T.$('gr-sd-modal'), 'click'); ok('влачене от полето навън — не затваря', asked === 1 && on('gr-sd-modal'));
    yes = true; bg('gr-sd-modal'); ok('„да“ → затворен, без „незаписана работа“', asked === 2 && !on('gr-sd-modal') && !T.w.portalHasUnsaved());
    T.show(1); realClick(T.w, T.$('gr-sd-new')); bg('gr-sd-modal'); ok('празна форма: без въпрос, без „незаписана работа“', asked === 2 && !on('gr-sd-modal') && !T.w.portalHasUnsaved()); }
  { const T = await open('trz', db); realClick(T.w, T.all('button').filter(b => b.textContent === '🏬 Обекти')[0]); await T.wait(() => T.$('gr-sd-box')); realClick(T.w, T.$('gr-sd-box')); await T.wait(() => T.$('gr-sd-box-modal'));
    const m = () => T.$('gr-sd-box-modal'); ev(T, m(), 'mousedown'); ev(T, m(), 'click'); const shut = !m().classList.contains('open'); realClick(T.w, T.$('gr-sd-box')); ok('списъкът на ТРЗ се отваря пак след клик по фона', shut && m().classList.contains('open')); }
  fs.rmSync(TMP, { recursive: true, force: true });
  report();
})();
