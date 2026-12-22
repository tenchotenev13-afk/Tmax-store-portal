/* „📅 График ревизии“ — импорт от Excel и корекция в портала (22.12.2026,
   сесия revision-import). revisions.js: rsImpParse / rsImpOpenSheets /
   rsImpSave, rsGroupMove, rsDupCodes.

   Еталон: tests/fixtures/revision-schedule-2027-aoa.json е листът „2027“ от
   „график 2027.xlsx“ (Контролинг), прочетен като в портала (sheet_to_json
   header:1 defval:'' raw:true); tests/fixtures/revision-schedule-2027-db.json
   са 23-те реда с created_by = „импорт: график_2027.xlsx“ в базата
   (md5 на редовете, сверен с базата на 22.12.2026). Импортът трябва да даде
   ТОЧНО тях — дати, вид, бележка и групите по ред.

   Мутационна проверка (22.12.2026) — всеки вариант е пуснат и е паднал:
     M1 текст с дата → бележка към СЛЕДВАЩАТА седмица (старото правило)
        → пада „23 седмици“ (18) и „ред по ред = базата“;
     M2 брошура винаги прави седмица „none“ → пада „брошура в седмица с групи → бележка“;
     M3 „празници“ винаги към следващата → пада „23 седмици“ (22) и „ред по ред“ (03.05);
     M4 кодът не се подрязва → пада „код число/текст/с интервали → текст“;
     M5 годината не се поправя → пада „31.05 → 2027“;
     M6 rsImpSave без проверка за ⛔ → пада „⛔ → без POST“;
     M7 rsGroupMove без размяна → пада „↓ сменя реда“.
   §6 (поправките след проверката на живо; jsdom не смята лейаут — ширините са
   мерени в истински браузър, тук са заковани правилата, от които зависят):
     M8 бележката пак е поле с width:230px → пада „бележката е textarea“;
     M9 без обяснението „Няма нови седмици“ → пада „пише защо“;
     M10 обяснението не гледа ⛔ → пада „⛔ → текстът казва това“;
     M11 новият ред в бележката се пази → пада „Enter → интервал“.
   §7 (загубеният първи клик, 22.12.2026) — пада върху 56eefb0e:
     M12 rsImpSet пак вика rsRender() → падат кликовете след поле;
     M13 ⚠ за повторен код само при change → пада „код на група“;
     M14 rsOnce без заключване → пада „двоен клик“ (форма);
     M15 done() не отключва → пада „след грешка може пак“.
*/
'use strict';

const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, fire, btn, ok, section, report, ticks } = H;
const AOA = require('./fixtures/revision-schedule-2027-aoa.json');
const DB = require('./fixtures/revision-schedule-2027-db.json').rows;

const ADMIN = { email: 'm.pavlova@temax.bg', display_name: 'Миглена Павлова', role: 'admin', store_name: 'Централен офис' };
const ACC = { email: 'acc@temax.bg', display_name: 'Счетоводител', role: 'accounting', store_name: 'Централен офис' };
const MANAGER = { email: 'shumen@temax.bg', display_name: 'Управител Шумен', role: 'manager', store_name: 'Шумен' };
const SHEET = AOA.sheets.filter(s => s.name === '2027')[0].aoa;

function env(o) {
  o = o || {};
  const h = boot({
    modules: ['revaluation.js', 'revisions.js'],
    user: o.user || ADMIN,
    fail: o.fail,
    data: { revision_schedule: o.weeks || [], app_settings: [], users: [], stores: [], revaluation_campaigns: [] }
  });
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    const p = orig(url, init);
    const m = (init && init.method || 'GET').toUpperCase();
    if (m !== 'POST' || url.indexOf('/revision_schedule') < 0) return p;
    return p.then(r => {
      if (!r.ok) return r;
      const b = JSON.parse(init.body), rows = (Array.isArray(b) ? b : [b]).map((x, i) => Object.assign({ id: 'new-' + i }, x));
      return { ok: true, status: 201, json: () => Promise.resolve(rows), text: () => Promise.resolve(JSON.stringify(rows)) };
    });
  };
  return h;
}
const mod = h => h.doc.getElementById('mod-rev-schedule');
async function open(h) { await h.w.loadRevSchedule(); await ticks(4); }
function setVal(h, id, val) { const el = h.doc.getElementById(id); el.value = val; fire(h.w, el, 'change'); }
const row = w => JSON.stringify([w.starts_on, w.ends_on, w.kind, w.note, w.groups]);
const hdr = ['Срок', 'групи', 'Име на групата'];

