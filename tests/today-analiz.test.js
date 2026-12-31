/* „Днес“ → „Анализ“ (етап 2б-1, 31.12.2026): тенденция и таблица по обект от
   report_snapshots и today_store_snapshots. „Базата“ тук спазва филтрите от
   заявката (период, store_name=in), защото обхватът на регионалния е там.

   Мутационна проверка (31.12.2026) — `node tests/today-analiz.test.js . --mut`
   пуска теста срещу всеки вариант на today.js (MUT долу) и иска да падне:
     M1 средно на процентите · M2 null → 0 · M3 без филтър по обхват ·
     M4 зареждане при отваряне на „Днес“ · M5 partial не се проверява ·
     M6 линията не прекъсва · M7 закъснял отговор презаписва ·
     M8 непълни чакащи се броят · M9 „под 80%“ по закръгления pct ·
     M10 „спрямо вчера“ рисува в стария контейнер.

   Границата: не вижда лейаута и истинския SheetJS — само какво му се подава. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks, realClick, fire } = H;
const ROOT = process.argv[2] || path.join(__dirname, '..');

const ADMIN = { id: 'u-a', email: 'a@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };
const REG = { id: 'u-r', email: 'r@temax.bg', display_name: 'Регионален', role: 'accounting', store_name: 'Централен офис',
  is_regional: true, assigned_stores: ['Шумен', 'Добрич'] };
const TODAY = '2027-01-10', WH = 'Логистичен склад Добрич';
const snap = (day, store_name, done, total, x) => Object.assign({ day, store_name, done, total,
  pct: total ? Math.round(done / total * 100) : null, pend_transfers: 0, pend_loading: 0, pend_orders: 0, oldest_pending: null }, x || {});
const SNAPS = [
  snap('2027-01-05', 'Шумен', 3, 4, { pend_transfers: 1, pend_loading: 2, pend_orders: 0, oldest_pending: 5 }),
  snap('2027-01-05', 'Добрич', 1, 2, { pend_loading: null }),
  snap('2027-01-05', 'Троян', 0, 4),
  snap('2027-01-07', 'Шумен', 4, 4, { pend_transfers: 4, oldest_pending: 9 }),
  snap('2027-01-07', 'Добрич', 0, 0, { pend_orders: 2 }),
  snap('2027-01-08', 'Шумен', 4, 4, { pct: null, done: null, total: null, pend_transfers: null, pend_loading: null, pend_orders: null }),
  snap('2027-01-08', WH, null, null, { pct: null, pend_orders: 6, oldest_pending: 11 })
];
const CHAIN = [['2026-12-20', 100, 10, 10], ['2027-01-04', 90, 9, 10], ['2027-01-05', 60, 6, 10], ['2027-01-07', 80, 8, 10], ['2027-01-08', 0, 0, 0]]
  .map(r => ({ period_type: 'daily', period_key: r[0], overall_pct: r[1], total_done: r[2], total_all: r[3] }));

const between = (u, col, v) => { const g = u.match(new RegExp(col + '=gte\\.([\\d-]+)')), l = u.match(new RegExp(col + '=lte\\.([\\d-]+)')); return (!g || v >= g[1]) && (!l || v <= l[1]); };

function env(user, o) {
  o = o || {};
  const h = boot({ repo: ROOT, modules: ['client-orders.js', 'pallets.js', 'bulletin.js', 'today.js', 'report.js'], user, data: {}, fail: o.fail });
  const w = h.w, Real = w.Date, fixed = new Real(TODAY + 'T12:00:00').getTime();
  w.Date = class extends Real {
    constructor(...a) { if (a.length === 0) super(fixed); else super(...a); }
    static now() { return fixed; }
  };
  w.refreshToday();
  ['bulletins', 'bulletin_tasks', 'task_completions', 'differences_reports', 'stock_returns', 'kasa_storno', 'kasa_zoborot',
    'goods_transit', 'transport_pallets', 'stock_differences', 'transport_orders', 'transfer_cargo_events', 'transfers', 'transfer_cargo',
    'daily_turnover', 'report_recipients', 'recurring_task_skips', 'recurring_task_versions', 'loading_lists', 'client_orders'].forEach(t => h.setData(t, []));
  h.setData('recurring_tasks', [{ id: 'r1', title: 'ОБОРОТ', department: 'trade', task_type: 'info', active: true, sort_order: 1, linked_module: null,
    due_weekdays: [0, 1, 2, 3, 4, 5, 6], due_weekday: 2, due_time: null, due_window: false, target_stores: null }]);
  h.reads = [];
  h.setData('report_snapshots', u => { if (/gte/.test(u)) h.reads.push(u); return CHAIN.filter(r => /period_key=eq/.test(u) ? false : between(u, 'period_key', r.period_key)); });
  h.setData('today_store_snapshots', u => {
    if (/select=store_name,pct_source$/.test(u)) return [];   /* четенето преди снимката, не е на „Анализ“ */
    h.reads.push(u);
    const d = decodeURIComponent(u), m = d.match(/store_name=in\.\(([^)]*)\)/), only = m && m[1].split(',').map(s => s.replace(/"/g, ''));
    return SNAPS.filter(r => between(d, 'day', r.day) && (!only || only.indexOf(r.store_name) >= 0));
  });
  h.setData('users', u => /is_regional=eq\.true/.test(u)
    ? [{ id: 'g1', display_name: 'Рег <б>', assigned_stores: ['Шумен', 'Добрич'] }]
    : ['Добрич', 'Троян', 'Шумен'].map(s => ({ store_name: s })));
  h.$ = s => h.doc.querySelector('#mod-today ' + s);
  h.$$ = s => Array.from(h.doc.querySelectorAll('#mod-today ' + s));
  return h;
}
const settle = async () => { for (let i = 0; i < 12; i++) await ticks(); };
const day = async h => { h.w.loadTodayDashboard(); await settle(); return h; };
const open = async h => { await day(h); realClick(h.w, h.$('[data-view="an"]')); await settle(); return h; };
const pick = (h, v) => { const s = h.$('#td-an-sel'); s.value = v; fire(h.w, s, 'change'); };
const pts = (h, s) => h.$$('.td-an-pt[data-s="' + s + '"]').map(e => e.dataset.day.slice(5)).join();
const cells = (h, store) => { const r = h.$$('.td-an-row').filter(e => e.dataset.store === store)[0]; return r ? Array.from(r.children).slice(1).map(c => c.textContent).join(' | ') : null; };
const names = h => h.$$('.td-an-row').map(e => e.dataset.store).join();
const opts = h => h.$$('#td-an-sel option').map(e => e.textContent).join();
const tip = (h, d) => { const i = h.w.todayAnPts.findIndex(p => p.day === d), e = h.$$('.td-an-hit')[i];
  fire(h.w, e, 'mouseover'); return h.$('#td-an-tip').textContent; };

