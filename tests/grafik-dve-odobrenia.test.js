/* Работен график — две одобрения (решение на Тенчо 16.12.2026).
   draft → submitted („📤 Подай“) → approved_regional (регионалният одобрява РАБОТНИЯ; admin — също)
   → approved (ТРЗ одобрява ОФИЦИАЛНИЯ и присъствената; admin — също, но поотделно).
   Връщане с коментар: от submitted — регионален / admin; от approved_regional (и approved) — ТРЗ / admin.
   ТРЗ на подаден: „✔ Одобри“ се вижда НЕАКТИВЕН с title „чака одобрението на регионалния“ (правило 11).
   grafik-api е фалшив сървър в паметта с правилата на handler.ts (там — handler.test.ts, Deno);
   тук — какво вижда и натиска всеки: управител, регионален, ТРЗ, admin; обзорът „🏬 Обекти“; телефонът.
   node tests/grafik-dve-odobrenia.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const ET = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'));
const SETUP = ET.setups['2026-11'];

const MGR = { id: 'u-mgr', email: 'mgr.k@temax.bg', display_name: 'Управител Кърджали', role: 'manager', store_name: 'Кърджали' };
const REG = { id: 'u-reg', email: 'reg.sh@temax.bg', display_name: 'Регионален Шумен', role: 'accounting', store_name: 'Централен офис', is_regional: true, assigned_stores: ['Шумен'] };
const TRZ = { id: 'u-trz', email: 'trz@temax.bg', display_name: 'ТРЗ', role: 'admin', store_name: 'Централен офис' };
const ADM = { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };
const STORES = ['Кърджали', 'Шумен'];

function makeServer(statuses) {
  const S = { calls: [], months: {} };
  STORES.forEach((st, i) => {
    S.months[st] = { id: 'm-' + i, store_name: st, month: '2026-11-01', status: statuses[st], submitted_by_name: 'Подал ' + st, submitted_at: '2026-11-02T10:00:00Z',
      snapshot: { rows: [], header: {} }, regional_approved_by_name: null, regional_approved_at: null, approved_by_name: null, approved_at: null };
    if (statuses[st] === 'approved_regional' || statuses[st] === 'approved') Object.assign(S.months[st], { regional_approved_by_name: 'Регионален Шумен', regional_approved_at: '2026-11-04T08:00:00Z' });
    if (statuses[st] === 'approved') Object.assign(S.months[st], { approved_by_name: 'ТРЗ', approved_at: '2026-11-05T08:00:00Z' });
  });
  // Правилата — копие на handler.ts (canEdit / canReturn / canApproveRegionalMonth / canApproveMonth).
  const kind = u => u.email === TRZ.email ? 'trz' : u.is_regional ? 'regional' : u.role === 'admin' ? 'admin' : 'manager';
  const own = u => kind(u) === 'regional' ? u.assigned_stores : kind(u) === 'manager' ? [u.store_name] : kind(u) === 'admin' ? STORES : [];
  const read = u => kind(u) === 'trz' || kind(u) === 'admin' ? STORES : own(u);
  const filed = st => st === 'submitted' || st === 'approved_regional' || st === 'approved';
  const canEdit = (u, st) => own(u).indexOf(st) >= 0;
  S.canReturn = (u, st, mo) => !!mo && filed(mo.status) && (kind(u) === 'admin' || (kind(u) === 'trz' && mo.status !== 'submitted') ||
    (kind(u) === 'regional' && mo.status === 'submitted' && canEdit(u, st)));
  S.canReg = (u, st, mo) => !!mo && mo.status === 'submitted' && (kind(u) === 'admin' || (kind(u) === 'regional' && canEdit(u, st)));
  S.canTrz = (u, mo) => !!mo && mo.status === 'approved_regional' && (kind(u) === 'trz' || kind(u) === 'admin');
  const ovRow = (u, st) => {
    const mo = S.months[st];
    return { store: st, company: 'Дружество', status: mo.status, submitted_at: filed(mo.status) ? mo.submitted_at : null, submitted_by_name: filed(mo.status) ? mo.submitted_by_name : null,
      rows: 0, reopened: mo.reopened || null, approved_at: mo.status === 'approved' ? mo.approved_at : null, approved_by_name: mo.status === 'approved' ? mo.approved_by_name : null,
      regional_approved_at: mo.regional_approved_at, regional_approved_by_name: mo.regional_approved_by_name,
      can_approve_regional: S.canReg(u, st, mo), can_approve: S.canTrz(u, mo), can_return: S.canReturn(u, st, mo),
      staff: 0, active: 0, can_edit: canEdit(u, st), last_at: null, last_by: null, off_norm: filed(mo.status) ? [] : null, changes: filed(mo.status) ? 0 : null, changes_open: filed(mo.status) ? 0 : null };
  };
  const step = (u, b, act) => {
    const results = (b.stores || [b.store]).map(st => {
      const mo = S.months[st];
      if (act === 'approve_regional') {
        if (kind(u) === 'regional' && !canEdit(u, st)) return { store: st, ok: false, reason: 'forbidden', message: 'Не е ваш обект.' };
        if (!mo || mo.status !== 'submitted') return { store: st, ok: false, reason: 'not_submitted', message: 'Графикът не е подаден.' };
        Object.assign(mo, { status: 'approved_regional', regional_approved_by_name: u.display_name, regional_approved_at: '2026-11-06T08:00:00Z' });
      } else {
        if (mo && mo.status === 'submitted') return { store: st, ok: false, reason: 'needs_regional', message: 'Чака одобрението на регионалния.' };
        if (!mo || mo.status !== 'approved_regional') return { store: st, ok: false, reason: 'not_submitted', message: 'Графикът не е подаден.' };
        Object.assign(mo, { status: 'approved', approved_by_name: u.display_name, approved_at: '2026-11-07T08:00:00Z' });
      }
      return { store: st, ok: true };
    });
    return { status: 200, body: { ok: true, results, approved: results.filter(r => r.ok).length } };
  };
  S.handle = (u, b) => {
    S.calls.push(Object.assign({ who: u.email }, b));
    const k = kind(u);
    switch (b.action) {
      case 'me': return { status: 200, body: { ok: true, kind: k, name: u.display_name, email: u.email, unlocked: true, pin: { state: 'set' },
        can_admin: k === 'admin', can_reopen: k === 'admin' || k === 'regional', can_approve: k === 'trz' || k === 'admin', can_approve_regional: k === 'admin' || k === 'regional',
        stores: read(u).map(n => ({ name: n, can_edit: canEdit(u, n), in_scope: true })) } };
      case 'overview': return { status: 200, body: { ok: true, month: '2026-11-01', stores: read(u).map(st => ovRow(u, st)), no_company: [] } };
      case 'load_month': {
        const mo = S.months[b.store];
        if (read(u).indexOf(b.store) < 0) return { status: 403, body: { ok: false, reason: 'forbidden_store', message: 'Нямате достъп до този обект.' } };
        return { status: 200, body: { ok: true, store: b.store, month: '2026-11-01', days: 30, status: mo.status, month_row: Object.assign({}, mo),
          can_edit: canEdit(u, b.store) && mo.status === 'draft', can_reopen: false,
          can_approve_regional: S.canReg(u, b.store, mo), can_approve: S.canTrz(u, mo), can_return: S.canReturn(u, b.store, mo),
          reopened: mo.reopened || null, staff: [], rows: [], prev_rows: [], prev_month: null,
          setup: Object.assign({}, SETUP, { missing: [], extra_days: [], sectors: [], season_label: 'Зима 1' }) } };
      }
      case 'approve_regional':
        if (!(k === 'regional' || k === 'admin')) return { status: 403, body: { ok: false, reason: 'forbidden', message: 'Работния график одобряват регионалният и admin.' } };
        return step(u, b, 'approve_regional');
      case 'approve':
        if (!(k === 'trz' || k === 'admin')) return { status: 403, body: { ok: false, reason: 'forbidden', message: 'Одобряват ТРЗ и admin.' } };
        return step(u, b, 'approve');
      case 'return': {
        const mo = S.months[b.store];
        if (!S.canReturn(u, b.store, mo)) return { status: 403, body: { ok: false, reason: 'forbidden', message: 'Нямате права да връщате графика на този обект.' } };
        Object.assign(mo, { status: 'draft', reopened: { at: '2026-11-08T09:30:00Z', by_name: u.display_name, comment: b.comment },
          regional_approved_by_name: null, regional_approved_at: null, approved_by_name: null, approved_at: null });
        return { status: 200, body: { ok: true, status: 'draft', comment: b.comment, mail: { to: 2, ok: true } } };
      }
      case 'changes_list': return { status: 200, body: { ok: true, rows: [], names: {}, trip_stores: [] } };
      case 'staff_list': return { status: 200, body: { ok: true, staff: [] } };
      default: return { status: 200, body: { ok: true } };
    }
  };
  return S;
}
function env(user, S, opts) {
  opts = opts || {};
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') >= 0) {
      const r = S.handle(user, JSON.parse(init.body));
      return Promise.resolve({ ok: r.status < 400, status: r.status, json: () => Promise.resolve(r.body) });
    }
    return orig.apply(this, arguments);
  };
  h.w.matchMedia = q => ({ matches: !!opts.mobile && /max-width:\s*767px/.test(q) });
  h.w.grMonth = '2026-11';
  h.S = S;
  return h;
}
const mod = h => h.doc.getElementById('mod-grafik');
const btnT = (root, t) => root ? Array.from(root.querySelectorAll('button')).filter(b => b.textContent.indexOf(t) >= 0)[0] : null;
const ovRow = (h, st) => Array.from(h.doc.querySelectorAll('#gr-ov-tbl tbody tr')).filter(tr => tr.querySelector('b') && tr.querySelector('b').textContent === st)[0];
const calls = (h, a) => h.S.calls.filter(c => c.action === a);
async function open(h, store) {
  await guard('loadGrafik() не хвърля', () => h.w.loadGrafik()); await ticks(6);
  // ТРЗ тръгва от „🏬 Обекти“ (без зареден месец) — графикът се отваря изрично, както „Отвори →“.
  if (h.w.grView !== 'grid') h.w.grView = 'grid';
  if (store && (h.w.grStore !== store || !h.w.grData)) { h.w.grStore = store; await h.w.grLoadMonth(); await ticks(6); }
  else h.w.grRender();
}
async function overview(h) { realClick(h.w, btnT(mod(h), 'Обекти')); await ticks(6); }

(async () => {
  section('1. Управител: подаден — „чака регионалния“, без бутони за одобрение; след регионалния — заключен');
  {
    const S = makeServer({ 'Кърджали': 'submitted', 'Шумен': 'submitted' });
    const m = env(MGR, S); await open(m, 'Кърджали');
    const st = m.doc.getElementById('gr-status');
    ok('баджът: „✔ Подаден от … — чака регионалния“, title с кой и кога', !!st && /✔ Подаден от Подал Кърджали.*— чака регионалния/.test(st.textContent) &&
      /Подаден от Подал Кърджали/.test(st.getAttribute('title')) && /Чака одобрението на регионалния/.test(st.getAttribute('title')), st && st.textContent + ' | ' + (st && st.getAttribute('title')));
    ok('без „✔ Одобри работния“, „✔ Одобри“, „↩ Върни“ и без „📤 Подай“', !m.doc.getElementById('gr-approve-reg-btn') && !m.doc.getElementById('gr-approve-btn') && !m.doc.getElementById('gr-return-btn') && !btnT(mod(m), 'Подай'));
    S.months['Кърджали'].status = 'approved_regional'; Object.assign(S.months['Кърджали'], { regional_approved_by_name: 'Админ', regional_approved_at: '2026-11-06T08:00:00Z' });
    await m.w.grLoadMonth(); await ticks(6);
    const st2 = m.doc.getElementById('gr-status');
    ok('approved_regional: „✔ Одобрен от регионалния (Админ · …) — чака ТРЗ“; title — двете стъпки', /✔ Одобрен от регионалния \(Админ · 06\.11\.2026\) — чака ТРЗ/.test(st2.textContent) &&
      /Одобрен от регионалния — Админ/.test(st2.getAttribute('title')) && /Чака одобрението на ТРЗ/.test(st2.getAttribute('title')), st2.textContent);
    ok('управителят не пише: без „📤 Подай“, can_edit — не; „Промени“ / присъствената — както при подаден (grFiled)', !btnT(mod(m), 'Подай') && !m.w.grCanEdit() && m.w.grFiled() === true &&
      calls(m, 'changes_list').length > 0);
  }

  section('2. Регионален: „✔ Одобри работния“ на своя подаден; чужд обект — отказ от сървъра; връщане само от подаден');
  {
    const S = makeServer({ 'Кърджали': 'submitted', 'Шумен': 'submitted' });
    const r = env(REG, S); await open(r, 'Шумен');
    const b = r.doc.getElementById('gr-approve-reg-btn');
    ok('Шумен (свой, подаден): „✔ Одобри работния“ и „↩ Върни с коментар“; без „✔ Одобри“ (стъпка 2)', !!b && /Одобри работния/.test(b.textContent) && !!r.doc.getElementById('gr-return-btn') && !r.doc.getElementById('gr-approve-btn'));
    realClick(r.w, b); await ticks(8);
    const c = calls(r, 'approve_regional').slice(-1)[0];
    ok('клик → approve_regional { stores: [Шумен], month: 2026-11 }', !!c && JSON.stringify(c.stores) === '["Шумен"]' && c.month === '2026-11', JSON.stringify(c));
    ok('→ баджът „Одобрен от регионалния … — чака ТРЗ“; бутоните изчезват (и „↩ Върни“ — вече е на ТРЗ)', /Одобрен от регионалния \(Регионален Шумен/.test(r.doc.getElementById('gr-status').textContent) &&
      !r.doc.getElementById('gr-approve-reg-btn') && !r.doc.getElementById('gr-return-btn') && r.calls.toast.some(x => /Одобрени от регионалния: 1/.test(x)), r.doc.getElementById('gr-status').textContent);
    ok('нито едно approve (стъпка 2) от регионалния', calls(r, 'approve').length === 0);
    // Чужд обект — сървърът отказва за него (и в масовото), браузърът казва защо.
    await r.w.grApprove(['Кърджали'], 'approve_regional'); await ticks(4);
    ok('Кърджали (чужд) → „Нищо не е одобрено: Кърджали (Не е ваш обект.)“; Кърджали остава подаден', r.calls.toast.some(x => /Нищо не е одобрено: Кърджали \(Не е ваш обект\.\)/.test(x)) && S.months['Кърджали'].status === 'submitted',
      r.calls.toast.slice(-1)[0]);
    // Обзорът на регионалния — само своите; „чакат мен“ — 0 след одобрението.
    await overview(r);
    ok('обзор: само Шумен, „✔ Одобрен от регионалния — чака ТРЗ“, без бутони; „0 чакат мен“ не се показва', !ovRow(r, 'Кърджали') && /Одобрен от регионалния — чака ТРЗ/.test(ovRow(r, 'Шумен').textContent) &&
      !btnT(ovRow(r, 'Шумен'), 'Одобри') && !btnT(ovRow(r, 'Шумен'), 'Върни') && !r.doc.getElementById('gr-ov-mine'), ovRow(r, 'Шумен') && ovRow(r, 'Шумен').textContent);
    // Връщане от подаден — регионалният може.
    const S2 = makeServer({ 'Кърджали': 'submitted', 'Шумен': 'submitted' });
    const r2 = env(REG, S2); await open(r2, 'Шумен');
    realClick(r2.w, r2.doc.getElementById('gr-return-btn')); await ticks(1);
    r2.doc.getElementById('gr-return-text').value = 'Поправи Иван на 05.11';
    realClick(r2.w, r2.doc.getElementById('gr-return-send')); await ticks(8);
    ok('регионален „↩ Върни с коментар“ на подаден → return; Шумен е чернова с коментара', calls(r2, 'return').length === 1 && S2.months['Шумен'].status === 'draft' && !!r2.doc.getElementById('gr-return-banner'));
  }

  section('3. ТРЗ: подаден — „✔ Одобри“ НЕАКТИВЕН с причината; одобрен от регионалния — одобрява; връща от approved_regional');
  {
    const S = makeServer({ 'Кърджали': 'submitted', 'Шумен': 'approved_regional' });
    const t = env(TRZ, S); await open(t, 'Кърджали');
    const b = t.doc.getElementById('gr-approve-btn');
    ok('Кърджали (подаден): „✔ Одобри“ се вижда, disabled, title „чака одобрението на регионалния“; без „↩ Върни“', !!b && b.disabled === true && b.getAttribute('title') === 'чака одобрението на регионалния' &&
      !t.doc.getElementById('gr-return-btn'), b ? b.outerHTML : [t.w.grView, t.w.grStore, t.w.grData && t.w.grData.status, t.w.grMe && t.w.grMe.kind, t.w.grMe && t.w.grMe.can_approve, Array.from(t.doc.querySelectorAll('#mod-grafik button')).map(x => x.textContent).join('|')].join(' · '));
    b.click(); await ticks(4);                          // disabled — браузърът не пуска click; и без onclick
    await t.w.grApproveOne(); await ticks(4);
    ok('клик на неактивния (без onclick) / grApproveOne() → нула заявки approve', !b.getAttribute('onclick') && calls(t, 'approve').length === 0);
    // Ако все пак стигне до сървъра (стар браузър) — отказ needs_regional.
    await t.w.grApprove(['Кърджали']); await ticks(4);
    ok('прав approve за подаден → сървърът: „Чака одобрението на регионалния“; Кърджали остава подаден', t.calls.toast.some(x => /Кърджали \(Чака одобрението на регионалния\.\)/.test(x)) && S.months['Кърджали'].status === 'submitted');
    // Обзорът.
    await overview(t);
    const rk = ovRow(t, 'Кърджали'), rs = ovRow(t, 'Шумен');
    ok('обзор: Кърджали „✔ Подаден — чака регионалния“, неактивен „✔ Одобри“, без отметка; Шумен „чака ТРЗ“ — активен „✔ Одобри“, с отметка',
      /Подаден — чака регионалния/.test(rk.textContent) && btnT(rk, 'Одобри').disabled === true && !rk.querySelector('input.gr-ov-sel') &&
      /чака ТРЗ/.test(rs.textContent) && btnT(rs, 'Одобри').disabled === false && !!rs.querySelector('input.gr-ov-sel'), rk.innerHTML.slice(0, 300));
    ok('броячите: „0 одобрени · 1 чакат ТРЗ · 1 чакат регионалния“ и „· 1 чакат мен“', /0 одобрени · 1 чакат ТРЗ · 1 чакат регионалния/.test(t.doc.getElementById('gr-ov-sum').textContent) &&
      /1 чакат мен/.test(t.doc.getElementById('gr-ov-mine').textContent), t.doc.getElementById('gr-ov-sum').textContent);
    // Филтърът.
    const f = t.doc.getElementById('gr-ov-filter'); f.value = 'approved_regional'; t.w.eval('(function(){' + f.getAttribute('onchange') + '})').call(f); await ticks(1);
    ok('филтър „Чакат ТРЗ“ → само Шумен', !ovRow(t, 'Кърджали') && !!ovRow(t, 'Шумен'));
    const f2 = t.doc.getElementById('gr-ov-filter'); f2.value = 'mine'; t.w.eval('(function(){' + f2.getAttribute('onchange') + '})').call(f2); await ticks(1);
    ok('филтър „Чакат мен“ → само Шумен', !ovRow(t, 'Кърджали') && !!ovRow(t, 'Шумен'));
    const f3 = t.doc.getElementById('gr-ov-filter'); f3.value = 'submitted'; t.w.eval('(function(){' + f3.getAttribute('onchange') + '})').call(f3); await ticks(1);
    ok('филтър „Чакат регионалния“ → само Кърджали', !!ovRow(t, 'Кърджали') && !ovRow(t, 'Шумен'));
    const f4 = t.doc.getElementById('gr-ov-filter'); f4.value = 'all'; t.w.eval('(function(){' + f4.getAttribute('onchange') + '})').call(f4); await ticks(1);
    realClick(t.w, btnT(ovRow(t, 'Шумен'), 'Одобри')); await ticks(8);
    const a = calls(t, 'approve').slice(-1)[0];
    ok('Шумен „✔ Одобри“ от реда → approve { stores: [Шумен] } → „✔✔ Одобрен“, title — двете стъпки', !!a && JSON.stringify(a.stores) === '["Шумен"]' && S.months['Шумен'].status === 'approved' &&
      /✔✔ Одобрен/.test(ovRow(t, 'Шумен').textContent) && /Одобрен от регионалния — Регионален Шумен[\s\S]*Одобрен от ТРЗ — ТРЗ/.test(ovRow(t, 'Шумен').querySelector('.gr-ov-st').getAttribute('title')),
      ovRow(t, 'Шумен').querySelector('.gr-ov-st').getAttribute('title'));
    // Връщане от approved_regional (ТРЗ) — писмото е на сървъра.
    const S3 = makeServer({ 'Кърджали': 'approved_regional', 'Шумен': 'submitted' });
    const t3 = env(TRZ, S3); await open(t3, 'Кърджали');
    ok('ТРЗ на approved_regional: „✔ Одобри“ (активен) и „↩ Върни с коментар“', !!t3.doc.getElementById('gr-approve-btn') && !t3.doc.getElementById('gr-approve-btn').disabled && !!t3.doc.getElementById('gr-return-btn'));
    realClick(t3.w, t3.doc.getElementById('gr-return-btn')); await ticks(1);
    t3.doc.getElementById('gr-return-text').value = 'Официалният на Иван — 168 ч.';
    realClick(t3.w, t3.doc.getElementById('gr-return-send')); await ticks(8);
    ok('ТРЗ „↩ Върни“ от approved_regional → return; чернова; двете одобрения — нулирани', calls(t3, 'return').length === 1 && S3.months['Кърджали'].status === 'draft' && S3.months['Кърджали'].regional_approved_by_name === null);
    const m = env(MGR, S3); await open(m, 'Кърджали');
    ok('обектът: лентата с коментара на ТРЗ и „📤 Подай“', !!m.doc.getElementById('gr-return-banner') && /от ТРЗ/.test(m.doc.getElementById('gr-return-banner').textContent) && !!btnT(mod(m), 'Подай'));
  }

  section('4. Admin: двете стъпки поотделно; масово — всяка стъпка със своето действие');
  {
    const S = makeServer({ 'Кърджали': 'submitted', 'Шумен': 'approved_regional' });
    const a = env(ADM, S); await open(a, 'Кърджали');
    ok('Кърджали (подаден): „✔ Одобри работния“, без „✔ Одобри“', !!a.doc.getElementById('gr-approve-reg-btn') && !a.doc.getElementById('gr-approve-btn'));
    realClick(a.w, a.doc.getElementById('gr-approve-reg-btn')); await ticks(8);
    ok('→ approve_regional; после „✔ Одобри“ (стъпка 2) — отделен клик', S.months['Кърджали'].status === 'approved_regional' && calls(a, 'approve').length === 0 &&
      !!a.doc.getElementById('gr-approve-btn') && !a.doc.getElementById('gr-approve-reg-btn'));
    realClick(a.w, a.doc.getElementById('gr-approve-btn')); await ticks(8);
    ok('→ approve; „✔✔ Одобрен от Админ“', S.months['Кърджали'].status === 'approved' && /^✔✔ Одобрен от Админ/.test(a.doc.getElementById('gr-status').textContent), a.doc.getElementById('gr-status').textContent);
    // Масово: един подаден + един approved_regional → две заявки.
    const S2 = makeServer({ 'Кърджали': 'submitted', 'Шумен': 'approved_regional' });
    const a2 = env(ADM, S2); await open(a2, 'Кърджали'); await overview(a2);
    ok('обзор admin: Кърджали „✔ Одобри работния“, Шумен „✔ Одобри“; „2 чакат мен“', !!btnT(ovRow(a2, 'Кърджали'), 'Одобри работния') && !!btnT(ovRow(a2, 'Шумен'), 'Одобри') &&
      !btnT(ovRow(a2, 'Шумен'), 'работния') && /2 чакат мен/.test(a2.doc.getElementById('gr-ov-mine').textContent));
    const all = a2.doc.getElementById('gr-ov-all'); all.checked = true; a2.w.eval('(function(){' + all.getAttribute('onchange') + '})').call(all);
    realClick(a2.w, btnT(mod(a2), 'Одобри избраните')); await ticks(10);
    const r1 = calls(a2, 'approve_regional').slice(-1)[0], r2 = calls(a2, 'approve').slice(-1)[0];
    ok('масово → approve_regional [Кърджали] и approve [Шумен]', !!r1 && JSON.stringify(r1.stores) === '["Кърджали"]' && !!r2 && JSON.stringify(r2.stores) === '["Шумен"]', JSON.stringify([r1, r2]));
    ok('…Кърджали — чака ТРЗ, Шумен — одобрен (admin не прескача стъпка 1)', S2.months['Кърджали'].status === 'approved_regional' && S2.months['Шумен'].status === 'approved');
  }

  section('5. Телефон: същият бадж и същите бутони (само преглед на графика)');
  {
    const S = makeServer({ 'Кърджали': 'submitted', 'Шумен': 'submitted' });
    const r = env(REG, S, { mobile: true }); await open(r, 'Шумен');
    const mob = r.doc.getElementById('gr-mob');
    ok('мобилният изглед: бадж „— чака регионалния“ и „✔ Одобри работния“', !!mob && /чака регионалния/.test(mob.textContent) && !!mob.querySelector('#gr-approve-reg-btn'), mob && mob.textContent);
    realClick(r.w, mob.querySelector('#gr-approve-reg-btn')); await ticks(8);
    ok('клик от телефона → approve_regional; баджът „Одобрен от регионалния“', S.months['Шумен'].status === 'approved_regional' && /Одобрен от регионалния/.test(r.doc.getElementById('gr-mob').textContent));
    const t = env(TRZ, makeServer({ 'Кърджали': 'submitted', 'Шумен': 'submitted' }), { mobile: true }); await open(t, 'Кърджали');
    const tb = t.doc.querySelector('#gr-mob #gr-approve-btn');
    ok('ТРЗ на телефона, подаден: „✔ Одобри“ неактивен с причината', !!tb && tb.disabled && tb.getAttribute('title') === 'чака одобрението на регионалния');
  }

  section('6. Обобщение (Excel): статусите и колоните на стъпка 1');
  {
    const S = makeServer({ 'Кърджали': 'submitted', 'Шумен': 'approved_regional' });
    const a = env(ADM, S); await open(a, 'Кърджали'); await overview(a);
    const rows = a.w.grSummaryRows(), hd = a.w.GR_SUMMARY_HEAD;
    const k = rows.filter(x => x[0] === 'Кърджали')[0], s = rows.filter(x => x[0] === 'Шумен')[0];
    ok('Кърджали „Подаден — чака регионалния“; Шумен „Одобрен от регионалния — чака ТРЗ“ с „Регионален Шумен“ под „Одобрен от регионалния“',
      k[2] === 'Подаден — чака регионалния' && s[2] === 'Одобрен от регионалния — чака ТРЗ' && s[hd.indexOf('Одобрен от регионалния')] === 'Регионален Шумен' && k.length === hd.length,
      JSON.stringify([k, s]));
  }

  report();
})();
