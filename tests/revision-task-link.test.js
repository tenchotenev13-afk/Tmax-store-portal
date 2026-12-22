/* Задачата „РЕВИЗИЯ ГРУПИ“ ↔ „📅 График ревизии“ (22.12.2026, решения на Тенчо):
   linked_module 'rev-schedule' → групите от revision_schedule в задачата, бутон към
   графика и автоматично изключване на седмиците „Няма ревизии“ / „Движения“
   (recurring_task_skips, created_by = 'auto:revision-schedule').
   Интеграционно: shared + bulletin + today + report + email + revisions, с база в
   паметта, която прилага филтрите на PostgREST и двата уникални индекса.
   „Днес“ е замразено на сряда, 20.01.2027.

   Мутационна проверка (22.12.2026) — всеки вариант е пуснат:
     M1  movements не изключва (само none)
     M2  сравнение по точна дата вместо по календарна седмица (rsWeeksOf)
     M3  грешка при четене на графика се смята за „няма седмици“ и се пише / трие
     M4  триенето маха и ръчен ред (без проверка на знака)
     M5  „Върни“ трие реда, вместо да оставя белег
     M6  белегът „върната“ не се зачита в плана
     M7  неуспешен запис не вдига маркера
     M8  бутонът се показва и на роля kasa
     M9  свързването записва без преглед
     M10 грешката в задачата се показва като „няма въведен график“
     M11 белегът стига до списъците (loadRecurringSkips без филтъра)
     M12 / M14 миналите седмици се пипат (триене / добавяне)
     M16 push при нова задача и в изключена седмица
     M17 „Запази“ не се заключва
     M18 rsFocusParts губи ред, започнал миналата седмица
     M13 409 при „Върни“ не минава към триене
   Резултат: падат всички. На първия кръг оцеляха M12, M14 и M4 само в плана (филтърът
   на DELETE пази ръчния ред и сам) — добавени са проверките „минали седмици“ и „не
   вдига маркер“. M15 (DELETE без филтъра по created_by) също оцеля и вече се хваща
   по самата заявка. Сега оцелял вариант няма.

   Пускане: node tests/revision-task-link.test.js . */
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, guard, section, report, ticks } = H;

const NOW = new Date(2027, 0, 20, 12, 0, 0);
const AUTO = 'auto:revision-schedule', BACK = '(върната)';
const TID = 'r-rev', OTHER = 'r-953';
const G = (c, n) => ({ code: c, name: n });
const wk = (id, a, b, kind, groups, note) => ({ id, starts_on: a, ends_on: b, kind, note: note || null, groups: groups || [] });
/* С3 групи (тази) · С4 няма · С5 движения · С6 къса, от вторник · С7 без ред · С8 няма, от вторник · С2 минала */
const WEEKS = () => [
  wk('w2', '2027-01-11', '2027-01-13', 'none', [], 'минала'),
  wk('w3', '2027-01-18', '2027-01-20', 'groups', [G('30122010', 'Градински сечива'), G('30122011', 'Брадви'), G('30122010', 'Градински сечива')]),
  wk('w4', '2027-01-25', '2027-01-27', 'none', [], 'старт брошура 29.01-няма ревизии'),
  wk('w5', '2027-02-01', '2027-02-03', 'movements'),
  wk('w6', '2027-02-09', '2027-02-10', 'groups', [G('29121211', 'Кухн.мивки алпака')], '08.02 почивен'),
  wk('w8', '2027-02-23', '2027-02-24', 'none')
];
const ADMIN = { email: 'm@t.bg', display_name: 'Миглена', role: 'admin', store_name: 'Централен офис' };
const store = role => ({ email: 's@t.bg', display_name: 'Обект', role, store_name: 'Троян' });
const DESC = 'Групи бойлери: 24101010';
const rec = (id, title, link) => ({ id, title, description: DESC, department: 'admin', active: true, sort_order: 1, due_weekday: 0, due_weekdays: [0, 1, 2],
  due_window: false, due_time: '16:00', task_type: 'comment', target_stores: null, report_groups: null, linked_module: link, attachments: [] });
const FIELDS = ['title', 'description', 'due_weekday', 'due_weekdays', 'due_window', 'due_time', 'task_type', 'department', 'target_stores', 'report_groups'];

