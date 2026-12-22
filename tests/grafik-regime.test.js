/* Работен график — режим на работното време по обект и месец (ВТР чл. 18, решение на Тенчо 22.12.2026;
   сесия grafik-sezoni-portal). Проверява екрана:
   — „🕐 Смени и букви“ → картата „📅 Режим по обекти“: обекти × месеци, по заповед (удебелено, основанието) /
     по подразбиране (сиво), 📤 за подаден;
   — ТРЗ: масов запис (месец, режим, „всички от дружеството“, основание) с реален клик → regime_save; клик по
     клетка → само този обект; „↩ По подразбиране“ → regime_clear; без основание / без обекти — без заявка;
     подаден обект → предупреждението казва, че не се променя;
   — регионалният вижда картата без формата и без кликаеми клетки; обектът няма „Смени и букви“ (regime_list
     не се вика);
   — горната лента на графика: „по заповед: …“ / „по подразбиране“ / „от подадения график“;
   — официалният (grExportModel): подаденият — режимът от снимката;
   — двигателят: януари 2027 Кърджали З1 → ЗД/1 = Д5/З; Добрич З2 → ЗД = Д4/З (в режим II се пише ЗД), ЛД = Д4/З.
   grafik-api е фалшив сървър в паметта; правилата на сървъра — в handler.test.ts („режим: …“, Deno).
   node tests/grafik-regime.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, ticks, realClick, fire } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));
const SETUP11 = ET.setups['2026-11'];

const TRZ = { id: 'u-trz', email: 'trz@temax.bg', display_name: 'Ваня ТРЗ', role: 'admin', store_name: 'Централен офис' };
const REG = { id: 'u-reg', email: 'reg@temax.bg', display_name: 'Регионален', role: 'accounting', store_name: 'Централен офис' };
const MGR = { id: 'u-mgr', email: 'mgr.k@temax.bg', display_name: 'Управител Кърджали', role: 'manager', store_name: 'Кърджали' };

const C3 = 'c3', C4 = 'c4', CY = 'cy';
const CO = { c3: '"ТЕМАКС ТЪРГОВСКИ ЦЕНТЪР ЗА ДОМА 3" ЕООД', c4: '"ТЕМАКС ТЪРГОВСКИ ЦЕНТЪР ЗА ДОМА 4" ЕООД', cy: '"ТЕМАКС ЮГ" ЕООД' };
const STORES = [['Габрово', C4], ['Добрич', C3], ['Кърджали', C3], ['Монтана', C4], ['Раднево', CY], ['Шумен', C3]];
// Подразбирането след data стъпката: 11–4 → З1, 5–10 → Л.
const DEF = (k) => { const m = +k.slice(5, 7); return m >= 5 && m <= 10 ? 'Л' : 'З1'; };
const LAB = { 'Л': 'Лято (до 20:00)', 'З1': 'Зима 1 (до 19:30)', 'З2': 'Зима 2 (до 19:00)' };
const ALLOWED = (k) => DEF(k) === 'Л' ? ['Л'] : ['З1', 'З2'];

function env(user, opt) {
  opt = opt || {};
  const S = { calls: [], regimes: [], filed: opt.filed || [] };
  const kind = user === TRZ ? 'trz' : user === REG ? 'regional' : 'manager';
  const months = (from, n) => { const out = []; let y = +from.slice(0, 4), m = +from.slice(5, 7); for (let i = 0; i < n; i++) { out.push(y + '-' + (m < 10 ? '0' : '') + m); if (++m > 12) { m = 1; y++; } } return out; };
  const cell = (store, k) => {
    const o = S.regimes.filter(r => r.store_name === store && r.month === k + '-01')[0];
    const season = o ? o.regime : DEF(k);
    return { season, label: LAB[season], source: o ? 'order' : 'default', basis: o ? { basis: o.basis, set_by_name: o.set_by_name, set_at: '2026-12-22T10:00:00Z' } : null,
      default: DEF(k), allowed: ALLOWED(k), labels: ALLOWED(k).map(c => ({ code: c, label: LAB[c] })), filed: S.filed.indexOf(store + '|' + k) >= 0, filed_season: S.filed.indexOf(store + '|' + k) >= 0 ? 'З2' : null };
  };
  S.handle = (b) => {
    S.calls.push(JSON.parse(JSON.stringify(b)));
    switch (b.action) {
      case 'me': return { status: 200, body: { ok: true, kind, can_admin: false, name: user.display_name, email: user.email, unlocked: true, can_approve: kind !== 'manager',
        stores: [{ name: 'Кърджали', can_edit: kind === 'manager', in_scope: true }] } };
      case 'shifts_get':
        if (kind === 'manager') return { status: 403, body: { ok: false, reason: 'forbidden', message: 'не' } };
        return { status: 200, body: { ok: true, vtrs: [{ id: 'v1', name: 'ВТР' }], codes: SETUP11.codes, letters: [], stores: STORES.map(s => s[0]), can_edit: kind === 'trz' } };
      case 'regime_list': {
        if (kind === 'manager') return { status: 403, body: { ok: false, reason: 'forbidden', message: 'не' } };
        const ms = months(b.from, b.count || 6);
        return { status: 200, body: { ok: true, months: ms, can_edit: kind === 'trz',
          // Както grafik-api: само по азбука на обекта (не по дружество) — групирането е работа на екрана.
          stores: STORES.slice().sort((a, b2) => a[0].localeCompare(b2[0], 'bg')).map(s => {
            const cells = {}; ms.forEach(k => { cells[k] = cell(s[0], k); });
            return { store: s[0], company_id: s[1], company: CO[s[1]], cells };
          }) } };
      }
      case 'regime_save': {
        if (kind !== 'trz') return { status: 403, body: { ok: false, reason: 'forbidden', message: 'Режима по обекти записват admin и ТРЗ.' } };
        b.stores.forEach(n => {
          S.regimes = S.regimes.filter(r => !(r.store_name === n && r.month === b.month + '-01'));
          S.regimes.push({ store_name: n, month: b.month + '-01', regime: b.regime, basis: b.basis, set_by_name: user.display_name });
        });
        return { status: 200, body: { ok: true, saved: b.stores.length, filed: b.stores.filter(n => S.filed.indexOf(n + '|' + b.month) >= 0) } };
      }
      case 'regime_clear': {
        const n0 = S.regimes.length;
        S.regimes = S.regimes.filter(r => !(b.stores.indexOf(r.store_name) >= 0 && r.month === b.month + '-01'));
        return { status: 200, body: { ok: true, deleted: n0 - S.regimes.length, filed: [] } };
      }
      case 'load_month': {
        const setup = Object.assign({}, SETUP11, { missing: [], extra_days: [], day_codes: [], sectors: [], company: { name: 'ТЕМАКС' }, store: { blank_name: 'Темакс' }, approver: 'Т' }, opt.setup || {});
        return { status: 200, body: { ok: true, store: b.store, month: b.month + '-01', can_edit: true, status: 'draft', month_row: null,
          staff: [], rows: [], prev_rows: [], setup, fixes: [], fix_names: {}, can_fix: false } };
      }
      case 'log': return { status: 200, body: { ok: true } };
    }
    return { status: 200, body: { ok: true } };
  };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') >= 0) {
      const r = S.handle(JSON.parse(init.body));
      return Promise.resolve({ ok: r.status < 400, status: r.status, json: () => Promise.resolve(r.body) });
    }
    return orig.apply(this, arguments);
  };
  h.w.today = () => '2026-12-22';
  h.w.grMonth = '2027-01';
  h.S = S;
  return h;
}
const $ = (h, id) => h.doc.getElementById(id);
const calls = (h, a) => h.S.calls.filter(c => c.action === a);
const cellOf = (h, store, k) => h.doc.querySelector('#gr-rg-tbl tr.gr-rg-row[data-store="' + store + '"] td.gr-rg-cell[data-month="' + k + '"]');
async function openShifts(h) {
  await guard('loadGrafik() не хвърля', () => h.w.loadGrafik()); await ticks(6);
  await guard('grSetView(shifts) не хвърля', () => h.w.grSetView('shifts')); await ticks(8);
}
const setSel = (h, id, val) => { const el = $(h, id); el.value = val; fire(h.w, el, 'change'); };

(async () => {
  section('1. ТРЗ: картата — обекти × месеци, групирани по дружества, по подразбиране');
  {
    const h = env(TRZ, { filed: ['Кърджали|2027-01'] });
    await openShifts(h);
    ok('regime_list е викнат от текущия месец, 6 месеца', calls(h, 'regime_list').length === 1 && calls(h, 'regime_list')[0].from === '2026-12' && calls(h, 'regime_list')[0].count === 6, JSON.stringify(calls(h, 'regime_list')));
    ok('картата е над буквите', !!$(h, 'gr-regime') && !!$(h, 'gr-shifts') && ($(h, 'gr-regime').compareDocumentPosition($(h, 'gr-shifts')) & 4) === 4);
    const heads = Array.from(h.doc.querySelectorAll('#gr-rg-tbl thead th')).map(t => t.textContent);
    ok('колоните: Обект + дек 2026 … май 2027', heads.join('|') === 'Обект|дек 2026|яну 2027|фев 2027|мар 2027|апр 2027|май 2027', heads.join('|'));
    const co = Array.from(h.doc.querySelectorAll('#gr-rg-tbl tr.gr-rg-co')).map(t => t.textContent);
    ok('всяко дружество — веднъж, по азбука', co.length === 3 && co[0].indexOf('ДОМА 3') >= 0 && co[1].indexOf('ДОМА 4') >= 0 && co[2].indexOf('ЮГ') >= 0, co.join(' / '));
    const seq = Array.from(h.doc.querySelectorAll('#gr-rg-tbl tbody tr')).map(t => t.classList.contains('gr-rg-co') ? '#' + t.textContent.replace(/.*ДОМА (\d).*/, '$1').replace(/.*ЮГ.*/, 'Ю') : t.getAttribute('data-store'));
    ok('обектите — под своето дружество, вътре по азбука', seq.join('|') === '#3|Добрич|Кърджали|Шумен|#4|Габрово|Монтана|#Ю|Раднево', seq.join('|'));
    const boxes = Array.from(h.doc.querySelectorAll('input.gr-rg-st')).map(x => x.value);
    ok('отметките — в същия ред', boxes.join('|') === 'Добрич|Кърджали|Шумен|Габрово|Монтана|Раднево', boxes.join('|'));
    const k = cellOf(h, 'Кърджали', '2027-01');
    ok('Кърджали януари — З1 по подразбиране, сиво', k && k.getAttribute('data-season') === 'З1' && k.classList.contains('gr-rg-def') && k.textContent.indexOf('по подр.') >= 0, k && k.outerHTML.slice(0, 200));
    ok('подаден — 📤 и подсказка', k.textContent.indexOf('📤') >= 0 && k.getAttribute('title').indexOf('подаден със З2') >= 0, k.getAttribute('title'));
    ok('подаден с друг режим — „подаден със З2“ в клетката', /📤 подаден със З2/.test(k.textContent), k.textContent);
    ok('неподаден — без 📤', cellOf(h, 'Шумен', '2027-01').textContent.indexOf('📤') < 0);
    const may = cellOf(h, 'Кърджали', '2027-05');
    ok('май — Л, без клик (един режим)', may.getAttribute('data-season') === 'Л' && !may.getAttribute('onclick'));
    ok('формата е видима', !!$(h, 'gr-rg-form') && !!$(h, 'gr-rg-save'));
    const regs = Array.from($(h, 'gr-rg-regime').options).map(o => o.textContent);
    ok('режимите за избрания зимен месец — Зима 1 / Зима 2 (с часовете)', regs.join('|') === 'Зима 1 (до 19:30)|Зима 2 (до 19:00)', regs.join('|'));

    section('2. ТРЗ: масов запис — „всички от дружеството“, месец, режим, основание → regime_save');
    setSel(h, 'gr-rg-month', '2027-01'); await ticks(2);
    setSel(h, 'gr-rg-regime', 'З2'); await ticks(2);
    setSel(h, 'gr-rg-company', C3); await ticks(2);
    const ticked = Array.from(h.doc.querySelectorAll('input.gr-rg-st')).filter(x => x.checked).map(x => x.value);
    ok('отметнати са обектите на ТЦД 3', ticked.join('|') === 'Добрич|Кърджали|Шумен', ticked.join('|'));
    // Без основание — без заявка.
    realClick(h.w, $(h, 'gr-rg-save'), '💾'); await ticks(4);
    ok('без основание — няма regime_save', calls(h, 'regime_save').length === 0);
    // Махаме Кърджали и Шумен (остава Добрич) — заповедта е за Добрич.
    fire(h.w, Object.assign(h.doc.querySelector('input.gr-rg-st[value="Кърджали"]'), { checked: false }), 'change'); await ticks(2);
    fire(h.w, Object.assign(h.doc.querySelector('input.gr-rg-st[value="Шумен"]'), { checked: false }), 'change'); await ticks(2);
    const bs = $(h, 'gr-rg-basis'); bs.value = '  Заповед № 32 / 22.12.2026 '; fire(h.w, bs, 'input');
    ok('бутонът казва за колко обекта', $(h, 'gr-rg-save').textContent.indexOf('1 обекта') >= 0, $(h, 'gr-rg-save').textContent);
    realClick(h.w, $(h, 'gr-rg-save'), '💾'); await ticks(8);
    const sv = calls(h, 'regime_save');
    ok('regime_save: Добрич, 2027-01, З2, основанието (подрязано)', sv.length === 1 && JSON.stringify(sv[0].stores) === '["Добрич"]' && sv[0].month === '2027-01' && sv[0].regime === 'З2' && sv[0].basis === 'Заповед № 32 / 22.12.2026', JSON.stringify(sv));
    const d = cellOf(h, 'Добрич', '2027-01');
    ok('Добрич януари — З2 по заповед, удебелено', d.getAttribute('data-season') === 'З2' && d.classList.contains('gr-rg-ord') && d.textContent.indexOf('по подр.') < 0, d.outerHTML.slice(0, 220));
    ok('подсказката — основанието и кой', d.getAttribute('title').indexOf('по заповед: Заповед № 32 / 22.12.2026') >= 0 && d.getAttribute('title').indexOf('Ваня ТРЗ') >= 0, d.getAttribute('title'));
    ok('изборът на обекти е изчистен след записа', Array.from(h.doc.querySelectorAll('input.gr-rg-st')).every(x => !x.checked));
    ok('Кърджали — непипнат', cellOf(h, 'Кърджали', '2027-01').getAttribute('data-season') === 'З1');

    section('3. ТРЗ: клик по клетка → само този обект; подаден → предупреждение; „↩ По подразбиране“ → regime_clear');
    realClick(h.w, cellOf(h, 'Кърджали', '2027-01'), 'клетка Кърджали'); await ticks(2);
    const t2 = Array.from(h.doc.querySelectorAll('input.gr-rg-st')).filter(x => x.checked).map(x => x.value);
    ok('клетката избира само Кърджали и януари', t2.join('|') === 'Кърджали' && $(h, 'gr-rg-month').value === '2027-01', t2.join('|') + ' ' + $(h, 'gr-rg-month').value);
    setSel(h, 'gr-rg-regime', 'З2'); await ticks(2);
    realClick(h.w, $(h, 'gr-rg-save'), '💾'); await ticks(8);
    ok('основанието остава от предишния запис', calls(h, 'regime_save').length === 2 && calls(h, 'regime_save')[1].basis === 'Заповед № 32 / 22.12.2026');
    ok('тостът казва, че подаденият не се променя', /подадени \(не се променят до връщане\): Кърджали/.test($(h, 'toast').textContent), $(h, 'toast').textContent);
    realClick(h.w, cellOf(h, 'Добрич', '2027-01'), 'клетка Добрич'); await ticks(2);
    realClick(h.w, $(h, 'gr-rg-clear'), '↩'); await ticks(8);
    const cl = calls(h, 'regime_clear');
    ok('regime_clear: Добрич, 2027-01', cl.length === 1 && JSON.stringify(cl[0].stores) === '["Добрич"]' && cl[0].month === '2027-01', JSON.stringify(cl));
    ok('Добрич — пак по подразбиране', cellOf(h, 'Добрич', '2027-01').classList.contains('gr-rg-def') && cellOf(h, 'Добрич', '2027-01').getAttribute('data-season') === 'З1');
    // Без избрани обекти — без заявка.
    realClick(h.w, $(h, 'gr-rg-clear'), '↩'); await ticks(4);
    ok('без обекти — няма regime_clear', calls(h, 'regime_clear').length === 1);

    section('4. ◀ ▶ — следващите 6 месеца; летен месец — без запис');
    realClick(h.w, $(h, 'gr-rg-next'), '▶'); await ticks(8);
    ok('regime_list от 2027-06', calls(h, 'regime_list').slice(-1)[0].from === '2027-06');
    setSel(h, 'gr-rg-month', '2027-07'); await ticks(2);
    ok('юли — бутонът е изключен и пише, че е летен', $(h, 'gr-rg-save').disabled && $(h, 'gr-rg-form').textContent.indexOf('летен месец') >= 0);

    section('5. Одитът — етикетите и обектите');
    ok('етикетите на събитията', h.w.GR_AUDIT_LABEL.grafik_regime_set === '📅 режим по заповед' && h.w.GR_AUDIT_LABEL.grafik_regime_clear === '📅 режим по подразбиране');
  }

  section('6. Регионалният — вижда картата, без формата и без клик по клетка');
  {
    const h = env(REG);
    await openShifts(h);
    ok('картата е там', !!$(h, 'gr-rg-tbl') && $(h, 'gr-regime').textContent.indexOf('Само преглед') >= 0);
    ok('без формата', !$(h, 'gr-rg-form') && !$(h, 'gr-rg-save') && !$(h, 'gr-rg-clear'));
    ok('клетките не са кликаеми', Array.from(h.doc.querySelectorAll('td.gr-rg-cell')).every(td => !td.getAttribute('onclick')));
    ok('нито един запис', calls(h, 'regime_save').length + calls(h, 'regime_clear').length === 0);
  }

  section('7. Обектът — няма „Смени и букви“, regime_list не се вика');
  {
    const h = env(MGR);
    await openShifts(h);
    ok('без таба', !$(h, 'gr-shifts-tab') && !$(h, 'gr-regime'));
    ok('без regime_list', calls(h, 'regime_list').length === 0);
  }

  section('8. Горната лента: откъде е режимът — вижда го и обектът');
  for (const [src, extra, want] of [
    ['order', { season: 'З2', season_label: 'Зима 2 (до 19:00)', season_source: 'order', season_basis: { basis: 'Заповед № 32 / 22.12.2026', set_by_name: 'Ваня ТРЗ', set_at: '2026-12-22T10:00:00Z' } }, '(по заповед: Заповед № 32 / 22.12.2026)'],
    ['default', { season: 'З1', season_label: 'Зима 1 (до 19:30)', season_source: 'default', season_basis: null }, '(по подразбиране)'],
    ['snapshot', { season: 'З1', season_label: 'Зима 1 (до 19:30)', season_source: 'snapshot', season_basis: null }, '(от подадения график)'],
  ]) {
    const h = env(MGR, { setup: extra });
    h.w.localStorage.setItem('gr-official', '0');
    await guard('loadGrafik() не хвърля', () => h.w.loadGrafik()); await ticks(6);
    h.w.grStore = 'Кърджали'; await h.w.grLoadMonth(); await ticks(6);
    const s = $(h, 'gr-season'), x = $(h, 'gr-season-src');
    ok(src + ': „' + extra.season_label + ' ' + want + '“', s && s.textContent === extra.season_label && x && x.textContent === want, (s && s.textContent) + ' / ' + (x && x.textContent));
    if (src === 'order') ok('order: кой и кога — в подсказката', !!x && (x.getAttribute('title') || '').indexOf('Ваня ТРЗ') >= 0);
    if (src === 'order') ok('order: снимката при „Подай“ носи режима, с който са сметнати кодовете', h.w.grSnapshot().season === 'З2', JSON.stringify(h.w.grSnapshot().season));
    if (src === 'order') ok('order: синьо', !!x && /color:#1d4ed8/.test(x.getAttribute('style') || ''));
  }

  section('9. Официалният (grExportModel): подаденият — режимът от снимката, не текущият');
  {
    const h = env(MGR, { setup: { season: 'З2', season_label: 'Зима 2 (до 19:00)', season_source: 'order' } });
    h.w.localStorage.setItem('gr-official', '0');
    await guard('loadGrafik() не хвърля', () => h.w.loadGrafik()); await ticks(6);
    h.w.grStore = 'Кърджали'; await h.w.grLoadMonth(); await ticks(6);
    ok('чернова — текущият (З2, името му)', h.w.grExportModel().header.seasonLabel === 'Зима 2 (до 19:00)', h.w.grExportModel().header.seasonLabel);
    h.w.grData.status = 'submitted';
    h.w.grData.month_row = { id: 'm', status: 'submitted', snapshot: { rows: [], header: { season: 'З1', company_name: 'Т', store_blank_name: 'Т' } } };
    const sl = h.w.grExportModel().header.seasonLabel;
    ok('подаден със З1 — заглавието е З1, не „Зима 2“', sl === 'З1', sl);
  }

  section('10. Двигателят: януари 2027 по заповед — Кърджали З1, Добрич З2');
  {
    const h = env(MGR);
    const E = h.w.GrafikEngine;
    // Буквите от базата (22.12.2026): ЗД/1 — само З1 и Н; ЛД — З1 → Д5/З, З2 → Д4/З.
    const lm = SETUP11.letter_map.filter(l => l.letter !== 'ЗД/1').concat([
      { letter: 'ЗД/1', day_kind: 'З1', code: 'Д5/З', hours_per_day: null, internal_hours: 10.5 },
      { letter: 'ЗД/1', day_kind: 'Н', code: 'Д6/1', hours_per_day: null, internal_hours: 9 }]);
    const P = (season) => E.prepare(Object.assign({}, SETUP11, { season, letter_map: lm }));
    const mon = 1;   // 4.01.2027 — понеделник
    ok('Кърджали З1: ЗД/1 → Д5/З', E.officialCode(P('З1'), 'ЗД/1', mon, 8, '2027-01-04') === 'Д5/З', E.officialCode(P('З1'), 'ЗД/1', mon, 8, '2027-01-04'));
    ok('Кърджали З1: ЛД → Д5/З', E.officialCode(P('З1'), 'ЛД', mon, 8, '2027-01-04') === 'Д5/З');
    ok('Добрич З2 (режим II се пише ЗД, решение 22.12): ЗД → Д4/З', E.officialCode(P('З2'), 'ЗД', mon, 8, '2027-01-04') === 'Д4/З', E.officialCode(P('З2'), 'ЗД', mon, 8, '2027-01-04'));
    ok('Добрич З2: ЛД → Д4/З', E.officialCode(P('З2'), 'ЛД', mon, 8, '2027-01-04') === 'Д4/З', E.officialCode(P('З2'), 'ЛД', mon, 8, '2027-01-04'));
    ok('Добрич З2: ЗД/1 → обикновената смяна по договора (Д1/З)', E.officialCode(P('З2'), 'ЗД/1', mon, 8, '2027-01-04') === 'Д1/З', E.officialCode(P('З2'), 'ЗД/1', mon, 8, '2027-01-04'));
    ok('неделя — без сезон: ЗД/1 → Д6/1 и в двата', E.officialCode(P('З1'), 'ЗД/1', 7, 8, '2027-01-03') === 'Д6/1' && E.officialCode(P('З2'), 'ЗД/1', 7, 8, '2027-01-03') === 'Д6/1');
  }

  report();
})();
