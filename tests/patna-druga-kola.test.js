/* „ПЪТНА КНИЖКА“: „+ Друга кола“ — временна кола (29.12.2026, сесия 29-12-patna-druga-kola).

   Истинската страница patna/ с истински кликове срещу РЕАЛНИЯ patna-api/handler.ts (с истинските
   _shared/session.ts и caller.ts); само базата е в паметта. Часовникът на двете — 29.12.2026.

   1. Добавяне: номерът се нормализира, колата е избрана, записът е за нея; изборът — при 2 активни.
   2. Същият номер: активна → отказ, спряна → старият ред. Чужд номер → отделен ред.
   3. Трета временна → отказ с текст.
   4. „Приключих“: само при временна; краен км, ако последният ден е отворен; постоянна — сървърът отказва.
   5. Спряна временна: в „Месец“ се редактира и подава. Само неактивна кола → бутонът го има.
   6. „временна“ в „Справка“, Excel и печата; ред по човек.
   7. Без активна кола; без нито една кола — бутонът го няма.
   8. Загубен отговор или ден от друго устройство → колите се четат наново.

   ГРАНИЦИ: repo.ts и уникалният индекс не се пускат тук (индексът — в patna-schema.test.js, като
   текст). Още случаи на сървъра и писмата: handler.test.ts на patna-api и patna-monthly (deno).

   МУТАЦИИ: (29.12.2026; чистият код — зелен): 15, оцелели и в двата пакета няма. От заданието: без лимит,
   без нормализация, спиране на постоянна — падат и тук, и в deno. Само в deno падат: спиране на чужда
   кола, човек без кола, незапочнала в отчета, напомнянето, Excel-ът от писмото.
   Само тук: спряна само за четене, печатът, „Приключих“ при постоянна.

   Пускане:  node tests/patna-druga-kola.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const nodeModule = require('node:module');
const { JSDOM } = require('jsdom');
const X = require('xlsx');
const { ok, section, report } = require('../.claude/skills/tmax-jsdom-test/harness');

const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const NOW = Date.parse('2026-12-29T10:00:00Z');

/* ── Сървърът ── */
const env = { PORTAL_SESSION_SECRET: 'тест-секрет-' + 'p'.repeat(48), SUPABASE_SERVICE_ROLE_KEY: 'service-' + 'k'.repeat(40) };
const ctx = vm.createContext({ Response, Intl, crypto, TextEncoder, TextDecoder, btoa, atob, console: { log() {}, warn() {}, error: console.error }, Deno: { env: { get: k => env[k] } } });
const emit = process.emitWarning; process.emitWarning = () => {};
const CTOR = 'constructor(public status: number, public reason: string, message: string) { super(message); }';
const src = ['_shared/session.ts', '_shared/caller.ts', 'patna-api/handler.ts'].map(f => read('supabase/functions/' + f).replace(/^import\s.*$/mg, '').replace(/^export /mg, '')).join('\n');
if (src.split(CTOR).length !== 2) throw new Error('HttpError в handler.ts е сменен — обнови CTOR');
vm.runInContext(nodeModule.stripTypeScriptTypes(src.replace(CTOR, 'status; reason; constructor(status, reason, message) { super(message); this.status = status; this.reason = reason; }')), ctx, { filename: 'patna-api.js' });
process.emitWarning = emit;

