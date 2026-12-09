/* ПАЛЕТИ — „Теглене на палети“, етап 1 (сесия pallets-pickup-1, 09.12.2026).

   Решения на Тенчо 09.12: създават supply и admin; теглене = накъде
   (доставчик | логистичен склад), дата, транспорт, редове по обекти с бройки
   по PALLET_TYPES; обектът отмята „✅ Предадени“ на своя ред; всички редове
   предадени → тегленето е done; отмяна = статус cancelled, без DELETE.
   Известие (push през osSend + имейл през sendEmail) до обектите; паднало →
   червен toast + маркер notify_error + „🔁 Прати пак“.

   Секции:
   1. supply създава с 2 обекта (доставчик) → POST pallet_pickups + POST
      pallet_pickup_lines с два реда и правилния pickup_id; push и имейл до
      ТОЧНО двата обекта; notify_error:null + notified_at.
   2. admin създава с 2 обекта (логистичен склад).
   3. manager на обект: НЯМА <button> „Теглене на палети“; вижда своя ред в
      „🚚 Предстои теглене“; „✅ Предадени“ → PATCH на реда; последен ред →
      PATCH status done; друг обект още чака → без PATCH на статуса.
   4. отмяна (admin) → PATCH status cancelled, нула DELETE, известие „отменено“;
      supply, който НЕ е създател — без бутон „Отмени“.
   5. провал на имейла → червен toast + маркер + notify_error в PATCH;
      „🔁 Прати пак“ → notify_error:null.
   6. валидация: без обект / без доставчик → нито един POST; филтрите стоят и
      при празен списък (правило 11); провал на редовете → тегленето cancelled.

   МУТАЦИИ (пуснати ръчно на 09.12.2026, всяка събаря теста, после върната):
   М1. palletsCanPickup без 'admin'                         — СЪБОРЕН (секция 2)
   М2. ppkNotify без filter по обект (filters:null)          — СЪБОРЕН (секция 1)
   М3. ppkHandOver без PATCH status 'done'                   — СЪБОРЕН (секция 3)
   М4. ppkCancel чрез sbDelete вместо PATCH status            — СЪБОРЕН (секция 4)
   М5. ppkNotify игнорира провала на имейла (errs без имейл) — СЪБОРЕН (секция 5)
   М6. филтърът по обект без опции при празен списък         — СЪБОРЕН (секция 6)
   М7. opt() пак с escAttr (value="—" за „Всички“)           — СЪБОРЕН (секция 7)

   Пускане:  node tests/pallets-pickup.test.js .
*/
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, fire, btn, ok, section, report, ticks } = H;

const STORES = ['Враца', 'Габрово', 'Шумен'];
const USERS_LIST = STORES.map(s => ({ store_name: s })).concat([{ store_name: 'Централен офис' }]);
const USERS_MAIL = [
  { email: 'vr1@temax.bg', store_name: 'Враца' }, { email: 'vr2@temax.bg', store_name: 'Враца' },
  { email: 'gb@temax.bg', store_name: 'Габрово' }, { email: 'sh@temax.bg', store_name: 'Шумен' }
];
const SUPPLY = { email: 's@temax.bg', display_name: 'Стефан', role: 'supply', store_name: 'Централен офис' };
const SUPPLY2 = { email: 's2@temax.bg', display_name: 'Поля', role: 'supply', store_name: 'Централен офис' };
const ADMIN = { email: 'a@temax.bg', display_name: 'Теодор', role: 'admin', store_name: 'Централен офис' };
const MANAGER = { email: 'm@temax.bg', display_name: 'Управител Враца', role: 'manager', store_name: 'Враца' };

function line(id, pid, store, e, handed) {
  return { id: id, pickup_id: pid, store_name: store, euro_pallets: e, small_pallets: 0,
    nonstandard_pallets: 0, grate_pallets: 2, bilka_pallets: 0, handed_over: !!handed,
    handed_by: handed ? 'x' : null, handed_at: handed ? '2026-12-08T10:00:00Z' : null };
}
const PK1 = { id: 'pk-1', kind: 'supplier', destination: 'Доставчик Алфа', pickup_date: '2026-12-11',
  transport_note: 'Иван, СВ 1234', status: 'reserved', note: null, created_by: 'Стефан',
  created_at: '2026-12-09T08:00:00Z', notify_error: null };

