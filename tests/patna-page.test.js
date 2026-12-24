/* „ПЪТНА КНИЖКА“, ЕТАП 2а — страницата patna/ (24.12.2026, patna-etap2a).

   Зарежда истинските patna/index.html + patna/patna.js в jsdom, с истински
   кликове; auth-login и patna-api са фалшив fetch, часовникът — 24.12.2026
   00:30 българско време (UTC още е 23.12).

   1. Файловете: отделно приложение, без service worker, ключ = shared.js.
   2. Вход: пропуск само в sessionStorage; парола и пропуск никъде другаде.
   3. „Днес“: коли, дата, маршрут, запис, грешка, двойно натискане.
   4. 401 → формата за вход, въведеното остава, заявката се повтаря; друг
      човек → нищо не се повтаря; изход → закъснял отговор не се рисува.
   5. „Месец“: таблица, ОБЩО, дупки, „Попълни“, редакция, изтриване, подаване;
      подаден месец — без бутони за промяна.

   ГРАНИЦИ: правилата на сървъра са в supabase/functions/patna-api/
   handler.test.ts (deno, извън npm test). Видът и инсталирането като отделна
   икона се проверяват само на истински телефон.

   МУТАЦИИ (24.12.2026; чистият код — зелен): 22, всички падат, оцелели няма.
   Трите от заданието: пропуск в localStorage; бутоните видими в подаден месец;
   fill_gap без сверка на км (deno). Останалите — по страницата: двойно
   натискане, бъдеща дата, 401 без повторение / с прерисуване / за друг човек,
   грешка като успех, ОБЩО от сървъра, дата по UTC, закъснели отговори, неактивна кола с бутони /
   в „Днес“; по   handler.ts: само началният км, без следващ запис, подаден месец, застъпване (и в save_day).

   Пускане:  node tests/patna-page.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { ok, section, report } = require('../.claude/skills/tmax-jsdom-test/harness');

const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const HTML = read('patna/index.html'), JS = read('patna/patna.js');
const NOW = Date.parse('2026-12-23T22:30:00Z');
const CAR = { id: 1, plate: 'CB0001AA', make: 'Тест', user_email: 'own@t.bg', active: true, last_km: 1000, last_day: '2026-12-21' };
const CAR2 = { id: 2, plate: 'CB0002AA', make: null, user_email: 'own@t.bg', active: true, last_km: null, last_day: null };
const MONTH = () => ({ ok: true, submitted: false, submitted_at: null, total_km: 999999,
  warnings: [{ km: 62, from_day: '2026-11-28', to_day: '2026-12-02', start_km: 100, end_km: 162, text: '62 км без записан курс между 28.11 и 02.12' },
    { km: 5, from_day: '2026-12-02', to_day: '2026-12-03', start_km: 170, end_km: 175, text: '5 км без записан курс между 02.12 и 03.12' }],
  rows: [{ id: 11, day: '2026-12-02', start_km: 162, end_km: 170, km_driven: 8, route: 'А <b>Б</b>', note: null },
    { id: 12, day: '2026-12-03', start_km: 175, end_km: 200, km_driven: 25, route: null, note: 'бел"ежка' },
    { id: 13, day: '2026-12-04', start_km: 200, end_km: null, km_driven: null, route: null, note: null }] });

const tick = () => new Promise(r => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 12; i++) await tick(); };

/* api(body, n) → {status, d} | Promise; login(body) → d */
async function page(opt = {}) {
  const calls = [], logins = [];
  const api = opt.api || {};
  const dom = new JSDOM(HTML.replace(/<script src="patna\.js"><\/script>/, ''), {
    url: 'https://x.test/Tmax-store-portal/patna/', runScripts: 'dangerously', pretendToBeVisual: true,
    beforeParse(w) {
      const R = w.Date;
      w.Date = class extends R { constructor(...a) { if (a.length) super(...a); else super(w.__now); } static now() { return w.__now; } };
      w.__now = NOW;
      w.confirm = () => { throw new Error('confirm() не се ползва'); };
      w.fetch = (url, o) => {
        const b = JSON.parse(o.body), fn = url.split('/').pop();
        const res = (status, d) => ({ status, ok: status === 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(d))) });
        if (fn === 'auth-login') {
          logins.push(b);
          return Promise.resolve(b.password === 'лоша' ? res(401, { ok: false, message: 'Грешна парола.', reason: 'wrong_password' })
            : res(200, { ok: true, user: { email: b.email }, session: 'tok-' + b.email + '-' + logins.length }));
        }
        calls.push(b);
        const h = api[b.action];
        const r = h ? h(b, calls.filter(c => c.action === b.action).length) : null;
        return Promise.resolve(r).then(x => {
          if (x === 'net') throw new TypeError('Failed to fetch');
          if (x) return res(x.status || 200, x.d || x);
          if (b.action === 'my') return res(200, { ok: true, vehicles: opt.cars || [CAR] });
          if (b.action === 'list') return res(200, MONTH());
          return res(200, { ok: true });
        });
      };
      if (opt.session) w.sessionStorage.setItem('patna_session', JSON.stringify({ token: 'old', email: 'own@t.bg' }));
      if (opt.local) Object.keys(opt.local).forEach(k => w.localStorage.setItem(k, opt.local[k]));
    }
  });
  const w = dom.window;
  const s = w.document.createElement('script'); s.textContent = JS; w.document.body.appendChild(s);
  const el = id => w.document.getElementById(id);
  const P = {
    w, el, calls, logins,
    n: a => calls.filter(c => c.action === a).length,
    last: a => calls.filter(c => c.action === a).pop(),
    vis: id => !!el(id) && !el(id).closest('[hidden]'),
    txt: id => el(id) ? el(id).textContent : '',
    set(id, v) { el(id).value = v; el(id).dispatchEvent(new w.Event('input', { bubbles: true })); el(id).dispatchEvent(new w.Event('change', { bubbles: true })); },
    btns: (root, t) => [...(root || w.document).querySelectorAll('button')].filter(b => !t || b.textContent.trim() === t),
    click(b) { if (!b) throw new Error('няма такъв бутон'); b.click(); },
    async login(email = 'own@t.bg', pass = 'тайна-парола') { P.set('pk-email', email); P.set('pk-pass', pass); P.click(el('pk-login-btn')); await settle(); },
    async month() { P.click(el('pk-tab-month')); await settle(); },
    async save(km) { P.set('pk-km', km); P.click(el('pk-save')); await settle(); }
  };
  await settle();
  return P;
}
const dump = st => { const o = {}; for (let i = 0; i < st.length; i++) o[st.key(i)] = st.getItem(st.key(i)); return JSON.stringify(o); };

