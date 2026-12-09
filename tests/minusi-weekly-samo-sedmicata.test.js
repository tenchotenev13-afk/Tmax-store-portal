/* Минуси — седмичният имейл „Минуси — повтарящи се артикули“ (minus_multi)
   само с артикулите от седмицата (09.12.2026, сесия minusi-admin-i-sedmichen;
   писмо на Миглена 07.12 „Re: Fwd: Минуси — повтарящи се артикули — до
   06.12.2026“, решение на Тенчо 09.12).

   Правилото (reportMinusMultiGroup — еднакво в report.js и
   send-scheduled-report/index.ts):
     · артикул влиза, ако има поне един 955 в седмицата на отчета
       [ref − 6; ref] (пн–нд, ref = неделята) И общо C+ реда 955 в прозореца
       от D дни [ref − (D − 1); ref] (C=3, D=30);
     · броят и „Дати“ — за целия прозорец; становището — както досега;
     · подзаглавието и редът при нула артикули казват новото правило.

   Опорен ден ref = 06.12.2026 (неделя): седмицата 30.11–06.12, прозорецът
   07.11–06.12.
     а) Пирдоп 90866 — 24.11, 24.11, 05.12                    → влиза
     б) Гоце Делчев 84863 — 21.11 … 23.11 (7 реда)            → отпада
     в) 955 точно в понеделника 30.11 → влиза; в неделята 29.11 → отпада
     г) 3 минуса, всичките в седмицата                          → влиза
     д) 2 в седмицата и нищо назад                              → не влиза
     е) нула артикули → редът с новия текст
     ж) report.js и index.ts дават еднакъв резултат
     з) „Повтарящи се по клиентски поръчки“ (reportMinusMultiCoGroup) — същото
        правило (Тенчо 09.12): K1 (2 стари + 1 в седмицата) → влиза с 3 дати;
        K2 (3 стари) → отпада; K3 (последният на 30.11) → влиза; K4 (29.11) →
        отпада; клиентските не влизат в основната и обратно

   Мутационна проверка (09.12.2026) — всеки вариант пуснат и паднал:
     M1 без условието за седмицата (и в двата файла)    → падат (б, в: 29.11, E956, броят)
     M2 7 вместо 6 дни назад (ref − 7, и в двата)      → падат (в: 29.11 влиза; седмицата в текста)
     M3 условието само в report.js (.ts без него)       → падат (.ts: б, в, броят; ж)
     M4 условието само в основната секция (CoGroup без него, и в двата) → падат (з)
   Пускане: node tests/minusi-weekly-samo-sedmicata.test.js . */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { ok, section, report } = H;

const ROOT = process.argv[2] || path.join(__dirname, '..');
const REF = '2026-12-06';
const GD = 'Гоце Делчев', PI = 'Пирдоп', SH = 'Шумен';
const STORES = [GD, PI, SH];

const NAMES = ['reportMinusMultiAddDays', 'reportMinusMultiDM', 'reportMinusMultiCoIds', 'reportMinusMultiIsCo', 'reportMinusMultiCoGroup', 'reportMinusMultiCoHtml',
  'reportMinusMultiGroup', 'reportMinusMultiPct', 'reportMinusMultiWeekTotal', 'reportMinusMultiWeek', 'reportMinusMultiWeekHtml', 'reportMinusMultiCommon',
  'reportMinusMultiCommonHtml', 'reportMinusMultiHtml', 'reportMinusMultiForStores', 'reportMinusOdHtml',
  'reportMinusPriceSum', 'reportMinusPriceAdd', 'reportMinusPriceForStores', 'reportMinusPriceHtml'];
