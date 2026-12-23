/* Роля 'trz' („ТРЗ“, решение на Тенчо 22.12.2026) — вижда САМО „📆 График“, през
   ИСТИНСКИЯ startApp() с ВСИЧКИ модули в реда от index.html. Без таб „Днес“,
   Каса, История и общите; без банер при вход, звънец и заявки към другите
   модули; линковете от писма и етикети водят в графика. Какво може в графика
   решава grafik_access (grafik-api), не ролята.
   Администрация: създава се потребител с роля „ТРЗ“, обектите — с ✏️ в списъка,
   както при регионалните. „Няма таб“ се проверява само по <button> в лентата.

   Мутационна проверка (22.12.2026) — всеки вариант е пуснат и е паднал:
     Z1 ролята вижда и Каса (roleApplyOnlyGrafik пропуска tab-kasa и kasaRoles + 'trz')
     Z2 showModule без пренасочването за ролята
     Z3 startPolling без проверката за ролята
     Z5 checkNewOrders без проверката (таймерът на предишния вход)
     Z6 sdRefreshTabBadge без проверката
     Z7 закъснял отговор за „Онлайн магазин“ (без oorMeSeq++)
     Z4 'trz' извън списъка с роли с обекти в admin.js
   Известието (кой го получава) — supabase/functions/grafik-api/handler.test.ts.
*/
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, btn, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const MODULES = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').split('<script src="').slice(1)
  .map(s => s.split('"')[0].split('?')[0]).filter(s => s.indexOf('http') !== 0 && s !== 'shared.js');

const TRZ = { id: 'u-trz', email: 'hr@temax.bg', display_name: 'ТРЗ Тест', role: 'trz', store_name: 'Централен офис',
  assigned_stores: ['Шумен', 'Добрич'], notify_groups: ['controlling', 'online_oborot'] };