(async () => {
  section('1. Файловете');
  const M = JSON.parse(read('patna/manifest.webmanifest'));
  ok('manifest: име, кратко име, start_url и scope в папката, standalone', M.name === 'Пътна книжка — ТеМАХ' && M.short_name === 'Пътна книжка' &&
    M.id === '/Tmax-store-portal/patna/' && M.start_url === './' && M.scope === './' && M.display === 'standalone');
  [192, 512].forEach(n => {
    const b = fs.readFileSync(path.join(ROOT, 'patna/icon-' + n + '.png'));
    ok('icon-' + n + ': PNG с точния размер, различна от портала', b.toString('latin1', 1, 4) === 'PNG' && b.readUInt32BE(16) === n && b.readUInt32BE(20) === n &&
      !b.equals(fs.readFileSync(path.join(ROOT, 'icon-' + n + '.png'))));
  });
  ok('страницата сочи своите manifest и икона; един скрипт — patna.js', /href="manifest\.webmanifest"/.test(HTML) && !/\.\.\//.test(HTML) &&
    JSON.stringify(HTML.match(/<script[^>]*>/g)) === '["<script src=\\"patna.js\\">"]');
  ok('без service worker и без пряко четене на таблици', !/serviceWorker|sw\.js|OneSignal/i.test(HTML + JS) && !/rest\/v1|patna_(vehicles|entries|months|viewers)/.test(JS));
  const sh = read('shared.js');
  ok('адресът и публичният ключ са като в shared.js',
    /SB_KEY='([^']+)'/.exec(sh)[1] === /PATNA_KEY='([^']+)'/.exec(JS)[1] && /SB_URL='([^']+)'/.exec(sh)[1] === /PATNA_URL='([^']+)'/.exec(JS)[1]);
  ok('ES5: без let / const / стрелки / шаблони', !/^\s*(let|const) |=>|`/m.test(JS.replace(/\/\*[\s\S]*?\*\//g, '')));

  section('2. Вход и изход');
  let p = await page();
  ok('без пропуск — само формата за вход, без заявка', p.vis('pk-login') && !p.vis('pk-app') && p.calls.length === 0);
  await p.login('own@t.bg', 'лоша');
  ok('грешна парола → текстът на сървъра; полето е изчистено', p.txt('pk-login-err') === 'Грешна парола.' && p.vis('pk-login-err') && p.el('pk-pass').value === '' && p.vis('pk-login'));
  await p.login(' Own@T.bg ');
  ok('вход → приложението', !p.vis('pk-login') && p.vis('pk-day') && p.logins[1].email === 'own@t.bg');
  ok('пропускът е в sessionStorage и отива в заявката', (JSON.parse(p.w.sessionStorage.getItem('patna_session')) || {}).token === 'tok-own@t.bg-2' && p.last('my').session === 'tok-own@t.bg-2');
  ok('в localStorage няма пропуск, имейл и парола', !/tok-|own@|тайна/.test(dump(p.w.localStorage)), dump(p.w.localStorage));
  ok('паролата не остава никъде', !/тайна/.test(dump(p.w.sessionStorage)) && p.el('pk-pass').value === '');
  await p.save('1100');
  ok('и след запис localStorage е без пропуск', !/tok-|own@/.test(dump(p.w.localStorage)));
  p.click(p.btns(null, 'Изход')[0]); await settle();
  ok('„Изход“ → формата за вход, пропускът го няма', p.vis('pk-login') && !p.vis('pk-app') && p.w.sessionStorage.getItem('patna_session') === null && p.txt('pk-main') === '');
  p = await page({ session: true });
  ok('пропуск в същата сесия → без нов вход', !p.vis('pk-login') && p.last('my').session === 'old');

  section('3. „Днес“');
  ok('една кола е избрана сама; последен км и дата', p.txt('pk-car-one').includes('CB0001AA') && !p.el('pk-car') && p.txt('pk-last') === 'Последно записан: 1000 км на 21.12.2026');
  ok('датата е днес по София, не по UTC', p.el('pk-date').value === '2026-12-24' && p.el('pk-date').max === '2026-12-24');
  ok('километражът е с цифрова клавиатура', p.el('pk-km').getAttribute('inputmode') === 'numeric');
  ok('градовете по подразбиране', p.w.document.querySelectorAll('#pk-cities option').length === 8);
  p.set('pk-from', 'Хасково'); p.set('pk-to', 'Трявна');
  ok('маршрут „От - До - От“', p.el('pk-route').value === 'Хасково - Трявна - Хасково');
  p.set('pk-route', 'Хасково - Троян'); p.set('pk-to', 'Нов Град');
  ok('ръчно писаният маршрут не се презаписва', p.el('pk-route').value === 'Хасково - Троян');
  await p.save('');
  ok('празен километраж → грешка, без заявка', p.el('pk-day-msg').className === 'pk-err' && p.n('save_day') === 0);
  p.set('pk-date', '2026-12-25'); await p.save('1100');
  ok('бъдеща дата → отказ, без заявка', /бъдещ ден/.test(p.txt('pk-day-msg')) && p.el('pk-day-msg').className === 'pk-err' && p.n('save_day') === 0);

  let rel; const gate = new Promise(r => { rel = r; });
  p = await page({ session: true, api: { save_day: () => gate } });
  p.set('pk-from', 'Хасково'); p.set('pk-to', 'Нов Град'); p.set('pk-km', '1 100');
  p.click(p.el('pk-save')); p.el('pk-save').disabled = false; p.click(p.el('pk-save')); await settle();
  ok('двойно натискане → едно извикване', p.n('save_day') === 1, String(p.n('save_day')));
  ok('докато чака — няма „Записано“', !/Записано/.test(p.txt('pk-day-msg')));
  const sent = p.last('save_day');
  ok('точните данни', sent.vehicle_id === 1 && sent.day === '2026-12-24' && sent.start_km === 1100 && sent.route === 'Хасково - Нов Град - Хасково');
  rel({ ok: true, entry: { id: 5 }, closed_day: '2026-12-21', closed_km: 100 }); await settle();
  ok('успех: „Записано“ + затвореният ден с км', p.el('pk-day-msg').className === 'pk-ok' && /Записано/.test(p.txt('pk-day-msg')) && p.txt('pk-day-msg').includes('Затворен е 21.12: 100 км'), p.txt('pk-day-msg'));
  ok('полето за км е празно, последният км е новият', p.el('pk-km').value === '' && p.txt('pk-last').includes('1100 км на 24.12.2026'));
  ok('новият град и маршрутът са запомнени', /Нов Град/.test(p.w.localStorage.getItem('patna_cities')) && /Нов Град/.test(p.w.localStorage.getItem('patna_last_route')));
  p = await page({ session: true, local: { patna_last_route: '{"from":"А\\"","to":"Б","route":"А - Б"}', patna_cities: 'счупено' } });
  ok('последният маршрут се попълва; счупен списък → градовете по подразбиране', p.el('pk-from').value === 'А"' && p.el('pk-route').value === 'А - Б' && p.w.document.querySelectorAll('#pk-cities option').length === 8);
  p.w.__now = NOW + 864e5; p.w.document.dispatchEvent(new p.w.Event('visibilitychange'));
  ok('отворена през нощта → новият ден', p.el('pk-date').value === '2026-12-25');

  p = await page({ session: true, api: { save_day: (b, n) => n === 1 ? { status: 400, d: { ok: false, error: 'Началният км е <b>малък</b>.' } } : 'net' } });
  await p.save('900');
  ok('отказ → червено, с текста, без „Записано“; въведеното остава', p.el('pk-day-msg').className === 'pk-err' && p.txt('pk-day-msg') === 'Началният км е <b>малък</b>.' &&
    !/Записано/.test(p.txt('pk-main')) && p.el('pk-km').value === '900' && !p.el('pk-save').disabled);
  await p.save('900');
  ok('без връзка → червено, без „Записано“', p.el('pk-day-msg').className === 'pk-err' && /Няма връзка/.test(p.txt('pk-day-msg')) && !/Записано/.test(p.txt('pk-main')));

  p = await page({ session: true, cars: [] });
  ok('без кола → ясен текст, без форма', p.txt('pk-main') === 'Нямате кола в Пътна книжка — пишете на администратора.' && !p.el('pk-km'));
  p = await page({ session: true, cars: [CAR, CAR2] });
  await p.save('50');
  ok('две коли, без избор → „Избери кола“, без заявка', p.txt('pk-day-msg') === 'Избери кола.' && p.n('save_day') === 0);
  p.set('pk-car', '2'); await p.save('50');
  ok('записва се за избраната кола', p.last('save_day').vehicle_id === 2);
  p = await page({ session: true, api: { my: (b, n) => n === 1 ? { status: 500, d: { ok: false, error: 'Вътрешна грешка — опитай пак.' } } : null } });
  ok('провал при зареждане → грешка и „Опитай пак“', /Вътрешна грешка/.test(p.txt('pk-main')));
  p.click(p.btns(p.el('pk-main'), 'Опитай пак')[0]); await settle();
  ok('„Опитай пак“ зарежда', p.vis('pk-day'));

  section('4. Изтекъл пропуск');
  const E401 = { status: 401, d: { ok: false, reason: 'session_expired', error: 'Сесията изтече.' } };
  const exp = { save_day: b => b.session === 'old' ? E401 : { ok: true, entry: { id: 5 }, closed_day: null, closed_km: null } };
  p = await page({ session: true, api: exp });
  p.set('pk-from', 'Хасково'); p.set('pk-to', 'Троян'); p.set('pk-date', '2026-12-22'); await p.save('1234');
  ok('401 → формата за вход; старият пропуск е махнат', p.vis('pk-login') && /изтече/.test(p.txt('pk-login-note')) && p.w.sessionStorage.getItem('patna_session') === null);
  ok('въведеното остава', p.el('pk-km').value === '1234' && p.el('pk-date').value === '2026-12-22' && p.el('pk-to').value === 'Троян');
  ok('още няма „Записано“', !/Записано/.test(p.txt('pk-main')));
  await p.login('own@t.bg', 'лоша');
  ok('грешна парола → още сме на входа, без повторение', p.vis('pk-login') && p.n('save_day') === 1 && p.el('pk-km').value === '1234');
  await p.login();
  ok('след входа заявката се повтаря веднъж, със същите данни и новия пропуск', p.n('save_day') === 2 && p.last('save_day').start_km === 1234 && p.last('save_day').day === '2026-12-22' && /^tok-/.test(p.last('save_day').session));
  ok('и чак тогава „Записано“', !p.vis('pk-login') && /Записано/.test(p.txt('pk-day-msg')));
  p = await page({ session: true, api: exp });
  await p.save('1234'); await p.login('drug@t.bg');
  ok('влезе друг човек → нищо не се повтаря, формата е празна', p.n('save_day') === 1 && p.el('pk-km').value === '' && p.last('my').session.includes('drug@') && !/Записано/.test(p.txt('pk-main')));
  let relM; const gateM = new Promise(r => { relM = r; });
  p = await page({ session: true, api: { list: (b, n) => n === 1 ? gateM : null } });
  p.click(p.el('pk-tab-month')); await settle();
  p.click(p.btns(null, 'Изход')[0]); await p.login('drug@t.bg');
  relM(MONTH()); await settle();
  ok('закъснял отговор след изход не се рисува при следващия', !/62 км/.test(p.txt('pk-main')));

  let relD; const gateD = new Promise(r => { relD = r; });
  p = await page({ session: true, api: { save_day: () => gateD } });
  await p.save('1234');
  p.click(p.btns(null, 'Изход')[0]); await p.login('drug@t.bg');
  relD({ ok: true, entry: { id: 5 }, closed_day: null }); await settle();
  ok('запис, тръгнал преди изход, не се показва при следващия и не му пипа формата', !/Записано/.test(p.txt('pk-main')) && p.txt('pk-last').includes('1000 км') && !p.el('pk-save').disabled);

  section('5. „Месец“');
  p = await page({ session: true });
  await p.month();
  const body = () => p.el('pk-month-body');
  ok('текущият месец по подразбиране', p.last('list').month === '2026-12' && p.last('list').vehicle_id === 1 && p.el('pk-msel').value === '2026-12');
  const heads = [...body().querySelectorAll('th')].map(x => x.textContent).filter(Boolean).join('|');
  ok('колоните', heads === 'Дата|Нач. км|Кр. км|Изминати|Маршрут|Бележка', heads);
  ok('ОБЩО = сумата на редовете, не числото от сървъра', p.txt('pk-total') === '33 км', p.txt('pk-total'));
  ok('ОБЩО е извън редовете с данни', body().querySelectorAll('tbody tr').length === 3 && !!body().querySelector('tfoot #pk-total'));
  ok('текстът от базата е екраниран', !body().querySelector('b') && body().textContent.includes('А <b>Б</b>'));
  ok('отворен ден → тирета', [...body().querySelectorAll('tbody tr')[2].querySelectorAll('td.n')].map(x => x.textContent).join() === '200,—,—');
  ok('дупките са над таблицата', body().innerHTML.indexOf('62 км') < body().innerHTML.indexOf('<table') && body().querySelectorAll('.pk-gap').length === 2);
  ok('дупка без свободен ден — текст вместо бутон', p.btns(body(), 'Попълни').length === 1 && /Няма свободен ден/.test(body().querySelectorAll('.pk-gap')[1].textContent));

  p.click(p.btns(body(), 'Попълни')[0]);
  ok('„Попълни“: км са заключени', p.el('pk-f-start').value === '100' && p.el('pk-f-end').value === '162' && p.el('pk-f-start').readOnly && p.el('pk-f-end').readOnly);
  ok('дните са само между двата записа', [...p.el('pk-f-day').options].map(o => o.value).join() === '2026-11-29,2026-11-30,2026-12-01');
  p.el('pk-f-start').value = '1'; p.set('pk-f-day', '2026-12-01'); p.set('pk-f-route', 'Трявна');
  p.click(p.el('pk-m-ok')); p.w.eval('patnaModalSend()'); await settle();
  const f = p.last('fill_gap');
  ok('едно fill_gap с точните км', p.n('fill_gap') === 1 && f.start_km === 100 && f.end_km === 162 && f.day === '2026-12-01' && f.route === 'Трявна' && f.vehicle_id === 1);
  ok('без други записи; после месецът се презарежда', p.n('save_day') + p.n('edit_day') === 0 && p.n('list') === 2 && !p.vis('pk-modal') && /Записано/.test(p.txt('pk-month-msg')));

  p.click(p.btns(body(), 'Редактирай')[1]);
  ok('редакция: полетата носят записа', p.el('pk-e-start').value === '175' && p.el('pk-e-end').value === '200' && p.el('pk-e-route').value === '' && p.el('pk-e-note').value === 'бел"ежка');
  p.set('pk-e-end', 'абв'); p.click(p.el('pk-m-ok')); await settle();
  ok('невалиден км → грешка, без заявка', p.n('edit_day') === 0 && p.vis('pk-m-err'));
  p.set('pk-e-end', ''); p.set('pk-e-route', 'Раднево'); p.click(p.el('pk-m-ok')); await settle();
  const e = p.last('edit_day');
  ok('edit_day с точните полета; празен краен км → null', e.id === 12 && e.start_km === 175 && e.end_km === null && e.route === 'Раднево' && e.note === 'бел"ежка');

  p.click(p.btns(body(), 'Изтрий')[0]);
  ok('изтриване: първо пита', p.n('delete_day') === 0 && /02\.12\.2026/.test(p.txt('pk-modal')));
  p.click(p.el('pk-m-cancel'));
  ok('„Отказ“ → нищо', p.n('delete_day') === 0 && !p.vis('pk-modal'));
  p.click(p.btns(body(), 'Изтрий')[0]); p.click(p.el('pk-m-ok')); await settle();
  ok('след потвърждение — delete_day', p.n('delete_day') === 1 && p.last('delete_day').id === 11);

  p = await page({ session: true, api: { submit_month: () => ({ status: 409, d: { ok: false, error: 'Попълни крайния км за 04.12' } }), edit_day: b => b.session === 'old' ? E401 : null } });
  await p.month();
  p.click(p.btns(p.el('pk-month-body'), 'Подай месеца')[0]);
  ok('подаване: предупреждава', p.n('submit_month') === 0 && /След подаването не можеш да променяш месеца/.test(p.txt('pk-modal')));
  p.click(p.el('pk-m-ok')); await settle();
  ok('отказ → текстът се вижда, без „подаден“', p.vis('pk-m-err') && p.txt('pk-m-err') === 'Попълни крайния км за 04.12' && !/е подаден/.test(p.txt('pk-main')) && p.last('submit_month').month === '2026-12');
  p.click(p.el('pk-m-cancel'));
  p.click(p.btns(p.el('pk-month-body'), 'Редактирай')[0]); p.set('pk-e-route', 'Ново'); p.click(p.el('pk-m-ok')); await settle();
  ok('401 в редакцията → вход, модалът остава', p.vis('pk-login') && p.el('pk-e-route').value === 'Ново');
  await p.login();
  ok('и се записва след входа', p.n('edit_day') === 2 && p.last('edit_day').route === 'Ново' && !p.vis('pk-modal'));

  p = await page({ session: true, api: { list: b => b.month === '2026-11' ? Object.assign(MONTH(), { submitted: true, submitted_at: '2026-12-01T22:30:00Z' }) : null } });
  await p.month();
  ok('неподаден: има бутони (контролата)', p.btns(p.el('pk-month-body')).length === 8, String(p.btns(p.el('pk-month-body')).length));
  p.set('pk-msel', '2026-11'); await settle();
  ok('подаден месец → нито един <button>', p.last('list').month === '2026-11' && p.btns(p.el('pk-month-body')).length === 0, p.btns(p.el('pk-month-body')).map(b => b.textContent).join());
  ok('„Подаден на“ — датата по София; редовете и дупките се виждат', p.txt('pk-submitted') === 'Подаден на 02.12.2026' && p.el('pk-month-body').querySelectorAll('tbody tr').length === 3 && p.el('pk-month-body').querySelectorAll('.pk-gap').length === 2);

  const OLD = { id: 3, plate: 'CB0003AA', make: null, user_email: 'own@t.bg', active: false, last_km: 900, last_day: '2026-10-01' };
  p = await page({ session: true, cars: [CAR, OLD] });
  ok('„Днес“: само активната кола, избрана сама', p.txt('pk-car-one').includes('CB0001AA') && !p.txt('pk-main').includes('CB0003AA'));
  p.set('pk-km', '1500');
  await p.month();
  ok('„Месец“: и неактивната, с надпис; избрана остава активната', [...p.el('pk-car').options].map(o => o.textContent).join('|') === '— избери кола —|CB0001AA · Тест|CB0003AA — неактивна' &&
    p.el('pk-car').value === '1' && p.last('list').vehicle_id === 1 && p.btns(p.el('pk-month-body')).length === 8);
  p.set('pk-car', '3'); await settle();
  ok('неактивна кола → данните се виждат, нито един <button>', p.last('list').vehicle_id === 3 && p.btns(p.el('pk-month-body')).length === 0 && p.vis('pk-idle') &&
    p.el('pk-month-body').querySelectorAll('tbody tr').length === 3, p.btns(p.el('pk-month-body')).map(b => b.textContent).join());
  p.click(p.el('pk-tab-day'));
  ok('обратно в „Днес“ → активната кола, въведеното е там', p.txt('pk-car-one').includes('CB0001AA') && p.el('pk-km').value === '1500' && p.txt('pk-last').includes('1000 км'));
  p.click(p.el('pk-save')); await settle();
  ok('записът е за активната', p.last('save_day').vehicle_id === 1);
  p = await page({ session: true, cars: [OLD] });
  ok('само неактивна кола → в „Днес“ текстът без форма', p.vis('pk-nocar') && !p.el('pk-km') && !p.vis('pk-carbox'));
  await p.month();
  ok('а месецът ѝ се чете', p.vis('pk-carbox') && p.last('list').vehicle_id === 3 && p.btns(p.el('pk-month-body')).length === 0);

  let relS; const slow = new Promise(r => { relS = r; });
  p = await page({ session: true, api: { list: b => b.month === '2026-12' ? slow : Object.assign(MONTH(), { rows: [], warnings: [] }) } });
  p.click(p.el('pk-tab-month')); await settle();
  p.set('pk-msel', '2026-10'); await settle();
  relS(MONTH()); await settle();
  ok('бавен отговор за друг месец не го презаписва; празен месец', /Няма записи за октомври 2026/.test(p.txt('pk-month-body')) && !p.el('pk-total'));
  p = await page({ session: true, api: { list: () => 'net' } });
  await p.month();
  ok('провал на месеца → грешка, не „няма записи“', /Няма връзка/.test(p.txt('pk-month-body')) && !/Няма записи/.test(p.txt('pk-month-body')));

  report();
})().catch(e => { console.error(e); process.exit(1); });
