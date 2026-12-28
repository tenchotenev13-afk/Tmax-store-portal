/* Администрация → шест подтаба (27.12.2026, сесия admin-podtabove; макет, одобрен от Тенчо).

   Заковано (истински клик по бутоните):
     1. шест <button> в точния ред и с точните надписи; по подразбиране „Хора“;
     2. всяка карта е в своя подтаб, секциите — в своята карта и в реда си;
     3. превключването показва точно един подтаб; изборът се помни и при ново
        отваряне; непознат запис в localStorage → „Хора“;
     4. „📋 Справка в Отчети“ (Известия) превключва на „Отчети“;
     5. „📆 График“: картата е в подтаба си; без права остава с текст; мрежова
        грешка не се представя за липса на права;
     6. няма карта „Версия на портала“; „Обнови всички“ е до заглавието, извън
        подтабовете;
     7. друга роля през конзолата — нищо видимо, нула заявки.

   Мутационна проверка (27.12.2026) — 10 мутанта, всички убити:
     M1 картата „Цени VKP2“ в „Обекти“; M2 превключването не крие другите;
     M3 grAdminLoad добавя в #mod-admin; M4 изборът не се помни; M5 линкът води
     към „Известия“; M6 без права картата се маха; M7 разменени надписи;
     M8 #adm-root не се крие за друга роля; M9 мрежова грешка = „Нямаш права“;
     M10 справката остава в „Известия“.

   Плочки (28.12.2026, сесия admin-plochki) — още 7 мутанта, всички убити:
     M11 без интервал между двата <span>; M12 лентата е flex с overflow-x:auto;
     M13 само overflow-x:auto върху grid; M14 иконката без <span>; M15 активната
     плочка остава без лилавия фон; M16 без рамката 2px; M17 рамката не се маха
     от предишната.

   jsdom не смята лейаут: броят плочки на ред се гледа в браузър, тук е
   закован само CSS-ът.
   Пускане: node tests/admin-podtabove.test.js . */
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, guard, section, report, ticks } = H;

const ADMIN = { id: 'u-adm', email: 'a@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };
const TABS = [['people', '👥 Хора'], ['notif', '🔔 Известия'], ['reports', '📧 Отчети'],
  ['stores', '🏪 Обекти'], ['catalog', '📦 Каталог и цени'], ['grafik', '📆 График']];

/* me — отговорът на grafik-api „me“ */
function env(user, me, saved) {
  const h = boot({
    modules: ['bulletin.js', 'email.js', 'grafik-engine.js', 'grafik.js', 'admin.js', 'report.js'],
    user: user, globals: { currentSession: 'sess.sig' },
    data: {
      notification_topics: [{ key: 'overdue_tasks', label: 'Просрочени задачи', active: true, schedule_type: 'daily', weekdays: [1, 2, 3, 4, 5], scheduled_time: '09:00:00', sort_order: 1 }],
      notification_matrix: [], notification_overrides: [], notification_schedules: [], users: [], stores: [],
      order_restrictions: [], product_catalog: [], report_recipients: []
    }
  });
  try { h.w.localStorage.removeItem('temax_admin_subtab'); if (saved) h.w.localStorage.setItem('temax_admin_subtab', saved); } catch (e) {}
  h.grafik = [];
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') >= 0) {
      h.grafik.push(JSON.parse(init.body).action);
      if (me === 'network') return Promise.reject(new Error('offline'));
      return Promise.resolve({ ok: me.status < 400, status: me.status, json: () => Promise.resolve(me.body) });
    }
    if (init && init.method === 'HEAD') return Promise.resolve({ ok: true, status: 200, headers: { get: () => '0-0/7' } });
    return orig.apply(this, arguments);
  };
  return h;
}
const NO = { status: 403, body: { ok: false, reason: 'not_beta', message: 'x' } };
const settle = async () => { await new Promise(r => setTimeout(r, 60)); await ticks(8); };
const $ = (h, id) => h.doc.getElementById(id);
const visible = el => { for (let e = el; e && e.id !== 'mod-admin'; e = e.parentNode) if (e.style && e.style.display === 'none') return false; return !!el; };
const shownSubs = h => TABS.map(t => t[0]).filter(k => visible($(h, 'adm-sub-' + k)));
const only = (h, k) => shownSubs(h).join() === k;
const title = c => (c.querySelector('.card-title') || {}).textContent;
const cardsIn = (h, k) => Array.from($(h, 'adm-sub-' + k).querySelectorAll('.card')).map(title);

