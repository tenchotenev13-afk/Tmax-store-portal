/* Работен график — остарелите поправки на ТРЗ, махнати при ново подаване (решение на Тенчо 23.12.2026, вариант А;
   сесия grafik-trz-fixes-ostareli). Екранът:
   — лентата (#gr-fixauto) над таблицата за ТРЗ и admin: дата, брой, разгъване — име, ден, тогава → поправка, сега,
     причина, кой; обектът НЕ я вижда, дори сървърът да прати списъка (проверката е по id на лентата);
   — не е в печата, Excel за ТРЗ и присъствената; без махнати и в чернова — няма лента;
   — провалено триене: „Подай“ → 500 fixes_cleanup → червен toast, месецът се презарежда (подаден), при обекта остава
     #gr-fixpend с „📤 Подай още веднъж“; второто „Подай“ само довършва и лентата с бутона изчезва.
   Правилото, одитът и довършването на сървъра — в handler.test.ts („остарели поправки …“, Deno).
   МУТАЦИИ: 13 от 13 убити, оцелял няма. Сървър (10): обърнато условие а, липсващо б, „same“ без предимство, триене без
   одит, погълнат провал, списъкът и към обекта, лента от старо подаване, неизтрита поправка в лентата, без fixes_rule,
   одобрение при недовършено чистене.
   Клиент (3): лента и за manager, лента и в чернова, без бутона за довършване.
   node tests/grafik-trz-fixes-ostareli.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, ticks, realClick } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));
const SETUP11 = ET.setups['2026-11'];

const MGR = { id: 'u-mgr', email: 'mgr.k@temax.bg', display_name: 'Управител Кърджали', role: 'manager', store_name: 'Кърджали' };
const TRZ = { id: 'u-trz', email: 'trz@temax.bg', display_name: 'Ваня ТРЗ', role: 'admin', store_name: 'Централен офис' };
const ADM = { id: 'u-adm', email: 'ten.tenev@temax.bg', display_name: 'Тенчо', role: 'admin', store_name: 'Централен офис' };

const SETUP = Object.assign({}, SETUP11, { missing: [], extra_days: [], day_codes: [], sectors: [],
  company: { name: 'ТЕМАКС ЮГ ЕООД', eik: '202885071', addr: 'София' }, store: { blank_name: 'Темакс – Кърджали' }, approver: 'Теодор Тенев' });
const HEADER = { company_name: 'ТЕМАКС ЮГ ЕООД', company_eik: '202885071', company_addr: 'София', store_blank_name: 'Темакс', approver: 'Теодор Тенев', compiled_by: 'Управител' };
// Ноември 2026: 1-ви — неделя; 2-ри (понеделник) — работен по графика.
const STAFF = () => [
  { id: 'st-1', store_name: 'Кърджали', short_name: 'ИВАН', full_name: 'Иван Иванов', hours_per_day: 8, sort_order: 10, left_on: null },
  { id: 'st-2', store_name: 'Кърджали', short_name: 'МАРИЯ', full_name: 'Мария Петрова', hours_per_day: 8, sort_order: 20, left_on: null }
];
// Работни дни (пон–пет) — П, събота / неделя — почивка: на нормата.
const LET = () => { const a = []; for (let d = 1; d <= 30; d++) { const w = new Date(Date.UTC(2026, 10, d)).getUTCDay(); a.push(w === 0 || w === 6 ? '' : 'П'); } return a; };

const AT = new Date(2026, 11, 23, 14, 43).toISOString();   // местен час — както го показва grFmtAt
function env(user, opt) {
  opt = opt || {};
  const S = { calls: [], staff: STAFF(), snapshot: null, status: 'draft', changes: opt.changes || [], fixes: [], removed: null, pending: false, onSubmit: null };
  const kind = user === TRZ ? 'trz' : user.role === 'admin' ? 'admin' : 'manager';
  const canFix = () => (S.status === 'approved_regional' || S.status === 'approved') && (kind === 'trz' || kind === 'admin');
  S.handle = (u, b) => {
    S.calls.push(JSON.parse(JSON.stringify(b)));
    switch (b.action) {
      case 'me': return { status: 200, body: { ok: true, kind, can_admin: kind === 'admin', name: u.display_name, email: u.email, unlocked: true, can_approve: kind !== 'manager', stores: [{ name: 'Кърджали', can_edit: kind !== 'trz', in_scope: true }] } };
      case 'load_month': {
        const filed = S.status !== 'draft';
        return { status: 200, body: { ok: true, store: b.store, month: b.month + '-01', can_edit: !filed, can_reopen: false, status: S.status,
          month_row: filed ? { id: 'm-1', store_name: b.store, month: b.month + '-01', status: S.status, submitted_by_name: 'Управител', submitted_at: AT, snapshot: S.snapshot } : null,
          staff: S.staff.slice(), rows: S.staff.map(s => ({ staff_id: s.id, letters: LET(), locked: {} })), prev_rows: [], setup: SETUP,
          fixes: filed ? JSON.parse(JSON.stringify(S.fixes)) : [], fix_names: { 'trz@temax.bg': 'Ваня ТРЗ', 'ten.tenev@temax.bg': 'Тенчо' }, can_fix: canFix(),
          fixes_removed: filed ? S.removed : undefined, fixes_pending: filed && S.pending ? true : undefined } };
      }
      case 'changes_list': return { status: 200, body: { ok: true, rows: S.changes.slice(), names: {}, trip_stores: [] } };
      case 'submit': return S.onSubmit(b);
      case 'log': return { status: 200, body: { ok: true } };
    }
    return { status: 200, body: { ok: true } };
  };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  h.w.localStorage.setItem('gr-grid-group', 'flat');
  h.w.localStorage.setItem('gr-official', '1');
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') >= 0) {
      const r = S.handle(user, JSON.parse(init.body));
      return Promise.resolve({ ok: r.status < 400, status: r.status, json: () => Promise.resolve(r.body) });
    }
    return orig.apply(this, arguments);
  };
  h.w.grMonth = '2026-11';
  h.S = S;
  return h;
}
async function load(h) { await guard('loadGrafik() не хвърля', () => h.w.loadGrafik()); await ticks(6); }
/* Снимката — от самия екран (grSnapshot, като при „📤 Подай“); после статусът. */
async function file(h, status) {
  h.w.grView = 'grid'; h.w.grStore = 'Кърджали';   // ТРЗ започва от обзора — отваряме обекта
  h.w.localStorage.setItem('gr-official', '0'); h.w.grOfficial = null;
  await h.w.grLoadMonth(); await ticks(6);
  const snap = h.w.grSnapshot();
  snap.header = HEADER;
  h.S.snapshot = JSON.parse(JSON.stringify(snap));
  h.S.status = status || 'approved_regional';
  h.w.localStorage.setItem('gr-official', '1'); h.w.grOfficial = null;
  await h.w.grLoadMonth(); await ticks(6);
}
async function ready(user, status, opt) { const h = env(user, opt); await load(h); await file(h, status); return h; }
const cell = (h, sid, day) => { const tr = h.doc.getElementById('gr-row-' + sid); return tr ? tr.querySelectorAll('td.gr-c')[day - 1] : null; };

