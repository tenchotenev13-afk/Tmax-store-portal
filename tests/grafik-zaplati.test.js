/* Работен график — заплатата и ЕГН в „👥 Персонал“ (27.12.2026, сесия grafik-zaplati-etap-1; решения на Тенчо 24 и 27.12).
   Заявките минават през ИСТИНСКИЯ handler.ts (както в grafik-dokumenti-3.test.js) върху база в паметта: ако екранът и сървърът
   се разминат за правата, тестът пада. Правилата на сървъра поотделно — handler.test.ts („заплата: …“).
   repo.ts и истинската таблица — само на живо.
   МУТАЦИИ (27.12.2026, този файл + handler.test.ts): 27, живи 0 — вкл. махната admin проверка в salary_set, ТРЗ пуснат да сменя,
   valid_from <= → <, корекции по редове вместо по дати, одит в audit_log, мълчалив провал при създаване, двоен клик,
   ЕГН за управителя, сума под екрана за ПИН. Само handler.test.ts хваща: ТРЗ да сменя, край на месеца, срока и автора на повторния опит.
   node tests/grafik-zaplati.test.js . */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), url = require('url'), nodeModule = require('module');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));
const SETUP = Object.assign({}, F.setup, { season: 'З1', day_codes: [], extra_days: [], missing: [], sectors: [] });
const A = 'Враца', B = 'Шумен', STORES = [A, B, 'Централен офис'];
const now = new Date(), P2 = n => String(n).padStart(2, '0');
const sofia = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
const YM = sofia.slice(0, 7), YEAR = sofia.slice(0, 4), M1 = YM + '-01', shift = (ym, n) => { const d = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5) - 1 + n, 1)); return d.getUTCFullYear() + '-' + P2(d.getUTCMonth() + 1); };
const NEXT = shift(YM, 1) + '-01', OLD = (+YEAR - 1) + '-03-01', bg = d => d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4);
const id = n => '00000000-0000-4000-8000-0000000000' + (10 + n);
const person = (n, store, o) => Object.assign({ id: id(n), store_name: store, short_name: 'С' + n, full_name: 'Служител ' + n, contract_title: 'Продавач', position: null, sector_id: null, sort_order: n, hours_per_day: 8,
  hired_on: null, left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false, created_by: 'x@temax.bg', created_at: '2026-01-01T00:00:00Z' }, o || {});
let API = null, TMP = null;
async function loadApi() {
  process.env.PORTAL_SESSION_SECRET = 'test-secret-' + 'x'.repeat(48);
  process.env.GRAFIK_EGN_KEY = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 7 + 3) % 256)).toString('base64');
  globalThis.Deno = { env: { get: k => process.env[k] } };
  TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tmax-grafik-zaplati-'));
  const put = (from, to) => {
    let s = rd('supabase/functions/' + from);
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
  sectors: [{ id: '5ec00000-0000-4000-8000-000000000001', store_name: A, name: 'Каса', sort_order: 1, active: true }], sectorStore: [],
  seasons: [Object.assign({ vtr_id: VT, months: { [String(+YM.slice(5))]: 'З1' }, labels: {} }, nul)] });
const U = (n, email, role, store, reg, stores) => ({ id: '00000000-0000-4000-8000-00000000000' + n, email, display_name: 'Човек ' + n, role, store_name: store, is_regional: !!reg, assigned_stores: stores || null, active: true });
const USERS = { manager: U(1, 'm@temax.bg', 'manager', A), regional: U(2, 'r@temax.bg', 'accounting', 'Централен офис', true, [A]), viewer: U(3, 's@temax.bg', 'sklad', A), trz: U(4, 't@temax.bg', 'admin', 'Централен офис'),
  admin: U(5, 'a@temax.bg', 'admin', 'Централен офис'), admreg: U(6, 'f@temax.bg', 'admin', 'Централен офис', true, [B]) };
