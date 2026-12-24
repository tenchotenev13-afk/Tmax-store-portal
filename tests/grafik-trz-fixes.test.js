/* Работен график — поправки на ТРЗ в официалния график (решение на Тенчо 18.12.2026, вариант 1 + 3;
   сесия grafik-trz-korekcii). Проверява екрана:
   — правилото за допустимите кодове е ТЕКСТ В ТЕКСТ същото в grafik.js и в grafik-api/fix-rule.js;
   — ТРЗ (и admin) при „одобрен от регионалния“ / „одобрен“: двоен клик по клетка в 👁 Официален график → модал
     (кодовете за договора и деня, причина задължителна) → fix_set → клетката маркирана, подсказка
     „стар → нов, причина, кой, кога“, сборовете от кодовете; норма извън → предупреждение, записът остава;
     „↩ Върни изчисленото“ → fix_delete;
   — при „подаден“ и чернова — без модал; управителят вижда маркировката и подсказката, не поправя;
   — Excel за ТРЗ и печатът — поправеният код, цвят и бележка; ред с поправка извън нормата — бележка, не
     отказ (решение Б); без поправка — отказ, както досега;
   — присъствената — поправеният код; промяна от „Промени“ в същия ден печели (решение А);
   — подадено наново (т.9, решение Г): подсказката казва „тогава … сега …“ и „денят вече не е работен“;
   — два договора — по реда си; отчетът по хора — с поправките; етикетите в одита.
   grafik-api е фалшив сървър в паметта; правилата на сървъра — в handler.test.ts („fix_set …“, Deno).
   node tests/grafik-trz-fixes.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, ticks, realClick } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));
const SETUP11 = ET.setups['2026-11'];
const UI = fs.readFileSync(path.join(ROOT, 'grafik.js'), 'utf8');
const RULE = fs.readFileSync(path.join(ROOT, 'supabase/functions/grafik-api/fix-rule.js'), 'utf8');
const HANDLER = fs.readFileSync(path.join(ROOT, 'supabase/functions/grafik-api/handler.ts'), 'utf8');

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

function env(user, opt) {
  opt = opt || {};
  const S = { calls: [], staff: STAFF(), snapshot: null, status: 'draft', changes: opt.changes || [], fixes: [], seq: 0 };
  const kind = user === TRZ ? 'trz' : user.role === 'admin' ? 'admin' : 'manager';
  const canFix = () => (S.status === 'approved_regional' || S.status === 'approved') && (kind === 'trz' || kind === 'admin');
  S.handle = (u, b) => {
    S.calls.push(JSON.parse(JSON.stringify(b)));
    switch (b.action) {
      case 'me': return { status: 200, body: { ok: true, kind, can_admin: kind === 'admin', name: u.display_name, email: u.email, unlocked: true, can_approve: kind !== 'manager', stores: [{ name: 'Кърджали', can_edit: kind !== 'trz', in_scope: true }] } };
      case 'load_month': {
        const filed = S.status !== 'draft';
        return { status: 200, body: { ok: true, store: b.store, month: b.month + '-01', can_edit: !filed, can_reopen: false, status: S.status,
          month_row: filed ? { id: 'm-1', store_name: b.store, month: b.month + '-01', status: S.status, submitted_by_name: 'Управител', snapshot: S.snapshot } : null,
          staff: S.staff.slice(), rows: S.staff.map(s => ({ staff_id: s.id, letters: LET(), locked: {} })), prev_rows: [], setup: SETUP,
          fixes: filed ? JSON.parse(JSON.stringify(S.fixes)) : [], fix_names: { 'trz@temax.bg': 'Ваня ТРЗ', 'ten.tenev@temax.bg': 'Тенчо' }, can_fix: canFix() } };
      }
      case 'changes_list': return { status: 200, body: { ok: true, rows: S.changes.slice(), names: {}, trip_stores: [] } };
      case 'fix_set': {
        if (!canFix()) return { status: 409, body: { ok: false, reason: 'fix_status', message: 'Поправка — само след одобрението на регионалния.' } };
        if (!String(b.reason || '').trim()) return { status: 400, body: { ok: false, reason: 'reason', message: 'Причината е задължителна.' } };
        const sr = S.snapshot.rows.filter(r => r.staff_id === b.staff_id)[0];
        const cur = S.fixes.filter(f => f.staff_id === b.staff_id && f.day === b.day)[0];
        const at = '2026-12-18T10:0' + (S.seq++ % 10) + ':00Z';
        if (cur) Object.assign(cur, { code: b.code, reason: b.reason, updated_by: u.email, updated_at: at });
        else S.fixes.push({ id: 'fx-' + S.seq, month_id: 'm-1', staff_id: b.staff_id, day: b.day, code: b.code, prev_code: sr.codes[b.day - 1] || '', reason: b.reason, created_by: u.email, updated_by: u.email, created_at: at, updated_at: at });
        return { status: 200, body: { ok: true, row: S.fixes[S.fixes.length - 1] } };
      }
      case 'fix_delete': {
        if (!canFix()) return { status: 409, body: { ok: false, reason: 'fix_status', message: 'не' } };
        const n = S.fixes.length; S.fixes = S.fixes.filter(f => f.id !== b.id);
        return n === S.fixes.length ? { status: 404, body: { ok: false, reason: 'not_found', message: 'няма' } } : { status: 200, body: { ok: true, deleted: true } };
      }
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
const dbl = (h, el) => h.w.eval('(function(event){' + el.getAttribute('ondblclick') + '})').call(el, { type: 'dblclick', target: el });
const offOf = (h, sid) => { const tr = h.doc.getElementById('gr-row-' + sid); const td = tr && tr.querySelector('td.gr-off'); return td ? parseFloat(td.textContent.replace(',', '.')) : NaN; };
const snapCode = (h, sid, day) => h.S.snapshot.rows.filter(r => r.staff_id === sid)[0].codes[day - 1] || '';
/* Код, различен от сегашния и непразен, от допустимите за 8 ч. в делник (2.11). */
const otherCode = (h, cur) => h.w.grFixCodes(SETUP, 8, false, '2026-11-02').filter(c => c && c !== cur && !(h.w.GrafikEngine.prepare(SETUP).codes[c] || {}).kind === false && (h.w.GrafikEngine.prepare(SETUP).codes[c] || {}).kind === 'work')[0];
const ExcelJS = require(path.join(ROOT, 'node_modules', 'exceljs'));
function fnBlock(src, name) {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const i = lines.findIndex(l => l.indexOf('function ' + name + '(') === 0);
  if (i < 0) return null;
  const j = lines.findIndex((l, k) => k > i && l === '}');
  return j < 0 ? null : lines.slice(i, j + 1).map(l => l.replace(/\s+$/, '')).join('\n');
}