function env(user, opts) {
  opts = opts || {};
  const state = { pickups: opts.pickups || [], lines: opts.lines || [] };
  const h = boot({
    modules: ['pallets.js', 'push.js', 'email.js'],
    user: user,
    confirm: true,
    fail: opts.fail,
    data: {
      transport_pallets: [],
      users: url => /select=email/.test(url) ? USERS_MAIL : USERS_LIST,
      pallet_pickups: url => {
        if (/status=eq\.reserved/.test(url)) return state.pickups.filter(p => p.status === 'reserved');
        return state.pickups;
      },
      pallet_pickup_lines: url => {
        const m = /store_name=eq\.([^&]+)/.exec(url);
        if (m) return state.lines.filter(l => l.store_name === decodeURIComponent(m[1]));
        const q = /pickup_id=eq\.([^&]+)/.exec(url);
        if (q) {
          /* Отразява PATCH-овете на редовете, направени досега. */
          return state.lines.filter(l => l.pickup_id === q[1]).map(l => {
            const done = h.calls.patch.some(p => p.table === 'pallet_pickup_lines' && p.url.indexOf('id=eq.' + l.id + '&') >= 0 && p.body.handed_over === true);
            return { id: l.id, handed_over: l.handed_over || done };
          });
        }
        return state.lines;
      }
    }
  });
  h.pushes = []; h.mails = []; h.mailOk = opts.mailOk !== false; h.toasts = [];
  h.w.osSend = payload => { h.pushes.push(payload); return Promise.resolve({ ok: true, status: 200, data: {} }); };
  h.w.sendEmail = (to, subject, html) => { h.mails.push({ to, subject, html }); return Promise.resolve(h.mailOk ? { ok: true, status: 200, data: {} } : { ok: false, status: 500, data: { message: 'smtp refused' } }); };
  const t = h.w.toast;
  h.w.toast = (m, c) => { h.toasts.push({ m: m, c: c }); return t(m, c); };
  return h;
}
async function settle() { for (let i = 0; i < 12; i++) await ticks(); }
const $ = (h, id) => h.doc.getElementById(id);
function rowIdx(h, store) {
  return h.w.ppkFormStores().indexOf(store);
}
function fillStore(h, store, euro, grate) {
  const i = rowIdx(h, store);
  const e = $(h, 'ppk-q-' + i + '-euro_pallets'); e.value = String(euro); fire(h.w, e, 'input');
  if (grate) { const g = $(h, 'ppk-q-' + i + '-grate_pallets'); g.value = String(grate); fire(h.w, g, 'input'); }
}