let seq = 0;
const row = (n, amount, from, o) => Object.assign({ id: 'r' + (++seq), staff_id: id(n), amount, valid_from: from, min_wage: false, status: 'confirmed', set_by: 'a@temax.bg', set_at: '2026-01-01T00:00:0' + (seq % 10) + 'Z', note: null }, o || {});
function DB() {
  return { fail: false, audit: [], log: [], egn: {}, n: 0,
    staff: [person(1, A, { sector_id: '5ec00000-0000-4000-8000-000000000001', note: 'ТАЙНА БЕЛЕЖКА' }), person(2, A), person(3, A), person(4, B)],
    /* 1 — 1234,50 с две корекции тази година и нова сума от следващия месец; 2 — предложение; 3 — без заплата. */
    sal: [row(1, 1000, OLD), row(1, 1100, YEAR + '-01-01'), row(1, 1234.5, YEAR + '-01-01', { min_wage: true, set_at: '2026-02-01T00:00:00Z' }), row(1, 2222.22, NEXT), row(2, 933.4, M1, { status: 'proposal', set_by: 'm@temax.bg' }), row(4, 7777.77, OLD)] };
}
function repoOf(db) {
  const sc = STORES.slice(0, 2).map(s => Object.assign({ store_name: s, company_id: 'c' }, nul));
  return { getUser: async i => Object.values(USERS).find(u => u.id === i) || null, userNames: async () => ({ 'a@temax.bg': 'Теодор', 'm@temax.bg': 'Управител' }), pinGet: async () => ({ fails: 0, locked_until: null, blocked: false }),
    listAccess: async () => Object.keys(USERS).map(k => ({ id: k, list: k === 'trz' ? 'trz' : 'edit', email: USERS[k].email, note: null })),
    storeNames: async () => STORES, listStaff: async s => db.staff.filter(x => x.store_name === s), getStaff: async ids => db.staff.filter(x => ids.indexOf(x.id) >= 0),
    insertStaff: async f => { const x = person(50 + (++db.n), f.store_name, Object.assign({ created_at: new Date().toISOString() }, f)); db.staff.push(x); return x; },
    updateStaff: async (i, f) => Object.assign(db.staff.find(x => x.id === i), f),
    adminList: async t => t === 'grafik_store_company' ? sc : t === 'companies' ? [{ id: 'c', name: 'Дружество' }] : RAW().terms,
    setupRaw: async s => Object.assign(RAW(), { storeCompany: sc.filter(x => x.store_name === s) }), listPositions: async () => null, listPositionStore: async () => [],
    getMonth: async () => null, listMonths: async () => [], listRows: async () => [], listChanges: async () => [], listFixes: async () => [], workFixLog: async () => [], fixAutoLast: async () => null, listOfficialGuests: async () => null,
    rowStats: async () => ({}), changeStats: async () => ({}), staffDates: async () => [], monthLetters: async () => [], monthChanges: async () => [], listDocs: async () => [],
    egnGet: async ids => ids.filter(i => db.egn[i]).map(i => ({ staff_id: i, enc: db.egn[i] })), egnPut: async (i, e) => { db.egn[i] = e; }, egnDel: async i => { delete db.egn[i]; },
    salaryGet: async ids => db.sal.filter(r => ids.indexOf(r.staff_id) >= 0).map(r => Object.assign({}, r)),
    bonusMonth: async () => [], bonusDay: async () => '6',   // бонусите — grafik-bonusi.test.js
    salaryAdd: async rows => { if (db.fail) throw new Error('базата'); const n = rows.map(r => Object.assign({ id: 'n' + (++seq) }, r)); db.sal.push(...n); return n; },
    audit: async e => { db.log.push(e); }, gAudit: async e => { db.audit.push(e); } };
}
async function open(who, db) {
  const user = USERS[who], S = { calls: [], got: {}, hold: null, busy: 0 };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user, data: {}, confirm: true, globals: { currentSession: 'x' } });
  h.w.localStorage.setItem('gr-official', '0');
  const session = await API.s.signSession({ uid: user.id, role: user.role, email: user.email });
  const iat = JSON.parse(Buffer.from(session.split('.')[0], 'base64url').toString()).iat, pin = (await API.p.signPinToken(user.id, iat, Math.floor(Date.now() / 1000))).token;
  const orig = h.w.fetch;
  h.w.fetch = async function (u, init) {
    if (String(u).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const b = JSON.parse(init.body); S.calls.push(b); S.busy++;
    try {
    if (S.hold && S.hold[b.action]) await S.hold[b.action];
    const res = await API.h.handleGrafik(new Request('http://x/', { method: 'POST', body: JSON.stringify(Object.assign({}, b, { session, pin_token: pin })) }), () => repoOf(db));
    const body = await res.json(); S.got[b.action] = body;
    return { ok: res.ok, status: res.status, json: async () => body };
    } finally { S.busy--; }
  };
  const T = { h, w: h.w, d: h.doc, S, db, $: x => h.doc.getElementById(x), toasts: [] };
  const t0 = h.w.toast; h.w.toast = (m, c) => { T.toasts.push(m); return t0(m, c); };
  T.$('mod-grafik').style.display = 'block'; h.w.grStarted = true; h.w.grMonth = YM; h.w.grStore = who === 'admreg' ? B : A;
  T.wait = async f => { for (let i = 0; i < 150 && !f(); i++) { await ticks(2); await new Promise(r => setTimeout(r, 4)); } await ticks(2); };
  await guard('loadGrafik()', () => h.w.loadGrafik());
  await T.wait(() => h.w.grMe && !h.w.grLocked() && (h.w.grData || h.w.grOverview));
  T.btn = t => Array.from(T.$('mod-grafik').querySelectorAll('button')).filter(x => x.textContent.indexOf(t) >= 0)[0];
  T.ready = () => !S.busy && !!T.$('gr-staff') &&   /* и заявките в движение — иначе под товар се гледа екранът преди отговора */ !/⏳/.test(T.$('mod-grafik').textContent);
  T.pers = async () => { realClick(T.w, T.btn('👥 Персонал')); await T.wait(T.ready); };
  T.td = (n, c) => T.$('gr-st-' + (typeof n === 'number' ? id(n) : n)).querySelector('.gr-st-' + c);
  T.head = () => Array.from(T.d.querySelectorAll('#gr-staff th')).map(x => x.textContent);
  T.go = async el => { const n = T.toasts.length; realClick(T.w, el); await T.wait(() => T.toasts.length > n); await T.wait(T.ready); return T.toasts.slice(n).join(' | '); };
  T.n = a => S.calls.filter(c => c.action === a).length;
  return T;
}
const SAL = ['Заплата (нето, €)', 'Мин. заплата', 'Корекции'];