(async function () {
  const h = env(ADMIN, NO);
  await guard('loadAdmin', () => h.w.loadAdmin()); await settle();

  section('1. Лентата');
  const bar = Array.from($(h, 'adm-subtabs').children);
  ok('шест бутона, всички <button>', bar.length === 6 && bar.every(b => b.tagName === 'BUTTON'), bar.map(b => b.tagName).join());
  ok('редът и надписите', bar.map(b => b.textContent).join('|') === TABS.map(t => t[1]).join('|'), bar.map(b => b.textContent).join('|'));
  ok('всяка плочка: два <span> — иконка и име', bar.every((b, i) => { const s = b.children, w = TABS[i][1]; return s.length === 2 && s[0].tagName === 'SPAN' && s[1].tagName === 'SPAN' && s[0].textContent === w.split(' ')[0] && s[1].textContent === w.slice(w.indexOf(' ') + 1); }));
  const css = h.w.getComputedStyle($(h, 'adm-subtabs'));
  ok('лентата е grid', css.display === 'grid', css.display);
  ok('лентата не се превърта настрани', !/auto|scroll/.test(css.overflowX + ' ' + css.overflow), css.overflowX + ' / ' + css.overflow);
  const paint = b => { const c = h.w.getComputedStyle(b); return [c.backgroundColor, c.color, c.borderTopWidth, c.borderTopColor].join(' '); };
  const ON = 'rgb(237, 233, 254) rgb(91, 33, 182) 2px rgb(124, 58, 237)', OFF = 'rgb(255, 255, 255) rgb(71, 85, 105) 1px rgb(203, 213, 225)';
  ok('избраната е лилава с рамка 2px, другите — бели с #475569 и рамка 1px', bar.every((b, i) => paint(b) === (i ? OFF : ON)), bar.map(paint).join(' | '));
  ok('по подразбиране — само „Хора“', only(h, 'people'), shownSubs(h).join());
  ok('подзаглавието', h.doc.querySelector('#mod-admin .pg-sub').textContent === 'Всеки подтаб е една тема.');

  section('2. Коя карта къде е');
  const WANT = { people: ['👥 Потребители'], notif: ['🔔 Известия'], reports: ['📧 Отчети'],
    stores: ['🏪 Магазини', '🚫 Ограничение на клиентски заявки'], catalog: ['📦 Каталог артикули (SAP)', '💶 Цени VKP2'], grafik: ['📆 График'] };
  Object.keys(WANT).forEach(k => ok(k + ': ' + WANT[k].join(' + '), cardsIn(h, k).join('|') === WANT[k].join('|'), cardsIn(h, k).join('|')));
  ok('няма карта извън подтабовете', Array.from(h.doc.querySelectorAll('#mod-admin .card')).every(c => c.closest('[id^="adm-sub-"]')));
  const bodies = id => Array.from($(h, id).children).map(e => e.id).filter(x => /^notif-.*-body$/.test(x)).join();
  ok('Известия: теми, матрица, изключения, насрочени — в този ред', bodies('notif-admin-card') === 'notif-topics-body,notif-matrix-body,notif-overrides-body,notif-schedules-body', bodies('notif-admin-card'));
  ok('Отчети: общи отчети, справка — в този ред', bodies('notif-reports-card') === 'notif-reports-body,notif-whogets-body', bodies('notif-reports-card'));
  ok('текстът за крона — в Известия', /на всеки 15 минути/.test($(h, 'notif-admin-card').textContent));
  ok('матрицата е нарисувана в Известия', !!h.doc.querySelector('#adm-sub-notif #notif-matrix-body table'));
  ok('„📋 Справка: кой какво получава“ — в Отчети, не в Известия', /📋 Справка: кой какво получава/.test($(h, 'adm-sub-reports').textContent) && !/Справка: кой/.test($(h, 'adm-sub-notif').textContent));
  const vkp = $(h, 'vkp-stat') && $(h, 'vkp-stat').closest('.card'), cat = $(h, 'catalog-search-inp') && $(h, 'catalog-search-inp').closest('.card');
  ok('VKP2: бутонът, файлът, прогресът и отчетът са в своя карта, различна от каталога', !!vkp && !!cat && vkp !== cat && ['vkp-btn', 'vkp-file', 'vkp-progress', 'vkp-report'].every(id => vkp.contains($(h, id))));

  section('3. Превключване');
  for (const [k, label] of TABS) {
    realClick(h.w, $(h, 'adm-st-' + k), label);
    const on = bar.filter(b => paint(b) === ON).map(b => b.id).join();
    ok(label + ' → само той се вижда и само неговият бутон е активен', only(h, k) && on === 'adm-st-' + k, shownSubs(h).join() + ' / ' + on);
    ok(label + ' → другите пет са неизбрани', bar.filter(b => paint(b) === OFF).length === 5, bar.map(paint).join(' | '));
  }
  realClick(h.w, $(h, 'adm-st-stores'), 'Обекти');
  h.w.loadAdmin(); await settle();
  ok('ново отваряне помни „Обекти“', only(h, 'stores') && h.w.localStorage.getItem('temax_admin_subtab') === 'stores', shownSubs(h).join());
  const bad = env(ADMIN, NO, 'nyama-takav');
  bad.w.loadAdmin(); await settle();
  ok('непознат запис → „Хора“', only(bad, 'people'), shownSubs(bad).join());
  bad.close();

  section('4. Линкът в „Известия“');
  realClick(h.w, $(h, 'adm-st-notif'), 'Известия');
  const link = Array.from($(h, 'notif-admin-card').querySelectorAll('button')).filter(b => b.textContent === '📋 Справка в Отчети')[0];
  ok('редът е под заглавието', !!link && link.parentNode === $(h, 'notif-admin-card').children[1] && link.parentNode.textContent === 'Искаш да видиш кой какво реално получава? → 📋 Справка в Отчети', link && link.parentNode.textContent);
  if (link) realClick(h.w, link, 'Справка в Отчети');
  ok('клик → „Отчети“', only(h, 'reports'), shownSubs(h).join());

  section('5. „📆 График“');
  const gr = $(h, 'gr-admin-card');
  ok('без права: картата стои в подтаба с текста', !!gr && gr.parentNode === $(h, 'adm-sub-grafik') && /Нямаш права за администрация на графика\./.test(gr.textContent), gr && gr.textContent);
  ok('…и освен „me“ нищо не е поискано', h.grafik.length > 0 && h.grafik.every(a => a === 'me'), h.grafik.join());
  const v = env(ADMIN, { status: 200, body: { ok: true, can_admin: false, can_reset_pin: false } });
  v.w.loadAdmin(); await settle();
  ok('200 без can_admin → същият текст', /Нямаш права за администрация/.test($(v, 'gr-admin-card').textContent));
  v.close();
  const n = env(ADMIN, 'network');
  n.w.loadAdmin(); await settle();
  ok('няма мрежа → „Няма връзка“, не „Нямаш права“', /Няма връзка/.test($(n, 'gr-admin-card').textContent) && !/Нямаш права/.test($(n, 'gr-admin-card').textContent), $(n, 'gr-admin-card').textContent);
  n.close();

  section('6. Версията на портала');
  const bump = $(h, 'portal-version-bump-btn');
  ok('няма карта „Версия на портала“', !$(h, 'portal-version-card') && !/Версия на портала/.test($(h, 'mod-admin').textContent));
  ok('„🔄 Обнови всички“ и „Заредена в този таб“ — в реда на заглавието, извън подтабовете',
    !!bump && !bump.closest('[id^="adm-sub-"]') && /Заредена в този таб: /.test($(h, 'portal-version-row').textContent) && bump.closest('#portal-version-row').parentNode === h.doc.querySelector('#mod-admin .pg-title').parentNode);
  ok('видими и от „Отчети“', visible(bump));
  h.close();

  section('7. Друга роля през конзолата');
  for (const role of ['accounting', 'manager']) {
    const m = env({ id: 'u-x', email: 'x@temax.bg', display_name: 'X', role: role, store_name: 'Троян' }, NO);
    const before = m.calls.get.length;
    m.w.loadAdmin(); await settle();
    const vis = Array.from($(m, 'mod-admin').querySelectorAll('*')).filter(visible).length;
    ok(role + ': нито един видим елемент', vis === 0, vis);
    ok(role + ': нула заявки, вкл. към grafik-api', m.calls.get.length === before && m.grafik.length === 0, m.calls.get.slice(before).join(' | '));
    m.close();
  }
  report();
})().catch(e => { console.error(e); ok('тестът завърши без изключение', false, e && e.message); report(); });
