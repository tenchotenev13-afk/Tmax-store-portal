/* Работен график — известия при „📤 Подай“ и „✔ Одобри работния“ (решение на Тенчо 18.12.2026).
   grafik-api (handler.ts, Deno тестовете там) връща notify {to, mail, push, ok}; тук — какво вижда човекът
   след истински клик: зелено при успех, ЖЪЛТО „Подаден, но известието до регионалния не е изпратено“ /
   „Няма регионален за <обект> — никой не е уведомен“, съответно за ТРЗ при одобрение от регионалния.
   Стар сървър без notify — както досега (зелено).
   node tests/grafik-izvestia.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const ET = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'));
const SETUP = ET.setups['2026-11'];

const MGR = { id: 'u-mgr', email: 'mgr.k@temax.bg', display_name: 'Управител Кърджали', role: 'manager', store_name: 'Кърджали' };
const REG = { id: 'u-reg', email: 'reg.k@temax.bg', display_name: 'Регионален Кърджали', role: 'accounting', store_name: 'Централен офис', is_regional: true, assigned_stores: ['Кърджали', 'Шумен'] };
const STORES = ['Кърджали', 'Шумен'];
const YELLOW = '#d97706';

// notify — какво връща сървърът в полето notify (undefined → без полето, стар сървър).
function makeServer(status, notify) {
  const S = { calls: [], months: {} };
  STORES.forEach((st, i) => { S.months[st] = { id: 'm-' + i, store_name: st, month: '2026-11-01', status, submitted_by_name: status === 'draft' ? null : 'Управител', submitted_at: status === 'draft' ? null : '2026-11-02T10:00:00Z', snapshot: status === 'draft' ? null : { rows: [], header: {} } }; });
  const reg = u => !!u.is_regional;
  S.handle = (u, b) => {
    S.calls.push(Object.assign({ who: u.email }, b));
    const extra = notify === undefined ? {} : { notify };
    switch (b.action) {
      case 'me': return { status: 200, body: { ok: true, kind: reg(u) ? 'regional' : 'manager', name: u.display_name, email: u.email, unlocked: true, pin: { state: 'set' },
        can_admin: false, can_reopen: reg(u), can_approve: false, can_approve_regional: reg(u),
        stores: (reg(u) ? STORES : [u.store_name]).map(n => ({ name: n, can_edit: true, in_scope: true })) } };
      case 'load_month': {
        const mo = S.months[b.store];
        return { status: 200, body: { ok: true, store: b.store, month: '2026-11-01', days: 30, status: mo.status, month_row: Object.assign({}, mo),
          can_edit: mo.status === 'draft', can_reopen: false, can_approve_regional: reg(u) && mo.status === 'submitted', can_approve: false, can_return: reg(u) && mo.status === 'submitted',
          reopened: null, staff: [], rows: [], prev_rows: [], prev_month: null,
          setup: Object.assign({}, SETUP, { missing: [], extra_days: [], sectors: [], season_label: 'Зима 1' }) } };
      }
      case 'submit': {
        const mo = S.months[b.store];
        Object.assign(mo, { status: 'submitted', submitted_by_name: u.display_name, submitted_at: '2026-11-03T10:00:00Z', snapshot: b.snapshot });
        return { status: 200, body: Object.assign({ ok: true, status: 'submitted', submitted_by_name: u.display_name, changes_removed: 0 }, extra) };
      }
      case 'approve_regional': {
        const results = (b.stores || [b.store]).map(st => { const mo = S.months[st];
          if (mo.status !== 'submitted') return { store: st, ok: false, reason: 'not_submitted', message: 'Графикът не е подаден.' };
          mo.status = 'approved_regional'; return { store: st, ok: true }; });
        const n = results.filter(r => r.ok).length;
        return { status: 200, body: Object.assign({ ok: true, month: '2026-11-01', results, approved: n }, n || S.alwaysNotify ? extra : {}) };
      }
      case 'changes_list': return { status: 200, body: { ok: true, rows: [], names: {}, trip_stores: [] } };
      case 'staff_list': return { status: 200, body: { ok: true, staff: [] } };
      default: return { status: 200, body: { ok: true } };
    }
  };
  return S;
}
function env(user, S) {
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') >= 0) {
      const r = S.handle(user, JSON.parse(init.body));
      return Promise.resolve({ ok: r.status < 400, status: r.status, json: () => Promise.resolve(r.body) });
    }
    return orig.apply(this, arguments);
  };
  h.w.matchMedia = () => ({ matches: false });
  h.w.grMonth = '2026-11';
  // Цветът на toast-а — истинският toast() пише в #toast; пазим текст + цвят при всяко извикване.
  h.toasts = [];
  const t0 = h.w.toast;
  h.w.toast = function (msg, col) { h.toasts.push({ msg: String(msg), col: col || null }); return t0.apply(this, arguments); };
  h.S = S;
  return h;
}
const mod = h => h.doc.getElementById('mod-grafik');
const btnT = (root, t) => root ? Array.from(root.querySelectorAll('button')).filter(b => b.textContent.indexOf(t) >= 0)[0] : null;
async function open(h, store) {
  await guard('loadGrafik() не хвърля', () => h.w.loadGrafik()); await ticks(6);
  if (h.w.grView !== 'grid') h.w.grView = 'grid';
  if (h.w.grStore !== store || !h.w.grData) { h.w.grStore = store; await h.w.grLoadMonth(); await ticks(6); }
  else h.w.grRender();
}
const last = h => h.toasts[h.toasts.length - 1] || { msg: '', col: null };

async function submitCase(notify) {
  const S = makeServer('draft', notify);
  const m = env(MGR, S); await open(m, 'Кърджали');
  const b = btnT(mod(m), 'Подай');
  ok('„📤 Подай“ се вижда', !!b);
  realClick(m.w, b); await ticks(12);
  ok('подаването е тръгнало (submit)', S.calls.some(c => c.action === 'submit'), S.calls.map(c => c.action).join(','));
  return m;
}
async function approveCase(notify) {
  const S = makeServer('submitted', notify);
  const r = env(REG, S); await open(r, 'Кърджали');
  const b = r.doc.getElementById('gr-approve-reg-btn');
  ok('„✔ Одобри работния“ се вижда', !!b);
  realClick(r.w, b); await ticks(12);
  ok('одобрението е тръгнало (approve_regional)', S.calls.some(c => c.action === 'approve_regional'));
  return r;
}

(async () => {
  section('1. „📤 Подай“ — известието до регионалния');
  {
    const m = await submitCase({ to: 1, mail: true, push: true, ok: true });
    ok('успех → зелено „✔ Графикът е подаден.“', last(m).msg === '✔ Графикът е подаден.' && last(m).col !== YELLOW, JSON.stringify(last(m)));
  }
  {
    const m = await submitCase({ to: 1, mail: false, push: true, ok: false });
    ok('паднало → ЖЪЛТО „Подаден, но известието до регионалния не е изпратено“', last(m).msg === 'Подаден, но известието до регионалния не е изпратено' && last(m).col === YELLOW, JSON.stringify(last(m)));
    ok('…и графикът пак е подаден (баджът)', /Подаден/.test((m.doc.getElementById('gr-status') || {}).textContent || ''));
  }
  {
    const m = await submitCase({ to: 0, mail: false, push: false, ok: true });
    ok('0 получатели → ЖЪЛТО „Подаден. Няма регионален за Кърджали — никой не е уведомен“', last(m).msg === 'Подаден. Няма регионален за Кърджали — никой не е уведомен' && last(m).col === YELLOW, JSON.stringify(last(m)));
  }
  {
    const m = await submitCase(undefined);
    ok('стар сървър без notify → зелено, както досега', last(m).msg === '✔ Графикът е подаден.' && last(m).col !== YELLOW, JSON.stringify(last(m)));
  }

  section('2. „✔ Одобри работния“ — известието до ТРЗ');
  {
    const r = await approveCase({ to: 1, mail: true, push: true, ok: true });
    ok('успех → зелено „✔ Одобрени от регионалния: 1“', last(r).msg === '✔ Одобрени от регионалния: 1' && last(r).col !== YELLOW, JSON.stringify(last(r)));
  }
  {
    const r = await approveCase({ to: 1, mail: true, push: false, ok: false });
    ok('паднало → ЖЪЛТО „…: 1, но известието до ТРЗ не е изпратено“', last(r).msg === '✔ Одобрени от регионалния: 1, но известието до ТРЗ не е изпратено' && last(r).col === YELLOW, JSON.stringify(last(r)));
  }
  {
    const r = await approveCase({ to: 0, mail: false, push: false, ok: true });
    ok('0 ТРЗ → ЖЪЛТО „… Няма ТРЗ в графика — никой не е уведомен“', last(r).msg === '✔ Одобрени от регионалния: 1. Няма ТРЗ в графика — никой не е уведомен' && last(r).col === YELLOW, JSON.stringify(last(r)));
  }
  {
    // Нищо одобрено (вече одобрен) — без бележка за известието, дори сървърът да е пратил notify.
    const S = makeServer('submitted', { to: 0, mail: false, push: false, ok: false });
    const r = env(REG, S); await open(r, 'Кърджали');
    S.months['Кърджали'].status = 'approved_regional'; S.alwaysNotify = true;   // дори сървърът да върне notify
    await guard('grApprove не хвърля', () => r.w.grApprove(['Кърджали'], 'approve_regional')); await ticks(6);
    ok('нищо одобрено → без бележка за известието', /^Нищо не е одобрено/.test(last(r).msg) && last(r).msg.indexOf('известието') < 0 && last(r).msg.indexOf('уведомен') < 0, JSON.stringify(last(r)));
  }

  section('3. Масово „✔ Одобри избраните“ (стъпка 1 + стъпка 2) — предупреждението не се губи');
  {
    const S = makeServer('submitted', { to: 1, mail: false, push: true, ok: false });
    const r = env(REG, S); await open(r, 'Кърджали');
    r.w.grOvSelected = () => [{ store: 'Кърджали', can_approve_regional: true }, { store: 'Шумен', can_approve: true, can_approve_regional: false }];
    r.w.grLoadOverview = () => Promise.resolve();
    await guard('grApproveSelected не хвърля', () => r.w.grApproveSelected()); await ticks(10);
    ok('и двете стъпки са тръгнали', S.calls.some(c => c.action === 'approve_regional') && S.calls.some(c => c.action === 'approve'));
    ok('последният toast е жълтото предупреждение за ТРЗ', last(r).msg === '⚠ Одобрените от регионалния, но известието до ТРЗ не е изпратено' && last(r).col === YELLOW, JSON.stringify(last(r)));
  }
  {
    const S = makeServer('submitted', { to: 1, mail: true, push: true, ok: true });
    const r = env(REG, S); await open(r, 'Кърджали');
    r.w.grOvSelected = () => [{ store: 'Кърджали', can_approve_regional: true }, { store: 'Шумен', can_approve: true, can_approve_regional: false }];
    r.w.grLoadOverview = () => Promise.resolve();
    await guard('grApproveSelected не хвърля', () => r.w.grApproveSelected()); await ticks(10);
    ok('всичко наред → без допълнително предупреждение', !r.toasts.some(t => /⚠ Одобрените/.test(t.msg)), r.toasts.map(t => t.msg).join(' | '));
  }

  report();
})();
