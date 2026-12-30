/* ИЗВЕСТИЕ, КОЕТО НЕ Е ТРЪГНАЛО (30.12.2026, сесия povikvasht-stapka-2).

   Изтекъл пропуск → „Сесията изтече“. „Отказ“ губеше известието тихо. Сега:
     1. „Отказ“ → червена лента „Известието НЕ е изпратено — влез отново“ с
        „Изпрати пак“, която не изчезва сама; без втора заявка.
     2. „Изпрати пак“ → вход → същото тяло с новия пропуск; лентата се маха.
     3. Пак „Отказ“ → лентата остава; мрежов срив при повторението — също.
     4. Няколко известия наведнъж → един модал, една лента, всички тръгват.
     5. Лентата спира самопрезареждането. Изход и вход със същия акаунт — остава
        и праща; влезе ли друг — маха се, нищо не тръгва с неговия пропуск.
     6. Местата със свое „Прати пак“ (edgeOwnRetry) — без лентата.
     7. Всички извиквания към resend-email / portal-push са в едно място.

   МУТАЦИИ (30.12.2026, чистият код — зелен; всяка сваля теста): без лентата;
   бутонът не праща; лентата изчезва сама; повторение със стария пропуск; без
   edgeOwnRetry; лентата остава и за друг човек; изходът я чисти; успехът от бутона не маха от опашката; portalHasUnsaved не гледа опашката.

   Пускане:  node tests/notify-lost-retry.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, section, report, ticks } = H;
const ROOT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..');

function portal() {
  const h = boot({ modules: ['email.js', 'push.js', 'pallets.js'], user: { id: 'u-1', email: 'ivan@x.bg', display_name: 'Иван', role: 'admin', store_name: 'Централен офис' },
    data: { users: [{ email: 'troyan@x.bg', store_name: 'Троян', active: true }] } });
  const w = h.w, edge = [], st = { down: false, loginAs: 'ivan@x.bg', token: 'нов', valid: 'нов' };
  w.eval("currentSession='стар';");
  const orig = w.fetch;
  w.fetch = function (url, init) {
    const u = String(url), rep = (s, d) => Promise.resolve({ ok: s < 400, status: s, json: () => Promise.resolve(d), text: () => Promise.resolve(JSON.stringify(d)) });
    if (u.indexOf('/functions/v1/auth-login') >= 0) return rep(200, { ok: true, session: st.token, user: { email: st.loginAs } });
    const m = u.match(/functions\/v1\/(resend-email|portal-push)$/);
    if (m) {
      const b = JSON.parse(init.body); edge.push({ fn: m[1], b });
      if (b.session !== st.valid) return rep(401, { ok: false, reason: 'session_expired', message: 'Сесията е изтекла.' });
      return st.down ? Promise.reject(new Error('няма мрежа')) : rep(200, { ok: true });
    }
    return orig.apply(this, arguments);
  };
  const $ = id => w.document.getElementById(id);
  return { w, edge, st, $,
    bar: () => ($('edge-notify-lost') || {}).textContent || '',
    cancel: async () => { realClick(w, $('kasa-reauth-cancel')); await ticks(6); },
    login: async () => { $('kasa-reauth-pass').value = 'парола'; realClick(w, $('kasa-reauth-ok')); await ticks(12); },
    retry: async () => { realClick(w, $('edge-notify-retry')); await ticks(6); } };
}
const noSess = e => { const b = Object.assign({}, e.b); delete b.session; return e.fn + JSON.stringify(b); };
const SEND = { osSend: w => w.pushToStores(['Троян'], 'Т', 'М'), sendEmail: w => w.sendEmail('a@x.bg', 'Т', '<p>x</p>', { cc: ['c@x.bg'] }) };

(async function () {
  for (const k of Object.keys(SEND)) {
    section(k + ' — „Отказ“ и „Изпрати пак“');
    const P = portal(), p = SEND[k](P.w);
    await ticks(6);
    ok('преди отказа лента няма', !P.bar());
    await P.cancel();
    const res = await p, bar = P.$('edge-notify-lost');
    ok('„Отказ“ → червена лента с точния текст', P.bar().indexOf('Известието НЕ е изпратено — влез отново') === 0 && /#dc2626|220, 38, 38/.test(bar.style.cssText), P.bar());
    ok('бутонът е „Изпрати пак“', !!P.$('edge-notify-retry') && P.$('edge-notify-retry').textContent === 'Изпрати пак');
    ok('без втора заявка; извикващият вижда провал', P.edge.length === 1 && res.ok === false, P.edge.length);
    await new Promise(r => setTimeout(r, 2800));
    ok('лентата не изчезва сама (обикновеният toast — след 2,5 сек)', !!P.bar());
    ok('чакащо известие = незаписана работа', P.w.portalHasUnsaved() === true);

    await P.retry();
    ok('„Изпрати пак“ → иска вход', !!P.$('kasa-reauth'));
    await P.login();
    const last = P.edge[P.edge.length - 1];
    ok('след входа тръгва с новия пропуск', last.b.session === 'нов' && P.edge.filter(e => e.b.session === 'нов').length === 1, JSON.stringify(P.edge.map(e => e.b.session)));
    ok('същото известие, до същите получатели', noSess(last) === noSess(P.edge[0]));
    ok('лентата я няма, има потвърждение', !P.bar() && /Известието е изпратено/.test(P.$('toast').textContent) && P.w.portalHasUnsaved() === false);
  }

  section('Повторен отказ, мрежа, затваряне');
  {
    const P = portal(); SEND.osSend(P.w); await ticks(6); await P.cancel();
    await P.retry(); await P.cancel();
    ok('пак „Отказ“ → лентата остава с бутон', /влез отново/.test(P.bar()) && !!P.$('edge-notify-retry') && !P.$('edge-notify-retry').disabled);
    P.st.down = true;
    await P.retry(); await P.login();
    ok('няма мрежа → лентата остава и казва причината', /НЕ е изпратено — Network error/.test(P.bar()) && !!P.$('edge-notify-retry'), P.bar());
    P.st.down = false;
    await P.retry(); await ticks(6);
    ok('с валиден пропуск „Изпрати пак“ не иска вход', !P.$('kasa-reauth') && !P.bar());
    SEND.osSend(P.w); await ticks(6);
    ok('валиден пропуск → без лента', !P.bar());
  }
  {
    const P = portal(); SEND.osSend(P.w); await ticks(6); await P.cancel();
    realClick(P.w, P.$('edge-notify-close'));
    ok('✕ маха лентата и опашката', !P.bar() && P.w.portalHasUnsaved() === false);
  }

  section('Същото известие от обикновения бутон → не тръгва втори път');
  for (const k of Object.keys(SEND)) {
    const P = portal(); SEND[k](P.w); await ticks(6); await P.cancel();
    SEND[k](P.w); await ticks(6); await P.cancel();
    ok(k + ': два отказа за същото → едно в опашката', P.w.eval('edgeNotifyLost.length') === 1);
    P.w.pushToStores(['Ловеч'], 'Друго', 'М'); await ticks(6); await P.cancel();
    SEND[k](P.w); await ticks(6); await P.login();
    ok(k + ': тръгна от бутона → отпада, другото остава', P.w.eval('edgeNotifyLost.length') === 1 && !!P.bar());
    await P.retry(); await ticks(6);
    const sent = P.edge.filter(e => e.b.session === 'нов').map(noSess);
    ok(k + ': всяко е пратено точно веднъж', sent.length === 2 && sent[0] !== sent[1] && !P.bar(), sent.length);
  }

  section('Няколко известия наведнъж');
  {
    const P = portal();
    P.w.pushToRole('admin', 'Т', 'М'); P.w.pushToRole('accounting', 'Т', 'М'); SEND.sendEmail(P.w);
    await ticks(6); await P.cancel();
    ok('една лента', P.w.document.querySelectorAll('#edge-notify-lost').length === 1 && P.edge.length === 3);
    await P.retry(); await P.login();
    const sent = P.edge.filter(e => e.b.session === 'нов').map(noSess).sort();
    ok('и трите тръгват, по веднъж', JSON.stringify(sent) === JSON.stringify(P.edge.slice(0, 3).map(noSess).sort()) && !P.bar(), sent.length);
  }

  section('Изход и друг потребител');
  {
    const P = portal(); SEND.osSend(P.w); await ticks(6); await P.cancel();
    P.w.doLogout();
    await P.retry();
    ok('след изход лентата остава; без вход бутонът не праща', !!P.bar() && P.edge.length === 1 && /Първо влез/.test(P.$('toast').textContent));
    const enter = async em => { P.st.loginAs = em; P.$('l-email').value = em; P.$('l-pass').value = 'парола'; P.w.doLogin(); await ticks(12); };
    await enter('ivan@x.bg');
    ok('същият човек влиза → лентата е там', !!P.$('edge-notify-retry'));
    await P.retry(); await ticks(6);
    ok('„Изпрати пак“ тръгва с новия пропуск, без втори модал', P.edge.length === 2 && P.edge[1].b.session === 'нов' && !P.bar() && !P.$('kasa-reauth'), P.edge.length);
    P.w.eval("currentSession='стар';"); SEND.osSend(P.w); await ticks(6); await P.cancel();
    const n = P.edge.length; P.w.doLogout(); await enter('drug@x.bg');
    ok('влиза друг → лентата и опашката ги няма, нищо не тръгва', !P.bar() && P.w.eval('edgeNotifyLost.length') === 0 && P.edge.length === n);
    const Q = portal(); Q.st.loginAs = 'drug@x.bg';
    SEND.osSend(Q.w); await ticks(6); await Q.login();
    ok('вход с друг потребител в модала → съобщението е на екрана, нищо не тръгва', /НЕ е изпратено/.test(Q.bar()) && Q.edge.length === 1, Q.bar());
  }

  section('Свое „Прати пак“ → без общата лента');
  {
    const P = portal(), pick = { id: 'p1', pickup_date: '2026-12-30', destination: 'Склад', _lines: [{ store_name: 'Троян' }] };
    P.w.ppkNotify(pick, 'create'); await ticks(12);
    ok('палети: иска вход', !!P.$('kasa-reauth'));
    await P.cancel(); await ticks(12);
    ok('палети: свой маркер, без лента', !!pick.notify_error && !P.bar(), JSON.stringify(pick));
    ok('отметката не остава за следващите', P.w.eval('edgeNotifyOwn') === false);
    let threw = false; try { P.w.edgeOwnRetry(() => { throw new Error('x'); }); } catch (e) { threw = true; }
    ok('и при грешка', threw && P.w.eval('edgeNotifyOwn') === false);
  }
  const src = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const body = (f, n) => { const s = src(f), i = s.indexOf('function ' + n + '('); return s.slice(i, s.indexOf('\n}', i)); };
  for (const [f, n] of [['pallets.js', 'ppkNotify'], ['picking.js', 'pkNotifyShipment'], ['stock-differences.js', 'sdNoteNotify'], ['stock-differences.js', 'sendDiffEmail'], ['checklist.js', 'submitChecklistSend']])
    ok(n + ' (' + f + ') праща през edgeOwnRetry', /edgeOwnRetry\(/.test(body(f, n)));

  section('Едно място за всички извиквания');
  const files = src('index.html').match(/src="([\w-]+\.js)/g).map(x => x.slice(5));
  const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '');
  const hits = re => files.filter(f => re.test(strip(src(f)))).join();
  ok('прочетени са файловете от index.html', files.length >= 34, files.length);
  ok('portal-push — само push.js', hits(/portal-push/) === 'push.js', hits(/portal-push/));
  ok('resend-email — само email.js и неползваната SB_NOTIFY_URL', hits(/resend-email/) === 'email.js,push.js' || hits(/resend-email/) === 'push.js,email.js', hits(/resend-email/));
  ok('SB_NOTIFY_URL не се вика', files.reduce((n, f) => n + (strip(src(f)).match(/SB_NOTIFY_URL/g) || []).length, 0) === 1);
  ok('няма пряк път до OneSignal', hits(/onesignal\.com\/(api|notifications)|api\.onesignal/) === '');
  ok('sendEmail и osSend минават през edgeNotify', /return edgeNotify\(/.test(body('email.js', 'sendEmail')) && /return edgeNotify\(/.test(body('push.js', 'osSend')));

  report();
})().catch(e => { console.error(e); process.exit(1); });
