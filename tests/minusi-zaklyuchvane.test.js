/* Минуси — заключване на попълнените и закритите редове (08.12.2026, сесия
   minusi-zaklyuchvane; писма на Миглена 07.12 — Шумен, Силистра; решения на
   Тенчо 08.12).

   Правилото е ЕДНО — mnRowEditable(r) — и го ползват и рисуването, и mnSave:
     · празен незакрит — обектът го попълва по всяко време;
     · попълнен незакрит (вкл. „под прага") — обектът го поправя само в деня
       на filled_at по Europe/Sofia; после — само за четене за всички;
     · закрит — за обекта винаги само за четене; коригира само admin при
       избран конкретен обект, без да пипа filled_by / filled_at;
     · попълнен незакрит — admin го коригира по всяко време при избран
       конкретен обект, без filled_by / filled_at (09.12.2026, сесия
       minusi-admin-i-sedmichen); празен незакрит — пак само обектът;
     · важи и за „Действие" / „Становище" (action);
     · „само непопълнени (N)" на офиса не брои закритите (решение А).

   Часовникът е закован на 08.12.2026 10:00 UTC (12:00 в София, зимно UTC+2).
   Фикстура, обект Шумен:
     A  M1  955, 01.12, празен                        → отключен (а)
     B  M2  попълнен днес 07:00 UTC                   → отключен (б)
     C  M3  попълнен вчера 09:00 UTC                  → заключен „07.12" (в)
     D  M4  955 + 956 — закрит, празен                → обект: заключен; admin: пише (г, д)
     E  M5  955 + 956 — закрит, попълнен вчера        → обект: заключен (г)
     F  M6  попълнен 07.12 23:30 UTC = 01:30 местно днес → отключен (ж)
     G  M7  попълнен 07.12 21:30 UTC = 23:30 местно вчера → заключен (ж)
     H1..H3  M8  повторение; H2 попълнен днес, H3 — вчера → action по правилото (з)

   Мутационна проверка (08.12.2026) — всеки вариант пуснат и паднал:
     M1 без проверката в mnSave (само рисуването)             → падат (в, г, д, е, з)
     M2 UTC вместо местна дата (toISOString().slice(0,10))    → падат (ж)
     M3 закритият не се заключва за обекта                    → падат (г)
     M4 accounting пуснат на закрит (mnIsCO вместо mnIsAdmin)  → падат (е)
     M5 „само непопълнени" на офиса брои закрития празен      → падат (N)
   Мутационна проверка (09.12.2026, admin по попълнен незакрит):
     M6 admin пуснат и на празен незакрит (без r.filled_at)   → падат (д: A)
     M7 admin пуснат и във „Всички обекти" (без mnStore≠ALL)  → падат (д: Всички C, D)
     M8 записът от admin пише filled_by / filled_at            → падат (д: C)
     M9 старият ред (admin не по незакрит)                     → падат (д: C, G)
   Пускане: node tests/minusi-zaklyuchvane.test.js . */
'use strict';

const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, fire, ok, section, report, ticks } = H;

function mv(id, material, posting, extra) {
  return Object.assign({ id: id, store_name: 'Шумен', plant: '5550', material: material, material_desc: 'ТЕСТ ' + material,
    mvt_type: '955', qty: 1, uom: 'БР', mat_doc: 'D' + id, doc_item: '1', doc_year: 2026, posting_date: posting,
    real_code: null, reason_id: null, employee_name: null, note: null, action: null, filled_by: null, filled_at: null }, extra || {});
}
const F = (ts, more) => Object.assign({ reason_id: 2, real_code: '111', employee_name: 'Иван', filled_by: 'Управител Шумен', filled_at: ts }, more || {});
const MOVS = [
  mv('A', 'M1', '2026-12-01'),
  mv('B', 'M2', '2026-12-02', F('2026-12-08T07:00:00Z')),
  mv('C', 'M3', '2026-12-03', F('2026-12-07T09:00:00Z')),
  mv('D', 'M4', '2026-11-20'),
  mv('D956', 'M4', '2026-11-25', { mvt_type: '956', qty: -1 }),
  mv('E', 'M5', '2026-11-21', F('2026-12-07T09:00:00Z')),
  mv('E956', 'M5', '2026-11-26', { mvt_type: '956', qty: -1 }),
  mv('Fb', 'M6', '2026-12-04', F('2026-12-07T23:30:00Z')),
  mv('G', 'M7', '2026-12-04', F('2026-12-07T21:30:00Z')),
  mv('H1', 'M8', '2026-12-01', F('2026-12-07T09:00:00Z')),
  mv('H2', 'M8', '2026-12-05', F('2026-12-08T08:00:00Z', { action: 'старо действие' })),
  mv('H3', 'M8', '2026-12-06', F('2026-12-07T09:00:00Z', { action: 'вчерашно' }))
];
const REASONS = [{ id: 2, label: 'последна бройка', active: true, sort: 2, requires_note: false, excluded_from_revision: false }];

