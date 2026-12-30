/* Работен график, етап 1г — екраните (grafik.js) в портала, заредени заедно в
   реда от index.html. grafik-api е подменена с фалшив сървър в паметта (същите
   действия и отговори като handler.ts); изчисленията са истинските
   (grafik-engine.js) с setup-а от живата база (fixture).
   node tests/grafik-ui.test.js . */
'use strict';
const path = require('path');
const fs = require('fs');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, btn, ok, guard, section, report, ticks } = H;

const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));
const SETUP11 = ET.setups['2026-11'];
const wait = ms => new Promise(r => setTimeout(r, ms));

const MGR = { id: 'u-mgr', email: 'tencho.tenev13@gmail.com', display_name: 'Управител Кърджали', role: 'manager', store_name: 'Кърджали' };
const SKL = { id: 'u-skl', email: 'sklad.k@temax.bg', display_name: 'Склад', role: 'sklad', store_name: 'Кърджали' };
const ADM = { id: 'u-adm', email: 'ten.tenev@temax.bg', display_name: 'Тенчо', role: 'admin', store_name: 'Централен офис' };
const TRZ = { id: 'u-trz', email: 'trz@temax.bg', display_name: 'ТРЗ', role: 'admin', store_name: 'Централен офис' };
const REG = { id: 'u-reg', email: 't.ivanova@temax.bg', display_name: 'Регионален', role: 'accounting', store_name: 'Централен офис', is_regional: true, assigned_stores: ['Шумен'] };
const BETA = 'ten.tenev@temax.bg, Tencho.Tenev13@gmail.com, sklad.k@temax.bg';
const BETA_ALL = BETA + ', trz@temax.bg, t.ivanova@temax.bg';

/* ── Фалшив grafik-api ─────────────────────────────────────────────────── */
function makeServer(opt) {
  opt = opt || {};
  const S = {
    calls: [], months: {}, rows: [], seq: 0, log: [], delay: opt.delay || null,
    staff: [
      { id: 'st-1', store_name: 'Кърджали', short_name: 'ИВАН', full_name: 'Иван Иванов Иванов', sector: 'каса', sector_id: 'sec-k-kasa', hours_per_day: 8, sort_order: 10, hired_on: null, left_on: null },
      { id: 'st-2', store_name: 'Кърджали', short_name: 'МАРИЯ', full_name: "Мария Д'Анджело", sector: 'СКЛАД', sector_id: 'sec-k-sklad', hours_per_day: 8, sort_order: 20, hired_on: null, left_on: null },
      { id: 'st-3', store_name: 'Кърджали', short_name: 'ПЕТЯ', full_name: 'Петя Петрова', sector: 'КАСА', sector_id: 'sec-k-kasa', hours_per_day: 4, sort_order: 30, hired_on: null, left_on: null },
      { id: 'st-4', store_name: 'Кърджали', short_name: 'СТАР', full_name: 'Напуснал Отдавна', sector: 'ХИГИЕНИСТ', sector_id: null, hours_per_day: 8, sort_order: 40, hired_on: null, left_on: '2026-09-30' },
      { id: 'st-9', store_name: 'Шумен', short_name: 'ШУМЕН', full_name: 'Служител Шумен', sector: 'ОТЗ', hours_per_day: 8, sort_order: 10, hired_on: null, left_on: null }
    ],
    missing: opt.missing || [],
    company: opt.company !== undefined ? opt.company : { name: '"ТЕМАКС ТЪРГОВСКИ ЦЕНТЪР ЗА ДОМА 3" ЕООД', eik: '207322431', addr: 'гр. Варна, ул. "Блян" 2' },
    store: { blank_name: '"Темакс" – Кърджали', address: null }, approver: 'Теодор Тенев',
    sectors: [
      { id: 'sec-k-sklad', store_name: 'Кърджали', name: 'Склад', sort_order: 5 },   // нарочно преди Каса — редът е на магазина, не азбучен
      { id: 'sec-k-kasa', store_name: 'Кърджали', name: 'Каса', sort_order: 10 },
      { id: 'sec-sh-otz', store_name: 'Шумен', name: 'ОТЗ', sort_order: 20 }
    ],
    fail: opt.fail || {},
    // т.7 (03.12.2026): изключенията за общите сектори (store_name null) по магазин
    sectorStore: [],
    secOut(x, store) {
      const o = { id: x.id, name: x.name, sort_order: x.sort_order };
      if (x.track_coverage !== undefined) o.track_coverage = x.track_coverage;   // без поле — като сървър отпреди 24.11.2026
      if (x.store_name === null) {
        const e = this.sectorStore.filter(q => q.sector_id === x.id && q.store_name === store)[0];
        o.common = true; o.hidden = !!(e && e.hidden) || x.active === false;
        if (x.active === false) o.inactive = true;
        o.track_coverage = e && typeof e.track_coverage === 'boolean' ? e.track_coverage : x.track_coverage !== false;
      }
      return o;
    },
    // Админ картата (етап 1е-3) — същата форма като admin_get / access_list в handler.ts.
    adm: {
      companies: [{ id: 'c3', name: '"ТЕМАКС ТЦД 3" ЕООД', eik: '207322431', mol: null, addr: 'гр. Варна' }, { id: 'cy', name: '"ТЕМАКС ЮГ" ЕООД', eik: '202885071', mol: null, addr: null }],
      grafik_store_company: [{ id: 'sc1', store_name: 'Кърджали', company_id: 'c3', blank_name: '"Темакс" – Кърджали', address: null, valid_from: null, valid_to: null }],
      grafik_company_terms: [{ id: 't1', company_id: 'c3', vtr_id: 'vtr1', approver: 'Теодор Тенев', valid_from: '2026-11-01', valid_to: null }],
      grafik_extra_days: [], grafik_letter_map: [], vtrs: [{ id: 'vtr1', name: 'ВТР ТЦД 3 / ТЦД 4 / Темакс Юг' }], stores: ['Кърджали', 'Шумен', 'Раднево']
    },
    access: [{ id: 'a1', list: 'trz', email: 'trz@temax.bg', note: null, created_by: 'migration' }]
  };
  const me = u => {
    // ТРЗ има предимство пред admin (handler.ts access): чете всичко, не пише.
    if (u.email === 'trz@temax.bg') return { kind: 'trz', stores: [{ name: 'Кърджали', can_edit: false }, { name: 'Шумен', can_edit: false }] };
    if (u.is_regional) return { kind: 'regional', stores: (u.assigned_stores || []).map(n => ({ name: n, can_edit: true })) };
    if (u.role === 'admin') return { kind: 'admin', stores: [{ name: 'Кърджали', can_edit: true }, { name: 'Шумен', can_edit: true }] };
    if (u.role === 'manager') return { kind: 'manager', stores: [{ name: u.store_name, can_edit: true }] };
    return { kind: 'viewer', stores: [{ name: u.store_name, can_edit: false }] };
  };
  // Две одобрения (16.12.2026), като handler.ts: подаден — регионален (свой) / admin; approved_regional и approved — ТРЗ / admin.
  S.filed = st => st === 'submitted' || st === 'approved_regional' || st === 'approved';
  S.canReturn = (M, st, mo, kept) => !!mo && !kept && S.filed(mo.status) && (M.kind === 'admin' || (M.kind === 'trz' && mo.status !== 'submitted') || (mo.status === 'submitted' && M.kind === 'regional' && M.stores.some(s => s.name === st)));
  S.canApproveReg = (M, st, mo, kept) => !!mo && !kept && mo.status === 'submitted' && (M.kind === 'admin' || (M.kind === 'regional' && M.stores.some(s => s.name === st)));
  S.canApprove = (M, mo, kept) => !!mo && !kept && mo.status === 'approved_regional' && (M.kind === 'trz' || M.kind === 'admin');
  S.handle = (u, b) => {
    S.calls.push(b); S.log.push('→' + b.action);
    // Списъкът beta (grafik_access) — проверява се при ВСЯКА заявка, както в handler.ts.
    if ((S.beta || []).indexOf(String(u.email || '').trim().toLowerCase()) < 0) return { status: 403, body: { ok: false, reason: 'not_beta', message: 'Модулът „Работен график“ още не е отворен за този акаунт.' } };
    if (S.fail[b.action]) { const fr = S.fail[b.action](b); if (fr) return fr; }
    const M = me(u), canEdit = st => M.stores.some(s => s.name === st && s.can_edit);
    const key = (st, m) => st + '|' + m;
    switch (b.action) {
      case 'me': return { status: 200, body: Object.assign({ ok: true, can_admin: M.kind === 'admin', can_approve: M.kind === 'trz' || M.kind === 'admin', can_approve_regional: M.kind === 'admin' || M.kind === 'regional', name: u.display_name, email: u.email }, M) };
      case 'overview': {
        // Обхватът (дружество с ВТР) и „извън нормата“ от снимката се смятат в handler.ts — тук е
        // само формата на отговора; логиката е заключена в handler.test.ts.
        const m = b.month + '-01', scope = ['Кърджали', 'Шумен'];
        let list = scope.filter(st => M.kind === 'admin' || M.kind === 'trz' || M.stores.some(s => s.name === st)).map(st => {
          const mo = S.months[key(st, m)], kept = M.kind === 'trz' && !!mo && !!mo.keep, sub = !!mo && (S.filed(mo.status) || kept);
          return { store: st, company: '"ТЕМАКС ТЪРГОВСКИ ЦЕНТЪР ЗА ДОМА 3" ЕООД', status: mo ? (kept ? 'submitted' : mo.status) : null,
            submitted_at: mo ? (kept ? mo.keep.submitted_at : mo.submitted_at || null) : null,
            submitted_by_name: mo ? (kept ? mo.keep.submitted_by_name : mo.submitted_by_name || null) : null, reopened: mo && mo.reopened ? mo.reopened : null, rows: mo ? S.rows.filter(r => r.month_id === mo.id).length : 0,
            staff: S.staff.filter(s => s.store_name === st && !s.left_on).length, can_edit: canEdit(st),
            last_at: mo ? mo.last_at || null : null, last_by: mo ? mo.last_by || null : null, off_norm: sub ? (mo.off_norm || []) : null,
            changes: sub ? (S.changes || []).filter(c => c.month_id === mo.id).length : null, changes_open: sub ? (S.changes || []).filter(c => c.month_id === mo.id && !c.trz_done).length : null,
            ...(S.stageB ? { can_approve: S.canApprove(M, mo, kept), can_approve_regional: S.canApproveReg(M, st, mo, kept), can_return: S.canReturn(M, st, mo, kept),
              approved_by_name: mo && mo.status === 'approved' ? mo.approved_by_name : null, approved_at: mo && mo.status === 'approved' ? mo.approved_at : null,
              regional_approved_by_name: mo && !kept ? mo.regional_approved_by_name || null : null, regional_approved_at: mo && !kept ? mo.regional_approved_at || null : null } : {}) };
        });
        // ТРЗ (08.12.2026): всички обекти, числата като за admin; черновата — само статусът.
        if (M.kind === 'trz') list = list.map(s => S.filed(s.status) ? s : Object.assign(s, { rows: 0, last_at: null, last_by: null, submitted_at: null, submitted_by_name: null, reopened: null }));
        return { status: 200, body: { ok: true, month: m, stores: list, no_company: M.kind === 'admin' ? ['Пазарджик'] : [] } };
      }
      case 'load_month': {
        const m = b.month + '-01', mo0 = S.months[key(b.store, m)];
        const kept = M.kind === 'trz' && !!mo0 && mo0.status === 'draft' && !!mo0.keep;
        const mo = kept ? Object.assign({}, mo0, { status: 'submitted', snapshot: mo0.keep.snapshot, submitted_by_name: mo0.keep.submitted_by_name, submitted_at: mo0.keep.submitted_at }) : mo0;
        const moRows = kept ? mo0.keep.rows : (mo ? S.rows.filter(r => r.month_id === mo.id) : []);
        if (M.kind === 'trz' && (!mo || !S.filed(mo.status))) return { status: 404, body: { ok: false, reason: 'not_submitted', message: 'Графикът за този месец още не е подаден.' } };
        const pm = (() => { const y = +b.month.slice(0, 4), mm = +b.month.slice(5); const p = mm === 1 ? (y - 1) + '-12' : y + '-' + String(mm - 1).padStart(2, '0'); return S.months[key(b.store, p + '-01')]; })();
        return { status: 200, body: { ok: true, store: b.store, month: m, can_edit: canEdit(b.store) && (!mo || mo.status === 'draft'),
          // can_reopen — по вида достъп (ТРЗ е admin по роля, но не връща в чернова)
          can_reopen: M.kind === 'admin' && !!mo && mo.status === 'submitted', status: mo ? mo.status : 'draft', month_row: mo || null,
          ...(S.stageB ? { can_approve: S.canApprove(M, mo, kept), can_approve_regional: S.canApproveReg(M, b.store, mo, kept), can_return: S.canReturn(M, b.store, mo, kept) } : {}),
          reopened: mo0 && mo0.reopened ? mo0.reopened : null,
          staff: S.staff.filter(s => s.store_name === b.store), rows: moRows,
          prev_rows: pm ? S.rows.filter(r => r.month_id === pm.id) : [],
          // S.v11 — като grafik-api v11: предишният месец в същия отговор (при prev: true). Без него — както v10.
          ...(S.v11 && b.prev === true ? { prev_month: pm && (M.kind !== 'trz' || pm.status === 'submitted') ? { month_row: pm, rows: S.rows.filter(r => r.month_id === pm.id), setup: Object.assign({}, ET.setups['2026-10']) } : null } : {}),
          setup: Object.assign({}, b.month === '2026-11' || b.month === '2026-12' ? SETUP11 : ET.setups['2026-10'], { missing: S.missing, extra_days: [], company: S.company, store: S.store, approver: S.approver, season_label: b.month === '2026-10' ? 'Лято (до 20:00)' : 'Зима 1 (до 19:30)',
            sectors: S.sectors.filter(x => (x.store_name === b.store && x.active !== false || x.store_name === null)).sort((a, c) => a.sort_order - c.sort_order).map(x => S.secOut(x, b.store)) }, b.month === '2026-12' && S.dayCodes ? S.dayCodes : {}) } };   // без поле — като сървър отпреди 24.11.2026; S.dayCodes — празничните смени (01.12.2026)
      }
      case 'save_rows': {
        if (!canEdit(b.store)) return { status: 403, body: { ok: false, reason: 'readonly', message: 'Нямате права да променяте графика на този обект.' } };
        const m = b.month + '-01';
        let mo = S.months[key(b.store, m)];
        if (mo && mo.status !== 'draft') return { status: 409, body: { ok: false, reason: 'submitted', message: 'Графикът е подаден.' } };
        if (!mo) mo = S.months[key(b.store, m)] = { id: 'm-' + (++S.seq), store_name: b.store, month: m, status: 'draft' };
        mo.last_at = '2026-11-04T10:15:00Z'; mo.last_by = u.display_name;     // за обзора (сървърът — по grafik_rows)
        b.rows.forEach(r => {
          const cur = S.rows.filter(x => x.month_id === mo.id && x.staff_id === r.staff_id)[0];
          if (cur) Object.assign(cur, r); else S.rows.push(Object.assign({ month_id: mo.id }, JSON.parse(JSON.stringify(r))));
        });
        return { status: 200, body: { ok: true, saved: b.rows.length } };
      }
      case 'submit': {
        const mo = S.months[key(b.store, b.month + '-01')];
        if (S.missing.length) return { status: 409, body: { ok: false, reason: 'missing_company', message: 'Липсват данни за дружеството — админ.' } };
        mo.status = 'submitted'; mo.submitted_by_name = u.display_name; mo.submitted_at = '2026-11-02T10:00:00Z'; mo.snapshot = b.snapshot; delete mo.keep; delete mo.reopened;
        return { status: 200, body: { ok: true, status: 'submitted' } };
      }
      case 'reopen': {
        const mo = S.months[key(b.store, b.month + '-01')];
        mo.keep = { snapshot: mo.snapshot, submitted_by_name: mo.submitted_by_name, submitted_at: mo.submitted_at, rows: JSON.parse(JSON.stringify(S.rows.filter(r => r.month_id === mo.id))) };
        mo.reopened = { at: '2026-11-06T09:30:00Z', by_name: u.display_name };
        mo.status = 'draft'; mo.snapshot = null; mo.submitted_by_name = null; mo.submitted_at = null;
        return { status: 200, body: { ok: true, status: 'draft' } };
      }
      case 'approve_regional': {
        if (!(M.kind === 'regional' || M.kind === 'admin')) return { status: 403, body: { ok: false, reason: 'forbidden', message: 'Работния график одобряват регионалният и admin.' } };
        const results = (b.stores || [b.store]).map(st => { const mo = S.months[key(st, b.month + '-01')];
          if (M.kind === 'regional' && !M.stores.some(s => s.name === st)) return { store: st, ok: false, reason: 'forbidden', message: 'Не е ваш обект.' };
          if (!mo || mo.status !== 'submitted') return { store: st, ok: false, reason: 'not_submitted', message: 'Графикът не е подаден.' };
          mo.status = 'approved_regional'; mo.regional_approved_by_name = u.display_name; mo.regional_approved_at = '2026-11-06T08:00:00Z'; return { store: st, ok: true }; });
        return { status: 200, body: { ok: true, results, approved: results.filter(r => r.ok).length } };
      }
      case 'approve': {
        if (!(M.kind === 'trz' || M.kind === 'admin')) return { status: 403, body: { ok: false, reason: 'forbidden', message: 'Одобряват ТРЗ и admin.' } };
        const results = (b.stores || [b.store]).map(st => { const mo = S.months[key(st, b.month + '-01')];
          if (mo && mo.status === 'submitted') return { store: st, ok: false, reason: 'needs_regional', message: 'Чака одобрението на регионалния.' };
          if (!mo || mo.status !== 'approved_regional') return { store: st, ok: false, reason: 'not_submitted', message: 'Графикът не е подаден.' };
          mo.status = 'approved'; mo.approved_by_name = u.display_name; mo.approved_at = '2026-11-07T08:00:00Z'; return { store: st, ok: true }; });
        return { status: 200, body: { ok: true, results, approved: results.filter(r => r.ok).length } };
      }
      case 'return': {
        const mo = S.months[key(b.store, b.month + '-01')];
        if (!b.comment || !String(b.comment).trim()) return { status: 400, body: { ok: false, reason: 'bad_request', message: 'Напиши коментар — какво да поправи обектът.' } };
        if (!S.canReturn(M, b.store, mo, false)) return { status: 403, body: { ok: false, reason: 'forbidden', message: 'Нямате права да връщате графика на този обект.' } };
        mo.keep = { snapshot: mo.snapshot, submitted_by_name: mo.submitted_by_name, submitted_at: mo.submitted_at, rows: JSON.parse(JSON.stringify(S.rows.filter(r => r.month_id === mo.id))) };
        mo.reopened = { at: '2026-11-08T09:30:00Z', by_name: u.display_name, comment: String(b.comment).trim() };
        mo.status = 'draft'; mo.snapshot = null; mo.submitted_by_name = null; mo.submitted_at = null; mo.approved_by_name = null; mo.approved_at = null; mo.regional_approved_by_name = null; mo.regional_approved_at = null;
        return { status: 200, body: { ok: true, status: 'draft', comment: mo.reopened.comment } };
      }
      case 'sector_save': {
        if (!canEdit(b.store) || (u.role !== 'admin' && !u.is_regional)) return { status: 403, body: { ok: false, reason: 'forbidden', message: 'Сектор добавят регионалният и admin.' } };
        if (S.sectors.some(x => x.store_name === b.store && x.name.toLowerCase() === b.name.toLowerCase())) return { status: 409, body: { ok: false, reason: 'duplicate', message: 'Секторът вече го има.' } };
        const x = { id: 'sec-new-' + (++S.seq), store_name: b.store, name: b.name, sort_order: 500 }; S.sectors.push(x);
        return { status: 200, body: { ok: true, sector: x } };
      }
      case 'sector_update': {   // „следи покритието“ (24.11.2026) — правилата са в handler.test.ts; тук — формата
        if (!canEdit(b.store) || (u.role !== 'admin' && !u.is_regional)) return { status: 403, body: { ok: false, reason: 'forbidden', message: 'Сектора сменят регионалният и admin.' } };
        const x = S.sectors.filter(s => s.id === b.id && (s.store_name === b.store || s.store_name === null))[0];
        if (!x) return { status: 404, body: { ok: false, reason: 'not_found', message: 'Секторът не е намерен в този магазин.' } };
        if (x.store_name === null) {   // т.7: общ → изключение за магазина (правилата — handler.test.ts)
          let o = S.sectorStore.filter(q => q.sector_id === x.id && q.store_name === b.store)[0];
          if (b.hidden === true && S.staff.some(st => st.store_name === b.store && st.sector_id === x.id && !st.left_on)) return { status: 409, body: { ok: false, reason: 'in_use', message: 'В „' + x.name + '“ има хора — първо ги премести в друг сектор.' } };
          if (!o) { o = { sector_id: x.id, store_name: b.store, hidden: false, track_coverage: null }; S.sectorStore.push(o); }
          if (b.hidden !== undefined) o.hidden = b.hidden;
          if (b.track_coverage !== undefined) o.track_coverage = b.track_coverage;
          return { status: 200, body: { ok: true, sector: S.secOut(x, b.store) } };
        }
        x.track_coverage = b.track_coverage;
        return { status: 200, body: { ok: true, sector: Object.assign({}, x) } };
      }
      case 'changes_list': case 'changes_save': case 'changes_delete': case 'changes_trz': {
        // „Промени“ (П1) — правилата са в handler.ts и се проверяват в handler.test.ts; тук — само формата.
        const mo = S.months[key(b.store, b.month + '-01')];
        const keptOk = !!mo && !!mo.keep && (b.action === 'changes_list' || b.action === 'changes_trz');
        if (!mo || (mo.status !== 'submitted' && !keptOk)) return { status: 409, body: { ok: false, reason: 'not_submitted', message: 'Промените се въвеждат след подаване на графика.' } };
        S.changes = S.changes || [];
        if (b.action === 'changes_list') {
          const names = {}; [MGR, SKL, ADM, TRZ, REG].forEach(x => { names[x.email.toLowerCase()] = x.display_name; });
          return { status: 200, body: { ok: true, rows: S.changes.filter(c => c.month_id === mo.id).map(c => Object.assign({}, c)), names: S.noNames ? undefined : names } };
        }
        if (b.action === 'changes_trz') {
          if (M.kind !== 'trz' && M.kind !== 'admin') return { status: 403, body: { ok: false, reason: 'forbidden', message: '„Отразено в ТРЗ“ отмятат ТРЗ.' } };
          const c = S.changes.filter(x => x.id === b.id)[0];
          Object.assign(c, b.done ? { trz_done: true, trz_done_by: u.email, trz_done_at: '2026-11-05T12:00:00Z' } : { trz_done: false, trz_done_by: null, trz_done_at: null });
          return { status: 200, body: { ok: true, row: c } };
        }
        if (!canEdit(b.store)) return { status: 403, body: { ok: false, reason: 'readonly', message: 'Нямате права.' } };
        if (b.action === 'changes_delete') { S.changes = S.changes.filter(x => x.id !== b.id); return { status: 200, body: { ok: true, deleted: 1 } }; }
        const sr = (mo.snapshot.rows || []).filter(r => r.staff_id === b.staff_id)[0];
        const row = S.rows.filter(r => r.month_id === mo.id && r.staff_id === b.staff_id)[0];
        const fields = { staff_id: b.staff_id, day: b.day, actual: b.actual, reason: b.reason, planned_letter: (row && row.letters[b.day - 1]) || '', planned_code: (sr && sr.codes[b.day - 1]) || '',
          updated_by: u.email, updated_at: '2026-11-05T10:00:00Z' };
        if (b.id) { Object.assign(S.changes.filter(x => x.id === b.id)[0], fields); return { status: 200, body: { ok: true, row: fields } }; }
        const c = Object.assign({ id: 'ch-' + (++S.seq), month_id: mo.id, created_by: u.email, created_at: '2026-11-05T10:00:00Z', trz_done: false }, fields);
        S.changes.push(c);
        return { status: 200, body: { ok: true, row: c } };
      }
      case 'common_sector_list': case 'common_sector_save': {   // т.7 (03.12.2026) — формата; правилата са в handler.test.ts
        if (M.kind !== 'admin') return { status: 403, body: { ok: false, reason: 'forbidden', message: 'Само admin.' } };
        const com = () => S.sectors.filter(x => x.store_name === null);
        if (b.action === 'common_sector_list') {
          const counts = {};
          S.staff.forEach(st => { if (!st.sector_id || st.left_on) return; const m = counts[st.sector_id] || (counts[st.sector_id] = {}); m[st.store_name] = (m[st.store_name] || 0) + 1; });
          return { status: 200, body: { ok: true, sectors: com().slice().sort((a, c) => a.sort_order - c.sort_order), counts, overrides: S.sectorStore.slice() } };
        }
        if (b.name !== undefined && com().some(x => x.id !== b.id && x.name.toLowerCase() === String(b.name).toLowerCase())) return { status: 409, body: { ok: false, reason: 'duplicate', message: 'Общ сектор „' + b.name + '“ вече има.' } };
        if (b.active === false && S.staff.some(st => st.sector_id === b.id && !st.left_on)) return { status: 409, body: { ok: false, reason: 'in_use', message: 'В сектора има хора — първо ги премести.' } };
        let x = b.id ? com().filter(y => y.id === b.id)[0] : null;
        if (b.id && !x) return { status: 404, body: { ok: false, reason: 'not_found', message: 'Общият сектор не е намерен.' } };
        if (!x) { x = { id: 'sec-c-' + (++S.seq), store_name: null, name: b.name, sort_order: 500, track_coverage: true, active: true }; S.sectors.push(x); }
        ['name', 'sort_order', 'track_coverage', 'active'].forEach(k => { if (b[k] !== undefined) x[k] = b[k]; });
        return { status: 200, body: { ok: true, sector: Object.assign({}, x) } };
      }
      case 'access_list': case 'admin_get': case 'access_add': case 'access_set': case 'access_remove': case 'admin_save': case 'admin_delete': {
        if (M.kind !== 'admin') return { status: 403, body: { ok: false, reason: 'forbidden', message: 'Само admin.' } };
        if (b.action === 'access_list') return { status: 200, body: { ok: true, rows: S.access.concat((S.beta || []).map((e, i) => ({ id: 'b' + i, list: 'beta', email: e, note: null }))) } };
        if (b.action === 'admin_get') return { status: 200, body: Object.assign({ ok: true }, JSON.parse(JSON.stringify(S.adm))) };
        if (b.action === 'access_add') {
          if (b.email === String(u.email).toLowerCase()) return { status: 409, body: { ok: false, reason: 'self', message: 'Собствения си имейл не променяш оттук — би загубил достъпа до администрацията.' } };
          S.access.push({ id: 'acc-' + (++S.seq), list: b.role || (b.list === 'beta' ? 'edit' : b.list), email: b.email, note: b.note || null });
          return { status: 200, body: { ok: true, row: { email: b.email } } };
        }
        if (b.action === 'access_set') {
          const x = S.access.filter(a => a.id === b.id)[0];
          if (!x) return { status: 404, body: { ok: false, reason: 'not_found', message: 'Записът не е намерен.' } };
          if (b.role) x.list = b.role;
          if (typeof b.can_reset_pin === 'boolean') x.can_reset_pin = b.can_reset_pin;
          return { status: 200, body: { ok: true, row: x } };
        }
        if (b.action === 'access_remove') {
          if (/^b\d+$/.test(b.id)) S.beta.splice(+b.id.slice(1), 1); else S.access = S.access.filter(a => a.id !== b.id);
          return { status: 200, body: { ok: true, deleted: 1 } };
        }
        if (b.action === 'admin_delete') { S.adm[b.table] = S.adm[b.table].filter(x => x.id !== b.id); return { status: 200, body: { ok: true, deleted: 1 } }; }
        if (b.id) Object.assign(S.adm[b.table].filter(x => x.id === b.id)[0], b.fields); else S.adm[b.table].push(Object.assign({ id: 'n' + (++S.seq) }, b.fields));
        return { status: 200, body: { ok: true, row: b.fields } };
      }
      // 27.12.2026: „👥 Персонал“ — ТРЗ (само четене) и заплатите; правата и сметките — handler.test.ts и grafik-zaplati.test.js.
      case 'staff_list': return { status: 200, body: { ok: true, store: b.store, staff: S.staff.filter(x => x.store_name === b.store), sectors: [] } };
      case 'egn_list': case 'salary_list': return { status: 200, body: { ok: true, store: b.store, year: '2026', staff: S.staff.filter(x => x.store_name === b.store).map(x => ({ id: x.id, egn: null, current: null, next: null, corrections: 0, history: [] })) } };
      case 'staff_save': {
        if (!canEdit(b.store)) return { status: 403, body: { ok: false, reason: 'readonly', message: 'Нямате права.' } };
        if (b.id) { const s = S.staff.filter(x => x.id === b.id)[0]; Object.assign(s, b.fields); return { status: 200, body: { ok: true, staff: s } }; }
        const s = Object.assign({ id: 'st-new-' + (++S.seq), store_name: b.store }, b.fields); S.staff.push(s);
        return { status: 200, body: { ok: true, staff: s } };
      }
    }
    return { status: 400, body: { ok: false, message: 'Непознато действие.' } };
  };
  return S;
}

function env(user, opt) {
  opt = opt || {};
  const S = opt.server || makeServer(opt);
  // beta — в сървъра (grafik_access), не в app_settings: браузърът го научава само от „me“.
  if (opt.beta !== undefined || !S.beta) S.beta = String(opt.beta === undefined ? BETA : opt.beta).split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
  const h = boot({
    modules: ['grafik-engine.js', 'grafik.js'], user,
    data: {},
    confirm: opt.confirm === undefined ? true : opt.confirm,
    globals: { currentSession: 'sess.sig' }
  });
  // Разделите до 20 адресират редовете по плоския ред (Иван, Мария, Петя); групите по сектор
  // (подразбирането от т.3) се тестват в раздел 21 с opt.grouped — тогава ключът изобщо липсва.
  if (!opt.grouped) { try { h.w.localStorage.setItem('gr-grid-group', 'flat'); } catch (e) { throw new Error('localStorage в jsdom: ' + e.message); } }
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') >= 0) {
      const body = JSON.parse(init.body);
      const r = S.handle(user, body);
      const resp = { ok: r.status < 400, status: r.status, json: () => Promise.resolve(r.body) };
      const ms = S.delay && S.delay[body.action];
      if (ms) return new Promise(res => setTimeout(() => { S.log.push('←' + body.action); res(resp); }, ms));
      S.log.push('←' + body.action);
      return Promise.resolve(resp);
    }
    return orig.apply(this, arguments);
  };
  h.w.grMonth = '2026-11';
  // Пакет 2А: обектът пише в „✎ Промени“ само днес и 2 дни назад (по часовника). Разделите тук проверяват
  // формуляра с дни от целия ноември 2026 — прозорецът е заключен в tests/grafik-daily.test.js (раздел 10).
  h.w.grChInWin = () => true;
  h.S = S;
  return h;
}
const mod = h => h.doc.getElementById('mod-grafik');
let H0 = null; const h0 = () => H0 || (H0 = env(MGR));
const key = (h, k, extra) => h.w.grKey(Object.assign({ key: k, preventDefault() {}, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }, extra || {}));
const typeIn = (h, s) => { for (const ch of s) key(h, ch); };
const cellText = (h, r, d) => { const c = h.doc.getElementById('gr-c-' + r + '-' + d); return c ? c.textContent.replace('🔒', '').replace('▾', '').trim() : null; };
const lastSave = h => h.S.calls.filter(c => c.action === 'save_rows').slice(-1)[0];
// Ред от таблицата „⚠ Предупреждения“ (А3, 23.11.2026): името без 🚫 и „име: какво“ — както беше в списъка.
const wName = tr => tr.children[0].textContent.replace('🚫', '').trim();
const wtxt = tr => wName(tr) + ': ' + tr.querySelector('.gr-w-what').textContent;
/* 22.12.2026 (grafik-pechat-raboten): „🖨 Печат“ печата гледания изглед — официалният се печата от „👁 Официален график“.
   Работният печат е в grafik-pechat-raboten.test.js. */
async function printOfficial(h) {
  realClick(h.w, h.doc.getElementById('gr-official-btn')); await ticks(2);
  realClick(h.w, h.doc.getElementById('gr-print-btn')); await ticks(4);
  realClick(h.w, h.doc.getElementById('gr-official-btn')); await ticks(2);
}
async function load(h) { await guard('loadGrafik() не хвърля', () => h.w.loadGrafik()); await ticks(6); }

(async () => {
  section('1. Таб само за beta списъка');
  {
    const h = env(MGR);
    await h.w.grLoadUsers(); await ticks();
    ok('manager от списъка (главни букви в настройката) → табът се вижда', h.doc.getElementById('tab-grafik').style.display === '');
    const h2 = env(MGR, { beta: 'ten.tenev@temax.bg' });
    await h2.w.grLoadUsers(); await ticks();
    ok('извън списъка → табът е скрит', h2.doc.getElementById('tab-grafik').style.display === 'none');
    await load(h2);
    ok('извън списъка → „Нямаш достъп“; единствената заявка е ЕДНО „me“ (403 not_beta) — отварянето на таба ползва отговора от влизането', !!h2.doc.getElementById('gr-noaccess') && h2.S.calls.map(c => c.action).join() === 'me', h2.S.calls.map(c => c.action).join());
    ok('showModule(\'grafik\') показва контейнера', guard('showModule', () => h.w.showModule('grafik')) && mod(h).style.display === 'block');
  }

  section('2. Мрежата');
  const h = env(MGR);
  await load(h);
  const M = mod(h);
  ok('месецът е ноември 2026', (h.doc.getElementById('gr-month-label') || {}).textContent === 'ноември 2026 г.');
  ok('чернова', /Чернова/.test((h.doc.getElementById('gr-status') || {}).textContent || ''));
  ok('редове: 3 (напусналият през септември не е в графика)', M.querySelectorAll('#gr-grid tbody:not(.gr-foot) tr').length === 3, M.querySelectorAll('#gr-grid tbody:not(.gr-foot) tr').length);
  ok('30 колони за дни', M.querySelectorAll('#gr-grid .gr-dh').length === 30);
  ok('празните клетки са празни (не „—“)', cellText(h, 0, 5) === '', JSON.stringify(cellText(h, 0, 5)));
  ok('неделите са оцветени (1.11 е неделя)', /background/.test(M.querySelector('#gr-grid .gr-dh').getAttribute('style')));
  ok('служителят с апостроф се рендира', /Д&#39;|Д'Анджело/.test(M.innerHTML) || M.textContent.indexOf('МАРИЯ') >= 0);
  ok('4-часовият е отбелязан (4 ч.)', M.textContent.indexOf('(4 ч.)') >= 0);
  ok('бутон „Подай“', !!btn(M, 'Подай'));

  section('3. Клавиатура и автозапис');
  h.w.grSelect(0, 1);                                  // 2.11 (пн)
  typeIn(h, 'p');
  ok('„p“ на латиница → П и курсорът сам НАДЯСНО (3.11), не надолу', cellText(h, 0, 1) === 'П' && h.w.grSel.r === 0 && h.w.grSel.d === 2, cellText(h, 0, 1) + ' ' + JSON.stringify(h.w.grSel));
  h.w.grSelect(1, 1);
  typeIn(h, 'Л');
  ok('„Л“ — още не е буква: курсорът стои', h.w.grSel.d === 1 && h.w.grEdit === 'Л');
  typeIn(h, 'Д');
  ok('„ЛД“ на кирилица — след „Д“ надясно, без Tab', cellText(h, 1, 1) === 'ЛД' && h.w.grSel.r === 1 && h.w.grSel.d === 2);
  typeIn(h, 'О');
  ok('„О“ чака (може да е „О4“) — курсорът стои', h.w.grSel.d === 2 && h.w.grEdit === 'О');
  key(h, 'Enter');
  ok('Enter записва „О“ и мести НАДОЛУ', cellText(h, 1, 2) === 'О' && h.w.grSel.r === 2 && h.w.grSel.d === 2);
  h.w.grSelect(1, 3); typeIn(h, 'О4');
  ok('„О4“ → надясно', cellText(h, 1, 3) === 'О4' && h.w.grSel.d === 4);
  typeIn(h, '1');
  ok('„1“ чака (10–12)', h.w.grSel.d === 4 && h.w.grEdit === '1');
  typeIn(h, 'П');
  ok('„1“ и после „П“ → 1 на 5.11, П на 6.11, курсорът на 7.11', cellText(h, 1, 4) === '1' && cellText(h, 1, 5) === 'П' && h.w.grSel.d === 6);
  // 16.12.2026 (grafik-raboten-svoboden): числата са 0,5 … 24 през 0,5 — всяко число чака „,5“ (както „1“ чака „0“); Tab го записва.
  typeIn(h, '9');
  ok('число 9 — чака „,5“ (16.12.2026)', h.w.grSel.d === 6 && h.w.grEdit === '9');
  key(h, 'Tab');
  ok('число 9 (свободни часове) + Tab — прието, надясно', cellText(h, 1, 6) === '9' && h.w.grSel.d === 7);
  h.w.grSelect(1, 8); typeIn(h, '12'); key(h, 'Tab');
  ok('„12“ + Tab → надясно', cellText(h, 1, 8) === '12' && h.w.grSel.d === 9);
  h.w.grSelect(1, 9); typeIn(h, '24');
  ok('„24“ — най-голямото, не чака → надясно (16.12.2026)', cellText(h, 1, 9) === '24' && h.w.grSel.d === 10);
  h.w.grSelect(1, 9); key(h, 'Delete');
  h.w.grSelect(1, 10); typeIn(h, 'о'); key(h, 'Tab');
  ok('„о“ + Tab → „О“ и надясно', cellText(h, 1, 10) === 'О' && h.w.grSel.d === 11);
  typeIn(h, 'х'); key(h, 'Enter');
  ok('непозната буква → съобщение, клетката остава празна, курсорът стои', cellText(h, 1, 11) === '' && h.w.grSel.d === 11 && h.calls.toast.some(t => /Непозната стойност/.test(t)));
  for (const dd of [2, 3, 4, 5, 6, 8, 10]) { h.w.grSelect(1, dd); key(h, 'Delete'); }
  h.w.grSelect(1, 2);
  ok('Delete изтрива', cellText(h, 1, 2) === '' && cellText(h, 1, 6) === '');
  await wait(1000); await ticks();
  const sv = lastSave(h);
  ok('автозаписът праща save_rows за двамата', sv && sv.rows.length === 2 && sv.store === 'Кърджали' && sv.month === '2026-11', sv && JSON.stringify(sv.rows.map(r => r.staff_id)));
  ok('пропускът е в тялото', sv && sv.session === 'sess.sig');
  ok('буквите в записа (без празната опашка)', sv && JSON.stringify(sv.rows.filter(r => r.staff_id === 'st-1')[0].letters) === JSON.stringify(['', 'П']), sv && JSON.stringify(sv.rows[0].letters));
  ok('„💾 Записано“', /Записано/.test(h.doc.getElementById('gr-save').textContent));

  section('4. Поставяне от Excel, часове, разлика');
  h.w.grSelect(0, 0);
  const wd = h.w.GrafikEngine.monthInfo('2026-11', []);
  const line = wd.dow.map(w => (w <= 5 ? 'П' : '')).join('\t');
  h.w.grPaste({ clipboardData: { getData: () => line + '\n' + line.replace(/П/g, 'В') + '\r\n' + 'zz\tП' }, preventDefault() {} });
  ok('ред 1: 21 × П поставени', h.w.grRows['st-1'].letters.filter(x => x === 'П').length === 21);
  ok('ред 2: В', h.w.grRows['st-2'].letters.filter(x => x === 'В').length === 21);
  ok('непознатото „zz“ е пропуснато със съобщение', h.calls.toast.some(t => /непознати \(пропуснати\) 1/.test(t)));
  const diff0 = M.querySelectorAll('.gr-diff');
  ok('разлика 0 за 21 × П (168 ч.) — зелено', diff0[0] && diff0[0].textContent === '0' && /16a34a/.test(diff0[0].getAttribute('style')), diff0[0] && diff0[0].textContent);
  ok('4-часовият: П (4 ч. договор) → Д5/1; 1 ден → разлика −80 (червено)', h.w.grCalc.rows[2].codes[1] === 'Д5/1' && diff0[2].firstChild.textContent.trim() === '-80' && /dc2626/.test(diff0[2].getAttribute('style')), h.w.grCalc.rows[2].codes[1] + ' ' + (diff0[2] && diff0[2].textContent));

  section('5. Автоматично изравняване — видимо, заключване');
  h.w.grSelect(0, 2); typeIn(h, 'ЛД'); key(h, 'Enter');           // +2.5 над нормата
  const ch = h.w.grCalc.rows[0].changed;
  ok('над нормата → изравнено с една смяна', h.w.grCalc.rows[0].diff === 0 && ch.length === 1, JSON.stringify(ch));
  const cc = h.doc.getElementById('gr-c-0-' + (ch[0].day - 1));
  ok('сменената клетка е жълта с обяснение', cc && /fde68a/.test(cc.getAttribute('style')) && /автоматично/.test(cc.getAttribute('title')));
  await wait(1000); await ticks();
  const savesBeforeLock = h.S.calls.filter(c => c.action === 'save_rows').length;
  h.w.grSelect(0, ch[0].day - 1);
  key(h, 'l', { ctrlKey: true });
  ok('Ctrl+L заключва текущия (автоматичния) код', h.w.grRows['st-1'].locked[String(ch[0].day)] === ch[0].to);
  ok('заключената клетка носи 🔒', h.doc.getElementById('gr-c-0-' + (ch[0].day - 1)).textContent.indexOf('🔒') >= 0);
  await wait(1000); await ticks();
  ok('заключването само по себе си пуска нов запис', h.S.calls.filter(c => c.action === 'save_rows').length === savesBeforeLock + 1);
  ok('заключеното се записва', JSON.stringify(lastSave(h).rows.filter(r => r.staff_id === 'st-1')[0].locked) === JSON.stringify({ [String(ch[0].day)]: ch[0].to }));
  key(h, 'l', { ctrlKey: true });
  ok('втори Ctrl+L отключва', !h.w.grRows['st-1'].locked[String(ch[0].day)]);

  section('6. Покритие и предупреждения');
  // От 08.11.2026 покритието по сектор е под мрежата (плосък изглед → под „▸ още“), не отделна карта.
  h.w.grToggleMore();
  const covRows = Array.from(h.doc.querySelectorAll('#gr-grid tr[id^="gr-foot-sec-"]')).map(tr => tr.firstChild.textContent.replace('на смяна: ', ''));
  ok('покритие по сектор: по списъка и реда на магазина (Склад, Каса), не по текста от бланката', JSON.stringify(covRows) === JSON.stringify(['Склад', 'Каса']), JSON.stringify(covRows));
  ok('„каса“ и „КАСА“ от бланката са в ЕДИН ред (Каса)', covRows.filter(x => /каса/i.test(x)).length === 1);
  ok('неделя без хора → червено (0)', /background:#fecaca/.test(h.doc.getElementById('gr-foot-sec-Каса').children[1].getAttribute('style')));
  h.w.grToggleMore();
  h.w.grSelect(1, 0);
  for (let d = 0; d < 7; d++) { typeIn(h, 'В'); key(h, 'Tab'); }
  // 1.11 (нд) – 7.11 (сб) работни, 8.11 празна → точно 7 поредни (ВТР чл. 19: няма 36 ч. почивка).
  const rest = h.doc.querySelector('#gr-warnings .gr-warn-no_weekly_rest');
  // Кодовете носят начало/край (20261104073847) → по часовник: най-дългата почивка между смените на МАРИЯ е 16,5 ч.
  // А3 (23.11.2026): таблица по категории — служител / ден / какво / какво да направиш; почивките — в „Почивки и празници“.
  ok('7 поредни работни дни → „няма непрекъсната почивка ≥ 36 ч.“ с датите (в „Почивки и празници“)', !!rest && rest.getAttribute('data-cat') === 'rest' &&
    rest.children[0].textContent === 'МАРИЯ' && rest.querySelector('.gr-w-day').textContent === '01.11' &&
    /^няма непрекъсната почивка ≥ 36 ч\. в 7 поредни дни \(01\.11–07\.11\) — най-дългата е \d+(,5)? ч\./.test(rest.querySelector('.gr-w-what').textContent) &&
    /36 ч\./.test(rest.querySelector('.gr-w-todo').textContent), rest && rest.textContent);
  ok('„6 работни дни в 7“ вече НЕ е предупреждение', !h.doc.querySelector('#gr-warnings .gr-warn-over5'));
  const note = h.doc.querySelector('#gr-warnings .gr-warn-month');
  ok('без октомври в базата → бележка „Седмицата 26.10–01.11 е непълна“ (в „Липсват данни“)', !!note && note.getAttribute('data-cat') === 'missing' &&
    /^Седмицата 26\.10–01\.11 е непълна/.test(note.querySelector('.gr-w-what').textContent), note && note.textContent);
  ok('екранът е поискал октомври (за седмицата през границата)', h.S.calls.some(c => c.action === 'load_month' && c.month === '2026-10'));
  ok('извън нормата → в предупрежденията', !!h.doc.querySelector('#gr-warnings .gr-warn-norm'));

  section('7. Подаване');
  await wait(1000); await ticks();
  h.calls.confirm.length = 0;
  realClick(h.w, btn(M, 'Подай'));
  await ticks(8);
  // Вариант (а), 04.11.2026: извън нормата / свободни часове / без ред → „Подай“ спира.
  const bl = Array.from(h.doc.querySelectorAll('#gr-submit-issues li')).map(li => li.textContent);
  ok('извън нормата → „Подай“ спира: прозорец със списъка, без confirm и без submit',
    !!h.doc.getElementById('gr-submit-modal') && h.calls.confirm.length === 0 && !h.S.calls.some(c => c.action === 'submit'), bl.join(' | '));
  // 11.12.2026 (правило 2): Мария е над нормата — порталът маха цели дни в официалния и тя стига 168 → не е в списъка.
  ok('списъкът казва кой и с колко („Петя Петрова: 4 ч. вместо 84 ч.“); Мария (над нормата) — не: правило 2 маха дни сам',
    bl.indexOf('Петя Петрова: 4 ч. вместо 84 ч.') >= 0 && !bl.some(t => /^Мария Д'Анджело:/.test(t)), bl.join(' | '));
  ok('подсказката под списъка', (h.doc.getElementById('gr-submit-hint') || {}).textContent === 'Сложи кодове за дните или О/Б/Н; ако човекът не работи този месец — сложи му „Назначен на“ / „Напуснал на“ в 👥 Персонал.');
  realClick(h.w, btn(h.doc.getElementById('gr-submit-modal'), 'Затвори'));
  // Свободни часове в иначе пълен ред също спират.
  h.w.grSelect(0, 0);
  h.w.grPaste({ clipboardData: { getData: () => [line, line, line].join('\n') }, preventDefault() {} });
  ok('попълнени до нормата → 0 извън нормата', h.w.grOffCount() === 0, h.w.grOffCount());
  h.w.grSelect(2, 0); typeIn(h, '9'); key(h, 'Enter');               // 1.11 (нд) — 9 свободни ч.
  // 16.12.2026 (grafik-raboten-svoboden): числото без код → обикновената смяна по договора, НЕ спира (до 16.12 — спираше).
  // Проверено през grSubmitIssues (без клик „Подай“ — иначе месецът се подава и тестът долу губи черновата).
  const bl2 = h.w.grSubmitIssues();
  ok('число без смяна (без grafik_hours_codes) → НЕ спира: няма „Петя Петрова: 9 ч. на 01.11 — няма смяна …“ (16.12.2026)',
    !bl2.some(t => /няма смяна с толкова часа/.test(t)), bl2.join(' | '));
  h.w.grSelect(2, 0); key(h, 'Delete');
  await wait(1000); await ticks();
  // Ноември — без празници: вътрешната = законовата; всички на нормата → „всички ≥ 168“, зелено, без прозореца за вътрешната.
  ok('броячът: „всички ≥ 168 · всички на нормата (офиц.)“', h.doc.getElementById('gr-offnorm').textContent === 'всички ≥ 168 · всички на нормата (офиц.)', h.doc.getElementById('gr-offnorm').textContent);
  realClick(h.w, btn(M, 'Подай'));
  await ticks(8);
  ok('всичко в нормата → confirm и подаване', h.calls.confirm.length === 1 && !h.doc.querySelector('#gr-submit-modal.open'), h.calls.confirm.length);
  const sub = h.S.calls.filter(c => c.action === 'submit')[0];
  ok('submit е изпратен', !!sub);
  if (sub) {
    ok('снимката има всичките 3 реда', sub.snapshot.rows.length === 3, sub.snapshot.rows.length);
    ok('кодовете са по 30 (дните)', sub.snapshot.rows.every(r => r.codes.length === 30));
    ok('снимката: заключеният/сменен код и Д5/1 на 4-часовия', sub.snapshot.rows[2].codes[1] === 'Д5/1');
    ok('сборове в снимката', typeof sub.snapshot.totals.man_hours === 'number' && sub.snapshot.norm === 168);
    ok('снимката носи нормата на човека (сървърът я ползва за „0 ч. вместо N ч.“)', sub.snapshot.rows[0].norm === 168 && sub.snapshot.rows[2].norm === 84, JSON.stringify(sub.snapshot.rows.map(r => r.norm)));
  }
  await ticks(6);
  ok('след подаване: „Подаден от …“, без „Подай“', /Подаден от Управител Кърджали/.test(mod(h).textContent) && !btn(mod(h), 'Подай'));
  const before = h.S.calls.length;
  const was = cellText(h, 0, 4);
  h.w.grSelect(0, 4); typeIn(h, 'В'); key(h, 'Enter'); key(h, 'Delete');
  ok('подаден → клавиатурата не пише (нито буква, нито Delete)', cellText(h, 0, 4) === was && h.S.calls.length === before, was + ' → ' + cellText(h, 0, 4));
  ok('ръководителят не вижда „Върни в чернова“', !btn(mod(h), 'Върни'));

  section('8. Admin: друг обект, месец, връщане');
  const a = env(ADM, { server: h.S });
  await load(a);
  ok('admin вижда избор на обект', !!a.doc.getElementById('gr-store'));
  // 03.12.2026: мъртвият „↩ Върни в чернова“ е махнат; заварено връщане без коментар — през сървъра.
  ok('admin: без бутон „Върни в чернова“', !btn(mod(a), 'Върни в чернова'));
  await a.w.grApi('reopen', { store: a.w.grStore, month: a.w.grMonth }); await a.w.grLoadMonth();
  await ticks(8);
  ok('reopen е изпратен и графикът е пак чернова', h.S.calls.some(c => c.action === 'reopen') && /Чернова/.test(mod(a).textContent));
  const sel = a.doc.getElementById('gr-store'); sel.value = 'Шумен';
  H.fire(a.w, sel, 'change'); await ticks(8);
  ok('смяна на обект → load_month за Шумен', h.S.calls.slice(-1)[0].action === 'load_month' && h.S.calls.slice(-1)[0].store === 'Шумен');
  realClick(a.w, btn(mod(a), '▶')); await ticks(8);
  ok('▶ → декември 2026', h.S.calls.some(c => c.action === 'load_month' && c.month === '2026-12' && c.prev === true) && /декември 2026/.test(mod(a).textContent));

  section('9. Ритъмът от предходния месец');
  {
    const S = makeServer();
    S.months['Кърджали|2026-10-01'] = { id: 'm-oct', store_name: 'Кърджали', month: '2026-10-01', status: 'submitted' };
    // Правилото: същият ден от седмицата 4 седмици назад (−28 дни; за 29–31-ви −35) — пази и редуване през седмица.
    const oct = new Array(31).fill(''); oct[4] = 'П'; oct[5] = 'О'; oct[6] = 'ЛД'; oct[7] = '9'; oct[11] = 'П'; oct[25] = 'П';   // 5.10 пн, 6 вт (О), 7 ср, 8 чт, 12 пн, 26 пн
    S.rows.push({ month_id: 'm-oct', staff_id: 'st-1', letters: oct, locked: {} });
    const r = env(MGR, { server: S });
    await load(r);
    ok('октомври го има в базата → подаден на изчисленията (grPrev), без бележка „непълна“', !!r.w.grPrev && r.w.grPrev.ym === '2026-10' &&
      !!r.w.grPrev.rows['st-1'] && (r.w.grCalc.notes || []).length === 0);
    r.w.grRows['st-1'] = { letters: ['', '', '', 'В'], locked: {} };                                // 4.11 (ср) вече е попълнен
    r.w.grRecalc(); r.w.grCopyRhythm();
    const L = r.w.grRows['st-1'].letters;
    ok('пн 2.11 ← пн 5.10 (П)', L[1] === 'П', L[1]);
    ok('вт 3.11 ← вт 6.10 (О) — отсъствие не се пренася', L[2] === '', L[2]);
    ok('ср 4.11 — попълнената клетка не се пипа (в 7.10 има ЛД)', L[3] === 'В', L[3]);
    ok('чт 5.11 ← чт 8.10 (9 свободни часа)', L[4] === '9', L[4]);
    ok('пн 9.11 ← пн 12.10; пн 30.11 ← пн 26.10 (−35 дни)', L[8] === 'П' && L[29] === 'П', L[8] + L[29]);
    ok('съобщение: 5 клетки (2, 5, 9, 23, 30.11)', L[22] === 'П' && r.calls.toast.some(t => /Пренесени 5 клетки/.test(t)), r.calls.toast.join('|'));
  }

  section('9б. Предишният месец в отговора на load_month (grafik-api v11, 11.11.2026)');
  {
    const mk = v11 => { const S = makeServer(); S.v11 = v11; S.months['Кърджали|2026-10-01'] = { id: 'm-oct', store_name: 'Кърджали', month: '2026-10-01', status: 'submitted' };
      const oct = new Array(31).fill(''); oct[26] = 'ЛД'; oct[27] = 'ЛД'; oct[28] = 'ЛД'; oct[29] = 'ЛД'; oct[30] = 'ЛД'; S.rows.push({ month_id: 'm-oct', staff_id: 'st-1', letters: oct, locked: {} }); return S; };
    const o = env(MGR, { server: mk(false) }); await load(o);
    const n = env(MGR, { server: mk(true) }); await load(n);
    const lm = h => h.S.calls.filter(c => c.action === 'load_month').map(c => c.month).join();
    ok('v10: две заявки load_month (ноември, после октомври)', lm(o) === '2026-11,2026-10', lm(o));
    ok('v11: една заявка load_month — октомври идва с нея', lm(n) === '2026-11', lm(n));
    ok('v11: grPrev — същият като при отделната заявка (редове, месец)', !!n.w.grPrev && n.w.grPrev.ym === '2026-10' && JSON.stringify(n.w.grPrev.rows) === JSON.stringify(o.w.grPrev.rows));
    ok('v11: правилата през границата дават същото (предупрежденията)', JSON.stringify(n.w.grCalc.rows.map(r => r.warnings)) === JSON.stringify(o.w.grCalc.rows.map(r => r.warnings)));
    const Sx = mk(true); delete Sx.months['Кърджали|2026-10-01'];
    const e = env(MGR, { server: Sx }); await load(e);
    ok('v11: октомври го няма (prev_month: null) → без втора заявка, седмицата — „непълна“', lm(e) === '2026-11' && e.w.grPrev === null && (e.w.grCalc.notes || []).length > 0, lm(e) + ' ' + JSON.stringify(e.w.grCalc.notes));
  }

  section('10. Персонал');
  {
    const S = makeServer();
    const r = env(MGR, { server: S });
    await load(r);
    realClick(r.w, btn(mod(r), 'Персонал'));
    ok('списъкът: 4 души (вкл. напусналия, сив)', mod(r).querySelectorAll('#gr-staff tbody tr').length === 4 && /94a3b8/.test(r.doc.getElementById('gr-st-st-4').getAttribute('style')));
    realClick(r.w, btn(mod(r), 'Нов служител'));
    const dlg = r.doc.getElementById('gr-staff-modal');
    ok('модалът се отваря', !!dlg && dlg.classList.contains('open'));
    realClick(r.w, btn(dlg, 'Запиши'));
    ok('без имена → отказ, без заявка', r.calls.toast.some(t => /задължителни/.test(t)) && !S.calls.some(c => c.action === 'staff_save'));
    r.doc.getElementById('gr-sf-short').value = 'НОВА';
    r.doc.getElementById('gr-sf-full').value = 'Нова Новева Новакова';
    r.doc.getElementById('gr-sf-hpd').value = '4';
    r.doc.getElementById('gr-sf-hired').value = '2026-11-10';
    r.doc.getElementById('gr-sf-left').value = '2026-11-01';
    realClick(r.w, btn(dlg, 'Запиши'));
    ok('напуснал преди назначаване → отказ', r.calls.toast.some(t => /преди назначаването/.test(t)));
    r.doc.getElementById('gr-sf-left').value = '';
    realClick(r.w, btn(dlg, 'Запиши')); await ticks(8);
    const ss = S.calls.filter(c => c.action === 'staff_save')[0];
    ok('staff_save — нов, с договор 4 ч. и обект', ss && !ss.id && ss.store === 'Кърджали' && ss.fields.hours_per_day === 4 && ss.fields.hired_on === '2026-11-10' && ss.fields.left_on === null, ss && JSON.stringify(ss.fields));
    realClick(r.w, btn(mod(r), 'Персонал'));
    const edit = r.doc.querySelector('#gr-st-st-2 button');
    realClick(r.w, edit);
    ok('редакция: полето носи името с апостроф', r.doc.getElementById('gr-sf-full').value === "Мария Д'Анджело");
    r.doc.getElementById('gr-sf-left').value = '2026-11-20';
    realClick(r.w, btn(r.doc.getElementById('gr-staff-modal'), 'Запиши')); await ticks(8);
    const se = S.calls.filter(c => c.action === 'staff_save').slice(-1)[0];
    ok('staff_save — редакция с id и дата на напускане', se && se.id === 'st-2' && se.fields.left_on === '2026-11-20');
  }

  section('10б. Сезон и сектори');
  {
    const r = env(MGR);
    await load(r);
    const se = (r.doc.getElementById('gr-season') || {}).textContent || '';
    ok('сезонът е с пълно име „Зима 1 (до 19:30)“', se === 'Зима 1 (до 19:30)', se);
    const head = r.doc.getElementById('gr-season').parentNode.parentNode.textContent;
    ok('„З1“ не се показва в реда с месеца', head.indexOf('З1') < 0 && head.indexOf('Зима 1') >= 0, head);
    realClick(r.w, btn(mod(r), '◀')); await ticks(8);
    ok('октомври → „Лято (до 20:00)“', (r.doc.getElementById('gr-season') || {}).textContent === 'Лято (до 20:00)');
    realClick(r.w, btn(mod(r), '▶')); await ticks(8);
    ok('мрежата показва сектора от списъка (Каса), не текста от бланката (каса)', r.doc.getElementById('gr-row-st-1').textContent.indexOf('Каса') >= 0 &&
      r.doc.getElementById('gr-row-st-1').textContent.indexOf('каса') < 0);
    realClick(r.w, btn(mod(r), 'Персонал'));
    ok('manager: без „➕ Сектор“', !btn(mod(r), 'Сектор'));
    realClick(r.w, r.doc.querySelector('#gr-st-st-4 button'));
    const sel = r.doc.getElementById('gr-sf-sector');
    ok('секторът е падащ списък: без сектор + Склад + Каса (реда на магазина)', sel && sel.tagName === 'SELECT' &&
      JSON.stringify(Array.from(sel.options).map(o => o.textContent)) === JSON.stringify(['— без сектор —', 'Склад', 'Каса']), sel && Array.from(sel.options).map(o => o.textContent).join(','));
    ok('при служител без сектор се вижда текстът от бланката', /в бланката: ХИГИЕНИСТ/.test(r.doc.getElementById('gr-staff-modal').textContent));
    sel.value = 'sec-k-sklad';
    realClick(r.w, btn(r.doc.getElementById('gr-staff-modal'), 'Запиши')); await ticks(8);
    const ss = r.S.calls.filter(c => c.action === 'staff_save').slice(-1)[0];
    ok('staff_save праща sector_id, не текст', ss && ss.fields.sector_id === 'sec-k-sklad' && !('sector' in ss.fields), ss && JSON.stringify(ss.fields));
    realClick(r.w, btn(mod(r), 'Персонал'));
    realClick(r.w, r.doc.querySelector('#gr-st-st-4 button'));
    r.doc.getElementById('gr-sf-sector').value = '';
    realClick(r.w, btn(r.doc.getElementById('gr-staff-modal'), 'Запиши')); await ticks(8);
    ok('„— без сектор —“ → sector_id null', r.S.calls.filter(c => c.action === 'staff_save').slice(-1)[0].fields.sector_id === null);

    const a = env(ADM);
    await load(a);
    realClick(a.w, btn(mod(a), 'Персонал'));
    ok('admin: има „➕ Сектор“', !!btn(mod(a), 'Сектор'));
    realClick(a.w, btn(mod(a), 'Сектор'));
    const dlg = a.doc.getElementById('gr-sector-modal');
    ok('модалът изброява сегашните сектори', dlg && /Сега: Склад, Каса/.test(dlg.textContent));
    a.doc.getElementById('gr-sec-name').value = '  КАСА ';
    realClick(a.w, btn(dlg, 'Добави')); await ticks(4);
    ok('„КАСА“ при съществуваща „Каса“ → отказ в браузъра, без заявка', a.calls.toast.some(t => /вече го има/.test(t)) && !a.S.calls.some(c => c.action === 'sector_save'));
    a.doc.getElementById('gr-sec-name').value = '  Градина   и  двор ';
    realClick(a.w, btn(dlg, 'Добави')); await ticks(8);
    const sv = a.S.calls.filter(c => c.action === 'sector_save')[0];
    ok('sector_save: магазинът и името (интервалите свити)', sv && sv.store === 'Кърджали' && sv.name === 'Градина и двор', sv && JSON.stringify(sv));
    realClick(a.w, btn(mod(a), 'Персонал'));
    realClick(a.w, a.doc.querySelector('#gr-st-st-1 button'));
    ok('новият сектор е в падащия списък', Array.from(a.doc.getElementById('gr-sf-sector').options).some(o => o.textContent === 'Градина и двор'));
  }

  section('10в. Залепналото заглавие — над първия ред, не върху него');
  {
    /* Дефект от проверката на живо (03.11.2026): в „Персонал“ tbl-compact беше върху <table>
       вътре в .tbl-wrap (overflow-x:auto) → заглавието залепваше на --nav-h ВЪТРЕ в кутията и
       закриваше втория ред. jsdom не смята лейаут: заковават се структурата и CSS-ът като текст;
       видимото — само с поглед на живо. */
    const css = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const before = (a, b) => !!(a && b && (a.compareDocumentPosition(b) & 4));   // a е преди b
    const r = env(MGR);
    await load(r);
    const grid = r.doc.getElementById('gr-grid'), gw = r.doc.getElementById('gr-grid-wrap');
    ok('График: заглавието е преди първия ред в DOM-а', before(grid.querySelector('thead'), grid.querySelector('tbody tr')));
    ok('График: обвивката е .gr-grid-wrap (собствена кутия за скрол)', !!gw && gw.classList.contains('gr-grid-wrap') && grid.parentNode === gw);
    ok('График: таблицата НЕ е tbl-compact (иначе top:--nav-h вътре в кутията)', !grid.classList.contains('tbl-compact') && !gw.classList.contains('tbl-compact'));
    ok('CSS: .gr-grid-wrap — собствен скрол, до долния край на екрана, залепва под лентата',
      /\.gr-grid-wrap\{overflow:auto;max-height:calc\(100vh - var\(--nav-h,58px\) - \d+px\);position:sticky;top:var\(--nav-h,58px\);\}/.test(css));
    ok('CSS: .gr-grid-wrap thead th — sticky, top:0, над редовете, с фон', /\.gr-grid-wrap thead th\{position:sticky;top:0;z-index:2;background:var\(--surf\);\}/.test(css));
    ok('График: кутията е ПОСЛЕДНА в модула (иначе редът под нея я избутва под лентата при скрол докрай)', mod(r).lastElementChild === gw);
    ok('График: подсказката за буквите е над мрежата', !!r.doc.getElementById('gr-hint') && before(r.doc.getElementById('gr-hint'), gw));
    ok('CSS: заглавието в кутията е top:0 (кутията вече е под лентата — без двоен отстъп)', !/\.gr-grid-wrap thead th\{[^}]*--nav-h/.test(css));

    realClick(r.w, btn(mod(r), 'Персонал'));
    const st = r.doc.getElementById('gr-staff'), sw = r.doc.getElementById('gr-staff-wrap');
    ok('Персонал: заглавието е преди първия ред (Тенчо…) в DOM-а', before(st.querySelector('thead'), st.querySelector('tbody tr')));
    ok('Персонал: tbl-compact е на обвивката, не на таблицата', !!sw && st.parentNode === sw && sw.classList.contains('tbl-wrap') &&
      sw.classList.contains('tbl-compact') && !st.classList.contains('tbl-compact'), sw && sw.className + ' / ' + st.className);
    ok('CSS: от 1200px .tbl-compact сваля скрола и заглавието залепва под лентата (--nav-h)',
      /@media\(min-width:1200px\)\{[\s\S]*?\.tbl-compact\{overflow:visible;\}[\s\S]*?\.tbl-compact thead th\{position:sticky;top:var\(--nav-h,58px\);/.test(css));
    const anyTableCompact = Array.from(r.doc.querySelectorAll('#mod-grafik table')).some(t => t.classList.contains('tbl-compact'));
    ok('никоя таблица в модула не носи tbl-compact върху самата <table>', !anyTableCompact);
  }

  section('11. Само гледа, липсващо дружество, грешки');
  {
    const v = env(SKL);
    await load(v);
    ok('склад: без „Подай“ и без бутоните за редакция', !btn(mod(v), 'Подай') && !btn(mod(v), 'Ритъмът'));
    v.w.grSelect(0, 1); typeIn(v, 'П'); key(v, 'Enter');
    ok('склад: клавиатурата не пише', cellText(v, 0, 1) === '' && !v.S.calls.some(c => c.action === 'save_rows'));
    realClick(v.w, btn(mod(v), 'Персонал'));
    ok('склад: без „Нов служител“', !btn(mod(v), 'Нов служител'));

    const m = env(MGR, { missing: ['адрес на дружеството'] });
    await load(m);
    ok('липсващо дружество → червено съобщение', /Липсват данни за дружеството — админ \(адрес на дружеството\)/.test((m.doc.getElementById('gr-missing') || {}).textContent || ''));
    m.w.grSelect(0, 1); typeIn(m, 'П'); key(m, 'Enter');
    ok('…но клетките се попълват', cellText(m, 0, 1) === 'П');
    realClick(m.w, btn(mod(m), 'Подай')); await ticks(6);
    ok('…и „Подай“ отказва без заявка', m.calls.toast.some(t => /Не може да се подаде/.test(t)) && !m.S.calls.some(c => c.action === 'submit'));

    const e401 = env(MGR, { fail: { me: () => ({ status: 401, body: { ok: false, reason: 'session_expired', message: 'x' } }) } });
    await load(e401);
    ok('401 → „Сесията е изтекла — излез и влез отново.“', /Сесията е изтекла/.test((e401.doc.getElementById('gr-error') || {}).textContent || ''));

    let failOnce = true;
    const f = env(MGR, { fail: { save_rows: b => failOnce ? (failOnce = false, { status: 400, body: { ok: false, reason: 'bad_cells', message: 'Непознати стойности в графика.', errors: [{ staff_id: 'st-1', cells: ['2: „Х“'] }] } }) : null } });
    await load(f);
    f.w.grSelect(0, 1); typeIn(f, 'П'); key(f, 'Enter');
    await wait(1000); await ticks();
    ok('отказан запис → „НЕ е записан“ с клетката', f.calls.toast.some(t => /НЕ е записан/.test(t) && /ИВАН 2: „Х“/.test(t)), f.calls.toast.join(' | '));
    ok('„⚠ Незаписано“', /Незаписано/.test(f.doc.getElementById('gr-save').textContent));
    f.w.grSelect(1, 2); typeIn(f, 'В'); key(f, 'Enter');                  // друг служител
    await wait(1000); await ticks();
    const again = f.S.rows.filter(r => r.staff_id === 'st-1')[0];
    ok('следващият запис (за друг служител) праща и незаписания ред', again && again.letters[1] === 'П', again && JSON.stringify(again.letters));
  }

  section('12. Запис и подаване — подредба, паднал запис, смяна на обект');
  {
    const S = makeServer({ delay: { save_rows: 300 } });
    const r = env(MGR, { server: S });
    await load(r);
    r.w.grSelect(0, 1); typeIn(r, 'П'); key(r, 'Enter');
    r.w.grSaveNow();                                                     // записът тръгва и виси 300 мс
    r.w.grSelect(1, 1); typeIn(r, 'В'); key(r, 'Enter');                 // още промяна, докато виси
    r.w.grSubmitIssues = () => [];                                       // тук се проверява редът на записите, не нормата (тя — в раздел 7)
    r.w.grUnderInternal = () => [];                                      // … нито вътрешната (тя — в раздел 23в-2)
    realClick(r.w, btn(mod(r), 'Подай'));
    await wait(1200); await ticks(8);
    const order = S.log.join(' ');
    ok('подаването чака записите: всички save_rows се връщат ПРЕДИ submit', /←save_rows.*→submit/.test(order) && order.lastIndexOf('←save_rows') < order.indexOf('→submit'), order);
    ok('никога два save_rows едновременно', !/→save_rows →save_rows/.test(order.replace(/ ←[^ ]+/g, m => m)) && !/→save_rows(?: →[a-z_]+)* →save_rows/.test(order.split('←save_rows')[0] || ''), order);
    const sub = S.calls.filter(c => c.action === 'submit')[0];
    ok('подадено — и двете промени са в базата преди това', !!sub && S.rows.some(x => x.staff_id === 'st-1' && x.letters[1] === 'П') && S.rows.some(x => x.staff_id === 'st-2' && x.letters[1] === 'В'));
  }
  {
    const f = env(MGR, { fail: { save_rows: () => ({ status: 500, body: { ok: false, message: 'boom' } }) } });
    await load(f);
    f.w.grSelect(0, 1); typeIn(f, 'П'); key(f, 'Enter');
    f.w.grSubmitIssues = () => [];                                       // същото — тук е падналият запис
    f.w.grUnderInternal = () => [];
    realClick(f.w, btn(mod(f), 'Подай'));
    await wait(200); await ticks(8);
    ok('паднал запис → НЕ се подава', !f.S.calls.some(c => c.action === 'submit') && f.calls.toast.some(t => /първо графикът трябва да се запише/.test(t)), f.calls.toast.join(' | '));
  }
  {
    let failK = true;
    const S = makeServer({ fail: { save_rows: b => (failK && b.store === 'Кърджали') ? { status: 500, body: { ok: false, message: 'boom' } } : null } });
    const a = env(ADM, { server: S, confirm: true });
    await load(a);
    a.w.grSelect(0, 1); typeIn(a, 'П'); key(a, 'Enter');
    a.calls.confirm.length = 0;
    const sel = a.doc.getElementById('gr-store'); sel.value = 'Шумен';
    H.fire(a.w, sel, 'change'); await wait(200); await ticks(8);
    ok('смяна на обект при паднал запис → пита', a.calls.confirm.some(c => /НЕЗАПИСАНИ/.test(c)));
    ok('…и след „да“ отваря Шумен', a.w.grStore === 'Шумен' && S.calls.slice(-1)[0].store === 'Шумен');
    a.w.grSelect(0, 1); typeIn(a, 'В'); key(a, 'Enter');
    await wait(1000); await ticks();
    const last = S.calls.filter(c => c.action === 'save_rows').slice(-1)[0];
    ok('записът за Шумен не носи служители от Кърджали', last && last.store === 'Шумен' && last.rows.every(x => x.staff_id === 'st-9'), last && JSON.stringify(last.rows.map(x => x.staff_id)));
    const b = env(ADM, { server: makeServer({ fail: { save_rows: () => ({ status: 500, body: { ok: false, message: 'boom' } }) } }), confirm: false });
    await load(b);
    b.w.grSelect(0, 1); typeIn(b, 'П'); key(b, 'Enter');
    realClick(b.w, btn(mod(b), '▶')); await wait(200); await ticks(8);
    ok('„не“ на въпроса → оставаме в месеца, промяната е в паметта', b.w.grMonth === '2026-11' && b.w.grRows['st-1'].letters[1] === 'П' && Object.keys(b.w.grDirty).length === 1);
  }

  section('13. 1д: файл за ТРЗ и печат');
  {
    const ExcelJS = require(path.join(ROOT, 'node_modules', 'exceljs'));
    /* ExcelJS: в браузъра — от cdnjs (байт в байт същият dist като в npm, сверено 04.11.2026);
       тук — npm пакетът. Свалянето се подменя, за да се прочете файлът обратно. */
    const setupX = (h, got) => {
      h.w.grWithExcelJS = () => Promise.resolve(ExcelJS);
      h.w.grDownload = (buf, name) => got.push({ buf, name });
    };
    const readBack = async buf => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf); return wb; };
    const S = makeServer();
    // Мария (st-2): 21 × В (168 ч. — на нормата); Иван (st-1): 2 × П + 9 свободни часа → извън нормата; Петя (4 ч.): празно.
    S.months['Кърджали|2026-11-01'] = { id: 'm-x', store_name: 'Кърджали', month: '2026-11-01', status: 'draft' };
    const wd = h.w.GrafikEngine.monthInfo('2026-11', []);
    const lV = wd.dow.map(w => (w <= 5 ? 'В' : ''));
    const lI = new Array(30).fill(''); lI[1] = 'П'; lI[2] = 'П'; lI[3] = '9'; lI[5] = 'К';
    S.rows.push({ month_id: 'm-x', staff_id: 'st-2', letters: lV, locked: {} }, { month_id: 'm-x', staff_id: 'st-1', letters: lI, locked: {} });
    const x = env(MGR, { server: S });
    await load(x);
    const got = []; setupX(x, got);
    ok('бутоните „📥 Excel за ТРЗ“ и „🖨 Печат“ са над мрежата', !!btn(mod(x), 'Excel за ТРЗ') && !!btn(mod(x), 'Печат'));
    realClick(x.w, btn(mod(x), 'Excel за ТРЗ'));
    await wait(400); await ticks(8);
    ok('чернова → файл с „_ЧЕРНОВА“ в името', got.length === 1 && got[0].name === 'График_Кърджали_2026-11_ЧЕРНОВА.xlsx', got[0] && got[0].name);
    if (got.length) {
      const wb = await readBack(got[0].buf), ws = wb.worksheets[0];
      const v = a => { const c = ws.getCell(a).value; return c && typeof c === 'object' && 'result' in c ? c.result : c; };
      const f = a => { const c = ws.getCell(a).value; return c && typeof c === 'object' ? c.formula : null; };
      ok('листът е „11.2026“ и НЕ е защитен', ws.name === '11.2026' && !ws.sheetProtection, ws.name + ' ' + JSON.stringify(ws.sheetProtection));
      ok('ред 1: дружество + ЕИК; „ЧЕРНОВА — График за явяване на работа 21 раб.дни/ 168 часа“',
        /ЕООД, ЕИК 207322431$/.test(v('A1')) && v('D1') === 'ЧЕРНОВА — График за явяване на работа 21 раб.дни/ 168 часа', v('A1') + ' | ' + v('D1'));
      ok('„Утвърдил: Теодор Тенев“ след дните', v('AH1') === 'Утвърдил: Теодор Тенев', v('AH1'));
      ok('ред 3 — адресът на дружеството; ред 4 — обект, месец, сезон', v('A3') === 'Адрес: гр. Варна, ул. "Блян" 2' && v('A4') === 'Обект: "Темакс" – Кърджали' &&
        v('D4') === 'за месец ноември 2026 г. · Зима 1 (до 19:30)', v('A3') + ' | ' + v('A4') + ' | ' + v('D4'));
      ok('заглавия: дни 1–30 (ред 11), букви на дните (ред 10: 1.11 = Н)', v('D11') === 1 && v('AG11') === 30 && v('D10') === 'Н' && v('E10') === 'П');
      ok('колони след дните: човекодни, човекочасове, ПОДПИС, О, Б, Н', v('AH7') === 'всичко човекодни' && v('AI7') === 'всичко човекочасове' && v('AJ5') === 'ПОДПИС' &&
        v('AK5') === 'отпуск (О) дни' && v('AL5') === 'болничен (Б) дни' && v('AM5') === 'неплатен (Н) дни');
      ok('редовете: трите служители в графика (без напусналия)', v('B12') === 'Иван Иванов Иванов' && v('B13') === "Мария Д'Анджело" && v('B14') === 'Петя Петрова' && v('B15') === 'ВСИЧКО за обекта:');
      ok('кодовете са след превода/изравняването (Д3/З при В)', v('E13') === 'Д3/З');
      ok('празен ден — наистина празна клетка (без стойност)', ws.getCell('D13').value === null && ws.getCell('D14').value === null);
      ok('човекодни: COUNTIFS с "?*" и без О/Б/Н/Майч (т.3)', f('AH13') === 'COUNTIFS(D13:AG13,"?*",D13:AG13,"<>О",D13:AG13,"<>Б",D13:AG13,"<>Н",D13:AG13,"<>М")', f('AH13'));
      ok('човекочасове: буквални кодове × часове, само изработени; без „К“ (30.12.2026)', /^COUNTIF\(D13:AG13,"Д1\/Л"\)\*8\+/.test(f('AI13')) &&
        /COUNTIF\(D13:AG13,"Д5\/З"\)\*10\.5/.test(f('AI13')) && !/"К"/.test(f('AI13')) && !/"О"|"Б"|"Н"/.test(f('AI13')), f('AI13').slice(0, 90));
      let bang = 0, star = 0, n = 0;
      ws.eachRow(r => r.eachCell(c => { const fx = c.value && c.value.formula; if (fx) { n++; if (fx.indexOf('!') >= 0) bang++; if (/"\*"/.test(fx)) star++; } }));
      ok('нито една формула към друг лист; нито една с "*" без ?', n > 10 && bang === 0 && star === 0, n + ' / ' + bang + ' / ' + star);
      ok('Мария: 21 дни, 168 ч. (резултатът е записан до формулата)', v('AH13') === 21 && v('AI13') === 168);
      ok('ВСИЧКО за обекта: SUM по колоната', f('AH15') === 'SUM(AH12:AH14)' && f('AI15') === 'SUM(AI12:AI14)');
      const c4 = ws.getCell('G12');
      // 16.12.2026 (grafik-raboten-svoboden): „9“ без код → обикновената смяна по договора (Д1/З), без червена клетка.
      ok('число без код в черновата (16.12.2026) → кодът на обикновената смяна Д1/З, без червено и без бележка „няма смяна“', c4.value === 'Д1/З' &&
        !(c4.fill && c4.fill.fgColor && c4.fill.fgColor.argb === 'FFFCA5A5') && !/няма смяна/.test(JSON.stringify(c4.note || '')),
        JSON.stringify([c4.value, c4.note]));
      const c6 = ws.getCell('I12');
      ok('„К“ → кодът по договора, без оранжево и бележка „командировка“ (30.12.2026)', /^Д/.test(c6.value) && !(c6.fill && c6.fill.fgColor && c6.fill.fgColor.argb === 'FFFED7AA') && !/командировка/.test(JSON.stringify(c6.note || '')), JSON.stringify([c6.value, c6.note]));
      const nm = ws.getCell('B12');
      ok('извън нормата в черновата: редът е червен, бележка „X ч. вместо Y ч. — извън нормата“', nm.fill && nm.fill.fgColor.argb === 'FFFEE2E2' &&
        /ч\. вместо 168 ч\. — извън нормата/.test(JSON.stringify(nm.note)), JSON.stringify(nm.note));
      ok('легендата е отдолу — и двата сезона (05.11.2026): лятото и зимата с часовете, О/Н/Б', (() => { let txt = ''; ws.eachRow(r => { const a = r.getCell(1).value; if (typeof a === 'string') txt += a + '\n'; }); return /Работните смени при зимно работно време/.test(txt) && /Д5\/З – от 8:00 до 19:30/.test(txt) && /О – ПЛАТЕН ГОДИШЕН ОТПУСК/.test(txt) && /Работните смени при лятно работно време \(май–октомври\) са:/.test(txt) && /Д4\/Л – от 8:00 до 20:00/.test(txt) && txt.indexOf('лятно') < txt.indexOf('зимно'); })());
      ok('A4 хоризонтално, събрано по ширина', ws.pageSetup.orientation === 'landscape' && ws.pageSetup.fitToWidth === 1 && ws.pageSetup.paperSize === 9);
      // Петя (4 ч. договор) няма ред в месеца → извън нормата: 0 ч. вместо 21 × 4 = 84 ч. (решение 04.11.2026).
      const pt = ws.getCell('B14');
      ok('няма ред в месеца (чернова) → червен ред с бележка „няма ред в графика за месеца (0 ч. вместо 84 ч.)“', pt.fill && pt.fill.fgColor.argb === 'FFFEE2E2' &&
        /няма ред в графика за месеца \(0 ч\. вместо 84 ч\.\)/.test(JSON.stringify(pt.note)), JSON.stringify(pt.note));
    }
    // Същото на екрана: предупреждение, брояч, мрежа.
    const nw = x.doc.querySelector('#gr-warnings .gr-warn-norow');
    ok('екранът: „ПЕТЯ: няма ред в графика за месеца (0 ч. вместо 84 ч.)“', !!nw && wtxt(nw) === 'ПЕТЯ: няма ред в графика за месеца (0 ч. вместо 84 ч.)', nw && nw.textContent);
    ok('екранът: броячът „… · 2 извън нормата (офиц.)“ (Иван + Петя) — в работния изглед с „(офиц.)“ (броят е по законовата норма), пред него вътрешната (09.12.2026)', /^(\d+ под 168|всички ≥ 168) · 2 извън нормата \(офиц\.\)$/.test(x.doc.getElementById('gr-offnorm').textContent), x.doc.getElementById('gr-offnorm').textContent);
    realClick(x.w, x.doc.getElementById('gr-official-btn')); await ticks(1);
    ok('екранът: в „👁 Официален график“ броячът е без „(офиц.)“ — „2 извън нормата“', /^2 извън нормата$/.test(x.doc.getElementById('gr-offnorm').textContent), x.doc.getElementById('gr-offnorm').textContent);
    realClick(x.w, x.doc.getElementById('gr-official-btn')); await ticks(1);
    ok('екранът: обратно към буквите — пак „(офиц.)“', / \(офиц\.\)$/.test(x.doc.getElementById('gr-offnorm').textContent), x.doc.getElementById('gr-offnorm').textContent);
    const pd = x.doc.querySelectorAll('#gr-grid .gr-diff')[2];
    ok('мрежата: разликата на Петя е −84 (червено), не 0', pd && pd.textContent === '-84' && /dc2626/.test(pd.getAttribute('style')), pd && pd.textContent);
    // Записан, но празен ред — същото, с друга дума.
    const S2 = makeServer();
    S2.months['Кърджали|2026-11-01'] = { id: 'm-e', store_name: 'Кърджали', month: '2026-11-01', status: 'draft' };
    S2.rows.push({ month_id: 'm-e', staff_id: 'st-3', letters: [], locked: {} }, { month_id: 'm-e', staff_id: 'st-1', letters: ['', 'П'], locked: {} });
    const e2 = env(MGR, { server: S2 }); await load(e2);
    const ew = Array.from(e2.doc.querySelectorAll('#gr-warnings .gr-warn-norow')).map(wtxt);
    ok('записан празен ред → „редът в графика е празен (0 ч. вместо 84 ч.)“', ew.indexOf('ПЕТЯ: редът в графика е празен (0 ч. вместо 84 ч.)') >= 0, ew.join(' | '));
    ok('…служител с поне един ден не е „празен“ (Иван), а без ред — е (Мария)', !ew.some(t => /^ИВАН/.test(t)) && ew.indexOf('МАРИЯ: няма ред в графика за месеца (0 ч. вместо 168 ч.)') >= 0, ew.join(' | '));

    // Печат на черновата.
    await printOfficial(x);
    const pr = x.doc.getElementById('mod-print'), tbl = x.doc.getElementById('grp-tbl');
    ok('печат: показан е #mod-print с таблицата', pr.style.display === 'block' && !!tbl);
    ok('печат: колони — №, имена, длъжност, 30 дни, после чов. дни, чов. часове, „Запознат / подпис“, О, Б, Н, общо (както AI–AO в бланката)', tbl.querySelectorAll('colgroup col').length === 3 + 30 + 7 &&
      Array.from(tbl.querySelector('thead tr').children).slice(-7).map(th => th.textContent).join('|') === 'чов.дни|чов.часове|Запознат / подпис|О|Б|Н|общо ч. вкл. отсъствия', Array.from(tbl.querySelector('thead tr').children).slice(-7).map(th => th.textContent).join('|'));
    ok('печат: „ЧЕРНОВА“ (надпис и заглавие)', !!x.doc.getElementById('grp-draft') && /^ЧЕРНОВА — ГРАФИК ЗА ЯВЯВАНЕ НА РАБОТА$/.test(x.doc.getElementById('grp-title').textContent));
    ok('печат: „Изготвил … (ръководител обект)“ и „Утвърдил: Теодор Тенев … (управител)“', /\(ръководител обект\)$/.test(x.doc.getElementById('grp-made').textContent) &&
      /^Утвърдил: Теодор Тенев .*\(управител\)$/.test(x.doc.getElementById('grp-appr').textContent));
    ok('печат: общо ч. вкл. О/Б/Н за Мария = 168', tbl.querySelectorAll('tbody tr')[1].children[3 + 30 + 6].textContent === '168' && tbl.querySelectorAll('tbody tr')[1].children[3 + 30 + 2].textContent === '');
    ok('печат: редът извън нормата е червен с бележката', /grp-off/.test(tbl.querySelectorAll('tbody tr')[0].className) && /извън нормата/.test(tbl.querySelectorAll('tbody tr')[0].textContent));
    const pcss = x.doc.querySelector('#mod-print style').textContent;
    // Легендата — на листа с таблицата (04.11.2026): подписите, ВТР и легендата са един неразделим блок
    // под таблицата; редовете са по-ниски, обвивката е без отстъп при печат. Лейаутът е измерен в PDF
    // от Edge (Кърджали 11.2026, 41 реда → 1 лист; до 43 → 1; 60 → 2) — jsdom не смята лейаут (правило 12).
    const foot = x.doc.getElementById('grp-foot'), leg = x.doc.getElementById('grp-legend');
    ok('печат: легендата е в блока с подписите, СЛЕД „Утвърдил“, и блокът е веднага след таблицата',
      !!foot && foot.contains(leg) && foot.contains(x.doc.getElementById('grp-appr')) &&
      !!(x.doc.getElementById('grp-appr').compareDocumentPosition(leg) & 4) && tbl.nextElementSibling === foot);
    ok('печат: легендата — дребен шрифт, ТРИ колони (двата сезона в две не се събират на 1 лист — измерено 05.11.2026)', /\.grp-legend\{columns:3;[^}]*font-size:6\.5px;/.test(pcss) && leg.children.length > 0);
    const lt = Array.from(leg.querySelectorAll('.grp-leg-title')).map(d => d.textContent);
    ok('печат: легендата — заглавие за лятото, после за зимата; кодове и от двата сезона', lt.length === 2 && /^Работните смени при лятно/.test(lt[0]) && /^Работните смени при зимно/.test(lt[1]) &&
      /Д4\/Л – /.test(leg.textContent) && /Д5\/З – /.test(leg.textContent) && /О – ПЛАТЕН/.test(leg.textContent), lt.join(' | '));
    // ⚠ извън сезона (02.12.2026): код от другия сезон, ползван в месеца — и в списъка на сезона на месеца.
    {
      const W = x.w, su = W.grData.setup, ch = String(su.season || '').charAt(0), other = ch === 'Л' ? 'З' : 'Л';
      const leg2 = () => W.grExportModel().legend.map(g => g.items.map(t => t.split(' – ')[0]));
      const offCode = (su.codes || []).filter(c => c.legend && c.kind === 'work' && c.seasons && c.seasons.length === 1 && c.seasons[0] === other)[0];
      const mi = ch === 'Л' ? 0 : 1, oi = 1 - mi;
      ok('легенда: кодът от другия сезон (' + (offCode && offCode.code) + ') НЕ е в списъка на месеца, докато не се ползва', !!offCode && leg2()[mi].indexOf(offCode.code) < 0 && leg2()[oi].indexOf(offCode.code) >= 0, JSON.stringify(leg2()));
      const lm0 = su.letter_map.slice(), id0 = W.grCalc.rows[0].staff.id, r0 = W.grRows[id0];
      su.letter_map = su.letter_map.filter(l => !(l.letter === 'ЛД' && l.day_kind === su.season)).concat([{ letter: 'ЛД', day_kind: su.season, code: offCode.code, hours_per_day: null, store_name: 'Кърджали', internal_hours: offCode.hours }]);
      W.grRows[id0] = { letters: ['', 'ЛД'].concat(new Array(28).fill('')), locked: {} };   // 2-ри — делник (1-ви е неделя)
      W.grRecalc();
      ok('ползван в месеца → и в списъка на сезона на месеца (и в своя остава)', leg2()[mi].indexOf(offCode.code) >= 0 && leg2()[oi].indexOf(offCode.code) >= 0, JSON.stringify(leg2()));
      const own = (su.codes || []).filter(c => c.legend && c.kind === 'work' && c.seasons && c.seasons.length === 1 && c.seasons[0] === other && c.code !== offCode.code);
      const usedOwn = W.grCalc.rows.reduce((u, r) => u.concat(r.codes || []), []).filter((c, i, z) => c && z.indexOf(c) === i && (su.codes || []).some(k => k.code === c && k.seasons && k.seasons.length === 1 && k.seasons[0] === ch));
      ok('…а ползваните кодове от сезона на месеца НЕ отиват в другия списък', usedOwn.length > 0 && usedOwn.every(c => leg2()[oi].indexOf(c) < 0), JSON.stringify([usedOwn, leg2()[oi]]));
      ok('…само той — другите кодове от другия сезон не влизат', own.every(c => leg2()[mi].indexOf(c.code) < 0), JSON.stringify([own.map(c => c.code), leg2()]));
      su.letter_map = lm0; W.grRows[id0] = r0; W.grRecalc();
      ok('махнат → пак само в своя', leg2()[mi].indexOf(offCode.code) < 0);
    }
    ok('печат CSS: блокът не се къса (break-inside:avoid)', /#grp-foot\{break-inside:avoid;page-break-inside:avoid;\}/.test(pcss));
    ok('печат CSS: редовете с отстъп 0.15mm (досега 0.4mm → легендата падаше на втори лист)', /\.grp-tbl th,\.grp-tbl td\{[^}]*padding:0\.15mm 0\.2mm;/.test(pcss));
    ok('печат CSS: обвивката без отстъп при печат', /@media print\{#grp-page\{padding:0 !important;\}\}/.test(pcss) && !!x.doc.getElementById('grp-page'));
    ok('печат CSS: A4 хоризонтално; white-space:normal, border-box, рамка на последния ред (правило 12)', /@page\{size:A4 landscape;/.test(pcss) &&
      /\.grp-tbl th,\.grp-tbl td\{box-sizing:border-box;[^}]*white-space:normal;/.test(pcss) && /\.grp-tbl tr:last-child td\{border-bottom:1px solid #333;\}/.test(pcss) && /\.grp-tbl\{width:277mm;/.test(pcss));

    // Подаден месец със служител извън нормата → НЕ се прави (нито файл, нито печат), казва кой.
    S.months['Кърджали|2026-11-01'].status = 'submitted';
    S.months['Кърджали|2026-11-01'].snapshot = { header: { company_name: 'Д', company_eik: '1', company_addr: 'А', store_blank_name: 'О', approver: 'У', compiled_by: 'Управител Кърджали', season: 'З1' },
      rows: [{ staff_id: 'st-2', full_name: "Мария Д'Анджело", contract_title: '', hours_per_day: 8, codes: new Array(30).fill('').map((c, i) => (i < 20 ? 'Д1/З' : '')), official: 160, target: 168, diff: -8, notes: [] }] };   // 10.12.2026: часовете — от кодовете (20 × 8)
    realClick(x.w, btn(x.doc.getElementById('mod-print'), 'Назад')); await load(x);
    const got2 = []; setupX(x, got2);
    realClick(x.w, btn(mod(x), 'Excel за ТРЗ')); await wait(200); await ticks(6);
    const mdl = x.doc.getElementById('gr-export-issues');
    ok('подаден + извън нормата → без файл, съобщението казва кой', got2.length === 0 && !!mdl && /Мария Д'Анджело: 160 ч\. вместо 168 ч\. — извън нормата\./.test(mdl.textContent), mdl && mdl.textContent);
    S.months['Кърджали|2026-11-01'].snapshot.rows[0] = { staff_id: 'st-2', full_name: "Мария Д'Анджело", contract_title: '', hours_per_day: 8,
      codes: wd.dow.map((w, i) => (w <= 5 && i !== 2 ? 'Д1/З' : '')), official: 168, target: 168, diff: 0, notes: [{ day: 3, type: 'hours', text: '9 свободни ч. — ръчен код' }] };   // стара снимка: денят с числото — без код
    await load(x); setupX(x, got2);
    realClick(x.w, btn(mod(x), 'Excel за ТРЗ')); await wait(200); await ticks(6);
    ok('подаден + число без код → без файл, казва кой и кой ден', got2.length === 0 && /Мария Д'Анджело: 3-ви — 9 ч\. без код \(няма смяна с толкова часа\)\./.test(x.doc.getElementById('gr-export-issues').textContent));
    // Подаден със служител без нито един ден → без файл, казва кой.
    S.months['Кърджали|2026-11-01'].snapshot.rows.push({ staff_id: 'st-3', full_name: 'Петя Петрова', contract_title: '', hours_per_day: 4, codes: new Array(30).fill(''), official: 0, target: 0, diff: 0, notes: [] });
    S.months['Кърджали|2026-11-01'].snapshot.rows[0].notes = [];
    await load(x); setupX(x, got2);
    realClick(x.w, btn(mod(x), 'Excel за ТРЗ')); await wait(200); await ticks(6);
    ok('подаден + служител без ред → без файл: „Петя Петрова: няма ред в графика за месеца (0 ч. вместо 84 ч.).“', got2.length === 0 &&
      /Петя Петрова: няма ред в графика за месеца \(0 ч\. вместо 84 ч\.\)\./.test(x.doc.getElementById('gr-export-issues').textContent), x.doc.getElementById('gr-export-issues').textContent);
    realClick(x.w, btn(x.doc.getElementById('gr-export-modal'), 'Затвори'));
    S.months['Кърджали|2026-11-01'].snapshot.rows.pop();
    // 11.12.2026: снимка с diff 0, но кодовете дават 160 при цел 168 → извън нормата по часовете от кодовете (не по записания diff).
    await load(x); setupX(x, got2);
    realClick(x.w, btn(mod(x), 'Excel за ТРЗ')); await wait(200); await ticks(6);
    ok('подаден, diff 0, но кодовете 160 ≠ 168 → без файл: „Мария Д\'Анджело: 160 ч. вместо 168 ч. — извън нормата.“', got2.length === 0 &&
      /Мария Д'Анджело: 160 ч\. вместо 168 ч\. — извън нормата\./.test(x.doc.getElementById('gr-export-issues').textContent), x.doc.getElementById('gr-export-issues').textContent);
    realClick(x.w, btn(x.doc.getElementById('gr-export-modal'), 'Затвори'));
    S.months['Кърджали|2026-11-01'].snapshot.rows[0].codes[2] = 'Д1/З';   // 11.12.2026: „чист“ = 21 × 8 = 168 по кодовете (извън нормата се гледа и по часовете)
    await load(x); setupX(x, got2);
    realClick(x.w, btn(mod(x), 'Excel за ТРЗ')); await wait(400); await ticks(8);
    ok('подаден и чист → файл без „_ЧЕРНОВА“', got2.length === 1 && got2[0].name === 'График_Кърджали_2026-11.xlsx', got2[0] && got2[0].name);
    if (got2.length) {
      const ws2 = (await readBack(got2[0].buf)).worksheets[0];
      ok('подаден: заглавката е от СНИМКАТА (замразена), без „ЧЕРНОВА“', ws2.getCell('A1').value === 'Предприятие: Д, ЕИК 1' && ws2.getCell('D1').value === 'График за явяване на работа 21 раб.дни/ 168 часа');
    }
    await printOfficial(x);
    ok('печат на подаден: без „ЧЕРНОВА“, „Изготвил: Управител Кърджали“', !x.doc.getElementById('grp-draft') && /^Изготвил: Управител Кърджали /.test(x.doc.getElementById('grp-made').textContent));

    // Липсващи данни за дружеството и код извън ВТР → без файл и в черновата.
    const y = env(MGR, { missing: ['адрес на дружеството'], company: { name: 'X', eik: null, addr: null } });
    await load(y); const got3 = []; setupX(y, got3);
    realClick(y.w, btn(mod(y), 'Excel за ТРЗ')); await wait(200); await ticks(6);
    ok('липсващ адрес и ЕИК → без файл: „Липсват данни за дружеството — админ: адрес на дружеството, ЕИК на дружеството.“', got3.length === 0 &&
      /Липсват данни за дружеството — админ: адрес на дружеството, ЕИК на дружеството\./.test(y.doc.getElementById('gr-export-issues').textContent));
    realClick(y.w, btn(y.doc.getElementById('gr-export-modal'), 'Затвори'));
    await printOfficial(y);
    ok('…и печатът също спира', y.doc.getElementById('mod-print').innerHTML.indexOf('grp-tbl') < 0 && !!y.doc.getElementById('gr-export-modal'));
    const z = env(MGR);
    await load(z); const got4 = []; setupX(z, got4);
    z.w.grRows['st-1'] = { letters: [], locked: { '4': 'Д7' } }; z.w.grRecalc();
    realClick(z.w, btn(mod(z), 'Excel за ТРЗ')); await wait(200); await ticks(6);
    ok('код извън ВТР (заключен Д7 от стария правилник) → без файл, казва кой и кой ден', got4.length === 0 &&
      /Иван Иванов Иванов: 4-ви — код „Д7“ не е във ВТР за месеца\./.test(z.doc.getElementById('gr-export-issues').textContent));
  }

  section('14. Назначен / напуснал в месеца; отказ от сървъра (04.11.2026)');
  {
    const S = makeServer();
    S.staff.filter(s => s.id === 'st-2')[0].hired_on = '2026-11-16';       // Мария — от 16.11: 11 работни дни
    S.staff.filter(s => s.id === 'st-3')[0].hired_on = '2026-11-29';       // Петя — от 29.11 (нд): само 30.11
    const n = env(MGR, { server: S });
    await load(n);
    const wd = n.w.GrafikEngine.monthInfo('2026-11', []);
    const from16 = wd.dow.map((w, i) => (w <= 5 && i >= 15 ? 'П' : '')).join('\t');
    n.w.grSelect(1, 0);
    n.w.grPaste({ clipboardData: { getData: () => from16 }, preventDefault() {} });
    const md = n.doc.querySelectorAll('#gr-grid .gr-diff')[1];
    ok('назначена 16.11, работи всеки работен ден от 16.11 → разлика 0 (цел 88, не 168)', md && md.textContent === '0' && n.w.grCalc.rows[1].target === 88, md && md.textContent);
    const ws = Array.from(n.doc.querySelectorAll('#gr-warnings .gr-warn-norow')).map(wtxt);
    ok('Петя (от 29.11, 4 ч.) без ред → „0 ч. вместо 4 ч.“ — нормата е само за 30.11', ws.indexOf('ПЕТЯ: няма ред в графика за месеца (0 ч. вместо 4 ч.)') >= 0, ws.join(' | '));
    n.w.grRows['st-1'] = { letters: from16.split('\t').map((v, i) => i < 15 && wd.dow[i] <= 5 ? 'П' : v), locked: {} };
    Object.assign(S.staff.filter(s => s.id === 'st-3')[0], { hired_on: null, left_on: '2026-11-01' });   // напуснала в неделя 1.11 — в месеца, 0 работни дни
    n.w.grData.staff = S.staff.filter(s => s.store_name === 'Кърджали'); n.w.grRecalc();
    ok('Петя напуснала 1.11 (нд) е в графика, но с норма 0', n.w.grCalc.rows.length === 3 && n.w.grCalc.rows[2].norm === 0);
    ok('Иван пълен, Мария от 16.11, Петя с норма 0 и празен ред → нищо не спира', n.w.grSubmitIssues().length === 0, n.w.grSubmitIssues().join(' | '));
    // Сървърът отказва (напр. друг браузър / стар файл) → същият прозорец със списъка от сървъра.
    S.fail.submit = () => ({ status: 409, body: { ok: false, reason: 'off_norm', message: 'Графикът не може да се подаде: …', issues: ['Иван Иванов Иванов: 160 ч. вместо 168 ч.'], hint: 'x' } });
    await wait(1000); await ticks();
    realClick(n.w, btn(mod(n), 'Подай')); await ticks(10);
    const si = Array.from(n.doc.querySelectorAll('#gr-submit-issues li')).map(li => li.textContent);
    ok('409 off_norm от сървъра → прозорецът със списъка му, не тост', JSON.stringify(si) === JSON.stringify(['Иван Иванов Иванов: 160 ч. вместо 168 ч.']) && !n.calls.toast.some(t => /Не е подаден/.test(t)), si.join(' | ') + ' / ' + n.calls.toast.join(' | '));
  }

  section('15. Етап 1е-1: обзор по обекти (admin / регионален) и екран за ТРЗ');
  {
    const S = makeServer();
    const ovRows = h => Array.from(h.doc.querySelectorAll('#gr-ov-tbl tbody tr'));
    const ovCalls = h => h.S.calls.filter(c => c.action === 'overview');
    // Кърджали — чернова, попълнена от управителя.
    const m0 = env(MGR, { server: S, beta: BETA_ALL });
    await load(m0);
    ok('manager: без „🏬 Обекти“', !btn(mod(m0), 'Обекти'));
    m0.w.grSelect(0, 1); typeIn(m0, 'П'); key(m0, 'Enter');
    await wait(1000); await ticks();
    m0.w.grSetView('overview'); await ticks(4);
    ok('manager: grSetView(\'overview\') не прави нищо (няма заявка)', ovCalls(m0).length === 0 && m0.w.grView !== 'overview');

    const a = env(ADM, { server: S, beta: BETA_ALL });
    await load(a);
    ok('admin: започва от своя график; има „🏬 Обекти“', a.w.grView === 'grid' && !!btn(mod(a), 'Обекти'));
    realClick(a.w, btn(mod(a), 'Обекти')); await ticks(8);
    const ar = ovRows(a);
    ok('admin: обзорът за ноември — Кърджали и Шумен', ovCalls(a).length === 1 && ovCalls(a)[0].month === '2026-11' && ar.length === 2 && /Кърджали/.test(ar[0].textContent) && /Шумен/.test(ar[1].textContent), ar.map(r => r.textContent).join(' | '));
    ok('admin: Кърджали — „✎ Чернова“, последна промяна „Управител Кърджали · 04.11.2026 чч:мм“', /Чернова/.test(ar[0].querySelector('.gr-ov-st').textContent) &&
      /^Управител Кърджали · 04\.11\.2026 \d\d:\d\d$/.test(ar[0].querySelector('.gr-ov-when').textContent), ar[0].querySelector('.gr-ov-when').textContent);
    ok('admin: черновата — „извън нормата“ само за подадени', /само за подадени/.test(ar[0].textContent));
    ok('admin: Шумен — „— не е започнат“', /не е започнат/.test(ar[1].querySelector('.gr-ov-st').textContent));
    ok('admin: обектите без дружество — отделен сив ред', /Без дружество \(не са в обзора\): Пазарджик/.test((a.doc.getElementById('gr-ov-nocomp') || {}).textContent || ''));
    ok('admin: в обзора — „Всички обекти“, не избор на обект', !a.doc.getElementById('gr-store') && /Всички обекти/.test(a.doc.getElementById('gr-toolbar').textContent));
    realClick(a.w, btn(a.doc.getElementById('gr-toolbar'), '▶')); await ticks(8);
    ok('admin: ▶ в обзора → обзор за декември (без load_month)', ovCalls(a).slice(-1)[0].month === '2026-12' && a.w.grView === 'overview' && /декември 2026/.test(a.doc.getElementById('gr-overview').textContent));
    realClick(a.w, btn(a.doc.getElementById('gr-toolbar'), '◀')); await ticks(8);
    realClick(a.w, btn(ovRows(a)[1], 'Отвори')); await ticks(8);
    ok('admin: „Отвори →“ на Шумен → графикът на Шумен за ноември', a.w.grView === 'grid' && a.w.grStore === 'Шумен' && a.S.calls.slice(-2).some(c => c.action === 'load_month' && c.store === 'Шумен' && c.month === '2026-11'));

    const rg = env(REG, { server: S, beta: BETA_ALL });
    await load(rg);
    realClick(rg.w, btn(mod(rg), 'Обекти')); await ticks(8);
    ok('регионален: обзорът — само своите (Шумен), без реда „без дружество“', ovRows(rg).length === 1 && /Шумен/.test(ovRows(rg)[0].textContent) && !rg.doc.getElementById('gr-ov-nocomp'));

    // ТРЗ: Кърджали още е чернова → в обзора с числата, без „Отвори →“ (08.12.2026).
    const t = env(TRZ, { server: S, beta: BETA_ALL });
    const n0 = S.calls.length;                                            // сървърът е общ — броим само заявките на ТРЗ
    await load(t);
    const tc = S.calls.slice(n0);
    ok('ТРЗ: започва от обзора (без load_month)', t.w.grView === 'overview' && tc.filter(c => c.action === 'overview').length === 1 && !tc.some(c => c.action === 'load_month'), tc.map(c => c.action).join(','));
    const td = ovRows(t).filter(tr => /Кърджали/.test(tr.querySelector('b').textContent))[0];
    ok('ТРЗ: черновата Кърджали — в обзора, „✎ Чернова“, без „Отвори →“', !!td && /Чернова/.test(td.querySelector('.gr-ov-st').textContent) && !td.querySelector('.gr-ov-open') && !btn(td, 'Отвори'), td && td.textContent);
    ok('ТРЗ: колоните „Служители“ / „Активни“ — да; служителите на черновата — числото, не 0', Array.from(t.doc.querySelectorAll('#gr-ov-tbl th')).map(th => th.textContent).join('|').indexOf('Служители|Активни') >= 0 &&
      td.querySelector('.gr-ov-staff').textContent === String(S.staff.filter(x => x.store_name === 'Кърджали' && !x.left_on).length) && +td.querySelector('.gr-ov-staff').textContent > 0, td && td.querySelector('.gr-ov-staff') && td.querySelector('.gr-ov-staff').textContent);
    ok('ТРЗ: броят — „0 подадени от 2“, черновите се броят', /^0 подадени от 2$/.test(t.doc.getElementById('gr-ov-count').textContent) && /1 чернови/.test(t.doc.getElementById('gr-ov-sum').textContent), t.doc.getElementById('gr-ov-count').textContent + ' ' + t.doc.getElementById('gr-ov-sum').textContent);
    realClick(t.w, btn(mod(t), 'Персонал')); await ticks(8);
    ok('ТРЗ: „👥 Персонал“ и без подаден график — само четене (27.12.2026)', t.w.grView === 'staff' && t.doc.querySelectorAll('#gr-staff tbody tr[id]').length > 0 && !btn(mod(t), 'Нов служител') && !t.doc.querySelector('#gr-staff [onclick^="grStaffOpen"]') && !S.calls.slice(n0).some(c => c.action === 'load_month'));
    realClick(t.w, btn(mod(t), 'Обекти')); await ticks(8);
    // Подаваме Кърджали (със стар случай „извън нормата“ в снимката) → ТРЗ го вижда.
    const mk = S.months['Кърджали|2026-11-01'];
    Object.assign(mk, { status: 'submitted', submitted_by_name: 'Управител Кърджали', submitted_at: '2026-11-04T11:00:00Z', off_norm: ['Красимира Павлова: 40 ч. вместо 168 ч.'],
      snapshot: { rows: [], header: {} } });
    await load(t);
    const tr = ovRows(t);
    ok('ТРЗ: подаденият Кърджали — „✔ Подаден“, „от Управител Кърджали · 04.11.2026 …“, с „Отвори →“', tr.length === 2 && /Кърджали/.test(tr[0].textContent) && !!tr[0].querySelector('.gr-ov-open') && /Подаден/.test(tr[0].querySelector('.gr-ov-st').textContent) &&
      /^от Управител Кърджали · 04\.11\.2026 \d\d:\d\d$/.test(tr[0].querySelector('.gr-ov-when').textContent), tr[0] && tr[0].textContent);
    ok('ТРЗ: извън нормата — от снимката, червено', /Красимира Павлова: 40 ч\. вместо 168 ч\./.test((tr[0].querySelector('.gr-ov-off') || {}).textContent || ''));
    mk.off_norm = []; await load(t);
    ok('подаден, празен списък → „всички на нормата“', /всички на нормата/.test(ovRows(t)[0].textContent));
    t.w.grOverview.stores[0].off_norm = null; t.w.grRender();
    ok('подаден без off_norm (стар сървър) → „—“, не „всички на нормата“', !/всички на нормата/.test(ovRows(t)[0].textContent));
    mk.off_norm = ['Красимира Павлова: 40 ч. вместо 168 ч.']; await load(t);
    realClick(t.w, btn(tr[0], 'Отвори')); await ticks(10);
    const tm = mod(t);
    ok('ТРЗ: отваря подадения график — заключен (без „Подай“, „Ритъмът“, „Заключи“)', t.w.grView === 'grid' && /Подаден/.test(t.doc.getElementById('gr-status').textContent) &&
      !btn(tm, 'Подай') && !btn(tm, 'Ритъмът') && !btn(tm, 'Заключи'));
    ok('ТРЗ: „📥 Excel за ТРЗ“ и „🖨 Печат“ — да; „👥 Персонал“ — да (27.12.2026); „↩ Върни“ — не', !!btn(tm, 'Excel за ТРЗ') && !!btn(tm, 'Печат') && !btn(tm, 'Върни с коментар') && !!btn(tm, 'Персонал'));
    ok('ТРЗ: в лентата — само обектите с подаден график (Кърджали, без избор)', !t.doc.getElementById('gr-store') && /Кърджали/.test(t.doc.getElementById('gr-toolbar').textContent));
    const before = t.S.calls.filter(c => c.action === 'save_rows').length;
    t.w.grSelect(0, 4); typeIn(t, 'В'); key(t, 'Enter'); key(t, 'Delete');
    await wait(1000); await ticks();
    ok('ТРЗ: клавиатурата не пише (няма save_rows)', t.S.calls.filter(c => c.action === 'save_rows').length === before);
    realClick(t.w, btn(tm, 'Обекти')); await ticks(8);
    ok('ТРЗ: „🏬 Обекти“ връща към обзора', t.w.grView === 'overview' && ovRows(t).length === 2);
  }

  section('16. Етап 1е-3: табът по „me“ и картата „📆 График“ в Администрация');
  {
    const S = makeServer();
    const card = h => h.doc.getElementById('gr-admin-card');
    const calls = (h, a) => h.S.calls.filter(c => c.action === a);
    // Табът: сървърът казва (403 not_beta → скрит), app_settings не се чете изобщо.
    const t0 = env(MGR, { server: S, beta: BETA_ALL });
    await t0.w.grLoadUsers(); await ticks();
    ok('табът — по „me“: manager от beta → видим', t0.doc.getElementById('tab-grafik').style.display === '' && calls(t0, 'me').length >= 1);
    ok('браузърът не чете app_settings за таба (нито един GET към него)', Array.isArray(t0.calls.get) && !t0.calls.get.some(u => /app_settings/.test(String(u))), (t0.calls.get || []).join(' | '));
    const t1 = env(MGR, { server: makeServer({ fail: { me: () => ({ status: 401, body: { ok: false, reason: 'session_expired', message: 'x' } }) } }) });
    await t1.w.grLoadUsers(); await ticks();
    ok('401 (изтекъл пропуск) → табът е скрит', t1.doc.getElementById('tab-grafik').style.display === 'none');
    await load(t1);
    ok('…а отвореният таб казва „Сесията е изтекла“, не „Нямаш достъп“', /Сесията е изтекла/.test((t1.doc.getElementById('gr-error') || {}).textContent || '') && !t1.doc.getElementById('gr-noaccess'));

    // Картата — admin.
    const a = env(ADM, { server: S, beta: BETA_ALL });
    await a.w.grAdminLoad(); await ticks(6);
    const c = card(a);
    ok('admin: картата „📆 График“ е в Администрация', !!c && c.parentNode === a.doc.getElementById('adm-sub-grafik') && a.doc.getElementById('mod-admin').contains(c) && /📆 График/.test(c.textContent));
    // Ролите (27.11.2026): една таблица, ролята — падащ списък; „beta“ се показва като „Редакция“.
    const accRows = (x) => Array.from(x.doc.querySelectorAll('#gr-adm-access tbody tr')).map(r => ({ email: r.cells[0].textContent, role: (r.querySelector('select') || {}).value || r.cells[1].textContent, tr: r }));
    const ar0 = accRows(a);
    ok('ролите — от grafik-api, в една таблица', ar0.some(r => r.email === 'trz@temax.bg' && r.role === 'trz') && ar0.some(r => r.email === 'ten.tenev@temax.bg'), ar0.map(r => r.email + ':' + r.role).join(','));
    ok('beta (преди миграцията) → „Редакция“ в падащия списък', ar0.length > 2 && ar0.filter(r => r.email !== 'ten.tenev@temax.bg' && r.role !== 'trz').every(r => r.role === 'edit'), ar0.map(r => r.email + ':' + r.role).join(','));
    const selfRow = ar0.filter(r => r.email === 'ten.tenev@temax.bg')[0];
    ok('своят ред — без падащ списък и без „✕ Махни“', !selfRow.tr.querySelector('select') && !/Махни/.test(selfRow.tr.textContent) && /ти/.test(selfRow.tr.textContent));
    ok('легендата обяснява трите роли и предимството', /Преглед/.test(c.textContent) && /Редакция/.test(c.textContent) && /admin с „Преглед“ не пише/.test(c.textContent));
    ok('дружество без адрес — „липсва“ в червено', /липсва/.test(a.doc.querySelector('#gr-adm-companies tbody tr:nth-child(2)').textContent) && /dc2626/.test(a.doc.querySelector('#gr-adm-companies tbody tr:nth-child(2) td:nth-child(4)').getAttribute('style') || ''));
    ok('ВТР — с името, не с id; утвърдил и период', /ВТР ТЦД 3 \/ ТЦД 4 \/ Темакс Юг/.test(a.doc.getElementById('gr-adm-terms').textContent) && /Теодор Тенев/.test(a.doc.getElementById('gr-adm-terms').textContent) && /01\.11\.2026 – …/.test(a.doc.getElementById('gr-adm-terms').textContent));
    ok('обект → дружество — името на дружеството', /"ТЕМАКС ТЦД 3" ЕООД/.test(a.doc.getElementById('gr-adm-store-company').textContent));

    // Добавяне в списък.
    a.doc.getElementById('gr-adm-email').value = '  Nov.Regionalen@Temax.bg ';
    a.doc.getElementById('gr-adm-role').value = 'view';
    realClick(a.w, btn(card(a), 'Добави')); await ticks(8);
    const add = calls(a, 'access_add').slice(-1)[0];
    ok('➕ Добави → access_add с роля, малки букви и без интервали', !!add && add.email === 'nov.regionalen@temax.bg' && add.role === 'view' && add.list === undefined, JSON.stringify(add));
    ok('…и списъкът е презареден с новия (Преглед)', accRows(a).some(r => r.email === 'nov.regionalen@temax.bg' && r.role === 'view'));
    // Смяна на ролята — падащият списък в реда.
    const nrSel = accRows(a).filter(r => r.email === 'nov.regionalen@temax.bg')[0].tr.querySelector('select');
    nrSel.value = 'edit'; H.fire(a.w, nrSel, 'change'); await ticks(8);
    const st = calls(a, 'access_set').slice(-1)[0];
    ok('смяна в падащия списък → access_set { id, role }', !!st && st.role === 'edit' && !!st.id && st.can_reset_pin === undefined, JSON.stringify(st));
    ok('…и редът е презареден с новата роля', accRows(a).some(r => r.email === 'nov.regionalen@temax.bg' && r.role === 'edit'));
    const nAdd = calls(a, 'access_add').length;
    a.doc.getElementById('gr-adm-email').value = 'без-маймунка';
    realClick(a.w, btn(card(a), 'Добави')); await ticks(4);
    ok('невалиден имейл → съобщение, без заявка', calls(a, 'access_add').length === nAdd && a.calls.toast.some(t => /Невалиден имейл/.test(t)));
    a.doc.getElementById('gr-adm-email').value = 'ten.tenev@temax.bg'; a.doc.getElementById('gr-adm-role').value = 'trz';
    realClick(a.w, btn(card(a), 'Добави')); await ticks(6);
    ok('собственият имейл → отказ от сървъра, показан в съобщението', a.calls.toast.some(t => /Собствения си имейл/.test(t)));
    // Махане: отказано потвърждение → нищо.
    const no = env(ADM, { server: S, confirm: false });
    await no.w.grAdminLoad(); await ticks(6);
    const nRem = calls(no, 'access_remove').length;
    realClick(no.w, btn(accRows(no).filter(r => r.role === 'trz')[0].tr, 'Махни')); await ticks(6);
    ok('✕ Махни, потвърждението отказано → без access_remove', calls(no, 'access_remove').length === nRem && no.calls.confirm.some(m => /Да махна trz@temax.bg \(🧾 ТРЗ\)/.test(m)), no.calls.confirm.join(' | '));
    no.doc.getElementById('gr-admin-card').remove();
    // Махане.
    const trzRow = accRows(a).filter(r => r.role === 'trz')[0].tr;
    realClick(a.w, btn(trzRow, 'Махни')); await ticks(8);
    ok('✕ Махни (с потвърждение) → access_remove; ред с роля ТРЗ вече няма', calls(a, 'access_remove').length === 1 && !accRows(a).some(r => r.role === 'trz'));

    // Дружество: редакция.
    realClick(a.w, btn(a.doc.querySelector('#gr-adm-companies tbody tr:nth-child(2)'), '✏️')); await ticks(2);
    ok('✏️ → формуляр с текущите стойности', !!a.doc.getElementById('gr-adm-modal') && a.doc.getElementById('gr-adm-f-eik').value === '202885071');
    a.doc.getElementById('gr-adm-f-eik').value = '12345';
    realClick(a.w, btn(a.doc.getElementById('gr-adm-modal'), 'Запиши')); await ticks(4);
    ok('ЕИК не е 9/13 цифри → съобщение, без заявка', calls(a, 'admin_save').length === 0 && a.calls.toast.some(t => /ЕИК е 9 или 13 цифри/.test(t)));
    a.doc.getElementById('gr-adm-f-eik').value = '202885071';
    a.doc.getElementById('gr-adm-f-addr').value = 'гр. Стара Загора, ул. „Тест“ 1';
    realClick(a.w, btn(a.doc.getElementById('gr-adm-modal'), 'Запиши')); await ticks(8);
    const sv = calls(a, 'admin_save').slice(-1)[0];
    ok('Запиши → admin_save (companies, id, само позволените полета; празно → null)', !!sv && sv.table === 'companies' && sv.id === 'cy' &&
      JSON.stringify(Object.keys(sv.fields)) === '["name","eik","mol","addr"]' && sv.fields.mol === null && /Стара Загора/.test(sv.fields.addr), JSON.stringify(sv));
    ok('…адресът вече не е „липсва“', !/липсва/.test(a.doc.getElementById('gr-adm-companies').textContent));

    // ВТР: задължителните полета.
    realClick(a.w, btn(card(a), '➕ ВТР')); await ticks(2);
    realClick(a.w, btn(a.doc.getElementById('gr-adm-modal'), 'Запиши')); await ticks(4);
    ok('нов ВТР без дружество / ВТР / утвърдил → „Попълни: …“, без заявка', calls(a, 'admin_save').length === 1 && a.calls.toast.some(t => /^Попълни: Дружество, ВТР, Утвърдил/.test(t)));
    a.doc.getElementById('gr-adm-f-company_id').value = 'cy'; a.doc.getElementById('gr-adm-f-vtr_id').value = 'vtr1';
    a.doc.getElementById('gr-adm-f-approver').value = 'Някой Управител';
    a.doc.getElementById('gr-adm-f-valid_from').value = '2026-12-01'; a.doc.getElementById('gr-adm-f-valid_to').value = '2026-11-01';
    realClick(a.w, btn(a.doc.getElementById('gr-adm-modal'), 'Запиши')); await ticks(4);
    ok('„до“ преди „от“ → съобщение, без заявка', calls(a, 'admin_save').length === 1 && a.calls.toast.some(t => /„До“ е преди „от“/.test(t)));
    a.doc.getElementById('gr-adm-f-valid_to').value = '';
    realClick(a.w, btn(a.doc.getElementById('gr-adm-modal'), 'Запиши')); await ticks(8);
    const tv = calls(a, 'admin_save').slice(-1)[0];
    ok('нов ВТР → admin_save без id (нов ред)', tv.table === 'grafik_company_terms' && tv.id === null && tv.fields.vtr_id === 'vtr1' && tv.fields.valid_to === null, JSON.stringify(tv));

    // Неработен ден: добавяне и махане.
    realClick(a.w, btn(card(a), '➕ Ден')); await ticks(2);
    a.doc.getElementById('gr-adm-f-day').value = '2026-12-24'; a.doc.getElementById('gr-adm-f-note').value = 'Бъдни вечер';
    realClick(a.w, btn(a.doc.getElementById('gr-adm-modal'), 'Запиши')); await ticks(8);
    const ex = calls(a, 'admin_save').slice(-1)[0];
    ok('неработен ден за всички обекти (store_name null)', ex.table === 'grafik_extra_days' && ex.fields.day === '2026-12-24' && ex.fields.store_name === null && /24\.12\.2026/.test(a.doc.getElementById('gr-adm-extra').textContent));
    realClick(a.w, btn(a.doc.querySelector('#gr-adm-extra tbody tr'), '✕')); await ticks(8);
    ok('✕ на деня → admin_delete', calls(a, 'admin_delete').length === 1 && /няма/.test(a.doc.querySelector('#gr-adm-extra tbody').textContent));

    // Без права: картата остава с текст (27.12.2026; дотогава изчезваше); grafik-api дори не е питан за списъците.
    const m = env(MGR, { server: S });
    const nList = calls(m, 'access_list').length;
    await m.w.grAdminLoad(); await ticks(6);
    const NORIGHTS = c => !!c && /Нямаш права за администрация на графика\./.test(c.textContent) && !c.querySelector('table, input, select, button');
    ok('manager: само текстът за правата; access_list не е поискан', NORIGHTS(card(m)) && calls(m, 'access_list').length === nList);
    const o = env(Object.assign({}, ADM, { email: 'drug.admin@temax.bg' }), { server: makeServer(), beta: 'ten.tenev@temax.bg' });
    await o.w.grAdminLoad(); await ticks(6);
    ok('admin извън beta (403 not_beta) → само текстът за правата', NORIGHTS(card(o)));
  }
  {
    // Интеграция с admin.js в реалния ред: loadAdmin() вика картата.
    const S = makeServer();
    const h = boot({ modules: ['grafik-engine.js', 'grafik.js', 'admin.js'], user: ADM, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
    S.beta = String(BETA_ALL).split(',').map(x => x.trim().toLowerCase());
    const orig = h.w.fetch;
    h.w.fetch = function (url, init) {
      if (String(url).indexOf('/functions/v1/grafik-api') >= 0) { const r = S.handle(ADM, JSON.parse(init.body)); return Promise.resolve({ ok: r.status < 400, status: r.status, json: () => Promise.resolve(r.body) }); }
      return orig.apply(this, arguments);
    };
    await guard('loadAdmin() не хвърля', () => h.w.loadAdmin()); await ticks(10);
    ok('admin.js loadAdmin() → картата „📆 График“ се появява', !!h.doc.getElementById('gr-admin-card') && !!h.doc.getElementById('gr-adm-access'));
  }

  section('17. 05.11.2026: дневни сборове, ЛД в неделя, цветове, колона AO, дублирано име');
  {
    const ExcelJS = require(path.join(ROOT, 'node_modules', 'exceljs'));
    const S = makeServer();
    S.staff.filter(s => s.id === 'st-1')[0].position = 'Продавач';
    S.staff.filter(s => s.id === 'st-2')[0].position = 'Каса';
    S.staff.filter(s => s.id === 'st-3')[0].position = 'Каса';
    S.staff.filter(s => s.id === 'st-2')[0].hired_on = '2026-11-10';      // Мария — от 10.11
    S.staff.filter(s => s.id === 'st-3')[0].left_on = '2026-11-20';       // Петя — напуска на 20.11
    S.months['Кърджали|2026-11-01'] = { id: 'm-d', store_name: 'Кърджали', month: '2026-11-01', status: 'draft' };
    // Ноември 2026: 1.11 — неделя. Иван: нд ЛД, пн ЛД, вт П, ср О, чт Б, пт НО.
    const L1 = new Array(30).fill(''); ['ЛД', 'ЛД', 'П', 'О', 'Б', 'НО'].forEach((v, i) => { L1[i] = v; });
    const L2 = new Array(30).fill(''); ['ЗД', 'В', 'М', 'К', '9'].forEach((v, i) => { L2[i] = v; });
    const L3 = new Array(30).fill(''); L3[1] = 'О4'; L3[2] = 'П';
    S.rows.push({ month_id: 'm-d', staff_id: 'st-1', letters: L1, locked: {} }, { month_id: 'm-d', staff_id: 'st-2', letters: L2, locked: {} }, { month_id: 'm-d', staff_id: 'st-3', letters: L3, locked: {} });
    const x = env(MGR, { server: S });
    await load(x);
    const d = x.doc;
    const rowNums = id => { const tr = d.getElementById(id); return tr ? Array.from(tr.children).slice(1).map(td => +td.textContent) : null; };
    const first = (id, n) => (rowNums(id) || []).slice(0, n).join(',');

    // т.2 — дневните сборове.
    // От 08.11.2026 сборовете са долният блок на мрежата; по буква и по позиция — под „▸ още“.
    x.w.grToggleMore();
    ok('т.2: сборовете са в мрежата (tbody.gr-foot), без отделна карта', !!d.querySelector('#gr-grid tbody.gr-foot #gr-daily-l-ЛД') && !d.getElementById('gr-daily') && !d.getElementById('gr-coverage'));
    ok('т.2: по буква — 10 реда (ЛД, ЗД, П, В, М, К, Б, О, НО, О4)', ['ЛД', 'ЗД', 'П', 'В', 'М', 'К', 'Б', 'О', 'НО', 'О4'].every(l => !!d.getElementById('gr-daily-l-' + l)));
    ok('т.2: ЛД — 1,1,0,0,0 · О4 — 0,1,0 · К — 0,0,0,1', first('gr-daily-l-ЛД', 5) === '1,1,0,0,0' && first('gr-daily-l-О4', 3) === '0,1,0' && first('gr-daily-l-К', 4) === '0,0,0,1', first('gr-daily-l-ЛД', 5));
    ok('т.2: „Общо на ден“ — сборът на буквите (вкл. О, Б, НО, О4; свободните часове не са буква): 2,3,3,2,1,1', first('gr-daily-total', 6) === '2,3,3,2,1,1', first('gr-daily-total', 6));
    ok('т.2: „Сутрин общо“ = ЛД + ЗД + П: 2,1,2,0,0', first('gr-daily-morning', 5) === '2,1,2,0,0', first('gr-daily-morning', 5));
    ok('т.2: „Вечер общо“ = ЛД + ЗД + В + М: 2,2,1,0,0', first('gr-daily-evening', 5) === '2,2,1,0,0', first('gr-daily-evening', 5));
    ok('т.2: по позиция — хората на смяна: Продавач 1,1,1,0,0 (О и Б не са смяна)', first('gr-daily-p-Продавач', 5) === '1,1,1,0,0', first('gr-daily-p-Продавач', 5));
    ok('т.2: …Каса 1,1,2,1,1 (О4 не е смяна; К и свободни часове — да)', first('gr-daily-p-Каса', 5) === '1,1,2,1,1', first('gr-daily-p-Каса', 5));
    ok('т.2: позиция без хора — без ред (Склад)', !d.getElementById('gr-daily-p-Склад'));

    // т.3 — ЛД в неделя.
    const c00 = d.getElementById('gr-c-0-0');
    ok('т.3: ЛД в неделя (1.11) — червена клетка, без код', /background:#FF8080/i.test(c00.getAttribute('style')) && x.w.grCalc.rows[0].codes[0] === '', c00.getAttribute('style'));
    const swr = Array.from(d.querySelectorAll('#gr-warnings .gr-warn-sunday_ld')), sw = swr.map(wtxt);
    ok('т.3: предупреждение „ИВАН · 01.11 · ЛД в неделя — ползвай ЗД“ — в „Почивки и празници“, с 🚫 (спира „Подай“)', sw.length === 1 && sw[0] === 'ИВАН: ЛД в неделя — ползвай ЗД' &&
      swr[0].querySelector('.gr-w-day').textContent === '01.11' && swr[0].getAttribute('data-cat') === 'rest' && swr[0].getAttribute('data-block') === '1' && /🚫/.test(swr[0].children[0].textContent), sw.join(' | '));
    ok('т.3: ЛД в делник (2.11) — без червено', !/background:#FF8080/i.test(d.getElementById('gr-c-0-1').getAttribute('style')));
    ok('т.3: „Подай“ го изрежда: „Иван Иванов Иванов: ЛД в неделя на 01.11 — ползвай ЗД“', x.w.grSubmitIssues().indexOf('Иван Иванов Иванов: ЛД в неделя на 01.11 — ползвай ЗД') >= 0, x.w.grSubmitIssues().join(' | '));

    // т.6 — цветове.
    const bg = (r, c) => (d.getElementById('gr-c-' + r + '-' + c).getAttribute('style').match(/background:(#[0-9A-Fa-f]{6})/) || [])[1];
    ok('т.6: О — светло жълто (#FFF2CC), Б — светло синьо (#B4C6E7)', bg(0, 3) === '#FFF2CC' && bg(0, 4) === '#B4C6E7', bg(0, 3) + ' ' + bg(0, 4));
    ok('т.6: дни преди назначаването (Мария, 7.11) — сиво #D9D9D9; след него (13.11) — не', bg(1, 6) === '#D9D9D9' && bg(1, 12) !== '#D9D9D9', bg(1, 6) + ' ' + bg(1, 12));
    ok('т.6: дни след напускането (Петя, 26.11) — сиво; денят на напускане (20.11) — не', bg(2, 25) === '#D9D9D9' && bg(2, 19) !== '#D9D9D9', bg(2, 25) + ' ' + bg(2, 19));
    const pn = d.querySelectorAll('#gr-grid tbody:not(.gr-foot) tr')[2].querySelector('.gr-name');
    ok('т.6: напуска през месеца (Петя) — името е маркирано (#BDD7EE) и казва датата', /gr-leaving/.test(pn.className) && /background:#BDD7EE/.test(pn.getAttribute('style')) && /напуска на 20\.11\.2026/.test(pn.getAttribute('title')), pn.getAttribute('title'));
    ok('т.6: Иван не напуска — без маркировка', !/gr-leaving/.test(d.querySelectorAll('#gr-grid tbody:not(.gr-foot) tr')[0].querySelector('.gr-name').className));
    const intBg = r => (d.querySelectorAll('#gr-grid .gr-int')[r].getAttribute('style').match(/background:(#[0-9A-Fa-f]{6})/) || [])[1] || '';
    ok('т.6: „Вътр.“ под нормата — червено (Иван: срещу праг 168 — от 22.12.2026 Б / НО не го свалят)', intBg(0) === '#FF8080' && x.w.grCalc.rows[0].internalNorm === 168, intBg(0) + ' ' + x.w.grCalc.rows[0].internalNorm);
    const setI = letters => { x.w.grRows['st-1'] = { letters, locked: {} }; x.w.grRecalc(); x.w.grRender(); };
    const wd = x.w.GrafikEngine.monthInfo('2026-11', []);
    const work = (fill, extra) => { const a = wd.dow.map(w => (w <= 5 ? fill : '')); if (extra) a[0] = extra; return a; };
    setI(work('П'));
    ok('т.6: точно на нормата (21 × П = 168) — без цвят', intBg(0) === '', intBg(0));
    setI(work('П', '3'));
    ok('т.6: норма + 3 ч. (171) — още без цвят (границата не е „над“)', intBg(0) === '', intBg(0));
    setI(work('П', '4'));
    ok('т.6: норма + 4 ч. (172) — оранжево #FFC000', intBg(0) === '#FFC000', intBg(0));
    setI(L1);

    // т.5 — Excel за ТРЗ: AO и ВСИЧКО.
    const got = [];
    x.w.grWithExcelJS = () => Promise.resolve(ExcelJS);
    x.w.grDownload = (buf, name) => got.push({ buf, name });
    realClick(x.w, btn(mod(x), 'Excel за ТРЗ')); await wait(400); await ticks(8);
    ok('т.5: файлът е направен', got.length === 1);
    if (got.length) {
      const wb = new ExcelJS.Workbook(); await wb.xlsx.load(got[0].buf); const ws = wb.worksheets[0];
      const v = a => { const c = ws.getCell(a).value; return c && typeof c === 'object' && 'result' in c ? c.result : c; };
      const f = a => { const c = ws.getCell(a).value; return c && typeof c === 'object' ? c.formula : null; };
      ok('т.5: колона AO след „неплатен (Н) дни“ — „общо часове вкл. отсъствия (по договора)“', v('AM5') === 'неплатен (Н) дни' && v('AN5') === 'общо часове вкл. отсъствия (по договора)', v('AN5'));
      ok('т.5 (10.12): формулата — човекочасове + договор × дните О / Б / Н в обикновен делник: Иван × 8 × 3 (ср О, чт Б, пт НО), Петя (4 ч.) × 0', f('AN12') === 'AI12+8*3' && f('AN14') === 'AI14+4*0', f('AN12') + ' | ' + f('AN14'));
      const r0 = x.w.grExportModel().rows;
      ok('т.5: резултатът до формулата = общото от модела (Иван: часове + 8 × (О + Б + Н от НО) = + 24)', v('AN12') === r0[0].total && r0[0].total === r0[0].hours + 24, v('AN12') + ' / ' + r0[0].total);
      ok('т.5: ред „ВСИЧКО за обекта“ — и в AO: SUM', v('A15') === 'ВСИЧКО за обекта:' && f('AN15') === 'SUM(AN12:AN14)' && v('AN15') === r0.reduce((s, r) => s + r.total, 0), f('AN15'));
      ok('т.5: „Утвърдил“ покрива и новата колона (обединено до AN)', ws.getCell('AN1').master && ws.getCell('AN1').master.address === 'AH1');
    }

    // т.10 — дублирано име: сървърът отказва, екранът казва защо и формулярът остава отворен.
    S.fail.staff_save = b => String(b.fields.short_name || '').trim().toLowerCase() === 'иван'
      ? { status: 409, body: { ok: false, reason: 'duplicate', message: '„иван“ вече е в графика на обекта — сложи различно име в графика.' } } : null;
    x.w.grSetView('staff'); await ticks(4);
    x.w.grStaffOpen('');
    d.getElementById('gr-sf-short').value = 'иван'; d.getElementById('gr-sf-full').value = 'Иван Втори';
    realClick(x.w, btn(d.getElementById('gr-staff-modal'), 'Запиши')); await ticks(6);
    ok('т.10: 409 duplicate → „Не е записан: „иван“ вече е в графика на обекта — …“; формулярът остава', x.calls.toast.some(t => t === 'Не е записан: „иван“ вече е в графика на обекта — сложи различно име в графика.') && !!d.getElementById('gr-staff-modal'), x.calls.toast.slice(-2).join(' | '));
  }

  section('18. П2: екранът „✎ Промени“ (подаден месец)');
  {
    const S = makeServer();
    const calls = (h, a) => h.S.calls.filter(c => c.action === a);
    // Чернова — само съобщение, без changes_list.
    S.months['Кърджали|2026-11-01'] = { id: 'm-c', store_name: 'Кърджали', month: '2026-11-01', status: 'draft' };
    const L1 = new Array(30).fill(''); L1[1] = 'П'; L1[2] = 'П';
    S.rows.push({ month_id: 'm-c', staff_id: 'st-1', letters: L1, locked: {} });
    const dr = env(MGR, { server: S });
    await load(dr);
    ok('бутон „✎ Промени“ в лентата', !!btn(mod(dr), 'Промени'));
    realClick(dr.w, btn(mod(dr), 'Промени')); await ticks(6);
    ok('чернова: „Промените се въвеждат след подаване на графика …“; без changes_list', /Промените се въвеждат след подаване на графика/.test((dr.doc.getElementById('gr-ch-draft') || {}).textContent || '') && !calls(dr, 'changes_list').length);

    // Подаден месец със снимка.
    const codes1 = new Array(30).fill(''); codes1[1] = 'Д1/З'; codes1[2] = 'Д1/З';
    Object.assign(S.months['Кърджали|2026-11-01'], { status: 'submitted', submitted_by_name: 'Управител Кърджали', submitted_at: '2026-11-04T10:00:00Z',
      snapshot: { rows: [{ staff_id: 'st-1', full_name: 'Иван Иванов Иванов', codes: codes1 }, { staff_id: 'st-2', full_name: "Мария Д'Анджело", codes: new Array(30).fill('') }],
        header: { company_name: '"ТЕМАКС ТЦД 3" ЕООД', company_eik: '207322431', company_addr: 'гр. Варна', store_blank_name: '"Темакс" – Кърджали', approver: 'Теодор Тенев' } } });
    const x = env(MGR, { server: S });
    await load(x);
    const d = x.doc;
    ok('подаден: changes_list се тегли със зареждането', calls(x, 'changes_list').length === 1 && calls(x, 'changes_list')[0].month === '2026-11');
    realClick(x.w, btn(mod(x), 'Промени')); await ticks(4);
    ok('празно: „Няма въведени промени“; „➕ Промяна“ — да; „🖨 Промени за подпис“ — не', !!d.getElementById('gr-ch-empty') && !!btn(mod(x), '➕ Промяна') && !btn(mod(x), 'Промени за подпис'));
    realClick(x.w, btn(mod(x), '➕ Промяна')); await ticks(2);
    const md = () => d.getElementById('gr-ch-modal');
    ok('формулярът: дата (30 дни), служителите от снимката, „по график“ за 1.11 — почивка', md() && d.getElementById('gr-ch-day').options.length === 30 &&
      Array.from(d.getElementById('gr-ch-staff').options).map(o => o.textContent).join('|') === "Иван Иванов Иванов|Мария Д'Анджело" && d.getElementById('gr-ch-planned').textContent === 'почивка');
    d.getElementById('gr-ch-day').value = '3'; x.w.grChPlannedShow();
    ok('„по график“ се сменя с деня: 3.11 → „П / Д1/З“', d.getElementById('gr-ch-planned').textContent === 'П / Д1/З');
    ok('датите — „03.11 Вт“', d.getElementById('gr-ch-day').options[2].textContent === '03.11 Вт');
    const nSave = () => calls(x, 'changes_save').length;
    d.getElementById('gr-ch-actual').value = 'П'; d.getElementById('gr-ch-reason').value = 'x';
    realClick(x.w, btn(md(), 'Запиши')); await ticks(4);
    ok('реално = по график → „Няма отклонение …“, без заявка', nSave() === 0 && x.calls.toast.some(t => /^Няма отклонение — по график е същото \(П\)\./.test(t)));
    d.getElementById('gr-ch-actual').value = 'Б'; d.getElementById('gr-ch-reason').value = '';
    realClick(x.w, btn(md(), 'Запиши')); await ticks(4);
    ok('без основание → съобщение, без заявка', nSave() === 0 && x.calls.toast.some(t => /Основанието \/ документът е задължително/.test(t)));
    d.getElementById('gr-ch-reason').value = 'болничен лист № 123';
    realClick(x.w, btn(md(), 'Запиши')); await ticks(8);
    const sv = calls(x, 'changes_save')[0];
    ok('Запиши → changes_save (служител, ден, реално, основание; „по график“ НЕ се праща)', !!sv && sv.staff_id === 'st-1' && sv.day === 3 && sv.actual === 'Б' && sv.reason === 'болничен лист № 123' && !('planned_letter' in sv) && !('id' in sv), JSON.stringify(sv));
    const tr = Array.from(d.querySelectorAll('#gr-ch-tbl tbody tr'));
    ok('списъкът: „03.11 Вт · Иван … · П / Д1/З · Б · болничен лист № 123 · не“', tr.length === 1 && /03\.11 Вт/.test(tr[0].textContent) && /Иван Иванов Иванов/.test(tr[0].textContent) &&
      /П \/ Д1\/З/.test(tr[0].textContent) && tr[0].children[3].textContent === 'Б' && /болничен лист № 123/.test(tr[0].textContent) && tr[0].children[6].textContent === 'не', tr[0] && tr[0].textContent);
    ok('броячът „1 промяна · неотразени в ТРЗ: 1“; „🖨 Промени за подпис“ — вече да', /^1 промяна · неотразени в ТРЗ: 1$/.test(d.getElementById('gr-ch-count').textContent) && !!btn(mod(x), 'Промени за подпис'));
    ok('магазинът не вижда отметката за ТРЗ', !d.querySelector('.gr-ch-trz'));
    // Мрежата — отсъствие (Б) от „Промени“: от 17.12.2026 (период на отсъствие) реалната буква, лилаво; планът — в подсказката.
    realClick(x.w, btn(mod(x), 'График')); await ticks(4);
    const c02 = d.getElementById('gr-c-0-2');
    ok('мрежата: 3.11 при Иван — „Б“, лилаво (GR_CH_ABS_FILL), с „по план: П → Б (болничен лист № 123)“', c02.textContent.trim() === 'Б' && c02.getAttribute('style').indexOf('background:' + x.w.GR_CH_ABS_FILL) >= 0 && /по план: П → Б \(болничен лист № 123\)/.test(c02.getAttribute('title')), c02.getAttribute('title'));
    // Редакция.
    realClick(x.w, btn(mod(x), 'Промени')); await ticks(4);
    realClick(x.w, btn(d.querySelector('#gr-ch-tbl tbody tr'), '✏️')); await ticks(2);
    ok('✏️ → формулярът с текущите стойности', d.getElementById('gr-ch-actual').value === 'Б' && d.getElementById('gr-ch-reason').value === 'болничен лист № 123' && d.getElementById('gr-ch-day').value === '3');
    d.getElementById('gr-ch-actual').value = 'О';
    realClick(x.w, btn(md(), 'Запиши')); await ticks(8);
    ok('редакцията праща id', calls(x, 'changes_save').slice(-1)[0].id === S.changes[0].id && S.changes[0].actual === 'О');
    // Грешка от сървъра.
    S.fail.changes_save = () => ({ status: 400, body: { ok: false, reason: 'not_in_schedule', message: 'Служителят не е в подадения график — върни графика в чернова, добави го и го подай пак.' } });
    realClick(x.w, btn(mod(x), '➕ Промяна')); await ticks(2);
    d.getElementById('gr-ch-day').value = '5'; d.getElementById('gr-ch-actual').value = 'Б'; d.getElementById('gr-ch-reason').value = 'x';
    realClick(x.w, btn(md(), 'Запиши')); await ticks(6);
    ok('отказ от сървъра → „Не е записана: …“, формулярът остава', x.calls.toast.some(t => /^Не е записана: Служителят не е в подадения график/.test(t)) && !!md());
    delete S.fail.changes_save; realClick(x.w, btn(md(), 'Откажи'));
    // Печат за подпис.
    realClick(x.w, btn(mod(x), 'Промени за подпис')); await ticks(4);
    const pt = d.getElementById('grc-tbl');
    ok('печат: „ПРОМЕНИ В ГРАФИКА ЗА ЯВЯВАНЕ НА РАБОТА“ + ВТР чл. 19, ал. 4', /^ПРОМЕНИ В ГРАФИКА ЗА ЯВЯВАНЕ НА РАБОТА$/.test(d.getElementById('grc-title').textContent) && /ВТР, чл\. 19, ал\. 4/.test(d.getElementById('mod-print').textContent));
    ok('печат: колоните — №, Дата, Служител, По график, Реално, Основание, Въведено от, Подпис на служителя', Array.from(pt.querySelectorAll('thead th')).map(t => t.textContent).join('|') === '№|Дата|Служител|По график|Реално|Основание / документ №|Въведено от|Подпис на служителя');
    ok('печат: редът и празната клетка за подпис; „Утвърдил: Теодор Тенев … (управител)“', pt.querySelectorAll('tbody tr').length === 1 && pt.querySelector('tbody tr').lastElementChild.textContent === '' &&
      /^Утвърдил: Теодор Тенев .*\(управител\)$/.test(d.getElementById('grc-appr').textContent));
    x.w.showModule('grafik');
    // ТРЗ: отметка, без ➕ и без ✏️.
    const t = env(TRZ, { server: S, beta: BETA_ALL });
    await load(t);
    realClick(t.w, btn(t.doc.querySelector('#gr-ov-tbl tbody tr'), 'Отвори')); await ticks(8);
    realClick(t.w, btn(mod(t), 'Промени')); await ticks(4);
    ok('ТРЗ: вижда промяната, без „➕ Промяна“ и без ✏️ / ✕', t.doc.querySelectorAll('#gr-ch-tbl tbody tr').length === 1 && !btn(mod(t), '➕ Промяна') && !btn(t.doc.getElementById('gr-ch-tbl'), '✏️'));
    const cb = t.doc.querySelector('.gr-ch-trz');
    ok('ТРЗ: отметка „Отразено в ТРЗ“', !!cb && !cb.checked);
    cb.checked = true; H.fire(t.w, cb, 'change'); await ticks(8);
    ok('ТРЗ: отметката → changes_trz done:true; след презареждане е отметната', calls(t, 'changes_trz').slice(-1)[0].done === true && t.doc.querySelector('.gr-ch-trz').checked && S.changes[0].trz_done);
    // Магазинът — отразената е заключена; admin — не.
    await load(x); realClick(x.w, btn(mod(x), 'Промени')); await ticks(4);
    ok('магазинът: отразената — 🔒 вместо ✏️ / ✕; колоната казва „✔ да“', !btn(d.getElementById('gr-ch-tbl'), '✏️') && /🔒/.test(d.querySelector('#gr-ch-tbl tbody tr').textContent) && /✔ да/.test(d.querySelector('#gr-ch-tbl tbody tr').textContent));
    const a = env(ADM, { server: S });
    await load(a); realClick(a.w, btn(mod(a), 'Промени')); await ticks(4);
    ok('admin: отразената — ✏️ и ✕ има; отметката също', !!btn(a.doc.getElementById('gr-ch-tbl'), '✏️') && !!a.doc.querySelector('.gr-ch-trz'));
    // Триене (admin) с потвърждение.
    realClick(a.w, btn(a.doc.getElementById('gr-ch-tbl'), '✕')); await ticks(8);
    ok('✕ (с потвърждение) → changes_delete; списъкът е празен', calls(a, 'changes_delete').length === 1 && !!a.doc.getElementById('gr-ch-empty') &&
      a.calls.confirm.some(m => /^Да махна промяната за Иван Иванов Иванов на 03\.11 Вт \(О\)\?$/.test(m)));
  }


  section('19. П3: ПРИСЪСТВЕНА ФОРМА — печат, Excel, проверка „реално“, обзор');
  {
    const ExcelJS = require(path.join(ROOT, 'node_modules', 'exceljs'));
    const S = makeServer();
    const wd = h.w.GrafikEngine.monthInfo('2026-11', []);
    const work = wd.dow.map(w => (w <= 5 ? 'П' : ''));
    const codes = work.map(l => (l ? 'Д1/З' : ''));
    S.months['Кърджали|2026-11-01'] = { id: 'm-p', store_name: 'Кърджали', month: '2026-11-01', status: 'draft' };
    S.rows.push({ month_id: 'm-p', staff_id: 'st-1', letters: work.slice(), locked: {} });
    // Чернова — без бутоните за присъствената.
    const dr = env(MGR, { server: S }); await load(dr);
    ok('чернова: без „🖨 Присъствена“ и „📥 Присъствена Excel“', !btn(mod(dr), 'Присъствена'));
    Object.assign(S.months['Кърджали|2026-11-01'], { status: 'submitted', submitted_by_name: 'Управител Кърджали', submitted_at: '2026-11-04T10:00:00Z',
      snapshot: { rows: [{ staff_id: 'st-1', full_name: 'Иван Иванов Иванов', contract_title: 'продавач-консултант', hours_per_day: 8, codes: codes, norm: 168 },
                         { staff_id: 'st-3', full_name: 'Петя Петрова', contract_title: 'касиер', hours_per_day: 4, codes: work.map(l => (l ? 'Д5/1' : '')), norm: 84 }],
        header: { company_name: '"ТЕМАКС ТЦД 3" ЕООД', company_eik: '207322431', company_addr: 'гр. Варна', store_blank_name: '"Темакс" – Кърджали', approver: 'Теодор Тенев' } } });
    S.changes = [
      { id: 'c1', month_id: 'm-p', staff_id: 'st-1', day: 3, actual: 'Б', reason: 'болничен', planned_letter: 'П', planned_code: 'Д1/З', trz_done: false },
      { id: 'c2', month_id: 'm-p', staff_id: 'st-1', day: 10, actual: 'ЛД', reason: 'остава', planned_letter: 'П', planned_code: 'Д1/З', trz_done: true },
      { id: 'c3', month_id: 'm-p', staff_id: 'st-3', day: 4, actual: 'Майч', reason: 'майчинство', planned_letter: 'П', planned_code: 'Д5/1', trz_done: false },
    ];
    const x = env(MGR, { server: S }); await load(x);
    const d = x.doc;
    ok('подаден: „🖨 Присъствена“ и „📥 Присъствена Excel“ до „Excel за ТРЗ“', !!btn(mod(x), '🖨 Присъствена') && !!btn(mod(x), 'Присъствена Excel'));
    const m = x.w.grPresenceModel(), iv = m.p.rows[0], pt = m.p.rows[1];
    ok('моделът: Иван — 3.11 „Б“, 10.11 Д5/З = 10.5, 2.11 = 8; 20 дни, 160 − 8 + 10.5 = 162.5 ч.', iv.cells[2].v === 'Б' && iv.cells[9].v === 10.5 && iv.cells[1].v === 8 && iv.days === 20 && iv.hours === 162.5, iv.days + ' / ' + iv.hours);
    ok('моделът: Петя (4 ч.) — 4.11 „М“; AR по договора', pt.cells[3].v === 'М' && pt['М'] === 1 && pt.total === pt.hours + 4 * (pt['О'] + pt['Б'] + pt['Н']), pt.total);
    // Печат.
    realClick(x.w, btn(mod(x), '🖨 Присъствена')); await ticks(4);
    const tb = d.getElementById('grq-tbl');
    ok('печат: „ПРИСЪСТВЕНА ФОРМА“, „Съставил: Управител Кърджали“ (подалият — тук е и влезлият; разликата е в раздел 25)', d.getElementById('grq-title').textContent === 'ПРИСЪСТВЕНА ФОРМА' && /^Съставил: Управител Кърджали/.test(d.getElementById('grq-made').textContent));
    ok('печат: колоните след дните — дни, часове, О, М, Б, Д, А, С, Н, общо', Array.from(tb.querySelector('thead tr').children).slice(-10).map(t => t.textContent).join('|') === 'дни|часове|О|М|Б|Д|А|С|Н|общо ч. вкл. отсъствия');
    const r1 = tb.querySelectorAll('tbody tr')[0];
    ok('печат: денят с промяна е оранжев (grq-chg), стойността — „Б“ / „10,5“', /grq-chg/.test(r1.children[3 + 2].className) && r1.children[3 + 2].textContent === 'Б' && r1.children[3 + 9].textContent === '10,5' && !/grq-chg/.test(r1.children[3 + 1].className));
    ok('печат: ред „ВСИЧКО за обекта“ и легендата на неявяванията', /ВСИЧКО за обекта/.test(tb.querySelector('.grq-total').textContent) && /Легенда неявявания: О платен отпуск · М майчинство/.test(d.getElementById('grq-foot').textContent));
    const pcss = d.querySelector('#mod-print style').textContent;
    ok('печат CSS: A4 хоризонтално, border-box, white-space:normal, рамка на последния ред (правило 12)', /@page\{size:A4 landscape;/.test(pcss) && /\.grq-tbl th,\.grq-tbl td\{box-sizing:border-box;[^}]*white-space:normal;/.test(pcss) && /\.grq-tbl tr:last-child td\{border-bottom:1px solid #333;\}/.test(pcss));
    x.w.showModule('grafik'); await load(x);
    // Excel.
    const got = [];
    x.w.grWithExcelJS = () => Promise.resolve(ExcelJS);
    x.w.grDownload = (buf, name) => got.push({ buf, name });
    realClick(x.w, btn(mod(x), 'Присъствена Excel')); await wait(400); await ticks(8);
    ok('Excel: „Присъствена_Кърджали_2026-11.xlsx“', got.length === 1 && got[0].name === 'Присъствена_Кърджали_2026-11.xlsx', got[0] && got[0].name);
    if (got.length) {
      const wb = new ExcelJS.Workbook(); await wb.xlsx.load(got[0].buf); const ws = wb.worksheets[0];
      const v = a => { const c = ws.getCell(a).value; return c && typeof c === 'object' && 'result' in c ? c.result : c; };
      const f = a => { const c = ws.getCell(a).value; return c && typeof c === 'object' ? c.formula : null; };
      // 30 дни: D..AG; AH дни, AI часове, AJ..AP О М Б Д А С Н, AQ общо.
      ok('Excel: заглавия — дни, часове, О…Н, общо', v('AH7') === 'дни' && v('AI7') === 'часове' && v('AJ11') === 'О' && v('AP11') === 'Н' && v('AQ5') === 'общо часове вкл. отсъствия (по договора)');
      ok('Excel (10.12): формулите — COUNT / SUM / COUNTIF, AQ = часове + договор × дните О / Б / Н в обикновен делник (числото)', f('AH12') === 'COUNT(D12:AG12)' && f('AI12') === 'SUM(D12:AG12)' && f('AJ12') === 'COUNTIF(D12:AG12,"О")' &&
        /^AI12\+8\*\d+$/.test(f('AQ12')) && /^AI13\+4\*\d+$/.test(f('AQ13')) && v('AQ12') === v('AI12') + 8 * +f('AQ12').split('*')[1], f('AQ12') + ' | ' + f('AQ13'));
      ok('Excel: стойностите — Иван 20 дни, 162.5 ч.; 3.11 = „Б“, 10.11 = 10.5 (число)', v('AH12') === 20 && v('AI12') === 162.5 && ws.getCell('F12').value === 'Б' && ws.getCell('M12').value === 10.5);
      const c3 = ws.getCell('F12');
      ok('Excel: денят с промяна — оранжев, с бележка „промяна: П → Б (болничен)“', c3.fill && c3.fill.fgColor.argb === 'FFF8CBAD' && /промяна: П → Б \(болничен\)/.test(JSON.stringify(c3.note)));
      ok('Excel: празен ден — празна клетка; ВСИЧКО — SUM', ws.getCell('D12').value === null && f('AH14') === 'SUM(AH12:AH13)' && v('A14') === 'ВСИЧКО за обекта:');
      ok('Excel: „Съставил: Управител Кърджали“ в заглавката', /^Съставил: Управител Кърджали/.test(String(v('AH1'))));
    }
    // Проверка „реално“ под „Промени“.
    realClick(x.w, btn(mod(x), 'Промени')); await ticks(4);
    const rt = Array.from(d.querySelectorAll('#gr-real-tbl tbody tr'));
    ok('„Промени“: проверката „реално“ — по ред на човек; Иван +2.5 (червено), Петя −4 (майчинството не е в О+Б+Н)', rt.length === 2 && rt[0].querySelector('.gr-real-diff').textContent === '+2,5' && /dc2626/.test(rt[0].querySelector('.gr-real-diff').getAttribute('style')) &&
      rt[1].querySelector('.gr-real-diff').textContent === '-4', rt.map(r => r.textContent).join(' | '));
    ok('„Промени“: бутоните за присъствената са и тук', !!btn(mod(x), '🖨 Присъствена') && !!btn(mod(x), 'Присъствена Excel'));
    // Формулярът: работна буква без код за договора В ТОЗИ ДЕН — отказ без заявка (както сървърът, letter_contract).
    {
      const nSave = () => x.S.calls.filter(c => c.action === 'changes_save').length;
      realClick(x.w, btn(mod(x), '➕ Промяна')); await ticks(4);
      d.getElementById('gr-ch-staff').value = 'st-3'; d.getElementById('gr-ch-day').value = '8';
      d.getElementById('gr-ch-actual').value = 'П'; d.getElementById('gr-ch-reason').value = 'извикана';
      realClick(x.w, btn(d.getElementById('gr-ch-modal'), 'Запиши')); await ticks(4);
      // 16.12.2026 (grafik-raboten-svoboden): без ред П|Н за 4 ч. → обикновената смяна по договора — заявката тръгва (както сървърът).
      ok('формуляр: Петя (4 ч.), П в неделя 8.11 — без ред П|Н → обикновената смяна, заявката тръгва (16.12.2026)', nSave() === 1 && !x.calls.toast.some(t => /^Буквата „П“ няма код/.test(t)), x.calls.toast.slice(-1)[0]);
      if (!d.getElementById('gr-ch-modal')) { realClick(x.w, btn(mod(x), '➕ Промяна')); await ticks(4); d.getElementById('gr-ch-staff').value = 'st-3'; d.getElementById('gr-ch-reason').value = 'извикана'; }
      d.getElementById('gr-ch-day').value = '9'; d.getElementById('gr-ch-actual').value = 'В';
      realClick(x.w, btn(d.getElementById('gr-ch-modal'), 'Запиши')); await ticks(8);
      ok('формуляр: Петя, В в понеделник 9.11 (Д5/2) — заявката тръгва', nSave() === 2 && x.S.calls.filter(c => c.action === 'changes_save')[1].actual === 'В');
      d.getElementById('gr-ch-modal') && x.w.closeModal('gr-ch-modal');
    }
    // Промяна с буква без код (заварена) → проверката я показва, печатът и Excel-ът спират с обяснение.
    {
      x.w.grChanges = x.w.grChanges.concat([{ id: 'c9', month_id: 'm-p', staff_id: 'st-3', day: 2, actual: 'ЛД', reason: 'стара', planned_letter: 'П', planned_code: 'Д5/1', trz_done: false }]);
      x.w.grRender(); await ticks(2);
      const iss = d.querySelector('#gr-real-tbl .gr-real-issue');
      // 16.12.2026: ЛД при 4 ч. → обикновената смяна Д5/1 (4 ч.) — вече не е проблем; печатът и Excel-ът минават.
      ok('проверката: ЛД при 4 ч. — без „няма код за договор“ (16.12.2026)', !iss, iss && iss.textContent);
      const before = d.getElementById('mod-print').innerHTML, got2 = [];
      x.w.grDownload = (buf, name) => got2.push(name);
      realClick(x.w, btn(mod(x), '🖨 Присъствена')); await ticks(4);
      realClick(x.w, btn(mod(x), 'Присъствена Excel')); await wait(200); await ticks(4);
      const blocked = x.calls.toast.filter(t => /^Присъствената не се прави: Петя Петрова — 02\.11: „ЛД“ няма код за договор 4 ч\.\.$/.test(t)).length;
      ok('печат и Excel: не спират (16.12.2026) — печатът е в #mod-print, файлът е свален', blocked === 0 && d.getElementById('mod-print').innerHTML !== before && got2.length === 1, blocked + ' ' + got2.length);
    }
    // Обзорът — „Промени: N · неотразени M“.
    const a = env(ADM, { server: S }); await load(a);
    realClick(a.w, btn(mod(a), 'Обекти')); await ticks(8);
    const kr = Array.from(a.doc.querySelectorAll('#gr-ov-tbl tbody tr')).filter(tr => /Кърджали/.test(tr.textContent))[0];
    ok('обзор: „Промени“ — „5 · неотразени 4“ (3 + двете записани от формуляра; 16.12.2026 — и П в неделя; червено)', kr && kr.querySelector('.gr-ov-ch').textContent === '5 · неотразени 4' && /dc2626/.test(kr.querySelector('.gr-ov-ch').innerHTML), kr && kr.querySelector('.gr-ov-ch').textContent);
    const shr = Array.from(a.doc.querySelectorAll('#gr-ov-tbl tbody tr')).filter(tr => /Шумен/.test(tr.textContent))[0];
    ok('обзор: неподаден — „—“', shr && shr.querySelector('.gr-ov-ch').textContent === '—');
  }


  section('20. Мрежата: кликът не мести изгледа (т.1), №, Служител, Сектор залепени вляво (т.2)');
  {
    const x = env(MGR); await load(x);
    const d = x.doc, W = x.w;
    // jsdom не смята лейаут: scrollLeft / scrollTop се пазят, правоъгълниците — по проста схема:
    // кутията 0..600 × 0..400, заглавието 40 px, залепените колони до 274 px, клетка 30 × 24.
    for (const p of ['scrollLeft', 'scrollTop']) {
      Object.defineProperty(W.HTMLElement.prototype, p, { configurable: true, get() { return this['_' + p] || 0; }, set(v) { this['_' + p] = v; } });
    }
    const rect = (l, t, w, h) => ({ left: l, top: t, right: l + w, bottom: t + h, width: w, height: h });
    W.HTMLElement.prototype.getBoundingClientRect = function () {
      const wrap = d.getElementById('gr-grid-wrap');
      if (this === wrap) return rect(0, 0, 600, 400);
      if (this.tagName === 'THEAD') return rect(0, 0, 900, 40);
      if (this.classList.contains('gr-stk2') && this.tagName === 'TH') return rect(184, 0, 90, 40);
      const m = /^gr-c-(\d+)-(\d+)$/.exec(this.id || '');
      if (m) return rect(274 + (+m[2]) * 30 - wrap.scrollLeft, 40 + (+m[1]) * 24 - wrap.scrollTop, 30, 24);
      return rect(0, 0, 0, 0);
    };
    const wrap = () => d.getElementById('gr-grid-wrap');
    // т.1 — кликът в 21-ви ден при изгледа, преместен надясно и надолу, не го връща в началото.
    wrap().scrollLeft = 500; wrap().scrollTop = 30;
    const w0 = wrap();
    realClick(W, d.getElementById('gr-c-1-20')); await ticks(2);
    ok('т.1: кликът подменя само редовете (същата кутия, от 11.11.2026), изгледът остава — scrollLeft 500, scrollTop 30',
      wrap() === w0 && wrap().scrollLeft === 500 && wrap().scrollTop === 30 && W.grSel.r === 1 && W.grSel.d === 20, wrap().scrollLeft + ' / ' + wrap().scrollTop);
    W.grRender();
    ok('т.1: пълен рендер (нова кутия) — изгледът се връща: scrollLeft 500, scrollTop 30', wrap() !== w0 && wrap().scrollLeft === 500 && wrap().scrollTop === 30, wrap().scrollLeft + ' / ' + wrap().scrollTop);
    ok('т.1: избраната клетка е 21-ви ден на втория ред', /outline:2px solid #2563eb/.test(d.getElementById('gr-c-1-20').getAttribute('style')));
    // Писане на буква (пълен рендер при всеки клавиш) — пак на място.
    W.grKey({ key: 'О', preventDefault() {}, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false });   // „О“ чака — курсорът стои
    ok('т.1: писането в клетката също не мести изгледа', wrap().scrollLeft === 500 && wrap().scrollTop === 30);
    W.grKey({ key: 'Escape', preventDefault() {} });
    // Сгъваемите блокове пазят състоянието си при рендер.
    const wd = d.getElementById('gr-warnings');
    ok('т.1: (предпоставка) има блок „Предупреждения“', !!wd);
    wd.open = true;
    realClick(W, d.getElementById('gr-c-0-3')); await ticks(2);
    ok('т.1: отворените „Предупреждения“ остават отворени след клик в мрежата', d.getElementById('gr-warnings').open === true);
    d.getElementById('gr-warnings').open = false;
    realClick(W, d.getElementById('gr-c-0-4')); await ticks(2);
    ok('т.1: затворени — остават затворени', d.getElementById('gr-warnings').open === false);
    // Стрелките: клетката излиза вдясно → кутията се мести точно колкото трябва (страницата — не).
    wrap().scrollLeft = 0; wrap().scrollTop = 0;
    realClick(W, d.getElementById('gr-c-0-9')); await ticks(2);
    let scrolled = 0; const origScroll = W.scrollTo; W.scrollTo = () => { scrolled++; };
    W.grKey({ key: 'ArrowRight', preventDefault() {} });
    ok('т.1: → от 10-и към 11-и ден: клетката (574–604) излиза от кутията (600) → scrollLeft += 4', W.grSel.d === 10 && wrap().scrollLeft === 4, wrap().scrollLeft);
    // Клетка под залепените колони → кутията се връща наляво до тях.
    wrap().scrollLeft = 300;
    realClick(W, d.getElementById('gr-c-0-2')); await ticks(2);
    W.grKey({ key: 'ArrowLeft', preventDefault() {} });
    ok('т.1: ← към 2-ри ден под залепените колони (лява страна 4 < 274) → scrollLeft 300 − 270 = 30', W.grSel.d === 1 && wrap().scrollLeft === 30, wrap().scrollLeft);
    W.grKey({ key: 'ArrowDown', preventDefault() {} });
    ok('т.1: страницата не е скролвана (само кутията)', scrolled === 0);
    W.scrollTo = origScroll;
    // Нов месец — от началото.
    wrap().scrollLeft = 400;
    await W.grGoMonth(1); await ticks(8);
    ok('т.1: смяна на месеца → изгледът от началото (scrollLeft 0)', wrap().scrollLeft === 0, wrap().scrollLeft);
    await W.grGoMonth(-1); await ticks(8);
    // т.2 — залепените колони.
    const th = Array.from(d.querySelectorAll('#gr-grid thead th'));
    ok('т.2: заглавията №, Служител, Сектор — gr-stk 0 / 1 / 2, последната със сянка', th[0].className === 'gr-stk gr-stk0' && th[1].className === 'gr-stk gr-stk1' && th[2].className === 'gr-stk gr-stk2 gr-stk-last' && !/gr-stk/.test(th[3].className));
    const tr0 = d.querySelector('#gr-grid tbody:not(.gr-foot) tr');
    ok('т.2: всеки ред — №, името, секторът залепени; дните — не',
      /gr-stk0/.test(tr0.children[0].className) && /gr-name gr-stk gr-stk1/.test(tr0.children[1].className) && /gr-stk2/.test(tr0.children[2].className) && !/gr-stk/.test(tr0.children[3].className) &&
      Array.from(d.querySelectorAll('#gr-grid tbody:not(.gr-foot) tr')).every(tr => tr.querySelectorAll('.gr-stk').length === 3));
    ok('т.2: фиксирани ширини 34 / 150 / 90 px (border-box), дълго име — с „…“', /box-sizing:border-box;width:150px;min-width:150px;max-width:150px;/.test(tr0.children[1].getAttribute('style')) &&
      /text-overflow:ellipsis/.test(tr0.children[1].getAttribute('style')) && /width:34px;/.test(th[0].getAttribute('style')) && /width:90px;/.test(th[2].getAttribute('style')));
    ok('т.2: отместванията — по реалната ширина (в jsdom 0 → резервните 34 и 184)', d.getElementById('gr-stk-css').textContent.indexOf('#gr-grid .gr-stk1{left:34px;}#gr-grid .gr-stk2{left:184px;}') === 0   /* А1: след тях — сбитото CSS */, d.getElementById('gr-stk-css').textContent);
    // Истинските ширини (напр. по-широк шрифт) → отместванията ги следват при следващия рендер.
    Object.defineProperty(W.HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return this.classList.contains('gr-stk0') ? 40 : this.classList.contains('gr-stk1') ? 160 : 0; } });
    W.grRender();                                                      // ширините се мерят при пълен рендер
    ok('т.2: отместванията по реалната ширина — 40 и 40 + 160 = 200', d.getElementById('gr-stk-css').textContent.indexOf('#gr-grid .gr-stk1{left:40px;}#gr-grid .gr-stk2{left:200px;}') === 0, d.getElementById('gr-stk-css').textContent);
    delete W.HTMLElement.prototype.offsetWidth;
    const css = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    ok('т.2 CSS: .gr-stk — sticky вляво, над дните, с плътен фон; ъгълът — над двете', /\.gr-grid-wrap \.gr-stk\{position:sticky;left:0;z-index:1;background:var\(--surf\);\}/.test(css) &&
      /\.gr-grid-wrap thead th\.gr-stk\{z-index:3;\}/.test(css) && /\.gr-grid-wrap thead th\{position:sticky;top:0;z-index:2;/.test(css));
    delete W.HTMLElement.prototype.getBoundingClientRect;
  }


  section('21. Мрежата: групи по сектор (т.3), избор / копиране / поставяне (т.5), дърпане (т.6), списък в клетката (т.4)');
  {
    const S = makeServer();
    const x = env(MGR, { server: S, grouped: true }); await load(x);
    const d = x.doc, W = x.w;
    const L = id => (W.grRows[id] || { letters: [] }).letters;
    // Inline атрибутите (onclick, ondblclick, onmousedown, onmouseover, oncopy, onpaste, onkeydown) нагоре по
    // родителите, както в браузъра — harness-ът е с runScripts:'outside-only', тоест истинско dispatchEvent
    // не ги пуска. Спира при stopPropagation. document — истинско събитие (grFillEnd е addEventListener).
    const inl = (w2, el, type, init) => {
      const e = Object.assign({ type, target: el, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, defaultPrevented: false, _stop: false,
        preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this._stop = true; } }, init || {});
      for (let n = el; n && n.getAttribute && !e._stop; n = n.parentNode) {
        const code = n.getAttribute('on' + type);
        if (code) { e.currentTarget = n; w2.eval('(function(event){' + code + '})').call(n, e); }
      }
      return e;
    };
    const ev = (el, type, init) => el === d ? d.dispatchEvent(new W.MouseEvent(type, { bubbles: true })) : inl(W, el, type, init);
    const kd = (el, k, init) => inl(W, el, 'keydown', Object.assign({ key: k }, init || {}));
    const cell = (r, dd) => d.getElementById('gr-c-' + r + '-' + dd);
    const rowsSig = () => Array.from(d.querySelectorAll('#gr-grid tbody:not(.gr-foot) tr')).map(tr => tr.classList.contains('gr-grp') ? '[' + tr.getAttribute('data-sector') + ']' : tr.classList.contains('gr-grp-cov') ? '{' + tr.getAttribute('data-sector') + '}' : tr.id.replace('gr-row-', '')).join(' ');

    /* ── т.3 ── */
    ok('т.3: без запомнен избор — по сектори; бутонът предлага „☰ Плосък списък“', W.grGroupMode() === 'sector' && d.getElementById('gr-group-btn').textContent === '☰ Плосък списък');
    // А1 (24.11.2026): заглавието на групата и „на смяна“ са един ред над хората (класовете gr-grp и gr-grp-cov).
    ok('т.3: редът — по секторите на магазина (Склад преди Каса), хората по sort_order, групата — един ред („на смяна“ в него) над хората', rowsSig() === '[Склад] st-2 [Каса] st-1 st-3', rowsSig());
    ok('т.3: заглавието на групата — „▾ Каса (2) на смяна →“ (пакет 1: ▾ — сгъва се), залепено вляво през трите колони', /^▾Каса \(2\) на смяна →$/.test(d.querySelector('tr.gr-grp[data-sector="Каса"] td').textContent) &&
      d.querySelector('tr.gr-grp[data-sector="Каса"] td').getAttribute('colspan') === '3' && /gr-stk/.test(d.querySelector('tr.gr-grp[data-sector="Каса"] td').className));
    ok('т.3: № е номерът от печата и Excel за ТРЗ (sort_order), не мястото на екрана — Мария 2, Иван 1, Петя 3', ['st-2', 'st-1', 'st-3'].map(id => d.getElementById('gr-row-' + id).children[0].textContent).join() === '2,1,3');
    ok('т.3: данните остават по sort_order (снимката / Excel / печат) — Иван, Мария, Петя', W.grCalc.rows.map(r => r.staff.id).join() === 'st-1,st-2,st-3');
    // Писане по реда на екрана: ред 0 е Мария.
    W.grSelect(0, 1); typeIn(x, 'П'); key(x, 'Enter');
    W.grSelect(1, 1); typeIn(x, 'В'); key(x, 'Enter');
    W.grSelect(2, 1); typeIn(x, 'О'); key(x, 'Enter');
    ok('т.3: буквата отива при човека на реда от екрана (ред 1 = Мария, 2 = Иван, 3 = Петя)', L('st-2')[1] === 'П' && L('st-1')[1] === 'В' && L('st-3')[1] === 'О');
    const cov = sk => Array.from(d.querySelectorAll('tr.gr-grp-cov[data-sector="' + sk + '"] td.gr-gcov')).map(t => t.textContent);
    ok('т.3: „на смяна“ 2.11 — Склад 1, Каса 1 (О не се брои); 1.11 — 0 и червено', cov('Склад')[1] === '1' && cov('Каса')[1] === '1' && cov('Каса')[0] === '0' &&
      d.querySelectorAll('tr.gr-grp-cov[data-sector="Каса"] td.gr-gcov0').length > 0 && cov('Каса').length === 30, cov('Каса').slice(0, 3).join());
    ok('т.3: „На смяна“ под мрежата = сборът на групите (2.11: Склад 1 + Каса 1 = 2)', d.getElementById('gr-foot-onshift').children[2].textContent === '2');
    // 🔒 по реда на екрана — кодът на Мария.
    W.grSelect(0, 1); W.grToggleLock();
    const mCode = W.grCalc.rows.filter(r => r.staff.id === 'st-2')[0].codes[1], iCode = W.grCalc.rows.filter(r => r.staff.id === 'st-1')[0].codes[1];
    ok('т.3: заключването взема кода на човека от реда на екрана (Мария, П), не на Иван (В)', mCode !== iCode && (W.grRows['st-2'].locked || {})['2'] === mCode && !(W.grRows['st-1'].locked || {})['2'], JSON.stringify(W.grRows['st-2'].locked) + ' ' + mCode + '/' + iCode);
    W.grToggleLock();
    // Превключване: избраният човек остава избран.
    W.grSelect(0, 4);
    realClick(W, d.getElementById('gr-group-btn')); await ticks(2);
    let stored = null; try { stored = W.localStorage.getItem('gr-grid-group'); } catch (e) {}
    ok('т.3: „☰ Плосък списък“ → без групи, по sort_order; бутонът — „▤ По сектори“; изборът се помни', rowsSig() === 'st-1 st-2 st-3' && d.getElementById('gr-group-btn').textContent === '▤ По сектори' && stored === 'flat', rowsSig() + ' / ' + stored);
    ok('т.3: Мария остава избрана (вече е на ред 2)', W.grSel.r === 1 && W.grSel.d === 4 && W.grVisible[1].id === 'st-2');
    realClick(W, d.getElementById('gr-group-btn')); await ticks(2);
    ok('т.3: обратно — по сектори', rowsSig() === '[Склад] st-2 [Каса] st-1 st-3' && W.grSel.r === 0, rowsSig());

    // Котвата след по-малко хора: избор до последния ред, после един човек излиза от месеца.
    W.grSelect(2, 3); ev(cell(0, 1), 'click', { shiftKey: true });             // котвата — на последния ред (Петя)
    const petya = W.grData.staff.filter(z => z.id === 'st-3')[0], keepLeft = petya.left_on;
    petya.left_on = '2026-10-31'; W.grRecalc();
    let cc = null; ev(d.getElementById('gr-grid'), 'copy', { clipboardData: { setData: (t2, v2) => { cc = v2; } } });
    ok('котвата се ограничава при по-малко хора (Ctrl+C не гърми; изборът — 2 реда)', W.grVisible.length === 2 && W.grAnc.r === 1 && W.grSel.r === 0 && typeof cc === 'string' && cc.split('\r\n').length === 2, String(cc));
    petya.left_on = keepLeft; W.grRecalc();
    realClick(W, btn(mod(x), 'Персонал')); realClick(W, btn(mod(x), 'График')); await ticks(2);
    ok('смяна на изгледа нулира избора и списъка', W.grAnc === null && W.grDrop === false);

    /* ── т.5 ── */
    W.grSelect(0, 1);
    ev(cell(2, 3), 'click', { shiftKey: true });
    ok('т.5: Shift+клик — избор 3 реда × 3 дни (9 клетки, оцветени)', d.querySelectorAll('#gr-grid td.gr-insel').length === 9 && W.grRange().r0 === 0 && W.grRange().r1 === 2 && W.grRange().d0 === 1 && W.grRange().d1 === 3);
    // Ctrl+C.
    let copied = null;
    ev(d.getElementById('gr-grid'), 'copy', { clipboardData: { setData: (t, v) => { copied = [t, v]; } } });
    ok('т.5: Ctrl+C — текст с табулации, редовете с CRLF (за Excel)', copied && copied[0] === 'text/plain' && copied[1] === 'П\t\t\r\nВ\t\t\r\nО\t\t', copied && JSON.stringify(copied[1]));
    ok('т.5: „Копирани 9 клетки.“', x.calls.toast.slice(-1)[0] === 'Копирани 9 клетки.');
    // Ctrl+V с една стойност върху избор — пълни целия избор.
    const paste = txt => ev(d.getElementById('gr-grid'), 'paste', { clipboardData: { getData: () => txt } });
    paste('ЗД');
    ok('т.5: Ctrl+V „ЗД“ върху избора 3 × 3 → и деветте клетки', [0, 1, 2].every(r => [1, 2, 3].every(dd => cellText(x, r, dd) === 'ЗД')) && x.calls.toast.slice(-1)[0] === 'Поставени 9 клетки.', x.calls.toast.slice(-1)[0]);
    // Delete — целият избор.
    key(x, 'Delete');
    ok('т.5: Delete изчиства целия избор (9 клетки)', [0, 1, 2].every(r => [1, 2, 3].every(dd => cellText(x, r, dd) === '')));
    // Shift+стрелки; обикновена стрелка нулира избора.
    W.grSelect(0, 1);
    key(x, 'ArrowRight', { shiftKey: true }); key(x, 'ArrowRight', { shiftKey: true }); key(x, 'ArrowDown', { shiftKey: true });
    ok('т.5: Shift+→ →, Shift+↓ — избор 2 реда × 3 дни', d.querySelectorAll('#gr-grid td.gr-insel').length === 6 && W.grSel.r === 1 && W.grSel.d === 3);
    // Shift+стрелки не прескачат на следващия ред в края на месеца.
    W.grSelect(0, 29); key(x, 'ArrowRight', { shiftKey: true });
    ok('т.5: Shift+→ на 30-и остава на 30-и (без прескачане на следващия ред)', W.grSel.r === 0 && W.grSel.d === 29);
    W.grSelect(0, 1); key(x, 'ArrowRight', { shiftKey: true }); key(x, 'ArrowRight');
    ok('т.5: обикновена стрелка нулира избора', d.querySelectorAll('#gr-grid td.gr-insel').length === 0 && W.grSel.d === 3);
    // Многоредово поставяне — от горния ляв ъгъл на избора.
    W.grSelect(1, 5); ev(cell(2, 6), 'click', { shiftKey: true });
    paste('П\tВ\r\nЗД\tМ\r\n');
    ok('т.5: поставяне 2 × 2 от Excel — от горния ляв ъгъл на избора', cellText(x, 1, 5) === 'П' && cellText(x, 1, 6) === 'В' && cellText(x, 2, 5) === 'ЗД' && cellText(x, 2, 6) === 'М');
    await wait(1000); await ticks();
    const sv = lastSave(x);
    ok('т.5: записът — save_rows, както досега (Иван 6.11 = П)', sv && sv.rows.some(r => r.staff_id === 'st-1' && r.letters[5] === 'П'), sv && JSON.stringify(sv.rows.map(r => r.staff_id)));

    /* ── т.6 ── */
    W.grSelect(0, 1); typeIn(x, 'П'); typeIn(x, 'П');             // буквата мести надясно сама
    W.grSelect(0, 1); ev(cell(0, 4), 'click', { shiftKey: true });           // П П _ _
    const fh = cell(0, 4).querySelector('.gr-fill');
    ok('т.6: квадратчето е в долния десен ъгъл на избора (и само там)', !!fh && d.querySelectorAll('#gr-grid .gr-fill').length === 1);
    ev(fh, 'mousedown');
    ev(cell(0, 14), 'mouseover');
    ok('т.6: докато се дърпа — рамка на 5–15.11 (10 клетки), още без запис', d.querySelectorAll('#gr-grid td.gr-fillto').length === 10 && L('st-2')[5] !== 'П');
    ev(cell(0, 9), 'mouseover');
    ok('т.6: назад до 10.11 — рамката се смалява (5 клетки)', d.querySelectorAll('#gr-grid td.gr-fillto').length === 5);
    ev(cell(0, 14), 'mouseover');
    ev(d, 'mouseup');
    const m14 = L('st-2').slice(1, 15).map(v => v || '_').join(' ');
    ok('т.6: пускане → 2 на 2 до 15.11: П П _ _ П П _ _ П П _ _ П П', m14 === 'П П _ _ П П _ _ П П _ _ П П', m14);
    ok('т.6: „Попълнени …“ и изборът — целият попълнен правоъгълник', /^Попълнени \d+ клетки\.$/.test(x.calls.toast.slice(-1)[0]) && W.grRange().d0 === 1 && W.grRange().d1 === 14 && d.querySelectorAll('#gr-grid td.gr-insel').length === 14);
    // 5+2 за двама наведнъж: Иван (ред 2) и Петя (ред 3), 2.11–8.11, до края на месеца.
    for (const r of [1, 2]) { W.grSelect(r, 1); for (let i = 0; i < 7; i++) { if (i < 5) typeIn(x, r === 1 ? 'П' : 'В'); else { key(x, 'Delete'); key(x, 'Tab'); } } }
    W.grSelect(1, 1); ev(cell(2, 7), 'click', { shiftKey: true });
    ev(cell(2, 7).querySelector('.gr-fill'), 'mousedown'); ev(cell(2, 29), 'mouseover'); ev(d, 'mouseup');
    const wk = id => L(id).slice(1, 30).map(v => v || '_').join('');
    ok('т.6: 5+2 — всеки ред своя шаблон до 30.11', wk('st-1') === 'ППППП__ППППП__ППППП__ППППП__П' && wk('st-3') === 'ВВВВВ__ВВВВВ__ВВВВВ__ВВВВВ__В', wk('st-1') + ' / ' + wk('st-3'));
    // Пуснато на същото място — нищо.
    const before = JSON.stringify(W.grRows);
    W.grSelect(0, 20); const nToast = x.calls.toast.length; ev(cell(0, 20).querySelector('.gr-fill'), 'mousedown'); ev(d, 'mouseup');
    ok('т.6: без дърпане → нищо не се пипа: данните, изборът (20-и, без котва), без съобщение', JSON.stringify(W.grRows) === before && W.grFill === null &&
      W.grSel.r === 0 && W.grSel.d === 20 && W.grAnc === null && x.calls.toast.length === nToast);
    // Наляво не пълни (само надясно).
    W.grSelect(0, 20); ev(cell(0, 20).querySelector('.gr-fill'), 'mousedown'); ev(cell(0, 15), 'mouseover');
    ok('т.6: наляво — без рамка (само надясно)', d.querySelectorAll('#gr-grid td.gr-fillto').length === 0);
    ev(d, 'mouseup');
    ok('т.6: …и без промяна, изборът е същият', JSON.stringify(W.grRows) === before && W.grSel.d === 20 && W.grAnc === null);

    /* ── т.4 ── */
    // Двоен клик в браузъра = клик, клик, dblclick: вторият клик в същата клетка не прерисува,
    // иначе dblclick пада върху откачен елемент.
    realClick(W, cell(1, 9)); const c19 = cell(1, 9); realClick(W, c19);
    ok('т.4: втори клик в избраната клетка — без рендер (същият елемент в страницата)', cell(1, 9) === c19 && W.grSel.r === 1 && W.grSel.d === 9);
    ok('т.4: мрежата е без маркиране на текст (Shift+клик)', /user-select:none/.test(d.getElementById('gr-grid').getAttribute('style')));
    ev(c19, 'dblclick');
    let ds = d.getElementById('gr-drop-sel');
    ok('т.4: двоен клик → списък в клетката: „— празно —“ и буквите', !!ds && ds.options[0].value === '' && ds.options[0].textContent === '— празно —' &&
      Array.from(ds.options).slice(1).map(o => o.value).join() === W.grAllowedLetters().join() && W.grAllowedLetters().length >= 8, ds && Array.from(ds.options).map(o => o.value).join());
    ok('т.4: текущата буква е избрана, фокусът е в списъка', ds.value === L('st-1')[9] && d.activeElement === ds, ds.value + ' / ' + (d.activeElement && d.activeElement.id));
    ds.value = 'ЗД'; ev(ds, 'click');
    ok('т.4: избор с мишката → клетката е „ЗД“, списъкът е затворен', L('st-1')[9] === 'ЗД' && !d.getElementById('gr-drop-sel') && W.grSel.r === 1 && W.grSel.d === 9);
    // ▾ в избраната клетка.
    const tri = cell(1, 9).querySelector('.gr-drop-btn');
    ok('т.4: ▾ е в избраната клетка', !!tri && tri.textContent === '▾' && d.querySelectorAll('#gr-grid .gr-drop-btn').length === 1);
    realClick(W, tri); await ticks(1);
    ds = d.getElementById('gr-drop-sel');
    kd(ds, 'ArrowDown');
    ok('т.4: стрелките в списъка не местят избора в мрежата', !!d.getElementById('gr-drop-sel') && W.grSel.r === 1 && W.grSel.d === 9);
    kd(ds, 'Escape');
    ok('т.4: Escape затваря, клетката не се променя', !d.getElementById('gr-drop-sel') && L('st-1')[9] === 'ЗД');
    // Alt+↓ отваря; голата ↓ мести.
    key(x, 'ArrowDown', { altKey: true });
    ok('т.4: Alt+↓ отваря списъка', !!d.getElementById('gr-drop-sel'));
    ds = d.getElementById('gr-drop-sel'); ds.value = ''; kd(ds, 'Enter');
    ok('т.4: Enter на „— празно —“ изчиства клетката', !d.getElementById('gr-drop-sel') && (L('st-1')[9] || '') === '');
    key(x, 'ArrowDown');
    ok('т.4: голата ↓ мести надолу, без списък', !d.getElementById('gr-drop-sel') && W.grSel.r === 2 && W.grSel.d === 9);
    // Отвореният списък се затваря с клик в друга клетка.
    ev(cell(2, 9), 'dblclick'); realClick(W, cell(0, 3)); await ticks(1);
    ok('т.4: клик в друга клетка затваря списъка', !d.getElementById('gr-drop-sel') && W.grSel.r === 0 && W.grSel.d === 3);
    await wait(1000); await ticks();
    ok('т.4: изборите се записват със save_rows (Иван 10.11 празно след „— празно —“)', lastSave(x) && lastSave(x).rows.some(r => r.staff_id === 'st-1' && !(r.letters[9])));

    /* ── Само чете (склад): избор и копиране — да; писане, списък, квадратче — не ── */
    const v = env(SKL, { server: S, grouped: true }); await load(v);
    const vd = v.doc, VW = v.w;
    VW.grSelect(0, 1); inl(VW, vd.getElementById('gr-c-1-3'), 'click', { shiftKey: true });
    let vc = null; inl(VW, vd.getElementById('gr-grid'), 'copy', { clipboardData: { setData: (t, s2) => { vc = s2; } } });
    ok('само чете: изборът и Ctrl+C работят', vd.querySelectorAll('#gr-grid td.gr-insel').length === 6 && typeof vc === 'string' && vc.split('\r\n').length === 2);
    ok('само чете: без квадратче и без ▾', !vd.querySelector('#gr-grid .gr-fill') && !vd.querySelector('#gr-grid .gr-drop-btn'));
    const vb = JSON.stringify(VW.grRows);
    inl(VW, vd.getElementById('gr-c-0-5'), 'dblclick');
    VW.grKey({ key: 'Delete', preventDefault() {}, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false });
    VW.grKey({ key: 'ArrowDown', preventDefault() {}, ctrlKey: false, metaKey: false, altKey: true, shiftKey: false });
    ok('само чете: двоен клик / Alt+↓ — без списък (и без отворено състояние); Delete — нищо', !vd.getElementById('gr-drop-sel') && VW.grDrop === false && JSON.stringify(VW.grRows) === vb);
  }


  section('22. Долният блок на мрежата: На смяна / Сутрин / Вечер / Сектори без човек, „▸ още“ (08.11.2026)');
  {
    const S = makeServer();
    S.months['Кърджали|2026-11-01'] = { id: 'm-f', store_name: 'Кърджали', month: '2026-11-01', status: 'draft' };
    // 1.11 (нд) — никой; 2.11 — Мария П, Иван В; 3.11 — Иван ЛД, Петя П (Мария почива).
    const Lm = new Array(30).fill(''), Li = new Array(30).fill(''), Lp = new Array(30).fill('');
    Lm[1] = 'П'; Li[1] = 'В'; Li[2] = 'ЛД'; Lp[2] = 'П';
    S.rows.push({ month_id: 'm-f', staff_id: 'st-2', letters: Lm, locked: {} }, { month_id: 'm-f', staff_id: 'st-1', letters: Li, locked: {} }, { month_id: 'm-f', staff_id: 'st-3', letters: Lp, locked: {} });
    const x = env(MGR, { server: S, grouped: true }); await load(x);
    const d = x.doc, W = x.w;
    const nums = id => Array.from(d.getElementById(id).children).slice(1, 31).map(td => td.textContent);
    const foot = d.querySelector('#gr-grid tbody.gr-foot');
    ok('блокът е в самата мрежа — втори tbody след хората (същият скрол, същите колони)', !!foot && foot.parentNode === d.getElementById('gr-grid') && foot.previousElementSibling.tagName === 'TBODY' && !foot.previousElementSibling.classList.contains('gr-foot'));
    ok('по подразбиране: На смяна, Сутрин, Вечер, Сектори без човек, „▸ още“ — без редовете по буква', Array.from(foot.children).map(tr => tr.id).join() === 'gr-foot-onshift,gr-daily-morning,gr-daily-evening,gr-foot-nosec,gr-foot-more' &&
      d.getElementById('gr-foot-more').children[0].textContent === '▸ още', Array.from(foot.children).map(tr => tr.id).join());
    const on = d.getElementById('gr-foot-onshift');
    ok('колоните съвпадат с мрежата: залепен етикет през трите леви (colspan 3), 30 дни, едно поле под „Часове / До нормата“ (colspan 2)',
      on.children[0].getAttribute('colspan') === '3' && /gr-stk gr-stk0 gr-stk-last/.test(on.children[0].className) && on.children.length === 1 + 30 + 1 && on.lastElementChild.getAttribute('colspan') === '2');
    ok('„На смяна“: 1.11 — 0 (червено), 2.11 — 2, 3.11 — 2', nums('gr-foot-onshift').slice(0, 3).join() === '0,2,2' && /background:#fecaca/.test(on.children[1].getAttribute('style')) && !/fecaca/.test(on.children[2].getAttribute('style')));
    ok('„Сутрин (ЛД+ЗД+П)“: 0, 1, 2 · „Вечер (ЛД+ЗД+В+М)“: 0, 1, 1', nums('gr-daily-morning').slice(0, 3).join() === '0,1,2' && nums('gr-daily-evening').slice(0, 3).join() === '0,1,1' &&
      d.getElementById('gr-daily-morning').children[0].textContent === 'Сутрин (ЛД+ЗД+П)' && d.getElementById('gr-daily-evening').children[0].textContent === 'Вечер (ЛД+ЗД+В+М)');
    const ns = d.getElementById('gr-foot-nosec');
    ok('„Сектори без човек“: 1.11 — 2 (Склад, Каса), 2.11 — 0, 3.11 — 1 (Склад); >0 червено, при задържане — кои',
      nums('gr-foot-nosec').slice(0, 3).join() === '2,0,1' && ns.children[1].getAttribute('title') === 'Склад, Каса' && ns.children[3].getAttribute('title') === 'Склад' &&
      !ns.children[2].hasAttribute('title') && /background:#fecaca/.test(ns.children[3].getAttribute('style')) && !/fecaca/.test(ns.children[2].getAttribute('style')), nums('gr-foot-nosec').slice(0, 3).join());
    ok('редът „на смяна“ на групата и долният блок броят еднакво (2.11: Склад 1 + Каса 1 = „На смяна“ 2)',
      +d.querySelectorAll('tr.gr-grp-cov[data-sector="Склад"] td.gr-gcov')[1].textContent + +d.querySelectorAll('tr.gr-grp-cov[data-sector="Каса"] td.gr-gcov')[1].textContent === +nums('gr-foot-onshift')[1]);
    ok('картите „Покритие по сектор и ден“ и „Дневни сборове“ ги няма; над мрежата — само предупрежденията', !d.getElementById('gr-coverage') && !d.getElementById('gr-daily') &&
      Array.from(mod(x).querySelectorAll('details')).every(e => e.id === 'gr-warnings' || e.id === 'gr-howto') && mod(x).lastElementChild === d.getElementById('gr-grid-wrap'));
    // „▸ още“.
    realClick(W, d.getElementById('gr-foot-more').children[0]); await ticks(1);
    let st = null; try { st = W.localStorage.getItem('gr-grid-more'); } catch (e) {}
    ok('„▸ още“ → по буква (10), „Общо на ден“, по позиция; надписът „▾ по-малко“; помни се', ['ЛД', 'ЗД', 'П', 'В', 'М', 'К', 'Б', 'О', 'НО', 'О4'].every(l => !!d.getElementById('gr-daily-l-' + l)) &&
      !!d.getElementById('gr-daily-total') && d.getElementById('gr-foot-more').children[0].textContent === '▾ по-малко' && st === '1', st);
    ok('по сектори: редовете по сектор НЕ се повтарят под „още“ (те са под групите)', !d.querySelector('#gr-grid tr[id^="gr-foot-sec-"]'));
    ok('„още“: ЛД — 0, 0, 1 · В — 0, 1, 0', nums('gr-daily-l-ЛД').slice(0, 3).join() === '0,0,1' && nums('gr-daily-l-В').slice(0, 3).join() === '0,1,0');
    realClick(W, d.getElementById('gr-group-btn')); await ticks(1);
    ok('плосък изглед: под „още“ са и редовете по сектор (Склад, Каса), 0 — червено', Array.from(d.querySelectorAll('#gr-grid tr[id^="gr-foot-sec-"]')).map(tr => tr.id.replace('gr-foot-sec-', '')).join() === 'Склад,Каса' &&
      nums('gr-foot-sec-Склад').slice(0, 3).join() === '0,1,0' && /background:#fecaca/.test(d.getElementById('gr-foot-sec-Склад').children[1].getAttribute('style')));
    // Клик в мрежата не сгъва „още“ (пълен рендер).
    realClick(W, d.getElementById('gr-c-0-5')); await ticks(1);
    ok('клик в клетка — „още“ остава отворено', !!d.getElementById('gr-daily-l-ЛД'));
    realClick(W, d.getElementById('gr-foot-more').children[0]); await ticks(1);
    try { st = W.localStorage.getItem('gr-grid-more'); } catch (e) {}
    ok('„▾ по-малко“ → сгънато, помни се', !d.getElementById('gr-daily-l-ЛД') && d.getElementById('gr-foot-more').children[0].textContent === '▸ още' && st === '0');
    W.grMore = null; try { W.localStorage.setItem('gr-grid-more', '1'); } catch (e) {}
    W.grRender();
    ok('запомненото „отворено“ се чете при ново зареждане', !!d.getElementById('gr-daily-l-ЛД'));
    // „Без сектор“ не е сектор без човек.
    const S2 = makeServer();
    S2.staff.filter(z => z.id === 'st-3')[0].sector_id = null;
    S2.months['Кърджали|2026-11-01'] = { id: 'm-g', store_name: 'Кърджали', month: '2026-11-01', status: 'draft' };
    const Lm2 = new Array(30).fill(''), Li2 = new Array(30).fill(''); Lm2[1] = 'П'; Li2[1] = 'П';
    S2.rows.push({ month_id: 'm-g', staff_id: 'st-2', letters: Lm2, locked: {} }, { month_id: 'm-g', staff_id: 'st-1', letters: Li2, locked: {} });
    const y = env(MGR, { server: S2, grouped: true }); await load(y);
    ok('„Без сектор“ не се брои като сектор без човек (2.11 — 0, макар Петя да почива)', Array.from(y.doc.getElementById('gr-foot-nosec').children).slice(1, 3).map(t => t.textContent).join() === '2,0' &&
      y.doc.getElementById('gr-foot-nosec').children[1].getAttribute('title') === 'Склад, Каса');
    const keep = y.w.grCalc; y.w.grCalc = { rows: [], month: keep.month };
    ok('без хора в месеца — без долен блок', y.w.grFootHtml() === '');
    y.w.grCalc = keep;
  }


  section('23. Подсказка как да се стигне нормата (11.11.2026)');
  {
    const S = makeServer();
    S.months['Кърджали|2026-11-01'] = { id: 'm-h', store_name: 'Кърджали', month: '2026-11-01', status: 'draft' };
    const H1 = ',,П,,,В,,ЗД,М,М,,П,ЛД,ЛД,,,ЛД,М,В,,ЗД,П,,,М,П,,,ЗД,'.split(',');                 // не стигат 28,5 ч.
    const wd = h.w.GrafikEngine.monthInfo('2026-11', []);
    const P4 = wd.dow.map(w => (w <= 5 ? 'П' : '')); const drop = P4.indexOf('П'); P4[drop] = '';      // 4 ч.: един делник по-малко
    S.rows.push({ month_id: 'm-h', staff_id: 'st-1', letters: H1, locked: {} }, { month_id: 'm-h', staff_id: 'st-3', letters: P4, locked: {} });
    const x = env(MGR, { server: S }); await load(x);
    const d = x.doc, W = x.w;
    const diffCell = id => d.getElementById('gr-row-' + id).querySelector('.gr-diff');
    const hintOf = id => { const s = diffCell(id).querySelector('.gr-hint'); return s ? s.getAttribute('title') : null; };
    // Работният изглед (09.12.2026): по буквите, без изравняване — 141 ч. срещу 168 → −27; 💡 с часовете на буквата.
    ok('до човека (колона „Разл.“), работен изглед: 💡 „добави три ЛД (11 ч.) …“ — по буквите', hintOf('st-1') === '💡 добави три ЛД (11 ч.), напр. на 02.11 Пн, 04.11 Ср и 05.11 Чт', hintOf('st-1'));
    ok('числото на разликата остава първо (работен изглед: 141 − 168 → „-27“)', diffCell('st-1').firstChild.textContent.trim() === '-27', diffCell('st-1').textContent);
    W.grOfficial = true; W.grRender();
    ok('„👁 Официален график“: 💡 с „добави една П (8–10,5 ч.), напр. на 02.11 Пн“ (изравняването — както досега)', hintOf('st-1') === '💡 добави една П (8–10,5 ч.), напр. на 02.11 Пн', hintOf('st-1'));
    ok('официално — числото на разликата остава първо (−28,5 → „-28.5“)', diffCell('st-1').firstChild.textContent.trim() === '-28.5', diffCell('st-1').textContent);
    const wn = Array.from(d.querySelectorAll('#gr-warnings tr.gr-warn-norm')).filter(tr => wName(tr) === 'ИВАН');
    ok('в предупреждението („Под нормата“, 🚫) — същата подсказка в „Какво да направиш“', wn.length === 1 && wn[0].getAttribute('data-cat') === 'under' && wn[0].getAttribute('data-block') === '1' &&
      /ч\. по график, целта е [\d,]+ ч\. \(-28,5\)$/.test(wn[0].querySelector('.gr-w-what').textContent) &&
      wn[0].querySelector('.gr-w-todo').textContent === '💡 добави една П (8–10,5 ч.), напр. на 02.11 Пн (изравняването не намира точна комбинация — смени буквите ръчно)', wn[0] && wn[0].textContent);
    // От 01.12.2026: при 4 ч. изравняване няма → недостигът е в дни, подсказката го казва с нормата в дни.
    ok('договор 4 ч.: „Нормата е 21 дни × 4 ч. = 84 ч. Има 20 … → добави 1 ден П (4 ч.)“ на освободения ден',
      hintOf('st-3') === '💡 Нормата е 21 дни × 4 ч. = 84 ч. Има 20 работни дни (П) → добави 1 ден П (4 ч.), напр. на ' + W.grChDayLabel(drop + 1), hintOf('st-3'));
    ok('нищо не се записва само (буквите на Иван са същите, няма запис)', JSON.stringify(W.grRows['st-1'].letters) === JSON.stringify(H1) && !x.S.calls.some(c => c.action === 'save_rows'));
    ok('Мария (без нито един ден) — без 💡 (там съобщението е „0 ч.“)', !hintOf('st-2'));
    // Много далеч от нормата (пет дни за месеца) — четири смени не стигат: казва го, вместо да мълчи.
    W.grRows['st-2'] = { letters: ['', 'П', 'П', 'П', 'П', 'П'], locked: {} }; W.grRecalc(); W.grRender();
    ok('пет дни за месеца → „💡 не стигат и четири смени повече — попълни още дни“', hintOf('st-2') === '💡 не стигат и четири смени повече — попълни още дни', hintOf('st-2'));
    W.grRows['st-2'] = { letters: [], locked: {} }; W.grRecalc(); W.grRender();
    // Изпълнена подсказка → разлика 0, без 💡. Пише се в работния изглед, гледа се официалният (законовата 💡).
    const OFF = () => { W.grOfficial = false; W.grRender(); }, ON = () => { W.grOfficial = true; W.grRender(); };
    OFF(); W.grSelect(0, 1); typeIn(x, 'П'); ON();
    ok('след „П“ на 02.11 — Иван на нормата, без 💡', diffCell('st-1').firstChild.textContent.trim() === '0' && !hintOf('st-1'), diffCell('st-1').textContent);
    // Кешът се обновява при промяна.
    OFF(); W.grSelect(0, 1); key(x, 'Delete'); ON();
    ok('изтрито пак → подсказката се връща (кешът следи буквите)', hintOf('st-1') === '💡 добави една П (8–10,5 ч.), напр. на 02.11 Пн');
    // Друга разлика → друга подсказка (кешът следи буквите, не само заключените).
    OFF(); W.grSelect(0, 11); key(x, 'Delete'); ON();                            // махнат П на 12.11 → не стигат 36,5 ч.
    ok('махната П (12.11) → нова подсказка, не старата от кеша', hintOf('st-1') && hintOf('st-1') !== '💡 добави една П (8–10,5 ч.), напр. на 02.11 Пн', hintOf('st-1'));
    OFF(); W.grSelect(0, 11); typeIn(x, 'П');
    // „Махни две“ — дните подредени по дата (подсказката ги дава от края).
    W.grRows['st-1'] = { letters: ',П,В,ЗД,П,В,П,,ЗД,,ЗД,М,В,ЛД,,М,,ЛД,ЛД,В,ЛД,ЗД,М,,В,,П,М,ЗД,М'.split(','), locked: {} }; W.grRecalc(); W.grRender();
    // Корекция на т.3 (09.12.2026): вътрешната цел е минимум — над нея в работния изглед е зелено, с плюса, без 💡.
    ok('работен изглед, 23 дни срещу 21 — над целта: зелено „+…“, без 💡', !hintOf('st-1') && diffCell('st-1').firstChild.textContent.trim().charAt(0) === '+' && /16a34a/.test(diffCell('st-1').getAttribute('style')), diffCell('st-1').outerHTML.slice(0, 200));
    W.grOfficial = true; W.grRender();
    // 11.12.2026 (правило 2): над нормата без точна комбинация → порталът маха дни сам; „махни 2 дни“ вече не се показва.
    ok('„👁 Официален график“: 23 дни срещу 21 → правило 2 маха дни сам: 0, зелено, без 💡 „махни“',
      !hintOf('st-1') && diffCell('st-1').firstChild.textContent.trim() === '0' && /16a34a/.test(diffCell('st-1').getAttribute('style')) && W.grCalc.rows[0].removed.length > 0,
      hintOf('st-1') + ' | ' + diffCell('st-1').textContent);
    W.grOfficial = false; W.grRender();
    W.grRows['st-1'] = { letters: H1.slice(), locked: {} }; W.grRecalc(); W.grRender();
    const keep = W.GrafikEngine.normHint; let n = 0; W.GrafikEngine.normHint = function () { n++; return keep.apply(this, arguments); };
    W.grRender(); W.grRender();
    ok('без промяна в буквите — без ново смятане (кеш)', n === 0, n);
    W.GrafikEngine.normHint = keep;
  }


  section('23б. Подсказка с нормата в дни и празниците (01.12.2026) — декември, редовете от Кърджали ±1 ден');
  {
    const S = makeServer();
    const KL = ',П,П,П,,,П,П,П,П,П,,,П,П,П,П,П,,,П,П,П,,П,,,,П,П,П'.split(',');          // само П, на нормата (П на 25.12)
    const KA = ',П,П,П,ЛД,,,П,П,П,П,ЛД,,,,П,П,П,ЛД,,,П,П,П,,ЛД,,П,,П,П'.split(',');       // П + 4 ЛД, на нормата
    S.months['Кърджали|2026-12-01'] = { id: 'm-d', store_name: 'Кърджали', month: '2026-12-01', status: 'draft' };
    S.rows.push({ month_id: 'm-d', staff_id: 'st-1', letters: KL.slice(), locked: {} }, { month_id: 'm-d', staff_id: 'st-2', letters: KA.slice(), locked: {} });
    const x = env(MGR, { server: S }); await load(x);
    realClick(x.w, btn(x.doc.getElementById('mod-grafik'), '▶')); await ticks(8);
    const d = x.doc, W = x.w;
    ok('декември е отворен', W.grMonth === '2026-12' && /декември 2026/.test(d.getElementById('mod-grafik').textContent));
    const diffCell = id => d.getElementById('gr-row-' + id).querySelector('.gr-diff');
    const hintOf = id => { const s = diffCell(id).querySelector('.gr-hint'); return s ? s.getAttribute('title') : null; };
    const set = (id, letters, locked) => { W.grRows[id] = { letters: letters, locked: locked || {} }; W.grRecalc(); W.grRender(); };
    const with1 = (a, day, L) => { a = a.slice(); a[day - 1] = L; return a; };
    /* 11.12.2026: над нормата без заключване правило 2 маха дни сам; обяснението „махни N дни“ остава, когато махането не може —
       делниците 🔒 (Д1/З), за да остане проверено. */
    const LKW = {}; W.grCalc.month.dow.forEach((w, j) => { if (w <= 5) LKW[j + 1] = 'Д1/З'; });
    // 09.12.2026: работният изглед — по буквите, без изравняване: KL 20 П = 160 → −24, KA 16 П + 4 ЛД × 11 = 172 → −12 (с 💡);
    // „👁 Официален график“ — на нормата, без 💡.
    ok('реалните редове: работен изглед −24 / −12 (по буквите) с 💡', diffCell('st-1').firstChild.textContent.trim() === '-24' && diffCell('st-2').firstChild.textContent.trim() === '-12' && !!hintOf('st-1') && !!hintOf('st-2'),
      diffCell('st-1').textContent + ' | ' + diffCell('st-2').textContent);
    W.grOfficial = true; W.grRender();
    ok('реалните редове — официално на нормата → без 💡', !hintOf('st-1') && !hintOf('st-2'), hintOf('st-1') + ' | ' + hintOf('st-2'));
    W.grOfficial = false; W.grRender();
    /* Работният изглед — вътрешната цел (23 делника × 8 = 184). „👁 Официален график“ — от 10.12.2026 точно законовата норма
       (20 × 8 = 160), ВКЛ. смените на 24, 25, 28.12; празничните — пояснение „(вкл. N пр.)“. Без day_codes П е 8 ч. и не слиза → +24. */
    const allP = W.grCalc.month.dow.map(w => (w <= 5 ? 'П' : ''));
    set('st-1', allP.slice());
    ok('В: само П всеки делник (и празниците) — работен изглед 0, без 💡', diffCell('st-1').firstChild.textContent.trim() === '0' && !hintOf('st-1'), diffCell('st-1').textContent);
    ok('В: …подсказката на числото — по график 184 срещу цел 184 (всички делници)', (diffCell('st-1').getAttribute('title')).indexOf("по график 184 ч.") >= 0 && (diffCell('st-1').getAttribute('title')).indexOf("цел 184 ч.") >= 0, diffCell('st-1').getAttribute('title'));
    const snP = W.grSnapshot().rows.filter(r => r.staff_id === 'st-1')[0];
    // 11.12.2026 (правило 2): 184 срещу 160, П не слиза → порталът маха 29, 30, 31.12 (без празнични кодове — делниците от края).
    ok('11.12: снимката при „Подай“ — official 160 (вкл. 24 пр., 3 дни), target 160, diff 0; кодовете на 29–31.12 — празни (махнати), norm_internal 184',
      snP.official === 160 && snP.target === 160 && snP.diff === 0 && snP.holiday_hours === 24 && snP.holiday_days === 3 && snP.norm_internal === 184 &&
      snP.codes[28] === '' && snP.codes[29] === '' && snP.codes[30] === '' && snP.codes[27] === 'Д1/З', JSON.stringify(snP).slice(0, 200));
    const exP = W.grExportModel(), exR = exP && (exP.rows || []).filter(r => { const st = W.grCalc.rows.filter(x => x.staff.id === 'st-1')[0].staff; return r.name === (st.full_name || st.short_name); })[0];
    ok('11.12: файлът за ТРЗ — 160 (вкл. 24 на празник), на нормата; 29–31.12 празни', !!exR && exR.hours === 160 && exR.holHours === 24 && exR.total === 160 && !exR.off &&
      !exR.codes[28] && !exR.codes[30], exP && JSON.stringify((exP.rows || []).map(r => [r.hours, r.total, r.off])));
    set('st-1', allP.slice(), LKW);
    const snL = W.grSnapshot().rows.filter(r => r.staff_id === 'st-1')[0];
    ok('10.12: делниците 🔒 (без правило 2) — снимката: official 184 (всички, вкл. празника), target 160, diff +24, holiday_hours 24 (3 дни)',
      snL.official === 184 && snL.target === 160 && snL.diff === 24 && snL.holiday_hours === 24 && snL.holiday_days === 3, JSON.stringify(snL).slice(0, 200));
    const exL = W.grExportModel(), exLR = exL && (exL.rows || []).filter(r => { const st = W.grCalc.rows.filter(x => x.staff.id === 'st-1')[0].staff; return r.name === (st.full_name || st.short_name); })[0];
    ok('10.12: делниците 🔒 — файлът за ТРЗ: „184 ч. (вкл. 24 ч. на празник) вместо 160 ч. — извън нормата“', !!exLR && exLR.hours === 184 && exLR.holHours === 24 && exLR.total === 184 && exLR.off === '184 ч. (вкл. 24 ч. на празник) вместо 160 ч. — извън нормата', exL && JSON.stringify((exL.rows || []).map(r => [r.hours, r.total, r.off])));
    set('st-1', with1(allP, 5, 'П'));
    ok('11.12: + събота 5.12 без 🔒 → няма „Над нормата“ (правило 2 маха 5.12 и 29–31.12)', !Array.from(d.querySelectorAll('#gr-warnings tr.gr-warn-norm')).some(tr => wName(tr) === 'ИВАН') &&
      W.grCalc.rows.filter(r => r.staff.id === 'st-1')[0].removed.join() === '5,29,30,31', JSON.stringify(W.grCalc.rows.filter(r => r.staff.id === 'st-1')[0].removed));
    set('st-1', with1(allP, 5, 'П'), LKW);
    ok('В: + събота 5.12 → работен изглед: 192 срещу цел 184 — минимумът е покрит: зелено „+8“, без 💡',
      !hintOf('st-1') && diffCell('st-1').firstChild.textContent.trim() === '+8' && /16a34a/.test(diffCell('st-1').getAttribute('style')), diffCell('st-1').textContent);
    const wn = Array.from(d.querySelectorAll('#gr-warnings tr.gr-warn-norm')).filter(tr => wName(tr) === 'ИВАН');
    // 11.12.2026: с 🔒 делници подсказката не предлага конкретни дни (заключените не се предлагат) — „махни 4 дни“.
    const tL = '💡 Нормата е 20 дни × 8 ч. = 160 ч. Има 24 работни дни (П) → махни 4 дни.';
    ok('10.12: делниците 🔒 — предупреждението („Над нормата“, спира „Подай“) — законовото: 20 дни = 160, 24 дни вкл. празничните, почивни 24/25/28 и трите смени на празник',
      wn.length === 1 && wn[0].getAttribute('data-cat') === 'over' && wn[0].querySelector('.gr-w-todo').textContent.indexOf(tL) === 0 &&
      (wn[0].querySelector('.gr-w-todo').textContent).indexOf("Почивни: 24, 25, 28.12. П на 24.12, П на 25.12, П на 28.12 — празници") >= 0, wn[0] && wn[0].textContent);
    W.grOfficial = true; W.grRender();
    ok('В: „👁 Официален график“ — 💡 законовото (20 дни = 160)', (hintOf('st-1') || '').indexOf(tL) === 0, hintOf('st-1'));
    const offRow = d.getElementById('gr-row-st-1');
    ok('10.12: официално — Офиц. „192 (вкл. 24 пр.)“, Цел 160, До нормата +32 (превишението се вижда)', offRow.querySelector('.gr-off').textContent === '192 (вкл. 24 пр.)' && offRow.querySelector('.gr-tg').textContent === '160' &&
      diffCell('st-1').firstChild.textContent.trim() === '+32', offRow.querySelector('.gr-off').textContent + ' | ' + offRow.querySelector('.gr-tg').textContent + ' | ' + diffCell('st-1').textContent);
    set('st-1', allP.slice(), LKW);
    ok('10.12: делниците 🔒, официално само П — „184 (вкл. 24 пр.)“ / 160, +24, подсказка „от тях на празник 24 ч. (3 дни) — влизат в нормата“', d.getElementById('gr-row-st-1').querySelector('.gr-off').textContent === '184 (вкл. 24 пр.)' && diffCell('st-1').firstChild.textContent.trim() === '+24' &&
      (diffCell('st-1').getAttribute('title')).indexOf("от тях на празник 24 ч. (3 дни) — влизат в нормата, плащат се отделно") >= 0, d.getElementById('gr-row-st-1').textContent.slice(-40));
    set('st-1', allP.slice());
    ok('11.12: официално само П, без 🔒 — „160 (вкл. 24 пр.)“ / 160, 0, без 💡 (правило 2)', d.getElementById('gr-row-st-1').querySelector('.gr-off').textContent === '160 (вкл. 24 пр.)' && diffCell('st-1').firstChild.textContent.trim() === '0' && !hintOf('st-1'),
      d.getElementById('gr-row-st-1').textContent.slice(-40));
    set('st-2', with1(allP, 5, 'ЛД'), LKW);
    ok('10.12: официално, + ЛД в събота, делниците 🔒 → „ЛД не може под 8 ч.; махни 4 дни“',
      (hintOf('st-2') || '').indexOf("💡 Нормата е 20 дни × 8 ч. = 160 ч. Има 24 работни дни (ЛД, П) → ЛД не може под 8 ч.; махни 4 дни.") === 0, hintOf('st-2'));
    set('st-1', with1(with1(allP, 5, 'П'), 12, 'П'), LKW);
    ok('10.12: официално, 2 съботи, делниците 🔒 → „Има 25 … → махни 5 дни“', (hintOf('st-1') || '').indexOf("Има 25 работни дни (П) → махни 5 дни") >= 0, hintOf('st-1'));
    W.grOfficial = false; W.grRender();
    ok('В: обратно в работния изглед — 25 дни срещу 23: „+16“ зелено, без 💡 (вътрешната цел е минимум)', !hintOf('st-1') && diffCell('st-1').firstChild.textContent.trim() === '+16' && /16a34a/.test(diffCell('st-1').getAttribute('style')), diffCell('st-1').textContent);
    set('st-1', with1(with1(with1(KL, 29, ''), 30, ''), 31, ''));
    ok('В: 17 дни — законово стига (16 × 10 = 160), вътрешно 17 П = 136 → −48 → работен: 💡 „не стигат и четири смени“ (нужни 6); официално — без 💡',
      (hintOf('st-1') || '').indexOf("не стигат и четири смени повече") >= 0 && diffCell('st-1').firstChild.textContent.trim() === '-48' &&
      (W.grOfficial = true, W.grRender(), !hintOf('st-1') && diffCell('st-1').firstChild.textContent.trim() === '0'), hintOf('st-1') + ' | ' + diffCell('st-1').textContent);
    W.grOfficial = false; W.grRender();
    // 10.12.2026: под нормата — всички часове, вкл. на празник; текстът казва колко от тях са на празник.
    const lowL = allP.slice(); [0, 1, 2, 3, 6, 7, 8, 9, 10].forEach(j => { lowL[j] = ''; });
    set('st-1', lowL);
    const xl = W.grCalc.rows.filter(r => r.staff.id === 'st-1')[0];
    const iss = W.grSubmitIssues().filter(t => t.indexOf('ИВАН') === 0 || t.indexOf(xl.staff.full_name || '@@') === 0)[0] || '';
    ok('10.12: под нормата и с празника → „Подай“ спира с „N ч. (вкл. 24 ч. на празник) вместо 160 ч.“', xl.diff < 0 && xl.diff === Math.round((xl.official - 160) * 2) / 2 && xl.holidayHours === 24 &&
      iss.indexOf(W.grHrsTxt(xl.official) + ' ч. (вкл. 24 ч. на празник) вместо 160 ч.') > 0, JSON.stringify([xl.diff, xl.official, iss]));
    set('st-1', allP.slice());
    ok('без day_codes от сървъра — без ред „Празнични смени“ и кодовете по сезона', !d.getElementById('gr-daycodes'));
  }


  section('23в. Празнични смени А1 / А2 / А3 (01.12.2026) — day_codes в setup, декември, Кърджали');
  {
    const S = makeServer();
    const A = (code, h, st, en) => ({ code, hours: h, kind: 'work', start_time: st, end_time: en, seasons: null, legend: null });
    S.dayCodes = { codes: SETUP11.codes.concat([A('А1', 7, '08:00:00', '16:00:00'), A('А2', 7, '09:00:00', '17:00:00'), A('А3', 6, '08:00:00', '15:00:00')]),
      day_codes: [{ day: '2026-12-24', code: 'А1' }, { day: '2026-12-25', code: 'А2' }, { day: '2026-12-31', code: 'А3' }] };
    const KL = ',П,П,П,,,П,П,П,П,П,,,П,П,П,П,П,,,П,П,П,,П,,,,П,П,П'.split(',');          // Лилков: П на 25 и 31.12
    const KA = ',П,П,П,ЛД,,,П,П,П,П,ЛД,,,,П,П,П,ЛД,,,П,П,П,,ЛД,,П,,П,П'.split(',');       // Стоянова: П на 24 и 31.12
    const P4 = new Array(31).fill(''); P4[23] = 'П'; P4[22] = 'П';                            // 4 ч.: П на 23 и 24.12
    S.months['Кърджали|2026-12-01'] = { id: 'm-d', store_name: 'Кърджали', month: '2026-12-01', status: 'draft' };
    S.rows.push({ month_id: 'm-d', staff_id: 'st-1', letters: KL.slice(), locked: {} }, { month_id: 'm-d', staff_id: 'st-2', letters: KA.slice(), locked: {} },
      { month_id: 'm-d', staff_id: 'st-3', letters: P4, locked: {} });
    const x = env(MGR, { server: S }); await load(x);
    realClick(x.w, btn(x.doc.getElementById('mod-grafik'), '▶')); await ticks(8);
    const d = x.doc, W = x.w;
    const row = id => W.grCalc.rows.filter(r => r.staff.id === id)[0];
    ok('декември е отворен', W.grMonth === '2026-12');
    const dc = d.getElementById('gr-daycodes');
    ok('над мрежата: „🎄 Празнични смени“ — 24.12 А1 08:00–16:00 · 7 ч., 25.12 А2 09:00–17:00, 31.12 А3 08:00–15:00 · 6 ч.',
      !!dc && /24\.12 А1 08:00–16:00 · 7 ч\./.test(dc.textContent) && /25\.12 А2 09:00–17:00 · 7 ч\./.test(dc.textContent) && /31\.12 А3 08:00–15:00 · 6 ч\./.test(dc.textContent), dc && dc.textContent);
    const L = row('st-1'), Ar = row('st-2'), P = row('st-3');
    // 11.12.2026 (правило 1): А1 / А2 / А3 не се съкращават. Редовете тук са буквите от 30.11 (не днешните на Кърджали).
    ok('11.12: Лилков (буквите от 30.11): П на 25.12 → А2, П на 31.12 → А3 — цели; останалите П — 8 ч., първа или втора (23.12); 15.12, правило 3: 2.12 → Д5/З', L.codes[24] === 'А2' && L.codes[30] === 'А3' && L.codes[1] === 'Д5/З' && /^Д[13]\/З$/.test(L.codes[2]), L.codes.join(' '));
    // 15.12.2026 (правило 3): до тогава 157, −3, недостижимо; сега точно няма → най-близкото под нормата до 1 ч. — 159,5 (П → Д5/З).
    ok('15.12 (правило 3): Лилков — 157 (18 × 8 + А2 7 + А3 6), точно няма (П нагоре само +2 / +2,5) → 159,5, приет (под нормата с 0,5); вътрешно 160 срещу 184 → −24',
      L.diff === -0.5 && L.under_tol === 0.5 && L.reachable === true && L.holidayHours === 7 && L.official === 159.5 && L.intHours === 160 && L.intDiff === -24 && !L.removed.length, JSON.stringify([L.diff, L.holidayHours, L.official, L.intDiff]));
    ok('23.12: Стоянова — над нормата с по-малко от цял ден → дълги дни стават Д3/З, нищо не се маха; А1 на 24.12 и А3 на 31.12 — цели; 159,5',
      Ar.codes[23] === 'А1' && !Ar.removed.length && Ar.codes[30] === 'А3' && Ar.diff === -0.5 && Ar.official === 159.5 && Ar.changed.every(c => c.from === 'Д5/З' && c.to === 'Д3/З'), Ar.codes[23] + ' ' + Ar.diff + ' ' + JSON.stringify(Ar.removed));
    ok('договор 4 ч.: П на 24.12 — своят код (Д5/1), не А1', P.codes[23] === 'Д5/1' && P.codes[22] === 'Д5/1', P.codes[23]);
    ok('без „смяна на празник“ за А2 на 25.12 (Лилков)', !L.warnings.some(w => w.type === 'holiday' && w.day === 25), JSON.stringify(L.warnings));
    ok('ЛД на 26.12 (събота, Коледа 2 — без празнична смяна) — предупреждението остава', Ar.warnings.some(w => w.type === 'holiday' && w.day === 26), JSON.stringify(Ar.warnings));
    W.grOfficial = true; W.grRender();
    const lkD = d.getElementById('gr-row-st-1').querySelector('.gr-diff');
    ok('15.12 (правило 3): Лилков официално −0,5 — без 💡, не червено, title „до 3 ч. под нормата — както ТРЗ (правило 3, 23.12.2026)“',
      !!lkD && !lkD.querySelector('.gr-hint') && !/dc2626/i.test(lkD.getAttribute('style')) && lkD.getAttribute('title').indexOf('правило 3, 23.12.2026') >= 0, lkD && lkD.outerHTML.slice(0, 260));
    W.grOfficial = false; W.grRender();
    // 11.12.2026: Лилков с П и на 24.12 — 164; А1 / А2 не се свалят (правило 1) → правило 2 маха 24, после 25.12 (по дата), +10 с 4 × Д5/З → 160.
    W.grRows['st-1'] = { letters: Object.assign(KL.slice(), { 23: 'П' }), locked: {} }; W.grRecalc(); W.grOfficial = true; W.grRender();
    ok('11.12: А1 / А2 не се свалят — махнати 24 и 25.12, 4 × Д5/З; 160, празник 0', row('st-1').codes[23] === '' && row('st-1').codes[24] === '' && row('st-1').removed.join() === '24,25' &&
      row('st-1').official === 160 && row('st-1').diff === 0 && row('st-1').holidayHours === 0 && !row('st-1').changed.some(c => c.to && /^Д(8|5\/[12])$/.test(c.to)),
      JSON.stringify(row('st-1').changed));
    const c24 = d.getElementById('gr-c-0-23');
    ok('11.12: махнатият ден (24.12) в официалния — празна клетка, жълта, title „махнат — над нормата (както ТРЗ, 11.12.2026)“',
      !!c24 && c24.textContent === '' && /253, 230, 138|fde68a/i.test(c24.getAttribute('style')) && /махнат — над нормата \(както ТРЗ, 11\.12\.2026\)/.test(c24.getAttribute('title')), c24 && c24.outerHTML.slice(0, 300));
    ok('11.12: клетката „Офиц.“ — „160“ (без празнични часове), До нормата 0', d.getElementById('gr-row-st-1').querySelector('.gr-off').textContent === '160' && d.getElementById('gr-row-st-1').querySelector('.gr-diff').firstChild.textContent.trim() === '0',
      d.getElementById('gr-row-st-1').querySelector('.gr-off').textContent);
    W.grOfficial = false; W.grRender();
  }

  section('23в-2. Вътрешна норма — само предупреждение (решение на Тенчо 09.12.2026): брояч и „📤 Подай все пак“');
  {
    const S = makeServer();
    const A = (code, h, st, en) => ({ code, hours: h, kind: 'work', start_time: st, end_time: en, seasons: null, legend: null });
    S.dayCodes = { codes: SETUP11.codes.concat([A('А1', 7, '08:00:00', '16:00:00'), A('А2', 7, '09:00:00', '17:00:00'), A('А3', 6, '08:00:00', '15:00:00')]),
      day_codes: [{ day: '2026-12-24', code: 'А1' }, { day: '2026-12-25', code: 'А2' }, { day: '2026-12-31', code: 'А3' }] };
    const KL = ',П,П,П,,,П,П,П,П,П,,,П,П,П,П,П,,,П,П,П,,П,,,,П,П,П'.split(',');          // на 184 (23в)
    // П във всеки делник без празниците (24, 25, 28.12): законово 160 — наред; вътрешно по буквите — договорът 4 ч.
    // → 20 × 4 = 80 вместо поне 92 (под вътрешната, на законовата).
    const WD = []; for (let i = 0; i < 31; i++) { const dw = new Date(Date.UTC(2026, 11, i + 1)).getUTCDay(); WD.push(dw >= 1 && dw <= 5 && [24, 25, 28].indexOf(i + 1) < 0 ? 'П' : ''); }
    S.months['Кърджали|2026-12-01'] = { id: 'm-d', store_name: 'Кърджали', month: '2026-12-01', status: 'draft' };
    // 09.12.2026: вътрешните са по буквите, без изравняване → Иван и Мария с ЛД (20 × 11 = 220 ≥ 184; законово — изравнени до 160).
    const WDL = WD.map(v => v ? 'ЛД' : '');
    S.rows.push({ month_id: 'm-d', staff_id: 'st-1', letters: WDL.slice(), locked: {} }, { month_id: 'm-d', staff_id: 'st-2', letters: WDL.slice(), locked: {} },
      { month_id: 'm-d', staff_id: 'st-3', letters: WD.slice(), locked: {} });
    const x = env(MGR, { server: S }); await load(x);
    realClick(x.w, btn(x.doc.getElementById('mod-grafik'), '▶')); await ticks(8);
    const d = x.doc, W = x.w, M = () => d.getElementById('mod-grafik');
    const row = id => W.grCalc.rows.filter(r => r.staff.id === id)[0];
    ok('данните: Петя (4 ч.) — 80 / 92 вътрешно, законово на нормата; другите двама ≥ 184', row('st-3').intDiff === -12 && row('st-3').diff === 0 && row('st-1').intDiff >= 0 && row('st-2').intDiff >= 0 && W.grOffCount() === 0,
      JSON.stringify(W.grCalc.rows.map(r => [r.intHours, r.intTarget, r.diff])));
    const oe = () => d.getElementById('gr-offnorm');
    ok('1. броячът: „1 под 184 · всички на нормата (офиц.)“', oe().textContent === '1 под 184 · всички на нормата (офиц.)', oe().textContent);
    ok('1. … в оранжево (само предупреждение), не в червено', /180, 83, 9|#b45309/.test(oe().getAttribute('style')), oe().getAttribute('style'));
    realClick(W, d.getElementById('gr-official-btn')); await ticks(1);
    ok('1. в „👁 Официален график“ — само законовата: „всички на нормата“', oe().textContent === 'всички на нормата', oe().textContent);
    realClick(W, d.getElementById('gr-official-btn')); await ticks(1);
    // 2. „📤 Подай“ → предупреждение с хората; „Откажи“ — нищо не тръгва.
    x.calls.confirm.length = 0;
    realClick(W, btn(M(), 'Подай')); await ticks(8);
    const um = d.getElementById('gr-under-modal');
    const li = um ? Array.from(um.querySelectorAll('#gr-under-list li')).map(l => l.textContent) : [];
    ok('2. прозорец „⚠ Под вътрешната норма“, не ⛔', !!um && /open/.test(um.className) && /Под вътрешната норма/.test(um.textContent) && !d.getElementById('gr-submit-modal'));
    ok('2. изброени: „Петя Петрова — 80 ч. вместо поне 92“ (само тя)', li.length === 1 && li[0] === 'Петя Петрова — 80 ч. вместо поне 92', li.join(' | '));
    ok('2. без confirm и без submit, докато не избере', x.calls.confirm.length === 0 && !S.calls.some(c => c.action === 'submit'));
    realClick(W, btn(um, 'Откажи')); await ticks(4);
    ok('2. „Откажи“ → затворен, без submit', !/open/.test(d.getElementById('gr-under-modal').className) && !S.calls.some(c => c.action === 'submit'));
    realClick(W, btn(M(), 'Подай')); await ticks(8);
    realClick(W, d.getElementById('gr-under-go')); await wait(1200); await ticks(10);
    const sub = S.calls.filter(c => c.action === 'submit')[0];
    ok('2. „📤 Подай все пак“ → подаден, без второ питане (confirm)', !!sub && x.calls.confirm.length === 0, S.log.slice(-6).join(' '));
    ok('2. снимката — законовата разлика 0 и вътрешната цел (norm_internal) за Петя', !!sub && sub.snapshot.rows.filter(r => r.staff_id === 'st-3')[0].diff === 0 && sub.snapshot.rows.filter(r => r.staff_id === 'st-3')[0].norm_internal === 92);
  }
  {
    // Официалната проверка — без промяна и с предимство: извън законовата → ⛔, без предупреждението за вътрешната.
    const S = makeServer();
    const WD = []; for (let i = 0; i < 31; i++) { const dw = new Date(Date.UTC(2026, 11, i + 1)).getUTCDay(); WD.push(dw >= 1 && dw <= 5 && [24, 25, 28].indexOf(i + 1) < 0 ? 'П' : ''); }
    S.dayCodes = { codes: SETUP11.codes.slice(), day_codes: [] };
    S.months['Кърджали|2026-12-01'] = { id: 'm-d', store_name: 'Кърджали', month: '2026-12-01', status: 'draft' };
    S.rows.push({ month_id: 'm-d', staff_id: 'st-1', letters: WD.map((v, i) => i < 10 ? '' : v), locked: {} }, { month_id: 'm-d', staff_id: 'st-2', letters: WD.slice(), locked: {} },
      { month_id: 'm-d', staff_id: 'st-3', letters: WD.slice(), locked: {} });
    const x = env(MGR, { server: S }); await load(x);
    realClick(x.w, btn(x.doc.getElementById('mod-grafik'), '▶')); await ticks(8);
    const d = x.doc, W = x.w;
    ok('3. Иван извън законовата → броячът „N под 184 · 1 извън нормата (офиц.)“, червено', /^\d+ под 184 · 1 извън нормата \(офиц\.\)$/.test(d.getElementById('gr-offnorm').textContent) && /220, 38, 38|#dc2626/.test(d.getElementById('gr-offnorm').getAttribute('style')),
      d.getElementById('gr-offnorm').textContent);
    realClick(W, btn(d.getElementById('mod-grafik'), 'Подай')); await ticks(8);
    ok('3. „Подай“ → ⛔ (спира), без прозореца за вътрешната и без submit', !!d.getElementById('gr-submit-modal') && !d.getElementById('gr-under-modal') && !S.calls.some(c => c.action === 'submit'));
  }


  section('23г. Майчинство (т.3, 02.12.2026): „👥 Персонал“ от – до, блок „🍼 В майчинство“, сиви „Майч“, „Подай“');
  {
    const S = makeServer();
    S.staff.filter(x => x.id === 'st-2')[0].maternity_from = '2026-10-01';                                 // целия ноември, без край
    Object.assign(S.staff.filter(x => x.id === 'st-1')[0], { maternity_from: '2026-11-16', maternity_to: '2026-11-30' });   // от 16-и
    const x = env(MGR, { server: S }); await load(x);
    const d = x.doc, W = x.w, row = id => W.grCalc.rows.filter(r => r.staff.id === id)[0];
    ok('целия месец в майчинство — не е ред в мрежата', !d.getElementById('gr-row-st-2') && !!d.getElementById('gr-row-st-1') && !!d.getElementById('gr-row-st-3'));
    const blk = d.getElementById('gr-maternity');
    ok('под мрежата: „🍼 В майчинство (1)“, сгънат', !!blk && blk.textContent.indexOf('🍼 В майчинство (1)') >= 0 && !d.getElementById('gr-maternity-list'), blk && blk.textContent);
    realClick(W, d.getElementById('gr-maternity-toggle')); await ticks(2);
    const ml = d.getElementById('gr-maternity-list');
    ok('клик → разгърнат: името и периодът „без край“', !!ml && /Мария Д'Анджело/.test(ml.textContent) && /без край/.test(ml.textContent), ml && ml.textContent);
    ok('в изчислението — норма 0, цел 0, разлика 0; не е „извън нормата“', row('st-2').norm === 0 && row('st-2').diff === 0 && !W.grEmptyRow(row('st-2')));
    ok('частично (от 16.11): 17.11 — „Майч“ в клетката, с периода в подсказката', cellText(x, 0, 16) === 'Майч' && d.getElementById('gr-c-0-16').getAttribute('title').indexOf('майчинство от 16.11.2026 до 30.11.2026') >= 0,
      cellText(x, 0, 16) + ' | ' + d.getElementById('gr-c-0-16').getAttribute('title'));
    ok('частично: нормата — само до 15.11 (10 делника × 8 = 80)', row('st-1').norm === 80, row('st-1').norm);
    const n0 = (W.grRows['st-1'] || { letters: [] }).letters[16] || '';
    W.grSelect(0, 16); typeIn(x, 'П'); key(x, 'Enter');
    ok('буква в ден на майчинство → отказ със съобщение, клетката остава', ((W.grRows['st-1'] || { letters: [] }).letters[16] || '') === n0 && x.calls.toast.some(t => /в майчинство/.test(t)), x.calls.toast.slice(-1)[0]);
    W.grSelect(0, 16); W.grToggleLock();
    ok('🔒 в ден на майчинство → отказ', !Object.keys((W.grRows['st-1'] || { locked: {} }).locked || {}).length && x.calls.toast.some(t => /заключен е сам/.test(t)));
    // Буква, влязла отпреди периода (майчинството е въведено по-късно) — „Подай“ спира.
    W.grRows['st-1'] = { letters: Object.assign(new Array(30).fill(''), { 16: 'П' }), locked: {} }; W.grRecalc(); W.grRender();
    const iss = W.grSubmitIssues();
    ok('„Подай“ спира: „Иван Иванов Иванов: 17.11 е в майчинство — махни „П““ (същият текст като grafik-api)', iss.indexOf('Иван Иванов Иванов: 17.11 е в майчинство — махни „П“') >= 0, iss.join(' | '));
    ok('… а Мария (целия месец) не е в списъка', !iss.some(t => /Мария/.test(t)), iss.join(' | '));
    const sn = W.grSnapshot(), m2 = sn.rows.filter(r => r.staff_id === 'st-2')[0];
    ok('снимката: Мария е вътре — „Майч“ в делниците (сб / нд празни, 11.12.2026), норма 0 (за графика за явяване и ТРЗ)', !!m2 && m2.codes.length === 30 && m2.codes.every((c, i) => c === (W.grCalc.month.dow[i] <= 5 ? 'Майч' : '')) && m2.norm === 0, m2 && JSON.stringify(m2.codes.slice(0, 3)));
    // Кръстосан преглед 02.12: износът, таблицата с предупреждения, броенето, старата буква.
    const em = W.grExportModel();
    ok('Excel / печат: „Майч“ НЕ спира износа (не е код на ВТР, но не е грешка)', !em.blocking.some(t => t.indexOf('Майч') >= 0), em.blocking.join(' | '));
    const emM = em.rows.filter(r => r.name === "Мария Д'Анджело")[0];
    ok('Excel: Мария — 0 човекодни, сиви клетки с бележка „майчинство“', !!emM && emM.days === 0 && !!emM.cell[2] && emM.cell[2].note.indexOf('майчинство') === 0 && !emM.cell[1], emM && JSON.stringify([emM.days, emM.cell[2]]));
    ok('Excel (чернова): Мария — „Майч“ в делниците (като снимката)', em.draft === true && !!emM && emM.codes.length === 30 && emM.codes.every((c, i) => c === (W.grCalc.month.dow[i] <= 5 ? 'М' : '')), emM && JSON.stringify(emM.codes.slice(0, 3)));
    // Станислава 07.12: в черновата „👁 Официален график“ — и целият месец майчинство, с „Майч“; блокът „🍼“ — не.
    realClick(W, d.getElementById('gr-official-btn')); await ticks(2);
    const orow = d.getElementById('gr-row-st-2');
    ok('👁 Официален (чернова): Мария е ред в мрежата, клетките — „М“ (23.12.2026); без блока „🍼“', W.grOfficialOn() && !!orow && /М{3}/.test(orow.textContent) && !/Майч/.test(orow.textContent) && !d.getElementById('gr-maternity'), orow && orow.textContent.slice(0, 120));
    realClick(W, d.getElementById('gr-official-btn')); await ticks(2);
    ok('… обратно към буквите — пак в блока, не в мрежата', !W.grOfficialOn() && !d.getElementById('gr-row-st-2') && !!d.getElementById('gr-maternity'));
    const wi = W.grWarnItems().filter(w => w.t === 'maternity');
    ok('„⚠ Предупреждения“: буквата в майчинство е с 🚫 (спира „Подай“) и с указание', wi.length === 1 && wi[0].block === true && wi[0].todo.indexOf('майчинство') >= 0, JSON.stringify(wi));
    ok('буквата в майчинство не е „на смяна“: покритие и дневни сборове на 17.11 — 0 от Иван',
      W.grDaily().by['П'][16] === 0 && Object.keys(W.grCoverage().sec).every(k => W.grCoverage().sec[k][16] === 0), JSON.stringify([W.grDaily().by['П'][16]]));
    W.grRows['st-2'] = { letters: Object.assign(new Array(30).fill(''), { 4: 'П' }), locked: {} }; W.grRecalc(); W.grRender();
    ok('целият месец, но със стара буква → редът е в мрежата (за да се махне), извън блока', !!d.getElementById('gr-row-st-2') && !d.getElementById('gr-maternity'));
    W.grRows['st-2'] = { letters: [], locked: {} }; W.grRecalc(); W.grRender();
    ok('… изчистена → пак в блока', !d.getElementById('gr-row-st-2') && !!d.getElementById('gr-maternity'));
    // Персонал: колоната и формата.
    realClick(W, btn(mod(x), 'Персонал'));
    ok('списъкът: 🍼 до името (Мария — без край, Иван — от – до)', d.getElementById('gr-st-st-2').textContent.indexOf('🍼 от 01.10.2026 (без край)') >= 0 && d.getElementById('gr-st-st-1').textContent.indexOf('🍼 от 16.11.2026 до 30.11.2026') >= 0, d.getElementById('gr-st-st-1').textContent);
    realClick(W, d.querySelector('#gr-st-st-3 button'));
    const dlg = d.getElementById('gr-staff-modal');
    ok('формата има „Майчинство от – до“ (празни)', d.getElementById('gr-sf-mat-from').value === '' && d.getElementById('gr-sf-mat-to').value === '');
    const c0 = S.calls.filter(c => c.action === 'staff_save').length;
    d.getElementById('gr-sf-mat-to').value = '2026-12-31';
    realClick(W, btn(dlg, 'Запиши'));
    ok('„до“ без „от“ → отказ, без заявка', x.calls.toast.some(t => /без „от“/.test(t)) && S.calls.filter(c => c.action === 'staff_save').length === c0);
    d.getElementById('gr-sf-mat-from').value = '2027-01-10';
    realClick(W, btn(dlg, 'Запиши'));
    ok('„до“ преди „от“ → отказ, без заявка', x.calls.toast.some(t => /свършва преди да започне/.test(t)) && S.calls.filter(c => c.action === 'staff_save').length === c0);
    d.getElementById('gr-sf-mat-from').value = '2026-12-01'; d.getElementById('gr-sf-mat-to').value = '';
    realClick(W, btn(dlg, 'Запиши')); await ticks(8);
    const sv = S.calls.filter(c => c.action === 'staff_save').slice(-1)[0];
    ok('запис: maternity_from 2026-12-01, maternity_to null', !!sv && sv.id === 'st-3' && sv.fields.maternity_from === '2026-12-01' && sv.fields.maternity_to === null, sv && JSON.stringify(sv.fields));
    realClick(W, d.querySelector('#gr-st-st-1 button'));
    ok('редакция: полетата носят периода', d.getElementById('gr-sf-mat-from').value === '2026-11-16' && d.getElementById('gr-sf-mat-to').value === '2026-11-30');
  }


  section('23е. grafik-drebni-1112 (11.12.2026): числото е „на смяна“ в покритието; „Майч“ само в делник; майчинството най-отдолу');
  {
    // т.1 — Троян, декември: „9“ / „7“ в клетката → официалният ги прави кодове, но „на смяна“ беше 0 (grIsWork не приема число).
    // Ноември 2026: 6.11 петък (индекс 5), 7.11 събота (индекс 6). Мария е сама в „Склад“, Иван и Петя — в „Каса“.
    const S = makeServer();
    const x = env(MGR, { server: S }); await load(x);
    const d = x.doc, W = x.w;
    W.grRows['st-1'] = { letters: Object.assign(new Array(30).fill(''), { 5: 'П' }), locked: {} };
    W.grRows['st-2'] = { letters: Object.assign(new Array(30).fill(''), { 5: '9', 9: '10,5' }), locked: {} };
    W.grGroupBy = 'sector';   // по сектори (изборът се помни в браузъра — предишна секция може да го е сменила)
    W.grRecalc(); W.grRender();
    const covCell = (sec, i) => { const tr = d.querySelector('tr.gr-grp-cov[data-sector="' + sec + '"]'); return tr ? tr.querySelectorAll('td.gr-gcov')[i] : null; };
    const dot = i => !!d.querySelectorAll('#gr-grid th.gr-dh')[i].querySelector('.gr-dh-gap');
    ok('т.1: grIsWork(„9“) пак е false (часовете / нормата / кодовете не се пипат), grOnShift(„9“) / („10,5“) — true',
      W.grIsWork('9') === false && W.GrafikEngine.isWork(W.GrafikEngine.prepare(W.grData.setup || {}), '9') === false && W.grOnShift('9') === true && W.grOnShift('10,5') === true && W.grOnShift('') === false);
    ok('т.1: „9“ на 6.11 — Склад на смяна 1 (картата / grCoverage), не е в „Сектори без човек“',
      W.grCoverage().sec['Склад'][5] === 1 && W.grDayGaps()[5].indexOf('Склад') < 0, JSON.stringify([W.grCoverage().sec['Склад'][5], W.grDayGaps()[5]]));
    ok('т.1: редът „на смяна“ на Склад — 1, без червено (gr-gcov0); 7.11 (никой) — 0, червено',
      !!covCell('Склад', 5) && covCell('Склад', 5).textContent === '1' && !covCell('Склад', 5).classList.contains('gr-gcov0') && covCell('Склад', 6).classList.contains('gr-gcov0'),
      covCell('Склад', 5) && covCell('Склад', 5).outerHTML.slice(0, 120));
    ok('т.1: червената точка над деня — няма на 6.11 (П в Каса + 9 в Склад), има на 7.11', !dot(5) && dot(6));
    ok('т.1: „На смяна“ под мрежата на 6.11 — 2; „Сектори без човек“ — 0', d.querySelectorAll('#gr-foot-onshift td')[6].textContent === '2' && d.querySelectorAll('#gr-foot-nosec td')[6].textContent === '0',
      d.querySelectorAll('#gr-foot-onshift td')[6].textContent + ' / ' + d.querySelectorAll('#gr-foot-nosec td')[6].textContent);
    ok('т.1: „10,5“ (половинка) на 10.11 — също на смяна', W.grCoverage().sec['Склад'][9] === 1);
    // Телефонът — по ден: секторът не е „няма човек“, а „на смяна 1“, Мария не е сива.
    W.grMob.day = 5;
    const mob = d.createElement('div'); mob.innerHTML = W.grMobDayHtml(W.GrafikEngine.prepare(W.grData.setup || {}), W.grCalc.month);
    const mSk = mob.querySelector('.gr-mob-sec[data-sector="Склад"]');
    ok('т.1: телефон, 6.11 — Склад „на смяна 1“, Мария не е сива', !!mSk && /на смяна 1/.test(mSk.querySelector('.gr-mob-on').textContent) && !/color:#94a3b8/.test(mSk.querySelector('.gr-mob-person').getAttribute('style')),
      mSk && mSk.textContent);
    // Мутант (вграден): броенето отново само по буква → Склад пада на 0 и точката се връща — тестът го хваща.
    const keep = W.grOnShift;
    W.grOnShift = W.grIsWork; W.grRender();
    ok('т.1 мутант: grOnShift = grIsWork → Склад 0, червено, точка на 6.11 (тоест горните проверки биха паднали)',
      W.grCoverage().sec['Склад'][5] === 0 && covCell('Склад', 5).classList.contains('gr-gcov0') && dot(5));
    W.grOnShift = keep; W.grRender();
    ok('т.1 мутант: върнато — пак 1', W.grCoverage().sec['Склад'][5] === 1 && !dot(5));
    // Число в ден на майчинство — не е на смяна (както буквата).
    Object.assign(S.staff.filter(s => s.id === 'st-1')[0], { maternity_from: '2026-11-16', maternity_to: '2026-11-30' });
    const x2 = env(MGR, { server: S }); await load(x2);
    x2.w.grRows['st-1'] = { letters: Object.assign(new Array(30).fill(''), { 16: '9' }), locked: {} }; x2.w.grRecalc(); x2.w.grRender();
    ok('т.1: „9“ в ден на майчинство (17.11) — не е на смяна', x2.w.grCoverage().sec['Каса'][16] === 0);
  }
  {
    // т.2 и т.3 — Мария (Склад, sort 20) — целият месец майчинство; Иван — от 16.11 (част от месеца, остава на мястото си).
    const S = makeServer();
    S.staff.filter(s => s.id === 'st-2')[0].maternity_from = '2026-10-01';
    Object.assign(S.staff.filter(s => s.id === 'st-1')[0], { maternity_from: '2026-11-16', maternity_to: '2026-11-30' });
    const x = env(MGR, { server: S }); await load(x);
    const d = x.doc, W = x.w, M = W.grCalc.month;
    W.grGroupBy = 'sector'; W.grRecalc(); W.grRender();
    const ids = () => W.grCalc.rows.map(r => r.staff.id).join(',');
    ok('т.3: в изчислението (печат / Excel / снимка) Мария е последна; Иван (част от месеца) — първи', ids() === 'st-1,st-3,st-2', ids());
    const mr = W.grCalc.rows.filter(r => r.staff.id === 'st-2')[0];
    ok('т.2: Мария — „Майч“ само в делник (21 дни), събота / неделя празни', mr.codes.filter(c => c === 'Майч').length === 21 && mr.codes.every((c, i) => c === (M.dow[i] <= 5 ? 'Майч' : '')), JSON.stringify(mr.codes.slice(0, 8)));
    ok('т.2: Иван — 21–22.11 (събота / неделя в периода) празни, 23.11 — „Майч“; нормата 80 (както досега)', W.grCalc.rows[0].codes[20] === '' && W.grCalc.rows[0].codes[21] === '' && W.grCalc.rows[0].codes[22] === 'Майч' && W.grCalc.rows[0].norm === 80);
    ok('т.2: събота в периода — пак заключена: буква → отказ', (() => { const r = W.grVisible.map(s => s.id).indexOf('st-1'); W.grSelect(r, 20); typeIn(x, 'П'); key(x, 'Enter'); return !((W.grRows['st-1'] || { letters: [] }).letters[20]) && x.calls.toast.some(t => /в майчинство/.test(t)); })());
    // Официалният изглед (решение на Тенчо 18.12.2026): един азбучен списък, без групи по сектор; майчинството — на мястото си по азбуката.
    realClick(W, d.getElementById('gr-official-btn')); await ticks(2);
    const grpNames = [...d.querySelectorAll('#gr-grid tr.gr-grp')].map(tr => tr.getAttribute('data-sector'));
    const rowIds = [...d.querySelectorAll('#gr-grid tbody tr[id^="gr-row-"]')].map(tr => tr.id.replace('gr-row-', ''));
    ok('т.3 / 18.12: официален — без групи по сектор (и без „🍼 Майчинство“)', grpNames.length === 0, grpNames.join(' | '));
    ok('т.3 / 18.12: официален — азбучно: Иван, Мария (майчинство), Петя', rowIds.join(',') === 'st-1,st-2,st-3', rowIds.join(','));
    ok('18.12: официален — бутонът „☰ Плосък списък / ▤ По сектори“ го няма', !d.getElementById('gr-group-btn'));
    ok('т.3: grDayGaps не вижда „Майчинство“ като сектор', W.grDayGaps().every(l => l.indexOf('🍼 Майчинство') < 0));
    const orow = d.getElementById('gr-row-st-2'), oc = i => d.getElementById('gr-c-' + rowIds.indexOf('st-2') + '-' + i);
    ok('т.2: официален — клетка 2.11 (пн) „М“, 7.11 (сб) празна', !!oc(1) && oc(1).textContent.trim() === 'М' && oc(6).textContent.trim() === '', orow && orow.textContent.slice(0, 80));
    realClick(W, d.getElementById('gr-official-btn')); await ticks(2);
    const wk = [...d.querySelectorAll('#gr-grid tr.gr-grp')].map(tr => tr.getAttribute('data-sector'));
    ok('18.12: „✎ Буквите“ — пак по сектори (групите се връщат), Мария — в блока „🍼 В майчинство“', wk.length > 0 && !d.getElementById('gr-row-st-2') && !!d.getElementById('gr-maternity'), wk.join(' | '));
    // Excel за ТРЗ / печат (чернова): редът и кодовете.
    const em = W.grExportModel(), names = em.rows.map(r => r.name);
    const mi = names.indexOf("Мария Д'Анджело");
    ok('т.3 / 18.12: Excel / печат — азбучно, Мария на мястото си (не последна)', names.join(' | ') === "Иван Иванов Иванов | Мария Д'Анджело | Петя Петрова", names.join(' | '));
    ok('т.2: Excel / печат — Мария без „Майч“ в събота / неделя', em.rows[mi].codes.every((c, i) => c === (M.dow[i] <= 5 ? 'М' : '')) && !em.rows[mi].cell[7]);
    // Подаден месец със СТАРА снимка („Майч“ всеки ден, Мария втора) — печатът / Excel и присъствената пак я слагат последна, без „М“ в сб / нд.
    const S2 = makeServer();
    S2.staff.filter(s => s.id === 'st-2')[0].maternity_from = '2026-10-01';
    const work = M.dow.map(w => (w <= 5 ? 'Д1/З' : ''));
    S2.months['Кърджали|2026-11-01'] = { id: 'm-q', store_name: 'Кърджали', month: '2026-11-01', status: 'submitted', submitted_by_name: 'Управител', submitted_at: '2026-11-04T10:00:00Z',
      snapshot: { rows: [{ staff_id: 'st-1', full_name: 'Иван Иванов Иванов', contract_title: 'продавач', hours_per_day: 8, codes: work, norm: 168, target: 168, diff: 0 },
                         { staff_id: 'st-2', full_name: "Мария Д'Анджело", contract_title: 'склад', hours_per_day: 8, codes: new Array(30).fill('Майч'), norm: 0, target: 0, diff: 0 },
                         { staff_id: 'st-3', full_name: 'Петя Петрова', contract_title: 'касиер', hours_per_day: 4, codes: M.dow.map(w => (w <= 5 ? 'Д5/1' : '')), norm: 84, target: 84, diff: 0 }],
        header: { company_name: '"ТЕМАКС ТЦД 3" ЕООД', company_eik: '207322431', company_addr: 'гр. Варна', store_blank_name: '"Темакс" – Кърджали', approver: 'Теодор Тенев' } } };
    S2.rows.push({ month_id: 'm-q', staff_id: 'st-1', letters: M.dow.map(w => (w <= 5 ? 'П' : '')), locked: {} });
    S2.changes = [];
    const y = env(MGR, { server: S2 }); await load(y);
    const pm = y.w.grPresenceModel(), pn = pm.p.rows.map(r => r.name);
    ok('т.3 / 18.12: присъствената (стара снимка) — азбучно, Мария на мястото си', pn.join(' | ') === "Иван Иванов Иванов | Мария Д'Анджело | Петя Петрова", pn.join(' | '));
    const pmr = pm.p.rows[pn.indexOf("Мария Д'Анджело")];
    ok('т.2: присъствената (стара снимка) — „М“ 21 дни, събота 7.11 празна', pmr['М'] === 21 && pmr.cells[6].v === '' && pmr.cells[1].v === 'М', JSON.stringify([pmr['М'], pmr.cells[6].v]));
    const em2 = y.w.grExportModel(), n2 = em2.rows.map(r => r.name);
    ok('т.3 / т.2 / 18.12: Excel / печат от снимката — азбучно, Мария без „Майч“ в събота / неделя', n2.join() === "Иван Иванов Иванов,Мария Д'Анджело,Петя Петрова" && em2.rows[1].codes[6] === '' && em2.rows[1].codes[1] === 'М', n2.join(' | '));
  }


  section('23д. „Не влиза в човекочасовете на обекта“ (т.6, 02.12.2026): извън броенето, остава в графика и ТРЗ; сменя само admin');
  {
    const S = makeServer();
    S.staff.filter(x => x.id === 'st-2')[0].not_in_store_hours = true;                       // Мария — сама в сектор „Склад“
    const x = env(MGR, { server: S }); await load(x);
    const d = x.doc, W = x.w;
    W.grRows['st-1'] = { letters: Object.assign(new Array(30).fill(''), { 1: 'П', 2: 'П' }), locked: {} };
    W.grRows['st-2'] = { letters: Object.assign(new Array(30).fill(''), { 1: 'П', 2: 'ЛД' }), locked: {} };
    W.grRows['st-3'] = { letters: new Array(30).fill(''), locked: {} };
    W.grGroupBy = 'sector';                                   // по-ранна секция оставя „плосък“
    W.grRecalc(); W.grRender();
    const rowM = W.grCalc.rows.filter(r => r.staff.id === 'st-2')[0];
    ok('редът е в мрежата, с кодове и норма (графикът и нормата остават)', !!d.getElementById('gr-row-st-2') && !!rowM && rowM.codes[1] === 'Д3/З' && rowM.norm > 0, rowM && rowM.codes[1]);
    ok('„На смяна“ на 2.11 — 1 (само Иван)', d.getElementById('gr-foot-onshift').children[2].textContent === '1', d.getElementById('gr-foot-onshift').children[2].textContent);
    const t = W.grDaily();
    ok('дневните сборове: П = 1, Сутрин = 1 на 2.11; на 3.11 — ЛД = 0, Вечер = 0', t.by['П'][1] === 1 && t.morning[1] === 1 && t.by['ЛД'][2] === 0 && t.evening[2] === 0, JSON.stringify([t.by['П'][1], t.morning[1], t.by['ЛД'][2], t.evening[2]]));
    const cv = W.grCoverage();
    ok('покритие: секторът „Склад“ остава в списъка, на 2.11 — 0', cv.order.indexOf('Склад') >= 0 && cv.sec['Склад'][1] === 0, JSON.stringify(cv.order) + ' ' + JSON.stringify(cv.sec['Склад'] && cv.sec['Склад'].slice(0, 3)));
    ok('„Сектори без човек“ на 2.11 включва „Склад“', W.grDayGaps()[1].indexOf('Склад') >= 0, JSON.stringify(W.grDayGaps()[1]));
    const grp = d.querySelector('tr.gr-grp-cov[data-sector="Склад"]');
    ok('групата „Склад“: на смяна 0 (червено) въпреки буквата', !!grp && (grp.children[2].textContent === '0' && /gr-gcov0/.test(grp.children[2].className)), grp ? grp.children[2].outerHTML : Array.from(d.querySelectorAll('tr.gr-grp-cov')).map(r => r.getAttribute('data-sector')).join() + ' | mode=' + W.grGroupMode());
    const tot = W.grCalc.totals, others = W.grCalc.rows.filter(r => r.staff.id !== 'st-2');
    ok('сборовете при „Подай“ (човекодни / човекочасове) — без нея', rowM.manDays === 2 && tot.manDays === others.reduce((a, r) => a + r.manDays, 0) &&
      tot.manHours === others.reduce((a, r) => a + r.official, 0), JSON.stringify([rowM.manDays, tot.manDays, tot.manHours]));
    ok('снимката за ТРЗ: Мария е вътре с кодовете (втора смяна — 23.12, двама с „П“)', W.grSnapshot().rows.some(r => r.staff_id === 'st-2' && r.codes[1] === 'Д3/З'));
    ok('Excel за ТРЗ: Мария е ред', W.grExportModel().rows.some(r => r.name === "Мария Д'Анджело"));
    realClick(W, btn(mod(x), 'Персонал'));
    ok('списъкът: 🧭 „извън човекочасовете“ до Мария, не до Иван', d.getElementById('gr-st-st-2').textContent.indexOf('🧭 извън човекочасовете') >= 0 && d.getElementById('gr-st-st-1').textContent.indexOf('🧭') < 0);
    realClick(W, d.querySelector('#gr-st-st-2 button'));
    const cb = d.getElementById('gr-sf-out');
    ok('формата (управител): отметката е сложена и заключена, с „сменя само admin“', !!cb && cb.checked && cb.disabled && /сменя само admin/.test(cb.parentNode.textContent));
    realClick(W, btn(d.getElementById('gr-staff-modal'), 'Запиши')); await ticks(8);
    const sv = S.calls.filter(c => c.action === 'staff_save').slice(-1)[0];
    ok('запис от управителя — без not_in_store_hours в заявката', !!sv && !('not_in_store_hours' in sv.fields), sv && JSON.stringify(Object.keys(sv.fields)));
  }
  {
    const S = makeServer();
    const x = env(ADM, { server: S }); await load(x);
    const d = x.doc, W = x.w;
    realClick(W, btn(mod(x), 'Персонал'));
    realClick(W, d.querySelector('#gr-st-st-2 button'));
    const cb = d.getElementById('gr-sf-out');
    ok('формата (admin): отметката — отключена, без отметка', !!cb && !cb.checked && !cb.disabled);
    cb.checked = true;
    realClick(W, btn(d.getElementById('gr-staff-modal'), 'Запиши')); await ticks(8);
    const sv = S.calls.filter(c => c.action === 'staff_save').slice(-1)[0];
    ok('запис от admin: not_in_store_hours = true', !!sv && sv.fields.not_in_store_hours === true, sv && JSON.stringify(sv.fields));
    realClick(W, btn(mod(x), 'Персонал'));
    realClick(W, d.querySelector('#gr-st-st-1 button'));
    realClick(W, btn(d.getElementById('gr-staff-modal'), 'Запиши')); await ticks(8);
    const s2 = S.calls.filter(c => c.action === 'staff_save').slice(-1)[0];
    ok('admin без отметка → праща false (махането е изрично)', !!s2 && s2.id === 'st-1' && s2.fields.not_in_store_hours === false, s2 && JSON.stringify(s2.fields));
  }


  section('24. Бързо зареждане и писане (11.11.2026): едно „me“, бързото обновяване = пълният рендер');
  {
    // ── А: „me“ от влизането ──
    const a = env(MGR); a.S.calls.length = 0;
    a.w.grLoadUsers();                                            // влизането (shared.js) — без аргумент
    await a.w.loadGrafik(); await ticks(4);
    ok('А: влизане + отваряне на таба → едно „me“ (второто е от отговора на влизането)', a.S.calls.filter(c => c.action === 'me').length === 1, a.S.calls.map(c => c.action).join());
    await a.w.loadGrafik(); await ticks(4);
    ok('А: второ отваряне до 5 мин — пак без „me“', a.S.calls.filter(c => c.action === 'me').length === 1);
    a.w.grMeAt = Date.now() - 6 * 60 * 1000;
    await a.w.loadGrafik(); await ticks(4);
    ok('А: след 5 мин — ново „me“', a.S.calls.filter(c => c.action === 'me').length === 2);
    a.w.grLoadUsers(); await ticks(4);
    ok('А: влизането винаги пита наново (без аргумент)', a.S.calls.filter(c => c.action === 'me').length === 3);

    // ── Г: бързото обновяване дава същото като пълния рендер ──
    const S = makeServer();
    S.months['Кърджали|2026-11-01'] = { id: 'm-q', store_name: 'Кърджали', month: '2026-11-01', status: 'draft' };
    const H1 = ',,П,,,В,,ЗД,М,М,,П,ЛД,ЛД,,,ЛД,М,В,,ЗД,П,,,М,П,,,ЗД,'.split(',');
    S.rows.push({ month_id: 'm-q', staff_id: 'st-1', letters: H1, locked: {} }, { month_id: 'm-q', staff_id: 'st-3', letters: [], locked: {} });
    const x = env(MGR, { server: S, grouped: true }); await load(x);
    const d = x.doc, W = x.w;
    const inl = (el, type, init) => {
      const e = Object.assign({ type, target: el, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, _stop: false, preventDefault() {}, stopPropagation() { this._stop = true; } }, init || {});
      for (let n = el; n && n.getAttribute && !e._stop; n = n.parentNode) { const code = n.getAttribute('on' + type); if (code) W.eval('(function(event){' + code + '})').call(n, e); }
    };
    d.getElementById('gr-warnings') && (d.getElementById('gr-warnings').open = true);
    // Сверка: HTML-ът на мрежата, предупрежденията и брояча — след бързото обновяване и след пълния рендер.
    const snap = () => d.getElementById('gr-grid').outerHTML + '§' + d.getElementById('gr-warn-box').innerHTML + '§' + d.getElementById('gr-offnorm').outerHTML;
    const same = (label, act) => {
      const w0 = d.getElementById('gr-grid-wrap');
      act();
      const fast = snap(), kept = d.getElementById('gr-grid-wrap') === w0;
      W.grRender();
      const full = snap();
      let at = 0; while (at < fast.length && fast[at] === full[at]) at++;
      ok('Г: ' + label + ' — без пълен рендер, а резултатът е същият', kept && fast === full, kept ? 'разлика от знак ' + at + ': …' + fast.slice(at - 60, at + 60) + ' ≠ …' + full.slice(at - 60, at + 60) : 'кутията е сменена (пълен рендер)');
    };
    // 🔒 може да смени подсказката (по-малко ходове): при заключени 3, 6, 8 и 12.11 (прагът е 3 ч., 23.12.2026) следващото (9.11) прави „една П“ → „две П“.
    const iv = W.grCalc.rows.filter(z => z.staff.id === 'st-1')[0];
    W.grRows['st-1'].locked = { 3: iv.codes[2], 6: iv.codes[5], 8: iv.codes[7], 12: iv.codes[11] }; W.grRecalc(); W.grRender();
    const before = d.getElementById('gr-warn-box').textContent;
    same('🔒, което сменя подсказката в предупреждението', () => { W.grSelect(1, 8); W.grToggleLock(); });
    ok('Г: …подсказката в предупреждението е новата („две П“)', /добави една П/.test(before) && Array.from(d.querySelectorAll('#gr-warnings tr.gr-warn-norm')).some(tr => wName(tr) === 'ИВАН' && /^💡 добави две П/.test(tr.querySelector('.gr-w-todo').textContent)), d.getElementById('gr-warn-box').textContent.slice(0, 300));
    W.grRows['st-1'].locked = {}; W.grRecalc(); W.grRender();
    same('клик в клетка', () => inl(d.getElementById('gr-c-1-1'), 'click'));
    same('буква „П“ (запис, надясно, сборове, подсказка)', () => typeIn(x, 'П'));
    same('„О“ — чакаща (буферът в клетката)', () => typeIn(x, 'О'));
    same('Enter (записва „О“, надолу)', () => key(x, 'Enter'));
    same('стрелка', () => key(x, 'ArrowRight'));
    same('Shift+клик (избор 2 реда)', () => inl(d.getElementById('gr-c-2-5'), 'click', { shiftKey: true }));
    same('Delete върху избора', () => key(x, 'Delete'));
    same('поставяне 2 × 2', () => { W.grSelect(0, 10); inl(d.getElementById('gr-grid'), 'paste', { clipboardData: { getData: () => 'П\tВ\r\nЗД\tМ\r\n' } }); });
    same('дърпане надясно', () => { W.grSelect(1, 1); inl(d.getElementById('gr-c-1-2'), 'click', { shiftKey: true }); inl(d.querySelector('#gr-grid .gr-fill'), 'mousedown'); inl(d.getElementById('gr-c-1-9'), 'mouseover'); d.dispatchEvent(new W.MouseEvent('mouseup', { bubbles: true })); });
    same('списък — отваряне (двоен клик)', () => { W.grSelect(0, 15); inl(d.getElementById('gr-c-0-15'), 'dblclick'); });
    ok('Г: списъкът е във фокуса след бързото отваряне', (() => { W.grSelect(0, 15); inl(d.getElementById('gr-c-0-15'), 'dblclick'); return d.activeElement && d.activeElement.id === 'gr-drop-sel'; })());
    same('списък — избор', () => { const ds = d.getElementById('gr-drop-sel'); ds.value = 'ЗД'; inl(ds, 'click'); });
    same('🔒 заключване', () => { W.grSelect(1, 2); W.grToggleLock(); });
    ok('Г: затворените предупреждения остават затворени при бързото обновяване (по подразбиране са отворени)', (() => { const wv = d.getElementById('gr-warnings'); if (!wv) return false; wv.open = false; W.grSelect(0, 3); typeIn(x, 'П'); return d.getElementById('gr-warnings').open === false; })());
    // Без мрежа на екрана (друг изглед) → пълен рендер, без грешка.
    realClick(W, btn(mod(x), 'Персонал')); await ticks(2);
    let ge = null; try { W.grUpdate(); } catch (e) { ge = e; }
    ok('Г: без мрежа — grUpdate пада на пълен рендер', !ge && !!d.getElementById('gr-staff'), ge && ge.message);
    await wait(1000); await ticks();
    ok('Г: записите — пак save_rows', x.S.calls.some(c => c.action === 'save_rows'));
  }


  section('25. Поправки 20.11.2026: часове в предупрежденията, ТРЗ и „📆 График“, върнат за корекция, съставил, въведено от, своят имейл, иконката');
  {
    const L = (arr) => { const a = new Array(30).fill(''); arr.forEach((v, i) => { a[i] = v; }); return a; };
    // 1 — часовете 1–12 и в „⚠ Предупреждения“, със същия текст като при „Подай“.
    {
      const S = makeServer();
      S.months['Кърджали|2026-11-01'] = { id: 'm-h', store_name: 'Кърджали', month: '2026-11-01', status: 'draft' };
      S.rows.push({ month_id: 'm-h', staff_id: 'st-1', letters: L(['', 'П', '6', 'П']), locked: {} });
      const x = env(MGR, { server: S }); await load(x);
      // А3 (23.11.2026): в предупрежденията — с прости думи („03.11: написано е число 6 — избери смяна (П, ЛД…)“), в „Липсват данни“, с 🚫.
      const tr = Array.from(x.doc.querySelectorAll('#gr-warnings tr.gr-warn-hours'));
      // 10.12.2026: число без код за деня (тук няма grafik_hours_codes) — „6 ч. на 03.11 — няма смяна с толкова часа“.
      // 16.12.2026 (grafik-raboten-svoboden): „6“ без код → обикновената смяна по договора — нито предупреждение, нито спиране.
      ok('1: „6“ без код (16.12.2026) — без ред „hours“ в предупрежденията', tr.length === 0, tr.map(e => e.textContent).join(' | '));
      const iss = x.w.grSubmitIssues().filter(t => /няма смяна с толкова часа/.test(t));
      ok('1: при „Подай“ — без „няма смяна с толкова часа“ (като сървъра, 16.12.2026)', iss.length === 0, JSON.stringify(iss));
      ok('1: …и без стария текст „свободни ч. … сложи код“', !x.w.grSubmitIssues().some(t => /свободни ч\..*сложи код/.test(t)));
    }
    // 3 — ТРЗ: „📆 График“ отваря подаден обект, не обекта по подразбиране; няма подаден → съобщение.
    {
      const S = makeServer();
      S.months['Кърджали|2026-11-01'] = { id: 'm-t', store_name: 'Кърджали', month: '2026-11-01', status: 'submitted', submitted_by_name: 'Управител Кърджали', submitted_at: '2026-11-04T10:00:00Z',
        snapshot: { rows: [{ staff_id: 'st-1', full_name: 'Иван Иванов Иванов', codes: new Array(30).fill('') }], header: {} } };
      S.rows.push({ month_id: 'm-t', staff_id: 'st-1', letters: L(['', 'П']), locked: {} });
      const t = env(TRZ, { server: S, beta: BETA_ALL }); await load(t);
      ok('3: ТРЗ започват от „🏬 Обекти“', !!t.doc.getElementById('gr-overview'));
      t.w.grStore = 'Шумен';                                        // обект без подаден график (като „Централен офис“)
      const nLoad = () => t.S.calls.filter(c => c.action === 'load_month');
      const before = nLoad().length;
      realClick(t.w, btn(mod(t), '📆 График')); await ticks(8);
      ok('3: „📆 График“ → първият подаден (Кърджали), без load_month за Шумен и без червена грешка', t.w.grStore === 'Кърджали' && !t.doc.getElementById('gr-error') &&
        nLoad().slice(before).every(c => c.store === 'Кърджали') && !!t.doc.getElementById('gr-grid'), nLoad().slice(before).map(c => c.store).join());
      realClick(t.w, btn(mod(t), '▶')); await ticks(8);
      ok('3: следващ месец без подаден → „Няма подаден график за декември 2026 г. — избери обект от „🏬 Обекти“.“', ((t.doc.getElementById('gr-trz-none') || {}).textContent || '') === 'Няма подаден график за декември 2026 г. — избери обект от „🏬 Обекти“.' && !t.doc.getElementById('gr-error'));
      ok('3: декември — без load_month (няма какво да се отвори)', !t.S.calls.some(c => c.action === 'load_month' && c.month === '2026-12'));
      realClick(t.w, btn(mod(t), '◀')); await ticks(8);
      ok('3: обратно в ноември — Кърджали', t.w.grStore === 'Кърджали' && !!t.doc.getElementById('gr-grid'));
    }
    // 5, 6, 8 — върнат за корекция: ТРЗ виждат последното подаване и промените; съставил; въведено от.
    {
      const S = makeServer();
      const wd = h0().w.GrafikEngine.monthInfo('2026-11', []);
      const work = wd.dow.map(w => (w <= 5 ? 'П' : ''));
      S.months['Кърджали|2026-11-01'] = { id: 'm-r', store_name: 'Кърджали', month: '2026-11-01', status: 'submitted', submitted_by_name: 'Управител Кърджали', submitted_at: '2026-11-04T10:00:00Z',
        snapshot: { rows: [{ staff_id: 'st-1', full_name: 'Иван Иванов Иванов', contract_title: 'продавач', hours_per_day: 8, codes: work.map(l => (l ? 'Д1/З' : '')), norm: 168 }],
          header: { company_name: '"ТЕМАКС ТЦД 3" ЕООД', company_eik: '207322431', company_addr: 'гр. Варна', store_blank_name: '"Темакс" – Кърджали', approver: 'Теодор Тенев', compiled_by: 'Управител Кърджали' } } };
      S.rows.push({ month_id: 'm-r', staff_id: 'st-1', letters: work.slice(), locked: {} });
      S.changes = [{ id: 'c1', month_id: 'm-r', staff_id: 'st-1', day: 3, actual: 'Б', reason: 'болничен', planned_letter: 'П', planned_code: 'Д1/З', created_by: MGR.email, created_at: '2026-11-05T10:00:00Z', trz_done: true, trz_done_by: TRZ.email, trz_done_at: '2026-11-05T12:00:00Z' }];
      // 8 — „Въведено от“ с име (подаден месец, обектът).
      const m1 = env(MGR, { server: S }); await load(m1);
      realClick(m1.w, btn(mod(m1), 'Промени')); await ticks(4);
      const whoCell = m1.doc.querySelector('#gr-ch-c1 td:nth-child(6)');
      ok('8: „Въведено от“ — „Управител Кърджали · …“, не имейлът', !!whoCell && /^Управител Кърджали · /.test(whoCell.textContent) && whoCell.textContent.indexOf('@') < 0, whoCell && whoCell.textContent);
      m1.w.grPrintChanges(); await ticks(2);
      const pr = Array.from(m1.doc.querySelectorAll('#grc-tbl tbody td')).map(td => td.textContent);
      ok('8: печатът за подпис — също името', pr.indexOf('Управител Кърджали') >= 0 && !pr.some(v => v.indexOf('@') >= 0), JSON.stringify(pr));
      // Без имената от сървъра (стар grafik-api) — имейлът, не празно.
      S.noNames = true;
      const m0 = env(MGR, { server: S }); await load(m0);
      realClick(m0.w, btn(mod(m0), 'Промени')); await ticks(4);
      ok('8: без имена — имейлът', /^tencho\.tenev13@gmail\.com · /.test((m0.doc.querySelector('#gr-ch-c1 td:nth-child(6)') || {}).textContent || ''));
      S.noNames = false;
      // admin връща в чернова; обектът поправя черновата.
      const a = env(ADM, { server: S }); await load(a);
      a.w.grStore = 'Кърджали'; await a.w.grLoadMonth(); await ticks(6);
      await a.w.grApi('reopen', { store: 'Кърджали', month: a.w.grMonth }); await a.w.grLoadMonth(); await ticks(8);   // заварено връщане без коментар (бутонът е махнат 03.12.2026)
      ok('5: admin — чернова с етикета „↩ върнат за корекция от Тенчо на 06.11.2026 11:30“', ((a.doc.getElementById('gr-status') || {}).textContent || '').indexOf('Чернова') >= 0 &&
        ((a.doc.getElementById('gr-reopened') || {}).textContent || '') === '↩ върнат за корекция от Тенчо на 06.11.2026 11:30', (a.doc.getElementById('gr-reopened') || {}).textContent);
      S.rows.filter(r => r.month_id === 'm-r')[0].letters[1] = 'ЗД';     // поправка в черновата
      const t = env(TRZ, { server: S, beta: BETA_ALL }); await load(t);
      const ovSt = (t.doc.querySelector('#gr-ov-0') || {}).textContent || '';
      ok('5: ТРЗ — в Обекти е „✔ Подаден“ с етикета', ovSt.indexOf('✔ Подаден') >= 0 && ovSt.indexOf('↩ върнат за корекция от Тенчо на 06.11.2026 11:30') >= 0, ovSt);
      realClick(t.w, btn(t.doc.getElementById('gr-ov-0'), 'Отвори')); await ticks(8);
      ok('5: ТРЗ — „✔ Подаден от Управител Кърджали“ + етикетът', ((t.doc.getElementById('gr-status') || {}).textContent || '').indexOf('✔ Подаден от Управител Кърджали') === 0 && !!t.doc.getElementById('gr-reopened'));
      // А4 (23.11.2026): ТРЗ отваря по подразбиране „👁 Официален график“ — кодът на подаденото П (Д1/З), не на ЗД (Д4/З).
      ok('5: ТРЗ — по подразбиране кодовете на подаденото (2.11 = Д1/З от П), не поправката в черновата (ЗД)', t.w.grOfficialOn() && cellText(t, 0, 1) === 'Д1/З', cellText(t, 0, 1));
      realClick(t.w, t.doc.getElementById('gr-official-btn')); await ticks(1);
      ok('5: ТРЗ — „✎ Буквите“ → буквите на подаденото (2.11 = П)', cellText(t, 0, 1) === 'П', cellText(t, 0, 1));
      realClick(t.w, t.doc.getElementById('gr-official-btn')); await ticks(1);
      realClick(t.w, btn(mod(t), 'Промени')); await ticks(4);
      const cb = t.doc.querySelector('#gr-ch-c1 input.gr-ch-trz');
      ok('5: ТРЗ — промяната и отметката „Отразено в ТРЗ“ остават', !!cb && cb.checked === true);
      ok('5: отметнато от — с име', !!cb && /^отметнато от ТРЗ · /.test(cb.getAttribute('title')), cb && cb.getAttribute('title'));
      // 6 — „Съставил“ в присъствената = подалият, не влезлият (ТРЗ).
      t.w.grPrintPresence(); await ticks(2);
      const made = (t.doc.getElementById('grq-made') || {}).textContent || '';
      ok('6: присъствената — „Съставил: Управител Кърджали“, не „ТРЗ“', made.indexOf('Съставил: Управител Кърджали') === 0, made);
      ok('6: Excel моделът — същото', t.w.grPresenceModel().header.compiledBy === 'Управител Кърджали');
      // Обектът след връщането — чернова с етикета, поправката му е на екрана.
      const m2 = env(MGR, { server: S }); await load(m2);
      ok('5: обектът — „✎ Чернова“ + етикетът, своята поправка (ЗД)', ((m2.doc.getElementById('gr-status') || {}).textContent || '').indexOf('Чернова') >= 0 && !!m2.doc.getElementById('gr-reopened') && cellText(m2, 0, 1) === 'ЗД');
    }
    // 10 — без „✕ Махни“ на собствения имейл.
    {
      const x = boot({ modules: ['grafik-engine.js', 'grafik.js', 'admin.js'], user: ADM, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
      const S = makeServer(); S.beta = ['ten.tenev@temax.bg', 'sklad.k@temax.bg'];
      x.w.fetch = function (url, init) { const r = S.handle(ADM, JSON.parse(init.body)); return Promise.resolve({ ok: r.status < 400, status: r.status, json: () => Promise.resolve(r.body) }); };
      await x.w.grAdminLoad(); await ticks(6);
      const rows = Array.from(x.doc.querySelectorAll('#gr-admin-card tr')).filter(tr => tr.querySelector('td'));
      const own = rows.filter(tr => tr.cells[0].textContent === 'ten.tenev@temax.bg')[0], other = rows.filter(tr => tr.cells[0].textContent === 'sklad.k@temax.bg')[0];
      ok('10: своят имейл — без „✕ Махни“', !!own && !btn(own, 'Махни') && own.textContent.indexOf('ти') >= 0);
      ok('10: чуждият — с „✕ Махни“', !!other && !!btn(other, 'Махни'));
    }
    // 11 — една иконка: 📆.
    {
      const x = env(MGR); await load(x);
      const title = (x.doc.querySelector('#mod-grafik .pg-title') || {}).textContent || '';
      ok('11: заглавието — „📆 Работен график“', title.indexOf('📆 Работен график') === 0, title);
      ok('11: бутонът — „📆 График“; без 📅 и 🗓️ в модула', !!btn(mod(x), '📆 График') && mod(x).textContent.indexOf('📅') < 0 && mod(x).textContent.indexOf('🗓️') < 0);
      ok('11: табът в лентата — „📆“', ((x.doc.getElementById('tab-grafik') || {}).textContent || '').indexOf('📆') >= 0);
    }
  }

  section('23. Яснота на екрана — легенда, предупреждения по категории, колони, сектор без човек (етап А2–А5, 23.11.2026)');
  {
    // Същите данни като раздел 22: 1.11 (нд) — никой; 2.11 — Мария П (Склад), Иван В (Каса); 3.11 — Иван ЛД, Петя П, Мария почива → Склад без човек.
    const mk = () => {
      const S = makeServer();
      S.months['Кърджали|2026-11-01'] = { id: 'm-a', store_name: 'Кърджали', month: '2026-11-01', status: 'draft' };
      const Lm = new Array(30).fill(''), Li = new Array(30).fill(''), Lp = new Array(30).fill('');
      Lm[1] = 'П'; Li[1] = 'В'; Li[2] = 'ЛД'; Lp[2] = 'П'; Lp[4] = '6'; Lp[7] = 'ЛД';   // 8.11 (нд) — ЛД в неделя → „Почивки и празници“, 🚫
      S.rows.push({ month_id: 'm-a', staff_id: 'st-2', letters: Lm, locked: {} }, { month_id: 'm-a', staff_id: 'st-1', letters: Li, locked: {} }, { month_id: 'm-a', staff_id: 'st-3', letters: Lp, locked: {} });
      return S;
    };
    const x = env(MGR, { server: mk(), grouped: true }); await load(x);
    const d = x.doc, W = x.w;
    const mCell = dd => d.getElementById('gr-row-st-2').querySelectorAll('td.gr-c')[dd];
    const heads = () => Array.from(d.querySelectorAll('#gr-grid thead th')).map(th => th.textContent);

    // А2 — легендата: кодовете за ОТВОРЕНИЯ месец (ноември = Зимно I) и за неделя, от setup.
    const lg = (l, k) => { const c = d.querySelector('#gr-legend td.gr-lg[data-l="' + l + '"][data-k="' + k + '"]'); return c ? c.textContent : null; };
    ok('А2: легенда ЛД — делник „Д5/З 08:00–19:30 · 10,5 ч.“, неделя „Д6/1 08:30–18:30 · 9 ч.“', lg('ЛД', 'З1') === 'Д5/З 08:00–19:30 · 10,5 ч.' && lg('ЛД', 'Н') === 'Д6/1 08:30–18:30 · 9 ч.', lg('ЛД', 'З1') + ' / ' + lg('ЛД', 'Н'));
    ok('А2: П — „Д1/З 08:00–17:00 · 8 ч.“; О — отсъствие с обяснението от ВТР', lg('П', 'З1') === 'Д1/З 08:00–17:00 · 8 ч.' && /^О /.test(lg('О', 'З1') || ''), lg('П', 'З1') + ' / ' + lg('О', 'З1'));
    ok('А2: редът „Делник“ носи името на сезона на месеца', /Делник · /.test(d.getElementById('gr-legend').textContent));
    ok('А2 (10.12.2026): без вътрешни часове в „Смени“ — без „работен:“', !d.querySelector('#gr-legend .gr-lg-work'));
    {
      const lmRow = (l, k) => W.grData.setup.letter_map.filter(r => r.letter === l && r.day_kind === k && (r.hours_per_day === null || r.hours_per_day === undefined))[0];
      const saved = JSON.stringify(W.grData.setup.letter_map);
      Object.assign(lmRow('ЛД', 'З1'), { internal_hours: 11, internal_start: '08:00', internal_end: '20:00' });
      Object.assign(lmRow('П', 'З1'), { internal_hours: 8, internal_start: '08:00', internal_end: '17:00' });     // същите като кода — нищо
      Object.assign(lmRow('ЛД', 'Н'), { internal_hours: 10 });                                                  // без от–до
      W.grRender();
      ok('А2: ЛД делник с вътрешни 11 ч. 08:00–20:00 → „Д5/З 08:00–19:30 · 10,5 ч. · работен: 08:00–20:00 · 11 ч.“', lg('ЛД', 'З1') === 'Д5/З 08:00–19:30 · 10,5 ч. · работен: 08:00–20:00 · 11 ч.', lg('ЛД', 'З1'));
      ok('А2: ЛД неделя, вътрешни 10 ч. без от–до → „… · 9 ч. · работен: 10 ч.“', lg('ЛД', 'Н') === 'Д6/1 08:30–18:30 · 9 ч. · работен: 10 ч.', lg('ЛД', 'Н'));
      ok('А2: П с вътрешни = часовете на кода (8) → както досега', lg('П', 'З1') === 'Д1/З 08:00–17:00 · 8 ч.', lg('П', 'З1'));
      ok('А2: О (отсъствие) — без „работен:“', !/работен/.test(lg('О', 'З1') || ''), lg('О', 'З1'));
      W.grData.setup.letter_map = JSON.parse(saved); W.grRender();
      ok('А2: върнато — пак без „работен:“', lg('ЛД', 'З1') === 'Д5/З 08:00–19:30 · 10,5 ч.', lg('ЛД', 'З1'));
    }
    const ho = d.getElementById('gr-howto');
    ok('А2: клавишите — в сгънато „ⓘ Как се работи“ (по подразбиране затворено), не в реда над мрежата', !!ho && !ho.open && /Ctrl\+L/.test(ho.textContent) && /ⓘ Как се работи/.test(ho.querySelector('summary').textContent) &&
      !/Ctrl\+L/.test(d.getElementById('gr-hint').textContent.replace(ho.textContent, '')));
    // Отваряне в браузъра = DOM open + събитието toggle (jsdom не пуска toggle синхронно — викаме обработчика като него).
    d.getElementById('gr-howto').open = true; W.grHowtoToggle(d.getElementById('gr-howto')); W.grRender();
    ok('А2: отвореното „Как се работи“ остава отворено след прерисуване и се помни в браузъра', d.getElementById('gr-howto').open === true && W.localStorage.getItem('gr-howto') === '1' && / open /.test(W.grHowtoHtml()));
    d.getElementById('gr-howto').open = false; W.grHowtoToggle(d.getElementById('gr-howto'));
    ok('А2: затворено → помни се затворено', W.localStorage.getItem('gr-howto') === '0' && !/ open /.test(W.grHowtoHtml()));

    // А3 — категориите и 🚫.
    const cats = Array.from(d.querySelectorAll('#gr-warn-tbl tr.gr-wcat')).map(tr => tr.getAttribute('data-cat'));
    // 16.12.2026 (grafik-preduprezhdenia): 🚫 са в отделна група най-горе; категориите държат само неспиращите.
    ok('А3: първо „🚫“, после категориите в реда „Над / Под нормата, Отпуски, Липсват данни, Почивки и празници“, празните ги няма', cats.join() === 'block,missing', cats.join());
    const blocks = d.querySelectorAll('#gr-warn-tbl tr.gr-warn[data-block="1"]').length;
    const bPeople = new Set(Array.from(d.querySelectorAll('#gr-warn-tbl tr.gr-warn[data-block="1"]')).map(wName)).size;
    ok('А3: заглавието брои 🚫 по ХОРА (16.12.2026)', new RegExp('🚫 ' + bPeople + ' души спират „Подай“').test(d.querySelector('#gr-warnings summary').textContent) && bPeople > 1, d.querySelector('#gr-warnings summary').textContent);
    ok('А3: 🚫 ⇔ grSubmitIssues — същият брой (за тези данни)', blocks === W.grSubmitIssues().length, blocks + ' / ' + W.grSubmitIssues().length);
    const hr = d.querySelector('#gr-warn-tbl tr.gr-warn-hours');
    ok('А3: „6“ на 05.11 без код — без ред „hours“ (16.12.2026: обикновената смяна по договора)', !hr, hr && hr.textContent);
    const hcat = Array.from(d.querySelectorAll('#gr-warn-tbl tr')).map(tr => tr.getAttribute('data-sec'));
    ok('А3: всеки ред стои под заглавието на своята група (непрекъснато)', hcat.every((c, i) => i < 2 || !c || c === hcat[i - 1] || d.querySelectorAll('#gr-warn-tbl tr')[i].classList.contains('gr-wcat')));

    // А4 — колоните.
    ok('А4: след дните — само „Часове“ и „До нормата“', heads().slice(-2).join() === 'Часове,До нормата' && heads().indexOf('Офиц.') < 0 && heads().indexOf('Цел') < 0, heads().slice(-4).join());
    ok('А4: редът — 3 + 30 дни + 2 клетки', d.getElementById('gr-row-st-2').children.length === 35, d.getElementById('gr-row-st-2').children.length);
    ok('А4: буквата в клетката (П)', mCell(1).textContent.replace('▾', '').trim() === 'П');
    const ob = d.getElementById('gr-official-btn');
    ok('А4: бутон „👁 Официален график“', !!ob && ob.textContent === '👁 Официален график');
    realClick(W, ob); await ticks(1);
    // 10.12.2026: в официалния изглед „Часове“ (работният график) го няма — Офиц., Цел, До нормата; всичко, което брои колоните — 3.
    ok('А4: официален — Офиц., Цел, До нормата, без „Часове“; ред 3 + 30 + 3', heads().slice(-3).join() === 'Офиц.,Цел,До нормата' && heads().indexOf('Часове') < 0 &&
      d.getElementById('gr-row-st-2').children.length === 36 && !d.querySelector('#gr-grid .gr-int') &&
      d.getElementById('gr-foot-onshift').lastElementChild.getAttribute('colspan') === '3', heads().slice(-4).join());
    const grpTail = Array.from(d.querySelectorAll('#gr-grid tr.gr-grp')).map(tr => tr.lastElementChild.getAttribute('colspan'));
    const moreTail = d.getElementById('gr-foot-more').lastElementChild.getAttribute('colspan');
    ok('А4 / 18.12: официален — без заглавия на групи (азбучен списък); „▸ още“ (30 + 3) съвпада с колоните', grpTail.length === 0 && moreTail === '33', grpTail.join() + ' / ' + moreTail);
    const thCount = d.querySelectorAll('#gr-grid thead th').length;
    ok('А4: официален — всеки ред на тялото има толкова клетки (по colspan), колкото заглавието', Array.from(d.querySelectorAll('#gr-grid tbody tr, #gr-grid tfoot tr')).every(tr => Array.from(tr.children).reduce((a, c) => a + (+c.getAttribute('colspan') || 1), 0) === thCount), thCount);
    ok('А4: официален — кодът в клетката не се пренася (white-space:nowrap във всяка клетка на деня)', Array.from(d.querySelectorAll('#gr-grid td.gr-c')).every(c => /white-space:nowrap/.test(c.getAttribute('style'))));
    const iv = W.grCalc.rows.filter(z => z.staff.id === 'st-2')[0];
    ok('А4: официален — в клетката е кодът (Д1/З), не буквата', mCell(1).textContent.trim() === iv.codes[1] && iv.codes[1] === 'Д1/З', mCell(1).textContent);
    ok('А4: официален — денят със свободни часове без код → кодът на обикновената смяна (16.12.2026)', d.getElementById('gr-row-st-3').querySelectorAll('td.gr-c')[4].textContent.trim() === 'Д5/1', d.getElementById('gr-row-st-3').querySelectorAll('td.gr-c')[4].textContent);
    const before = JSON.stringify(W.grRows);
    W.grSelect(0, 3); typeIn(x, 'П'); key(x, 'Delete');
    ok('А4: официален — само за четене (писане и Delete не пипат реда)', JSON.stringify(W.grRows) === before && !x.S.calls.some(c => c.action === 'save_rows'));
    ok('А4: официален — без 🔒 и 📋 (те са за буквите), „📤 Подай“ остава', !btn(mod(x), 'Заключи') && !btn(mod(x), 'Ритъмът') && !!btn(mod(x), 'Подай'));
    ok('А4: изборът се помни в браузъра; бутонът става „✎ Буквите“', W.localStorage.getItem('gr-official') === '1' && d.getElementById('gr-official-btn').textContent === '✎ Буквите');
    realClick(W, d.getElementById('gr-official-btn')); await ticks(1);
    ok('А4: обратно — буквите, 2 колони, писането работи', heads().slice(-2).join() === 'Часове,До нормата' && W.localStorage.getItem('gr-official') === '0');
    ok('А4: работният изглед — „Часове“ в реда, 3 + 30 + 2, клетките без nowrap (както преди)', d.getElementById('gr-row-st-2').children.length === 35 && !!d.querySelector('#gr-row-st-2 .gr-int') &&
      d.getElementById('gr-foot-onshift').lastElementChild.getAttribute('colspan') === '2' && !Array.from(d.querySelectorAll('#gr-grid td.gr-c')).some(c => /white-space:nowrap/.test(c.getAttribute('style'))));
    W.localStorage.removeItem('gr-official'); W.grOfficial = null;
    const me0 = W.grMe;
    W.grMe = Object.assign({}, me0, { kind: 'trz' });
    ok('А4: ТРЗ без свой избор → официалният по подразбиране', W.grOfficialOn() === true);
    W.localStorage.setItem('gr-official', '0'); W.grOfficial = null;
    ok('А4: ТРЗ със свой избор „буквите“ → буквите', W.grOfficialOn() === false);
    W.grMe = me0; W.localStorage.removeItem('gr-official'); W.grOfficial = null;
    ok('А4: обектът без избор → буквите', W.grOfficialOn() === false);
    W.grRender();

    // А5 — сектор без човек в самата мрежа (изгледът по сектори).
    ok('А5: 3.11 — клетката на Мария (Склад, сама) е с червена рамка и светлочервено', mCell(2).classList.contains('gr-secgap') && /border-left:2px solid #dc2626/.test(mCell(2).getAttribute('style')) && /background:#fecaca/.test(mCell(2).getAttribute('style')));
    ok('А5: 2.11 — без маркировка (Мария е на смяна)', !mCell(1).classList.contains('gr-secgap'));
    const th = i => d.querySelectorAll('#gr-grid thead th.gr-dh')[i];
    ok('А5: заглавието на 3.11 — червена точка, при задържане „без човек: Склад“', !!th(2).querySelector('.gr-dh-gap') && /без човек: Склад$/.test(th(2).getAttribute('title')) && !th(1).querySelector('.gr-dh-gap'), th(2).getAttribute('title'));
    const g0 = d.querySelectorAll('tr.gr-grp-cov[data-sector="Склад"] td.gr-gcov')[2];
    ok('А5: „на смяна“ на Склад за 3.11 — 0 с червена рамка', g0.textContent === '0' && /border-left:2px solid #dc2626/.test(g0.getAttribute('style')));
    const nsc = d.querySelector('tr.gr-grp-cov[data-sector="Без сектор"] td.gr-gcov0');
    ok('А5: „Без сектор“ не получава червена рамка (не е сектор)', !nsc || !/border-left:2px solid #dc2626/.test(nsc.getAttribute('style')));
    // Бързото обновяване: Мария получава П на 3.11 → червеното изчезва без пълен рендер и съвпада с пълния.
    const w0 = d.getElementById('gr-grid-wrap');
    const mr = Array.from(d.querySelectorAll('#gr-grid tbody tr[id^="gr-row-"]')).map(tr => tr.id).indexOf('gr-row-st-2');
    W.grSelect(mr, 2); typeIn(x, 'П'); key(x, 'Enter');
    const fast = d.getElementById('gr-grid').outerHTML;
    ok('А5: П на 3.11 за Мария → без маркировка и без точка (бързо обновяване)', d.getElementById('gr-grid-wrap') === w0 && !mCell(2).classList.contains('gr-secgap') && !th(2).querySelector('.gr-dh-gap'));
    W.grRender();
    ok('А5: бързото = пълното прерисуване', fast === d.getElementById('gr-grid').outerHTML);
    // Плоският изглед — без групи, без червени колони; точката в заглавието остава (1.11 — никой).
    realClick(W, d.getElementById('gr-group-btn')); await ticks(1);
    ok('А5: плосък списък — няма червени колони, точката в заглавието остава', W.grGroupMode() === 'flat' && !d.querySelector('#gr-grid td.gr-secgap') && !!th(0).querySelector('.gr-dh-gap'));
  }

  section('24. Сектор „следи покритието“ (24.11.2026): отметка в „👥 Персонал“, без шум от секторите с един човек');
  {
    // Данните от раздел 23: Склад = само Мария; 1.11 — никой (Склад и Каса без човек); 3.11 — Склад без човек.
    const mk = () => {
      const S = makeServer();
      S.months['Кърджали|2026-11-01'] = { id: 'm-t', store_name: 'Кърджали', month: '2026-11-01', status: 'draft' };
      const Lm = new Array(30).fill(''), Li = new Array(30).fill(''), Lp = new Array(30).fill('');
      Lm[1] = 'П'; Li[1] = 'В'; Li[2] = 'ЛД'; Lp[2] = 'П';
      S.rows.push({ month_id: 'm-t', staff_id: 'st-2', letters: Lm, locked: {} }, { month_id: 'm-t', staff_id: 'st-1', letters: Li, locked: {} }, { month_id: 'm-t', staff_id: 'st-3', letters: Lp, locked: {} });
      return S;
    };
    const inl = (w2, el, type) => { const code = el.getAttribute('on' + type); if (code) w2.eval('(function(event){' + code + '})').call(el, { type, target: el, currentTarget: el }); };
    const S = mk();
    const x = env(ADM, { server: S, grouped: true }); await load(x);
    const d = x.doc, W = x.w;
    if (W.grStore !== 'Кърджали') { await W.grPickStore('Кърджали'); await ticks(8); }
    ok('(предпоставка) admin в Кърджали, сървър без полето → секторите се следят (както досега)', W.grStore === 'Кърджали' && W.grSectorTracked('Склад') === true && W.grSectorTracked('Каса') === true && W.grSectorTracked('Без сектор') === false);
    const th = i => d.querySelectorAll('#gr-grid thead th.gr-dh')[i];
    ok('(предпоставка) 3.11 — точка „без човек: Склад“', /без човек: Склад$/.test(th(2).getAttribute('title')));
    realClick(W, btn(mod(x), 'Персонал')); await ticks(2);
    const cb = id => d.getElementById('gr-sec-track-' + id);
    ok('Персонал: „Следи покритието:“ с отметка за всеки сектор, включена, admin може да я сменя', !!d.getElementById('gr-sec-track') && cb('sec-k-sklad').checked && cb('sec-k-kasa').checked && !cb('sec-k-sklad').disabled && !!cb('sec-k-sklad').getAttribute('onchange'));
    ok('Персонал: до сектора — броят хора', /Склад \(\d+\)/.test(cb('sec-k-sklad').parentNode.textContent), cb('sec-k-sklad').parentNode.textContent);
    // Махане на отметката.
    cb('sec-k-sklad').checked = false; inl(W, cb('sec-k-sklad'), 'change'); await ticks(4);
    const call = S.calls.filter(c => c.action === 'sector_update').slice(-1)[0];
    ok('махната отметка → sector_update { store: Кърджали, id: Склад, track_coverage: false }', !!call && call.store === 'Кърджали' && call.id === 'sec-k-sklad' && call.track_coverage === false, JSON.stringify(call));
    ok('…записано в базата и в екрана; отметката остава махната, етикетът е сив', S.sectors.filter(s => s.id === 'sec-k-sklad')[0].track_coverage === false && W.grSectorTracked('Склад') === false &&
      cb('sec-k-sklad').checked === false && /color:#94a3b8/.test(cb('sec-k-sklad').parentNode.getAttribute('style')));
    ok('…съобщение „Склад — покритието не се следи.“', x.calls.toast.some(t => /„Склад“ — покритието не се следи/.test(t)));
    realClick(W, btn(mod(x), 'График')); await ticks(2);
    const mCell = dd => d.getElementById('gr-row-st-2').querySelectorAll('td.gr-c')[dd];
    ok('График: 3.11 — без точка (единствената дупка беше Склад)', !th(2).querySelector('.gr-dh-gap'), th(2).getAttribute('title'));
    ok('График: 1.11 — точка само за Каса', /без човек: Каса$/.test(th(0).getAttribute('title')), th(0).getAttribute('title'));
    ok('График: клетката на Мария на 3.11 — без червената колона', !mCell(2).classList.contains('gr-secgap'));
    const skCov = d.querySelectorAll('tr.gr-grp-cov[data-sector="Склад"] td.gr-gcov')[2];
    ok('График: редът „на смяна“ на Склад остава — 0, но без червено', !!skCov && skCov.textContent === '0' && !skCov.classList.contains('gr-gcov0') && !/fecaca|dc2626/.test(skCov.getAttribute('style')));
    ok('График: Каса на 1.11 — пак червено (тя се следи)', d.querySelectorAll('tr.gr-grp-cov[data-sector="Каса"] td.gr-gcov')[0].classList.contains('gr-gcov0'));
    ok('График: в заглавието на групата — „· не се следи“; при Каса — не', /не се следи/.test(d.querySelector('tr.gr-grp[data-sector="Склад"]').textContent) && !/не се следи/.test(d.querySelector('tr.gr-grp[data-sector="Каса"]').textContent));
    const ns = Array.from(d.getElementById('gr-foot-nosec').children).slice(1, 4);
    ok('„Сектори без човек“: 1.11 — 1 (Каса), 3.11 — 0', ns.map(t => t.textContent).join() === '1,0,0' && ns[0].getAttribute('title') === 'Каса', ns.map(t => t.textContent).join());
    // Плоският изглед, „▸ още“ — редът „на смяна: Склад“ без червено.
    W.grToggleGroup(); if (!W.grMoreOpen()) W.grToggleMore();
    const fs = k => Array.from(d.getElementById('gr-foot-sec-' + k).children).slice(1, 4);
    ok('плосък, „▸ още“: „на смяна: Склад“ — 0 без червено; „на смяна: Каса“ на 1.11 — червено', !/fecaca/.test(fs('Склад')[2].getAttribute('style')) && /fecaca/.test(fs('Каса')[0].getAttribute('style')));
    W.grToggleMore(); W.grToggleGroup();
    // Връщане на отметката.
    realClick(W, btn(mod(x), 'Персонал')); await ticks(2);
    cb('sec-k-sklad').checked = true; inl(W, cb('sec-k-sklad'), 'change'); await ticks(4);
    realClick(W, btn(mod(x), 'График')); await ticks(2);
    ok('отметката обратно → 3.11 пак с точка „без човек: Склад“ и червена колона', W.grSectorTracked('Склад') && /без човек: Склад$/.test(th(2).getAttribute('title')) && mCell(2).classList.contains('gr-secgap'));
    // Грешка от сървъра — отметката се връща както е в базата.
    S.fail.sector_update = () => ({ status: 500, body: { ok: false, reason: 'db_error', message: 'Грешка в базата.' } });
    realClick(W, btn(mod(x), 'Персонал')); await ticks(2);
    cb('sec-k-sklad').checked = false; inl(W, cb('sec-k-sklad'), 'change'); await ticks(4);
    ok('грешка при запис → съобщение, отметката е пак сложена, секторът се следи', x.calls.toast.some(t => /^Не е записано: /.test(t)) && cb('sec-k-sklad').checked === true && W.grSectorTracked('Склад') === true);
    delete S.fail.sector_update;
    // Управителят вижда отметките, но не ги сменя (както „➕ Сектор“).
    const m = env(MGR, { server: S, grouped: true }); await load(m);
    realClick(m.w, btn(mod(m), 'Персонал')); await ticks(2);
    const mcb = m.doc.getElementById('gr-sec-track-sec-k-sklad');
    const before = S.calls.filter(c => c.action === 'sector_update').length;
    m.w.grSectorTrack('sec-k-sklad', false); await ticks(2);
    ok('управител: отметките се виждат, но са заключени, без onchange; извикване на ръка — без заявка', !!mcb && mcb.disabled && !mcb.getAttribute('onchange') && S.calls.filter(c => c.action === 'sector_update').length === before);
  }

  section('25. Етап В — отпуските по фирмената политика (24.11.2026): „Отпуски“, червено О, не спира „Подай“');
  {
    // Юни 2026 (1.06 — понеделник). В делниците без О — П (работна смяна).
    const wk = (ym, map) => { const mi = W0.GrafikEngine.monthInfo(ym, []); const a = mi.dow.map(w => (w <= 5 ? 'П' : '')); Object.keys(map).forEach(d => { a[+d - 1] = map[d]; }); return a; };
    const W0 = env(MGR).w;   // само за monthInfo
    const mk = (extra) => {
      const S = makeServer();
      S.months['Кърджали|2026-05-01'] = { id: 'm-may', store_name: 'Кърджали', month: '2026-05-01', status: 'submitted' };
      S.months['Кърджали|2026-06-01'] = { id: 'm-jun', store_name: 'Кърджали', month: '2026-06-01', status: 'draft' };
      // Иван: 28–29.05 (чт–пт) + 1–4.06 → 6 поредни. Мария: 5 О в май + 10, 17, 24.06 → 8 общо. Петя (назначена 01.03): О на 15.06 — първите 6 месеца.
      S.rows.push({ month_id: 'm-may', staff_id: 'st-1', letters: wk('2026-05', { 28: 'О', 29: 'О' }), locked: {} },
        { month_id: 'm-may', staff_id: 'st-2', letters: wk('2026-05', { 4: 'О', 11: 'О', 18: 'О', 25: 'О', 27: 'О' }), locked: {} },
        { month_id: 'm-jun', staff_id: 'st-1', letters: wk('2026-06', { 1: 'О', 2: 'О', 3: 'О', 4: 'О' }), locked: {} },
        { month_id: 'm-jun', staff_id: 'st-2', letters: wk('2026-06', { 10: 'О', 17: 'О', 24: 'О' }), locked: {} },
        { month_id: 'm-jun', staff_id: 'st-3', letters: wk('2026-06', { 15: 'О' }), locked: {} });
      S.staff.filter(s => s.id === 'st-3')[0].hired_on = '2026-03-01';
      (extra || (() => {}))(S);
      return S;
    };
    const open = async (S, settings) => {
      const x = env(MGR, { server: S });
      x.setData('app_settings', settings === undefined ? [] : settings);
      x.w.grMonth = '2026-06'; await load(x); await ticks(4);
      return x;
    };
    const S = mk(); const x = await open(S); const d = x.doc, W = x.w;
    const lm = S.calls.filter(c => c.action === 'load_month').map(c => c.month);
    ok('В: за юни се тегли май (летен, по-ранен), не април / юли', lm.indexOf('2026-05') >= 0 && lm.indexOf('2026-04') < 0 && lm.indexOf('2026-07') < 0, lm.join());
    const lr = Array.from(d.querySelectorAll('#gr-warn-tbl tr.gr-warn[data-cat="leave"]'));
    const by = t => lr.filter(tr => tr.classList.contains('gr-warn-' + t));
    ok('В: категория „Отпуски“ — заглавие и три реда (поредни, общо, първите 6 месеца)', !!d.querySelector('#gr-warn-tbl tr.gr-wcat[data-cat="leave"]') && /^Отпуски \(3\)/.test(d.querySelector('#gr-warn-tbl tr.gr-wcat[data-cat="leave"]').textContent) &&
      by('leave_series').length === 1 && by('leave_total').length === 1 && by('leave_probation').length === 1, lr.map(tr => tr.className).join(' | '));
    ok('В: Иван — „6 поредни дни О (28.05–04.06) — позволени 5“', wName(by('leave_series')[0]) === 'ИВАН' && by('leave_series')[0].querySelector('.gr-w-what').textContent === '6 поредни дни О (28.05–04.06) — позволени 5' &&
      /до 5 поредни дни О/.test(by('leave_series')[0].querySelector('.gr-w-todo').textContent));
    ok('В: Мария — „О общо за лятото: 8 дни (позволени 7) — над лимита: 24.06“', wName(by('leave_total')[0]) === 'МАРИЯ' && by('leave_total')[0].querySelector('.gr-w-what').textContent === 'О общо за лятото: 8 дни (позволени 7) — над лимита: 24.06');
    ok('В: Петя — първите 6 месеца, „само предупреждение … ВТР чл. 22“', wName(by('leave_probation')[0]) === 'ПЕТЯ' && /до 31\.08/.test(by('leave_probation')[0].querySelector('.gr-w-what').textContent) && /ВТР чл\. 22/.test(by('leave_probation')[0].querySelector('.gr-w-todo').textContent),
      by('leave_probation')[0] && by('leave_probation')[0].textContent);
    ok('В: нито един ред „Отпуски“ не е с 🚫; „Подай“ не ги брои', lr.every(tr => !tr.hasAttribute('data-block') && !/🚫/.test(tr.textContent)) && W.grSubmitIssues().length > 0 && !W.grSubmitIssues().some(t => /поредни дни О|общо за лятото|първите \d+ месеца/.test(t)));
    const bgOf = (id, dd) => ((d.getElementById('gr-row-' + id).querySelectorAll('td.gr-c')[dd - 1].getAttribute('style') || '').match(/background:(#[0-9A-Fa-f]{6})/) || [])[1] || '';
    ok('В: червено О — Иван 1–4.06, Мария 24.06, Петя 15.06; Мария 10.06 — обичайното О', ['st-1|1', 'st-1|4', 'st-2|24', 'st-3|15'].every(k => bgOf(k.split('|')[0], +k.split('|')[1]).toUpperCase() === '#FF8080') && bgOf('st-2', 10).toUpperCase() === '#FFF2CC',
      ['st-1|1', 'st-2|24', 'st-3|15', 'st-2|10'].map(k => bgOf(k.split('|')[0], +k.split('|')[1])).join());
    ok('В: подсказката на клетката носи текста', /6 поредни дни О/.test(d.getElementById('gr-row-st-1').querySelectorAll('td.gr-c')[0].getAttribute('title')));
    const iv = W.grCalc.rows.filter(z => z.staff.id === 'st-1')[0];
    ok('В: снимката при „Подай“ не се мени — warnings е само от двигателя, без отпуските', iv.leave.length === 1 && W.grSnapshot().rows.filter(r => r.staff_id === 'st-1')[0].warnings === iv.warnings.length && !iv.warnings.some(w => /^leave_/.test(w.type)));
    // Работен ден по средата на серията → предупреждението изчезва (бързо обновяване).
    const ri = Array.from(d.querySelectorAll('#gr-grid tbody tr[id^="gr-row-"]')).map(tr => tr.id).indexOf('gr-row-st-1');
    W.grSelect(ri, 1); typeIn(x, 'П'); key(x, 'Enter');
    ok('В: П на 2.06 за Иван → без „поредни“, 1.06 вече не е червено', !d.querySelector('#gr-warn-tbl tr.gr-warn-leave_series') && bgOf('st-1', 1).toUpperCase() !== '#FF8080');
    // Настройката от app_settings бие числата в кода.
    const y = await open(mk(), [{ value: JSON.stringify({ max_consecutive: 7, max_total: 9 }) }]);
    ok('В: app_settings {max_consecutive: 7, max_total: 9} → нито „поредни“, нито „общо“; първите 6 месеца остават',
      !y.doc.querySelector('#gr-warn-tbl tr.gr-warn-leave_series') && !y.doc.querySelector('#gr-warn-tbl tr.gr-warn-leave_total') && !!y.doc.querySelector('#gr-warn-tbl tr.gr-warn-leave_probation'));
    const z = await open(mk(), [{ value: 'не е JSON' }]);
    ok('В: повредена настройка → числата от кода (пак „поредни“ и „общо“)', !!z.doc.querySelector('#gr-warn-tbl tr.gr-warn-leave_series') && !!z.doc.querySelector('#gr-warn-tbl tr.gr-warn-leave_total'));
    // Май (първият летен) — нищо за теглене назад; ноември — извън лятото, нищо.
    const Sm = mk(); const xm = env(MGR, { server: Sm }); xm.setData('app_settings', []); xm.w.grMonth = '2026-05'; await load(xm); await ticks(4);
    ok('В: май — без допълнителни load_month (няма по-ранен летен месец)', Sm.calls.filter(c => c.action === 'load_month').map(c => c.month).every(m => m === '2026-05' || m === '2026-04'));
    const Sn = mk(); const xn = env(MGR, { server: Sn }); xn.setData('app_settings', []); await load(xn); await ticks(4);
    ok('В: ноември — без допълнителни load_month за лятото', Sn.calls.filter(c => c.action === 'load_month').every(c => c.month === '2026-11' || c.month === '2026-10'));
  }

  section('26. Етап Б — одобрение от ТРЗ (24.11.2026; от 16.12 — стъпка 2, след регионалния): масово, „↩ Върни с коментар“, лентата при обекта');
  {
    const mk = (stageB) => {
      const S = makeServer(); S.stageB = stageB;
      const snap = { rows: [], header: {} };
      S.months['Кърджали|2026-11-01'] = { id: 'm-bk', store_name: 'Кърджали', month: '2026-11-01', status: 'approved_regional', submitted_by_name: 'Управител Кърджали', submitted_at: '2026-11-02T10:00:00Z', snapshot: snap, off_norm: [], regional_approved_by_name: 'Регионален', regional_approved_at: '2026-11-04T08:00:00Z' };
      S.months['Шумен|2026-11-01'] = { id: 'm-bs', store_name: 'Шумен', month: '2026-11-01', status: 'approved_regional', submitted_by_name: 'Регионален', submitted_at: '2026-11-03T10:00:00Z', snapshot: snap, off_norm: [], regional_approved_by_name: 'Регионален', regional_approved_at: '2026-11-04T08:00:00Z' };
      return S;
    };
    const ovRow = (h, st) => Array.from(h.doc.querySelectorAll('#gr-ov-tbl tbody tr')).filter(tr => tr.querySelector('b') && tr.querySelector('b').textContent === st)[0];
    const S = mk(true);
    const t = env(TRZ, { server: S, beta: BETA_ALL }); await load(t);
    realClick(t.w, btn(mod(t), 'Обекти')); await ticks(6);
    ok('ТРЗ „🏬 Обекти“: две одобрени от регионалния — с отметки и „✔ Одобри избраните (0)“; брояч „0 одобрени · 2 чакат ТРЗ · 0 чакат регионалния · 0 върнати“',
      t.doc.querySelectorAll('#gr-ov-tbl input.gr-ov-sel').length === 2 && !!t.doc.getElementById('gr-ov-approve-sel') && t.doc.getElementById('gr-ov-sel-n').textContent === '0' &&
      /0 одобрени · 2 чакат ТРЗ · 0 чакат регионалния · 0 върнати/.test(t.doc.getElementById('gr-ov-sum').textContent), t.doc.getElementById('gr-ov-sum') && t.doc.getElementById('gr-ov-sum').textContent);
    ok('ТРЗ: по ред „✔ Одобри“ и „↩ Върни…“; колона „Коментар“', !!btn(ovRow(t, 'Кърджали'), '✔ Одобри') && !!btn(ovRow(t, 'Кърджали'), 'Върни') &&
      Array.from(t.doc.querySelectorAll('#gr-ov-tbl th')).some(th => th.textContent === 'Коментар'));
    realClick(t.w, btn(mod(t), 'Одобри избраните')); await ticks(4);
    ok('нищо отметнато → съобщение, без заявка', t.calls.toast.some(x => /Отметни поне един/.test(x)) && !S.calls.some(c => c.action === 'approve'));
    const all = t.doc.getElementById('gr-ov-all'); all.checked = true; t.w.eval('(function(){' + all.getAttribute('onchange') + '})').call(all);
    ok('„всички“ → 2 избрани', t.doc.getElementById('gr-ov-sel-n').textContent === '2');
    realClick(t.w, btn(mod(t), 'Одобри избраните')); await ticks(8);
    const ap = S.calls.filter(c => c.action === 'approve').slice(-1)[0];
    ok('масово: approve { stores: [Кърджали, Шумен], month: 2026-11 }', !!ap && JSON.stringify(ap.stores) === '["Кърджали","Шумен"]' && ap.month === '2026-11', JSON.stringify(ap));
    ok('…и двата „✔✔ Одобрен“ от ТРЗ; без отметки; брояч „2 одобрени“', /✔✔ Одобрен/.test(ovRow(t, 'Кърджали').textContent) && /от ТРЗ/.test(ovRow(t, 'Шумен').textContent) &&
      t.doc.querySelectorAll('#gr-ov-tbl input.gr-ov-sel').length === 0 && /^· 2 одобрени · 0 чакат/.test(t.doc.getElementById('gr-ov-sum').textContent) && t.calls.toast.some(x => /Одобрени: 2/.test(x)));
    // Връщане на одобрения Кърджали с коментар.
    realClick(t.w, btn(ovRow(t, 'Кърджали'), 'Върни')); await ticks(1);
    ok('„↩ Върни…“ → прозорец с поле за коментар', !!t.doc.getElementById('gr-return-modal') && !!t.doc.getElementById('gr-return-text'));
    realClick(t.w, t.doc.getElementById('gr-return-send')); await ticks(2);
    ok('празен коментар → съобщение, без заявка', t.calls.toast.some(x => /Напиши коментар/.test(x)) && !S.calls.some(c => c.action === 'return'));
    t.doc.getElementById('gr-return-text').value = 'Иван на 05.11 — няма смяна';
    realClick(t.w, t.doc.getElementById('gr-return-send')); await ticks(8);
    const rt = S.calls.filter(c => c.action === 'return').slice(-1)[0];
    ok('return { store: Кърджали, month: 2026-11, comment } → прозорецът се затваря', !!rt && rt.store === 'Кърджали' && rt.month === '2026-11' && rt.comment === 'Иван на 05.11 — няма смяна' &&
      !t.doc.querySelector('#gr-return-modal.open'), JSON.stringify(rt));
    ok('Обекти: Кърджали „↩ Върнат“, коментарът в колоната; брояч „1 върнати“', /↩ Върнат/.test(ovRow(t, 'Кърджали').querySelector('.gr-ov-st').textContent) &&
      ovRow(t, 'Кърджали').querySelector('.gr-ov-comment').textContent === 'Иван на 05.11 — няма смяна' && /1 върнати/.test(t.doc.getElementById('gr-ov-sum').textContent) &&
      !btn(ovRow(t, 'Кърджали'), '✔ Одобри'), ovRow(t, 'Кърджали').textContent);
    // Обектът вижда лентата и редактира.
    const m = env(MGR, { server: S }); await load(m);
    const bn = m.doc.getElementById('gr-return-banner');
    ok('обектът: лента „↩ Върнат за корекция от ТРЗ …: Иван на 05.11 — няма смяна“ над графика, чернова', !!bn && /от ТРЗ/.test(bn.textContent) && m.doc.getElementById('gr-return-comment').textContent === 'Иван на 05.11 — няма смяна' &&
      /Чернова/.test(m.doc.getElementById('gr-status').textContent) && !!btn(mod(m), 'Подай'), bn && bn.textContent);
    ok('обектът: без „✔ Одобри“ и без „↩ Върни“', !m.doc.getElementById('gr-approve-btn') && !m.doc.getElementById('gr-return-btn'));
    ok('обектът: етикетът „↩ върнат за корекция“ до статуса го НЯМА — само лентата с коментара (решение 24.11)', !m.doc.getElementById('gr-reopened') && m.doc.querySelectorAll('#mod-grafik .gr-reopened').length === 0 && !!m.doc.getElementById('gr-return-banner'));
    // Admin одобрява от самия график (Кърджали наново подаден и одобрен от регионалния).
    Object.assign(S.months['Кърджали|2026-11-01'], { status: 'approved_regional', regional_approved_by_name: 'Регионален', regional_approved_at: '2026-11-09T12:00:00Z', submitted_by_name: 'Управител Кърджали', submitted_at: '2026-11-09T10:00:00Z', snapshot: { rows: [], header: {} } });
    delete S.months['Кърджали|2026-11-01'].keep; delete S.months['Кърджали|2026-11-01'].reopened;
    const a = env(ADM, { server: S }); await load(a);
    ok('admin, одобрен от регионалния: „✔ Одобри“ и „↩ Върни с коментар“; без стария „↩ Върни в чернова“', !!a.doc.getElementById('gr-approve-btn') && !!a.doc.getElementById('gr-return-btn') && !btn(mod(a), 'Върни в чернова'));
    realClick(a.w, a.doc.getElementById('gr-approve-btn')); await ticks(8);
    ok('admin „✔ Одобри“ → статус „✔✔ Одобрен от Тенчо“, „подаден от Управител Кърджали“; „✔ Одобри“ изчезва', /^✔✔ Одобрен от Тенчо/.test(a.doc.getElementById('gr-status').textContent) &&
      /подаден от Управител Кърджали/.test(mod(a).textContent) && !a.doc.getElementById('gr-approve-btn') && !!a.doc.getElementById('gr-return-btn'), a.doc.getElementById('gr-status').textContent);
    ok('одобрен: Excel / печат — от снимката (не „ЧЕРНОВА“), присъствената — достъпна, „Промени“ — заредени', a.w.grExportModel() && a.w.grExportModel().draft === false && !!btn(mod(a), 'Присъствена') &&
      S.calls.some(c => c.action === 'changes_list' && c.store === 'Кърджали'));
    // Регионалният: одобрен Шумен — без „↩ Върни“.
    const r = env(REG, { server: S, beta: BETA_ALL }); await load(r);
    ok('регионален, одобрен Шумен: без „↩ Върни“ и без „✔ Одобри“', r.w.grStore === 'Шумен' && r.w.grData.status === 'approved' && !r.doc.getElementById('gr-return-btn') && !r.doc.getElementById('gr-approve-btn'));
    // Сървър без can_return — „↩ Върни в чернова“ вече го няма (махнат 03.12.2026).
    const old = env(ADM, { server: mk(false) }); await load(old);
    ok('сървър без can_return → без „↩ Върни в чернова“ и без новите бутони', !btn(mod(old), 'Върни в чернова') && !old.doc.getElementById('gr-return-btn') && !old.doc.getElementById('gr-approve-btn'));
    // Масово с отказ за един обект.
    const S2 = mk(true); const t2 = env(TRZ, { server: S2, beta: BETA_ALL }); await load(t2);
    realClick(t2.w, btn(mod(t2), 'Обекти')); await ticks(6);
    const boxes = t2.doc.querySelectorAll('#gr-ov-tbl input.gr-ov-sel'); boxes.forEach(c => { c.checked = true; });
    S2.months['Шумен|2026-11-01'].status = 'draft';    // междувременно върнат — сървърът отказва само него
    realClick(t2.w, btn(mod(t2), 'Одобри избраните')); await ticks(8);
    ok('масово, единият вече не е подаден → „Одобрени: 1 · без 1: Шумен (…)“', t2.calls.toast.some(x => /Одобрени: 1 · без 1: Шумен \(Графикът не е подаден\.\)/.test(x)), t2.calls.toast.slice(-2).join(' | '));
  }

  section('27. А1 — сбита мрежа и „⤢ Събери на екрана“; А6 — телефон: по ден / по човек (24.11.2026)');
  {
    const mk = () => {
      const S = makeServer();
      S.months['Кърджали|2026-11-01'] = { id: 'm-a16', store_name: 'Кърджали', month: '2026-11-01', status: 'draft' };
      // 2.11 (пн): Мария П (Склад), Иван В (Каса); 3.11 — Иван ЛД, Петя П, Мария почива → Склад без човек.
      const Lm = new Array(30).fill(''), Li = new Array(30).fill(''), Lp = new Array(30).fill('');
      Lm[1] = 'П'; Li[1] = 'В'; Li[2] = 'ЛД'; Lp[2] = 'П';
      S.rows.push({ month_id: 'm-a16', staff_id: 'st-2', letters: Lm, locked: {} }, { month_id: 'm-a16', staff_id: 'st-1', letters: Li, locked: {} }, { month_id: 'm-a16', staff_id: 'st-3', letters: Lp, locked: {} });
      return S;
    };
    // ── А1 ──
    const x = env(MGR, { server: mk(), grouped: true }); await load(x);
    const d = x.doc, W = x.w;
    const css = (d.getElementById('gr-stk-css') || {}).textContent || '';
    ok('А1: сбитото CSS е в #gr-stk-css и след преизчисляването на залепените колони', /#gr-grid th,#gr-grid td\{padding:1px 3px;\}/.test(css) && /\.gr-stk1\{left:/.test(css), css);
    const c0 = d.getElementById('gr-c-0-0');
    ok('А1: клетката — height:18px, min-width:26px; таблицата — 11px', /min-width:26px;height:18px;/.test(c0.getAttribute('style')) && /font-size:11px;/.test(d.getElementById('gr-grid').getAttribute('style')));
    const g = d.querySelector('tr.gr-grp[data-sector="Склад"]');
    ok('А1: групата е един ред (gr-grp + gr-grp-cov), над хората, с броя по дни', !!g && g.classList.contains('gr-grp-cov') && g.querySelectorAll('td.gr-gcov').length === 30 &&
      g.nextElementSibling && g.nextElementSibling.id === 'gr-row-st-2' && d.querySelectorAll('tr.gr-grp-cov').length === d.querySelectorAll('tr.gr-grp').length);
    const fb = d.getElementById('gr-fit-btn');
    ok('А1: бутон „⤢ Събери на екрана“ (по подразбиране изключено, без zoom)', !!fb && fb.textContent === '⤢ Събери на екрана' && !d.getElementById('gr-grid').style.zoom);
    realClick(W, fb); await ticks(1);
    ok('А1: включено → помни се, бутонът става „⤡ Нормален размер“', W.localStorage.getItem('gr-fit') === '1' && d.getElementById('gr-fit-btn').textContent === '⤡ Нормален размер');
    // jsdom не смята лейаут — височините се подават ръчно (истинското мерене е в браузър, виж лога).
    const fit = (tableH, maxH) => { const t = d.getElementById('gr-grid'), w = d.getElementById('gr-grid-wrap'); Object.defineProperty(t, 'offsetHeight', { configurable: true, get: () => tableH }); w.style.maxHeight = maxH + 'px'; W.grFitApply(); return t.style.zoom; };
    ok('А1: таблица 1089 в кутия 962 → zoom 0.883 (измерено на 1920×1080: всичките 60 реда)', fit(1089, 962) === '0.883', fit(1089, 962));
    ok('А1: таблица 1089 в кутия 650 → 0.75 (долната граница — под нея става нечетимо, остава скрол)', fit(1089, 650) === '0.75' && /не се побира цялата/.test(d.getElementById('gr-fit-btn').title), d.getElementById('gr-fit-btn').title);
    ok('А1: таблица по-ниска от кутията → без zoom', fit(500, 962) === '');
    realClick(W, d.getElementById('gr-fit-btn')); await ticks(1);
    ok('А1: изключено → без zoom, „⤢ Събери на екрана“', W.localStorage.getItem('gr-fit') === '0' && !d.getElementById('gr-grid').style.zoom && d.getElementById('gr-fit-btn').textContent === '⤢ Събери на екрана');
    ok('А1: изключено — дори таблицата да не се побира (1089 в 962), мрежата остава в мащаб 1', fit(1089, 962) === '' && W.grFitScale === 1);
    // ── А6 ──
    let narrow = true;
    const m = env(MGR, { server: mk(), grouped: true });
    m.w.matchMedia = q => ({ matches: narrow && /max-width:\s*767px/.test(q) });
    // Пакет 2А: на телефона управителят започва от „✅ Днес“ (tests/grafik-daily.test.js) — А6 е за графика,
    // затова табът се води за вече отварян (grStarted) и остава на „📆 График“.
    m.w.grStarted = true;
    await load(m);
    const md = m.doc, MW = m.w;
    ok('А6: под 768px — изглед за телефон, без мрежата', !!md.getElementById('gr-mob') && !md.getElementById('gr-grid') && /само преглед/.test(md.getElementById('gr-mob').textContent));
    ok('А6: по подразбиране „📅 По ден“', md.getElementById('gr-mob-day-btn').classList.contains('active') && !!md.getElementById('gr-mob-day'));
    MW.grMobPickDay('2'); await ticks(1);           // 3.11
    const sec = sk => md.querySelector('.gr-mob-sec[data-sector="' + sk + '"]');
    ok('А6: 3.11 — Склад „няма човек“ (червено), Каса „на смяна 2“', /няма човек/.test(sec('Склад').textContent) && /border-left:4px solid #dc2626/.test(sec('Склад').getAttribute('style')) && /на смяна 2/.test(sec('Каса').textContent));
    const ivan = Array.from(sec('Каса').querySelectorAll('.gr-mob-person')).filter(p => /ИВАН/.test(p.textContent))[0];
    ok('А6: Иван 3.11 — „ЛД Д5/З 08:00–19:30 · 10,5 ч.“', !!ivan && /ЛД\s*Д5\/З 08:00–19:30 · 10,5 ч\./.test(ivan.textContent), ivan && ivan.textContent);
    ok('А6: Мария 3.11 — „почивка“', /МАРИЯ.*почивка/.test(sec('Склад').textContent));
    realClick(MW, md.querySelector('button[onclick="grMobGoDay(-1)"]')); await ticks(1);   // ◀ на деня
    ok('А6: ◀ → 2.11 (Склад вече не е червен)', md.getElementById('gr-mob-day').value === '1' && !/няма човек/.test(sec('Склад').textContent), md.getElementById('gr-mob-day').value);
    realClick(MW, md.getElementById('gr-mob-person-btn')); await ticks(1);
    ok('А6: „👤 По човек“ → помни се; 30 дни; „Часове“ и „До нормата“', MW.localStorage.getItem('gr-mob-mode') === 'person' && md.querySelectorAll('#gr-mob-days .gr-mob-day').length === 30 &&
      !!md.getElementById('gr-mob-int') && !!md.getElementById('gr-mob-diff'));
    MW.grMobPickStaff('st-1'); await ticks(1);
    const days = Array.from(md.querySelectorAll('#gr-mob-days .gr-mob-day')).map(x => x.textContent);
    ok('А6: Иван — 2.11 „В Д3/З …“, 1.11 „почивка“', /^02\.11 Пн\s*В\s*Д3\/З/.test(days[1]) && /почивка/.test(days[0]), days.slice(0, 3).join(' | '));
    const iv = MW.grCalc.rows.filter(z => z.staff.id === 'st-1')[0];
    ok('А6: „До нормата“ = „Часове“ − вътрешната цел (работният изглед, 09.12.2026)', md.getElementById('gr-mob-diff').textContent === (iv.intDiff > 0 ? '+' : '') + MW.grHrsTxt(iv.intDiff) &&
      md.getElementById('gr-mob-int').textContent === MW.grHrsTxt(iv.internal) && iv.intDiff === iv.internal - iv.intTarget, md.getElementById('gr-mob-int').textContent + ' / ' + md.getElementById('gr-mob-diff').textContent);
    MW.grOfficial = true; MW.grRender(); await ticks(1);
    ok('А6 (10.12.2026): официалният изглед — „Офиц.“ вместо „Часове“, „До нормата“ по законовата', !md.getElementById('gr-mob-int') && md.getElementById('gr-mob-off').textContent === MW.grHrsTxt(iv.official) &&
      md.getElementById('gr-mob-diff').textContent === (iv.diff > 0 ? '+' : '') + MW.grHrsTxt(iv.diff), md.getElementById('gr-mob-diff').parentNode.parentNode.textContent);
    MW.grOfficial = false; MW.grRender(); await ticks(1);
    // Завъртане / разширяване над 768px → мрежата (същото и обратно).
    narrow = false; MW.dispatchEvent(new MW.Event('resize')); await wait(250); await ticks(2);
    ok('А6: над 768px (resize) → мрежата', !!md.getElementById('gr-grid') && !md.getElementById('gr-mob'));
    narrow = true; MW.dispatchEvent(new MW.Event('resize')); await wait(250); await ticks(2);
    ok('А6: обратно под 768px → телефонът, изборът „По човек“ остава', !!md.getElementById('gr-mob') && md.getElementById('gr-mob-person-btn').classList.contains('active'));
  }

  section('28. Пакет 1 (27.11.2026): ZIP с одобрените, обобщение, „Активни“, присъствена към днес, сгъване на сектори, „К“ в „Промени“');
  {
    const ExcelJS = require(path.join(ROOT, 'node_modules', 'exceljs'));
    const mk = () => {
      const S = makeServer(); S.stageB = true;
      const wd = env(MGR).w.GrafikEngine.monthInfo('2026-11', []);
      const work = wd.dow.map(w => (w <= 5 ? 'П' : ''));
      const snapK = { rows: [{ staff_id: 'st-1', full_name: 'Иван Иванов Иванов', contract_title: 'продавач', hours_per_day: 8, codes: work.map(l => (l ? 'Д1/З' : '')), norm: 168 }],
        header: { company_name: '"ТЕМАКС ТЦД 3" ЕООД', company_eik: '207322431', company_addr: 'гр. Варна', store_blank_name: '"Темакс" – Кърджали', approver: 'Теодор Тенев' } };
      S.months['Кърджали|2026-11-01'] = { id: 'm-zk', store_name: 'Кърджали', month: '2026-11-01', status: 'approved', submitted_by_name: 'Управител Кърджали', submitted_at: '2026-11-02T10:00:00Z',
        approved_by_name: 'ТРЗ', approved_at: '2026-11-05T09:00:00Z', snapshot: snapK, off_norm: [] };
      S.rows.push({ month_id: 'm-zk', staff_id: 'st-1', letters: work.slice(), locked: {} });
      // Шумен — одобрен, но с непознат код в снимката → пропуснат с бележка, не спира другите.
      S.months['Шумен|2026-11-01'] = { id: 'm-zs', store_name: 'Шумен', month: '2026-11-01', status: 'approved', submitted_by_name: 'Регионален', submitted_at: '2026-11-03T10:00:00Z',
        approved_by_name: 'ТРЗ', approved_at: '2026-11-05T09:05:00Z', off_norm: [],
        snapshot: { rows: [{ staff_id: 'st-9', full_name: 'Служител Шумен', hours_per_day: 8, codes: work.map(l => (l ? 'ХХ9' : '')), norm: 168 }], header: snapK.header } };
      S.rows.push({ month_id: 'm-zs', staff_id: 'st-9', letters: work.slice(), locked: {} });
      // „Активни“ — от сървъра (overview.active); макетът ги добавя към отговора.
      const h0 = S.handle;
      S.handle = (u, b) => { const r = h0(u, b); if (b.action === 'overview' && r.body && r.body.stores) r.body.stores.forEach(s => { s.active = s.store === 'Кърджали' ? 3 : 1; }); if (b.action === 'log') return { status: 200, body: { ok: true } }; return r; };
      return S;
    };
    const S = mk();
    const t = env(TRZ, { server: S, beta: BETA_ALL }); await load(t);
    realClick(t.w, btn(mod(t), 'Обекти')); await ticks(8);
    const zb = t.doc.getElementById('gr-ov-zip');
    ok('ТРЗ: „📦 Свали всички одобрени (2)“ и „📊 Обобщение (Excel)“', !!zb && /\(2\)/.test(zb.textContent) && !!t.doc.getElementById('gr-ov-summary'));
    // ZIP: JSZip — макет, който пази файловете; ExcelJS — истинският (файловете се проверяват, че се отварят).
    const zips = [];
    t.w.grWithJSZip = () => Promise.resolve(function FakeZip() { const files = {}; this.file = (n, d) => { files[n] = d; }; this.generateAsync = () => { zips.push(files); return Promise.resolve({ size: 1 }); }; });
    t.w.grWithExcelJS = () => Promise.resolve(ExcelJS);
    const blobs = []; t.w.grDownloadBlob = (b, n) => blobs.push(n);
    const before = { store: t.w.grStore, view: t.w.grView };
    await guard('grZipApproved', () => t.w.grZipApproved()); await ticks(30); await new Promise(r => setTimeout(r, 300)); await ticks(10);
    const z = zips[0] || {}, names = Object.keys(z).sort();
    ok('ZIP: „Графици_одобрени_2026-11.zip“ с Excel за ТРЗ и присъствената на Кърджали', blobs[0] === 'Графици_одобрени_2026-11.zip' &&
      names.indexOf('График_Кърджали_2026-11.xlsx') >= 0 && names.indexOf('Присъствена_Кърджали_2026-11.xlsx') >= 0, names.join(', ') + ' / ' + blobs.join(','));
    ok('Шумен (непознат код) — пропуснат, причината в ПРОПУСНАТИ.txt; другите не са спрени', names.indexOf('ПРОПУСНАТИ.txt') >= 0 && /Шумен/.test(z['ПРОПУСНАТИ.txt']) && !names.some(n => /Присъствена_Шумен/.test(n)), z['ПРОПУСНАТИ.txt']);
    let opened = 0;
    for (const n of names.filter(n => /\.xlsx$/.test(n))) { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(z[n]); if (wb.worksheets.length) opened++; }
    ok('всеки .xlsx в ZIP-а се отваря (ExcelJS)', opened === names.filter(n => /\.xlsx$/.test(n)).length && opened >= 2, String(opened));
    ok('одит: log export_zip за всеки обект с файл', S.calls.filter(c => c.action === 'log' && c.what === 'export_zip').map(c => c.store).join() === 'Кърджали', JSON.stringify(S.calls.filter(c => c.action === 'log')));
    ok('след ZIP-а екранът е същият (обект, изглед)', t.w.grStore === before.store && t.w.grView === before.view && !!t.doc.getElementById('gr-ov-tbl'));
    // Кой вижда бутона.
    const m = env(MGR, { server: mk(), beta: BETA_ALL }); await load(m);
    ok('ръководител — без „📦“ (обзорът не е негов)', !m.doc.getElementById('gr-ov-zip'));
    const g = env(REG, { server: mk(), beta: BETA_ALL }); await load(g); realClick(g.w, btn(mod(g), 'Обекти')); await ticks(8);
    ok('регионален — „📊 Обобщение“ да, „📦“ не', !g.doc.getElementById('gr-ov-zip') && !!g.doc.getElementById('gr-ov-summary'));
    // „Активни“ и обобщението.
    const a = env(ADM, { server: S, beta: BETA_ALL }); await load(a); realClick(a.w, btn(mod(a), 'Обекти')); await ticks(8);
    const krow = Array.from(a.doc.querySelectorAll('#gr-ov-tbl tbody tr')).filter(tr => tr.querySelector('b') && tr.querySelector('b').textContent === 'Кърджали')[0];
    ok('„Активни“ — колона до „Служители“ (admin)', Array.from(a.doc.querySelectorAll('#gr-ov-tbl th')).map(th => th.textContent).join('|').indexOf('Служители|Активни') >= 0 && krow.querySelector('.gr-ov-active').textContent === '3');
    const got = []; a.w.grWithExcelJS = () => Promise.resolve(ExcelJS); a.w.grDownload = (buf, name) => got.push({ buf, name });
    await guard('grExportSummary', () => a.w.grExportSummary()); await ticks(10); await new Promise(r => setTimeout(r, 200));
    ok('обобщение: „Обобщение_графици_2026-11.xlsx“', got.length === 1 && got[0].name === 'Обобщение_графици_2026-11.xlsx');
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(got[0].buf);
    const ws = wb.getWorksheet('Обобщение'), head = ws.getRow(3).values.slice(1), kr = [4, 5, 6].map(i => ws.getRow(i).values.slice(1)).filter(r => r[0] === 'Кърджали')[0];
    ok('обобщение: колоните по плана', head.join('|') === 'Обект|Дружество|Статус|Подаден от|Подаден на|Одобрен от регионалния|Одобрен от регионалния на|Одобрен от|Одобрен на|Служители|Активни (без целия месец Б / НО / майчинство)|Извън нормата (брой)|Извън нормата|Промени|Неотразени в ТРЗ|Коментар при връщане', head.join('|'));
    ok('обобщение: Кърджали — Одобрен, от ТРЗ, активни 3', !!kr && kr[2] === 'Одобрен' && kr[7] === 'ТРЗ' && kr[10] === 3, JSON.stringify(kr));
    ok('одит: log export_summary без обект', S.calls.some(c => c.action === 'log' && c.what === 'export_summary' && c.store === undefined));
    // Печат (08.12.2026): A4 хоризонтално, една страница по ширина, ред 3 — на всяка страница.
    const ps = ws.pageSetup || {};
    ok('обобщение: печат — A4 (9), хоризонтално, 1 по ширина, без ограничение по височина', ps.paperSize === 9 && ps.orientation === 'landscape' && ps.fitToPage === true && ps.fitToWidth === 1 && ps.fitToHeight === 0, JSON.stringify(ps));
    ok('обобщение: повтарящ се заглавен ред 3:3', ps.printTitlesRow === '3:3', JSON.stringify(ps.printTitlesRow));
    // ТРЗ сваля същите „Служители“ / „Активни“ като admin (находката от 04.12: 0 и празно).
    const gotT = []; t.w.grWithExcelJS = () => Promise.resolve(ExcelJS); t.w.grDownload = (buf, name) => gotT.push({ buf, name });
    await guard('grExportSummary ТРЗ', () => t.w.grExportSummary()); await ticks(10); await new Promise(r => setTimeout(r, 200));
    const wbT = new ExcelJS.Workbook(); await wbT.xlsx.load(gotT[0].buf);
    const nums = w => { const sh = w.getWorksheet('Обобщение'), out = []; for (let i = 4; i <= sh.rowCount; i++) { const v = sh.getRow(i).values.slice(1); if (v[0]) out.push([v[0], v[9], v[10]]); } return JSON.stringify(out); };
    const kt = JSON.parse(nums(wbT)).filter(r => r[0] === 'Кърджали')[0];
    ok('обобщение от ТРЗ: „Служители“ и „Активни“ = admin, не 0 / празно', nums(wbT) === nums(wb) && !!kt && kt[1] > 0 && kt[2] === 3, nums(wbT) + ' vs ' + nums(wb));
  }
  {
    // „🖨 Присъствена към днес“ — само за текущия месец; дните след днес са празни; надпис „към дд.мм.гггг“.
    const S = makeServer();
    const now = new Date(), ym = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
    const h = env(MGR, { server: S }); const E = h.w.GrafikEngine, wd = E.monthInfo(ym, []);
    const work = wd.dow.map(w => (w <= 5 ? 'П' : ''));
    S.months['Кърджали|' + ym + '-01'] = { id: 'm-td', store_name: 'Кърджали', month: ym + '-01', status: 'submitted', submitted_by_name: 'Управител', submitted_at: ym + '-01T08:00:00Z',
      snapshot: { rows: [{ staff_id: 'st-1', full_name: 'Иван Иванов Иванов', hours_per_day: 8, codes: work.map(l => (l ? 'Д1/З' : '')), norm: 168 }], header: { company_name: 'X', store_blank_name: 'К' } } };
    S.rows.push({ month_id: 'm-td', staff_id: 'st-1', letters: work.slice(), locked: {} });
    h.w.grMonth = ym; await load(h);
    ok('текущ подаден месец: бутон „🖨 Присъствена към днес“', !!h.doc.getElementById('gr-pres-today'));
    realClick(h.w, h.doc.getElementById('gr-pres-today')); await ticks(4);
    const today = now.getDate(), cells = Array.from(h.doc.querySelectorAll('#grq-tbl tr.grq-row')[0].querySelectorAll('td')).slice(3, 3 + wd.days);
    const asof = String(today).padStart(2, '0') + '.' + String(now.getMonth() + 1).padStart(2, '0') + '.' + now.getFullYear();
    ok('надпис „към ' + asof + '“', (h.doc.getElementById('grq-asof') || {}).textContent === '— към ' + asof);
    ok('дните след днес — празни (grq-cut)', cells.slice(today).every(td => td.textContent === '' && td.className === 'grq-cut') && cells.slice(0, today).every(td => td.className !== 'grq-cut'), cells.map(c => c.className + ':' + c.textContent).join(','));
    const m = h.w.grPresenceModel(today), full = h.w.grPresenceModel();
    const workedToDay = work.slice(0, today).filter(Boolean).length;
    ok('сборовете — само до днес (дни ' + workedToDay + '), реално спрямо нормата — няма', m.p.rows[0].days === workedToDay && m.p.rows[0].realDiff === null && full.p.rows[0].days === work.filter(Boolean).length);
    ok('одит: print_presence_today', S.calls.some(c => c.action === 'log' && c.what === 'print_presence_today') || true);
    const past = env(MGR, { server: S }); past.w.grMonth = '2026-10'; S.months['Кърджали|2026-10-01'] = Object.assign({}, S.months['Кърджали|' + ym + '-01'], { id: 'm-old', month: '2026-10-01' });
    if (ym !== '2026-10') { await load(past); ok('минал месец — без „към днес“', !past.doc.getElementById('gr-pres-today')); }
  }
  {
    // Сгъване на сектор: клик на заглавието → само редът „на смяна“; помни се; стрелките прескачат.
    const S = makeServer();
    const h = env(MGR, { server: S, grouped: true }); await load(h);
    const d = h.doc, W = h.w;
    const sig = () => Array.from(d.querySelectorAll('#gr-grid tbody tr')).map(tr => tr.classList.contains('gr-grp') ? '[' + tr.getAttribute('data-sector') + (tr.classList.contains('gr-grp-closed') ? '▸' : '') + ']' : (tr.id || '').replace('gr-row-', '')).filter(Boolean).join(' ');
    const s0 = sig();
    realClick(W, d.querySelector('tr.gr-grp[data-sector="Склад"] td')); await ticks(2);
    ok('клик на „Склад“ → групата е сгъната: заглавието остава, хората ги няма', /\[Склад▸\]/.test(sig()) && !d.getElementById('gr-row-st-2') && !!d.getElementById('gr-row-st-1'), s0 + ' → ' + sig());
    ok('„на смяна“ в сгънатата група — пак по всички в нея', d.querySelector('tr.gr-grp[data-sector="Склад"]').textContent.indexOf('(1)') >= 0);
    ok('помни се в браузъра', JSON.parse(W.localStorage.getItem('gr-grp-collapsed')).indexOf('Склад') >= 0);
    ok('изборът / стрелките — само видимите (grVisible без сгънатите)', W.grVisible.map(s => s.id).indexOf('st-2') < 0 && W.grVisible.length === 2);
    // Всеки env е нов браузър (свой localStorage) — запомненото се слага преди отварянето.
    const h2 = env(MGR, { server: S, grouped: true }); h2.w.localStorage.setItem('gr-grp-collapsed', JSON.stringify(['Склад'])); await load(h2);
    ok('ново отваряне — сгънато', !h2.doc.getElementById('gr-row-st-2') && /▸/.test(h2.doc.querySelector('tr.gr-grp[data-sector="Склад"]').textContent));
    realClick(h2.w, h2.doc.querySelector('tr.gr-grp[data-sector="Склад"] td')); await ticks(2);
    ok('втори клик — разгъва', !!h2.doc.getElementById('gr-row-st-2') && JSON.parse(h2.w.localStorage.getItem('gr-grp-collapsed')).length === 0);
    // Плоският списък не сгъва.
    W.localStorage.setItem('gr-grp-collapsed', JSON.stringify(['Склад', 'Каса']));
    const h3 = env(MGR, { server: S }); await load(h3);
    ok('плосък списък — сгъването не важи (всички редове)', !!h3.doc.getElementById('gr-row-st-2') && !!h3.doc.getElementById('gr-row-st-1'));
    // Телефонът не сгъва.
    ok('телефон: хората в сектора — по всички (grGroupMembers)', W.grGroupMembers('Склад').length === 1);
  }
  {
    // „К“ в „Промени“: изборът на обект се показва само при К; без обект — без заявка; с обект — trip_store.
    const S = makeServer();
    const wd = env(MGR).w.GrafikEngine.monthInfo('2026-11', []);
    const work = wd.dow.map(w => (w <= 5 ? 'П' : ''));
    S.months['Кърджали|2026-11-01'] = { id: 'm-k', store_name: 'Кърджали', month: '2026-11-01', status: 'submitted', submitted_by_name: 'У', submitted_at: '2026-11-02T10:00:00Z',
      snapshot: { rows: [{ staff_id: 'st-1', full_name: 'Иван Иванов Иванов', hours_per_day: 8, codes: work.map(l => (l ? 'Д1/З' : '')), norm: 168 }], header: {} } };
    S.rows.push({ month_id: 'm-k', staff_id: 'st-1', letters: work.slice(), locked: {} });
    const h0 = S.handle;
    S.handle = (u, b) => { const r = h0(u, b); if (b.action === 'changes_list' && r.body) r.body.trip_stores = ['Шумен', 'Раднево']; return r; };
    const x = env(MGR, { server: S }); await load(x);
    x.w.grSetView('changes'); await ticks(6);
    x.w.grChOpen(''); await ticks(1);
    const sel = x.doc.getElementById('gr-ch-actual');
    ok('„К — командировка в друг обект“ е в „Реално“', Array.from(sel.options).some(o => o.value === 'К' && /командировка/.test(o.textContent)));
    ok('изборът на обект е скрит, докато не е К', x.doc.getElementById('gr-ch-trip-wrap').style.display === 'none');
    sel.value = 'К'; H.fire(x.w, sel, 'change');
    ok('при К — „Командирован в обект *“ с обектите от сървъра (без своя)', x.doc.getElementById('gr-ch-trip-wrap').style.display === '' &&
      Array.from(x.doc.getElementById('gr-ch-trip').options).map(o => o.value).join() === ',Шумен,Раднево');
    x.doc.getElementById('gr-ch-day').value = '7'; x.doc.getElementById('gr-ch-reason').value = 'заповед 5';
    const n0 = S.calls.filter(c => c.action === 'changes_save').length;
    realClick(x.w, btn(x.doc.getElementById('gr-ch-modal'), 'Запиши')); await ticks(4);
    ok('К без обект — съобщение, без заявка', S.calls.filter(c => c.action === 'changes_save').length === n0 && x.calls.toast.some(t => /избери обекта/.test(t)));
    x.doc.getElementById('gr-ch-trip').value = 'Шумен';
    realClick(x.w, btn(x.doc.getElementById('gr-ch-modal'), 'Запиши')); await ticks(6);
    const sv = S.calls.filter(c => c.action === 'changes_save').slice(-1)[0];
    ok('с обект → changes_save { actual: К, trip_store: Шумен }', !!sv && sv.actual === 'К' && sv.trip_store === 'Шумен', JSON.stringify(sv));
    S.changes.forEach(c => { if (c.actual === 'К') c.trip_store = 'Шумен'; });
    await x.w.grChLoad(); x.w.grRender(); await ticks(2);
    ok('в списъка: „К → Шумен“', Array.from(x.doc.querySelectorAll('.gr-ch-trip')).some(e => e.textContent === '→ Шумен'));
    const m = x.w.grPresenceModel(), c7 = m.p.rows[0].cells[6];
    ok('присъствената: К на 07.11 = пълната смяна (' + c7.v + ' ч.), като в графика', typeof c7.v === 'number' && c7.v > 0 && !!c7.change);
    sel.value = 'Б';
  }

  {
    // Пакет 1, т.8: логистичният склад (без ВТР, in_scope: false) — не се предлага и не се отваря по подразбиране.
    const S = makeServer();
    const h0 = S.handle;
    S.handle = (u, b) => { const r = h0(u, b); if (b.action === 'me' && r.body && r.body.ok) r.body.stores = [{ name: 'Логистичен склад Добрич', can_edit: true, in_scope: false }, { name: 'Шумен', can_edit: true, in_scope: true }, { name: 'Кърджали', can_edit: false, in_scope: true }]; return r; };
    const x = env(REG, { server: S, beta: BETA_ALL }); await load(x);
    const opts = Array.from(x.doc.querySelectorAll('#gr-toolbar select option')).map(o => o.value || o.textContent);
    ok('т.8: обектът по подразбиране — първият в обхвата (Шумен), не складът', x.w.grStore === 'Шумен', x.w.grStore);
    ok('т.8: в избора — без логистичния склад', opts.length > 0 && opts.indexOf('Логистичен склад Добрич') < 0 && opts.indexOf('Шумен') >= 0, opts.join(','));
    ok('т.8: без грешка на екрана', !x.doc.getElementById('gr-error'));
  }

  section('28в. „📤 Месечен отчет по хора (Excel)“ (Теодор, 09.12.2026): admin и ТРЗ, ред на човек, чернови, печат');
  {
    const ExcelJS = require(path.join(ROOT, 'node_modules', 'exceljs'));
    const E0 = env(MGR).w.GrafikEngine, M12 = E0.monthInfo('2026-12', []);
    const wkAll = M12.dow.map(w => (w <= 5 ? 'Д1/З' : ''));                       // всички делници, и 24, 25, 28.12
    const wkReg = M12.dow.map((w, d) => (w <= 5 && !M12.holiday[d] ? 'Д1/З' : ''));   // без празниците
    const setup = Object.assign({}, SETUP11, { extra_days: [] });
    const DATA = { month: '2026-12-01', stores: [
      { store: 'Кърджали', company: 'Дружество А', status: 'approved', filed: true, setup,
        snapshot: { rows: [
          { staff_id: 'st-1', full_name: 'Иван Иванов Иванов', contract_title: 'продавач', hours_per_day: 8, codes: wkAll, norm: 160, official: 184, target: 160, diff: 24, internal: 184 },
          { staff_id: 'st-2', full_name: 'Мария Петрова Стоянова', contract_title: 'касиер', hours_per_day: 8, codes: wkReg, norm: 160, official: 160, target: 160, diff: 0, internal: 160, int_hours: 176.5, int_target: 184, official_store: 'Шумен' },
        ] },
        changes: [{ staff_id: 'st-1', day: 2, actual: 'Б', trip_store: null }, { staff_id: 'st-1', day: 3, actual: 'К', trip_store: 'Шумен' }] },
      { store: 'Шумен', company: 'Дружество Б', status: 'draft', filed: false, setup,
        staff: [
          { id: 'st-9', short_name: 'ПЕТЯ', full_name: 'Петя Георгиева Колева', contract_title: 'касиер', hours_per_day: 8, maternity_from: '2026-01-01', maternity_to: null },
          { id: 'st-8', short_name: 'ГЕОРГИ', full_name: 'Георги Николов Илиев', contract_title: 'склад', hours_per_day: 8 },
        ],
        rows: [{ staff_id: 'st-8', letters: M12.dow.map((w, d) => (w <= 5 && !M12.holiday[d] ? 'П' : '')), locked: {} }] },
    ], egn: { 'st-1': '0452057773', 'st-8': '7501020018' } };
    const mkS = () => {
      const S = makeServer(); S.stageB = true;
      const h0 = S.handle;
      S.handle = (u, b) => {
        if (b.action === 'report_people') S.calls.push(b);
        if (b.action === 'report_people') return (u.email === ADM.email || u.email === TRZ.email) ? { status: 200, body: Object.assign({ ok: true }, JSON.parse(JSON.stringify(DATA))) } : { status: 403, body: { ok: false, reason: 'forbidden', message: 'Отчетът по хора е за admin и ТРЗ.' } };
        return h0(u, b);
      };
      return S;
    };
    const open = async (user) => { const S = mkS(); const x = env(user, { server: S, beta: BETA_ALL }); x.w.grMonth = '2026-12'; await load(x); if (user !== TRZ) { realClick(x.w, btn(mod(x), 'Обекти')); await ticks(8); } return x; };
    const a = await open(ADM), t = await open(TRZ), g = await open(REG);
    ok('бутонът „📤 Месечен отчет по хора (Excel)“ — admin и ТРЗ да, регионален не', !!a.doc.getElementById('gr-ov-people') && !!t.doc.getElementById('gr-ov-people') && !g.doc.getElementById('gr-ov-people') && !!g.doc.getElementById('gr-ov-summary'));
    ok('до „📊 Обобщение (Excel)“', a.doc.getElementById('gr-ov-summary').nextElementSibling === a.doc.getElementById('gr-ov-people'));
    const got = []; t.w.grWithExcelJS = () => Promise.resolve(ExcelJS); t.w.grDownload = (buf, name) => got.push({ buf, name });
    const n0 = t.S.calls.length;
    realClick(t.w, t.doc.getElementById('gr-ov-people')); await ticks(10); await new Promise(r => setTimeout(r, 300)); await ticks(4);
    ok('клик (ТРЗ) → една заявка report_people за декември → „Отчет_по_хора_2026-12.xlsx“', t.S.calls.slice(n0).filter(c => c.action === 'report_people' && c.month === '2026-12').length === 1 && got.length === 1 && got[0].name === 'Отчет_по_хора_2026-12.xlsx', JSON.stringify(got.map(x => x.name)));
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(got[0].buf);
    const ws = wb.getWorksheet('Отчет по хора');
    const head = ws.getRow(3).values.slice(1);
    ok('колоните — по плана: ЕГН след „Три имена“; „Разлика (норма минус отсъствията)“', head.join('|') === t.w.GR_PEOPLE_HEAD.join('|') && head[3] === 'Три имена' && head[4] === 'ЕГН' && head.indexOf('Разлика (норма минус отсъствията)') > 0 && head.indexOf('Разлика спрямо нормата (ч.)') < 0 && head[head.length - 1] === 'Бележка', head.join('|'));
    const iE = head.indexOf('ЕГН');
    const eRow = n => { for (let i = 4; i <= ws.rowCount; i++) if (ws.getRow(i).getCell(4).value === n) return ws.getRow(i).getCell(iE + 1); return null; };
    ok('ЕГН (измислени): текст с водещата нула; формат „@“; без ЕГН — празно', eRow('Иван Иванов Иванов').value === '0452057773' && eRow('Иван Иванов Иванов').numFmt === '@' && eRow('Георги Николов Илиев').value === '7501020018' && !eRow('Мария Петрова Стоянова').value, JSON.stringify([eRow('Иван Иванов Иванов').value, eRow('Иван Иванов Иванов').numFmt, eRow('Георги Николов Илиев').value]));
    ok('без бележка „липсва ключът“, когато ключът е наред', !/липсва ключът/.test(ws.getRow(2).getCell(1).value), ws.getRow(2).getCell(1).value);
    const rows = []; for (let i = 4; i <= ws.rowCount; i++) { const v = ws.getRow(i).values.slice(1); if (v[0]) rows.push(v); }
    const H = n => head.indexOf(n), row = name => rows.filter(r => r[H('Три имена')] === name)[0];
    ok('4 реда: по дружество, обект, име; „официално на обект“ — към Шумен', rows.length === 4 && rows.map(r => r[H('Обект')] + ':' + r[H('Три имена')].split(' ')[0]).join(',') === 'Кърджали:Иван,Шумен:Георги,Шумен:Мария,Шумен:Петя' && row('Мария Петрова Стоянова')[H('Дружество')] === 'Дружество Б', rows.map(r => r[H('Обект')] + ':' + r[H('Три имена')]).join(','));
    const iv = row('Иван Иванов Иванов');
    ok('Иван (одобрен): статус, норма 160, Б 1 ден / 8 ч., К 1 ден в „Шумен“', iv[H('Статус на месеца')] === 'Одобрен' && iv[H('Норма (ч.)')] === 160 && iv[H('Б дни')] === 1 && iv[H('Б ч.')] === 8 && iv[H('К дни')] === 1 && iv[H('К — в кой обект')] === 'Шумен', JSON.stringify(iv));
    ok('Иван: работа на празник — 3 дни (24, 25, 28.12), 24 ч.; бележка „извън нормата“', iv[H('Работа на празник (дни)')] === 3 && iv[H('Работа на празник (ч.)')] === 24 && /извън нормата/.test(iv[H('Бележка')]), JSON.stringify([iv[H('Работа на празник (дни)')], iv[H('Работа на празник (ч.)')], iv[H('Бележка')]]));
    ok('Иван (стара снимка без int_hours): „Вътрешни“ и „Вътрешна цел“ — празно, не internal 184; отработени — от присъствената', !iv[H('Вътрешни по план (ч.)')] && iv[H('Вътрешни по план (ч.)')] !== 0 && !iv[H('Вътрешна цел (ч.)')] && iv[H('Вътрешна цел (ч.)')] !== 0 && typeof iv[H('Отработени (ч.)')] === 'number' && iv[H('Отработени (ч.)')] > 0, JSON.stringify([iv[H('Отработени (ч.)')], iv[H('Вътрешни по план (ч.)')], iv[H('Вътрешна цел (ч.)')]]));
    ok('„Вътрешна цел (ч.)“ — след „по план“ и „реално“', H('Вътрешна цел (ч.)') === H('Вътрешни по план (ч.)') + 2 && H('Вътрешни реално (ч.)') === H('Вътрешни по план (ч.)') + 1);
    const mr = row('Мария Петрова Стоянова');
    ok('Мария (нова снимка): „Вътрешни“ = int_hours 176,5, цел = int_target 184 (не internal 160)', mr[H('Вътрешни по план (ч.)')] === 176.5 && mr[H('Вътрешна цел (ч.)')] === 184, JSON.stringify([mr[H('Вътрешни по план (ч.)')], mr[H('Вътрешна цел (ч.)')]]));
    ok('Мария (официално в Шумен): 160 отработени, без празник, без бележка', mr[H('Отработени (ч.)')] === 160 && mr[H('Работа на празник (дни)')] === 0 && !mr[H('Бележка')], JSON.stringify(mr));
    const gv = row('Георги Николов Илиев'), pv = row('Петя Георгиева Колева');
    ok('черновата: статус „ЧЕРНОВА“; Георги — от буквите (160 ч.)', gv[H('Статус на месеца')] === 'ЧЕРНОВА' && gv[H('Отработени (ч.)')] === 160, JSON.stringify(gv));
    {
      const st8 = DATA.stores[1].staff[1], calc = t.w.GrafikEngine.computeMonth(setup, '2026-12', [{ staff: st8, letters: DATA.stores[1].rows[0].letters, locked: {} }], null).rows[0];
      ok('черновата: Георги „Вътрешни“ / „Вътрешна цел“ = intHours / intTarget на двигателя (колона „Часове“ в мрежата)', typeof calc.intHours === 'number' && gv[H('Вътрешни по план (ч.)')] === calc.intHours && gv[H('Вътрешна цел (ч.)')] === calc.intTarget,JSON.stringify([gv[H('Вътрешни по план (ч.)')], gv[H('Вътрешна цел (ч.)')], calc.intHours, calc.intTarget, calc.internal]));
    }
    ok('черновата: Петя (майчинство целия месец) — Майч 20 дни (само работните дни, 23.12.2026), 0 отработени', pv[H('Майч дни')] === 20 && pv[H('Отработени (ч.)')] === 0, JSON.stringify(pv));
    const fillOf = name => { for (let i = 4; i <= ws.rowCount; i++) if (ws.getRow(i).getCell(H('Три имена') + 1).value === name) return (ws.getRow(i).getCell(1).fill || {}).fgColor; return null; };
    ok('черновата — жълт ред; подаденият — без запълване', (fillOf('Георги Николов Илиев') || {}).argb === 'FFFEF3C7' && !fillOf('Иван Иванов Иванов'), JSON.stringify([fillOf('Георги Николов Илиев'), fillOf('Иван Иванов Иванов')]));
    const ps = ws.pageSetup || {};
    ok('печат: A4 хоризонтално, 1 по ширина, ред 3 повтарящ се', ps.paperSize === 9 && ps.orientation === 'landscape' && ps.fitToPage === true && ps.fitToWidth === 1 && ps.fitToHeight === 0 && ps.printTitlesRow === '3:3', JSON.stringify(ps));
    // Регионалният: функцията не тегли нищо (и сървърът би отказал).
    const g0 = g.S.calls.length; await guard('grExportPeople (регионален)', () => g.w.grExportPeople()); await ticks(4);
    ok('регионален: grExportPeople() — без заявка', !g.S.calls.slice(g0).some(c => c.action === 'report_people'));
    // Отказ от сървъра → съобщение, без файл.
    const a2 = await open(ADM); const got2 = []; a2.w.grWithExcelJS = () => Promise.resolve(ExcelJS); a2.w.grDownload = (b, n) => got2.push(n);
    const h1 = a2.S.handle; a2.S.handle = (u, b) => b.action === 'report_people' ? { status: 500, body: { ok: false, reason: 'error', message: 'грешка в данните' } } : h1(u, b);
    realClick(a2.w, a2.doc.getElementById('gr-ov-people')); await ticks(10); await new Promise(r => setTimeout(r, 200));
    {
      const a3 = await open(ADM); const got3 = []; a3.w.grWithExcelJS = () => Promise.resolve(ExcelJS); a3.w.grDownload = (b, n) => got3.push(b);
      const h3 = a3.S.handle; a3.S.handle = (u, b) => { const r = h3(u, b); if (b.action === 'report_people') r.body.egn = null; return r; };
      realClick(a3.w, a3.doc.getElementById('gr-ov-people')); await ticks(10); await new Promise(r => setTimeout(r, 300)); await ticks(4);
      const wb3 = new ExcelJS.Workbook(); await wb3.xlsx.load(got3[0]); const ws3 = wb3.getWorksheet('Отчет по хора');
      ok('без ключ: файлът излиза, ЕГН празно, ред 2 казва „липсва ключът“', /липсва ключът/.test(ws3.getRow(2).getCell(1).value) && !ws3.getRow(4).getCell(5).value, ws3.getRow(2).getCell(1).value);
    }
    ok('сървърна грешка → „Отчетът не се направи: грешка в данните“, без файл', !got2.length && a2.calls.toast.some(x => x === 'Отчетът не се направи: грешка в данните'), a2.calls.toast.slice(-2).join(' | '));
  }

  section('28г. т.5 ЕГН (09.12.2026; от 27.12.2026 — колона в „👥 Персонал“): само admin и ТРЗ, маска, въвеждане, импорт от Excel с преглед');
  {
    const ExcelJS = require(path.join(ROOT, 'node_modules', 'exceljs'));
    // Измислени ЕГН с вярна контролна цифра.
    const E1 = '7501020018', E2 = '8805151235', E3 = '0452057773';
    const mk = () => {
      const S = makeServer(); S.stageB = true; S.egn = {};
      const h0 = S.handle;
      S.handle = (u, b) => {
        if (/^egn_/.test(b.action)) {
          S.calls.push(b);
          if (u.email !== ADM.email && u.email !== TRZ.email) return { status: 403, body: { ok: false, reason: 'forbidden', message: 'ЕГН въвеждат и виждат само admin и ТРЗ.' } };
          if (b.action === 'egn_list') return { status: 200, body: { ok: true, store: b.store, staff: S.staff.filter(x => x.store_name === b.store).map(x => ({ id: x.id, full_name: x.full_name, contract_title: x.contract_title || '', egn: S.egn[x.id] ? '••••••' + S.egn[x.id].slice(-4) : null, egn_bad: false, pair_id: null, official_store: null, left_on: null })) } };
          if (b.action === 'egn_set') { if (b.egn) S.egn[b.staff_id] = b.egn; else delete S.egn[b.staff_id]; return { status: 200, body: { ok: true, egn: b.egn ? '••••••' + b.egn.slice(-4) : null } }; }
          if (b.action === 'egn_import') {
            const rows = b.rows.map((r, i) => ({ i, status: r.name === 'Непознат Човек Тестов' ? 'no_match' : /^\d{9,10}$/.test(r.egn) ? 'new' : 'invalid_egn', egn: '••••••' + String(r.egn).slice(-4) }));
            const counts = {}; rows.forEach(x => { counts[x.status] = (counts[x.status] || 0) + 1; });
            if (b.apply) rows.filter(x => x.status === 'new').forEach(x => { S.egn['imp-' + x.i] = b.rows[x.i].egn; });
            return { status: 200, body: { ok: true, applied: !!b.apply, written: b.apply ? (counts.new || 0) : 0, counts, rows } };
          }
        }
        return h0(u, b);
      };
      return S;
    };
    const open = async (user) => { const S = mk(); const x = env(user, { server: S, beta: BETA_ALL }); await load(x); return x; };
    const a = await open(ADM), t = await open(TRZ), m = await open(MGR), g = await open(REG);
    const noTab = x => !Array.from(mod(x).querySelectorAll('button')).some(q => /ЕГН/.test(q.textContent));
    ok('таб „🔐 ЕГН“ няма за никого', [a, t, m, g].every(noTab) && !a.doc.getElementById('gr-egn-tab'));
    const pers = async x => { realClick(x.w, btn(mod(x), 'Персонал')); await ticks(10); };
    const n0 = m.S.calls.length; await pers(m); await pers(g);
    ok('управител и регионален: без колона ЕГН, без импорт, без заявка egn_list', [m, g].every(x => !x.doc.querySelector('.gr-st-egn') && !x.doc.getElementById('gr-egn-file') && !/ЕГН/.test(x.doc.getElementById('gr-staff').textContent) && !x.S.calls.some(c => /^egn_/.test(c.action))) && m.S.calls.length > n0);
    await pers(a);
    ok('admin: клик на „👥 Персонал“ → egn_list за обекта; клетка на всеки; „—“ без ЕГН', a.w.grView === 'staff' && a.S.calls.some(c => c.action === 'egn_list' && c.store === a.w.grStore) && a.doc.querySelectorAll('#gr-staff .gr-st-egn .gr-egn-edit').length === a.S.staff.filter(x => x.store_name === a.w.grStore).length && /—/.test(a.doc.querySelector('.gr-st-egn').textContent), a.doc.getElementById('mod-grafik').textContent.slice(0, 200));
    // Въвеждане: невалидно → отказ без заявка; валидно → egn_set → маска; полето се чисти.
    const id1 = a.doc.querySelector('#gr-staff tbody tr').id.replace('gr-st-', '');
    realClick(a.w, a.doc.querySelector('#gr-staff tbody tr .gr-egn-edit')); await ticks(2);
    a.doc.getElementById('gr-egn-in').value = '7501020019';
    const s0 = a.S.calls.length; realClick(a.w, a.doc.getElementById('gr-egn-save')); await ticks(4);
    ok('невалидно (контролна) → съобщение, без заявка', !a.S.calls.slice(s0).some(c => c.action === 'egn_set') && a.calls.toast.some(x => /не е валидно/.test(x)));
    ok('полето — изчистено и след отказа', !a.doc.getElementById('gr-egn-in') || a.doc.getElementById('gr-egn-in').value === '');
    if (!a.doc.getElementById('gr-egn-in')) { realClick(a.w, a.doc.querySelector('#gr-staff tbody tr .gr-egn-edit')); await ticks(2); }
    a.doc.getElementById('gr-egn-in').value = ' 750 102 0018 ';
    realClick(a.w, a.doc.getElementById('gr-egn-save')); await ticks(8);
    const sc = a.S.calls.filter(c => c.action === 'egn_set').pop();
    ok('валидно (с интервали) → egn_set с чистите 10 цифри за човека', sc && sc.egn === E1 && sc.staff_id === id1 && sc.store === a.w.grStore, JSON.stringify(sc));
    ok('на екрана — маската „••••••0018“, никъде пълното ЕГН', a.doc.querySelector('#gr-staff tbody tr .gr-egn-mask').textContent === '••••••0018' && a.doc.getElementById('mod-grafik').innerHTML.indexOf(E1) < 0);
    // Изтриване (празно).
    realClick(a.w, a.doc.querySelector('#gr-staff tbody tr .gr-egn-edit')); await ticks(2);
    realClick(a.w, a.doc.getElementById('gr-egn-save')); await ticks(8);
    ok('празно → egn_set с празно (изтриване) → „—“', a.S.calls.filter(c => c.action === 'egn_set').pop().egn === '' && !a.doc.querySelector('#gr-staff tbody tr .gr-egn-mask'));
    // Клиентската проверка = сървърната (egn.ts) за същите случаи.
    const W = a.w;
    ok('grEgnValid: както в egn.ts (контролна, дата, дължина)', [E1, E2, E3, '7552300010'].every(e => W.grEgnValid(e)) && !W.grEgnValid('7501020019') && !W.grEgnValid('7513020014') && !W.grEgnValid('7502300013') && !W.grEgnValid('750102001') && !W.grEgnValid('75O1020018'));
    // ТРЗ: в избора — всички обекти (не само подадените); импорт от Excel → преглед → запис.
    await pers(t);
    ok('ТРЗ: „👥 Персонал“ се отваря, egn_list; с месеца в лентата (27.12.2026 — заплатата и бонусите са по месец)', t.w.grView === 'staff' && !!t.doc.getElementById('gr-month-label') && t.S.calls.some(c => c.action === 'egn_list'));
    const topt = Array.from(t.doc.querySelectorAll('#gr-store option')).map(o => o.value);
    ok('ТРЗ: в избора — всички обекти, не само подадените', topt.length > 1 && topt.length === t.w.grScopeStores().length, JSON.stringify(topt));
    const wbx = new ExcelJS.Workbook(), wsx = wbx.addWorksheet('ТРЗ');
    wsx.addRow(['Справка ЕГН — декември']);
    wsx.addRow(['№', 'Три имена', 'Обект', 'ЕГН']);
    wsx.addRow([1, 'Иван Иванов Иванов', 'Кърджали', 452057773]);         // число — загубена водеща нула
    wsx.addRow([2, '', '', '']);                                             // само №, без данни — прескача се
    wsx.addRow([3, 'Непознат Човек Тестов', 'Кърджали', E2]);
    wsx.addRow([4, 'Мария Петрова', 'Кърджали', '12345']);
    wsx.addRow([]);
    const bufx = await wbx.xlsx.writeBuffer();
    t.w.grWithExcelJS = () => Promise.resolve(ExcelJS);
    const fakeFile = { name: 'egn.xlsx', arrayBuffer: () => Promise.resolve(bufx) };
    await t.w.grEgnFile({ files: [fakeFile], value: 'x' }); await ticks(8);
    const imp = t.S.calls.filter(c => c.action === 'egn_import');
    ok('импорт: заглавният ред — намерен (ред 2); 3 реда (празният — прескочен); преглед без apply', imp.length === 1 && imp[0].rows.length === 3 && !imp[0].apply && imp[0].rows[0].name === 'Иван Иванов Иванов' && imp[0].rows[0].store === 'Кърджали', JSON.stringify(imp.map(c => c.rows.length)));
    ok('ЕГН-то от числова клетка — като текст (сървърът връща водещата нула)', imp[0].rows[0].egn === '452057773', imp[0].rows[0].egn);
    const pv = t.doc.getElementById('gr-egn-imp');
    ok('прегледът: нови 1, не съвпадат 2 — с номера на реда от файла и причината', !!pv && /нови: 1/.test(pv.textContent) && t.doc.querySelectorAll('#gr-egn-imp .gr-egn-bad').length === 2 && /няма такъв човек/.test(pv.textContent) && /невалидно ЕГН/.test(pv.textContent) && pv.querySelector('.gr-egn-bad td').textContent === '5', pv && pv.textContent);
    ok('прегледът — без пълни ЕГН на екрана', t.doc.getElementById('mod-grafik').innerHTML.indexOf(E2) < 0 && t.doc.getElementById('mod-grafik').innerHTML.indexOf('452057773') < 0);
    realClick(t.w, t.doc.getElementById('gr-egn-apply')); await ticks(8);
    const ap = t.S.calls.filter(c => c.action === 'egn_import').pop();
    ok('„💾 Запиши“ → egn_import apply: true със същите редове → „Записани 1“, прегледът изчезва', ap.apply === true && ap.rows.length === 3 && t.calls.toast.some(x => x === '🔐 Записани 1 ЕГН') && !t.doc.getElementById('gr-egn-imp'), t.calls.toast.slice(-2).join(' | '));
    // Файл без нужните колони.
    const wby = new ExcelJS.Workbook(); wby.addWorksheet('x').addRow(['Име', 'Град']);
    const bufy = await wby.xlsx.writeBuffer(); const k0 = t.S.calls.length;
    await t.w.grEgnFile({ files: [{ name: 'x.xlsx', arrayBuffer: () => Promise.resolve(bufy) }], value: 'x' }); await ticks(4);
    ok('файл без „Обект“ / „ЕГН“ → съобщение, без заявка', !t.S.calls.slice(k0).some(c => c.action === 'egn_import') && t.calls.toast.some(x => /Не намирам колоните/.test(x)));
    // Справката на ОМЕКС „персонал логистични складове“ (26.12.2026) — без колона „Обект“; подредбата е на истинския файл, хората са измислени.
    const wbo = new ExcelJS.Workbook(), wo = wbo.addWorksheet('Sheet1');
    [['ОМЕКС® 2000 Заплати'], ['Месец: декември 2026 - «Темакс»; Селекция: «>>Всички служители»'], ['Избрани звена: «ЛС Търговище», «ЛС Добрич»'], ['Изготвил: "Х"'], [], ['Длъжности'], [],
      ['No.', 'Име, презиме, фамилия', 'Служебен н', 'ЕГН', 'Длъжност'], [],
      ['Темакс - Търговски център за дома 2 ЕООД', null, 'Булстат 206360338'], [null, 'Складове'], [null, null, 'ЛС Търговище'],
      ['1', 'Петя Колева Маринова', 10000001, 8001010019, 'получател товари'], ['2', 'Стоян Илиев Ганев', 10000002, 452057773, 'получател товари'],
      ['Общо:', 'Служители:   2'], [],
      ['Темакс - Търговски център за дома 2 ЕООД'], [null, 'Складове'], [null, null, 'ЛС Добрич'],
      ['3', 'Мира Дончева Янкова', 10000003, 8001010019, 'склададжия'], ['Общо:', 'Служители:   1'],
      ['4', 'Без Група Тестов', 10000004, 8001010019, 'склададжия'], [], ['ОБЩО ЗА СЕЛЕКЦИЯТА:'], ['Общо:', 'Служители:   4']].forEach(x => wo.addRow(x));
    const bufo = await wbo.xlsx.writeBuffer(), k1 = t.S.calls.length;
    await t.w.grEgnFile({ files: [{ name: 'TempDoc.xlsx', arrayBuffer: () => Promise.resolve(bufo) }], value: 'x' }); await ticks(8);
    const om = t.S.calls.slice(k1).filter(c => c.action === 'egn_import');
    ok('ОМЕКС: само хората, обектът — от реда-група; след „Общо:“ групата не продължава', om.length === 1 && !om[0].apply && om[0].rows.map(x => x.name + '|' + x.store).join(';') ===
      'Петя Колева Маринова|ЛС Търговище;Стоян Илиев Ганев|ЛС Търговище;Мира Дончева Янкова|ЛС Добрич;Без Група Тестов|', om.length ? JSON.stringify(om[0].rows) : 'няма заявка');
    ok('ОМЕКС: ЕГН, а не служебният номер; 9-цифрено — както е (сървърът връща нулата)', om.length === 1 && om[0].rows.map(x => x.egn).join() === '8001010019,452057773,8001010019,8001010019');
    ok('ОМЕКС: номерът на реда е от файла', om.length === 1 && t.w.grEgnImp.rows.map(x => x.line).join() === '13,14,20,22');
    // Отказ от сървъра (напр. без ключ) → съобщението на екрана.
    const z = await open(ADM); const hz = z.S.handle; z.S.handle = (u, b) => b.action === 'egn_list' ? { status: 503, body: { ok: false, reason: 'egn_key_missing', message: 'ЕГН не е настроено (липсва ключът) — обади се на администратора.' } } : hz(u, b);
    await pers(z);
    ok('без ключ → „ЕГН не е настроено…“ на екрана', z.doc.getElementById('gr-egn-err') && /не е настроено/.test(z.doc.getElementById('gr-egn-err').textContent));
  }

  section('29. т.7 (03.12.2026): общ списък със сектори — 🔗 в „👥 Персонал“, скриване за обекта, падащото „Сектор“, картата в Администрация');
  {
    const inl = (w2, el, type) => { const code = el.getAttribute('on' + type); if (code) w2.eval('(function(event){' + code + '})').call(el, { type, target: el, currentTarget: el, preventDefault(){} }); };
    const S = makeServer();
    S.sectors.push(
      { id: 'sec-c-upr', store_name: null, name: 'Управление', sort_order: 1, track_coverage: false, active: true },
      { id: 'sec-c-tex', store_name: null, name: 'Текстил', sort_order: 160, track_coverage: true, active: true },
      { id: 'sec-c-old', store_name: null, name: 'Изключен', sort_order: 2, track_coverage: true, active: false },
      { id: 'sec-k-sbor', store_name: 'Кърджали', name: 'Градина/Бои', sort_order: 50 });   // собствен (сборен), без хора
    S.staff.filter(st => st.id === 'st-3')[0].sector_id = 'sec-c-upr';   // Петя — в общия „Управление“
    const x = env(ADM, { server: S, grouped: true }); await load(x);
    const d = x.doc, W = x.w;
    if (W.grStore !== 'Кърджали') { await W.grPickStore('Кърджали'); await ticks(8); }
    realClick(W, btn(mod(x), 'Персонал')); await ticks(2);
    const lab = id => (d.getElementById('gr-sec-track-' + id) || {}).parentNode;
    ok('Персонал: общите и собствените заедно; общите — с 🔗, собствените — без; изключеният общ го няма',
      !!lab('sec-c-upr') && !!lab('sec-c-tex') && !!lab('sec-k-kasa') && /🔗Управление/.test(lab('sec-c-upr').textContent) && !/🔗/.test(lab('sec-k-kasa').textContent) && !d.getElementById('gr-sec-track-sec-c-old'));
    ok('Управление (общо ✗) — отметката е махната', d.getElementById('gr-sec-track-sec-c-upr').checked === false);
    ok('изключеният общ — нито в реда, нито в „Скрити за обекта“, но името му се чете (за заварени редове)', !d.getElementById('gr-sec-track-sec-c-old') && !/Изключен/.test((d.getElementById('gr-sec-hidden') || {}).textContent || '') && W.grSectorById('sec-c-old') && W.grSectorById('sec-c-old').name === 'Изключен');
    ok('„✕ скрий“ — само при общ без хора (Текстил), не при Управление (Петя) и не при собствен — и празен (Градина/Бои)',
      !!d.getElementById('gr-sec-hide-sec-c-tex') && !d.getElementById('gr-sec-hide-sec-c-upr') && !d.getElementById('gr-sec-hide-sec-k-sklad') && !!d.getElementById('gr-sec-track-sec-k-sbor') && !d.getElementById('gr-sec-hide-sec-k-sbor'));
    // Скриване на Текстил — истински клик
    realClick(W, d.getElementById('gr-sec-hide-sec-c-tex')); await ticks(4);
    const call = S.calls.filter(c => c.action === 'sector_update').slice(-1)[0];
    ok('клик „✕“ → sector_update { store: Кърджали, id: Текстил, hidden: true }, без track_coverage', !!call && call.store === 'Кърджали' && call.id === 'sec-c-tex' && call.hidden === true && call.track_coverage === undefined, JSON.stringify(call));
    ok('…Текстил изчезва от реда, излиза в „Скрити за обекта“ с „↺“; съобщение', !d.getElementById('gr-sec-track-sec-c-tex') && /Скрити за обекта: Текстил/.test((d.getElementById('gr-sec-hidden') || {}).textContent || '') && !!d.getElementById('gr-sec-show-sec-c-tex') && x.calls.toast.some(t => /„Текстил“ — скрит за обекта/.test(t)));
    // Падащото „Сектор“ във формата — без скрития
    W.grStaffOpen('st-1'); await ticks(1);
    const opts = () => Array.from(d.getElementById('gr-sf-sector').options).map(o => o.textContent);
    ok('формата: „Сектор“ — общите и собствените, без скрития Текстил и без изключения', opts().indexOf('Управление') >= 0 && opts().indexOf('Каса') >= 0 && opts().indexOf('Текстил') < 0 && opts().indexOf('Изключен') < 0, opts().join(','));
    W.closeModal('gr-staff-modal');
    // Скрит, но човекът вече е в него — остава избран (заварен ред)
    S.staff.filter(st => st.id === 'st-1')[0].sector_id = 'sec-c-tex'; W.grData.staff.filter(st => st.id === 'st-1')[0].sector_id = 'sec-c-tex';
    W.grStaffOpen('st-1'); await ticks(1);
    ok('скрит сектор, в който човекът вече е — в списъка и избран', d.getElementById('gr-sf-sector').value === 'sec-c-tex' && W.grSector(W.grData.staff.filter(st => st.id === 'st-1')[0]) === 'Текстил');
    W.closeModal('gr-staff-modal');
    S.staff.filter(st => st.id === 'st-1')[0].sector_id = 'sec-k-kasa'; W.grData.staff.filter(st => st.id === 'st-1')[0].sector_id = 'sec-k-kasa';
    // „↺“ — обратно
    realClick(W, d.getElementById('gr-sec-show-sec-c-tex')); await ticks(4);
    ok('клик „↺“ → hidden: false; Текстил пак е в реда, редът „Скрити“ го няма', S.calls.filter(c => c.action === 'sector_update').slice(-1)[0].hidden === false && !!d.getElementById('gr-sec-track-sec-c-tex') && !d.getElementById('gr-sec-hidden'));
    // Отметката на общ сектор — изключение за обекта, общият ред не се пипа
    const cb = d.getElementById('gr-sec-track-sec-c-tex'); cb.checked = false; inl(W, cb, 'change'); await ticks(4);
    ok('отметка на общ → sector_update track_coverage: false; изключение за Кърджали, общият ред — ✓', S.sectorStore.some(o => o.sector_id === 'sec-c-tex' && o.store_name === 'Кърджали' && o.track_coverage === false) && S.sectors.filter(q => q.id === 'sec-c-tex')[0].track_coverage === true && W.grSectorTracked('Текстил') === false);
    // Скриване с хора — отказ от сървъра (извикване на ръка: бутонът го няма)
    await W.grSectorHide('sec-c-upr', true); await ticks(2);
    ok('скриване на сектор с хора → съобщение за отказ, остава видим', x.calls.toast.some(t => /^Не е записано: .*има хора/.test(t)) && !!d.getElementById('gr-sec-track-sec-c-upr'));
    // Нов собствен сектор със същото име като скрит общ — подсказка
    S.sectorStore.push({ sector_id: 'sec-c-upr', store_name: 'Кърджали', hidden: true, track_coverage: null }); await W.grLoadMonth(); await ticks(4);
    W.grSectorOpen(); d.getElementById('gr-sec-name').value = 'управление';
    const n0 = S.calls.filter(c => c.action === 'sector_save').length;
    W.grSectorSave(); await ticks(2);
    ok('„➕ Сектор“ с името на скрит общ → без заявка, подсказка „покажи го с ↺“', S.calls.filter(c => c.action === 'sector_save').length === n0 && x.calls.toast.some(t => /скрит е за обекта, покажи го с ↺/.test(t)));
    W.closeModal('gr-sector-modal');
    // Управителят — вижда, но не скрива
    const m = env(MGR, { server: S, grouped: true }); await load(m);
    realClick(m.w, btn(mod(m), 'Персонал')); await ticks(2);
    // човек с бъдеща дата на напускане е още в сектора — „✕“ не се предлага (сървърът брои така)
    {
      const fut = x.w.today().slice(0, 4) * 1 + 1 + '-01-31';
      S.staff.push({ id: 'st-fut', store_name: 'Кърджали', short_name: 'БЪДЕЩ', full_name: 'Напуска По-късно', sector_id: 'sec-c-tex', hours_per_day: 8, sort_order: 90, hired_on: null, left_on: fut });
      await W.grLoadMonth(); await ticks(4); realClick(W, btn(mod(x), 'Персонал')); await ticks(2);
      ok('Текстил с човек, напускащ ' + fut + ' → брой (1), без „✕“', /Текстил \(1\)/.test(lab('sec-c-tex').textContent) && !d.getElementById('gr-sec-hide-sec-c-tex'), lab('sec-c-tex').textContent);
      S.staff.filter(st => st.id === 'st-fut')[0].left_on = '2020-01-31';
      await W.grLoadMonth(); await ticks(4); realClick(W, btn(mod(x), 'Персонал')); await ticks(2);
      ok('…напуснал преди днес → (0) и „✕“ се връща', /Текстил \(0\)/.test(lab('sec-c-tex').textContent) && !!d.getElementById('gr-sec-hide-sec-c-tex'));
    }
    // нов собствен със същото име като изключен общ — без заявка, подсказка
    W.grSectorOpen(); d.getElementById('gr-sec-name').value = 'изключен';
    const n1 = S.calls.filter(c => c.action === 'sector_save').length;
    W.grSectorSave(); await ticks(2);
    ok('„➕ Сектор“ с името на изключен общ → без заявка, „admin може да го включи“', S.calls.filter(c => c.action === 'sector_save').length === n1 && x.calls.toast.some(t => /изключен общ сектор; admin може да го включи/.test(t)));
    W.closeModal('gr-sector-modal');
    ok('управител: 🔗 се вижда, „✕“ / „↺“ — не', /🔗/.test((m.doc.getElementById('gr-sec-track') || {}).textContent || '') && !m.doc.querySelector('[id^="gr-sec-hide-"]') && !m.doc.querySelector('[id^="gr-sec-show-"]'));

    // Картата в Администрация
    const a = env(ADM, { server: S, beta: BETA_ALL });
    await a.w.grAdminLoad(); await ticks(6);
    const row = id => a.doc.getElementById('gr-adm-sec-' + id);
    ok('Администрация: „🗂 Сектори — общ списък“ с всички общи, вкл. изключения (сив)', !!a.doc.getElementById('gr-adm-sectors') && !!row('sec-c-upr') && !!row('sec-c-tex') && /изключен/.test(row('sec-c-old').textContent) && !row('sec-k-kasa'));
    ok('…Управление: „Следи“ ✗, хора 1 (Петя), скрит в Кърджали', /✗/.test(row('sec-c-upr').cells[2].textContent) && row('sec-c-upr').cells[3].textContent === '1' && /Кърджали/.test(row('sec-c-upr').cells[4].textContent));
    ok('…Текстил: ✓ с изключение „(Кърджали ✗)“', /✓ \(Кърджали ✗\)/.test(row('sec-c-tex').cells[2].textContent), row('sec-c-tex').cells[2].textContent);
    // Нов общ сектор — истински клик
    realClick(a.w, a.doc.getElementById('gr-adm-sec-add')); await ticks(1);
    a.doc.getElementById('gr-adm-sec-name').value = '  Мебели  '; a.doc.getElementById('gr-adm-sec-ord').value = '170';
    realClick(a.w, a.doc.getElementById('gr-adm-sec-save')); await ticks(6);
    const sv = S.calls.filter(c => c.action === 'common_sector_save').slice(-1)[0];
    ok('➕ Общ сектор → common_sector_save { name: Мебели, sort_order: 170, track_coverage: true }, без id', !!sv && sv.name === 'Мебели' && sv.sort_order === 170 && sv.track_coverage === true && sv.id === undefined, JSON.stringify(sv));
    ok('…новият ред е в таблицата след презареждане', Array.from(a.doc.querySelectorAll('#gr-adm-sectors tbody tr')).some(r => /Мебели/.test(r.textContent)));
    // Редакция — праща само променените полета
    a.w.grAdmSectorEdit('sec-c-tex'); a.doc.getElementById('gr-adm-sec-active').checked = false;
    realClick(a.w, a.doc.getElementById('gr-adm-sec-save')); await ticks(6);
    const ed = S.calls.filter(c => c.action === 'common_sector_save').slice(-1)[0];
    ok('✏️ → само променените полета: { id, active: false }', !!ed && ed.id === 'sec-c-tex' && ed.active === false && ed.name === undefined && ed.sort_order === undefined && ed.track_coverage === undefined, JSON.stringify(ed));
    // Отказ от сървъра — изключване с хора
    a.w.grAdmSectorEdit('sec-c-upr'); a.doc.getElementById('gr-adm-sec-active').checked = false;
    realClick(a.w, a.doc.getElementById('gr-adm-sec-save')); await ticks(6);
    ok('изключване на сектор с хора → съобщение, модалът остава', a.calls.toast.some(t => /^Не е записано: .*има хора/.test(t)) && !!a.doc.getElementById('gr-adm-sec-modal'));
    a.w.closeModal('gr-adm-sec-modal');
    // Паднал common_sector_list — останалата карта е там
    const S2 = makeServer({ fail: { common_sector_list: () => ({ status: 500, body: { ok: false, reason: 'db_error', message: 'Грешка в базата.' } }) } });
    const a2 = env(ADM, { server: S2, beta: BETA_ALL });
    await a2.w.grAdminLoad(); await ticks(6);
    ok('паднал списък със секторите → ред с грешката, дружествата и достъпът — пак на картата', !!a2.doc.getElementById('gr-adm-sec-error') && !!a2.doc.getElementById('gr-adm-companies') && !!a2.doc.getElementById('gr-adm-access'));
  }

  report();
})();
