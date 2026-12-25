/* „ПЪТНА КНИЖКА“ — ОБВИВКАТА patna-shell/ (25.12.2026, patna-obvivka).

   patna-shell/ е източникът на репото patna-knizhka, адрес /patna-knizhka/ —
   извън обхвата на инсталирания портал. Кодът и стиловете са само в patna/.

   Локален сървър дава двете папки на истинските им адреси; jsdom зарежда
   обвивката и сам тегли patna.css и patna.js. auth-login и patna-api са фалшиви.

   1. Манифестът: обхват, адрес, съществуващи икони = тези в patna/.
   2. Разметката съвпада с patna/index.html; в обвивката няма стилове и логика.
   3. Зареждане: точните пътища, версия от ETag; без ETag, без отговор и без мрежа.
   4. Вход и 401 вътре в обвивката.

   ГРАНИЦИ: отделното инсталиране се вижда само на истински телефон. ETag-ът на
   GitHub Pages тук е фалшив.

   МУТАЦИИ: виж claude/log/2026-12-25-patna-obvivka.md.
   Пускане:  node tests/patna-shell.test.js . */
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');
const { ok, section, report } = require('../.claude/skills/tmax-jsdom-test/harness');

const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const file = f => path.join(ROOT, f);
const read = f => fs.readFileSync(file(f), 'utf8').replace(/\r\n/g, '\n');
const SHELL = read('patna-shell/index.html'), PAGE = read('patna/index.html');
const CODE = '/Tmax-store-portal/patna/', HOME = '/patna-knizhka/';

let hits = [], broken = '';
const server = http.createServer((q, r) => {
  const p = q.url.split('?')[0];
  hits.push(q.url);
  const f = p === HOME ? 'patna-shell/index.html' : p.startsWith(HOME) ? 'patna-shell/' + p.slice(HOME.length) : p.startsWith(CODE) ? 'patna/' + p.slice(CODE.length) : '';
  if (!f || !fs.existsSync(file(f)) || (broken && p.endsWith(broken))) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': f.endsWith('.css') ? 'text/css' : f.endsWith('.js') ? 'application/javascript' : 'text/html; charset=utf-8' });
  r.end(fs.readFileSync(file(f)));
});
const wait = async (f, ms = 8000) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await new Promise(r => setTimeout(r, 10)); return !!f(); };

