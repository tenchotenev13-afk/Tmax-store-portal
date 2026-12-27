/* portal-version-refresh.test.js — вход, който оцелява при презареждане на таба
   (sessionStorage + admin-users „session_check“), проверка за нова версия на
   портала (app_settings.portal_version → reload / лента при незаписана работа)
   и бутонът „🔄 Обнови всички“ в Администрация (08.12.2026).

   node tests/portal-version-refresh.test.js .                                */
'use strict';

const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, section, report, ticks } = H;
/* guard() на harness-а е синхронен — async блок би "минал", преди да е проверил
   каквото и да е. Тук блокът се ИЗЧАКВА и хвърленото е провал. */
async function guard(name, fn) {
  try { await fn(); ok(name + ' — без грешка', true); }
  catch (e) { ok(name + ' — без грешка', false, e && e.stack); }
}

const SS_KEY = 'tmax_portal_session';
const STORE_USER = { id: 'u-store-1', email: 'radnevo@temax.bg', display_name: 'Раднево', role: 'manager', store_name: 'Раднево', assigned_stores: null, active: true };
const ADMIN_USER = { id: 'u-adm-1', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис', assigned_stores: null, active: true };
const ACC_USER = { id: 'u-acc-1', email: 'acc@temax.bg', display_name: 'Счет.', role: 'accounting', store_name: 'Централен офис', assigned_stores: null, active: true };

function b64url(s) { return Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function token(u, expInSec) {
  const now = Math.floor(Date.now() / 1000);
  return b64url(JSON.stringify({ uid: u.id, role: u.role, email: u.email, iat: now - 60, exp: now + expInSec })) + '.подпис';
}

/* Среда: истинският index.html + shared.js (+ admin.js), fetch — собствен
   маршрутизатор, за да се вижда всяко тяло към admin-users / auth-login /
   audit_log. opts.check(body) → {status, body} за session_check. */
function env(o) {
  o = o || {};
  const h = boot({ modules: o.modules || ['admin.js'] });
  const w = h.w;
  w.portalInitDone = false; /* harness-ът го спира (виж там) — тук initApp се вика изрично */
  const st = { version: o.version === undefined ? 'v1' : o.version, adminUsers: [], authLogin: [], audit: [], versionGets: 0, reloads: 0 };
  const reply = (status, body) => Promise.resolve({
    ok: status < 400, status,
    json: () => body === null ? Promise.reject(new SyntaxError('Unexpected end of JSON input')) : Promise.resolve(body),
    text: () => Promise.resolve(body === null ? '' : JSON.stringify(body))
  });
  w.fetch = (url, init) => {
    url = String(url);
    const body = init && init.body ? JSON.parse(init.body) : null;
    if (/functions\/v1\/admin-users/.test(url)) {
      st.adminUsers.push(body);
      if (body.action === 'session_check') {
        if (o.checkNetFail) return Promise.reject(new TypeError('Failed to fetch'));
        const r = o.check ? o.check(body) : { status: 200, body: { ok: true, user: o.serverUser || STORE_USER, exp: 1 } };
        return reply(r.status, r.body);
      }
      if (body.action === 'portal_version_bump') {
        const r = o.bump ? o.bump(body) : { status: 200, body: { ok: true, value: '2026-12-08T10:00:00.000Z' } };
        if (r.status === 200) st.version = r.body.value;
        return reply(r.status, r.body);
      }
      return reply(200, { ok: true, count: 1 });
    }
    if (/functions\/v1\/auth-login/.test(url)) {
      st.authLogin.push(body);
      return reply(200, { ok: true, user: o.loginUser || STORE_USER, session: o.loginSession || token(o.loginUser || STORE_USER, 12 * 3600) });
    }
    if (/\/rest\/v1\/audit_log/.test(url)) { st.audit.push(body); return reply(201, null); }
    if (/\/rest\/v1\/app_settings\?key=eq\.portal_version/.test(url)) {
      st.versionGets++;
      return reply(200, st.version === null ? [] : [{ value: st.version }]);
    }
    if (/\/rest\/v1\//.test(url)) return reply(200, []);
    return reply(200, { ok: true });
  };
  w.portalReload = () => { st.reloads++; };
  w.alert = () => {};
  if (o.saved !== undefined) w.sessionStorage.setItem(SS_KEY, typeof o.saved === 'string' ? o.saved : JSON.stringify(o.saved));
  h.st = st;
  return h;
}
const appShown = d => d.getElementById('s-app').style.display === 'flex' && d.getElementById('s-login').style.display === 'none';
const loginShown = d => d.getElementById('s-login').style.display !== 'none' && d.getElementById('s-app').style.display !== 'flex';
const audits = (st, ev) => st.audit.filter(a => a && a.event === ev);
function fire(w, el, type) { el.dispatchEvent(new w.Event(type, { bubbles: true })); }

(async () => {
  section('1. Презареждане с валиден запазен пропуск → без екран за вход, без одит');
  await guard('restore-ok', async () => {
    const tok = token(STORE_USER, 3600);
    const h = env({ saved: { session: tok, user: STORE_USER }, serverUser: Object.assign({}, STORE_USER, { display_name: 'Раднево (ново име)' }), modules: ['admin.js', 'notifications.js'] });
    const { w, doc, st } = h;
    ok('преди initApp няма потребител', w.currentUser === null);
    w.initApp();
    await ticks(8);
    const chk = st.adminUsers.filter(b => b.action === 'session_check');
    ok('session_check към admin-users — веднъж, с запазения пропуск', chk.length === 1 && chk[0].session === tok, JSON.stringify(st.adminUsers));
    ok('влязъл: s-app видим, s-login скрит', appShown(doc));
    ok('currentSession = запазеният', w.currentSession === tok);
    ok('currentUser — от сървъра (свежото име)', w.currentUser && w.currentUser.display_name === 'Раднево (ново име)');
    ok('одит login_success НЕ е записан при възстановяване', audits(st, 'login_success').length === 0, JSON.stringify(st.audit));
    ok('auth-login не е викан', st.authLogin.length === 0);
    const saved = JSON.parse(w.sessionStorage.getItem(SS_KEY));
    ok('sessionStorage обновен с потребителя от сървъра', saved.session === tok && saved.user.display_name === 'Раднево (ново име)');
    ok('картата „при вход“ НЕ се показва при възстановяване (_notifShown)', w._notifShown === true);
    ok('localStorage не пази пропуска', !Object.keys(w.localStorage).some(k => String(w.localStorage.getItem(k)).indexOf(tok) >= 0));
    h.close();
  });

  section('2. Изтекъл (по exp) / невалиден (401) / боклук → вход + чист sessionStorage');
  await guard('restore-expired', async () => {
    const h = env({ saved: { session: token(STORE_USER, -10), user: STORE_USER } });
    h.w.initApp(); await ticks(8);
    ok('изтекъл по exp: сървърът НЕ е питан', h.st.adminUsers.length === 0);
    ok('изтекъл: екранът за вход', loginShown(h.doc) && h.w.currentUser === null);
    ok('изтекъл: sessionStorage изчистен', h.w.sessionStorage.getItem(SS_KEY) === null);
    h.close();
  });
  await guard('restore-401', async () => {
    const h = env({ saved: { session: token(STORE_USER, 3600), user: STORE_USER }, check: () => ({ status: 401, body: { ok: false, reason: 'session_expired' } }) });
    h.w.initApp(); await ticks(8);
    ok('401: сървърът е питан', h.st.adminUsers.length === 1);
    ok('401: екранът за вход, няма потребител/пропуск', loginShown(h.doc) && h.w.currentUser === null && h.w.currentSession === null);
    ok('401: sessionStorage изчистен', h.w.sessionStorage.getItem(SS_KEY) === null);
    ok('401: бутонът за вход е пак активен', h.doc.getElementById('l-btn').disabled === false);
    h.close();
  });
  await guard('restore-garbage', async () => {
    const h = env({ saved: '{не е json' });
    h.w.initApp(); await ticks(8);
    ok('боклук: без заявка, вход, изчистен', h.st.adminUsers.length === 0 && loginShown(h.doc) && h.w.sessionStorage.getItem(SS_KEY) === null);
    h.close();
  });
  await guard('restore-netfail', async () => {
    const h = env({ saved: { session: token(STORE_USER, 3600), user: STORE_USER }, checkNetFail: true });
    h.w.initApp(); await ticks(8);
    ok('мрежов срив: екранът за вход', loginShown(h.doc) && h.w.currentUser === null);
    ok('мрежов срив: записът остава за следващо презареждане', h.w.sessionStorage.getItem(SS_KEY) !== null);
    h.close();
  });

  section('3. Истински вход → записва пропуска (без парола) и версията в одита; изход чисти');
  await guard('login-logout', async () => {
    const h = env({ version: 'v-login', modules: ['admin.js', 'notifications.js'] });
    const { w, doc, st } = h;
    w.initApp(); await ticks(8);
    ok('версията е запомнена при зареждане', w.portalVersionLoaded === 'v-login');
    doc.getElementById('l-email').value = 'radnevo@temax.bg';
    doc.getElementById('l-pass').value = 'тайна-парола-123';
    realClick(w, doc.getElementById('l-btn'), 'Влез');
    await ticks(8);
    ok('истински вход: картата „при вход“ е разрешена (_notifShown false)', w._notifShown === false);
    ok('влязъл', appShown(doc) && w.currentUser && w.currentUser.email === 'radnevo@temax.bg');
    const raw = w.sessionStorage.getItem(SS_KEY) || '';
    ok('sessionStorage има пропуска', raw.indexOf(w.currentSession) >= 0 && !!w.currentSession);
    ok('паролата НЕ е в sessionStorage', raw.indexOf('тайна-парола-123') < 0);
    const ls = audits(st, 'login_success');
    ok('одит login_success — точно един, с portal_version', ls.length === 1 && ls[0].details && ls[0].details.portal_version === 'v-login', JSON.stringify(ls));
    w.doLogout();
    ok('doLogout чисти sessionStorage', w.sessionStorage.getItem(SS_KEY) === null);
    ok('doLogout: екранът за вход', loginShown(doc));
    h.close();
  });

  section('4. Повторен вход (kasaReauth) → новият пропуск се записва');
  await guard('reauth-saves', async () => {
    const oldTok = token(STORE_USER, 60), newTok = token(STORE_USER, 12 * 3600);
    const h = env({ loginSession: newTok });
    const { w, doc } = h;
    w.currentUser = Object.assign({}, STORE_USER); w.currentSession = oldTok; w.portalSessionSave();
    const p = w.kasaReauth();
    doc.getElementById('kasa-reauth-pass').value = 'x';
    w.kasaReauthSubmit();
    await p; await ticks(3);
    ok('currentSession е новият', w.currentSession === newTok);
    ok('sessionStorage е с новия', JSON.parse(w.sessionStorage.getItem(SS_KEY)).session === newTok);
    h.close();
  });

  section('5. Нова версия без незаписана работа → reload');
  await guard('version-reload', async () => {
    const h = env();
    const { w, st } = h;
    w.initApp(); await ticks(8);
    ok('заредена v1', w.portalVersionLoaded === 'v1');
    ok('същата версия → без reload', (await w.portalVersionCheck()) === 'same' && st.reloads === 0);
    st.version = 'v2';
    const r = await w.portalVersionCheck();
    ok('разлика → reload извикан', r === 'reload' && st.reloads === 1, r);
    ok('без лента', !h.doc.getElementById('portal-version-banner'));
    h.close();
  });
  await guard('version-empty', async () => {
    const h = env({ version: null });
    h.w.initApp(); await ticks(8);
    ok('без ред в app_settings → нищо не се прави', h.w.portalVersionLoaded === null && h.st.reloads === 0);
    h.st.version = 'v9';
    ok('първата стойност само се запомня', (await h.w.portalVersionCheck()) === 'init' && h.st.reloads === 0);
    h.close();
  });

  section('6. Нова версия с незаписана работа (модал с променено поле) → лента, без reload');
  await guard('version-dirty-modal', async () => {
    const h = env();
    const { w, doc, st } = h;
    w.initApp(); await ticks(8);
    const m = doc.querySelector('.modal-bg[id]');
    ok('в index.html има .modal-bg с id', !!m);
    m.classList.add('open');
    ok('отворен модал БЕЗ промяна → не е незаписана работа', w.portalHasUnsaved() === false);
    const inp = m.querySelector('input,select,textarea');
    ok('модалът има поле', !!inp);
    fire(w, inp, 'input');
    ok('input в модала → незаписана работа', w.portalHasUnsaved() === true);
    st.version = 'v2';
    const r = await w.portalVersionCheck();
    ok('разлика + незаписана → лента, без reload', r === 'banner' && st.reloads === 0, r);
    const ban = doc.getElementById('portal-version-banner');
    ok('лентата казва „Има нова версия на портала“', ban && /Има нова версия на портала/.test(ban.textContent));
    await w.portalVersionCheck();
    ok('втора проверка — пак една лента', doc.querySelectorAll('#portal-version-banner').length === 1 && st.reloads === 0);
    realClick(w, doc.getElementById('portal-version-reload-btn'), 'Презареди');
    ok('бутонът „Презареди“ → reload', st.reloads === 1);
    w.closeModal(m.id);
    /* Затваряне БЕЗ closeModal (клик по фона / classList.remove) → маркерът пада */
    m.classList.add('open'); fire(w, inp, 'input');
    ok('пак маркиран след input', m.hasAttribute('data-portal-dirty'));
    m.classList.remove('open'); await ticks(2);
    ok('скрит без closeModal → маркерът пада', !m.hasAttribute('data-portal-dirty'));
    m.classList.add('open'); await ticks(2);
    ok('отворен пак с празна форма → не е незаписана работа', w.portalHasUnsaved() === false);
    m.classList.remove('open'); await ticks(2);
    ok('closeModal чисти маркера', !m.hasAttribute('data-portal-dirty') && w.portalHasUnsaved() === false);
    ok('след затваряне следващата проверка презарежда сама', (await w.portalVersionCheck()) === 'reload' && st.reloads === 2);
    h.close();
  });
  await guard('version-dirty-overlay', async () => {
    const h = env();
    const { w, doc } = h;
    /* Динамичен overlay като .rv-form-bg (position:fixed), без .modal-bg */
    const ov = doc.createElement('div');
    ov.className = 'rv-form-bg';
    ov.innerHTML = '<div><select id="ov-sel"><option>1</option><option>2</option></select></div>';
    doc.body.appendChild(ov);
    fire(w, doc.getElementById('ov-sel'), 'change');
    ok('change в position:fixed overlay → незаписана работа', w.portalHasUnsaved() === true);
    ov.style.display = 'none'; await ticks(2);
    ok('overlay скрит със style.display → маркерът пада', !ov.hasAttribute('data-portal-dirty'));
    ov.style.display = ''; fire(w, doc.getElementById('ov-sel'), 'change');
    ov.parentNode.removeChild(ov);
    ok('махнат overlay → не се брои', w.portalHasUnsaved() === false);
    const filt = doc.createElement('input');
    doc.getElementById('s-app').appendChild(filt);
    fire(w, filt, 'input');
    ok('поле извън модал (филтър в таба) → НЕ е незаписана работа', w.portalHasUnsaved() === false);
    w.kasaReauth().catch(() => {});
    ok('отворен модал за повторен вход → незаписана работа', w.portalHasUnsaved() === true);
    w.kasaReauthCancel();
    h.close();
  });

  section('7. visibilitychange към видим → проверка');
  await guard('visibility', async () => {
    const h = env();
    const { w, doc, st } = h;
    w.initApp(); await ticks(8);
    const n0 = st.versionGets;
    Object.defineProperty(doc, 'visibilityState', { value: 'visible', configurable: true });
    w.portalVersionLastCheck = 0;
    st.version = 'v2';
    doc.dispatchEvent(new w.Event('visibilitychange'));
    await ticks(6);
    ok('видим → нова заявка за версията и reload', st.versionGets === n0 + 1 && st.reloads === 1, st.versionGets + '/' + st.reloads);
    doc.dispatchEvent(new w.Event('visibilitychange'));
    await ticks(6);
    ok('до 30 сек повторно — без нова заявка', st.versionGets === n0 + 1);
    h.close();
  });

  section('8. „🔄 Обнови всички“ — само admin, през сървъра');
  await guard('bump-admin', async () => {
    const h = env();
    const { w, doc, st } = h;
    w.currentUser = Object.assign({}, ADMIN_USER); w.currentSession = token(ADMIN_USER, 3600);
    w.initApp(); await ticks(8);
    w.adminApplyRoleView();
    const row = doc.getElementById('portal-version-row');   /* от 27.12.2026 — ред до заглавието, не карта */
    ok('admin вижда реда', !!row && !row.closest('#adm-root [style*="display: none"], #adm-root[style*="display: none"]'));
    ok('редът показва заредената версия', doc.getElementById('portal-version-loaded').textContent === 'v1');
    realClick(w, doc.getElementById('portal-version-bump-btn'), 'Обнови всички');
    await ticks(8);
    const b = st.adminUsers.filter(x => x.action === 'portal_version_bump');
    ok('admin-users portal_version_bump — с ключа и пропуска', b.length === 1 && b[0].key === 'portal_version' && b[0].session === w.currentSession, JSON.stringify(b));
    ok('нищо не пише в app_settings с публичния ключ', !st.audit.some(a => a && a.key === 'portal_version'));
    ok('собственият таб приема новата версия', w.portalVersionLoaded === '2026-12-08T10:00:00.000Z');
    ok('… и не се презарежда сам', (await w.portalVersionCheck()) === 'same' && st.reloads === 0);
    ok('одит portal_version_bump', audits(st, 'portal_version_bump').length === 1);
    h.close();
  });
  await guard('bump-accounting-and-fail', async () => {
    const h = env({ bump: () => ({ status: 403, body: { ok: false, reason: 'forbidden', message: 'Нямате права за тази операция.' } }) });
    const { w, doc, st } = h;
    w.currentUser = Object.assign({}, ACC_USER);
    w.adminApplyRoleView();
    ok('accounting НЕ вижда реда', !!doc.getElementById('portal-version-row').closest('#adm-root[style*="display: none"]'));
    w.adminPortalVersionBump();
    await ticks(4);
    ok('accounting: заявка не тръгва', st.adminUsers.length === 0);
    w.currentUser = Object.assign({}, ADMIN_USER);
    w.portalVersionLoaded = 'v1';
    await w.adminPortalVersionBump();
    ok('отказ от сървъра → версията в таба не се мени, червен тост', w.portalVersionLoaded === 'v1' && h.calls.toast.some(t => /Грешка/.test(t)));
    h.close();
  });

  report();
})();