async function run() {
  section('1. Бутоните и зареждането');
  {
    const h = await day(env(ADMIN));
    ok('два <button>: „Днес“ е натиснат', h.$$('button.td-view').map(b => b.textContent + ':' + b.getAttribute('aria-pressed')).join() === 'Днес:true,Анализ:false');
    ok('„Днес“ си е на екрана', /изпълнение за деня/.test(h.$('#today-day').textContent) && h.$('#today-an').style.display === 'none');
    ok('при отваряне на „Днес“ анализът НЕ чете', h.reads.length === 0, h.reads.join('\n'));
    realClick(h.w, h.$('[data-view="an"]')); await settle();
    ok('при „Анализ“ чете двете таблици за 30 дни', h.reads.length === 2 && h.reads.every(u => /gte\.2026-12-12/.test(u) && /lte\.2027-01-10/.test(u)), h.reads.join('\n'));
    ok('показан е само анализът', h.$('#today-day').style.display === 'none' && h.$('#today-an').style.display === '');
    h.w.todayPendRerender(); h.w.todayLoadCross(); await settle();
    ok('рендер на таблото не заличава анализа', !!h.$('#td-an-chart svg') && h.$('#today-day').style.display === 'none');
    realClick(h.w, h.$('[data-view="day"]'));
    ok('обратно в „Днес“', h.$('#today-day').style.display === '' && h.$('#today-an').style.display === 'none');
  }

  {
    const h = env(ADMIN), cbs = [];
    h.w.todayFetchYesterdaySnapshot = cb => cbs.push(cb);
    await day(h); h.w.loadTodayDashboard(); h.w.todayTrendFetched = true; await settle();
    cbs[0]({ overall_pct: 10 });
    ok('закъсняло „спрямо вчера“ след повторно зареждане влиза в новия контейнер', /спрямо вчера/.test(h.$('#today-day').textContent));
  }

  section('2. Веригата, графика');
  {
    const h = await open(env(ADMIN));
    ok('избор: Веригата, регионалният (екраниран), обектите', opts(h) === 'Веригата,Рег <б>,Добрич,Логистичен склад Добрич,Троян,Шумен', opts(h));
    ok('точки само за дните с данни; ден с 0 дължими не е 0%', pts(h, 'own') === '12-20,01-04,01-05,01-07', pts(h, 'own'));
    ok('линията прекъсва: три отсечки', (h.$('.td-an-line[data-s="own"]').getAttribute('d').match(/M/g) || []).length === 3, h.$('.td-an-line[data-s="own"]').getAttribute('d'));
    ok('подсказка с дата и %', tip(h, '2027-01-05') === '05.01.2027Веригата: 60%', tip(h, '2027-01-05'));
    ok('ден без данни → „няма данни“', tip(h, '2027-01-06') === '06.01.2027Веригата: няма данни', tip(h, '2027-01-06'));
    ok('„По обект данни има от 31.12.2026“', /По обект данни има от 31\.12\.2026/.test(h.$('#td-an-note').textContent));
    realClick(h.w, h.$('[data-days="7"]')); await settle();
    ok('7 дни: 04–10.01, без бележката за началото', h.$('#td-an-from').value === '2027-01-04' && h.$('#td-an-to').value === TODAY && !/данни има от/.test(h.$('#td-an-note').textContent));
  }

  section('3. Група: Σdone / Σtotal');
  {
    const h = await open(env(ADMIN)); pick(h, 'r:g1');
    ok('3/4 и 1/2 → 66,7%, не 62,5%', tip(h, '2027-01-05') === '05.01.2027Рег <б>: 66,7%Веригата: 60%', tip(h, '2027-01-05'));
    ok('веригата остава сива опорна', pts(h, 'chain') === '12-20,01-04,01-05,01-07' && h.$('.td-an-line[data-s="chain"]').getAttribute('stroke') === '#94a3b8');
    ok('null и 0/0 не са точки', pts(h, 'own') === '01-05,01-07', pts(h, 'own'));
    ok('в таблицата — само двата обекта, най-ниският отгоре', names(h) === 'Добрич,Шумен', names(h));
  }

  section('4. Таблица');
  {
    const h = await open(env(ADMIN));
    ok('Шумен: 7/8, 2 дни (null не се брои), 1 под 80%, чакащи (3+4)/2, най-старо 9', cells(h, 'Шумен') === '87,5% | 2 | 1 | 3,5 | 9', cells(h, 'Шумен'));
    ok('Добрич: денят с незареден източник не влиза в чакащите', cells(h, 'Добрич') === '50% | 1 | 1 | 2 | —', cells(h, 'Добрич'));
    ok('складът: само чакащите', cells(h, WH) === '— | — | — | 6 | 11', cells(h, WH));
    ok('най-ниският % отгоре, „—“ най-долу', names(h) === ['Троян', 'Добрич', 'Шумен', WH].join(), names(h));
    realClick(h.w, h.$('.td-an-sort[data-key="pct"]'));
    ok('втори клик обръща, „—“ остава долу', names(h) === ['Шумен', 'Добрич', 'Троян', WH].join() && h.$('th[aria-sort]').getAttribute('aria-sort') === 'descending', names(h));
    realClick(h.w, h.$('.td-an-sort[data-key="oldest"]'));
    ok('по най-старо — най-голямото отгоре', names(h).indexOf(WH + ',Шумен') === 0, names(h));
  }

  {
    const h = env(ADMIN); h.setData('today_store_snapshots', [snap(TODAY, 'Троян', 39, 49)]); await open(h);
    ok('39/49 → 79,6% и 1 ден под 80 (не по закръглените 80)', cells(h, 'Троян') === '79,6% | 1 | 1 | 0 | —', cells(h, 'Троян'));
  }

  section('5. Регионален');
  {
    const h = await open(env(REG));
    ok('избор: „Моите обекти“ и своите, без „Веригата“', opts(h) === 'Моите обекти,Добрич,Шумен', opts(h));
    ok('само своите редове', names(h) === 'Добрич,Шумен' && h.w.todayAn.rows.every(r => REG.assigned_stores.indexOf(r.store_name) >= 0), names(h));
    ok('групата е цветна, веригата — опорна', pts(h, 'own') === '01-05,01-07' && pts(h, 'chain') !== '');
    ok('списъкът с регионалните не се тегли', !h.calls.get.some(c => /is_regional=eq\.true/.test(c.url || c.q || c)));
  }

  section('6. От–до, празен период, стар отговор');
  {
    const h = await open(env(ADMIN)), show = () => h.$$('button').filter(b => b.textContent === 'Покажи')[0];
    const range = async (a, b) => { h.$('#td-an-from').value = a; h.$('#td-an-to').value = b; realClick(h.w, show()); await settle(); };
    pick(h, 's:Троян');
    await range('2026-11-01', '2026-11-05');
    ok('празен период → съобщение, контролите и изборът остават, без графика', /Няма данни за избрания период/.test(h.$('#today-an').textContent) && !h.$('#td-an-chart') && h.$('#td-an-sel').value === 's:Троян' && !!show());
    const n = h.reads.length;
    await range('2027-01-07', '2027-01-05');
    ok('„от“ след „до“ → toast, без четене', h.reads.length === n && /след/.test(h.calls.toast.slice(-1)[0]));
    await range('2027-01-05', '2027-01-05');
    ok('един ден → една точка и един ред', pts(h, 'own') === '01-05' && names(h) === 'Троян' && cells(h, 'Троян') === '0% | 1 | 1 | 0 | —', cells(h, 'Троян'));
    const real = h.w.reportGetAll, slow = [];
    h.w.reportGetAll = (t, q) => new Promise(r => slow.push(() => r(real(t, q))));
    realClick(h.w, h.$('[data-days="90"]')); const old = slow.splice(0);
    h.w.reportGetAll = real;
    realClick(h.w, h.$('[data-days="7"]')); await settle();
    old.forEach(f => f()); await settle();
    ok('закъснелият отговор за 90 дни не измества 7-те', !h.w.todayAn.chain.some(r => r.period_key === '2026-12-20'));
  }

  section('7. Провалено четене');
  for (const [name, re] of [['по обект', /today_store_snapshots\?/], ['веригата', /report_snapshots\?period_type=eq\.daily&period_key=gte/], ['регионалните', /users\?is_regional/]]) {
    const h = await open(env(ADMIN, { fail: { GET: re } }));
    ok(name + ' → маркер и toast, без графика и таблица', !!h.$('#td-an-fail') && !h.$('#td-an-chart') && !h.$('.td-an-row') && !h.$('#td-an-xlsx') && h.calls.toast.indexOf('Анализът не се зареди') >= 0);
  }
  {
    const h = env(ADMIN), real = h.w.reportGetAll; let bad = true;
    h.w.reportGetAll = (t, q) => real(t, q).then(r => { if (bad && t === 'today_store_snapshots') r.partial = true; return r; });
    await open(h);
    ok('непълно четене → също маркер', !!h.$('#td-an-fail') && !h.$('#td-an-chart'));
    bad = false;
    realClick(h.w, h.$$('#td-an-fail button')[0]); await settle();
    ok('„Опитай пак“ зарежда', !h.$('#td-an-fail') && !!h.$('#td-an-chart svg'));
  }

  section('8. Excel');
  {
    const h = await open(env(ADMIN)), out = {};
    h.w.XLSX = { utils: { book_new: () => ({ s: [] }), aoa_to_sheet: (aoa) => ({ aoa }), book_append_sheet: (wb, ws, n) => wb.s.push([n, ws.aoa]) },
      writeFile: (wb, f) => { out.wb = wb; out.f = f; } };
    realClick(h.w, h.$('#td-an-xlsx'));
    const [a, b] = out.wb.s;
    ok('име и два листа', out.f === 'ТеМАХ_Анализ_2026-12-12_2027-01-10.xlsx' && a[0] === 'По обект' && b[0] === 'По дни', out.f);
    ok('„По обект“: заглавия + 4 реда, числата са числа', a[1][0].join() === 'Обект,Средно %,Дни с данни,Дни под 80%,Средно чакащи,Най-старо чакащо (раб. дни)' && a[1].length === 5 && a[1][3].join() === 'Шумен,87.5,2,1,3.5,9', JSON.stringify(a[1]));
    ok('„По дни“: веригата (5) + по обект (7); null остава празно', b[1][0].slice(0, 5).join() === 'Дата,Обект,%,Изпълнени,Дължими' && b[1].length === 13 && b[1][11][2] === null, b[1].length);
    pick(h, 's:Шумен'); realClick(h.w, h.$('#td-an-xlsx'));
    ok('избран обект → само неговите редове', out.wb.s[0][1].length === 2 && out.wb.s[1][1].length === 4 && out.wb.s[1][1].slice(1).every(r => r[1] === 'Шумен'));
  }
  report();
}

