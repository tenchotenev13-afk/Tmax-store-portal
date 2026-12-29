/* „ПЪТНА КНИЖКА“, вградена в История — patna/?embed=spravka (26.12.2026, patna-istoriya-buton).

   Зарежда истинските patna/index.html + patna/patna.js в jsdom; patna-api е фалшив fetch.

   1. Само „Справка“: без лента, „Изход“, „Днес“ и „Месец“ — и за човек с кола.
   2. Пропускът на портала се чете от sessionStorage и отива само в заявката:
      не се пише в localStorage и в patna_session.
   3. Без пропуск, изтекъл и без право → съобщение, никога форма за вход.
   4. patna_session: своят се ползва; на друг човек — не; изтекъл → този на портала.
   5. Печатът е на страницата в рамката — само бланката.
   6. Без embed — всичко е както преди.

   ГРАНИЦИ: истинският печат и свалянето на Excel от рамка се виждат само в браузър.
   МУТАЦИИ: виж claude/log/2026-12-26-patna-istoriya-buton.md.
   Пускане:  node tests/patna-embed.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { ok, section, report } = require('../.claude/skills/tmax-jsdom-test/harness');

const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const HTML = read('patna/index.html'), JS = read('patna/patna.js');
const KEY = (/PORTAL_SS_KEY='([^']+)'/.exec(read('shared.js')) || [])[1];
const CAR = { id: 1, plate: 'CB0001AA', make: 'Тест', active: true, last_km: 1000, last_day: '2026-12-21', home_city: 'Хасково', top_destinations: [] };
const VEH = [{ vehicle: { id: 1, plate: 'CB0001AA', make: 'Тест', active: true }, driver_name: 'Иван', submitted: false, submitted_at: null, warnings: [],
  rows: [{ id: 1, day: '2026-12-02', start_km: 100, end_km: 131, km_driven: 31, route: 'А - Б - А', note: null }] }];
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setTimeout(r, 0)); };
const portal = (tok = 'PORTAL-tok', email = 'Me@t.bg') => JSON.stringify({ session: tok, user: { email } });
const own = (tok, email) => JSON.stringify({ token: tok, email });
const dump = st => { const o = []; for (let i = 0; i < st.length; i++) o.push(st.key(i) + '=' + st.getItem(st.key(i))); return o.join('\n'); };

async function page({ q = '?embed=spravka', ss = {}, all = true, cars = [CAR], bad = [] } = {}) {
  const calls = [];
  const dom = new JSDOM(HTML.replace(/<script src="patna\.js"><\/script>/, ''), {
    url: 'https://x.test/Tmax-store-portal/patna/' + q, runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(w) {
      w.scrollTo = () => {}; w.__prints = 0; w.print = () => { w.__prints++; };
      w.fetch = (url, o) => {
        const b = Object.assign({ fn: url.split('/').pop() }, JSON.parse(o.body)); calls.push(b);
        const res = (status, d) => Promise.resolve({ status, ok: status === 200, json: () => Promise.resolve(d) });
        if (bad.includes(b.session)) return res(401, { ok: false, error: 'Влез отново.' });
        return res(200, b.action === 'my' ? { ok: true, vehicles: cars, can_view_all: all } : { ok: true, vehicles: VEH });
      };
      Object.keys(ss).forEach(k => w.sessionStorage.setItem(k, ss[k]));
    }
  });
  const w = dom.window, s = w.document.createElement('script');
  s.textContent = JS; w.document.body.appendChild(s);
  const el = id => w.document.getElementById(id);
  await settle();
  return { w, el, calls, bad, vis: id => !!el(id) && !el(id).closest('[hidden]'),
    note: () => el('pk-embed-note') ? el('pk-embed-note').textContent : '',
    btn: t => [...w.document.querySelectorAll('button')].find(b => b.textContent === t && !b.closest('[hidden]')) };
}

(async () => {
  section('1. Само „Справка“');
  ok('ключът на портала е този от shared.js', !!KEY && JS.includes("PATNA_PORTAL='" + KEY + "'"));
  let p = await page({ ss: { [KEY]: portal() } });
  ok('отваря се направо справката, с данните', p.vis('pk-report') && /31 км/.test(p.el('pk-r-body').textContent));
  ok('без „Днес“, „Месец“ и лента — и с кола', !p.el('pk-day') && !p.el('pk-month') && !p.el('pk-tab-day') && !p.w.document.querySelector('.pk-nav'));
  ok('без бутон „Изход“ и без форма за вход', !p.btn('Изход') && !p.vis('pk-login'));
  ok('Excel и „Печат на всички“ ги има', !!p.btn('Excel') && !!p.btn('Печат на всички'));
  p.el('pk-r-prev').click(); await settle();
  ok('другият месец се зарежда', p.calls.filter(c => c.action === 'report').length === 2 && p.vis('pk-report'));

  section('2. Пропускът на портала');
  ok('отива в заявките', p.calls.length === 3 && p.calls.every(c => c.fn === 'patna-api' && c.session === 'PORTAL-tok'));
  ok('не е в localStorage', !dump(p.w.localStorage).includes('PORTAL-tok'), dump(p.w.localStorage));
  ok('не е в patna_session; записът на портала е непроменен', p.w.sessionStorage.length === 1 && p.w.sessionStorage.getItem(KEY) === portal());

  section('3. Съобщение вместо форма');
  const asks = x => /Влезте в портала/.test(x.note()) && x.vis('pk-embed-note') && !x.vis('pk-login') && !x.vis('pk-report');
  p = await page();
  ok('без пропуск → „Влезте в портала“, без заявка', asks(p) && p.calls.length === 0);
  p = await page({ ss: { [KEY]: '{счупено' } });
  ok('счупен запис → същото', asks(p) && p.calls.length === 0);
  p = await page({ ss: { [KEY]: portal() }, bad: ['PORTAL-tok'] });
  ok('изтекъл пропуск → същото, без повторения; записът на портала не се трие', asks(p) && p.calls.length === 1 && !!p.w.sessionStorage.getItem(KEY));
  p = await page({ ss: { [KEY]: portal() } });
  p.bad.push('PORTAL-tok'); p.el('pk-r-prev').click(); await settle();
  ok('изтече ли при смяна на месеца → същото, данните ги няма', asks(p) && !/31 км/.test(p.el('pk-main').textContent));
  p = await page({ ss: { [KEY]: portal() }, all: false });
  ok('без право → съобщение, без справка и без „Днес“', p.note() === 'Нямате достъп до справката за пътните книжки.' && !p.el('pk-report') && !p.el('pk-day') && !p.calls.some(c => c.action === 'report'));

  section('4. patna_session в същия таб');
  p = await page({ ss: { patna_session: own('OWN', 'me@t.bg'), [KEY]: portal() } });
  ok('своят се ползва', p.vis('pk-report') && p.calls.every(c => c.session === 'OWN'));
  p = await page({ ss: { patna_session: own('OTHER', 'drug@t.bg'), [KEY]: portal() } });
  ok('на друг човек → взима се този на портала', p.vis('pk-report') && p.calls.every(c => c.session === 'PORTAL-tok'));
  const old = own('OLD', 'me@t.bg');
  p = await page({ ss: { patna_session: old, [KEY]: portal() }, bad: ['OLD'] });
  ok('изтекъл → продължава с този на портала; patna_session не се пипа', p.vis('pk-report') && p.calls.map(c => c.session).join() === 'OLD,PORTAL-tok,PORTAL-tok' && p.w.sessionStorage.getItem('patna_session') === old);

  section('5. Печат от рамката');
  p.btn('Печат на всички').click();
  ok('печата своята страница — само бланката', p.w.__prints === 1 && p.w.document.body.className === 'pk-printing' && p.el('pk-print').querySelectorAll('.pk-sheet').length === 1);

  section('6. Без embed — както преди');
  for (const q of ['', '?embed=drugo', '?noembed=spravka']) {
    p = await page({ q, ss: { [KEY]: portal() } });
    ok('„' + q + '“: пропускът на портала не се ползва, излиза формата', p.vis('pk-login') && !p.el('pk-embed-note') && p.calls.length === 0);
  }
  p = await page({ q: '', ss: { patna_session: own('OWN', 'me@t.bg') } });
  ok('с patna_session: „Днес“, трите бутона и „Изход“', p.vis('pk-day') && p.w.document.querySelectorAll('.pk-nav button').length === 3 && !!p.btn('Изход'));

  report();
})().catch(e => { console.error(e); process.exit(1); });