(async () => {
  section('1. Правилото за кодовете — текст в текст в grafik.js и fix-rule.js; сървърът го ползва');
  {
    const a = fnBlock(UI, 'grFixCodes'), b = fnBlock(RULE, 'grFixCodes');
    ok('grafik.js има grFixCodes', !!a);
    ok('fix-rule.js има grFixCodes', !!b);
    ok('еднакъв текст', a === b, a !== b ? '\n--- grafik.js\n' + a + '\n--- fix-rule.js\n' + b : '');
    ok('fix-rule.js изнася grFixCodes', /^export\s*\{\s*grFixCodes\s*\};?\s*$/m.test(RULE));
    ok('handler.ts внася копието и проверява с него във fix_set', /import \{ grFixCodes \} from "\.\/fix-rule\.js";/.test(HANDLER) && /const allowed = grFixCodes\(setup, hpd,/.test(HANDLER));
    const sb = {}; vm.runInNewContext(RULE.replace(/^export\s*\{[^}]*\};?\s*$/m, '') + '\nthis.f=grFixCodes;', sb);
    const f = sb.f, P = { codes: SETUP.codes };
    const wd = f(SETUP, 8, false, '2026-11-02'), su = f(SETUP, 8, true, '2026-11-01');
    ok('първият е почивка', wd[0] === '' && su[0] === '');
    const kinds = {}; (SETUP.codes || []).forEach(c => { kinds[c.code] = c.kind; });
    ok('делник 8 ч.: всички кодове са във ВТР за месеца', wd.slice(1).every(c => !!kinds[c]), wd.join(','));
    ok('делник: кодът на „П“ за сезона е вътре', wd.indexOf((SETUP.letter_map.filter(l => l.letter === 'П' && l.day_kind === SETUP.season && l.hours_per_day == null)[0] || {}).code) >= 0, wd.join(','));
    ok('неделя: кодът на „П“ за „Н“ е вътре, делничният — не', su.indexOf((SETUP.letter_map.filter(l => l.letter === 'П' && l.day_kind === 'Н' && l.hours_per_day == null)[0] || {}).code) >= 0 &&
      su.indexOf((SETUP.letter_map.filter(l => l.letter === 'П' && l.day_kind === SETUP.season && l.hours_per_day == null)[0] || {}).code) < 0, su.join(','));
    ok('отсъствията — в двата дни', (SETUP.codes || []).filter(c => c.kind === 'absence').every(c => wd.indexOf(c.code) >= 0 && su.indexOf(c.code) >= 0));
    const h4 = f(SETUP, 4, false, '2026-11-02');
    ok('4 ч. — различен списък от 8 ч. (по реда на договора)', h4.join() !== wd.join(), h4.join(','));
    const hol = f(Object.assign({}, SETUP, { day_codes: [{ day: '2026-11-02', code: wd[1] }] }), 8, false, '2026-11-02');
    ok('празничният код на датата — при 8 ч.', hol.indexOf(wd[1]) >= 0);
    void P;
  }

  section('2. ТРЗ, „одобрен от регионалния“: двоен клик по клетка → модал → причина задължителна → fix_set → маркировка');
  {
    const h = await ready(TRZ, 'approved_regional');
    const c = cell(h, 'st-1', 2), was = snapCode(h, 'st-1', 2), off0 = offOf(h, 'st-1');
    ok('клик — избор, двоен клик — модалът (24.12.2026)', !!c && /^grFixClick\(/.test(c.getAttribute('onclick')) && /^grFixDbl\('st-1',1,event\)/.test(c.getAttribute('ondblclick')), c && c.getAttribute('onclick') + ' / ' + c.getAttribute('ondblclick'));
    realClick(h.w, c, 'клетка 2-ри');
    ok('един клик не отваря модала', !h.doc.getElementById('gr-fix-modal'));
    dbl(h, cell(h, 'st-1', 2));
    const mo = h.doc.getElementById('gr-fix-modal');
    ok('модалът се отвори', !!mo);
    ok('…казва кода по графика', /По графика: .*/.test(h.doc.getElementById('gr-fix-calc').textContent) && h.doc.getElementById('gr-fix-calc').textContent.indexOf(was) >= 0);
    const sel = h.doc.getElementById('gr-fix-code');
    const opts = Array.from(sel.options).map(o => o.value);
    ok('списъкът = grFixCodes за договора и деня', opts.join('|') === h.w.grFixCodes(SETUP, 8, false, '2026-11-02').join('|'), opts.join(','));
    ok('избран е сегашният код', sel.value === was);
    ok('без „↩ Върни изчисленото“ (още няма поправка)', !h.doc.getElementById('gr-fix-del'));
    const E0 = h.w.GrafikEngine, P0 = E0.prepare(SETUP);
    const nc = h.w.grFixCodes(SETUP, 8, false, '2026-11-02').filter(x => x && (P0.codes[x] || {}).kind === 'work' && E0.codeHours(P0, x, 8) !== E0.codeHours(P0, was, 8))[0];
    ok('има работен код с други часове за проба', !!nc, nc);
    sel.value = nc;
    realClick(h.w, h.doc.getElementById('gr-fix-save'), '💾 без причина'); await ticks(4);
    ok('празна причина → няма заявка', !h.S.calls.some(x => x.action === 'fix_set'));
    ok('…и текст', h.calls.toast.some(t => /причина/i.test(t)), h.calls.toast.slice(-1)[0]);
    h.doc.getElementById('gr-fix-reason').value = 'работи 10 ч. по заповед';
    realClick(h.w, h.doc.getElementById('gr-fix-save'), '💾'); await ticks(8);
    const call = h.S.calls.filter(x => x.action === 'fix_set')[0];
    ok('fix_set: обект, месец, човек, ден, код, причина', !!call && call.store === 'Кърджали' && call.month === '2026-11' && call.staff_id === 'st-1' && call.day === 2 && call.code === nc && call.reason === 'работи 10 ч. по заповед', JSON.stringify(call));
    ok('модалът е затворен', !h.doc.getElementById('gr-fix-modal') || !h.doc.getElementById('gr-fix-modal').classList.contains('open'));
    const c2 = cell(h, 'st-1', 2);
    ok('клетката — новият код и маркировка', !!c2 && c2.classList.contains('gr-fixed') && c2.textContent.indexOf(nc) === 0 && !!c2.querySelector('.gr-fix-mark'), c2 && c2.outerHTML.slice(0, 200));
    const t = c2.getAttribute('title');
    ok('подсказката: стар → нов, причина, кой', t.indexOf('коригирано от ТРЗ: ' + was + ' → ' + nc) >= 0 && t.indexOf('работи 10 ч. по заповед') >= 0 && t.indexOf('Ваня ТРЗ') >= 0, t);
    const P = h.w.GrafikEngine.prepare(SETUP), dh = h.w.GrafikEngine.codeHours(P, nc, 8) - h.w.GrafikEngine.codeHours(P, was, 8);
    ok('Офиц. — по кодовете след поправката (' + off0 + ' + ' + dh + ')', Math.abs(offOf(h, 'st-1') - (off0 + dh)) < 1e-9, offOf(h, 'st-1'));
    ok('другият ред — непипнат', !cell(h, 'st-2', 2).classList.contains('gr-fixed'));
    ok('работният график не е пипнат (буквите)', h.w.grRows['st-1'].letters[1] === 'П');
    ok('часовете наистина се местят (не тавтология)', dh !== 0, dh);
    ok('извън нормата → предупреждение, не забрана', h.calls.toast.some(t2 => /^⚠ ИВАН: .* — извън нормата\. Поправката е записана\./.test(t2)), h.calls.toast.slice(-1)[0]);

    section('3. Махане: „↩ Върни изчисленото“ → fix_delete → обратно');
    dbl(h, cell(h, 'st-1', 2));
    ok('модалът — с „↩ Върни изчисленото“ и причината', !!h.doc.getElementById('gr-fix-del') && h.doc.getElementById('gr-fix-reason').value === 'работи 10 ч. по заповед');
    realClick(h.w, h.doc.getElementById('gr-fix-del'), '↩'); await ticks(8);
    const d = h.S.calls.filter(x => x.action === 'fix_delete')[0];
    ok('fix_delete с id-то', !!d && d.id === 'fx-1', JSON.stringify(d));
    ok('клетката — обратно изчисленото, без маркировка', !cell(h, 'st-1', 2).classList.contains('gr-fixed') && cell(h, 'st-1', 2).textContent.indexOf(was) === 0);
    ok('Офиц. — обратно', Math.abs(offOf(h, 'st-1') - off0) < 1e-9);

    section('3б. Работният изглед — без поправките (т.4); мобилният официален — ✎ и подсказка; часовете на госта');
    h.S.fixes.push({ id: 'fx-w', staff_id: 'st-1', day: 2, code: '', prev_code: was, reason: 'почивка', created_by: 'trz@temax.bg', updated_by: 'trz@temax.bg' });
    await h.w.grLoadMonth(); await ticks(6);
    const offFixed = h.w.grCalcById('st-1').official;
    ok('официалният: часовете с поправката', offFixed < off0, offFixed + ' / ' + off0);
    const mob = h.w.grMobCodeText(h.w.GrafikEngine.prepare(SETUP), h.w.grCalcById('st-1'), 1, 'П');
    ok('мобилният: ✎ + почивка, не „няма код“', /gr-fix-mark/.test(mob) && /почивка/.test(mob) && !/няма код/.test(mob) && /коригирано от ТРЗ/.test(mob), mob);
    h.w.grToggleOfficial(); await ticks(2);
    const xw = h.w.grCalcById('st-1');
    ok('работният: x.official / кодът — изчислените, без поправката', xw.official === off0 && xw.codes[1] === was && !xw.fixed, xw.official + ' ' + xw.codes[1]);
    h.w.grToggleOfficial(); await ticks(2);
    const gr = { staff_id: 'g-1', hours_per_day: 8, codes: h.S.snapshot.rows[0].codes.slice() };
    h.w.grData.official = { elsewhere: {}, missing: [], guests: [{ store: 'Шумен', status: 'approved', rows: [gr], changes: [], fixes: [] }] };
    const g0 = h.w.grGuestHrs(gr);
    h.w.grData.official.guests[0].fixes = [{ staff_id: 'g-1', day: 2, code: '' }];
    const g1 = h.w.grGuestHrs(gr);
    ok('гостът: „Офиц. ч.“ — с поправката от работния му обект', parseFloat(g1.replace(',', '.')) < parseFloat(g0.replace(',', '.')), g0 + ' → ' + g1);
    h.w.grData.official = undefined;
  }

  section('4. Excel за ТРЗ и печатът: поправеният код, цвят, бележка; ред с поправка извън нормата — бележка (решение Б)');
  {
    const h = await ready(TRZ, 'approved');
    const was = snapCode(h, 'st-1', 2);
    h.S.fixes.push({ id: 'fx-a', staff_id: 'st-1', day: 2, code: '', prev_code: was, reason: 'не е идвал', created_by: 'trz@temax.bg', updated_by: 'trz@temax.bg', updated_at: '2026-12-18T10:00:00Z' });
    await h.w.grLoadMonth(); await ticks(6);
    const m = h.w.grExportModel();
    const r1 = m.rows.filter(r => r.name === 'Иван Иванов')[0];
    ok('Excel (модел): денят — почивка', r1 && r1.codes[1] === '', r1 && r1.codes.slice(0, 4).join(','));
    ok('…клетката с цвета и бележката на поправката', r1.cell[2] && r1.cell[2].fill === h.w.GR_FIX_XL && /коригирано от ТРЗ: .* → почивка · не е идвал/.test(r1.cell[2].note), JSON.stringify(r1.cell[2]));
    ok('…редът е извън нормата, с бележка „след поправка на ТРЗ“', /извън нормата \(след поправка на ТРЗ\)$/.test(r1.off), r1.off);
    ok('…и НЕ спира файла (решение Б)', !m.blocking.some(b => /Иван Иванов/.test(b)), m.blocking.join(' | '));
    const wb = h.w.grBuildTrzWorkbook(m, ExcelJS);
    let found = null; wb.worksheets[0].eachRow(row => row.eachCell({ includeEmpty: true }, c => { if (c.note && /коригирано от ТРЗ/.test(typeof c.note === 'string' ? c.note : JSON.stringify(c.note))) found = c; }));
    ok('Excel файлът — бележката в клетката', !!found);
    h.w.grPrintGrafik(); await ticks(2);
    const fixTd = h.doc.querySelector('#grp-tbl td.grp-fix');
    ok('печатът — клетката с класа на поправката и подсказката', !!fixTd && /коригирано от ТРЗ/.test(fixTd.getAttribute('title') || ''));
    ok('печатът — бележката до името', /след поправка на ТРЗ/.test(h.doc.getElementById('grp-tbl').textContent));

    // Без поправка — както досега: ред извън нормата спира.
    h.S.fixes = [];
    h.S.snapshot.rows.filter(r => r.staff_id === 'st-2')[0].codes[1] = '';
    await h.w.grLoadMonth(); await ticks(6);
    const m2 = h.w.grExportModel();
    ok('без поправка, извън нормата → отказ, както днес', m2.blocking.some(b => /Мария Петрова: .* — извън нормата\./.test(b)), m2.blocking.join(' | '));
  }

  section('5. Присъствената: поправеният код; промяна от „Промени“ в същия ден печели (решение А)');
  {
    const h = await ready(TRZ, 'approved', { changes: [{ id: 'ch-1', staff_id: 'st-2', day: 3, actual: 'Б', reason: 'болничен', planned_letter: 'П', planned_code: '', trz_done: false }] });
    const was1 = snapCode(h, 'st-1', 2), was2 = snapCode(h, 'st-2', 3);
    h.S.fixes.push({ id: 'fx-b', staff_id: 'st-1', day: 2, code: '', prev_code: was1, reason: 'почивка', created_by: 'trz@temax.bg', updated_by: 'trz@temax.bg' });
    const nc = otherCode(h, was2);
    h.S.fixes.push({ id: 'fx-c', staff_id: 'st-2', day: 3, code: nc, prev_code: was2, reason: 'друга смяна', created_by: 'trz@temax.bg', updated_by: 'trz@temax.bg' });
    await h.w.grLoadMonth(); await ticks(6);
    const pm = h.w.grPresenceModel(0);
    const pr1 = pm.p.rows.filter(r => r.name === 'Иван Иванов')[0], pr2 = pm.p.rows.filter(r => r.name === 'Мария Петрова')[0];
    ok('Иван, 2-ри — почивка (поправката)', !pr1.cells[1].code && !(typeof pr1.cells[1].v === 'number' && pr1.cells[1].v > 0), JSON.stringify(pr1.cells[1]));
    ok('Мария, 3-ти — „Б“ от „Промени“, не поправката', pr2.cells[2].code === 'Б' || pr2.cells[2].v === 'Б', JSON.stringify(pr2.cells[2]));
    ok('…Иван 3-ти — без промяна (изчисленото)', pr1.cells[2].code === snapCode(h, 'st-1', 3), JSON.stringify(pr1.cells[2]));
  }

  section('6. Управителят: вижда маркировката и подсказката, клик — без модал; „подаден“ и чернова — без модал');
  {
    const h = await ready(MGR, 'approved');
    h.S.fixes.push({ id: 'fx-d', staff_id: 'st-1', day: 2, code: '', prev_code: snapCode(h, 'st-1', 2), reason: 'не е идвал', created_by: 'trz@temax.bg', updated_by: 'trz@temax.bg' });
    await h.w.grLoadMonth(); await ticks(6);
    const c = cell(h, 'st-1', 2);
    ok('управителят: маркировка + подсказка', c.classList.contains('gr-fixed') && /коригирано от ТРЗ: .* → почивка · не е идвал · Ваня ТРЗ/.test(c.getAttribute('title')), c.getAttribute('title'));
    ok('…клик — избор на клетка, не поправка', /^grSelect\(/.test(c.getAttribute('onclick')));
    ok('…и подсказката не кани на поправка', c.getAttribute('title').indexOf('поправка от ТРЗ') < 0);
    ok('…в работния изглед — без маркировка', (h.w.grToggleOfficial(), !cell(h, 'st-1', 2).classList.contains('gr-fixed')));
    for (const st of ['submitted', 'draft']) {
      const t = env(TRZ); await load(t); await file(t, st);
      const tc = cell(t, 'st-1', 2);
      ok('ТРЗ при „' + st + '“: клик — без модал', !!tc ? !/grFix/.test(tc.getAttribute('onclick') + tc.getAttribute('ondblclick')) : st === 'draft');
      t.w.grFixOpen('st-1', 1);
      ok('ТРЗ при „' + st + '“: grFixOpen не отваря нищо', !t.doc.getElementById('gr-fix-modal'));
    }
    const a = await ready(ADM, 'approved_regional');
    ok('admin при „одобрен от регионалния“ — двоен клик отваря поправка', /grFixDbl/.test(cell(a, 'st-1', 2).getAttribute('ondblclick')));
  }

  section('7. Подадено наново (т.9): подсказката казва разликата и „денят вече не е работен“');
  {
    const h = await ready(TRZ, 'approved');
    const was = snapCode(h, 'st-1', 2);
    h.S.fixes.push({ id: 'fx-e', staff_id: 'st-1', day: 2, code: was, prev_code: 'X-СТАР', reason: 'стара поправка', created_by: 'trz@temax.bg', updated_by: 'trz@temax.bg' });
    h.S.snapshot.rows.filter(r => r.staff_id === 'st-1')[0].codes[3] = '';
    h.S.fixes.push({ id: 'fx-f', staff_id: 'st-1', day: 4, code: otherCode(h, was), prev_code: was, reason: 'смяна', created_by: 'trz@temax.bg', updated_by: 'trz@temax.bg' });
    await h.w.grLoadMonth(); await ticks(6);
    const t2 = cell(h, 'st-1', 2).getAttribute('title'), t4 = cell(h, 'st-1', 4).getAttribute('title');
    ok('различен код → „подаден наново: тогава … сега …“', t2.indexOf('графикът е подаден наново: тогава X-СТАР, сега ' + was) >= 0 && t2.indexOf('поправката важи') >= 0, t2);
    ok('сега почивка (беше работен) → „денят вече не е работен“', t4.indexOf('тогава ' + was + ', сега почивка — денят вече не е работен') >= 0, t4);
    ok('…поправката пак важи в клетката', cell(h, 'st-1', 4).classList.contains('gr-fixed'));
  }

  section('8. Отчетът по хора — с поправките; два договора — по реда си; етикетите в одита');
  {
    const h = await ready(TRZ, 'approved');
    const snap = JSON.parse(JSON.stringify(h.S.snapshot));
    const data = (fixes) => ({ stores: [{ store: 'Кърджали', company: 'ТЕМАКС ЮГ ЕООД', status: 'approved', filed: true, setup: SETUP, snapshot: { rows: snap.rows }, changes: [], fixes }], egn: null });
    const base = h.w.grPeopleModel(data([]), '2026-11'), fx = h.w.grPeopleModel(data([{ staff_id: 'st-1', day: 2, code: '' }]), '2026-11');
    const col = 9, iv = m => m.rows.filter(r => r[3] === 'Иван Иванов')[0], mr = m => m.rows.filter(r => r[3] === 'Мария Петрова')[0];
    const P = h.w.GrafikEngine.prepare(SETUP), lost = h.w.GrafikEngine.codeHours(P, snapCode(h, 'st-1', 2), 8);
    ok('Отработени на Иван — с ' + lost + ' ч. по-малко', Math.abs(iv(base)[col] - iv(fx)[col] - lost) < 1e-9, iv(base)[col] + ' → ' + iv(fx)[col]);
    ok('Мария (друг ред) — без промяна', mr(base)[col] === mr(fx)[col]);
    const rows = [{ staff_id: 'a', codes: ['x', 'y'] }, { staff_id: 'b', codes: ['x', 'y'] }];
    const out = h.w.grFixApply(rows, [{ staff_id: 'b', day: 2, code: 'Z' }]);
    ok('grFixApply: само редът на своя staff_id (втори договор)', out[0] === rows[0] && out[1].codes.join() === 'x,Z' && rows[1].codes.join() === 'x,y');
    ok('grFixApply: без поправки — същият масив', h.w.grFixApply(rows, []) === rows);
    const L = UI;
    ok('етикетите в одита: добавяне, промяна, махане', /grafik_official_fix_create: '✏️ поправка от ТРЗ'/.test(L) && /grafik_official_fix_update: '✏️ промени поправка от ТРЗ'/.test(L) && /grafik_official_fix_delete: '↩ махна поправка от ТРЗ'/.test(L));
  }

  section('9. „✎ Промени“ и „🖨 Промени за подпис“: „По график“ — поправеният официален код (решение на Тенчо 18.12); planned_code не се пипа');
  {
    // 2-ри (пон) — смяна ЛД вместо П, с поправка; 3-ти — смяна без поправка; 5-и (чет, махнат от официалния — напр. правило 2) — Б с поправка на работен код;
    // 4-ти (сряда) — Б с поправка „почивка“ → само в работния.
    const ch = [
      { id: 'ch-a', staff_id: 'st-1', day: 2, actual: 'ЛД', reason: 'по молба', planned_letter: 'П', planned_code: 'СНИМКА-2', trz_done: false },
      { id: 'ch-b', staff_id: 'st-1', day: 3, actual: 'ЛД', reason: 'по молба', planned_letter: 'П', planned_code: 'СНИМКА-3', trz_done: false },
      { id: 'ch-c', staff_id: 'st-2', day: 5, actual: 'Б', reason: 'болничен', planned_letter: 'П', planned_code: '', trz_done: false },
      { id: 'ch-d', staff_id: 'st-2', day: 4, actual: 'Б', reason: 'болничен', planned_letter: 'П', planned_code: 'СНИМКА-4', trz_done: false },
    ];
    const h = await ready(MGR, 'approved', { changes: ch });
    const E0 = h.w.GrafikEngine, P0 = E0.prepare(SETUP), wd = h.w.grFixCodes(SETUP, 8, false, '2026-11-02').filter(x => x && (P0.codes[x] || {}).kind === 'work');
    const sat = wd[0];
    h.S.snapshot.rows.filter(r => r.staff_id === 'st-2')[0].codes[4] = '';   // 5-и — без официален код
    const nc = wd.filter(x => x !== snapCode(h, 'st-1', 2))[0];
    ok('5-и — без официален код в снимката (за проба)', snapCode(h, 'st-2', 5) === '');
    h.S.fixes.push({ id: 'fx-p1', staff_id: 'st-1', day: 2, code: nc, prev_code: snapCode(h, 'st-1', 2), reason: 'смяна по заповед', created_by: 'trz@temax.bg', updated_by: 'trz@temax.bg' });
    h.S.fixes.push({ id: 'fx-p2', staff_id: 'st-2', day: 5, code: sat, prev_code: '', reason: 'работила в събота', created_by: 'trz@temax.bg', updated_by: 'trz@temax.bg' });
    h.S.fixes.push({ id: 'fx-p3', staff_id: 'st-2', day: 4, code: '', prev_code: snapCode(h, 'st-2', 4), reason: 'не е работен', created_by: 'trz@temax.bg', updated_by: 'trz@temax.bg' });
    await h.w.grLoadMonth(); await ticks(6);
    h.w.grView = 'changes'; h.w.grRender(); await ticks(2);
    const td = id => h.doc.querySelectorAll('#gr-ch-' + id + ' td')[2];
    ok('списъкът се рисува', !!h.doc.getElementById('gr-ch-tbl'));
    ok('с поправка: „П / <поправеният код> ✎“, маркиран', td('ch-a').textContent === 'П / ' + nc + ' ✎' && td('ch-a').classList.contains('gr-ch-fixed'), td('ch-a') && td('ch-a').outerHTML);
    ok('…подсказката — стар → нов, причина, кой', /коригирано от ТРЗ: .* → .* · смяна по заповед · Ваня ТРЗ/.test(td('ch-a').getAttribute('title') || ''), td('ch-a').getAttribute('title'));
    ok('без поправка — записаното planned_code, без маркировка', td('ch-b').textContent === 'П / СНИМКА-3' && !td('ch-b').classList.contains('gr-ch-fixed'), td('ch-b').textContent);
    ok('поправка „почивка“ → „П / почивка ✎“', td('ch-d').textContent === 'П / почивка ✎', td('ch-d').textContent);
    ok('Б в ден, поправен на почивка → „само в работния“', !!h.doc.querySelector('#gr-ch-ch-d .gr-ch-offday'));
    ok('Б в ден без код, поправен на работен код → НЕ е „само в работния“', !h.doc.querySelector('#gr-ch-ch-c .gr-ch-offday'));
    const list = h.w.grPrintChangesList();
    const it = id => list.filter(x => x.c.id === id)[0];
    ok('печатът: с поправка — „(поправка на ТРЗ)“', !!it('ch-a') && it('ch-a').planned.join() === 'П / ' + nc + ' (поправка на ТРЗ)', it('ch-a') && it('ch-a').planned.join());
    ok('печатът: без поправка — planned_code', it('ch-b').planned.join() === 'П / СНИМКА-3');
    ok('печатът: Б в ден без код, поправен на работен код — В документа', !!it('ch-c'));
    ok('печатът: Б в ден, поправен на почивка — НЕ е в документа (там е почивка)', !it('ch-d'));
    h.w.grPrintChanges(); await ticks(2);
    const pt = h.doc.getElementById('mod-print').textContent;
    ok('печатът (рендер) — текстът с поправката', pt.indexOf('П / ' + nc + ' (поправка на ТРЗ)') >= 0);
    ok('planned_code в данните — непипнат; нито една заявка за запис', h.w.grChanges.filter(c => c.id === 'ch-a')[0].planned_code === 'СНИМКА-2' &&
      !h.S.calls.some(c => /^(changes_save|changes_period_save|fix_set|fix_delete)$/.test(c.action)));
    h.S.fixes = []; await h.w.grLoadMonth(); await ticks(6);
    const l2 = h.w.grPrintChangesList();
    ok('без поправките — Б в ден без код не е в документа, Б в сряда е (както досега)', !l2.some(x => x.c.id === 'ch-c') && l2.some(x => x.c.id === 'ch-d'));
    ok('без поправките — „По график“ = planned_code', l2.filter(x => x.c.id === 'ch-a')[0].planned.join() === 'П / СНИМКА-2');
  }

  report();
})();