const MUT = [
  ['M1', 's[d].done / s[d].total * 100; });', 'rows.filter(function(r){ return r.day === d && todayAnHasPct(r); }).reduce(function(x, r, i, l){ return x + r.done / r.total * 100 / l.length; }, 0); });'],
  ['M2', 'return r.pct !== null && r.pct !== undefined && r.total > 0;', 'return true;'],
  ['M3', "scope ? '&store_name=in.('", "false ? '&store_name=in.('"],
  ['M4', '  todayAnSeq++;\n', '  todayAnSeq++;\n  todayAnLoad();\n'],
  ['M5', 'return x.partial; }', 'return false; }'],
  ['M6', 'if (p === null) { open = false; return; }', 'if (p === null) return;'],
  ['M7', 'if (seq !== todayAnSeq) return;', ''],
  ['M8', "TODAY_AN_PEND.every(function(k){", "TODAY_AN_PEND.some(function(k){"],
  ['M9', 'todayAnRound(r.done / r.total * 100) < TODAY_AN_LOW', 'r.pct < TODAY_AN_LOW'],
  ['M10', 'renderTodayDashboard(todayDayWrap() || wrap,', 'renderTodayDashboard(wrap,']
];
async function mutate() {
  const src = fs.readFileSync(path.join(ROOT, 'today.js'), 'utf8').replace(/\r\n/g, '\n');
  const go = code => new Promise(res => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tmax-analiz-'));
    fs.readdirSync(ROOT).filter(f => /\.(js|html|json)$/.test(f)).forEach(f => fs.copyFileSync(path.join(ROOT, f), path.join(tmp, f)));
    fs.writeFileSync(path.join(tmp, 'today.js'), code);
    cp.execFile(process.execPath, [__filename, tmp], { encoding: 'utf8', maxBuffer: 1e7 }, (e, out, err) => {
      fs.rmSync(tmp, { recursive: true, force: true });
      res({ failed: !!e, first: ((out.split('\n').filter(l => /❌/.test(l))[0]) || (e ? err.split('\n')[0] : '')).trim().slice(0, 140) });
    });
  });
  let bad = 0;
  const base = await go(src);
  console.log('чист код: ' + (base.failed ? '❌ пада' : '✅ минава'));
  if (base.failed) process.exit(1);
  const left = MUT.slice();
  await Promise.all([1, 2, 3, 4].map(async () => {
    for (let m; (m = left.shift());) {
      if (src.split(m[1]).length !== 2) { console.log('❌ ' + m[0] + ': мястото не е едно'); bad = 1; continue; }
      const r = await go(src.split(m[1]).join(m[2]));
      console.log((r.failed ? '✅ пада ' : '❌ ОЦЕЛЯВА ') + m[0] + ' — ' + r.first);
      if (!r.failed) bad = 1;
    }
  }));
  process.exit(bad);
}
if (process.argv.indexOf('--mut') > 0) mutate();
else run().catch(e => { console.error(e); process.exit(1); });