function load(rel) {
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  const grab = name => { const i = src.indexOf('\nfunction ' + name + '('); if (i < 0) throw new Error(rel + ': няма ' + name); const j = src.indexOf('\n}\n', i); return src.slice(i, j + 3); };
  const ctx = { esc: s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    reportEmailShell: (t, s, b) => '<h1>' + t + '</h1><div class="sub">' + s + '</div>' + b, REPORT_MINUS_MULTI_COUNT: 3, REPORT_MINUS_MULTI_DAYS: 30 };
  vm.createContext(ctx);
  vm.runInContext(NAMES.map(grab).join('\n'), ctx);
  return ctx;
}

let seq = 0;
function mv(store, material, date, extra) {
  return Object.assign({ id: 'w-' + (++seq), store_name: store, material: material, material_desc: 'АРТ ' + material, mvt_type: '955', qty: 1, uom: 'БР',
    mat_doc: '4903' + String(seq).padStart(6, '0'), doc_item: '1', doc_year: 2026, posting_date: date, reason_id: null, action: null, note: null }, extra || {});
}
const ROWS = [
  /* а) Пирдоп 90866 — 2 стари + 1 в седмицата; становище на първия */
  mv(PI, '90866', '2026-11-24', { action: 'преброено' }), mv(PI, '90866', '2026-11-24'), mv(PI, '90866', '2026-12-05'),
  /* б) Гоце Делчев 84863 — 7 реда 21–23.11, нищо в седмицата */
  mv(GD, '84863', '2026-11-21'), mv(GD, '84863', '2026-11-21'), mv(GD, '84863', '2026-11-22'), mv(GD, '84863', '2026-11-22'),
  mv(GD, '84863', '2026-11-22'), mv(GD, '84863', '2026-11-23'), mv(GD, '84863', '2026-11-23'),
  /* в) граница: B1 — последният в понеделника 30.11; B2 — в неделята 29.11 */
  mv(SH, 'B1', '2026-11-10'), mv(SH, 'B1', '2026-11-15'), mv(SH, 'B1', '2026-11-30'),
  mv(SH, 'B2', '2026-11-10'), mv(SH, 'B2', '2026-11-15'), mv(SH, 'B2', '2026-11-29'),
  /* г) три в седмицата */
  mv(SH, 'C3', '2026-12-01'), mv(SH, 'C3', '2026-12-02'), mv(SH, 'C3', '2026-12-06'),
  /* д) два в седмицата, нищо назад */
  mv(GD, 'D2', '2026-12-02'), mv(GD, 'D2', '2026-12-04'),
  /* 956 в седмицата не прави артикула „от седмицата“ */
  mv(GD, 'E956', '2026-11-12'), mv(GD, 'E956', '2026-11-13'), mv(GD, 'E956', '2026-11-14'), mv(GD, 'E956', '2026-12-03', { mvt_type: '956', qty: -1 })
];
/* з) клиентски поръчки — причина 7 с requires_note */
const REASONS = [{ id: 7, label: 'Клиентска поръчка', requires_note: true }, { id: 2, label: 'Друго', requires_note: false }];
const KZ = n => ({ reason_id: 7, note: 'КЗ ' + n });
const CO_ROWS = [
  mv(PI, 'K1', '2026-11-20', KZ('1')), mv(PI, 'K1', '2026-11-25', KZ('2')), mv(PI, 'K1', '2026-12-03', KZ('3')),
  mv(PI, 'K2', '2026-11-10', KZ('4')), mv(PI, 'K2', '2026-11-11', KZ('5')), mv(PI, 'K2', '2026-11-12', KZ('6')),
  mv(SH, 'K3', '2026-11-10', KZ('7')), mv(SH, 'K3', '2026-11-15', KZ('8')), mv(SH, 'K3', '2026-11-30', KZ('9')),
  mv(SH, 'K4', '2026-11-10', KZ('10')), mv(SH, 'K4', '2026-11-15', KZ('11')), mv(SH, 'K4', '2026-11-29', KZ('12'))
];
const copy = x => JSON.parse(JSON.stringify(x));
const mats = g => g.stores.map(s => s.store + ':' + s.items.map(i => i.material + '×' + i.dates.length).join(',')).join(' | ');
const itemOf = (g, store, m) => { const s = g.stores.filter(x => x.store === store)[0]; return s ? s.items.filter(i => i.material === m)[0] || null : null; };