/* head: ETag низ | null (няма такъв) | 'net' (отказ) | 'hang' (никога не отговаря) */
async function shell(head, api) {
  hits = [];
  const calls = [], heads = [];
  const dom = new JSDOM(SHELL, {
    url: 'http://127.0.0.1:' + server.address().port + HOME, runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    virtualConsole: new VirtualConsole(),
    beforeParse(w) {
      const st = w.setTimeout.bind(w);
      w.setTimeout = (f, ms, ...a) => st(f, ms === 4000 ? 50 : ms, ...a);
      w.fetch = (url, o) => {
        if (o.method === 'HEAD') {
          heads.push([url, o.cache].join());
          if (head === 'net') return Promise.reject(new TypeError('Failed to fetch'));
          if (head === 'hang') return new Promise(() => {});
          return Promise.resolve({ ok: true, headers: { get: k => k === 'ETag' ? head : null } });
        }
        const b = JSON.parse(o.body), fn = url.split('/').pop();
        const res = (status, d) => Promise.resolve({ status, ok: status === 200, json: () => Promise.resolve(d) });
        if (fn === 'auth-login') return res(200, { ok: true, user: { email: b.email }, session: 'tok-' + (calls.push(b)) });
        calls.push(b);
        const x = api && api(b, calls);
        return x ? res(x.status, x.d) : res(200, { ok: true, vehicles: [{ id: 1, plate: 'CB0001AA', make: null, user_email: 'own@t.bg', active: true, last_km: 1000, last_day: '2026-12-21' }] });
      };
    }
  });
  const w = dom.window, el = id => w.document.getElementById(id);
  return { w, el, calls, heads, vis: id => !!el(id) && !el(id).closest('[hidden]'), code: () => hits.filter(h => h !== '/favicon.ico' && !/\.png$/.test(h)) };
}

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));

  section('1. Манифестът на обвивката');
  const M = JSON.parse(read('patna-shell/manifest.webmanifest')), P = JSON.parse(read('patna/manifest.webmanifest'));
  ok('id, start_url и scope са /patna-knizhka/', M.id === HOME && M.start_url === HOME && M.scope === HOME, [M.id, M.start_url, M.scope].join(' '));
  const S = JSON.parse(read('manifest.json')).scope;
  ok('обхватът е извън обхвата на портала', S === '/Tmax-store-portal/' && !M.scope.startsWith(S) && !S.startsWith(M.scope), S);
  ok('име, кратко име, standalone, цветове', M.name === 'Пътна книжка — ТеМАХ' && M.short_name === 'Пътна книжка' && M.display === 'standalone' &&
    M.theme_color === '#121014' && M.background_color === '#121014');
  ok('две икони, any maskable, като в patna/', M.icons.length === 2 && M.icons.every(i => i.purpose === 'any maskable') && JSON.stringify(M.icons) === JSON.stringify(P.icons));
  M.icons.map(i => i.src).concat('apple-touch-icon.png').forEach(f => ok(f + ': има я и е същата като в patna/',
    fs.existsSync(file('patna-shell/' + f)) && fs.readFileSync(file('patna-shell/' + f)).equals(fs.readFileSync(file('patna/' + f)))));
  ok('в папката са само обвивката, иконите и README', fs.readdirSync(file('patna-shell')).sort().join() ===
    'README.md,apple-touch-icon.png,icon-v2-192.png,icon-v2-512.png,index.html,manifest.webmanifest', fs.readdirSync(file('patna-shell')).join());

  section('2. Разметката');
  const body = h => /<body>\n([\s\S]*)<\/body>/.exec(h)[1].replace(/<script[\s\S]*?<\/script>\n/g, '');
  const head = h => /<head>\n([\s\S]*)<\/head>/.exec(h)[1].replace(/<link rel="stylesheet"[^>]*>\n/g, '');
  ok('тялото съвпада дословно с patna/index.html', body(SHELL) === body(PAGE) && body(PAGE).includes('id="pk-main"'));
  ok('head съвпада (без реда за стиловете)', head(SHELL) === head(PAGE) && head(PAGE).includes('apple-touch-icon'));
  ok('стиловете са само в patna.css', !/<style/.test(SHELL + PAGE) && /<link rel="stylesheet" href="patna\.css">/.test(PAGE) && read('patna/patna.css').includes('.pk-top{'));
  const js = /<script>([\s\S]*?)<\/script>/.exec(SHELL)[1];
  ok('в обвивката няма логика, ключ и service worker', SHELL.match(/<script/g).length === 1 && !/patna[A-Z]|supabase|eyJ|serviceWorker|Storage/.test(js));
  ok('ES5', !/^\s*(let|const) |=>|`/m.test(js));

  section('3. Зареждане на кода');
  let p = await shell('W/"6b2e24d4-75ff"');
  ok('кодът тръгва и показва входа', await wait(() => p.vis('pk-login')));
  ok('точните пътища, стиловете първи, с версията от ETag', p.code().join() === CODE + 'patna.css?v=6b2e24d4-75ff,' + CODE + 'patna.js?v=6b2e24d4-75ff', p.code().join());
  ok('версията се пита покрай кеша, за patna.js', p.heads.join('|') === CODE + 'patna.js,no-store', p.heads.join('|'));
  ok('стиловете са приложени', p.w.getComputedStyle(p.el('pk-login')).position === 'fixed');
  await new Promise(r => setTimeout(r, 120));
  ok('кодът се зарежда веднъж, и след резервните 4 сек', p.code().length === 2);
  for (const [h, t] of [[null, 'без ETag'], ['net', 'версията не се взе'], ['hang', 'няма отговор за версията']]) {
    p = await shell(h);
    ok(t + ' → зарежда се без параметър', await wait(() => p.vis('pk-login')) && p.code().join() === CODE + 'patna.css,' + CODE + 'patna.js', p.code().join());
  }
  broken = 'patna.js'; p = await shell('"a-1"');
  ok('кодът не се зареди → „Няма връзка“ и бутон', await wait(() => p.el('pk-shell-err')) && /Няма връзка/.test(p.el('pk-shell-err').textContent) && !!p.el('pk-shell-err').querySelector('button'));
  broken = '';

  section('4. Вход и изтекъл пропуск в обвивката');
  p = await shell('"a-1"', b => b.action === 'save_day' ? (b.session === 'tok-1' ? { status: 401, d: { ok: false, reason: 'session_expired' } } : { status: 200, d: { ok: true, entry: { id: 5 }, closed_day: null, closed_km: null } }) : null);
  await wait(() => p.vis('pk-login'));
  const login = () => { p.el('pk-email').value = 'own@t.bg'; p.el('pk-pass').value = 'тест'; p.el('pk-login-btn').click(); };
  login();
  ok('вход → „Днес“', await wait(() => p.vis('pk-day')) && !p.vis('pk-login'));
  ok('пропускът е в sessionStorage, не в localStorage', /tok-1/.test(p.w.sessionStorage.getItem('patna_session')) && !/tok-/.test(JSON.stringify(Object.assign({}, p.w.localStorage))));
  p.el('pk-km').value = '1234'; p.el('pk-save').click();
  ok('401 → формата за вход, въведеното остава', await wait(() => p.vis('pk-login')) && p.el('pk-km').value === '1234');
  login();
  ok('след входа заявката се повтаря веднъж', await wait(() => /Записано/.test(p.el('pk-main').textContent)) && p.calls.filter(c => c.action === 'save_day').length === 2);

  server.close();
  report();
})().catch(e => { console.error(e); process.exit(1); });
