/* „➖ Минуси — повтарящи се артикули“ (minus_multi) не реже реда на десктоп
   (сесия minusi-mail-shir, 02.12.2026; сигнал Теодор 30.11 и 01.12 за писмото до 29.11).

   Писмото е в карта max-width:600px с overflow:hidden (reportEmailShell). Таблиците
   „Минуси с отворена разлика“ и „Ценови разлики“ са по 8 колони; с реалните данни до
   29.11 (Chromium, 800 px) 15 таблици излизаха до 287 px извън полето и десните колони
   („Описание“ на заметнатия, „Стойност заметнат“, „Разлика (€)“) изобщо не се виждаха.
   Двете причини: колоната „Заметнат код“ беше white-space:nowrap, а носи и свободен текст
   („73789 - да останат 10лм. и от 72669 цялото количество“ → 316 px), и дълги думи без
   интервал в описанията („ШИШАРКИ/БЕРИ/ЗАСНЕЖЕН“). Поправката: клетките на петте
   таблични секции са с overflow-wrap:anywhere + word-break:break-word, а „Заметнат код“ —
   без nowrap. След нея: 0 таблици извън полето на 600 / 800 / 1200 px.

   jsdom не смята лейаут, затова тук се заковава СТИЛЪТ, а не ширината — измерването е
   ръчно, в Chromium, и е в лога на сесията.

   Мутационна проверка (02.12.2026), върху чистия код:
     M1 „Заметнат код“ пак white-space:nowrap (report.js);
     M2 td помощникът на „Минуси с отворена разлика“ без overflow-wrap (report.js);
     M3 същото като M2, но само в send-scheduled-report (report-edge-sync и тук). */
'use strict';

const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report } = H;

const REPO = path.resolve(process.argv[2] || '.');
const J = JSON.stringify;
const LONG_WORD = 'ШИШАРКИ/БЕРИ/ЗАСНЕЖЕН/ЕЛХА/ДЕКО/ЗАСН.210CM/300LED/70';
const FREE_TEXT = '73789 - да останат 10лм. и от 72669 цялото количество';
const WRAP = 'overflow-wrap:anywhere;word-break:break-word;';

const priceSum = () => ({ minus: 20, nMinus: 1, real: 15, nReal: 1, diff: 5, nDiff: 1, rows: 1, noPrice: 0, multi: 0, preoc: 0 });
const DATA = {
  total: 1, noStatement: 0, count: 3, days: 30, from: '2026-10-31', ref: '2026-11-29',
  stores: [{ store: 'Монтана', items: [{ material: '24180', desc: 'ЪГЪЛ ' + LONG_WORD, dates: ['2026-11-02', '2026-11-09', '2026-11-16'], action: 'становище ' + LONG_WORD }] }],
  week: null,
  od: { total: 1, stores: [{ store: 'Монтана', items: [{ code: '24180', desc: LONG_WORD, minusFrom: '2026-10-28',
    diffs: [{ id: 'L1', date: '2026-12-01', dir: 'interstore', status: '🆕 ПОДАДЕНА, НЕПРЕГЛЕДАНА', turn: 'warehouse', comments: [LONG_WORD] }] }] }] },
  pr: { at: '2026-11-24T08:00:00Z', from: '2026-11-23', to: '2026-11-29', total: priceSum(),
    stores: [{ store: 'Гоце Делчев', sum: priceSum(), items: [{ material: '73791', desc: 'ВЪЖЕ PP ' + LONG_WORD, qty: 70, uom: 'ЛМ', minus: 20,
      real: FREE_TEXT, realDesc: LONG_WORD, realVal: 15, diff: 5 }] }] },
  co: { total: 1, stores: [{ store: 'Шумен', items: [{ material: '8096705', desc: LONG_WORD, dates: ['2026-11-03', '2026-11-10', '2026-11-17'], notes: ['КЗ ' + LONG_WORD] }] }] },
  common: { days: 30, ref: '2026-11-29', items: [{ material: '102325', desc: LONG_WORD, stores: ['Монтана', 'Шумен'], n: 4 }],
    reasons: [{ label: 'Причина ' + LONG_WORD, n: 3, stores: ['Монтана', 'Шумен'] }] }
};
const ROWS = ['mm-item', 'mm-od-item', 'mm-pr-item', 'mm-co-item', 'mm-common-item', 'mm-common-reason'];

