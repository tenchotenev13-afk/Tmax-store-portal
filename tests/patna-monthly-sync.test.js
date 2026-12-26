/* „ПЪТНА КНИЖКА“, етап 3 (26.12.2026, patna-etap3): месечният отчет и страницата.

   1. Excel-ът от писмото е този на бутона: xlsx-book.js на едж функцията patna-monthly е
      ТЕКСТ В ТЕКСТ копие от patna/patna.js и дава същите клетки.
   2. „Заключен автоматично на дд.мм“ в „Месец“, „Справка“ и Excel; подаден — както преди;
      плочката „Подадени“ не брои автоматично заключените; заключен месец е без бутони.
   3. Темите, кроновете и часът: admin.js, SQL файловете и handler.ts казват едно и също.

   ГРАНИЦИ: заключването, получателите, маркерът и провалите — в deno тестовете
   supabase/functions/patna-monthly/ (извън npm test). Кронът и писмото — само на живо.

   Пускане:  node tests/patna-monthly-sync.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { JSDOM } = require('jsdom');
const X = require('xlsx');
const { ok, section, report } = require('../.claude/skills/tmax-jsdom-test/harness');

const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const JS = read('patna/patna.js'), BOOK = read('supabase/functions/patna-monthly/xlsx-book.js'), HANDLER = read('supabase/functions/patna-monthly/handler.ts');

function block(src, name) {
  const L = src.split('\n'), i = L.findIndex(l => l.startsWith('function ' + name + '('));
  if (i < 0) return null;
  if (L[i].endsWith('}') && L[i].split('{').length === L[i].split('}').length) return L[i];
  return L.slice(i, L.indexOf('}', i) + 1).join('\n');
}
const pv = (src, n) => src.split('\n').find(l => l.startsWith('var ' + n + '='));

const car = (id, plate, extra) => Object.assign({ vehicle: { id, plate, make: 'Марка', active: true }, driver_name: 'Иван', submitted: false, submitted_at: null, auto_closed: false, warnings: [],
  rows: [{ id: id * 10, day: '2026-12-02', start_km: 100, end_km: 130, km_driven: 30, route: 'А - Б - А', note: null }] }, extra);
const AT = '2027-01-10T07:00:05Z';
const CARS = [car(1, 'CB0001AA', { submitted: true, submitted_at: AT, auto_closed: true }), car(2, 'CB0002AA', { submitted: true, submitted_at: '2027-01-03T08:00:00Z' }), car(3, 'CB0003AA', { rows: [] })];
const REP = { month: '2026-12', vehicles: CARS };

(async function () {
  section('1. Excel — текст в текст и същите клетки');
  const names = (BOOK.match(/^export \{ (.*) \};$/m) || ['', ''])[1].split(', ').filter(Boolean);
  ok('xlsx-book.js изнася patnaXlBook и сборовете', ['patnaXlBook', 'patnaRepSum', 'patnaSentText'].every(n => names.includes(n)), names.join());
  names.forEach(n => { const a = block(JS, n), b = block(BOOK, n); ok(n + ' — еднакъв текст', !!a && a === b, '\n--- patna.js\n' + a + '\n--- xlsx-book.js\n' + b); });
  ['PATNA_MONTHS', 'PATNA_OPEN'].forEach(n => ok(n + ' — еднакъв', !!pv(BOOK, n) && JS.includes(pv(BOOK, n).slice(4, -1))));
  const all = (BOOK.match(/^function (\w+)/mg) || []).map(x => x.slice(9));
  ok('няма функция в копието извън сверката', all.join() === names.join(), all.join());
  ok('функцията ползва копието и същата версия на SheetJS', /patnaXlBook[^;]*from "\.\/xlsx-book\.js"/.test(HANDLER) &&
    /"npm:xlsx@0\.18\.5"/.test(read('supabase/functions/patna-monthly/index.ts')) && /xlsx\/0\.18\.5\//.test(JS));
  const sb = { Intl, Date, Number, String }; vm.runInNewContext(BOOK.replace(/^export .*$/m, ''), sb);
  const wb = sb.patnaXlBook(X, REP), s = X.utils.sheet_to_json(wb.Sheets['Обобщение'], { header: 1, defval: '' });

  section('2. „Заключен автоматично“ на страницата');
  const boot = async (list, search) => {
    const dom = new JSDOM(read('patna/index.html').replace(/<script src="patna\.js"><\/script>/, ''), { url: 'https://x.test/patna/' + (search || ''), runScripts: 'dangerously', pretendToBeVisual: true,
      beforeParse(w) {
        w.scrollTo = () => {}; w.sessionStorage.setItem('patna_session', JSON.stringify({ token: 'tok', email: 'own@t.bg' }));
        w.fetch = (u, o) => {
          const b = JSON.parse(o.body);
          const d = b.action === 'my' ? { ok: true, can_view_all: true, vehicles: [{ id: 1, plate: 'CB0001AA', make: 'Марка', active: true, last_km: 130, last_day: '2026-12-02', home_city: 'Хасково', top_destinations: [] }] }
            : b.action === 'report' ? Object.assign({ ok: true }, REP, { month: b.month }) : Object.assign({ ok: true, month: b.month }, list);
          return Promise.resolve({ status: 200, ok: true, json: () => Promise.resolve(JSON.parse(JSON.stringify(d))) });
        };
      } });
    const w = dom.window; w.eval(JS);
    const settle = async () => { for (let i = 0; i < 15; i++) await new Promise(r => setTimeout(r, 0)); };
    await settle();
    const tab = async t => { const b = [...w.document.querySelectorAll('button')].find(x => x.textContent.trim() === t); if (!b) throw new Error('няма бутон ' + t + ': ' + w.document.body.textContent.slice(0, 300)); b.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await settle(); };
    return { w, tab, txt: id => (w.document.getElementById(id) || {}).textContent, body: () => w.document.getElementById('pk-month-body').textContent };
  };
  let p = await boot(CARS[0]); await p.tab('Месец');
  ok('Месец: „Заключен автоматично на 10.01.2027“, не „Подаден“', p.txt('pk-submitted') === 'Заключен автоматично на 10.01.2027', p.txt('pk-submitted'));
  ok('Месец: заключен → без „Подай месеца“, „Редактирай“, „Изтрий“', !/Подай месеца|Редактирай|Изтрий/.test(p.body()));
  await p.tab('Справка');
  const tags = [...p.w.document.querySelectorAll('.pk-tags')].map(x => x.textContent);
  ok('Справка: трите състояния', tags.join('|') === 'Заключен автоматично на 10.01|Подаден 03.01|Неподаден', tags.join('|'));
  ok('Справка: „Подадени“ не брои автоматично заключените', p.txt('pk-r-sent') === '1 от 3', p.txt('pk-r-sent'));
  p = await boot(CARS[1]); await p.tab('Месец');
  ok('подаден от човека — както досега', p.txt('pk-submitted') === 'Подаден на 03.01.2027', p.txt('pk-submitted'));
  const ui = p.w.eval('patnaXlBook')(X, REP);
  ok('бутонът „Excel“ и писмото дават едни и същи листове и клетки', JSON.stringify(ui.SheetNames) === JSON.stringify(wb.SheetNames) && JSON.stringify(ui.Sheets) === JSON.stringify(wb.Sheets));
  ok('Обобщение: заключен / подаден (дата) / неподаден; ОБЩО с формула', s[1][6] === 'Заключен автоматично на 10.01.2027' && typeof s[2][6] === 'number' && /^НЕПОДАДЕН/.test(s[3][6]) &&
    s[4][0] === 'ОБЩО' && s[4][3] === 60 && wb.Sheets['Обобщение'].D5.f === 'SUM(D2:D4)', JSON.stringify(s));

  section('3. Теми, кронове и час');
  const keys = [HANDLER.match(/TOPIC_REPORT = "(\w+)"/)[1], HANDLER.match(/TOPIC_REMIND = "(\w+)"/)[1]], data = read('patna-monthly-topics-data.sql'), adm = read('admin.js');
  ok('темите ги има в SQL и в admin.js към patna-monthly', keys.every(k => data.includes("('" + k + "', '") && new RegExp("key: '" + k + "',\\s+fn: 'patna-monthly', when: '").test(adm)), keys.join());
  ok('получателят е в данните, не в кода', data.includes("'patna_monthly', 'include', 'email'") && !/@temax\.bg/.test(HANDLER + read('supabase/functions/patna-monthly/repo.ts')));
  const box = {}; vm.runInNewContext("var NOTIF_DOW_LABELS={};function notifWeekdays(){return [];}" + block(adm, 'notifTimeText') + block(adm, 'notifScheduleText') + adm.match(/var NOTIF_IMPLEMENTED_TOPICS = \[[\s\S]*?\n\];/)[0], box);
  ok('Администрация показва истинското разписание', box.notifScheduleText({ key: 'patna_monthly', schedule_type: 'manual' }) === '10-о число 09:00' &&
    box.notifScheduleText({ key: 'patna_remind', schedule_type: 'manual' }) === '1-во и 5-о число 09:00' && box.notifScheduleText({ key: 'друга', schedule_type: 'manual' }) === 'само ръчно');
  const cron = read('patna-monthly-cron-schema.sql'), down = read('patna-monthly-cron-schema-down.sql');
  ok('кроновете: 10-о и 1/5-о, двата UTC часа', cron.includes("('patna-report-10th', '0 6,7 10 * *', 'report')") && cron.includes("('patna-remind-1-5', '0 6,7 1,5 * *', 'remind')"));
  ok('часът в SQL = CRON_HOUR', cron.includes("$h$'Europe/Sofia') = " + HANDLER.match(/CRON_HOUR = (\d+)/)[1] + '$h$'));
  ok('rollback маха и двата крона и двете теми', /'patna-report-10th', 'patna-remind-1-5'/.test(down) && keys.every(k => read('patna-monthly-topics-data-down.sql').includes("'" + k + "'")));
  ok('ключът не е записан в SQL файла', !/eyJ|Bearer /.test(cron));
  report();
})().catch(e => { console.error(e); process.exit(1); });
