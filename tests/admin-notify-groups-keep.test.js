/* Администрация → „🔔 Групи“ (03.12.2026, сесия online-oborot-1):
     1. отметка „🛒 Онлайн оборот“ (стойност online_oborot) → записът към
        admin-users носи online_oborot;
     2. потребител с група, която модалът не познава (записана от друг код или
        ръчно) → след „Запази“ групата остава, а отметнатото/махнатото важи;
     3. махната отметка online_oborot → групата излиза от записа (не е
        „непозната“, затова не се пази насила).
   Всичко през реален клик: ред → бутон за групите → модал → „Запази“.

   МУТАЦИИ (ръчно, 03.12.2026 — всяка чупи поне една проверка, после върната):
     М1 submitNotifyGroups: махнат редът `_notifyGroupsKeep.forEach(...)`
        → пада „непознатата група остава след Запази“.
     М2 NOTIFY_GROUP_USER_ONLY без 'online_oborot' → пада „отметката я има“
        (и online_oborot става „непозната“ — не може да се махне).
     М3 notifyGroupsUnknown връща целия списък → пада „махната отметка →
        online_oborot излиза“.

   Пускане:  node tests/admin-notify-groups-keep.test.js .
*/
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, guard, realClick, btn, ticks } = H;

const ADMIN = { id: 'u-adm', email: 'admin@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис', assigned_stores: [] };
const user = (groups) => ({ id: 'u-1', email: 'mi@temax.bg', display_name: 'Милена', store_name: 'Централен офис',
  role: 'accounting', active: true, assigned_stores: [], oborot_report: null, is_regional: false, notify_groups: groups });

function env(groups) {
  const h = boot({ modules: ['admin.js'], user: ADMIN, data: { users: [user(groups)], stores: [] }, confirm: true });
  h.w.currentSession = 'p.s';
  return h;
}
async function openModal(h) {
  h.w.loadUsersAdmin(); await ticks();
  const body = h.doc.getElementById('users-body');
  const b = Array.prototype.slice.call(body.querySelectorAll('button'))
    .find(x => (x.getAttribute('onclick') || '').indexOf('editNotifyGroups(') === 0);
  if (!guard('клик по бутона за групите', () => realClick(h.w, b, 'editNotifyGroups'))) return null;
  await ticks();
  return h.doc.getElementById('notify-groups-modal-ov');
}
async function save(h, ov) {
  realClick(h.w, btn(ov, 'Запази'), 'Запази'); await ticks();
  const c = h.calls.adminUsers.filter(x => x && x.action === 'update');
  return c.length === 1 ? (c[0].fields || {}).notify_groups : null;
}

(async function run() {
  section('1. Отметка „🛒 Онлайн оборот“');
  {
    const h = env(['co']);
    const ov = await openModal(h);
    const cb = ov && h.doc.querySelector('.ntf-grp-cb[value="online_oborot"]');
    ok('отметката я има', !!cb);
    ok('етикетът е „🛒 Онлайн оборот“', cb && /🛒 Онлайн оборот/.test(cb.parentNode.textContent));
    ok('не е отметната при група само co', cb && !cb.checked);
    ok('няма ред „Остават и …“ (няма непознати групи)', !h.doc.getElementById('ntf-grp-keep'));
    if (cb) cb.checked = true;
    const g = ov ? await save(h, ov) : null;
    ok('записът носи online_oborot и co', JSON.stringify(g) === JSON.stringify(['co', 'online_oborot']), JSON.stringify(g));
    ok('значката в списъка — етикетът', /Онлайн оборот/.test(h.w.notifyGroupsCell(user(['online_oborot']))));
  }

  section('2. Непозната група остава след „Запази“');
  {
    const h = env(['co', 'some_future_group']);
    const ov = await openModal(h);
    const keep = h.doc.getElementById('ntf-grp-keep');
    ok('модалът казва, че непознатата група остава', keep && /some_future_group/.test(keep.textContent));
    ok('за нея няма отметка', !h.doc.querySelector('.ntf-grp-cb[value="some_future_group"]'));
    h.doc.querySelector('.ntf-grp-cb[value="co"]').checked = false;          /* махам co */
    h.doc.querySelector('.ntf-grp-cb[value="online_oborot"]').checked = true; /* слагам онлайн */
    const g = ov ? await save(h, ov) : null;
    ok('непознатата група остава след Запази', Array.isArray(g) && g.indexOf('some_future_group') >= 0, JSON.stringify(g));
    ok('махнатото co излиза, отметнатото online_oborot влиза', Array.isArray(g) && g.indexOf('co') < 0 && g.indexOf('online_oborot') >= 0);
    ok('без повторения', Array.isArray(g) && new Set(g).size === g.length);
  }

  section('3. Махната отметка online_oborot → групата излиза');
  {
    const h = env(['online_oborot', 'regional']);
    const ov = await openModal(h);
    const cb = h.doc.querySelector('.ntf-grp-cb[value="online_oborot"]');
    ok('отметната при група online_oborot', cb && cb.checked);
    if (cb) cb.checked = false;
    const g = ov ? await save(h, ov) : null;
    ok('махната отметка → online_oborot излиза', JSON.stringify(g) === JSON.stringify(['regional']), JSON.stringify(g));
  }

  section('4. Затварянето не пренася групите към следващ потребител');
  {
    const h = env(['co', 'x_old']);
    await openModal(h);
    h.w.closeNotifyGroupsModal();
    ok('след „Откажи“ списъкът за пазене е празен', Array.isArray(h.w._notifyGroupsKeep) && h.w._notifyGroupsKeep.length === 0);
  }

  report();
})();
