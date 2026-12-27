/* Работен график — бонусите по месец в „👥 Персонал“ и в отчета по хора (27.12.2026, сесия grafik-bonusi-etap-2; решения на
   Тенчо 24 и 27.12). Както grafik-zaplati.test.js: заявките минават през ИСТИНСКИЯ handler.ts върху база в паметта, часът е
   фиксиран. Правилата на сървъра поотделно (срок зима / лято, 409, одит) — handler.test.ts („бонус: …“). repo.ts — repo.chunk.test.ts;
   истинската таблица — само на живо. 
   МУТАЦИИ (27.12.2026, този файл + grafik-zaplati.test.js + handler.test.ts + repo.chunk.test.ts): 25, живи 0 — вкл. срокът <= → <,
   отказаните в сбора, ТРЗ пуснат да решава, одит в audit_log, двоен клик, ПИН без чистене, бутон скрит след срока. Само
   handler.test.ts хваща: ТРЗ да решава, чуждо / късно оттегляне, отказ без причина, извън снимката, складът да вижда; само
   grafik-zaplati.test.js — старите суми на новия месец (оцеля в първия кръг, тестът е допълнен).
   Списъкът на бонусите (27.12, сесия grafik-bonus-spisak-butoni; само този файл): 2, живи 0 — без по-широкия прозорец; бутоните без
   пренасяне. Видът (1600 и 375 px) е мерен в браузър, jsdom не смята лейаут.
   node tests/grafik-bonusi.test.js . */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), url = require('url'), nodeModule = require('module');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const rd = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));
const SETUP = Object.assign({}, F.setup, { season: 'З1', day_codes: [], extra_days: [], missing: [], sectors: [] });
const A = 'Враца', B = 'Шумен', STORES = [A, B, 'Централен офис'];
const P2 = n => String(n).padStart(2, '0');
const YM = '2026-11', PREV = '2026-10', CUR = '2026-12', NEXT = '2027-01';
/* Часът е фиксиран: сървърът и пропускът го получават отвън. 05.12.2026 — ноември е отворен; 07.12 00:00 по София — вече не е. */
const DEC5 = Date.parse('2026-12-05T10:00:00Z') / 1000, LAST = Date.parse('2026-12-06T21:59:59Z') / 1000, LATE = LAST + 1;
let NOW = DEC5;
const id = n => '00000000-0000-4000-8000-0000000000' + (10 + n);
const person = (n, store, o) => Object.assign({ id: id(n), store_name: store, short_name: 'С' + n, full_name: 'Служител ' + n, contract_title: 'Продавач', position: null, sector_id: null, sort_order: n, hours_per_day: 8,
  hired_on: null, left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false, created_by: 'x@temax.bg', created_at: '2026-01-01T00:00:00Z' }, o || {});
let API = null, TMP = null;
async function loadApi() {
  process.env.PORTAL_SESSION_SECRET = 'test-secret-' + 'x'.repeat(48);
  process.env.GRAFIK_EGN_KEY = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 7 + 3) % 256)).toString('base64');
  globalThis.Deno = { env: { get: k => process.env[k] } };
  TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tmax-grafik-bonusi-'));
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
const uid = n => 'b0000000-0000-4000-8000-0000000' + String(10000 + n);
const bon = (n, amount, status, o) => Object.assign({ id: uid(++seq), staff_id: id(n), month: YM + '-01', amount, reason: 'основание ' + amount, status, proposed_by: status === 'granted' ? null : 'm@temax.bg', proposed_at: status === 'granted' ? null : '2026-12-01T08:00:00Z',
  decided_by: status === 'proposed' ? null : 'a@temax.bg', decided_at: status === 'proposed' ? null : '2026-12-02T08:00:00Z', decide_note: status === 'rejected' ? 'извън бюджета' : null }, o || {});