(async () => {
  await loadApi();

  section('1. Кой какво вижда в „👥 Персонал“');
  const WANT = { admin: [1, 1], trz: [1, 1], manager: [0, 1], regional: [0, 1], viewer: [0, 0] };
  for (const who of Object.keys(WANT)) {
    const T = await open(who, DB()); await T.pers(); const hd = T.head(), [e, s] = WANT[who];
    ok(who + ': ЕГН ' + (e ? 'да' : 'не') + ', заплата ' + (s ? 'да' : 'не'), (hd.indexOf('ЕГН') >= 0) === !!e && !!T.$('gr-egn-file') === !!e && SAL.every(x => (hd.indexOf(x) >= 0) === !!s), hd.join('|'));
    ok(who + ': редовете имат толкова клетки, колкото заглавието', Array.from(T.d.querySelectorAll('#gr-staff tbody tr[id]')).every(r => r.cells.length === hd.length));
    ok(who + ': таб „🔐 ЕГН“ няма', !Array.from(T.$('mod-grafik').querySelectorAll('button')).some(x => /ЕГН/.test(x.textContent)));
    ok(who + ': „✏️“ до сумата и „✔ Потвърди“ — само admin', !!T.d.querySelector('.gr-sal-edit') === (who === 'admin') && !!T.d.querySelector('.gr-sal-ok') === (who === 'admin'));
    if (!s) ok(who + ': не е и питал; сумата я няма никъде в страницата и отговорите', !T.n('salary_list') && !/1.?234|933/.test(T.$('mod-grafik').textContent + JSON.stringify(T.S.got)));
    else ok(who + ': сумата, ✓ за мин. заплата, „1 през ' + YEAR + '“ (същата дата не се брои), следващата', T.td(1, 'sal').querySelector('.gr-sal-cur').textContent === '1 234,50' && T.td(1, 'min').textContent === '✓' && T.td(1, 'cor').textContent === '1 през ' + YEAR && T.td(1, 'sal').textContent.indexOf('от ' + bg(NEXT) + ': 2 222,22') >= 0, T.td(1, 'sal').textContent + ' / ' + T.td(1, 'cor').textContent);
    if (s) ok(who + ': предложението е отбелязано; без заплата — „—“', /933,40 · предложение/.test(T.td(2, 'sal').textContent) && !!T.td(2, 'sal').querySelector('.gr-sal-prop') && ['sal', 'min', 'cor'].every(c => T.td(3, c).textContent.replace(/ ✏️/, '') === '—'), T.td(3, 'sal').textContent);
    ok(who + ': чужд обект не се вижда', !/7.?777/.test(T.$('mod-grafik').textContent));
    if (who === 'trz') {
      ok('ТРЗ: без подаден график, само четене, със сектора; без бележката', T.n('load_month') === 0 && !T.btn('Нов служител') && !T.d.querySelector('#gr-staff [onclick^="grStaffOpen"]') && /Каса/.test(T.$('gr-st-' + id(1)).textContent) && !/ТАЙНА/.test(JSON.stringify(T.S.got)));
      const sel = T.$('gr-store'); ok('ТРЗ: в избора — и обект без подаден график; с месеца и ◀ ▶', Array.from(sel.options).map(o => o.value).join() === A + ',' + B && !!T.$('gr-month-label'));
      let go; T.S.hold = { salary_list: new Promise(r => { go = r; }) };
      sel.value = B; T.w.eval('(function(){' + sel.getAttribute('onchange') + '})').call(sel); await ticks(20);
      ok('ТРЗ: докато новият обект се зарежда — „⏳“, без хората и сумите на стария', T.w.grStore === B && /⏳/.test(T.$('mod-grafik').textContent) && !T.$('gr-st-' + id(1)) && !/1 234|933,40/.test(T.$('mod-grafik').textContent));
      go(); T.S.hold = null; await T.wait(() => T.$('gr-st-' + id(4)) && T.ready());
      ok('ТРЗ: смяна на обекта → неговите хора и суми', /7 777,77/.test(T.td(4, 'sal').textContent) && !T.$('gr-st-' + id(1)));
      realClick(T.w, T.btn('📆 График')); await T.wait(() => T.$('gr-trz-none')); ok('ТРЗ: оттам „📆 График“ — пак само подадените', !!T.$('gr-trz-none'));
    }
  }
  { const T = await open('admreg', DB()); await T.pers();
    ok('admin, който е и регионален: своят обект — вижда, не сменя', /7 777,77/.test(T.td(4, 'sal').textContent) && !T.d.querySelector('.gr-sal-edit'));
    const sel = T.$('gr-store'); sel.value = A; T.w.eval('(function(){' + sel.getAttribute('onchange') + '})').call(sel); await T.wait(() => T.w.grStore === A && T.$('gr-st-' + id(1)) && T.ready());
    ok('…чужд — без колоните за заплата', T.head().indexOf(SAL[0]) < 0 && !/1 234/.test(T.$('mod-grafik').textContent)); }

  section('2. Admin: нова сума, потвърждаване, история');
  { const db = DB(), T = await open('admin', db); await T.pers();
    realClick(T.w, T.td(1, 'sal').querySelector('.gr-sal-edit'));
    ok('прозорецът: сегашната сума; „от дата“ — 1-во число на следващия месец', T.$('gr-sal-amount').value === '1 234,50' && T.$('gr-sal-from').value === NEXT && T.$('gr-sal-min').checked);
    T.$('gr-sal-amount').value = '0'; await T.go(T.$('gr-sal-save')); T.$('gr-sal-amount').value = '1,234'; await T.go(T.$('gr-sal-save'));
    ok('0 и 3 знака → отказ без заявка', T.n('salary_set') === 0 && T.toasts.every(x => /над 0/.test(x)));
    T.$('gr-sal-amount').value = '1 500,5'; T.$('gr-sal-note').value = 'нова'; let go; T.S.hold = { salary_set: new Promise(r => { go = r; }) };
    realClick(T.w, T.$('gr-sal-save')); realClick(T.w, T.$('gr-sal-save')); go(); T.S.hold = null; await T.wait(() => /1 500,50/.test(T.td(1, 'sal').textContent));
    ok('двоен клик → един нов ред; старите остават', T.n('salary_set') === 1 && db.sal.length === 7 && db.sal[6].amount === 1500.5 && db.sal[6].valid_from === NEXT && db.sal[6].note === 'нова');
    ok('записаното се вижда веднага, макар да е от следващия месец', /1 234,50/.test(T.td(1, 'sal').textContent) && /от .*: 1 500,50/.test(T.td(1, 'sal').textContent) && !T.$('gr-sal-modal').classList.contains('open'));
    await T.go(T.td(2, 'sal').querySelector('.gr-sal-ok'));
    ok('„✔ Потвърди“ → потвърден ред със същата сума и дата', db.sal.length === 8 && db.sal[7].status === 'confirmed' && db.sal[7].amount === 933.4 && db.sal[7].valid_from === M1 && !/предложение/.test(T.td(2, 'sal').textContent) && !T.td(2, 'sal').querySelector('.gr-sal-ok') && T.td(2, 'cor').textContent === '0');
    { let go2; T.S.hold = { salary_list: new Promise(r => { go2 = r; }) }; T.w.grSalShow(); realClick(T.w, T.td(3, 'egn').querySelector('.gr-egn-edit')); T.$('gr-egn-in').value = '75010'; go2(); T.S.hold = null; await ticks(30); await new Promise(r => setTimeout(r, 60));
      ok('закъснял отговор за заплатите не изтрива започнатото ЕГН', !!T.$('gr-egn-in') && T.$('gr-egn-in').value === '75010'); T.w.grEgnEdit(''); await ticks(3); }
    realClick(T.w, T.btn('Нов служител')); T.$('gr-sf-sal').value = '4321';
    realClick(T.w, T.td(2, 'cor').querySelector('.gr-sal-hist')); const hr = Array.from(T.d.querySelectorAll('#gr-sal-hist tbody tr')).map(r => r.cells[3].textContent + '/' + r.cells[4].textContent);
    ok('историята: и предложението, с кой', hr.join() === 'потвърдена/Теодор,предложение/Управител', hr.join());
    ok('audit_log (публичен) — нищо; grafik_audit — двата записа', !db.log.length && db.audit.filter(e => e.event === 'grafik_salary_set').length === 2);
    T.w.grPinLock(); ok('заключване по ПИН: сумите излизат от страницата', !/933|1 500|1 234/.test(T.d.body.textContent) && T.w.grStX === null && !Array.from(T.d.querySelectorAll('input')).some(i => /4321/.test(i.value)));
  }

  section('2б. Заплатата е за избрания месец (решение на Тенчо 27.12.2026)');
  for (const who of ['admin', 'trz']) { const T = await open(who, DB()); await T.pers(); const lm = T.n('load_month');
    const go = async (t, cond) => { realClick(T.w, T.btn(t)); await T.wait(() => T.ready() && cond()); };
    let rel; T.S.hold = { salary_list: new Promise(r => { rel = r; }) }; realClick(T.w, T.btn('▶')); await T.wait(() => T.w.grMonth === NEXT.slice(0, 7) && !T.w.grLocked()); await ticks(20); T.w.grRender();   // ново рисуване, докато сумите още ги няма
    ok(who + ': докато новият месец се зарежда — „⏳“, не сумата на стария', !/1 234,50|2 222,22/.test(T.$('mod-grafik').textContent) && /⏳/.test(T.$('mod-grafik').textContent));
    rel(); T.S.hold = null; await T.wait(() => T.ready() && !!T.$('gr-st-' + id(1)));
    ok(who + ': следващият месец — новата сума, без бъдеща под нея', T.td(1, 'sal').querySelector('.gr-sal-cur').textContent === '2 222,22' && !T.td(1, 'sal').querySelector('.gr-sal-next') && T.S.calls.filter(c => c.action === 'salary_list').pop().month === NEXT.slice(0, 7), T.td(1, 'sal').textContent);
    await go('◀', () => T.w.grMonth === YM && /1 234,50/.test(T.td(1, 'sal').textContent));
    ok(who + ': обратно — текущата, бъдещата под нея', T.td(1, 'sal').querySelector('.gr-sal-cur').textContent === '1 234,50' && T.td(1, 'sal').querySelector('.gr-sal-next').textContent === '2 222,22');
    await go('◀', () => T.w.grMonth === shift(YM, -1) && !!T.$('gr-st-' + id(2)));
    ok(who + ': предишният — предложението от този месец е бъдеще', T.td(2, 'sal').textContent.indexOf('—') === 0 && T.td(2, 'sal').querySelector('.gr-sal-next').textContent === '933,40 · предложение', T.td(2, 'sal').textContent);
    if (who === 'admin') { T.db.sal.push(row(3, 900, OLD, { min_wage: true }), row(3, 1200, M1)); await T.w.grSalShow(); realClick(T.w, T.td(3, 'sal').querySelector('.gr-sal-edit'));
      ok('admin на стар месец: „✏️“ се попълва от днешната заплата, не от тази на екрана', /^900,00/.test(T.td(3, 'sal').textContent) && T.$('gr-sal-amount').value === '1 200,00' && !T.$('gr-sal-min').checked && T.$('gr-sal-from').value === NEXT, T.$('gr-sal-amount').value); }
    if (who === 'trz') ok('ТРЗ: смяната на месеца не отваря графика', T.n('load_month') === lm && T.w.grView === 'staff');
  }

  section('3. „➕ Нов служител“');
  const fillNew = async (T, sal, min) => { realClick(T.w, T.btn('Нов служител')); T.$('gr-sf-short').value = 'НОВ' + Math.random(); T.$('gr-sf-full').value = 'Нов Човек'; T.$('gr-sf-hired').value = YM + '-03'; T.$('gr-sf-sal').value = sal; T.$('gr-sf-sal-min').checked = !!min;
    return T.go(Array.from(T.$('gr-staff-modal').querySelectorAll('button')).filter(b => b.textContent === 'Запиши')[0]); };
  { const db = DB(), T = await open('manager', db); await T.pers(); const n = db.sal.length;
    const m = await fillNew(T, '950,5', true), s = db.staff[db.staff.length - 1], r = db.sal[n];
    ok('управителят: предложение от „Назначен на“, жълто; без право да сменя', m === 'Служителят е добавен.' && r.status === 'proposal' && r.amount === 950.5 && r.min_wage === true && r.valid_from === YM + '-03' && r.staff_id === s.id && /950,50 · предложение/.test(T.td(s.id, 'sal').textContent) && !T.td(s.id, 'sal').querySelector('button'), m + JSON.stringify(r));
    realClick(T.w, T.$('gr-st-' + s.id).querySelector('[onclick^="grStaffOpen"]')); ok('редакция: полето го няма', !!T.$('gr-staff-modal') && !T.$('gr-sf-sal')); T.w.closeModal('gr-staff-modal');
    const x = await T.w.grApi('salary_set', { staff_id: s.id, amount: 5000, valid_from: NEXT }), y = await T.w.grApi('salary_propose', { staff_id: s.id, amount: 5000 });
    ok('и сървърът отказва (403)', x.status === 403 && y.status === 403 && db.sal.length === n + 1);
    const k = db.staff.length; const bad = await fillNew(T, 'хиляда'); T.w.closeModal('gr-staff-modal'); const bad2 = await fillNew(T, '', true); T.w.closeModal('gr-staff-modal');
    ok('невалидна сума / „Мин. заплата“ без сума → отказ, човекът не е записан', /над 0/.test(bad) && /въведи и сумата/.test(bad2) && db.staff.length === k);
    await fillNew(T, ''); const z = db.staff[db.staff.length - 1];
    ok('без предложение — по желание: „—“ и „＋ Предложи“ (до 24 ч.)', db.staff.length === k + 1 && db.sal.length === n + 1 && /^— ＋ Предложи$/.test(T.td(z.id, 'sal').textContent));
  }
  { const db = DB(), T = await open('manager', db); await T.pers(); const n = db.sal.length; db.fail = true;
    const e = console.error; console.error = () => {}; const m = await fillNew(T, '950', true); console.error = e; const s = db.staff[db.staff.length - 1], mark = () => T.td(s.id, 'sal').querySelector('.gr-sal-fail');
    ok('заплатата не се записа: предупреждение, без „добавен“ като успех; маркер на реда', /ЗАПЛАТАТА НЕ Е ЗАПИСАНА/.test(m) && !/Служителят е добавен\.$/.test(m) && !!mark() && /не е записана — опитай пак/.test(mark().textContent), m);
    db.fail = false; realClick(T.w, mark()); ok('„опитай пак“ носи сумата; без дата за управителя', T.$('gr-sal-amount').value === '950,00' && T.$('gr-sal-min').checked && !T.$('gr-sal-from'));
    await T.go(T.$('gr-sal-save'));
    ok('…записва предложението; маркерът изчезва', db.sal.length === n + 1 && db.sal[n].status === 'proposal' && db.sal[n].valid_from === YM + '-03' && !mark() && /950,00 · предложение/.test(T.td(s.id, 'sal').textContent));
  }
  { const db = DB(), T = await open('admin', db); await T.pers(); await fillNew(T, '2000'); ok('admin: направо потвърдена', db.sal[db.sal.length - 1].status === 'confirmed' && db.sal[db.sal.length - 1].amount === 2000); }

  section('4. ЕГН — в колоната; отчетът по хора');
  { const db = DB(), T = await open('trz', db); await T.pers();
    realClick(T.w, T.td(1, 'egn').querySelector('.gr-egn-edit')); T.$('gr-egn-in').value = '7501020018'; await T.go(T.$('gr-egn-save'));
    ok('ТРЗ въвежда ЕГН → маска; пълното го няма', T.td(1, 'egn').querySelector('.gr-egn-mask').textContent === '••••••0018' && T.$('mod-grafik').innerHTML.indexOf('7501020018') < 0);
    const rep = async ym => { const r = await T.w.grApi('report_people', { month: ym }), m = T.w.grPeopleModel(r.data, ym), hd = T.w.GR_PEOPLE_HEAD, i = hd.indexOf('Заплата (нето, €)'); const o = {}; m.rows.forEach(x => { if (x.length !== hd.length) throw new Error('колони'); o[x[3]] = x.slice(i, i + 3).join('|'); }); return o; };
    const a = await rep(YM), b = await rep(NEXT.slice(0, 7));
    ok('отчетът: заплатата за месеца, мин. и статус', a['Служител 1'] === '1234.5|да|потвърдена' && a['Служител 2'] === '933.4||предложение' && a['Служител 3'] === '||', JSON.stringify(a));
    ok('…следващият месец — новата', b['Служител 1'] === '2222.22||потвърдена', JSON.stringify(b));
    const M = await open('manager', db); ok('управителят няма отчета', !M.w.grCanPeopleReport() && (await M.w.grApi('report_people', { month: YM })).status === 403);
  }

  section('5. Никъде другаде; схемата');
  { const db = DB(), T = await open('admin', db);
    for (const v of ['grid', 'changes', 'overview', 'att', 'shifts']) { T.w.grSetView(v); await T.wait(() => !/Зареждане/.test(T.$('mod-grafik').textContent)); ok(v + ' — без сума', !/1.?234,5|2.?222|933,4|Заплата/.test(T.$('mod-grafik').textContent)); }
    ok('load_month и overview — без сума', !/1234\.5|2222|933\.4|salary/.test(JSON.stringify([T.S.got.load_month, T.S.got.overview])));
    const js = fs.readdirSync(ROOT).filter(f => /\.js$/.test(f)); ok('само grafik.js пита за заплати; никой не чете таблицата', js.filter(f => /salary_list|salary_set/.test(rd(f))).join() === 'grafik.js' && !js.some(f => /grafik_staff_salary/.test(rd(f))));
    const up = rd('grafik-zaplati-schema.sql').replace(/--[^\n]*/g, ''), dn = rd('grafik-zaplati-schema-down.sql').replace(/--[^\n]*/g, '');
    ok('миграцията: RLS без политики, revoke, без grant; rollback', /enable row level security/.test(up) && /revoke all on table public\.grafik_staff_salary from public, anon, authenticated;/.test(up) && !/create policy|\bgrant\b/i.test(up) && /drop table if exists public\.grafik_staff_salary;/.test(dn));
    ok('не е в огледалото и в DELETE_ALLOWED', rd('tools/mirror-key/mirror-tables.txt').indexOf('grafik_staff_salary') < 0 && rd('tests/delete-tables-whitelist.test.js').indexOf('grafik_staff_salary') < 0);
    ok('сървърът не сменя и не трие редове', !/grafik_staff_salary"\)\.(update|delete|upsert)/.test(rd('supabase/functions/grafik-api/repo.ts')));
  }
  fs.rmSync(TMP, { recursive: true, force: true });
  report();
})();