function checks(label, F) {
  const g = F.reportMinusMultiGroup(copy(ROWS), STORES, 3, 30, REF, []);
  ok(label + ': прозорецът 07.11–06.12, седмицата от 30.11', g.from === '2026-11-07' && g.weekFrom === '2026-11-30' && g.ref === REF, g.from + ' / ' + g.weekFrom);

  section(label + ' а) Пирдоп 90866 → влиза, датите за целия прозорец');
  const p = itemOf(g, PI, '90866');
  ok(label + ': 90866 е в писмото', !!p);
  ok(label + ': брой 3, дати 24.11, 24.11, 05.12', !!p && p.dates.join(',') === '2026-11-24,2026-11-24,2026-12-05', p && p.dates.join(','));
  ok(label + ': становището от прозореца („преброено“)', !!p && p.action === 'преброено', p && p.action);

  section(label + ' б) Гоце Делчев 84863 → отпада');
  ok(label + ': 84863 го няма', !itemOf(g, GD, '84863'), mats(g));

  section(label + ' в) граница на седмицата');
  ok(label + ': B1 (955 на 30.11, понеделник) → влиза', !!itemOf(g, SH, 'B1'), mats(g));
  ok(label + ': B2 (955 на 29.11, неделята преди) → отпада', !itemOf(g, SH, 'B2'), mats(g));

  section(label + ' г) / д)');
  ok(label + ': C3 (3 в седмицата) → влиза', !!itemOf(g, SH, 'C3') && itemOf(g, SH, 'C3').dates.length === 3);
  ok(label + ': D2 (2 в седмицата, нищо назад) → не', !itemOf(g, GD, 'D2'));
  ok(label + ': E956 (956 в седмицата, 955 само назад) → не', !itemOf(g, GD, 'E956'));
  ok(label + ': общо 3 — Пирдоп:90866×3 | Шумен:B1×3,C3×3', mats(g) === PI + ':90866×3 | ' + SH + ':B1×3,C3×3' && g.total === 3, mats(g));

  const html = F.reportMinusMultiHtml(g);
  ok(label + ': подзаглавие — правилото с датите на седмицата и прозореца',
    html.indexOf('<div class="sub">Артикули с минус през седмицата 30.11–06.12 и 3 или повече минуса за 30 дни · последните 30 дни: 07.11 – 06.12.2026</div>') >= 0, (html.match(/<div class="sub">[^<]*/) || [''])[0]);
  ok(label + ': редът с броя — „Артикули с минус през седмицата 30.11–06.12 и 3 или повече минуса (955) за 30 дни: 3“',
    html.indexOf('Артикули с минус през седмицата 30.11–06.12 и 3 или повече минуса (955) за 30 дни: <b>3</b>') >= 0);
  ok(label + ': в писмото „24.11, 24.11, 05.12“ и няма 84863', html.indexOf('24.11, 24.11, 05.12') >= 0 && html.indexOf('84863') < 0);

  section(label + ' е) нула артикули');
  const e = F.reportMinusMultiGroup(copy(ROWS.filter(r => r.material === '84863')), STORES, 3, 30, REF, []);
  const eh = F.reportMinusMultiHtml(e);
  ok(label + ': total 0', e.total === 0, e.total);
  ok(label + ': редът „Няма артикул с минус през седмицата 30.11–06.12 и 3+ минуса за 30 дни“',
    eh.indexOf('<div class="mm-empty" style="font-size:13px;color:#64748b;">Няма артикул с минус през седмицата 30.11–06.12 и 3+ минуса за 30 дни</div>') >= 0);
  ok(label + ': без таблица с артикули', eh.indexOf('mm-item') < 0);
  /* По обхвата на получателя (ForStores) — седмицата се пази. */
  const sc = F.reportMinusMultiForStores(g, [PI], true);
  ok(label + ': ForStores [Пирдоп] → 90866, редът със седмицата', sc.total === 1 && F.reportMinusMultiHtml(sc).indexOf('минус през седмицата 30.11–06.12') >= 0, sc.total);
  section(label + ' з) „Повтарящи се по клиентски поръчки“ — същото правило');
  const all = copy(ROWS.concat(CO_ROWS));
  const co = F.reportMinusMultiCoGroup(copy(all), STORES, 3, 30, REF, REASONS);
  const k1 = itemOf(co, PI, 'K1');
  ok(label + ': K1 (20.11, 25.11, 03.12) → влиза, датите за целия прозорец', !!k1 && k1.dates.join(',') === '2026-11-20,2026-11-25,2026-12-03', k1 && k1.dates.join(','));
  ok(label + ': K1 — бележките от целия прозорец', !!k1 && k1.notes.join('; ') === 'КЗ 1; КЗ 2; КЗ 3', k1 && k1.notes.join('; '));
  ok(label + ': K2 (10–12.11, нищо в седмицата) → отпада', !itemOf(co, PI, 'K2'), mats(co));
  ok(label + ': K3 (последният на 30.11, понеделник) → влиза', !!itemOf(co, SH, 'K3'), mats(co));
  ok(label + ': K4 (последният на 29.11, неделята преди) → отпада', !itemOf(co, SH, 'K4'), mats(co));
  ok(label + ': секцията — Пирдоп:K1×3 | Шумен:K3×3, общо 2', mats(co) === PI + ':K1×3 | ' + SH + ':K3×3' && co.total === 2, mats(co));
  const gm = F.reportMinusMultiGroup(copy(all), STORES, 3, 30, REF, REASONS);
  ok(label + ': основната — без клиентските (както преди)', mats(gm) === PI + ':90866×3 | ' + SH + ':B1×3,C3×3', mats(gm));
  const coHtml = F.reportMinusMultiCoHtml(co);
  ok(label + ': HTML на секцията — K1 и K3, без K2 / K4', /K1/.test(coHtml) && /K3/.test(coHtml) && !/K2/.test(coHtml) && !/K4/.test(coHtml));
  const coE = F.reportMinusMultiCoGroup(copy(CO_ROWS.filter(r => r.material === 'K2')), STORES, 3, 30, REF, REASONS);
  ok(label + ': само стари клиентски → празната секция', coE.total === 0 && F.reportMinusMultiCoHtml(coE).indexOf('mm-co-empty') >= 0);
  return { g: g, html: html, eh: eh, co: co, coHtml: coHtml };
}

(function run() {
  let R, T;
  section('report.js');
  try { R = load('report.js'); ok('функциите от report.js се изпълняват', true); } catch (e) { ok('функциите от report.js се изпълняват', false, e.message); }
  const r = R ? checks('report.js', R) : null;
  section('send-scheduled-report/index.ts');
  try { T = load('supabase/functions/send-scheduled-report/index.ts'); ok('функциите от .ts се изпълняват', true); } catch (e) { ok('функциите от .ts се изпълняват', false, e.message); }
  const t = T ? checks('.ts', T) : null;

  section('ж) report.js и index.ts — еднакъв резултат');
  ok('групирането е еднакво', !!r && !!t && JSON.stringify(r.g) === JSON.stringify(t.g));
  ok('HTML-ът е еднакъв (с артикули)', !!r && !!t && r.html === t.html);
  ok('HTML-ът е еднакъв (празен)', !!r && !!t && r.eh === t.eh);
  ok('клиентските поръчки — еднакво групиране и HTML', !!r && !!t && JSON.stringify(r.co) === JSON.stringify(t.co) && r.coHtml === t.coHtml);

  report();
})();