function base(cars, entries) {
  let seq = 100;
  const st = { cars: cars.map(c => Object.assign({ make: null, active: true, home_city: 'Хасково', temporary: false }, c)),
    entries: (entries || []).map((e, i) => Object.assign({ id: i + 1, user_email: 'own@t.bg', end_km: null, route: null, note: null }, e)), months: [] };
  const P = async v => v === undefined ? null : structuredClone(v), byDay = (a, b) => a.day < b.day ? -1 : 1;
  const of = (id, f) => st.entries.filter(e => (id === null || e.vehicle_id === id) && f(e)).sort(byDay);
  st.repo = {
    getUser: async id => ({ id, email: id + '@t.bg', role: 'accounting', active: true }), isViewer: async () => true,
    names: async l => l.map(email => ({ email, display_name: email.split('@')[0] })),
    vehicles: e => P(st.cars.filter(c => e === null || c.user_email === e)), vehicle: id => P(st.cars.find(c => c.id === id)),
    entries: (id, a, b) => P(of(id, e => e.day >= a && e.day < b)), lastBefore: (id, d) => P(of(id, e => d === null || e.day < d).pop()),
    firstAfter: (id, d) => P(of(id, e => e.day > d)[0]), entry: id => P(st.entries.find(e => e.id === id)),
    months: m => P(st.months.filter(x => x.month === m)), isSubmitted: async (id, m) => st.months.some(x => x.vehicle_id === id && x.month === m),
    saveDay: d => { const p = of(d.vehicle_id, e => e.day < d.day).pop(); let c = null; if (p && p.end_km === null) { p.end_km = d.start_km; c = p.day; }
      const e = Object.assign({ id: ++seq, end_km: null, note: null }, d); st.entries.push(e); return P({ entry: e, closed_day: c }); },
    addVehicle: (user_email, plate, make) => { const v = { id: ++seq, plate, make, user_email, active: true, home_city: null, temporary: true }; st.cars.push(v); return P(v); },
    setVehicle: (id, p) => P(Object.assign(st.cars.find(c => c.id === id), p)),
    updateEntry: (id, p) => P(Object.assign(st.entries.find(e => e.id === id), p)),
    submitMonth: (vehicle_id, month, submitted_by) => { const m = { vehicle_id, month, submitted_by, submitted_at: '2026-12-29T10:00:00Z' }; st.months.push(m); return P(m); }
  };
  return st;
}
const post = async (st, body) => { const r = await ctx.handlePatna(new Request('http://x', { method: 'POST', body: JSON.stringify(body) }), () => st.repo, NOW); return { status: r.status, d: await r.json() }; };
const token = who => ctx.signSession({ uid: who, role: 'accounting', email: 'x' }, NOW / 1000);

/* ── Страницата ── */
async function page(st) {
  const tok = await token('own'), calls = []; let busy = 0;
  const dom = new JSDOM(read('patna/index.html').replace(/<script src="patna\.js"><\/script>/, ''), { url: 'https://x.test/patna/', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(w) {
      const D = w.Date; w.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(NOW); } static now() { return NOW; } };
      w.scrollTo = () => {}; w.print = () => {}; w.confirm = () => { throw new Error('confirm() не се ползва'); };
      w.sessionStorage.setItem('patna_session', JSON.stringify({ token: tok, email: 'own@t.bg' }));
      w.fetch = async (u, o) => { const b = JSON.parse(o.body); calls.push(b); busy++; try { const r = await post(st, b); if (st.lose === b.action) { st.lose = null; throw new TypeError('Failed to fetch'); } return { status: r.status, json: async () => r.d }; } finally { busy--; } };
    } });
  const w = dom.window; w.eval(read('patna/patna.js'));
  const el = id => w.document.getElementById(id);
  const settle = async () => { let calm = 0; for (let i = 0; i < 500 && calm < 6; i++) { await new Promise(r => setTimeout(r, 0)); calm = busy ? 0 : calm + 1; } };
  const p = { w, el, calls, settle, n: a => calls.filter(c => c.action === a).length,
    vis: id => !!el(id) && !el(id).closest('[hidden]'), txt: id => el(id) ? el(id).textContent : '',
    async click(x) { const b = typeof x === 'string' ? el(x) : x; if (!b) throw new Error('няма бутон ' + x + ': ' + w.document.body.textContent.slice(0, 200)); b.click(); await settle(); },
    set(id, v) { el(id).value = v; ['input', 'change'].forEach(t => el(id).dispatchEvent(new w.Event(t, { bubbles: true }))); },
    async add(plate, make) { await p.click('pk-car-add'); p.set('pk-c-plate', plate); if (make) p.set('pk-c-make', make); await p.click('pk-m-ok'); },
    async save(km) { p.set('pk-km', km); await p.click('pk-save'); },
    btn: t => [...w.document.querySelectorAll('button')].find(b => b.textContent.trim() === t && !b.closest('[hidden]')),
    opts: () => el('pk-car') ? [...el('pk-car').options].slice(1).map(o => o.textContent).join('|') : null };
  await settle();
  return p;
}
const OWN = { id: 1, plate: 'CB0001AA', make: 'Дачия', user_email: 'own@t.bg' }, OTHER = { id: 2, plate: 'CB0002AA', user_email: 'other@t.bg' };

