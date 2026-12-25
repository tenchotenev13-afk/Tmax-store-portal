/* Работен график — човек с 2 договора: в работния изглед редът е ЧОВЕК и показва СБОРА (решение на Тенчо
   22.12.2026, сесия grafik-dva-dogovora-sbor; повод: Раднево 01.2027, 4 + 4 — „80“ и цел 80 вместо 160 / 160).
   „Часове“, целта, „До нормата“, цветът, 💡, броячът „N под 160“ и прозорецът „Под вътрешната норма“ — по сбора, на
   компютър и на телефон; разбивката по договори — в подсказката. Официалният изглед, снимката (Excel за ТРЗ,
   присъствената, отчетът по хора) и grSubmitIssues — по договор, без промяна.
   Данни: януари 2027 с ръчен почивен ден 01.01 (цел 20 × 8 = 160), setup на Враца (обезличен), измислени хора.
   Мутации (22.12.2026, върху копие на grafik.js) — 17 от 17 убити: показва само единия договор; сборът и в
   официалния (клетките, „До нормата“, без втората стойност); целта / часовете не са събрани; НО събрано (клетка, прозорец);
   празен ред по един договор; броячът по договор; телефонът по единия (часове, разлика); изключението не се пренася;
   часовете (и „О“) извън втория договор; 💡 при закръгляне; подсказката с официалните часове.
   node tests/grafik-dva-dogovora-sbor.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));
const E = require(path.join(ROOT, 'grafik-engine.js'));
const YM = '2027-01', DAY_OFF = [{ day: '2027-01-01', note: 'почивен' }];
const SETUP = Object.assign({}, F.setup, { extra_days: DAY_OFF, missing: [], sectors: [{ id: 'sec', name: 'Склад', sort_order: 1 }] });
const M = E.monthInfo(YM, DAY_OFF);
const USER = { id: 'u-mgr', email: 'mgr@temax.bg', display_name: 'Управител', role: 'manager', store_name: 'Враца' };

const mk = (id, hpd, extra) => Object.assign({ id, store_name: 'Враца', short_name: 'С-' + id, full_name: 'Служител ' + id, contract_title: 'Продавач', sector_id: 'sec', sort_order: 1, hours_per_day: hpd,
  hired_on: '2026-01-01', left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false }, extra || {});
const pair = extra => [mk('a', 4, Object.assign({ pair_id: 'p', pair_part: 1, contract_title: 'Шофьор' }, extra)), mk('b', 4, Object.assign({ pair_id: 'p', pair_part: 2, contract_title: 'Складов работник' }, extra))];
const reg = []; for (let i = 0; i < M.days; i++) if (M.dow[i] <= 5 && !M.holiday[i]) reg.push(i);
const days = (n, v) => { const L = new Array(M.days).fill(''); reg.slice(0, n).forEach(i => { L[i] = v; }); return L; };
const L160 = (() => { const L = days(0, ''); reg.filter((i, k) => k % 5 !== 4).slice(0, 16).forEach(i => { L[i] = '10'; }); return L; })();
const L153 = (() => { const L = L160.slice(); let i = L.lastIndexOf('10'); L[i] = '3'; return L; })();

// Мрежата се отваря през loadGrafik() с фалшив grafik-api — същия път като на живо.
async function open(staff, letters, opt) {
  opt = opt || {};
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: USER, data: {}, globals: { currentSession: 'sess.sig' } });
  h.w.localStorage.setItem('gr-grid-group', 'flat');
  if (opt.mobile) { h.w.grStarted = true; /* иначе телефонът на управителя отваря „✅ Днес“ */ h.w.matchMedia = q => ({ matches: /max-width:\s*767px/.test(q) }); }
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const a = JSON.parse(init.body).action;
    const body = a === 'me' ? { ok: true, kind: 'manager', can_admin: false, name: USER.display_name, email: USER.email, unlocked: true, stores: [{ name: 'Враца', can_edit: true, in_scope: true }] }
      : a === 'load_month' ? { ok: true, store: 'Враца', month: YM + '-01', can_edit: true, can_reopen: false, status: 'draft', month_row: { id: 'm', status: 'draft' }, staff,
        rows: staff.filter(s => letters[s.id]).map(s => ({ month_id: 'm', staff_id: s.id, letters: letters[s.id].slice(), locked: {} })), prev_rows: [], setup: SETUP }
      : { ok: true, changes: [], names: {}, trip_stores: [] };
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(body))) });
  };
  h.w.grMonth = YM;
  await guard('loadGrafik()', () => h.w.loadGrafik());
  await ticks(6);
  if (opt.mobile) {   // „👤 По човек“ — с истински клик
    realClick(h.w, h.doc.getElementById('gr-mob-person-btn')); await ticks(1);
  }
  return h;
}
const q = (h, s) => h.doc.querySelector(s);
const txt = e => e ? e.textContent.replace('💡', '').trim() : '(няма)';
const see = (h, id) => { const i = q(h, '#gr-row-' + id + ' .gr-int'), d = q(h, '#gr-row-' + id + ' .gr-diff');
  return { int: txt(i), intTip: i ? i.getAttribute('title') : '', bg: i ? i.getAttribute('style') : '', diff: txt(d), diffTip: d ? d.getAttribute('title') : '', color: d ? d.getAttribute('style') : '', hint: !!(d && d.querySelector('.gr-hint')) }; };
