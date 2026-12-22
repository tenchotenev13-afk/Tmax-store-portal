/* Ръчно въведен почивен ден (grafik_extra_days) намалява и ВЪТРЕШНАТА норма (решение на Тенчо 22.12.2026).
   Официалните празници — не (декември 2026 остава 23 × 8 = 184). Януари 2027 с почивен 1.01 (той е и празник):
   вътрешната 20 × 8 = 160 (беше 168), при 4 ч. — 80. Почивен в неделя — нищо. Почивен само за един обект —
   сървърът (repo.ts) връща само общите и тези на обекта, затова двигателят вижда само тях.
   Настройката — tests/fixtures/grafik-kardzhali-2026-12.json.
   node tests/grafik-norma-pochiven-den.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const E = require(path.join(ROOT, 'grafik-engine.js'));
const SETUP = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-kardzhali-2026-12.json')).setup;

const withExtra = days => { const s = JSON.parse(JSON.stringify(SETUP)); s.extra_days = days.map(d => ({ day: d, store_name: null, note: 'почивен' })); return s; };
const P = E.prepare(SETUP);
const J0 = E.monthInfo('2027-01', []);                            // без почивен
const J1 = E.monthInfo('2027-01', [{ day: '2027-01-01' }]);       // 1.01 — и празник, и почивен (реалният ред в базата)
const D12 = E.monthInfo('2026-12', SETUP.extra_days);
const wdays = (M, skip) => { const a = new Array(M.days).fill(''); for (let i = 0; i < M.days; i++) if (M.dow[i] <= 5 && !M.holiday[i] && (skip || []).indexOf(i + 1) < 0) a[i] = 'П'; return a; };
const sh = r => JSON.stringify({ tg: r.target, it: r.intTarget, ni: r.normInternal, inn: r.internalNorm, ih: r.intHours, id: r.intDiff });

(async () => {
  section('0. Месецът (monthInfo)');
  ok('януари 2027 без почивен: 21 делника, официална 20 × 8 = 160, вътрешни делници 21', J0.workDays === 20 && J0.norm === 160 && J0.intWorkDays === 21 && J0.extra.every(x => !x), JSON.stringify([J0.workDays, J0.intWorkDays]));
  ok('януари 2027 с почивен 1.01: официална пак 160, вътрешни делници 20, extra[0] = true', J1.workDays === 20 && J1.norm === 160 && J1.intWorkDays === 20 && J1.extra[0] === true && J1.extra.filter(Boolean).length === 1, JSON.stringify([J1.workDays, J1.intWorkDays]));
  ok('декември 2026 (без почивни): вътрешни делници 23 — празниците остават вътре', (SETUP.extra_days || []).length === 0 && D12.intWorkDays === 23 && D12.workDays === 20, JSON.stringify([D12.intWorkDays, D12.workDays]));

  section('1. Януари 2027, почивен 1.01 → вътрешната 160 / 80');
  const r8 = E.computeRow(P, J1, { hours_per_day: 8 }, wdays(J1), {});
  ok('8 ч., П във всички 20 работни дни: цел 160, вътрешна цел 160, normInternal 160, „До нормата“ 0', r8.target === 160 && r8.intTarget === 160 && r8.normInternal === 160 && r8.internalNorm === 160 && r8.intHours === 160 && r8.intDiff === 0, sh(r8));
  const r4 = E.computeRow(P, J1, { hours_per_day: 4 }, wdays(J1), {});
  ok('4 ч.: цел 80, вътрешна цел 80, normInternal 80', r4.target === 80 && r4.intTarget === 80 && r4.normInternal === 80 && r4.internalNorm === 80 && r4.intDiff === 0, sh(r4));
  const r8o = E.computeRow(P, J0, { hours_per_day: 8 }, wdays(J0), {});
  ok('без почивния (както досега): вътрешна цел 168, normInternal 168 — 1.01 е само празник', r8o.intTarget === 168 && r8o.normInternal === 168 && r8o.intDiff === -8, sh(r8o));
  const rB = E.computeRow(P, J1, { hours_per_day: 8 }, (() => { const a = wdays(J1); a[0] = 'Б'; return a; })(), {});
  ok('Б на почивния 1.01 — вътрешната цел не пада под 160 (не е работен ден)', rB.intTarget === 160 && rB.internalNorm === 160 && rB.normInternal === 160, sh(rB));
  const rO = E.computeRow(P, J1, { hours_per_day: 8 }, (() => { const a = wdays(J1); a[0] = 'О'; return a; })(), {});
  ok('О на почивния 1.01 — вътрешната цел остава 160', rO.intTarget === 160 && rO.normInternal === 160, sh(rO));

  section('2. Декември 2026 — без промяна');
  const rD = E.computeRow(P, D12, { hours_per_day: 8 }, wdays(D12), {});
  ok('20 П: законова 160, вътрешна цел 184 (23 × 8), normInternal 184', rD.target === 160 && rD.intTarget === 184 && rD.normInternal === 184 && rD.internalNorm === 184, sh(rD));

  section('3. Почивен в събота / неделя → нищо');
  const Jsun = E.monthInfo('2027-01', [{ day: '2027-01-01' }, { day: '2027-01-10' }]);   // 10.01.2027 — неделя
  const Jsat = E.monthInfo('2027-01', [{ day: '2027-01-01' }, { day: '2027-01-09' }]);   // 9.01.2027 — събота
  ok('10.01.2027 е неделя, 9.01 — събота', E.dow('2027-01-10') === 7 && E.dow('2027-01-09') === 6);
  const rSun = E.computeRow(P, Jsun, { hours_per_day: 8 }, wdays(Jsun), {}), rSat = E.computeRow(P, Jsat, { hours_per_day: 8 }, wdays(Jsat), {});
  ok('почивен в неделя: пак 160 / 160, вътрешни делници 20', Jsun.intWorkDays === 20 && rSun.intTarget === 160 && rSun.normInternal === 160 && rSun.target === 160, sh(rSun));
  ok('почивен в събота: пак 160 / 160', Jsat.intWorkDays === 20 && rSat.intTarget === 160 && rSat.normInternal === 160 && rSat.target === 160, sh(rSat));

  section('4. Почивен в обикновен делник (не празник) — и двете норми падат');
  const Jmon = E.monthInfo('2027-01', [{ day: '2027-01-01' }, { day: '2027-01-04' }]);   // 4.01.2027 — понеделник
  const rMon = E.computeRow(P, Jmon, { hours_per_day: 8 }, wdays(Jmon), {});
  ok('4.01 (понеделник): законова 152, вътрешна 152', E.dow('2027-01-04') === 1 && rMon.target === 152 && rMon.intTarget === 152 && rMon.normInternal === 152, sh(rMon));

  section('5. Почивен само за един обект');
  // Сървърът филтрира по обект (repo.ts) — двигателят получава само общите и тези на обекта.
  const repo = fs.readFileSync(path.join(ROOT, 'supabase', 'functions', 'grafik-api', 'repo.ts'), 'utf8');
  ok('repo.ts: extraDays — само общите (store_name NULL) и тези на обекта', repo.indexOf('.filter((e) => !e.store_name || e.store_name === store)') > 0);
  const rows = [{ day: '2027-01-01', store_name: null }, { day: '2027-01-04', store_name: 'Кърджали' }];
  const forStore = st => rows.filter(e => !e.store_name || e.store_name === st);
  const rK = E.computeRow(P, E.monthInfo('2027-01', forStore('Кърджали')), { hours_per_day: 8 }, wdays(J1), {});
  const rV = E.computeRow(P, E.monthInfo('2027-01', forStore('Враца')), { hours_per_day: 8 }, wdays(J1), {});
  ok('Кърджали (има 4.01): вътрешна 152; Враца (само общия 1.01): 160', rK.normInternal === 152 && rK.intTarget === 152 && rV.normInternal === 160 && rV.intTarget === 160, JSON.stringify([sh(rK), sh(rV)]));

  section('6. Присъствената (E.presence) — О на почивния не вади от вътрешната');
  const S1 = withExtra(['2027-01-01']);
  const cO = E.computeRow(E.prepare(S1), J1, { hours_per_day: 8 }, (() => { const a = wdays(J1); a[0] = 'О'; return a; })(), {}).codes;
  const pr = E.presence(S1, '2027-01', [{ staff_id: 'q', hours_per_day: 8, codes: cO, norm: 160, norm_internal: 160 }], []).rows[0];
  ok('20 работни дни × 8 = 160 часа срещу вътрешна 160 → intDiff 0 (не +8)', pr && pr.hours === 160 && pr.intDiff === 0, pr && JSON.stringify([pr.hours, pr.intDiff, pr.realDiff]));

  section('7. Подсказката (💡) — не предлага смяна на почивния');
  const lastWd = []; for (let i = J1.days - 1; i >= 0 && lastWd.length < 1; i--) if (J1.dow[i] <= 5 && !J1.holiday[i]) lastWd.push(i);
  const s2 = wdays(J1); s2[lastWd[0]] = '';
  const hint = E.normHint(E.prepare(SETUP), J1, { hours_per_day: 8 }, s2, {}, null, 'internal');
  ok('19 П (152 / 160) → 💡 „добави“, но не на 1.01', !!hint && hint.kind === 'add' && hint.days.indexOf(1) < 0, JSON.stringify(hint));

  section('8. Портала: горната лента „всички ≥ N“ (grIntNormMonth)');
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' }, data: {}, globals: { currentSession: 'sess.sig' } });
  const w = h.w;
  const staff = [{ id: 'k1', short_name: 'ПЪРВИ', full_name: 'Първи Тест', contract_title: 'продавач', sort_order: 1, hours_per_day: 8, hired_on: null, left_on: null,
    maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false }];
  const run = async (ym, setup, letters) => {
    await guard('grRecalc ' + ym, () => {
      w.grMonth = ym;
      w.grData = { setup, staff: JSON.parse(JSON.stringify(staff)), rows: [{ staff_id: 'k1', letters: letters.slice(), locked: {} }] };
      w.grRows = { k1: { letters: letters.slice(), locked: {} } };
      w.grPrev = null;
      w.grRecalc();
    });
    return w.grOffText(w.grOffCount());
  };
  const tJ = await run('2027-01', S1, wdays(J1));
  ok('януари 2027 с почивен 1.01: „всички ≥ 160 · …“ (беше 168)', w.grIntNormMonth() === 160 && /^всички ≥ 160 · /.test(tJ), tJ);
  const tJ0 = await run('2027-01', withExtra([]), wdays(J0));
  ok('януари 2027 без почивен: „… 168 …“', w.grIntNormMonth() === 168 && / 168 · /.test(tJ0), tJ0);
  const tD = await run('2026-12', SETUP, wdays(D12));
  ok('декември 2026: 184 (празниците остават вътре)', w.grIntNormMonth() === 184 && / 184 · /.test(tD), tD);
  const x = w.grCalc.rows[0];
  ok('декември: x.normInternal 184 (празният ред „0 ч. вместо …“ в работния изглед — по него)', x.normInternal === 184, String(x.normInternal));

  report();
})();