function freeze(w) {
  const Real = w.Date, ms = NOW.getTime();
  w.Date = class extends Real { constructor(...a) { if (a.length === 0) super(ms); else super(...a); } static now() { return ms; } };
}
/* o: user, link (версия с връзката от 18.01), week (ISO седмица на бюлетина), skips, weeks, mods */
function env(o) {
  o = o || {};
  const db = { seq: 0, fail: {}, log: [],
    revision_schedule: o.weeks || WEEKS(),
    recurring_tasks: [rec(TID, 'РЕВИЗИЯ ГРУПИ', null), rec(OTHER, 'РЕВИЗИЯ 953', null)],
    recurring_task_periods: [TID, OTHER].map(t => ({ id: 'p-' + t, recurring_task_id: t, from_monday: '2026-01-05', to_monday: null })),
    recurring_task_versions: [], recurring_task_skips: o.skips || [], task_completions: [], bulletin_tasks: o.tasks || [] };
  if (o.link !== false) {
    const v = { id: 'v1', recurring_task_id: TID, from_monday: o.from || '2027-01-18', to_monday: null, linked_module: 'rev-schedule' };
    FIELDS.forEach(f => { v[f] = db.recurring_tasks[0][f]; });
    db.recurring_task_versions.push(v);
  }
  const h = boot({ modules: ['bulletin.js', 'today.js', 'report.js', 'email.js', 'revisions.js'], user: o.user || ADMIN,
    data: { users: [{ store_name: 'Троян' }, { store_name: 'Шумен' }], stores: [{ name: 'Троян' }, { name: 'Шумен' }] } });
  freeze(h.w);
  const cal = {}; h.w.DKEYS.forEach(k => { cal[k] = []; });
  db.bulletins = [{ id: 'b', week_number: o.week || 3, year: 2027, status: 'published', created_at: '2027-01-15', content: { calendar: cal, columns: { trade: [], warehouse: [], admin: [] } } }];
  h.w.bulSelectedId = 'b'; h.w.bulActiveDept = 'admin';
  h.w.reportableStoresCache = ['Троян', 'Шумен']; h.w.allStoresCache = ['Троян', 'Шумен'];
  h.w.print = () => {};
  const orig = h.w.fetch;
  const res = (st, body, count) => Promise.resolve({ ok: st < 400, status: st, headers: { get: k => (/content-range/i.test(k) && count != null ? '*/' + count : null) },
    json: () => Promise.resolve(body), text: () => Promise.resolve(body == null ? '' : JSON.stringify(body)) });
  const match = (rows, qs) => qs.split('&').reduce((out, p) => {
    const i = p.indexOf('='), k = p.slice(0, i), v = decodeURIComponent(p.slice(i + 1));
    if (['select', 'order', 'limit', 'offset', 'or'].indexOf(k) >= 0 || !k) return out;
    return out.filter(r => { const x = r[k] === undefined ? null : r[k];
      if (v === 'is.null') return x === null; if (v === 'not.is.null') return x !== null; if (v === 'is.true') return x === true;
      if (v.indexOf('eq.') === 0) return String(x) === v.slice(3);
      if (v.indexOf('gte.') === 0) return x !== null && (typeof x === 'number' ? x >= +v.slice(4) : x >= v.slice(4));
      if (v.indexOf('lte.') === 0) return x !== null && x <= v.slice(4);
      if (v.indexOf('in.(') === 0) return v.slice(4, -1).split(',').indexOf(String(x)) >= 0;
      return false; });
  }, rows);
  const dup = row => db.recurring_task_skips.some(s => s !== row && s.recurring_task_id === row.recurring_task_id && s.year === row.year && s.week_number === row.week_number && (s.store_name || null) === (row.store_name || null));
  h.w.fetch = function (url, init) {
    const m = ((init && init.method) || 'GET').toUpperCase(), mm = /\/rest\/v1\/([a-z_]+)(?:\?(.*))?$/.exec(url);
    if (!mm || !Array.isArray(db[mm[1]])) return orig.apply(this, arguments);
    const t = mm[1], qs = mm[2] || '', body = init && init.body ? JSON.parse(init.body) : null;
    if (m !== 'GET') db.log.push({ m, t, qs, body });
    if (db.fail[m + ' ' + t]) return res(500, { message: 'boom' });
    if (m === 'GET') return res(200, JSON.parse(JSON.stringify(match(db[t], qs))));
    if (m === 'POST') {
      const rows = (Array.isArray(body) ? body : [body]).map(r => Object.assign({ id: t + '-n' + (++db.seq) }, r));
      if (t === 'recurring_task_skips' && rows.some(dup)) return res(409, { code: '23505', message: 'dup' });
      db[t] = db[t].concat(rows); return res(201, rows);
    }
    const hit = match(db[t], qs);
    if (m === 'PATCH') {
      if (t === 'recurring_task_skips' && hit.some(r => dup(Object.assign({}, r, body, { __o: r })) && db[t].some(s => s !== r && s.recurring_task_id === r.recurring_task_id && s.year === r.year && s.week_number === r.week_number && s.store_name === body.store_name))) return res(409, { code: '23505', message: 'dup' });
      hit.forEach(r => Object.assign(r, body)); return res(204, null);
    }
    db[t] = db[t].filter(r => hit.indexOf(r) < 0); return res(200, null, hit.length);
  };
  h.db = db;
  return h;
}
async function settle(cond, max) { for (let i = 0; i < (max || 80); i++) { if (cond()) return true; await ticks(); } return !!cond(); }
const txt = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
const mod = h => h.doc.getElementById('mod-bulletin');
/* САМО <button>: обвивката съдържа текста на целия ред. */
const buttons = (root, part) => Array.from(root ? root.querySelectorAll('button') : []).filter(b => b.textContent.indexOf(part) >= 0);
async function bul(o) {
  const h = env(o);
  await h.w.loadBulletin();
  await settle(() => mod(h) && txt(mod(h)).indexOf('РЕВИЗИЯ 953') >= 0 && !mod(h).querySelector('.rs-task-wait') && (o && o.noTask || !!mod(h).querySelector('.rs-task')));
  for (let i = 0; i < 6; i++) await ticks();
  return h;
}
async function sched(o) {
  const h = env(o);
  h.doc.getElementById('mod-rev-schedule') || guard('mod-rev-schedule', () => { throw new Error('няма контейнер'); });
  await h.w.loadRevSchedule(); await h.w.rsSyncQ; for (let i = 0; i < 4; i++) await ticks();
  return h;
}
const skips = h => h.db.recurring_task_skips;
const autos = h => skips(h).filter(s => s.created_by === AUTO && s.store_name === null).map(s => s.week_number).sort((a, b) => a - b).join(',');
const auto = (w, id) => ({ id: id || 'a' + w, recurring_task_id: TID, year: 2027, week_number: w, store_name: null, reason: null, created_by: AUTO });
const ALL_AUTO = () => [auto(4), auto(5), auto(8)];
const writes = h => h.db.log.filter(x => x.t === 'recurring_task_skips');
async function setKind(h, id, kind, groups) {
  h.w.rsOpenEdit(id); h.w.rsForm.kind = kind; if (groups) h.w.rsForm.groups = groups;
  return h.w.rsSave();
}