const strip = h => h.doc.getElementById('gr-fixauto');
const RM = [
  { id: 'a', staff_id: 'st-2', day: 5, code: 'Д1/З', prev_code: 'Д4/З', new_code: 'Д5/З', reason: 'неприложима <смяна>', created_by: 'trz@temax.bg', updated_by: 'ten.tenev@temax.bg', why: 'changed' },
  { id: 'b', staff_id: 'st-1', day: 12, code: '', prev_code: 'Майч', new_code: '', reason: 'втора', created_by: 'trz@temax.bg', updated_by: null, why: 'same' },
  { id: 'c', staff_id: 'st-1', day: 3, code: 'О', prev_code: 'Майч', new_code: 'О', reason: 'първа', created_by: 'trz@temax.bg', updated_by: 'trz@temax.bg', why: 'same' }
];
const put = async (h, rows) => { h.S.removed = rows && { submitted_at: AT, rows }; await h.w.grLoadMonth(); await ticks(6); };

(async () => {
  section('1. ТРЗ и admin: лентата над таблицата, разгъване, редовете');
  for (const [who, u] of [['ТРЗ', TRZ], ['admin', ADM]]) {
    const h = await ready(u, 'submitted');
    ok(who + ': без махнати — няма лента', !strip(h));
    await put(h, RM);
    const b = strip(h), t = b && b.textContent.replace(/\s+/g, ' ');
    ok(who + ': лентата с датата и броя', !!b && t.indexOf('При подаването на 23.12 14:43 порталът махна 3 поправки на ТРЗ — вече не отговарят на подадения график') >= 0, t);
    if (!b) continue;
    ok(who + ': над таблицата', !!(b.compareDocumentPosition(h.doc.getElementById('gr-grid')) & 4));
    const d = h.doc.getElementById('gr-fixauto-d');
    ok(who + ': свита по начало', d.open === false);
    d.querySelector('summary').click(); await ticks(2);
    ok(who + ': кликът я разгъва', d.open === true);
    const rows = Array.from(b.querySelectorAll('tbody tr')).map(r => Array.from(r.cells).map(c => c.textContent).join('|'));
    ok(who + ': име, ден, тогава → поправка, сега, причина, кой — по име и ден', JSON.stringify(rows) === JSON.stringify([
      'Иван Иванов|03.11|М → О|О|първа|Ваня ТРЗ', 'Иван Иванов|12.11|М → почивка|почивка|втора|Ваня ТРЗ', 'Мария Петрова|05.11|Д4/З → Д1/З|Д5/З|неприложима <смяна>|Тенчо']), JSON.stringify(rows));
    h.w.grRender();
    ok(who + ': остава разгъната след прерисуване', h.doc.getElementById('gr-fixauto-d').open === true);
    await put(h, RM.slice(0, 1));
    ok(who + ': една — в единствено число', strip(h).textContent.indexOf('махна 1 поправка на ТРЗ — вече не отговаря на') >= 0, strip(h).textContent.slice(0, 120));
    h.S.status = 'draft'; await h.w.grLoadMonth(); await ticks(6);
    if (h.w.grData) { h.w.grData.fixes_removed = { submitted_at: AT, rows: RM }; h.w.grRender(); }
    ok(who + ': чернова — няма лента', !strip(h));
  }

  section('2. Обектът не вижда лентата');
  {
    const h = await ready(MGR, 'approved');
    await put(h, RM);
    ok('списъкът е при браузъра (контрола), таблицата е на екрана', h.w.grData.fixes_removed.rows.length === 3 && !!h.doc.getElementById('gr-grid'));
    ok('няма #gr-fixauto', !strip(h));
  }

  section('3. Не е в Excel, печата и присъствената');
  {
    const h = await ready(TRZ, 'approved');
    await h.w.grLoadMonth(); await ticks(6);
    const shot = () => { h.w.grPrintGrafik(); return JSON.stringify([h.w.grExportModel(), h.w.grPresenceModel(0), h.doc.getElementById('mod-print').innerHTML]); };
    const a = shot(); await put(h, RM);
    ok('лентата е на екрана', !!strip(h));
    ok('трите са същите като без махнати', shot() === a && a.length > 1000, a.length);
  }

  section('4. Провалено триене: червен toast, „Подай още веднъж“ довършва');
  {
    const h = env(MGR); await load(h);
    h.w.grView = 'grid'; h.w.grStore = 'Кърджали'; await h.w.grLoadMonth(); await ticks(6);
    let n = 0;
    h.S.onSubmit = b => {
      n++;
      if (n === 1) { h.S.snapshot = Object.assign(b.snapshot, { header: HEADER }); h.S.status = 'submitted'; h.S.pending = true; return { status: 500, body: { ok: false, reason: 'fixes_cleanup', message: 'Графикът е подаден, но старите поправки на ТРЗ не са махнати. Натисни „Подай“ още веднъж.' } }; }
      if (n === 2) return { status: 500, body: { ok: false, reason: 'internal', message: 'Вътрешна грешка.' } };
      h.S.pending = false; return { status: 200, body: { ok: true, status: 'submitted', fixes_removed: 1, resumed: true } };
    };
    h.w.grSubmitGo(); await ticks(20);
    const last = () => h.calls.toast.slice(-1)[0];
    ok('една заявка, toast с причината; не „✔ Графикът е подаден“', n === 1 && /не са махнати/.test(last()) && !h.calls.toast.some(t => /^✔/.test(t)), JSON.stringify(h.calls.toast));
    const btn = h.doc.getElementById('gr-fixpend-btn');
    ok('месецът е презареден като подаден, с бутона', h.w.grData.status === 'submitted' && !!btn);
    if (btn) {
      realClick(h.w, btn, 'пак'); await ticks(8);
      ok('пак грешка → бутонът остава', n === 2 && /Вътрешна/.test(last()) && !!h.doc.getElementById('gr-fixpend-btn'));
      realClick(h.w, h.doc.getElementById('gr-fixpend-btn'), 'трети'); await ticks(8);
      ok('успех → „махнати“, бутонът изчезва', n === 3 && /^✔ .*махнати/.test(last()) && !h.doc.getElementById('gr-fixpend'), last());
    }
  }
  report();
})();