(function main() {
  const h = boot({ repo: REPO, modules: ['bulletin.js', 'stock-returns.js', 'stock-differences.js', 'minusi.js', 'report.js'],
    user: { email: 'a@temax.bg', role: 'admin', store_name: 'Централен офис' }, data: {} });
  const w = h.w;
  const html = w.reportMinusMultiHtml(DATA);
  const doc = new w.DOMParser().parseFromString(html, 'text/html');
  const style = el => el.getAttribute('style') || '';

  section('1. Всички шест вида редове са в писмото');
  ROWS.forEach(cls => ok('ред .' + cls + ' — има', doc.querySelectorAll('tr.' + cls).length >= 1));

  section('2. Клетките с текст се пречупват (overflow-wrap:anywhere + word-break)');
  ROWS.forEach(cls => {
    const bad = Array.from(doc.querySelectorAll('tr.' + cls + ' > td')).filter(td => style(td).indexOf(WRAP) < 0);
    ok('.' + cls + ': всяка клетка носи „' + WRAP + '“', bad.length === 0, J(bad.map(td => td.textContent.slice(0, 30))));
  });

  section('3. nowrap — само за кратки стойности (код, дата, количество, сума)');
  const nowrapLong = Array.from(doc.querySelectorAll(ROWS.map(c => 'tr.' + c + ' > td').join(',')))
    .filter(td => /white-space:\s*nowrap/.test(style(td)) && td.textContent.length > 16);
  ok('няма nowrap клетка с текст над 16 знака', nowrapLong.length === 0, J(nowrapLong.map(td => td.textContent)));
  const pr = doc.querySelector('tr.mm-pr-item');
  ok('„Заметнат код“ (свободен текст) е без nowrap и с пречупване',
    pr && pr.cells[4].textContent === FREE_TEXT && !/nowrap/.test(style(pr.cells[4])) && style(pr.cells[4]).indexOf(WRAP) >= 0, pr && style(pr.cells[4]));
  ok('кодът на минуса си остава nowrap (не се цепи цифра по цифра)', pr && /white-space:nowrap/.test(style(pr.cells[0])));

  section('4. Таблиците — по ширината на картата, без flex/grid (Outlook)');
  const tables = Array.from(doc.querySelectorAll('table'));
  ok('всяка таблица е width:100%', tables.length === 6 && tables.every(t => /width:100%/.test(style(t))), tables.length + ' таблици');
  ok('без фиксирана ширина в px по клетки и таблици', !/(^|[;"\s])(min-)?width:\s*\d+px/.test(html.replace(/max-width:600px/g, '')));
  ok('без display:flex / grid', !/display:\s*(flex|grid|inline-flex)/.test(html));

  section('5. Копието в send-scheduled-report носи същото');
  const ts = fs.readFileSync(path.join(REPO, 'supabase/functions/send-scheduled-report/index.ts'), 'utf8');
  const js = fs.readFileSync(path.join(REPO, 'report.js'), 'utf8');
  const cnt = (s, x) => s.split(x).length - 1;
  /* Броят се САМИТЕ td помощници (… + (extra || '')), не всяко срещане на
     WRAP: от 03.12.2026 същото пречупване ползва и секцията „📦 Товарни
     листи — стока без документ“ (weekly-ll-no-doc) в седмичния отчет. */
  const HELPER = WRAP + "' + (extra";
  ok('report.js: 5 td помощника с пречупване', cnt(js, HELPER) === 5, cnt(js, HELPER));
  ok('send-scheduled-report: 5 td помощника с пречупване', cnt(ts, HELPER) === 5, cnt(ts, HELPER));
  const OLD = "td(esc(it.real), 'white-space:nowrap;')";
  ok('и в двата файла „Заметнат код“ е без nowrap', cnt(js, OLD) === 0 && cnt(ts, OLD) === 0);

  report();
})();