(async function run() {

  section('1. График 2027 → точно редовете в базата (ред по ред)');
  {
    const h = env();
    const p = h.w.rsImpParse(SHEET);
    ok('23 седмици', p.weeks.length === 23, p.weeks.length);
    ok('105 групи', p.weeks.reduce((s, w) => s + w.groups.length, 0) === 105);
    let bad = [];
    DB.forEach((e, i) => { if (row(e) !== row(p.weeks[i] || {})) bad.push(e.starts_on + '\n   база:   ' + row(e).slice(0, 160) + '\n   импорт: ' + row(p.weeks[i] || {}).slice(0, 160)); });
    ok('ред по ред = базата (дати, вид, бележка, групи по ред)', bad.length === 0, bad.join('\n'));
    const w0201 = p.weeks.filter(w => w.starts_on === '2027-02-01')[0];
    ok('01–03.02.2027: и двата 30122112 са запазени', w0201 && w0201.groups.filter(g => g.code === '30122112').length === 2);
    const live = h.w.rsImpLiveProblems(p, []);
    ok('проблем „повторен код 30122112“ на 01–03.02', live.some(x => x.level === 'warn' && x.text.indexOf('01.02–03.02') === 0 && x.text.indexOf('30122112') >= 0), JSON.stringify(live));
    ok('повторен код — само там', live.filter(x => x.text.indexOf('повторен код') >= 0).length === 1);
    const yr = p.problems.filter(x => x.text.indexOf('31.05-02.06.2026') >= 0)[0];
    ok('„31.05-02.06.2026“ → проблем за годината, предложено 2027', yr && yr.level === 'warn' && yr.text.indexOf('2026') >= 0 && yr.text.indexOf('предложено 2027') >= 0, JSON.stringify(p.problems));
    ok('31.05 → 2027 в прегледа', p.weeks.some(w => w.starts_on === '2027-05-31' && w.ends_on === '2027-06-02'));
    ok('други проблеми при разбора няма', p.problems.length === 1, JSON.stringify(p.problems));
    const w0525 = p.weeks.filter(w => w.starts_on === '2027-05-25')[0];
    ok('бележката помни реда си (24.05 → ред 109)', w0525 && w0525.noteRows.join() === '109');
  }

  section('2. Правилата за бележките (малки файлове)');
  {
    const h = env(), P = a => h.w.rsImpParse([hdr].concat(a));
    let p = P([['05-07.01.2028', 1, 'А'], ['старт брошура 07.01.2028', '', '']]);
    ok('брошура в седмица с групи → бележка, не нова седмица', p.weeks.length === 1 && p.weeks[0].kind === 'groups' && p.weeks[0].note === 'старт брошура 07.01.2028', JSON.stringify(p.weeks));
    p = P([['05-07.01.2028', 1, 'А'], ['старт брошура 14.01.2028', '', '']]);
    ok('брошура в празна седмица → none пон–сря + „старт брошура ДД.ММ-няма ревизии“', p.weeks.length === 2 && row(p.weeks[1]) === row({ starts_on: '2028-01-10', ends_on: '2028-01-12', kind: 'none', note: 'старт брошура 14.01-няма ревизии', groups: [] }), JSON.stringify(p.weeks[1]));
    p = P([['05-07.01.2028', 1, 'А'], ['празници', '', ''], ['19-21.01.2028', 2, 'Б']]);
    ok('текст без дата + празна седмица между съседите → none пон–сря', p.weeks.length === 3 && row(p.weeks[1]) === row({ starts_on: '2028-01-10', ends_on: '2028-01-12', kind: 'none', note: 'празници', groups: [] }), JSON.stringify(p.weeks));
    p = P([['05-07.01.2028', 1, 'А'], ['празници', '', ''], ['12-14.01.2028', 2, 'Б']]);
    ok('текст без дата, без празна седмица → бележка към СЛЕДВАЩАТА', p.weeks.length === 2 && p.weeks[1].note === 'празници' && p.weeks[0].note === null);
    p = P([['05-07.01.2028', 1, 'А'], ['последно', '', '']]);
    ok('текст без дата след последната → към нея + ⚠', p.weeks[0].note === 'последно' && p.problems.some(x => x.level === 'warn'));
    p = P([['05-07.01.2028', 1, 'А'], ['06.01.2028-четвъртък-празник', '', '']]);
    ok('текст, започващ с дата → „ДД.ММ остатък - остатък“', p.weeks[0].note === '06.01 четвъртък - празник', p.weeks[0].note);
    p = P([['05-07.01.2028', 30121510, 'А'], ['', '30121511', ' Б '], ['', ' 30121512 ', 'В']]);
    ok('код число / текст / с интервали → текст с trim', JSON.stringify(p.weeks[0].groups) === JSON.stringify([{ code: '30121510', name: 'А' }, { code: '30121511', name: 'Б' }, { code: '30121512', name: 'В' }]), JSON.stringify(p.weeks[0].groups));
    p = P([['10.01.2028-понеделник', 7, 'Г'], ['11-12.01.2028', '', '']]);
    ok('групи на ред с текст с дата → седмицата на датата (като 24.05 / 25–26.05)', p.weeks.length === 1 && p.weeks[0].starts_on === '2028-01-11' && p.weeks[0].groups.length === 1 && p.weeks[0].note === '10.01 понеделник');
    p = P([['30.02-02.03.2028', 1, 'А']]);
    ok('невалиден срок → ⛔ „неразпознат срок“', p.problems.some(x => x.level === 'error' && x.text.indexOf('неразпознат срок') >= 0));
    p = P([['28.12-30.12.2027', 1, 'А'], ['03-05.01.2028', 2, 'Б'], ['03-05.01.2028', 3, 'В']]);
    ok('втори срок в същата седмица → ⛔', p.problems.some(x => x.level === 'error' && x.text.indexOf('втори срок') >= 0));
    p = h.w.rsImpParse([['нещо'], ['05-07.01.2028', 1, 'А']]);
    ok('без колона „Срок“ → ⛔', p.weeks.length === 0 && p.problems[0].level === 'error');
  }

  section('3. Преглед: нищо не се пише до „✅ Запиши“; съществуваща — пропусни / замени');
  {
    const existing = [
      { id: 'ex1', starts_on: '2027-01-04', ends_on: '2027-01-06', kind: 'groups', note: 'стара', groups: [{ code: '1', name: 'x' }] },
      { id: 'ex2', starts_on: '2027-05-25', ends_on: '2027-05-26', kind: 'groups', note: null, groups: [] }
    ];
    const h = env({ weeks: existing }); await open(h);
    ok('бутон „📥 Импорт от Excel“', !!h.doc.getElementById('rs-imp-btn') && !!h.doc.getElementById('rs-imp-file'));
    /* листът „брошури“ е първи — трябва да се вземе листът с „Срок“ */
    h.w.rsImpOpenSheets([AOA.sheets[1], AOA.sheets[0]], 'график 2027.xlsx'); await ticks(2);
    ok('прегледът се отваря, лист „2027“', !!h.doc.getElementById('rs-imp') && h.doc.getElementById('rs-imp').textContent.indexOf('лист „2027“') >= 0);
    ok('23 реда в прегледа', h.doc.querySelectorAll('.rs-imp-row').length === 23);
    ok('нищо не е записано', h.calls.post.length === 0 && h.calls.patch.length === 0);
    const pr = h.doc.getElementById('rs-imp-problems').textContent;
    ok('в проблемите: годината, повторения код, двете съществуващи', pr.indexOf('предложено 2027') >= 0 && pr.indexOf('30122112') >= 0 &&
      h.doc.querySelectorAll('#rs-imp-problems .rs-imp-exists').length === 2, pr);
    ok('повтореният код е отбелязан в реда', h.doc.querySelectorAll('#rs-imp-w-4 .rs-imp-dup').length === 2);
    ok('бележката от ред 3 се вижда в прегледа', h.doc.getElementById('rs-imp-note-0').value === 'въпреки, че е старт брошура 08.01.2027' && h.doc.getElementById('rs-imp-w-0').textContent.indexOf('от ред 3') >= 0);
    ok('съществуващите — с избор, по подразбиране „Пропусни“', h.doc.getElementById('rs-imp-act-0').value === 'skip' && h.doc.getElementById('rs-imp-act-20').value === 'skip' && !h.doc.getElementById('rs-imp-act-1'));
    ok('обобщение 21 нови / 0 замени / 2 пропуснати', h.doc.getElementById('rs-imp-sum').textContent.indexOf('21 нови, 0 замени, 2 пропуснати') >= 0, h.doc.getElementById('rs-imp-sum').textContent);
    setVal(h, 'rs-imp-act-20', 'replace');
    setVal(h, 'rs-imp-note-17', 'празници (поправено)');
    ok('поправката на бележката стои след рендер', h.doc.getElementById('rs-imp-note-17').value === 'празници (поправено)');
    ok('обобщение 21 / 1 / 1', h.doc.getElementById('rs-imp-sum').textContent.indexOf('21 нови, 1 замени, 1 пропуснати') >= 0);
    realClick(h.w, h.doc.getElementById('rs-imp-save')); await ticks(8);
    const posts = h.calls.post.filter(x => x.table === 'revision_schedule');
    ok('една POST заявка с 21 реда', posts.length === 1 && Array.isArray(posts[0].body) && posts[0].body.length === 21, posts.length && posts[0].body.length);
    const body = posts[0] ? posts[0].body : [];
    ok('created_by = „импорт: график 2027.xlsx“ (точното име на файла)', body.every(b => b.created_by === 'импорт: график 2027.xlsx'));
    ok('04.01 (пропусни) не е в POST-а', !body.some(b => b.starts_on === '2027-01-04') && !body.some(b => b.starts_on === '2027-05-25'));
    ok('поправената бележка е записана', body.some(b => b.starts_on === '2027-05-03' && b.note === 'празници (поправено)'));
    const exp = DB.filter(e => e.starts_on !== '2027-01-04' && e.starts_on !== '2027-05-25' && e.starts_on !== '2027-05-03');
    ok('останалите редове в POST-а = базата', exp.every(e => body.some(b => row(b) === row(e))));
    const pt = h.calls.patch.filter(x => x.table === 'revision_schedule');
    ok('замени → PATCH само на ex2', pt.length === 1 && pt[0].url.indexOf('id=eq.ex2') >= 0);
    ok('PATCH: данните от файла + updated_by / updated_at', pt[0] && pt[0].body.note === '24.05 понеделник - празник' && pt[0].body.groups[0].code === '29121211' &&
      pt[0].body.updated_by === 'Миглена Павлова (импорт: график 2027.xlsx)' && !!pt[0].body.updated_at && !('created_by' in pt[0].body));
    /* 4 = отваряне + проверката на изключванията, презареждане + изравняването (rsSync*, 22.12.2026) */
    ok('прегледът е затворен, графикът — презареден', !h.doc.getElementById('rs-imp') && h.calls.get.filter(u => u.indexOf('/revision_schedule') >= 0).length === 4);
    ok('toast с обобщението', h.calls.toast.some(t => t.indexOf('Импорт: 21 нови, 1 заменени, 1 пропуснати') >= 0), h.calls.toast.join(' | '));
  }

  section('4. Откажи; ⛔ спира; грешка от базата; права');
  {
    let h = env(); await open(h);
    h.w.rsImpOpenSheets([AOA.sheets[0]], 'график 2027.xlsx'); await ticks(2);
    realClick(h.w, h.doc.getElementById('rs-imp-cancel')); await ticks(2);
    ok('Откажи → нищо не е записано, прегледът е затворен', !h.doc.getElementById('rs-imp') && h.calls.post.length === 0);

    h = env(); await open(h);
    h.w.rsImpOpenSheets([AOA.sheets[0]], 'f.xlsx'); await ticks(2);
    setVal(h, 'rs-imp-from-1', '2027-01-04'); /* същият starts_on като ред 0 */
    ok('две седмици от една дата → ⛔ и „Запиши“ е изключен', h.doc.querySelectorAll('#rs-imp-problems .rs-imp-error').length === 1 && h.doc.getElementById('rs-imp-save').disabled);
    await h.w.rsImpSave(); await ticks(2);
    ok('⛔ → без POST дори при извикване отвън', h.calls.post.length === 0);
    setVal(h, 'rs-imp-from-1', '2027-01-11');
    ok('поправено в прегледа → „Запиши“ е включен', !h.doc.getElementById('rs-imp-save').disabled);

    h = env({ fail: { POST: { status: 409, url: /revision_schedule/, body: { code: '23505', message: 'duplicate key' } } } }); await open(h);
    h.w.rsImpOpenSheets([AOA.sheets[0]], 'f.xlsx'); await ticks(2);
    realClick(h.w, h.doc.getElementById('rs-imp-save')); await ticks(6);
    ok('POST пада → toast „нищо не е записано“, прегледът стои, без PATCH', h.calls.toast.some(t => t.indexOf('нищо не е записано') >= 0) && !!h.doc.getElementById('rs-imp') && h.calls.patch.length === 0);

    h = env({ user: ACC }); await open(h);
    ok('accounting: има импорт', !!h.doc.getElementById('rs-imp-btn'));
    h = env({ user: MANAGER, weeks: DB.map((w, i) => Object.assign({ id: 'd' + i }, w)) }); await open(h);
    ok('обект: няма импорт', !h.doc.getElementById('rs-imp-btn'));
    ok('обект: rsImpOpenSheets отвън → нищо', h.w.rsImpOpenSheets([AOA.sheets[0]], 'f.xlsx') === null && !h.doc.getElementById('rs-imp'));
    ok('обект: без ⚠ за повторен код в картата', mod(h).querySelectorAll('.rs-dup').length === 0);
  }

  section('5. Част 1: пренареждане и повторен код във формата');
  {
    const W = [{ id: 'w1', starts_on: '2027-02-01', ends_on: '2027-02-03', kind: 'groups', note: null,
      groups: [{ code: '30122112', name: 'Ножици за клони' }, { code: '30122112', name: 'Ножици за трева' }, { code: '30122113', name: 'Ножици за храсти' }] }];
    const h = env({ weeks: W }); await open(h);
    ok('admin: картата показва ⚠ повторен код', (h.doc.querySelector('#rs-week-w1 .rs-dup') || {}).textContent.indexOf('30122112') >= 0);
    realClick(h.w, btn(h.doc.getElementById('rs-week-w1'), '✏️'));
    ok('формата: предупреждение за 30122112', h.doc.getElementById('rs-dup-warn').textContent.indexOf('30122112') >= 0);
    ok('↑ на първия и ↓ на последния са изключени', h.doc.getElementById('rs-g-up-0').disabled && h.doc.getElementById('rs-g-down-2').disabled && !h.doc.getElementById('rs-g-down-0').disabled);
    realClick(h.w, h.doc.getElementById('rs-g-down-0'));
    ok('↓ сменя реда (0 ↔ 1)', h.doc.getElementById('rs-g-name-0').value === 'Ножици за трева' && h.doc.getElementById('rs-g-name-1').value === 'Ножици за клони');
    realClick(h.w, h.doc.getElementById('rs-g-up-2'));
    ok('↑ сменя реда (2 ↔ 1)', h.doc.getElementById('rs-g-code-1').value === '30122113');
    setVal(h, 'rs-g-code-0', '30122111');
    ok('поправен код → предупреждението изчезва без рендер', h.doc.getElementById('rs-dup-warn').textContent === '');
    setVal(h, 'rs-g-code-0', ' 30122113');
    ok('нов повтор (с интервал) → пак предупреждение', h.doc.getElementById('rs-dup-warn').textContent.indexOf('30122113') >= 0);
    realClick(h.w, btn(h.doc.getElementById('rs-form'), 'Запази')); await ticks(4);
    const p = h.calls.patch.filter(x => x.table === 'revision_schedule')[0];
    ok('повторът НЕ спира записа → PATCH', !!p);
    ok('PATCH: новият ред на групите', p && JSON.stringify(p.body.groups.map(g => g.code)) === JSON.stringify(['30122113', '30122113', '30122112']), p && JSON.stringify(p.body.groups));
    ok('PATCH: updated_by + updated_at', p && p.body.updated_by === 'Миглена Павлова' && !!p.body.updated_at);
    ok('оранжев toast за повторения код', h.calls.toast.some(t => t.indexOf('Повторен код в седмицата: 30122113') >= 0));
  }

  section('6. Бележката стои в колоната си; изключен „Запиши“ казва защо');
  {
    const all = DB.map((w, i) => Object.assign({ id: 'd' + i }, w));
    const NONE = 'Няма нови седмици за запис — избери „Замени“, ако искаш да презапишеш съществуваща.';
    const h = env({ weeks: all }); await open(h);
    const $ = id => h.doc.getElementById(id), why = () => ($('rs-imp-why') || {}).textContent || '';
    h.w.rsImpOpenSheets([AOA.sheets[0]], 'график 2027.xlsx'); await ticks(2);
    const long = 'въпреки, че е старт брошура 08.01.2027';
    const n0 = $('rs-imp-note-0');
    ok('бележката е textarea без зададена ширина', n0.tagName === 'TEXTAREA' && !n0.style.width);
    ok('целият текст е и в копието, което държи височината', n0.value === long && n0.parentNode.className === 'rs-imp-grow' && n0.parentNode.dataset.text === long);
    ok('празна бележка → празно поле (не „—“)', DB.some((w, i) => !w.note && $('rs-imp-note-' + i).value === '' && $('rs-imp-note-' + i).parentNode.dataset.text === ''));
    n0.value = long + ' и още'; fire(h.w, n0, 'input');
    ok('при писане копието следва текста', n0.parentNode.dataset.text === long + ' и още');
    const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
    ok('таблицата е .tbl-rs-imp', !!h.doc.querySelector('#rs-imp .tbl-compact.tbl-rs-imp table'));
    ok('CSS: полетата са 100% от колоната', /^\.tbl-rs-imp input,\.tbl-rs-imp select\{width:100%;\}/m.test(css) && /^\.rs-imp-grow::after,\.rs-imp-grow textarea\{[^}]*min-width:0;width:100%;box-sizing:border-box;[^}]*white-space:pre-wrap;overflow-wrap:anywhere;/m.test(css));
    ok('CSS: минимална ширина за тесен прозорец', /^\.tbl-rs-imp table\{min-width:1000px;\}/m.test(css));

    ok('всички съществуват → „Запиши“ е изключен и пише защо', $('rs-imp-save').disabled && why() === NONE, why());
    setVal(h, 'rs-imp-act-0', 'replace');
    ok('избрано „Замени“ → включен, без обяснение', !$('rs-imp-save').disabled && !$('rs-imp-why'));
    $('rs-imp-note-0').value = 'ред 1\nред "2" <b>'; fire(h.w, $('rs-imp-note-0'), 'input');
    ok('Enter → интервал още при писане', $('rs-imp-note-0').value === 'ред 1 ред "2" <b>' && $('rs-imp-note-0').parentNode.dataset.text === 'ред 1 ред "2" <b>', $('rs-imp-note-0').value);
    h.w.rsRender();
    ok('кавички и < > оцеляват след рендер', $('rs-imp-note-0').value === 'ред 1 ред "2" <b>' && $('rs-imp-note-0').parentNode.dataset.text === 'ред 1 ред "2" <b>', $('rs-imp-note-0').value);
    setVal(h, 'rs-imp-from-1', '2027-01-04');
    ok('⛔ → изключен, текстът казва това', $('rs-imp-save').disabled && why().indexOf('Записът е спрян: има ⛔ проблем') === 0, why());
    setVal(h, 'rs-imp-act-0', 'skip');
    ok('⛔ + няма какво да се пише → водещ е ⛔', why().indexOf('⛔') >= 0 && why() !== NONE);
    setVal(h, 'rs-imp-from-1', DB[1].starts_on);
    ok('⛔ поправен → пак „Няма нови“', $('rs-imp-save').disabled && why() === NONE, why());

    const h2 = env(); await open(h2);
    h2.w.rsImpOpenSheets([AOA.sheets[0]], 'f.xlsx'); await ticks(2);
    ok('има нови → включен, без обяснение', !h2.doc.getElementById('rs-imp-save').disabled && !h2.doc.getElementById('rs-imp-why'));
  }

  section('7. Първият клик на „Запиши“ / „Запази“ след поправка в поле; двоен клик');
  {
    /* Истинската последователност: писане → mousedown → change + blur → mouseup →
       click. Правилото на браузъра: click има само ако mousedown и mouseup са
       върху ЕДИН И СЪЩ бутон, който още е в страницата. getBtn() след blur дава
       бутона, който в момента е под мишката. Във формата бутонът се мести, ако
       лентата за повторен код се появи / изчезне между двете (jsdom не смята
       лейаут; мерено в браузър — кликът отива в „＋ Група“). */
    const press = (h, id, val, getBtn) => {
      const w = h.w, el = h.doc.getElementById(id), seq = [];
      const ev = (n, t) => { seq.push(t); n.dispatchEvent(new w.Event(t, { bubbles: true })); };
      const strip = () => { const d = h.doc.getElementById('rs-dup-warn'); return !!(d && d.textContent); };
      el.focus(); el.value = val;
      if (el.getAttribute('oninput')) fire(w, el, 'input');
      const down = getBtn(), strip0 = strip();
      if (down.disabled) return { clicked: false, seq: seq };
      ev(down, 'mousedown');
      fire(w, el, 'change'); if (el.isConnected) el.blur(); seq.push('blur');
      const up = getBtn(); ev(up, 'mouseup');
      const clicked = down === up && down.isConnected && !down.disabled && strip() === strip0;
      if (clicked) { seq.push('click'); realClick(w, down); }
      return { clicked: clicked, seq: seq.join(' → '), alive: el.isConnected };
    };
    const all = DB.map((w, i) => Object.assign({ id: 'd' + i }, w));
    const patches = h => h.calls.patch.filter(x => x.table === 'revision_schedule');
    const preview = async () => {
      const h = env({ weeks: all }); await open(h);
      h.w.rsImpOpenSheets([AOA.sheets[0]], 'g.xlsx'); setVal(h, 'rs-imp-act-22', 'replace'); await ticks(2);
      return h;
    };
    const impBtn = h => () => h.doc.getElementById('rs-imp-save');
    let h = await preview(), r = press(h, 'rs-imp-note-22', 'поправена бележка', impBtn(h)); await ticks(8);
    ok('бележка: последователността е mousedown → blur → mouseup → click', r.seq === 'mousedown → blur → mouseup → click', r.seq);
    ok('бележка: ПЪРВИЯТ клик записва с поправения текст', patches(h).length === 1 && patches(h)[0].url.indexOf('id=eq.d22') >= 0 && patches(h)[0].body.note === 'поправена бележка', JSON.stringify(patches(h)));
    const cases = [
      ['от', 'rs-imp-from-22', '2027-06-08', x => x.post.length === 1 && x.post[0].body[0].starts_on === '2027-06-08'],
      ['до', 'rs-imp-to-22', '2027-06-10', x => x.patch.length === 1 && x.patch[0].body.ends_on === '2027-06-10'],
      ['вид', 'rs-imp-kind-22', 'movements', x => x.patch.length === 1 && x.patch[0].body.kind === 'movements'],
      ['Пропусни / Замени', 'rs-imp-act-21', 'replace', x => x.patch.length === 2]
    ];
    for (const c of cases) {
      h = await preview(); r = press(h, c[1], c[2], impBtn(h)); await ticks(10);
      ok(c[0] + ': първият клик записва промяната', r.clicked && c[3](h.calls), r.seq + ' ' + JSON.stringify(h.calls.patch.concat(h.calls.post)).slice(0, 200));
      ok(c[0] + ': полето не се сменя (фокусът остава)', r.alive);
    }
    h = await preview();
    setVal(h, 'rs-imp-kind-0', 'none');
    ok('вид „Няма ревизии“ → групите в реда се скриват на място', h.doc.getElementById('rs-imp-w-0').cells[4].textContent === '—');
    setVal(h, 'rs-imp-kind-0', 'groups');
    ok('обратно → групите се връщат', h.doc.getElementById('rs-imp-w-0').cells[4].textContent.indexOf('30121510') >= 0);
    setVal(h, 'rs-imp-from-22', '2027-06-08');
    ok('нова дата „от“ → „нова“ и броячът се сменя на място', h.doc.getElementById('rs-imp-w-22').cells[5].textContent === 'нова' && h.doc.getElementById('rs-imp-sum').textContent.indexOf('1 нови, 0 замени, 22 пропуснати') >= 0, h.doc.getElementById('rs-imp-sum').textContent);
    setVal(h, 'rs-imp-from-22', '2027-06-07');
    ok('върната дата → пак изборът, „Замени“ е запазено', h.doc.getElementById('rs-imp-act-22').value === 'replace');

    /* двоен клик */
    const dbl = async (h, b) => { realClick(h.w, b); if (!b.disabled) realClick(h.w, b); await ticks(10); };
    h = await preview(); await dbl(h, h.doc.getElementById('rs-imp-save'));
    ok('импорт: двоен клик → един запис', patches(h).length === 1);
    h = await preview(); h.w.rsImpSave(); setVal(h, 'rs-imp-act-21', 'replace');
    ok('импорт: промяна на поле, докато записът тече, не включва бутона', h.doc.getElementById('rs-imp-save').disabled);
    h.w.rsImpSave(); await ticks(10);
    ok('импорт: второ извикване, докато тече → един запис', patches(h).filter(x => x.url.indexOf('d22') >= 0).length === 1);

    const form = async o => { const h = env(Object.assign({ weeks: all }, o)); await open(h); h.w.rsOpenEdit('d0'); return h; };
    const fBtn = h => () => btn(h.doc.getElementById('rs-form'), 'Запази');
    const fc = [['бележка', 'rs-f-note', 'нова', b => b.note === 'нова'], ['от', 'rs-f-from', '2027-01-05', b => b.starts_on === '2027-01-05'],
      ['до', 'rs-f-to', '2027-01-07', b => b.ends_on === '2027-01-07'], ['име на група', 'rs-g-name-0', 'Друго', b => b.groups[0].name === 'Друго'],
      ['код на група (нов повторен)', 'rs-g-code-1', '30121510', b => b.groups[1].code === '30121510']];
    for (const c of fc) {
      h = await form(); r = press(h, c[1], c[2], fBtn(h)); await ticks(6);
      ok('форма, ' + c[0] + ': първият клик записва', r.clicked && patches(h).length === 1 && c[3](patches(h)[0].body), r.seq);
    }
    h = await form(); await dbl(h, fBtn(h)());
    ok('форма: двоен клик → един PATCH', patches(h).length === 1, patches(h).length);
    h = env(); await open(h); h.w.rsOpenNew(); setVal(h, 'rs-f-from', '2028-01-03'); setVal(h, 'rs-f-to', '2028-01-05');
    await dbl(h, fBtn(h)());
    ok('нова седмица: двоен клик → един POST', h.calls.post.filter(x => x.table === 'revision_schedule').length === 1);
    h = await form({ fail: { PATCH: /revision_schedule/ } });
    realClick(h.w, fBtn(h)()); await ticks(6);
    ok('форма: след грешка може пак (бутонът е включен)', !!h.doc.getElementById('rs-form') && !fBtn(h)().disabled);
    realClick(h.w, fBtn(h)()); await ticks(6);
    ok('форма: вторият опит след грешка праща заявка', patches(h).length === 2, patches(h).length);
    h = env({ fail: { POST: { status: 409, url: /revision_schedule/, body: { code: '23505', message: 'dup' } } } }); await open(h);
    h.w.rsImpOpenSheets([AOA.sheets[0]], 'g.xlsx'); realClick(h.w, h.doc.getElementById('rs-imp-save')); await ticks(8);
    ok('импорт: след грешка може пак', !h.doc.getElementById('rs-imp-save').disabled);
  }

  report();
})();