function resp(status, body) {
  const t = body == null ? '' : JSON.stringify(body);
  return Promise.resolve({ ok: status < 300, status, json: () => t ? Promise.resolve(JSON.parse(t)) : Promise.reject(new SyntaxError('empty')), text: () => Promise.resolve(t) });
}
function install(h, db) {
  h.w.fetch = function (url, init) {
    const m = ((init && init.method) || 'GET').toUpperCase();
    const u = String(url);
    const tbl = (u.match(/\/rest\/v1\/([a-z_]+)/) || [])[1];
    const q = decodeURIComponent(u.split('?')[1] || '');
    if (m === 'PATCH') { db.patches.push({ tbl, q, body: JSON.parse(init.body) }); return resp(200, []); }
    if (m !== 'GET') return resp(405, { message: 'not in fake' });
    if (tbl === 'app_settings') return resp(200, [{ key: 'minus_stores', value: 'Шумен' }]);
    if (tbl === 'minus_plants') return resp(200, [{ plant: '5550', store_name: 'Шумен' }]);
    if (tbl === 'minus_reasons') return resp(200, REASONS);
    if (tbl === 'minus_uom_thresholds') return resp(200, []);
    if (tbl === 'minus_uploads') return resp(200, []);
    if (tbl === 'minus_movements') {
      if (/offset=[1-9]/.test(q)) return resp(200, []);
      return resp(200, db.movs.map(x => Object.assign({}, x)));
    }
    return resp(200, []);
  };
}
function pinClock(w, iso) {
  const RealDate = w.Date;
  const FIXED = new RealDate(iso).getTime();
  w.Date = class extends RealDate {
    constructor(...a) { if (a.length === 0) super(FIXED); else super(...a); }
    static now() { return FIXED; }
  };
}
const SU = { email: 'managershumen@temax.bg', display_name: 'Управител Шумен', role: 'manager', store_name: 'Шумен' };
const AD = { email: 'admin@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };
const AC = { email: 'acc@temax.bg', display_name: 'Счетоводство', role: 'accounting', store_name: 'Централен офис' };
const CT = { email: 'controlling@temax.bg', display_name: 'Контролинг', role: 'controlling', store_name: 'Централен офис' };
const J = x => JSON.stringify(x);

async function env(user, store) {
  const db = { movs: MOVS, patches: [] };
  const h = boot({ modules: ['revaluation.js', 'revisions.js', 'minusi.js'], user: user, data: {} });
  install(h, db);
  pinClock(h.w, '2026-12-08T10:00:00Z');
  h.toasts = [];
  const orig = h.w.toast;
  h.w.toast = (m, c) => { h.toasts.push({ m: m, c: c }); return orig(m, c); };
  h.w.mnOnlyUnfilled = false; h.w.mnOnlyOpen = false; h.w.mnOnlyPreoc = false; h.w.mnSearch = '';
  if (store) h.w.mnStore = store;
  await h.w.loadMinusi(); await ticks(8);
  return { h, db };
}
const row = (h, id) => h.w.document.getElementById('mn-row-' + id);
const saveBtn = (h, id) => { const r = row(h, id); return r ? Array.from(r.querySelectorAll('button')).filter(b => b.textContent.trim() === 'Запази')[0] || null : null; };
const inp = (h, p, id) => h.w.document.getElementById(p + id);
const lockTxt = (h, id) => { const r = row(h, id); const s = r && r.querySelector('.mn-lock'); return s ? s.textContent : ''; };
const RED = '#dc2626';
function setVal(h, el, v) { el.value = v; fire(h.w, el, 'change'); }
/* Директно извикване на обработчика — каквото би станало при стар DOM или
   ръчно в конзолата: червен toast и 0 PATCH. */
async function refused(h, db, id, label) {
  const n0 = db.patches.length, t0 = h.toasts.length;
  const res = await h.w.mnSave(id);
  const t = h.toasts.slice(t0);
  ok(label + ' — mnSave връща false', res === false, String(res));
  ok(label + ' — 0 PATCH', db.patches.length === n0, J(db.patches.slice(n0)));
  ok(label + ' — червен toast', t.length >= 1 && t[t.length - 1].c === RED, J(t));
}
function lockedFields(h, id, label) {
  const ids = ['mn-code-', 'mn-reason-', 'mn-emp-', 'mn-note-'];
  ok(label + ' — полетата са disabled', ids.every(p => inp(h, p, id) && inp(h, p, id).disabled), J(ids.map(p => inp(h, p, id) && inp(h, p, id).disabled)));
  ok(label + ' — без „Запази"', !saveBtn(h, id));
}

(async function main() {
  section('0. Часовникът');
  {
    const { h } = await env(SU);
    ok('днес по София = 2026-12-08', h.w.mnSofiaDay(new h.w.Date()) === '2026-12-08', h.w.mnSofiaDay(new h.w.Date()));
    ok('23:30 UTC 07.12 → 2026-12-08 по София', h.w.mnSofiaDay('2026-12-07T23:30:00Z') === '2026-12-08');
    ok('21:30 UTC 07.12 → 2026-12-07 по София', h.w.mnSofiaDay('2026-12-07T21:30:00Z') === '2026-12-07');
  }

  section('а) обект: празен незакрит ред от преди седмица → попълва се');
  {
    const { h, db } = await env(SU);
    ok('редът A е нарисуван', !!row(h, 'A'));
    ok('полетата са активни', !inp(h, 'mn-reason-', 'A').disabled && !inp(h, 'mn-code-', 'A').disabled);
    setVal(h, inp(h, 'mn-reason-', 'A'), '2');
    inp(h, 'mn-code-', 'A').value = '777';
    realClick(h.w, saveBtn(h, 'A'), 'Запази A');
    await ticks(6);
    const p = db.patches.filter(x => x.q.indexOf('id=eq.A') >= 0);
    ok('PATCH тръгна за A', p.length === 1, J(db.patches));
    ok('с причина 2 и код 777', p[0] && p[0].body.reason_id === 2 && p[0].body.real_code === '777', J(p[0]));
    ok('filled_by / filled_at се пишат (обектът)', p[0] && p[0].body.filled_by === 'Управител Шумен' && /^2026-12-08T10:00/.test(p[0].body.filled_at || ''), J(p[0]));
    ok('след записа A остава отключен (попълнен днес)', !!saveBtn(h, 'A'));
  }

  section('б) обект: ред, попълнен днес → коригира се');
  {
    const { h, db } = await env(SU);
    ok('B има „Запази"', !!saveBtn(h, 'B'));
    inp(h, 'mn-code-', 'B').value = '222';
    realClick(h.w, saveBtn(h, 'B'), 'Запази B');
    await ticks(6);
    const p = db.patches.filter(x => x.q.indexOf('id=eq.B') >= 0);
    ok('PATCH тръгна за B с новия код', p.length === 1 && p[0].body.real_code === '222', J(db.patches));
  }

  section('в) обект: ред, попълнен вчера → заключен');
  {
    const { h, db } = await env(SU);
    lockedFields(h, 'C', 'C');
    ok('надпис „🔒 попълнено на 07.12"', lockTxt(h, 'C') === '🔒 попълнено на 07.12', lockTxt(h, 'C'));
    await refused(h, db, 'C', 'C');
    ok('toast-ът казва датата', /07\.12/.test(h.toasts[h.toasts.length - 1].m), h.toasts[h.toasts.length - 1].m);
  }

  section('г) обект: закрит ред — празен и попълнен → заключен');
  {
    const { h, db } = await env(SU);
    ok('D е закрит', row(h, 'D') && row(h, 'D').className.indexOf('mn-st-closed') >= 0);
    lockedFields(h, 'D', 'D празен');
    ok('D — надпис „🔒 закрит — коригира admin"', lockTxt(h, 'D') === '🔒 закрит — коригира admin', lockTxt(h, 'D'));
    lockedFields(h, 'E', 'E попълнен');
    ok('E — надпис „закрит"', lockTxt(h, 'E') === '🔒 закрит — коригира admin', lockTxt(h, 'E'));
    await refused(h, db, 'D', 'D');
    await refused(h, db, 'E', 'E');
  }

  section('д) admin: закрит ред и незакрит попълнен вчера → коригира се; празен незакрит → не');
  {
    const { h, db } = await env(AD, 'Шумен');
    ok('избран е обект Шумен', h.w.mnStore === 'Шумен');
    ok('D — полета активни и „Запази"', !!saveBtn(h, 'D') && !inp(h, 'mn-reason-', 'D').disabled);
    ok('E — „Запази"', !!saveBtn(h, 'E'));
    setVal(h, inp(h, 'mn-reason-', 'D'), '2');
    inp(h, 'mn-emp-', 'D').value = 'Петър';
    realClick(h.w, saveBtn(h, 'D'), 'Запази D (admin)');
    await ticks(6);
    const p = db.patches.filter(x => x.q.indexOf('id=eq.D') >= 0);
    ok('PATCH тръгна за D', p.length === 1, J(db.patches));
    ok('с причината и служителя', p[0] && p[0].body.reason_id === 2 && p[0].body.employee_name === 'Петър', J(p[0]));
    ok('БЕЗ filled_by / filled_at', p[0] && !('filled_by' in p[0].body) && !('filled_at' in p[0].body), J(p[0]));
    ok('A (незакрит, празен) — admin не попълва вместо обекта', !inp(h, 'mn-code-', 'A') && !saveBtn(h, 'A'));
    await refused(h, db, 'A', 'admin A');
    /* Незакрит, попълнен вчера (случаят Шумен 102558 → 101558, 07.12). */
    ok('C (незакрит, вчера) — полета активни и „Запази"', !!saveBtn(h, 'C') && !inp(h, 'mn-code-', 'C').disabled && !inp(h, 'mn-reason-', 'C').disabled);
    ok('C — без надпис „🔒 попълнено"', lockTxt(h, 'C') === '', lockTxt(h, 'C'));
    ok('G (незакрит, 23:30 вчера) — също „Запази"', !!saveBtn(h, 'G'));
    inp(h, 'mn-code-', 'C').value = '101558';
    realClick(h.w, saveBtn(h, 'C'), 'Запази C (admin)');
    await ticks(6);
    const pc = db.patches.filter(x => x.q.indexOf('id=eq.C') >= 0);
    ok('PATCH тръгна за C с код 101558', pc.length === 1 && pc[0].body.real_code === '101558', J(db.patches));
    ok('C — причината и служителят остават', pc[0] && pc[0].body.reason_id === 2 && pc[0].body.employee_name === 'Иван', J(pc[0]));
    ok('C — БЕЗ filled_by / filled_at', pc[0] && !('filled_by' in pc[0].body) && !('filled_at' in pc[0].body), J(pc[0]));
    ok('C — в паметта filled_at остава 07.12 на обекта', (() => { const m = h.w.mnMovs.filter(x => x.id === 'C')[0]; return m && m.filled_at === '2026-12-07T09:00:00Z' && m.filled_by === 'Управител Шумен'; })());
    ok('C — след записа пак „Запази" за admin', !!saveBtn(h, 'C'));
  }
  {
    const { h, db } = await env(AD, '__all__');
    ok('„Всички обекти" — D без „Запази"', h.w.mnIsAll() && !!row(h, 'D') && !saveBtn(h, 'D'));
    ok('„Всички обекти" — C (незакрит попълнен) без „Запази"', !!row(h, 'C') && !saveBtn(h, 'C'));
    await refused(h, db, 'D', 'admin „Всички обекти" D');
    await refused(h, db, 'C', 'admin „Всички обекти" C');
  }
  {
    /* Обектът след корекцията на admin — пак заключен по старата дата. */
    const { h, db } = await env(SU);
    lockedFields(h, 'C', 'обект C след admin');
    ok('обект C — надписът „🔒 попълнено на 07.12" остава', lockTxt(h, 'C') === '🔒 попълнено на 07.12', lockTxt(h, 'C'));
  }

  section('е) accounting и controlling (без admin): закрит и незакрит попълнен → заключен');
  for (const u of [AC, CT]) {
    const { h, db } = await env(u, 'Шумен');
    ok(u.role + ' — D без полета и без „Запази"', !inp(h, 'mn-code-', 'D') && !saveBtn(h, 'D'));
    await refused(h, db, 'D', u.role + ' D');
    ok(u.role + ' — C (незакрит попълнен) без полета и без „Запази"', !inp(h, 'mn-code-', 'C') && !saveBtn(h, 'C'));
    ok(u.role + ' — C без надпис „🔒 попълнено" (надписът е за обекта)', lockTxt(h, 'C') === '', lockTxt(h, 'C'));
    await refused(h, db, 'C', u.role + ' C');
  }

  section('ж) граница на деня по София');
  {
    const { h, db } = await env(SU);
    ok('F (23:30 UTC вчера = 01:30 днес) — отключен', !!saveBtn(h, 'Fb') && !inp(h, 'mn-code-', 'Fb').disabled);
    lockedFields(h, 'G', 'G (21:30 UTC = 23:30 вчера)');
    ok('G — „попълнено на 07.12"', lockTxt(h, 'G') === '🔒 попълнено на 07.12', lockTxt(h, 'G'));
    await refused(h, db, 'G', 'G');
    inp(h, 'mn-code-', 'Fb').value = '666';
    realClick(h.w, saveBtn(h, 'Fb'), 'Запази F');
    await ticks(6);
    ok('F — PATCH тръгна', db.patches.filter(x => x.q.indexOf('id=eq.Fb') >= 0).length === 1, J(db.patches));
  }

  section('з) „Действие" при повторение — по същото правило');
  {
    const { h, db } = await env(SU);
    const a2 = inp(h, 'mn-action-', 'H2'), a3 = inp(h, 'mn-action-', 'H3');
    ok('H2 и H3 имат поле за действие', !!a2 && !!a3);
    ok('H2 (днес) — активно', a2 && !a2.disabled);
    ok('H3 (вчера) — disabled, без „Запази"', a3 && a3.disabled && !saveBtn(h, 'H3'));
    a2.value = 'ново действие';
    realClick(h.w, saveBtn(h, 'H2'), 'Запази H2');
    await ticks(6);
    const p = db.patches.filter(x => x.q.indexOf('id=eq.H2') >= 0);
    ok('H2 — PATCH с новото действие', p.length === 1 && p[0].body.action === 'ново действие', J(db.patches));
    await refused(h, db, 'H3', 'H3');
  }

  section('N) „само непопълнени" на офиса не брои закрития празен ред');
  {
    const { h } = await env(CT, 'Шумен');
    const lbl = h.w.document.getElementById('mn-unfilled');
    const txt = lbl ? lbl.parentNode.textContent : '';
    ok('N = 1 (само A, без закрития D)', /само непопълнени \(1\)/.test(txt), txt);
    lbl.checked = true; fire(h.w, lbl, 'change');
    await ticks(2);
    const ids = Array.from(h.w.document.querySelectorAll('#mn-daily tbody tr[data-mn-id]')).map(tr => tr.getAttribute('data-mn-id'));
    ok('филтърът оставя само A', J(ids) === J(['A']), J(ids));
  }

  report();
})();