const ADMIN = { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис', assigned_stores: [] };
const ACC = { id: 'u-acc', email: 'trz@temax.bg', display_name: 'ТРЗ', role: 'accounting', store_name: 'Централен офис', assigned_stores: [] };

/* access=false → grafik-api отказва (няма ред в grafik_access). */
function env(user, o) {
  o = o || {};
  const h = boot({ modules: MODULES, user: Object.assign({}, user), confirm: true, globals: { currentSession: 'sess.sig' },
    data: Object.assign({ users: [], stores: [{ id: 's1', name: 'Шумен' }, { id: 's2', name: 'Добрич' }, { id: 's3', name: 'Раднево' }] }, o.data) });
  /* jsdom води страницата скрита — звънецът и баджът биха мълчали и без проверката за ролята. */
  Object.defineProperty(h.doc, 'hidden', { configurable: true, get: () => false });
  const orig = h.w.fetch;
  h.fn = [];
  h.w.fetch = function (url, init) {
    const u = String(url), at = u.indexOf('/functions/v1/');
    if (at >= 0) h.fn.push(u.slice(at + 14).split('?')[0]);
    const reply = (status, body) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
    if (u.indexOf('/functions/v1/grafik-api') >= 0) {
      if (o.access === false) return reply(403, { ok: false, reason: 'not_beta', message: 'не' });
      const b = JSON.parse(init.body);
      return reply(200, b.action === 'me' ? { ok: true, kind: 'trz', name: user.display_name, email: user.email, unlocked: false, pin: { state: 'none' }, stores: [] } : { ok: true });
    }
    if (u.indexOf('/functions/v1/online-oborot-api') >= 0) return o.oorWait ? o.oorWait.then(() => reply(200, { ok: true, can: true })) : reply(200, { ok: true, can: true });
    if (u.indexOf('/functions/v1/auth-set-password') >= 0) return reply(200, { ok: true });
    return orig.apply(this, arguments);
  };
  return h;
}
/* Видимите бутони в лентата. */
const tabs = h => Array.from(h.doc.querySelectorAll('#nav-tabs-container > button')).filter(b => b.style.display !== 'none').map(b => b.id);
const shownMods = h => Array.from(h.doc.querySelectorAll('[id^="mod-"]')).filter(m => m.style.display === 'block').map(m => m.id);
const start = async h => { guard('startApp()', () => h.w.startApp()); await ticks(12); };

(async function run() {

  section('1. ТРЗ: само „График“');
  {
    const h = env(TRZ);
    await start(h);
    ok('видим е само табът „График“', tabs(h).join() === 'tab-grafik', tabs(h).join());
    ok('отворен е графикът', shownMods(h).join() === 'mod-grafik', shownMods(h).join());
    const seps = Array.from(h.doc.querySelectorAll('.tab-sep')).filter(s => s.style.display !== 'none').map(s => s.id);
    ok('без разделители', seps.length === 0, seps.join());
    ok('без заявки към таблиците на другите модули', h.calls.get.filter(u => u.indexOf('app_settings') < 0).length === 0, h.calls.get.join(' | '));
    ok('от функциите — само grafik-api', h.fn.length > 0 && h.fn.every(f => f === 'grafik-api'), h.fn.join());
    ok('isGlobal() === false', h.w.isGlobal() === false);

    ['transport', 'client', 'bulletin', 'kasa', 'oborot', 'history', 'today', 'checklist', 'admin', 'stock-diff', 'docs'].forEach(m => {
      guard('showModule(' + m + ')', () => h.w.showModule(m));
      ok('showModule(' + m + ') → остава в графика', shownMods(h).join() === 'mod-grafik', shownMods(h).join());
    });
    guard('showModule(print)', () => h.w.showModule('print'));
    ok('печатът на графика работи', shownMods(h).join() === 'mod-print', shownMods(h).join());
    realClick(h.w, h.doc.getElementById('tab-grafik')); await ticks(6);
    ok('клик по таба → графикът', shownMods(h).join() === 'mod-grafik');

    const refresh = Array.from(h.doc.querySelectorAll('.nav-right button')).find(b => b.getAttribute('onclick') === 'loadAll()');
    const before = h.calls.get.length;
    realClick(h.w, refresh); await ticks(6);
    ok('„↻“ не зарежда другите модули', h.calls.get.length === before, h.calls.get.slice(before).join(' | '));

    guard('startPolling()', () => h.w.startPolling());
    guard('sdRefreshTabBadge()', () => h.w.sdRefreshTabBadge());
    await ticks(4);
    ok('звънецът не тече', h.w._poll === null, String(h.w._poll));
    ok('баджът на Разлики не пита', h.calls.get.length === before);
    h.w._metricsCount = 5; h.w._notifShown = false;
    guard('notifLoginBannerIfReady()', () => h.w.notifLoginBannerIfReady()); await ticks(4);
    const b = h.doc.getElementById('notif-banner');
    ok('без банер при вход', b.style.display === 'none' && b.innerHTML === '', b.innerHTML.slice(0, 80));
    h.close();
  }

  section('2. ТРЗ без право в графика');
  {
    const h = env(TRZ, { access: false });
    await start(h);
    ok('няма нито един таб', tabs(h).length === 0, tabs(h).join());
    ok('екранът казва, че няма достъп', !!h.doc.getElementById('gr-noaccess'));
    h.close();
  }

  section('3. Смяна на потребителя без презареждане');
  {
    const h = env(ADMIN);
    await start(h);
    const adminTabs = tabs(h);
    h.doc.getElementById('notif-banner').innerHTML = '<div>стар банер</div>';
    h.w.currentUser = Object.assign({}, TRZ);
    await start(h);
    ok('admin → ТРЗ: само „График“', tabs(h).join() === 'tab-grafik', tabs(h).join());
    ok('банерът на предишния е изчистен', h.doc.getElementById('notif-banner').innerHTML === '');
    h.w.currentUser = Object.assign({}, ADMIN);
    await start(h);
    ok('ТРЗ → admin: пак всички табове', tabs(h).slice().sort().join() === adminTabs.slice().sort().join() && adminTabs.indexOf('tab-kasa') >= 0, 'преди: ' + adminTabs.join() + ' · след: ' + tabs(h).join());
    ok('разделителят sep-bul е върнат', h.doc.getElementById('sep-bul').style.display !== 'none');
    h.close();
  }

  section('3б. Закъснели неща от предишния вход');
  {
    let release; const oorWait = new Promise(r => { release = r; });
    const h = env(ADMIN, { oorWait });
    await start(h);
    h.w.currentUser = Object.assign({}, TRZ);
    await start(h);
    release(); await ticks(8);
    ok('закъснял отговор за „Онлайн магазин“ не показва таба', tabs(h).join() === 'tab-grafik', tabs(h).join());
    const n = h.calls.get.length;
    guard('checkNewOrders()', () => h.w.checkNewOrders()); await ticks(6);
    ok('старият таймер не пита за заявки', h.calls.get.length === n, h.calls.get.slice(n).join(' | '));
    /* В ЦО баджът мълчи за всички (sdIsCOViewer) — проверява се с акаунт, заведен на обект. */
    h.w.currentUser.store_name = 'Шумен';
    guard('sdRefreshTabBadge() на обект', () => h.w.sdRefreshTabBadge()); await ticks(6);
    ok('баджът на Разлики не пита и при акаунт на обект', h.calls.get.length === n, h.calls.get.slice(n).join(' | '));
    ok('„Кой какво получава“: „ТРЗ“ и обектите ѝ', h.w.whoRoleOf({ role: 'trz', store_name: 'Централен офис' }).label === 'ТРЗ' && h.w.whoOwnStores(TRZ).join() === 'Шумен,Добрич');
    h.close();
  }

  section('4. trz@temax.bg (accounting) — без промяна');
  {
    const h = env(ACC);
    await start(h);
    ['tab-transport', 'tab-client', 'tab-bulletin', 'tab-docs', 'tab-history', 'tab-grafik'].forEach(id => ok('вижда ' + id, tabs(h).indexOf(id) >= 0));
    h.close();
  }

  section('5. Администрация: роля „ТРЗ“ и обектите ѝ');
  {
    const rows = [{ id: 'u-1', email: 'hr@temax.bg', display_name: 'ТРЗ Тест', store_name: 'Централен офис', role: 'trz', active: true, assigned_stores: null, oborot_report: null, is_regional: false, notify_groups: [] }];
    const h = env(ADMIN, { data: { users: rows } });
    const add = Array.from(h.doc.querySelectorAll('button')).find(b => b.getAttribute('onclick') === 'openUserModal(null)');
    realClick(h.w, add); await ticks(6);
    const sel = h.doc.getElementById('um-role');
    const opt = Array.from(sel.options).find(o => o.value === 'trz');
    ok('в списъка с роли има „ТРЗ“', !!opt && opt.textContent === 'ТРЗ');
    h.doc.getElementById('um-email').value = 'hr@temax.bg';
    sel.value = 'trz';
    h.doc.getElementById('um-pass').value = 'proba-1';
    realClick(h.w, btn(h.doc.getElementById('user-modal-ov'), 'Добави')); await ticks(8);
    const c = h.calls.adminUsers.filter(x => x.action === 'create')[0];
    ok('create с role = trz', !!c && c.fields.role === 'trz' && c.fields.store_name === 'Централен офис', JSON.stringify(c));

    guard('loadUsersAdmin()', () => h.w.loadUsersAdmin()); await ticks(6);
    const body = h.doc.getElementById('users-body');
    ok('редът: „ТРЗ“ и „Без обекти“, не „Всички магазини“', body.textContent.indexOf('Без обекти') >= 0 && body.textContent.indexOf('Всички магазини') < 0);
    const pen = Array.from(body.querySelectorAll('button')).find(b => (b.getAttribute('onclick') || '').indexOf('editAssigned(') === 0);
    if (ok('има ✏️ за обектите', !!pen)) {
      realClick(h.w, pen); await ticks(6);
      const ov = h.doc.getElementById('assigned-modal-ov');
      ok('общата отметка казва „Без обекти“', ov.textContent.indexOf('Без обекти') >= 0 && ov.textContent.indexOf('ВСИЧКИ') < 0);
      ['Шумен', 'Добрич'].forEach(s => { h.doc.querySelector('.assigned-store-cb[value="' + s + '"]').checked = true; h.w._uncheckAssignedAll(); });
      realClick(h.w, btn(ov, 'Запази')); await ticks(6);
      const u = h.calls.adminUsers.filter(x => x.action === 'update')[0];
      ok('update с двата обекта', !!u && u.id === 'u-1' && u.fields.assigned_stores.slice().sort().join() === 'Добрич,Шумен', JSON.stringify(u));
    }
    h.close();
  }

  report();
})();