async function createFlow(h, kind, dest) {
  h.w.loadPallets(); await settle();
  const nb = btn($(h, 'ppk-wrap'), 'Теглене на палети');
  ok('бутонът „➕ Теглене на палети“ е <button>', !!nb);
  if (!nb) return;
  realClick(h.w, nb); await settle();
  ok('формата е отворена', !!$(h, 'ppk-form'));
  if (kind === 'warehouse') {
    $(h, 'ppk-kind').value = 'warehouse'; fire(h.w, $(h, 'ppk-kind'), 'change');
    ok('при склад „Накъде“ е select със складовете', $(h, 'ppk-dest').tagName === 'SELECT' && $(h, 'ppk-dest').options.length === 3);
  }
  $(h, 'ppk-dest').value = dest;
  $(h, 'ppk-date').value = '2026-12-12';
  $(h, 'ppk-transport').value = 'Петров, СВ 9999';
  fillStore(h, 'Враца', 20, 3);
  fillStore(h, 'Шумен', 5);
  ok('числото отмята обекта само', $(h, 'ppk-st-' + rowIdx(h, 'Враца')).checked && $(h, 'ppk-st-' + rowIdx(h, 'Шумен')).checked);
  realClick(h.w, btn($(h, 'ppk-form'), 'Запази')); await settle();
}
function checkCreated(h, kind, dest, who) {
  const ph = h.calls.post.filter(p => p.table === 'pallet_pickups');
  ok('един POST към pallet_pickups', ph.length === 1, ph.length);
  const b = ph[0] && ph[0].body || {};
  ok('kind / destination / дата / транспорт', b.kind === kind && b.destination === dest && b.pickup_date === '2026-12-12' && b.transport_note === 'Петров, СВ 9999', JSON.stringify(b));
  ok('status reserved, created_by = ' + who, b.status === 'reserved' && b.created_by === who, JSON.stringify(b));
  const pl = h.calls.post.filter(p => p.table === 'pallet_pickup_lines');
  ok('един POST към pallet_pickup_lines', pl.length === 1, pl.length);
  const rows = pl[0] && Array.isArray(pl[0].body) ? pl[0].body : [];
  ok('два реда — Враца и Шумен', rows.length === 2 && rows.map(r => r.store_name).sort().join() === 'Враца,Шумен', JSON.stringify(rows));
  const vr = rows.find(r => r.store_name === 'Враца') || {};
  ok('Враца: евро 20, скара 3, другите 0', vr.euro_pallets === 20 && vr.grate_pallets === 3 && vr.small_pallets === 0 && vr.bilka_pallets === 0, JSON.stringify(vr));
  ok('pickup_id = id-то от POST-а на тегленето', rows.every(r => r.pickup_id === 'pallet_pickups-new-1'), JSON.stringify(rows.map(r => r.pickup_id)));
  ok('push — по един на обект, само тези два', h.pushes.length === 2 &&
    h.pushes.map(p => p.filters && p.filters[0] && p.filters[0].key === 'store_name' && p.filters[0].value).sort().join() === 'Враца,Шумен',
    JSON.stringify(h.pushes.map(p => p.filters)));
  const vrMail = h.mails.find(m => m.subject.indexOf('(Враца)') >= 0);
  ok('имейл до двата акаунта на Враца', !!vrMail && vrMail.to.slice().sort().join() === 'vr1@temax.bg,vr2@temax.bg', JSON.stringify(h.mails.map(m => m.to)));
  ok('имейл до Шумен', h.mails.some(m => m.to.join() === 'sh@temax.bg'));
  ok('НЯМА имейл до Габрово', !h.mails.some(m => m.to.indexOf('gb@temax.bg') >= 0));
  ok('писмото носи накъде, дата, бройки, транспорт', !!vrMail && vrMail.html.indexOf(dest) >= 0 && vrMail.html.indexOf('12.12.2026') >= 0 &&
    vrMail.html.indexOf('Петров, СВ 9999') >= 0 && /Европалет 120\*80[\s\S]{0,120}20/.test(vrMail.html));
  const np = h.calls.patch.filter(p => p.table === 'pallet_pickups' && 'notify_error' in p.body);
  ok('PATCH notify_error:null + notified_at', np.length === 1 && np[0].body.notify_error === null && !!np[0].body.notified_at, JSON.stringify(np.map(x => x.body)));
  ok('нула DELETE', h.calls.del.length === 0);
  ok('картата е в списъка „Резервирани“', !!h.doc.querySelector('#ppk-wrap .ppk-card') && $(h, 'ppk-wrap').textContent.indexOf(dest) >= 0);
}