(async () => {
  section('1. Добавяне');
  let st = base([OWN, OTHER], [{ vehicle_id: 1, day: '2026-12-28', start_km: 1000 }, { vehicle_id: 2, day: '2026-12-28', start_km: 9000 }]), p = await page(st);
  ok('една кола: без избор, без „Приключих“, с „+ Друга кола“', !p.el('pk-car') && !p.el('pk-car-stop') && p.txt('pk-car-add') === '+ Друга кола' && p.vis('pk-car-add'));
  await p.click('pk-car-add'); await p.click('pk-m-ok');
  ok('без номер → текст, без заявка', p.txt('pk-m-err') === 'Напиши номера на колата.' && p.n('add_vehicle') === 0);
  p.set('pk-c-plate', 'жщ12'); await p.click('pk-m-ok');
  ok('невалиден номер → текстът на сървъра, прозорецът остава', /Невалиден номер/.test(p.txt('pk-m-err')) && st.cars.length === 2);
  p.set('pk-c-plate', 'св 1234-ах'); p.set('pk-c-make', 'Опел <b>'); await p.click('pk-m-ok');
  const T = st.cars[2];
  ok('записана: латиница, моя, активна, временна', st.cars.length === 3 && T.plate === 'CB1234AX' && T.user_email === 'own@t.bg' && T.active && T.temporary, JSON.stringify(T));
  ok('избрана сама, с „временна“, марката е екранирана', p.txt('pk-carinfo').includes('CB1234AX') && p.txt('pk-carinfo').includes('Опел <b> · временна') && /Добавена е CB1234AX/.test(p.txt('pk-car-msg')) && !p.vis('pk-modal'));
  ok('две активни → избор горе', p.vis('pk-car') && p.opts() === 'CB0001AA · Дачия|CB1234AX (временна) · Опел <b>' && p.el('pk-car').value === String(T.id), p.opts());
  await p.save(''); ok('първи запис без км → отказ', /Километражът/.test(p.txt('pk-day-msg')) && p.n('save_day') === 0);
  await p.save('500');
  ok('записът е за временната, веригата на постоянната не е пипната', st.entries[2].vehicle_id === T.id && st.entries[2].start_km === 500 && st.entries[0].end_km === null, JSON.stringify(st.entries));

  section('2. Същият и чужд номер');
  await p.add('СВ1234АХ');
  ok('активна → отказ, без нов ред', /вече е при теб/.test(p.txt('pk-m-err')) && st.cars.length === 3); await p.click('pk-m-cancel');
  await p.add('CB0002AA');
  ok('номер на друг човек → отделен ред, неговият не се пипа', st.cars.length === 4 && st.cars[3].plate === 'CB0002AA' && st.cars[3].user_email === 'own@t.bg' && st.cars[1].user_email === 'other@t.bg' && !st.cars[1].temporary && p.txt('pk-last') === 'Още няма записи');
  await p.save('40'); ok('с по-малък км от неговия — минава', st.entries[3].vehicle_id === st.cars[3].id && st.entries[1].end_km === null);

  section('3. Лимит');
  await p.add('CB3333AA');
  ok('трета временна → отказ с двата номера', st.cars.length === 4 && /2 временни коли \(CB1234AX, CB0002AA\)/.test(p.txt('pk-m-err')), p.txt('pk-m-err')); await p.click('pk-m-cancel');

  section('4. „Приключих с тази кола“');
  p.set('pk-car', '1'); await p.settle();
  ok('при постоянната бутонът го няма', !p.el('pk-car-stop'));
  const s = { session: await token('own') }, no = await post(st, { ...s, action: 'stop_vehicle', vehicle_id: 1 });
  ok('и сървърът отказва', no.status === 403 && /Постоянната кола/.test(no.d.error) && st.cars[0].active, JSON.stringify(no));
  p.set('pk-car', String(T.id)); await p.settle(); await p.click('pk-car-stop');
  ok('иска краен км за последния ден', /Краен км за 29\.12/.test(p.txt('pk-modal')) && /Начален км: 500/.test(p.txt('pk-modal')));
  await p.click('pk-m-ok'); const e1 = p.txt('pk-m-err'); p.set('pk-c-end', '499'); await p.click('pk-m-ok');
  ok('празен и по-малък → отказ, без заявка', /Попълни крайния км/.test(e1) && /по-малък/.test(p.txt('pk-m-err')) && p.n('stop_vehicle') === 0 && T.active);
  p.set('pk-c-end', '560'); await p.click('pk-m-ok');
  ok('спряна; км са записани, записите остават', !T.active && st.entries[2].end_km === 560 && st.entries.length === 4 && /Приключено с CB1234AX/.test(p.txt('pk-car-msg')));
  ok('остават две активни → избор без спряната, нищо не е избрано само', p.opts() === 'CB0001AA · Дачия|CB0002AA (временна)' && p.el('pk-car').value === '');
  await p.click('pk-car-add'); p.set('pk-c-plate', 'cb1234ax'); await p.click('pk-m-ok');
  ok('пак същият номер → старият ред, без нов', st.cars.length === 4 && T.active && p.txt('pk-last') === 'Последно · 29.12 560 км', p.txt('pk-last'));
  await p.click('pk-car-stop');
  ok('затворен последен ден → не пита за км', !p.el('pk-c-end')); await p.click('pk-m-ok');
  p.set('pk-car', String(st.cars[3].id)); await p.settle(); await p.click('pk-car-stop'); p.set('pk-c-end', '45'); await p.click('pk-m-ok');
  ok('остава една активна → избира се сама, без избор', !p.el('pk-car') && p.txt('pk-carinfo').includes('CB0001AA') && !p.el('pk-car-stop'));

  section('5. Спряна временна в „Месец“');
  await p.click('pk-tab-month'); p.set('pk-car', String(T.id)); await p.settle();
  ok('избор и там; редактира се, няма „само за четене“', /CB1234AX \(временна\) · Опел <b> — неактивна/.test(p.opts()) && !p.el('pk-idle') && !!p.btn('Подай месеца') && p.el('pk-month-body').querySelectorAll('.pk-acts button').length === 2, p.opts());
  await p.click(p.btn('Подай месеца')); await p.click('pk-m-ok');
  ok('подава се само тя', st.months.length === 1 && st.months[0].vehicle_id === T.id && p.vis('pk-submitted') && !p.btn('Подай месеца'));

  section('6. Справка, Excel, печат');
  await p.click('pk-tab-report');
  const heads = [...p.w.document.querySelectorAll('.pk-rep')].map(d => d.querySelector('.pk-plate b').textContent + '/' + d.querySelector('.pk-make').textContent).join('|');
  ok('колите на човека са една до друга, с „временна“', heads === 'CB0001AA/own|CB1234AX/own · временна · неактивна|CB0002AA/own · временна · неактивна|CB0002AA/other', heads);
  const wb = p.w.eval('patnaXlBook')(X, p.w.eval('patnaRep')), sum = X.utils.sheet_to_json(wb.Sheets['Обобщение'], { header: 1 });
  ok('Excel: „(временна)“ в обобщението и в листа; два листа за един номер', sum[2][0] === 'CB1234AX (временна)' && sum[4][0] === 'CB0002AA' && /^CB1234AX \(временна\)/.test(wb.Sheets.CB1234AX.A1.v) && wb.SheetNames.includes('CB0002AA 2'), JSON.stringify(sum));
  await p.click('pk-r-print');
  const sheets = [...p.w.document.querySelectorAll('.pk-sheet')].map(x => x.querySelector('p b').textContent);
  ok('печат: „(временна)“ само при временните', sheets.join('|') === 'Дачия CB0001AA|Опел <b> CB1234AX (временна)|CB0002AA (временна)|CB0002AA', sheets.join('|'));

  section('7. Без активна и без никаква кола');
  st = base([Object.assign({}, OWN, { active: false })]); p = await page(st);
  ok('само неактивна → без форма, но с „+ Друга кола“', p.vis('pk-nocar') && !p.el('pk-km') && p.vis('pk-car-add'));
  await p.add('CB0001AA');
  ok('своята стара постоянна → същият ред, временна; формата се появява', st.cars.length === 1 && st.cars[0].active && st.cars[0].temporary && p.vis('pk-km') && !p.el('pk-nocar') && p.vis('pk-car-stop'));
  await p.save('100'); await p.click('pk-car-stop'); p.set('pk-c-end', '120'); await p.click('pk-m-ok');
  ok('ден, записан току-що → пита за краен км; после формата я няма', st.entries[0].end_km === 120 && !p.el('pk-km') && p.vis('pk-nocar') && /Приключено/.test(p.txt('pk-car-msg')));
  await p.click('pk-tab-month');
  ok('единствената кола, спряна → месецът ѝ се отваря и се подава', st.cars.length === 1 && p.txt('pk-carinfo').includes('CB0001AA') && !!p.btn('Подай месеца'), p.txt('pk-month-body'));
  st = base([Object.assign({}, OWN, { active: false })], [{ vehicle_id: 1, day: '2026-12-01', start_km: 10 }]); p = await page(st);
  await p.add('CB0001AA');
  ok('старата кола е с отворен ден → казва да се впише краен км', /\(01\.12\) е без краен км — впиши го от „Месец“/.test(p.txt('pk-car-msg')), p.txt('pk-car-msg'));

  section('8. Загубен отговор и второ устройство');
  st = base([OWN]); p = await page(st); p.set('pk-km', '777');
  st.lose = 'add_vehicle'; await p.add('CB1234AX');
  ok('добавена, но отговорът се губи → грешка, а колата е в избора; въведеното остава', st.cars.length === 2 && /не е сигурно/.test(p.txt('pk-m-err')) && p.opts() === 'CB0001AA · Дачия|CB1234AX (временна)' && p.el('pk-km').value === '777', p.opts());
  await p.click('pk-m-cancel'); p.set('pk-car', String(st.cars[1].id)); await p.settle();
  st.entries.push({ id: 70, vehicle_id: st.cars[1].id, user_email: 'own@t.bg', day: '2026-12-29', start_km: 50, end_km: null, route: null, note: null });
  await p.click('pk-car-stop'); const f0 = !!p.el('pk-c-end'); await p.click('pk-m-ok');
  ok('ден от друго устройство → сървърът отказва', !f0 && /Попълни крайния км за 29\.12/.test(p.txt('pk-m-err')) && st.cars[1].active);
  await p.click('pk-m-cancel'); await p.click('pk-car-stop');
  ok('при новото отваряне полето го има', !!p.el('pk-c-end'));
  p.set('pk-c-end', '60'); st.lose = 'stop_vehicle'; await p.click('pk-m-ok'); await p.click('pk-m-cancel');
  ok('спряна, но отговорът се губи → няма я в „Днес“, остава активната', !st.cars[1].active && !p.el('pk-car') && p.txt('pk-carinfo').includes('CB0001AA') && !p.el('pk-car-stop'));

  p = await page(base([OTHER]));
  ok('без нито една кола → бутонът го няма', !p.el('pk-car-add'));
  report();
})().catch(e => { console.error(e); process.exit(1); });