const rows = h => Array.from(h.doc.querySelectorAll('#gr-grid tbody:not(.gr-foot) tr[id^="gr-row-"]')).map(t => t.id.slice(7));
const toggle = async h => { const b = Array.from(h.doc.querySelectorAll('button')).find(x => /grToggleOfficial/.test(x.getAttribute('onclick') || '')); ok('бутонът „👁 Официален“ го има', !!b); realClick(h.w, b); await ticks(2); };

(async () => {
  ok('данни: целта на месеца е 20 × 8 = 160', M.intWorkDays === 20, M.intWorkDays);

  section('1. 4 + 4 със 160 вътрешни');
  {
    const h = await open(pair(), { a: L160 }), s = see(h, 'a');
    ok('един ред за човека', rows(h).join() === 'a', rows(h).join());
    ok('„Часове“ = 160', s.int === '160', s.int);
    ok('цел 160 (подсказките на „Часове“ и „До нормата“)', /цел 160 ч\./.test(s.intTip) && /по график 160 ч\..*цел 160 ч\./.test(s.diffTip), s.intTip + ' || ' + s.diffTip);
    ok('„До нормата“ = 0, една стойност, зелено, без 💡', s.diff === '0' && /16a34a/.test(s.color) && !s.hint, s.diff + ' ' + s.color);
    ok('подсказката: 80/80 на двата договора', /Шофьор: 80\/80 ч\. · Складов работник: 80\/80 ч\./.test(s.diffTip) && /Шофьор: 80\/80 ч\. · Складов работник: 80\/80 ч\./.test(s.intTip), s.diffTip);
    ok('броячът: „всички ≥ 160“', /всички ≥ 160/.test(txt(q(h, '#gr-offnorm'))), txt(q(h, '#gr-offnorm')));

    section('2. Официалният изглед — по договор, без промяна');
    await toggle(h);
    ok('два реда', rows(h).join() === 'a,b', rows(h).join());
    ['a', 'b'].forEach(id => ok(id + ': Офиц. 80, цел 80', txt(q(h, '#gr-row-' + id + ' .gr-off')) === '80' && txt(q(h, '#gr-row-' + id + ' .gr-tg')) === '80', txt(q(h, '#gr-row-' + id + ' .gr-off')) + '/' + txt(q(h, '#gr-row-' + id + ' .gr-tg'))));
    ok('„До нормата“ — по договор („0 · 0“ и „0“)', see(h, 'a').diff === '0 · 0' && see(h, 'b').diff === '0', see(h, 'a').diff + ' | ' + see(h, 'b').diff);
    const sn = h.w.grSnapshot().rows;
    ok('снимката (Excel за ТРЗ, отчетът по хора): два реда по 80 / 80', sn.length === 2 && sn.every(r => r.official === 80 && r.target === 80 && r.int_hours === 80 && r.int_target === 80), JSON.stringify(sn.map(r => [r.official, r.int_hours, r.int_target])));
  }

  section('3. 4 + 4 със 153 вътрешни');
  {
    const h = await open(pair(), { a: L153 }), s = see(h, 'a');
    ok('153, цел 160', s.int === '153' && /вътрешни 153 ч\. · цел 160 ч\./.test(s.intTip), s.int + ' ' + s.intTip);
    ok('„До нормата“ −7, червено', s.diff === '-7' && /dc2626/.test(s.color), s.diff);
    ok('разбивката: 76,5/80 на двата', [s.intTip, s.diffTip].every(t => /Шофьор: 76,5\/80 ч\. · Складов работник: 76,5\/80 ч\./.test(t)), s.diffTip);
    ok('броячът: „1 под 160“ — човекът веднъж', /^1 под 160/.test(txt(q(h, '#gr-offnorm'))), txt(q(h, '#gr-offnorm')));
    h.w.grSubmitUnderWarn(h.w.grUnderInternal());
    const li = Array.from(h.doc.querySelectorAll('#gr-under-list li')).map(x => x.textContent);
    ok('прозорецът „Под вътрешната норма“: един ред, 153 вместо 160', li.length === 1 && /Служител a \(2 договора\) — 153 ч\. вместо поне 160/.test(li[0]), li.join(' | '));
    const iss = h.w.grSubmitIssues();
    ok('grSubmitIssues — пак по договор (два реда, вместо 80)', iss.filter(t => /вместо 80 ч\./.test(t)).length === 2, iss.join(' | '));
  }

  section('4. Гранични случаи');
  {
    const h = await open(pair({ under_norm_ok: true, under_norm_reason: 'по молба' }), { a: L153 }), s = see(h, 'a');
    ok('„разрешено под нормата“: −7, не е червено, причината се вижда, не се брои', s.diff === '-7' && /0369a1/.test(s.color) && /по молба/.test(s.diffTip) && !h.w.grUnderInternal().length, s.color);
    const e = await open(pair(), {}), z = see(e, 'a');
    ok('празен ред: 0 ч., „До нормата“ е целият сбор (−160 или повече, не −80)', z.int === '0' && +z.diff === -2 * e.w.grCalcById('a').normInternal, z.int + ' ' + z.diff);
    const n = await open(pair(), { a: (() => { const L = L160.slice(); L[L.indexOf('10')] = 'НО'; return L; })() }), nx = q(n, '#gr-row-a .gr-no');
    ok('НО: 1 ден (дни на човека — не се събират)', txt(nx) === 'НО 1', txt(nx));
    n.w.grSubmitUnderWarn(n.w.grUnderInternal());
    const nl = txt(q(n, '#gr-under-list'));
    ok('…и в прозореца при „Подай“: 150 вместо 160 · не стигат 2 ч. (без 8 ч. за Б / НО) · НО 1 ден', /150 ч\. вместо поне 160 · не стигат 2 ч\. \(без 8 ч\. за Б \/ НО\) · НО 1 ден$/.test(nl), nl);
    // 15 × 10 + 9,5 = 159,5: по 79,75 на договор — двигателят закръгля всеки до 0, сборът е −0,5.
    const L1595 = L160.slice(); L1595[L1595.lastIndexOf('10')] = '9,5';
    const r1 = await open(pair(), { a: L1595 }), rs = see(r1, 'a');
    ok('159,5 → −0,5, червено, без 💡 „попълни още дни“', rs.int === '159.5' && rs.diff === '-0.5' && /dc2626/.test(rs.color) && !rs.hint, JSON.stringify([rs.int, rs.diff, rs.hint]));
    const r2 = await open(pair({ under_norm_ok: true, under_norm_reason: 'по молба' }), { a: L1595 });
    ok('…с разрешение — не е червено и не се брои', /0369a1/.test(see(r2, 'a').color) && !r2.w.grUnderInternal().length, see(r2, 'a').color);
    // Вторият договор — само за част от месеца: часовете извън него не влизат в сбора (иначе +40 крие недостиг).
    const part = (k, v, L) => { const st = pair(); st[1][k] = v; return open(st, { a: L }); };
    const P20 = days(20, 'П'), p1 = await part('hired_on', '2027-01-18', P20), p2 = await part('left_on', '2027-01-15', P20);
    ok('вторият от 18.01, 20 × П → 120 / 120, 0', see(p1, 'a').int === '120' && see(p1, 'a').diff === '0' && /цел 120/.test(see(p1, 'a').intTip), see(p1, 'a').intTip);
    ok('вторият до 15.01 → 120, 0', see(p2, 'a').int === '120' && see(p2, 'a').diff === '0', see(p2, 'a').int + ' ' + see(p2, 'a').diff);
    const PO = P20.slice(); PO[reg[0]] = 'О'; PO[reg[1]] = '';
    const p3 = await part('hired_on', '2027-01-18', PO);
    ok('…с О и един празен ден преди това → 116, −4 (недостигът се вижда и се брои)', see(p3, 'a').int === '116' && see(p3, 'a').diff === '-4' && p3.w.grUnderInternal().length === 1, see(p3, 'a').int + ' ' + see(p3, 'a').diff);
    const f = await open([mk('a', 5, { pair_id: 'p', pair_part: 1 }), mk('b', 3, { pair_id: 'p', pair_part: 2 })], { a: L160 }), fs5 = see(f, 'a');
    ok('5 + 3: пак 160, 0', fs5.int === '160' && fs5.diff === '0', fs5.int + ' ' + fs5.diff);
  }

  section('5. Един договор, 8 ч. — без промяна');
  {
    const h = await open([mk('c', 8)], { c: L153 }), s = see(h, 'c'), x = h.w.grCalcById('c');
    ok('153, цел 160, −7', s.int === '153' && x.intTarget === 160 && s.diff === '-7', s.int + ' ' + s.diff);
    ok('подсказката — без „договора:“ разбивка', !/сборът на двата/.test(s.intTip), s.intTip);
    ok('grPairSum връща самия ред', h.w.grPairSum(x) === x);
  }

  section('6. Телефон („По човек“)');
  {
    const h = await open(pair(), { a: L153 }, { mobile: true });
    ok('Часове 153, До нормата −7, червено', txt(q(h, '#gr-mob-int')) === '153' && txt(q(h, '#gr-mob-diff')) === '-7' && /dc2626/.test(q(h, '#gr-mob-diff').getAttribute('style')), txt(q(h, '#gr-mob-int')) + ' ' + txt(q(h, '#gr-mob-diff')));
    const g = await open(pair(), { a: L160 }, { mobile: true });
    ok('160 → 160, 0, зелено', txt(q(g, '#gr-mob-int')) === '160' && txt(q(g, '#gr-mob-diff')) === '0' && /16a34a/.test(q(g, '#gr-mob-diff').getAttribute('style')), txt(q(g, '#gr-mob-int')));
    const one = await open([mk('c', 8)], { c: L160 }, { mobile: true });
    ok('един договор: 160, 0', txt(q(one, '#gr-mob-int')) === '160' && txt(q(one, '#gr-mob-diff')) === '0');
  }

  report();
})();