function DB() {
  return { fail: false, audit: [], log: [], egn: {}, n: 0,
    staff: [person(1, A, { sector_id: '5ec00000-0000-4000-8000-000000000001' }), person(2, A), person(3, A), person(4, B), person(5, A, { left_on: '2026-10-31' })],
    sal: [row(1, 1000, '2026-01-01')],
    /* 1 — приет 100,10 + начислен 50,20 + отказан + оттеглен + чакащ 30; 2 — чакащ от друг; 3 — без; 4 — чужд обект; октомври — отделно. */
    bon: [bon(1, 100.1, 'accepted'), bon(1, 50.2, 'granted'), bon(1, 777, 'rejected'), bon(1, 888, 'withdrawn'), bon(1, 30, 'proposed'), bon(2, 40.4, 'proposed', { proposed_by: 'r@temax.bg' }), bon(4, 6543.21, 'granted'), bon(1, 12.34, 'granted', { month: '2026-10-01' })] };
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
    bonusDay: async () => '6', bonusMonth: async m => db.bon.filter(x => x.month === m).map(x => Object.assign({}, x)), bonusById: async i => Object.assign({}, db.bon.find(x => x.id === i)),
    bonusAdd: async r => { const x = Object.assign({ id: uid(++seq) }, r); db.bon.push(x); return x; },
    bonusUpdate: async (i, e, f) => { const x = db.bon.find(y => y.id === i); return x && x.status === e ? Object.assign(x, f) : null; },
    salaryAdd: async rows => { if (db.fail) throw new Error('базата'); const n = rows.map(r => Object.assign({ id: 'n' + (++seq) }, r)); db.sal.push(...n); return n; },
    audit: async e => { db.log.push(e); }, gAudit: async e => { db.audit.push(e); } };
}
async function open(who, db) {
  const user = USERS[who], S = { calls: [], got: {}, hold: null, busy: 0 };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user, data: {}, confirm: true, globals: { currentSession: 'x' } });
  h.w.localStorage.setItem('gr-official', '0');
  const session = await API.s.signSession({ uid: user.id, role: user.role, email: user.email }, NOW);
  const iat = JSON.parse(Buffer.from(session.split('.')[0], 'base64url').toString()).iat, pin = (await API.p.signPinToken(user.id, iat, NOW)).token;
  const orig = h.w.fetch;
  h.w.fetch = async function (u, init) {
    if (String(u).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const b = JSON.parse(init.body); S.calls.push(b); S.busy++;
    try {
    if (S.hold && S.hold[b.action]) await S.hold[b.action];
    const res = await API.h.handleGrafik(new Request('http://x/', { method: 'POST', body: JSON.stringify(Object.assign({}, b, { session, pin_token: pin })) }), () => repoOf(db), NOW);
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
const HEAD = 'Бонус · ноември';
(async () => {
  await loadApi();

  section('1. Кой какво вижда');
  const WANT = { admin: 1, trz: 1, manager: 1, regional: 1, viewer: 0 };
  for (const who of Object.keys(WANT)) {
    NOW = DEC5; const T = await open(who, DB()); await T.pers(); const hd = T.head(), all = () => T.$('mod-grafik').textContent;
    ok(who + ': колоната „' + HEAD + '“ — ' + (WANT[who] ? 'след заплатата' : 'няма'), WANT[who] ? hd.indexOf(HEAD) === hd.indexOf('Корекции') + 1 : !hd.some(x => /Бонус/.test(x)), hd.join('|'));
    ok(who + ': клетките са колкото заглавието', Array.from(T.d.querySelectorAll('#gr-staff tbody tr[id]')).every(r => r.cells.length === hd.length));
    ok(who + ': чужд обект и друг месец — не', !/6.?543|12,34/.test(all() + JSON.stringify(T.S.got.bonus_list || '')));
    if (!WANT[who]) { ok(who + ': не е и питал', !T.n('bonus_list') && !/100,10|150,30/.test(all())); continue; }
    ok(who + ': сборът — приети + начислени; отказани и оттеглени не влизат', T.td(1, 'bon').querySelector('.gr-bon-sum').textContent === '150,30 (отказани: 1)', T.td(1, 'bon').textContent);
    ok(who + ': чакащите — отдолу, в жълто; без бонуси — „—“', T.td(1, 'bon').querySelector('.gr-bon-wait').textContent === 'чака: 30,00' && /fef3c7/.test(T.td(1, 'bon').querySelector('.gr-bon-wait').getAttribute('style')) && /^—/.test(T.td(3, 'bon').textContent));
    ok(who + ': „✔ Приеми“ / „✕ Откажи“ — само admin', T.d.querySelectorAll('.gr-bon-ok').length === (who === 'admin' ? 2 : 0) && T.d.querySelectorAll('.gr-bon-no').length === (who === 'admin' ? 2 : 0));
    const add = T.td(3, 'bon').querySelector('.gr-bon-add'); ok(who + ': бутонът на реда', who === 'trz' ? !add : !add.disabled && add.textContent === (who === 'admin' ? '💰 Начисли' : '💰 Бонус'));
    ok(who + ': напуснал преди месеца — без бутон', !T.td(5, 'bon').querySelector('button'));
    realClick(T.w, T.td(1, 'bon').querySelector('.gr-bon-sum')); const rows = Array.from(T.d.querySelectorAll('#gr-bon-list tbody tr')), st = rows.map(r => r.cells[2].textContent).sort().join();
    ok(who + ': списъкът — петте, със статуса, кой и причината', st === 'начислен,отказан,оттеглен,предложен,приет' && rows.some(r => r.cells[4].textContent === 'извън бюджета' && /Управител/.test(r.cells[3].textContent) && /Теодор/.test(r.cells[3].textContent)), st);
    ok(who + ': „↩ Оттегли“ — само предложилият', T.d.querySelectorAll('.gr-bon-back').length === (who === 'manager' ? 1 : 0));
  }
  { const T = await open('admreg', DB()); await T.pers(); ok('admin с регион: своят обект — предлага, не решава', T.td(4, 'bon').querySelector('.gr-bon-add').textContent === '💰 Бонус' && !T.d.querySelector('.gr-bon-ok')); }

  section('2. Управителят: предложение, оттегляне, срокът');
  { NOW = LAST; const db = DB(), T = await open('manager', db); await T.pers(); const n = db.bon.length;
    realClick(T.w, T.td(3, 'bon').querySelector('.gr-bon-add')); T.$('gr-bon-amount').value = '0'; T.$('gr-bon-reason').value = 'х'; await T.go(T.$('gr-bon-save')); T.$('gr-bon-amount').value = '75,5'; T.$('gr-bon-reason').value = '  '; const m = await T.go(T.$('gr-bon-save'));
    ok('0 и без основание → отказ без заявка', T.n('bonus_propose') === 0 && /основанието/.test(m) && T.$('gr-bon-modal').classList.contains('open'));
    T.$('gr-bon-reason').value = 'извънреден <b>труд</b>'; let go; T.S.hold = { bonus_propose: new Promise(r => { go = r; }) }; realClick(T.w, T.$('gr-bon-save')); realClick(T.w, T.$('gr-bon-save')); go(); T.S.hold = null; await T.wait(() => /75,50/.test(T.td(3, 'bon').textContent));
    const b = db.bon[n]; ok('двоен клик → едно предложение за показания месец; в жълто, не в сбора', T.n('bonus_propose') === 1 && db.bon.length === n + 1 && b.month === YM + '-01' && b.amount === 75.5 && b.status === 'proposed' && b.proposed_by === 'm@temax.bg' && T.td(3, 'bon').querySelector('.gr-bon-sum').textContent === '—' && !T.$('gr-bon-modal').classList.contains('open'));
    realClick(T.w, T.td(3, 'bon').querySelector('.gr-bon-sum')); ok('основанието е екранирано', !T.d.querySelector('#gr-bon-list td b') && /<b>труд/.test(T.$('gr-bon-list').textContent));
    await T.go(T.d.querySelector('#gr-bon-list .gr-bon-back')); ok('„↩ Оттегли“ → „оттеглен“, без триене; отвореният списък се обновява', b.status === 'withdrawn' && db.bon.length === n + 1 && /оттеглен/.test(T.$('gr-bon-list').textContent) && !T.d.querySelector('#gr-bon-list .gr-bon-back') && !T.td(3, 'bon').querySelector('.gr-bon-wait'));
    const x = await T.w.grApi('bonus_decide', { id: db.bon[4].id, decision: 'accept' }), y = await T.w.grApi('bonus_grant', { staff_id: id(3), month: YM, amount: 5, reason: 'х' }), z = await T.w.grApi('bonus_propose', { staff_id: id(4), month: YM, amount: 5, reason: 'х' });
    ok('сървърът: не решава, не начислява, чужд обект — 403 / 403 / 404', [x.status, y.status, z.status].join() === '403,403,404' && db.bon.length === n + 1);
    realClick(T.w, T.td(3, 'bon').querySelector('.gr-bon-add')); T.$('gr-bon-amount').value = '10'; T.$('gr-bon-reason').value = 'късно'; NOW = LATE; const late = await T.go(T.$('gr-bon-save'));
    ok('отворен преди срока, изпратен след него → отказ с текст; бутонът става сив', /Срокът/.test(late) && db.bon.length === n + 1 && T.td(3, 'bon').querySelector('.gr-bon-add').disabled);
  }
  for (const [t, open_] of [[LAST, true], [LATE, false]]) for (const who of ['manager', 'regional']) { NOW = t; const db = DB(), T = await open(who, db); await T.pers(); const a = T.td(3, 'bon').querySelector('.gr-bon-add');
    ok(who + (open_ ? ': 06.12 23:59:59 — бутонът работи' : ': 07.12 00:00 — сив, „срокът е до 6-то“, не се крие'), !!a && a.disabled === !open_ && /срокът е до 6-то/.test(a.textContent) === !open_, a && a.textContent);
    if (!open_) { realClick(T.w, T.td(1, 'bon').querySelector('.gr-bon-sum')); ok(who + ': след срока — без „↩ Оттегли“; списъкът се вижда', !T.d.querySelector('.gr-bon-back') && T.d.querySelectorAll('#gr-bon-list tbody tr').length === 5); } }

  section('3. Admin: решение, начисляване без срок, корекция');
  { NOW = LATE + 40 * 86400; const db = DB(), T = await open('admin', db); await T.pers(); const n = db.bon.length;
    await T.go(T.td(1, 'bon').querySelector('.gr-bon-ok')); ok('„✔ Приеми“ след срока → в сбора', db.bon[4].status === 'accepted' && /^180,30/.test(T.td(1, 'bon').textContent) && !T.td(1, 'bon').querySelector('.gr-bon-wait'), T.td(1, 'bon').textContent);
    realClick(T.w, T.td(2, 'bon').querySelector('.gr-bon-no')); const e = await T.go(T.$('gr-bon-rej')); ok('отказ без причина → не тръгва', /причината/.test(e) && db.bon[5].status === 'proposed' && !db.audit.some(x => x.event === 'grafik_bonus_reject'));
    T.$('gr-bon-note').value = 'няма основание'; await T.go(T.$('gr-bon-rej')); ok('отказ с причина', db.bon[5].status === 'rejected' && db.bon[5].decide_note === 'няма основание' && T.td(2, 'bon').querySelector('.gr-bon-sum').textContent === '— (отказани: 1)');
    realClick(T.w, T.td(1, 'bon').querySelector('.gr-bon-sum')); const r = Array.from(T.d.querySelectorAll('#gr-bon-list tbody tr')).filter(x => x.cells[0].textContent === '50,20')[0];
    realClick(T.w, r.querySelector('.gr-bon-no')); T.$('gr-bon-note').value = 'грешна сума'; await T.go(T.$('gr-bon-rej')); ok('корекция: начисленият се отказва → излиза от сбора', db.bon[1].status === 'rejected' && /^130,10/.test(T.td(1, 'bon').textContent));
    realClick(T.w, T.td(1, 'bon').querySelector('.gr-bon-add')); T.$('gr-bon-amount').value = '52'; T.$('gr-bon-reason').value = 'верният'; await T.go(T.$('gr-bon-save')); ok('…и се начислява верният, без предложил', db.bon.length === n + 1 && db.bon[n].status === 'granted' && db.bon[n].proposed_by === null && /^182,10/.test(T.td(1, 'bon').textContent));
    ok('одитът — grafik_audit; audit_log (публичен) — нищо', !db.log.length && db.audit.filter(x => /^grafik_bonus_/.test(x.event)).length === 4);
    db.bon.push(bon(3, 9, 'proposed')); await T.w.grBonShow(); db.bon[n + 1].status = 'withdrawn'; const c = await T.go(T.td(3, 'bon').querySelector('.gr-bon-ok')); ok('оттеглен междувременно → „с друг статус“, екранът се обновява', /друг статус/.test(c) && db.bon[n + 1].status === 'withdrawn' && !T.td(3, 'bon').querySelector('.gr-bon-ok'));
    realClick(T.w, T.td(1, 'bon').querySelector('.gr-bon-add')); T.$('gr-bon-amount').value = '4321'; T.w.grPinLock(); ok('заключване по ПИН: сумите излизат', !/182,10|130,10|верният/.test(T.d.body.textContent) && !Array.from(T.d.querySelectorAll('input')).some(i => /4321/.test(i.value)));
  }

  section('3б. Прозорецът със списъка: бутоните се виждат');
  for (const who of ['admin', 'manager', 'trz']) { NOW = DEC5; const T = await open(who, DB()); await T.pers(); realClick(T.w, T.td(1, 'bon').querySelector('.gr-bon-sum'));
    const m = T.d.querySelector('#gr-bon-list-modal .modal'), rows = Array.from(T.d.querySelectorAll('#gr-bon-list tbody tr'));
    ok(who + ': прозорецът е 760 px, без да сменя max-width: 95vw', !!m && m.style.width === '760px' && !m.style.maxWidth);
    ok(who + ': бутоните се пренасят, колоната им стои вдясно при скрол', rows.length === 5 && rows.every(r => { const c = r.cells[r.cells.length - 1], b = c.firstElementChild; return c.style.whiteSpace !== 'nowrap' && c.style.position === 'sticky' && c.style.right === '0px' && !!b && b.style.display === 'flex' && b.style.flexWrap === 'wrap' && c.querySelectorAll('button').length === b.children.length; }));
    const got = rows.map(r => r.cells[2].textContent + ':' + Array.from(r.cells[5].querySelectorAll('button')).map(b => b.textContent).join('+')).join('|');
    const E = { admin: ['✕ Откажи', '✕ Откажи', '', '', '✔ Приеми+✕ Откажи'], manager: ['', '', '', '', '↩ Оттегли'], trz: ['', '', '', '', ''] }[who];
    ok(who + ': бутоните са по правилата', rows.map(r => Array.from(r.cells[5].querySelectorAll('button')).map(b => b.textContent).join('+')).join('|') === E.join('|'), got);
    if (who === 'admin') { realClick(T.w, rows[4].querySelector('.gr-bon-no')); const o = T.d.querySelector('#gr-bon-rej-modal .modal'); ok('другите прозорци са с обичайната ширина', !!o && !o.getAttribute('style')); }
    if (process.env.BON_HTML) fs.writeFileSync(process.env.BON_HTML + who + '.html', '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' + (rd('index.html').match(/<style>[\s\S]*?<\/style>/g) || []).join('').replace(/<\/?style>/g, '') + '</style>' + T.$('gr-bon-list-modal').outerHTML);
  }

  section('4. Смяна на месеца');
  for (const who of ['manager', 'trz']) { NOW = DEC5; const T = await open(who, DB()); await T.pers();
    const go = async (t, ym) => { realClick(T.w, T.btn(t)); await T.wait(() => T.w.grMonth === ym && T.ready() && !!T.$('gr-st-' + id(1))); };
    await go('◀', PREV); ok(who + ': октомври — неговият бонус, заглавието се сменя', T.head().indexOf('Бонус · октомври') > 0 && T.td(1, 'bon').querySelector('.gr-bon-sum').textContent === '12,34' && !/150,30/.test(T.$('mod-grafik').textContent), T.td(1, 'bon').textContent);
    if (who === 'manager') ok('…срокът му е минал', T.td(1, 'bon').querySelector('.gr-bon-add').disabled);
    await go('▶', YM); await go('▶', CUR); ok(who + ': декември — без бонуси' + (who === 'manager' ? ', предлага се' : ''), /^—/.test(T.td(1, 'bon').textContent) && (who === 'trz' || !T.td(1, 'bon').querySelector('.gr-bon-add').disabled));
    await go('▶', NEXT); ok(who + ': бъдещ месец — без бутон', !T.td(1, 'bon').querySelector('button')); }

  section('5. Отчетът по хора; никъде другаде; схемата');
  { NOW = DEC5; const db = DB(), T = await open('trz', db), hd = T.w.GR_PEOPLE_HEAD, i = hd.indexOf('Бонус (нето, €)'), r = await T.w.grApi('report_people', { month: YM }), by = {}; T.w.grPeopleModel(r.data, YM).rows.forEach(x => { by[x[3]] = x; });
    ok('колоните: след статуса на заплатата, преди „Бележка“', hd.slice(i - 1).join('|') === 'Статус на заплатата|Бонус (нето, €)|Чакащи предложения (€)|Основание|Бележка');
    ok('приети + начислени; чакащите отделно; основанията; отказаните ги няма', by['Служител 1'].slice(i, i + 3).join('|') === '150.3|30|основание 100.1; основание 50.2; чака: основание 30' && by['Служител 2'].slice(i, i + 3).join('|') === '|40.4|чака: основание 40.4' && by['Служител 3'].slice(i, i + 3).join('|') === '||', JSON.stringify([by['Служител 1'].slice(i), by['Служител 2'].slice(i)]));
    const d = JSON.parse(JSON.stringify(r.data)); d.bonus['x9'] = { sum: 70, pending: 0, reason: 'р' }; d.bonus_extra = [{ staff_id: 'x9', store: A, company: 'Дружество', official_store: null, full_name: 'Добавен Късно', contract_title: 'Касиер', hours_per_day: 8 }];
    const m = T.w.grPeopleModel(d, YM), e = m.rows.filter(x => x[3] === 'Добавен Късно')[0]; ok('човек извън снимката — отделен ред с бонуса и бележка', !!e && e.length === hd.length && e[2] === A && e[i] === 70 && e[hd.length - 1] === 'няма го в подадения график' && m.rows.every((x, k) => x[0] === k + 1));
    d.bonus_extra[0].store = 'Склад без правилник'; const w = T.w.grPeopleModel(d, YM).rows.filter(x => x[3] === 'Добавен Късно')[0]; ok('…от обект извън отчета — с вярната причина и дружеството', w[1] === 'Дружество' && /^обектът не е в отчета/.test(w[hd.length - 1]));
    const a = await open('admin', db); for (const v of ['grid', 'changes', 'overview', 'att', 'shifts']) { a.w.grSetView(v); await a.wait(() => !/Зареждане/.test(a.$('mod-grafik').textContent)); ok(v + ' — без бонус', !/Бонус|150,3|100,1|6.?543/.test(a.$('mod-grafik').textContent)); }
    ok('load_month и overview — без бонус', !!a.S.got.load_month && !/bonus|100\.1|50\.2/.test(JSON.stringify([a.S.got.load_month, a.S.got.overview])));
    const js = fs.readdirSync(ROOT).filter(f => /\.js$/.test(f)); ok('само grafik.js пита за бонуси; никой не чете таблицата', js.filter(f => /bonus_list|bonus_grant/.test(rd(f))).join() === 'grafik.js' && !js.some(f => /grafik_staff_bonus/.test(rd(f))));
    const up = rd('grafik-bonusi-schema.sql').replace(/--[^\n]*/g, ''), dn = rd('grafik-bonusi-schema-down.sql').replace(/--[^\n]*/g, '');
    ok('миграцията: RLS без политики, revoke, без grant, без cascade; rollback', /enable row level security/.test(up) && /revoke all on table public\.grafik_staff_bonus from public, anon, authenticated;/.test(up) && !/create policy|\bgrant\b|cascade/i.test(up) && /drop table if exists public\.grafik_staff_bonus;/.test(dn) && /grafik_bonus_deadline_day/.test(dn));
    ok('не е в огледалото и в DELETE_ALLOWED; сървърът не трие', rd('tools/mirror-key/mirror-tables.txt').indexOf('grafik_staff_bonus') < 0 && rd('tests/delete-tables-whitelist.test.js').indexOf('grafik_staff_bonus') < 0 && !/grafik_staff_bonus"\)\.(delete|upsert)/.test(rd('supabase/functions/grafik-api/repo.ts')));
  }
  fs.rmSync(TMP, { recursive: true, force: true });
  report();
})();