(async function () {
  section('1. Обектът: групите по график, ръчният текст под тях, бутон');
  {
    const h = await bul({ user: store('manager') }), m = mod(h);
    const g = m.querySelectorAll('.rs-task-groups');
    ok('групите се показват на поне две места (списък, план)', g.length >= 2, g.length);
    ok('код и име', txt(g[0]).indexOf('30122010 Градински сечива') >= 0 && txt(g[0]).indexOf('30122011 Брадви') >= 0, txt(g[0]));
    ok('в „План за деня“', !!h.doc.querySelector('#sec-dayplan .rs-task-groups'));
    ok('календарът не показва описания, но има бутон', !h.doc.querySelector('#sec-calendar .rs-task') && buttons(h.doc.getElementById('sec-calendar'), 'График ревизии').length > 0);
    let after = true, n = 0;
    m.querySelectorAll('.bul-desc').forEach(d => { const p = d.parentNode.querySelector('.rs-task-groups'); if (p) { n++; if (!(p.compareDocumentPosition(d) & 4)) after = false; } });
    ok('ръчното описание остава ПОД групите', after && n >= 2, n);
    ok('несвързаната РЕВИЗИЯ 953 е без групи', g.length === Array.from(m.querySelectorAll('.rs-task-groups')).filter(x => txt(x.parentNode).indexOf('РЕВИЗИЯ ГРУПИ') >= 0).length);
    const open = m.querySelector('button.rs-task-open');
    ok('бутон „📅 График ревизии →“ в главния списък', !!open && open.textContent.indexOf('График ревизии') >= 0);
    if (open) {
      realClick(h.w, open); await settle(() => h.doc.getElementById('rs-week-w3'));
      ok('отваря графика с тази седмица най-горе', !!h.doc.querySelector('#rs-current #rs-week-w3'));
      let copied = null; Object.defineProperty(h.w.navigator, 'clipboard', { configurable: true, value: { writeText: t => { copied = t; return Promise.resolve(); } } });
      realClick(h.w, h.doc.querySelector('#rs-week-w3 button.rs-copy')); await ticks();
      ok('„Копирай кодовете“ — по един на ред, без повторения', copied === '30122010\n30122011', JSON.stringify(copied));
      ok('обектът не вижда маркер и не пише', !h.doc.getElementById('rs-sync-warn') && !writes(h).length);
    }
    let out = ''; h.w.open = () => ({ document: { write: x => { out += x; }, open() {}, close() {} }, focus() {}, print() {}, close() {}, onload: null });
    h.w.printSection('all'); await ticks();
    ok('печатът носи групите, без бутон', out.indexOf('30122011') >= 0 && out.indexOf('rs-task-open') < 0, out.length);
  }
  section('2. Роля kasa: групите — да, бутон — не');
  {
    const h = await bul({ user: store('kasa') });
    ok('вижда групите', !!mod(h).querySelector('.rs-task-groups'));
    ok('няма <button> към графика', buttons(mod(h), 'График ревизии').length === 0, buttons(mod(h), 'График ревизии').length);
  }
  section('3. Четвъртък: прозорецът пон–сря е минал, седмицата пак е най-горе');
  {
    const h = await sched({ user: store('manager'), weeks: [wk('w3', '2027-01-18', '2027-01-19', 'groups', [G('1', 'a')])] });
    ok('обикновено отваряне — в „Минали“', !!h.doc.querySelector('#rs-past #rs-week-w3'));
    h.w.rsOpenFromTask(); await settle(() => h.doc.querySelector('#rs-current #rs-week-w3'));
    ok('от задачата — в текущата', !!h.doc.querySelector('#rs-current #rs-week-w3') && !h.doc.querySelector('#rs-past #rs-week-w3'));
  }
  {
    const h = await sched({ user: store('manager'), weeks: [wk('dl', '2027-01-11', '2027-01-24', 'groups', [G('1', 'a')])] });
    h.w.rsOpenFromTask(); await settle(() => h.doc.getElementById('rs-week-dl'));
    ok('ред, започнал миналата седмица и още в срок, не изчезва', !!h.doc.querySelector('#rs-current #rs-week-dl') && !h.doc.getElementById('rs-no-week'));
  }
  section('4. Къса седмица (от вторник), седмица без ред, грешка');
  {
    const h = await bul({ user: store('manager'), week: 6 });
    ok('редът от вторник 09.02 е за С6', txt(mod(h).querySelector('.rs-task-groups')).indexOf('29121211') >= 0);
    const n = await bul({ user: store('manager'), week: 7 });
    ok('без ред: „Няма въведен график за тази седмица“', txt(mod(n).querySelector('.rs-task-none')).indexOf('Няма въведен график за тази седмица') >= 0);
    ok('и ръчното описание е там', txt(mod(n)).indexOf(DESC) >= 0);
    const e = env({ user: store('manager') }); e.db.fail['GET revision_schedule'] = 1;
    await e.w.loadBulletin(); await settle(() => mod(e).querySelector('.rs-task-err'));
    ok('грешка: задачата се вижда, с маркер', txt(mod(e)).indexOf('РЕВИЗИЯ ГРУПИ') >= 0 && !!mod(e).querySelector('.rs-task-err') && !mod(e).querySelector('.rs-task-none'));
    ok('червен toast', e.calls.toast.some(t => JSON.stringify(t).indexOf('не се заредиха') >= 0));
    e.db.fail = {};
    const rb = mod(e).querySelector('button.rs-task-retry'); ok('бутон „Опитай пак“', !!rb);
    if (rb) { realClick(e.w, rb); await settle(() => mod(e).querySelector('.rs-task-groups')); ok('повторният опит зарежда групите', !!mod(e).querySelector('.rs-task-groups') && !mod(e).querySelector('.rs-task-err')); }
  }
  section('5. Изключена седмица: обектът не я вижда, офисът — сива с „Върни“');
  {
    const s = await bul({ user: store('manager'), week: 4, skips: ALL_AUTO(), noTask: true });
    ok('обектът не вижда задачата', txt(mod(s)).indexOf('РЕВИЗИЯ ГРУПИ') < 0 && txt(mod(s)).indexOf('РЕВИЗИЯ 953') >= 0);
    const h = await bul({ week: 4, skips: ALL_AUTO() });
    const b = mod(h).querySelector('button.rec-unskip-all'); ok('офисът има „↩ Върни“', !!b);
    ok('знакът се чете на човешки', mod(h).innerHTML.indexOf('автоматично от График ревизии') >= 0 && mod(h).innerHTML.indexOf(AUTO) < 0);
    if (b) realClick(h.w, b);
    await settle(() => !autos(h).split(',').includes('4'));
    const back = skips(h).filter(x => x.week_number === 4);
    ok('редът е станал белег, не е изтрит', back.length === 1 && back[0].store_name === BACK && /Върната от Миглена/.test(back[0].reason), JSON.stringify(back));
    await ticks(); await ticks();
    ok('белегът не се показва като обект', mod(h).innerHTML.indexOf(BACK) < 0);
    ok('портал: не е изключена за никого', !h.w.recurringIsSkipped(TID, 'Троян', skips(h).filter(x => x.week_number === 4)) && !h.w.recurringIsSkipped(TID, null, back));
    await h.w.loadRevSchedule(); await h.w.rsSyncQ;
    ok('графикът не я смята за разминаване', !h.doc.getElementById('rs-sync-warn'));
    await setKind(h, 'w4', 'movements');
    ok('след промяна в графика върнатата НЕ се изключва пак', autos(h) === '5,8', autos(h));
    /* втори кръг: ръчно изключена и пак върната → 409 → само триене */
    skips(h).push({ id: 'm4', recurring_task_id: TID, year: 2027, week_number: 4, store_name: null, reason: null, created_by: 'Миглена' });
    await h.w.unskipRecurring(TID, null, null);
    ok('повторно връщане: остава само белегът', skips(h).filter(x => x.week_number === 4).map(x => x.store_name).join() === BACK);
    await h.w.unskipRecurring(OTHER, null, null);
    ok('несвързана задача: „Върни“ трие, както досега', h.db.log[h.db.log.length - 1].m === 'DELETE');
  }
  section('6. Промяна на графика');
  {
    const h = await sched({ skips: ALL_AUTO() });
    ok('наред → без маркер', !h.doc.getElementById('rs-sync-warn'));
    ok('само отваряне не пише', !writes(h).length);
    await setKind(h, 'w3', 'none');
    ok('groups → none: пише ред за С3', autos(h) === '3,4,5,8', autos(h));
    const row = skips(h).filter(s => s.week_number === 3)[0];
    ok('за всички обекти, със знака, само за свързаната задача', row && row.store_name === null && row.created_by === AUTO && row.recurring_task_id === TID && row.year === 2027);
    await setKind(h, 'w3', 'groups', [G('1', 'a')]);
    ok('none → groups: маха се', autos(h) === '4,5,8', autos(h));
    const del = writes(h).filter(x => x.m === 'DELETE').pop();
    ok('знакът е и във филтъра на DELETE (ред, станал междувременно ръчен, оцелява)', !!del && del.qs.indexOf('created_by=eq.' + encodeURIComponent(AUTO)) >= 0 && del.qs.indexOf('store_name=is.null') >= 0, del && del.qs);
    await h.w.rsDelete('w5');
    ok('изтрита седмица (движения) → връща се', autos(h) === '4,8', autos(h));
    /* връзка от 04.01: С2 (none, минала) не се добавя, автоматичният ред в С1 не се маха */
    const p = await sched({ from: '2027-01-04', skips: ALL_AUTO().concat([auto(1)]) });
    ok('минали седмици: без разминаване', !p.doc.getElementById('rs-sync-warn'));
    await setKind(p, 'w3', 'none');
    ok('и при запис не се пипат', autos(p) === '1,3,4,5,8', autos(p));
  }
  section('7. Ръчен ред оцелява');
  {
    const man = { id: 'm4', recurring_task_id: TID, year: 2027, week_number: 4, store_name: null, reason: null, created_by: 'Миглена' };
    const h = await sched({ skips: [man, auto(5), auto(8)] });
    ok('ръчният покрива седмицата — без разминаване', !h.doc.getElementById('rs-sync-warn'));
    await setKind(h, 'w4', 'groups', [G('1', 'a')]);
    ok('none → groups: ръчният остава', skips(h).some(s => s.id === 'm4' && s.store_name === null), JSON.stringify(skips(h)));
    ok('и не вдига маркер', !h.doc.getElementById('rs-sync-warn'));
  }
  section('8. Неуспешен запис → toast + маркер + повторен опит');
  {
    const h = await sched({ skips: ALL_AUTO() });
    h.db.fail['POST recurring_task_skips'] = 1;
    await setKind(h, 'w3', 'none');
    const wrn = h.doc.getElementById('rs-sync-warn');
    ok('маркер със седмицата', !!wrn && txt(wrn).indexOf('18.01') >= 0, txt(wrn));
    ok('червен toast', h.calls.toast.some(t => JSON.stringify(t).indexOf('не е записано') >= 0));
    await h.w.loadRevSchedule(); await h.w.rsSyncQ;
    ok('маркерът е там и при следващо отваряне', !!h.doc.getElementById('rs-sync-warn'));
    h.db.fail = {};
    realClick(h.w, h.doc.getElementById('rs-sync-retry')); await settle(() => !h.doc.getElementById('rs-sync-warn'));
    ok('„Опитай пак“ записва и маха маркера', autos(h) === '3,4,5,8' && !h.doc.getElementById('rs-sync-warn'), autos(h));
    /* провал при ЧЕТЕНЕ: нищо не се пише и не се трие */
    const r = await sched({ skips: ALL_AUTO() }), n = writes(r).length;
    r.db.fail['GET revision_schedule'] = 1;
    await r.w.rsSyncRun();
    ok('графикът не се чете → 0 записа, автоматичните стоят', writes(r).length === n && autos(r) === '4,5,8', autos(r));
    ok('и маркер „не можаха да се проверят“', txt(r.doc.getElementById('rs-sync-warn')).indexOf('не можаха да се проверят') >= 0);
  }
  section('9. Свързване: преглед и потвърждение преди първия запис');
  {
    const go = async (scope) => {
      const h = await bul({ link: false, noTask: true });
      h.w.openEditRecurringModal(TID);
      h.doc.getElementById('erec-linked-module').value = 'rev-schedule';
      if (scope) h.doc.querySelector('input[name="rec-scope"][value="' + scope + '"]').checked = true;
      h.w.submitEditRecurring(TID);
      await settle(() => h.doc.getElementById('rs-link-ov') || h.db.recurring_task_versions.length);
      return h;
    };
    const h = await go();
    const li = Array.from(h.doc.querySelectorAll('#rs-link-list li')).map(txt);
    ok('списъкът: С4, С5 и С8', li.length === 3 && li[0].indexOf('25.01') === 0 && li[1].indexOf('Движения') > 0 && li[2].indexOf('22.02') === 0, li.join(' | '));
    ok('още нищо не е записано', !h.db.log.length);
    h.doc.getElementById('rs-link-no').click(); for (let i = 0; i < 6; i++) await ticks();
    ok('„Откажи“: нито връзка, нито изключвания; формата стои', !h.db.log.length && !!h.doc.getElementById('edit-rec-ov'));
    h.w.submitEditRecurring(TID); await settle(() => h.doc.getElementById('rs-link-yes'));
    h.doc.getElementById('rs-link-yes').click(); await settle(() => autos(h) === '4,5,8');
    const v = h.db.recurring_task_versions;
    ok('връзката е версия от 18.01 без край', v.length === 1 && v[0].linked_module === 'rev-schedule' && v[0].from_monday === '2027-01-18' && v[0].to_monday === null, JSON.stringify(v));
    ok('трите седмици са изключени', autos(h) === '4,5,8', autos(h));
    ok('953 няма изключвания', !skips(h).some(s => s.recurring_task_id === OTHER));
    /* нова версия без връзката → автоматичните се махат */
    await h.w.loadBulletin(); await settle(() => (h.w.recurringTasks.find(t => t.id === TID) || {}).linked_module === 'rev-schedule');
    h.w.openEditRecurringModal(TID); h.doc.getElementById('erec-linked-module').value = '';
    h.w.submitEditRecurring(TID); await settle(() => autos(h) === '');
    ok('отвързване „нататък“ → автоматичните се махат', autos(h) === '', autos(h));
    const one = await go('one'); for (let i = 0; i < 6; i++) await ticks();
    ok('„Само за тази седмица“ (групи): без преглед и без изключвания', !one.doc.getElementById('rs-link-ov') && !skips(one).length && one.db.recurring_task_versions[0].to_monday === '2027-01-18');
  }
  section('9б. Двоен клик, провал на записа, push при нова задача');
  {
    const h = await bul({});
    h.w.openEditRecurringModal(TID);
    const b = buttons(h.doc.getElementById('edit-rec-ov'), 'Запази')[0];
    realClick(h.w, b);
    ok('„Запази“ се заключва веднага', b.disabled === true);
    await settle(() => !h.doc.getElementById('edit-rec-ov'));
    const e = await bul({ link: false, noTask: true });
    e.w.openEditRecurringModal(TID); e.doc.getElementById('erec-linked-module').value = 'rev-schedule';
    const eb = buttons(e.doc.getElementById('edit-rec-ov'), 'Запази')[0];
    realClick(e.w, eb); await settle(() => e.doc.getElementById('rs-link-no')); e.doc.getElementById('rs-link-no').click(); await ticks();
    ok('„Откажи“ отключва „Запази“', eb.disabled === false);
    e.db.fail['POST recurring_task_versions'] = 1;
    realClick(e.w, eb); await settle(() => e.doc.getElementById('rs-link-yes')); e.doc.getElementById('rs-link-yes').click();
    await settle(() => eb.disabled === false); for (let i = 0; i < 8; i++) await ticks();
    ok('провал на връзката: отключен бутон, 0 изключвания', eb.disabled === false && !skips(e).length);

    const mk = async weeks => {
      const n = await bul({ link: false, noTask: true, weeks }); let push = 0; n.w.pushNewBulletinTask = () => { push++; return Promise.resolve({ ok: true }); };
      const box = n.doc.createElement('div'); n.doc.body.appendChild(box);
      box.innerHTML = '<input id="rec-title" value="Нова"><textarea id="rec-desc"></textarea><input id="rec-time"><select id="rec-type"><option value="info"></option></select><select id="rec-linked-module"><option value="rev-schedule"></option></select>';
      n.w.submitRecurring('admin', null);
      await settle(() => n.doc.getElementById('rs-link-yes') || n.db.recurring_tasks.length > 2);
      const y = n.doc.getElementById('rs-link-yes'); if (y) y.click();
      await settle(() => n.db.recurring_task_periods.length > 2); for (let i = 0; i < 10; i++) await ticks();
      return { n, push };
    };
    const off = await mk([wk('w3', '2027-01-18', '2027-01-20', 'none')]);
    ok('нова задача, изключена още тази седмица: без push, с ред', off.push === 0 && skips(off.n).some(s => s.week_number === 3 && s.created_by === AUTO), off.push + ' ' + JSON.stringify(skips(off.n)));
    const on = await mk(WEEKS());
    ok('нова задача в седмица с групи: push както досега', on.push === 1, on.push);
  }
  section('10. Несвързана задача: нищо не се променя');
  {
    const h = await bul({ link: false, noTask: true, user: store('manager') });
    ok('без групи и без бутон', !mod(h).querySelector('.rs-task') && !buttons(mod(h), 'График ревизии').length);
    const s = await sched({ link: false }); await setKind(s, 'w3', 'none');
    ok('промяна в графика не пише изключвания', !writes(s).length && !s.doc.getElementById('rs-sync-warn'));
  }
  section('11. Имейл: дайджестът е само с еднократни задачи');
  {
    const h = await bul({}), t = { id: 'x', title: 'Еднократна', description: 'бележка', department: 'admin', due_date: '2027-01-19', linked_module: 'rev-schedule' };
    ok('свързаната еднократна носи групите', h.w.buildWeeklyDigestHtml('Троян', [t], 3, 2027).indexOf('30122011') >= 0);
    ok('несвързаната — не', h.w.buildWeeklyDigestHtml('Троян', [Object.assign({}, t, { linked_module: null })], 3, 2027).indexOf('30122011') < 0);
  }
  report();
})().catch(e => { console.error(e); process.exit(1); });