(async function () {

  section('1. supply създава теглене към доставчик с 2 обекта');
  {
    const h = env(SUPPLY);
    await createFlow(h, 'supplier', 'Доставчик Бета');
    checkCreated(h, 'supplier', 'Доставчик Бета', 'Стефан');
    ok('зелен toast за известени', h.toasts.some(t => /известени/.test(t.m) && t.c !== '#dc2626'), JSON.stringify(h.toasts));
  }

  section('2. admin създава теглене към логистичен склад с 2 обекта');
  {
    const h = env(ADMIN);
    await createFlow(h, 'warehouse', 'Логистичен склад Добрич');
    checkCreated(h, 'warehouse', 'Логистичен склад Добрич', 'Теодор');
  }

  section('3. обектът: без бутон за създаване; „✅ Предадени“');
  {
    const h = env(MANAGER, { pickups: [Object.assign({}, PK1)], lines: [line('l-1', 'pk-1', 'Враца', 10)] });
    h.w.loadPallets(); await settle();
    ok('manager НЯМА <button> „Теглене на палети“', !btn(h.doc.getElementById('mod-pallets'), 'Теглене на палети'));
    ok('palletsCanPickup() е false', h.w.palletsCanPickup() === false);
    const box = $(h, 'ppk-store');
    ok('блок „Предстои теглене“', !!box && box.textContent.indexOf('Предстои теглене') >= 0);
    ok('редът показва накъде, дата, бройки, транспорт', !!box && ['Доставчик Алфа', '11.12.2026', 'Европалет 120*80: 10', 'Скара: 2', 'Иван, СВ 1234'].every(s => box.textContent.indexOf(s) >= 0), box && box.textContent);
    const hb = btn(box, 'Предадени');
    ok('бутон „✅ Предадени“', !!hb);
    if (hb) { realClick(h.w, hb); await settle(); }
    const lp = h.calls.patch.filter(p => p.table === 'pallet_pickup_lines');
    ok('PATCH на реда l-1 с handed_over/by/at', lp.length === 1 && /id=eq\.l-1/.test(lp[0].url) && lp[0].body.handed_over === true && lp[0].body.handed_by === 'Управител Враца' && !!lp[0].body.handed_at, JSON.stringify(lp));
    const sp = h.calls.patch.filter(p => p.table === 'pallet_pickups');
    ok('последен ред → PATCH status done на pk-1', sp.length === 1 && /id=eq\.pk-1/.test(sp[0].url) && sp[0].body.status === 'done', JSON.stringify(sp));
    ok('бутонът става „✅ Предадени — …“ без бутон', !btn($(h, 'ppk-store'), 'Предадени') && $(h, 'ppk-store').textContent.indexOf('Предадени — Управител Враца') >= 0);
  }
  {
    const h = env(MANAGER, { pickups: [Object.assign({}, PK1)], lines: [line('l-1', 'pk-1', 'Враца', 10), line('l-2', 'pk-1', 'Шумен', 4)] });
    h.w.loadPallets(); await settle();
    ok('manager вижда само своя ред (не Шумен)', $(h, 'ppk-store').querySelectorAll('.ppk-store-line').length === 1);
    realClick(h.w, btn($(h, 'ppk-store'), 'Предадени')); await settle();
    ok('Шумен още чака → БЕЗ PATCH на статуса', h.calls.patch.filter(p => p.table === 'pallet_pickups').length === 0);
    ok('PATCH на реда има', h.calls.patch.filter(p => p.table === 'pallet_pickup_lines').length === 1);
  }
  {
    const h = env(MANAGER, { pickups: [Object.assign({}, PK1, { status: 'cancelled' })], lines: [line('l-1', 'pk-1', 'Враца', 10)] });
    h.w.loadPallets(); await settle();
    ok('отменено теглене не се показва на обекта', $(h, 'ppk-store').textContent.indexOf('Доставчик Алфа') < 0);
  }

  section('4. отмяна — статус, без DELETE');
  {
    const h = env(ADMIN, { pickups: [Object.assign({}, PK1)], lines: [line('l-1', 'pk-1', 'Враца', 10), line('l-2', 'pk-1', 'Шумен', 4)] });
    h.w.loadPallets(); await settle();
    const card = h.doc.querySelector('#ppk-wrap .ppk-card');
    ok('admin вижда „Отмени“ и „Редактирай“ на чужда резервация', !!card && !!btn(card, 'Отмени') && !!btn(card, 'Редактирай'));
    realClick(h.w, btn(card, 'Отмени')); await settle();
    const sp = h.calls.patch.filter(p => p.table === 'pallet_pickups' && p.body.status);
    ok('PATCH status cancelled', sp.length === 1 && sp[0].body.status === 'cancelled' && /status=eq\.reserved/.test(sp[0].url), JSON.stringify(sp));
    ok('нула DELETE', h.calls.del.length === 0, JSON.stringify(h.calls.del));
    ok('известие „отменено“ до двата обекта', h.mails.length === 2 && h.mails.every(m => /отменено/.test(m.subject)) && h.pushes.length === 2);
    ok('в „Резервирани“ вече го няма', !h.doc.querySelector('#ppk-wrap .ppk-card'));
  }
  {
    const h = env(SUPPLY2, { pickups: [Object.assign({}, PK1)], lines: [line('l-1', 'pk-1', 'Враца', 10)] });
    h.w.loadPallets(); await settle();
    const card = h.doc.querySelector('#ppk-wrap .ppk-card');
    ok('друг supply (не създател) вижда тегленето', !!card && card.textContent.indexOf('Доставчик Алфа') >= 0);
    ok('… но без „Отмени“ / „Редактирай“', !!card && !btn(card, 'Отмени') && !btn(card, 'Редактирай'));
  }
  {
    const h = env(SUPPLY, { pickups: [Object.assign({}, PK1)], lines: [line('l-1', 'pk-1', 'Враца', 10, true), line('l-2', 'pk-1', 'Шумен', 4)] });
    h.w.loadPallets(); await settle();
    const card = h.doc.querySelector('#ppk-wrap .ppk-card');
    ok('създателят: след предаден ред — без „Редактирай“, с „Отмени“', !!card && !btn(card, 'Редактирай') && !!btn(card, 'Отмени'));
  }

  section('5. провал на известието → червен toast + маркер');
  {
    const h = env(SUPPLY, { mailOk: false });
    await createFlow(h, 'supplier', 'Доставчик Бета');
    ok('червен toast „известието НЕ е пратено“', h.toasts.some(t => t.c === '#dc2626' && /НЕ е пратено/.test(t.m)), JSON.stringify(h.toasts));
    const np = h.calls.patch.filter(p => p.table === 'pallet_pickups' && 'notify_error' in p.body);
    ok('PATCH notify_error с причината', np.length === 1 && /имейл: smtp refused/.test(np[0].body.notify_error || ''), JSON.stringify(np.map(x => x.body)));
    const mk = h.doc.querySelector('#ppk-wrap .ppk-notify-err');
    ok('маркер „Известието не е пратено“ в картата', !!mk && mk.textContent.indexOf('не е пратено') >= 0);
    const again = mk && btn(mk, 'Прати пак');
    ok('бутон „🔁 Прати пак“', !!again);
    if (again) {
      h.mailOk = true; realClick(h.w, again); await settle();
      const np2 = h.calls.patch.filter(p => p.table === 'pallet_pickups' && 'notify_error' in p.body);
      ok('повторен опит → notify_error:null', np2.length === 2 && np2[1].body.notify_error === null, JSON.stringify(np2.map(x => x.body)));
      ok('маркерът изчезва', !h.doc.querySelector('#ppk-wrap .ppk-notify-err'));
    }
  }
  {
    const h = env(SUPPLY);
    h.w.osSend = () => Promise.reject(new Error('мрежа'));
    await createFlow(h, 'supplier', 'Доставчик Бета');
    ok('хвърлен push също дава маркер', h.calls.patch.some(p => p.table === 'pallet_pickups' && /push: мрежа/.test(p.body.notify_error || '')));
  }

  section('6. валидация, празен списък, провал на редовете');
  {
    const h = env(SUPPLY);
    h.w.loadPallets(); await settle();
    ok('филтрите (статус, обект, накъде) стоят при празен списък', !!$(h, 'ppk-f-status') && !!$(h, 'ppk-f-store') && !!$(h, 'ppk-f-dest'));
    ok('филтърът по обект има обектите от матрицата', $(h, 'ppk-f-store').options.length === 1 + STORES.length);
    ok('„Няма тегления“', !!$(h, 'ppk-empty'));
    realClick(h.w, btn($(h, 'ppk-wrap'), 'Теглене на палети')); await settle();
    $(h, 'ppk-dest').value = 'Доставчик';
    realClick(h.w, btn($(h, 'ppk-form'), 'Запази')); await settle();
    ok('без обект → toast и нула POST', h.calls.post.length === 0 && h.toasts.some(t => /поне един обект/.test(t.m)));
    $(h, 'ppk-dest').value = '';
    fillStore(h, 'Враца', 3);
    realClick(h.w, btn($(h, 'ppk-form'), 'Запази')); await settle();
    ok('без доставчик → нула POST', h.calls.post.length === 0 && h.toasts.some(t => /доставчика/.test(t.m)));
    const cb = $(h, 'ppk-st-' + rowIdx(h, 'Габрово')); cb.checked = true;
    $(h, 'ppk-dest').value = 'Доставчик';
    realClick(h.w, btn($(h, 'ppk-form'), 'Запази')); await settle();
    ok('отметнат обект без бройки → нула POST', h.calls.post.length === 0 && h.toasts.some(t => /Няма бройки за: Габрово/.test(t.m)));
  }
  {
    const h = env(SUPPLY, { fail: { POST: /pallet_pickup_lines/ } });
    await createFlow(h, 'supplier', 'Доставчик Бета');
    const cp = h.calls.patch.filter(p => p.table === 'pallet_pickups' && p.body.status === 'cancelled');
    ok('редовете паднаха → тегленето cancelled', cp.length === 1, JSON.stringify(h.calls.patch));
    ok('червен toast', h.toasts.some(t => t.c === '#dc2626' && /не са записани/.test(t.m)));
    ok('без известие', h.mails.length === 0 && h.pushes.length === 0);
  }
  {
    /* Редакция: смяна на бройки + нов обект; съществуващият ред — PATCH. */
    const h = env(SUPPLY, { pickups: [Object.assign({}, PK1)], lines: [line('l-1', 'pk-1', 'Враца', 10)] });
    h.w.loadPallets(); await settle();
    realClick(h.w, btn(h.doc.querySelector('#ppk-wrap .ppk-card'), 'Редактирай')); await settle();
    ok('Враца е отметната и заключена', $(h, 'ppk-st-' + rowIdx(h, 'Враца')).checked && $(h, 'ppk-st-' + rowIdx(h, 'Враца')).disabled);
    fillStore(h, 'Враца', 12);
    fillStore(h, 'Габрово', 6);
    realClick(h.w, btn($(h, 'ppk-form'), 'Запази')); await settle();
    const lp = h.calls.patch.filter(p => p.table === 'pallet_pickup_lines');
    ok('редакция: PATCH на l-1 с евро 12', lp.length === 1 && /id=eq\.l-1/.test(lp[0].url) && lp[0].body.euro_pallets === 12, JSON.stringify(lp));
    ok('редакция: POST на нов ред Габрово', h.calls.post.some(p => p.table === 'pallet_pickup_lines' && p.body.store_name === 'Габрово'));
    ok('редакция: известие „промяна“ до двата обекта', h.mails.length === 2 && h.mails.every(m => /промяна/.test(m.subject)));
    ok('нула DELETE', h.calls.del.length === 0);
  }

  section('7. филтрите „Всички“ — реален change на <select> (бъг на живо 09.12)');
  {
    const PK2 = Object.assign({}, PK1, { id: 'pk-2', destination: 'Логистичен склад Добрич', kind: 'warehouse', status: 'done' });
    const PK3 = Object.assign({}, PK1, { id: 'pk-3', destination: 'Доставчик Гама', status: 'cancelled' });
    const h = env(ADMIN, { pickups: [Object.assign({}, PK1), PK2, PK3],
      lines: [line('l-1', 'pk-1', 'Враца', 10), line('l-2', 'pk-2', 'Шумен', 4, true), line('l-3', 'pk-3', 'Габрово', 1)] });
    h.w.loadPallets(); await settle();
    const DESTS = ['Доставчик Алфа', 'Логистичен склад Добрич', 'Доставчик Гама'];
    const ALL = 'Доставчик Алфа|Доставчик Гама|Логистичен склад Добрич';
    const shown = () => Array.from(h.doc.querySelectorAll('#ppk-wrap .ppk-card'))
      .map(c => DESTS.filter(d => c.textContent.indexOf(d) >= 0)[0]).sort().join('|');
    const allOpt = id => Array.from($(h, id).options).filter(o => /всички/i.test(o.textContent))[0];
    /* Реален избор: стойността идва ОТ опцията в DOM-а, после change. */
    const pick = (id, val) => { const s = $(h, id); s.value = val; fire(h.w, s, 'change'); };
    ok('по подразбиране — само резервираното', shown() === 'Доставчик Алфа', shown());
    ['ppk-f-status', 'ppk-f-store', 'ppk-f-dest'].forEach(id => {
      const o = allOpt(id);
      ok(id + ': опцията „Всички“ е с празна стойност (не „—“)', !!o && o.value === '', o && JSON.stringify(o.value));
    });
    pick('ppk-f-status', allOpt('ppk-f-status').value);
    ok('статус „Всички“ → резервирано, приключено и отменено', shown() === ALL, shown());
    ok('без „Няма тегления“', !$(h, 'ppk-empty'));
    ok('„Всички“ остава избрано след прерисуване', /^Всички/.test($(h, 'ppk-f-status').selectedOptions[0].textContent));
    pick('ppk-f-store', 'Шумен');
    ok('обект Шумен → само тегленето с ред Шумен', shown() === 'Логистичен склад Добрич', shown());
    pick('ppk-f-store', allOpt('ppk-f-store').value);
    ok('„Всички обекти“ → пак трите', shown() === ALL, shown());
    pick('ppk-f-dest', 'Доставчик Гама');
    ok('накъде Гама → само Гама', shown() === 'Доставчик Гама', shown());
    pick('ppk-f-dest', allOpt('ppk-f-dest').value);
    ok('„Накъде — всички“ → пак трите', shown() === ALL, shown());
  }

  report();
})();
