/* Таб „🛒 Онлайн магазин“ (online-oborot.js; сесия online-oborot-1, 03.12.2026;
   1б — само формата за деня, 04.12.2026).

   Реалният index.html + shared.js + online-oborot.js в реда от index.html;
   online-oborot-api е емулирана (opts.onlineOborot в harness-а) с правото на
   функцията: admin или група 'online_oborot'. Шпионин на fetch записва всеки
   адрес — нула заявки към /rest/v1/online_turnover.

     1. Видимост: admin да, група да, обект (403) не, мрежа не; смяна на
        потребителя без презареждане → скрит.
     2. Отваряне с реален клик по таба → list САМО за „днес“ от сървъра;
        датата по подразбиране = днес; в DOM няма списък / филтър / Excel
        (проверка по <button> / <select> / <table>); текстът не казва „по дни“.
     3. Запис на нов ден с реален клик: „1 234,56“ → 1234.56; тялото е само
        action/date/fields/session; след записа бутонът е „Поправи“ и редът
        „Записано за … · от …“.
     4. Празен оборот с бройки → turnover null; празна бройка → без заявка.
     5. 409 (денят е записан междувременно) → записът се показва, бутонът е
        „Поправи“, съобщението е на екрана.
     6. Смяна на датата към записан ден → полетата попълнени, „💾 Поправи“,
        „Записано за … · от <updated_by>“; клик → edit с id, без date/currency.
     7. Смяна към незаписан ден → празна форма, „💾 Запази“, клик → save.
     8. Ден от 2025 (BGN) → „Оборот (лв.)“; edit не праща currency.
     9. Бърза смяна на датата — късният отговор за стария ден не попълва формата;
        докато денят се проверява, бутонът е заключен; грешка → „Опитай пак“.
    10. Нула заявки към /rest/v1/online_turnover; всяка към функцията — с пропуска.
    11. (online-oborot-2, 08.12.2026) Събота / неделя → формата предлага
        последния петък (list за петъка); петък и понеделник — самия ден;
        max на полето остава днес.

   МУТАЦИИ (ръчно, 04.12.2026 — всяка чупи поне една проверка, после върната):
     М1 oorSyncButton: `oorOk ? '' : 'none'` → `''` → пада „обект (403) — скрит“.
     М2 oorParse: махнато `.replace(',', '.')` → пада „една заявка save“ (1 234,56 → NaN).
     М3 oorSubmit: `editing = !!oorDay` → `editing = false` → пада „клик → edit“.
     М4 oorRender: `oorCur(cur)` → `oorCur('EUR')` → пада „ден от 2025 → лв.“.
     М5 oorLoadDay: махната проверката `seq !== oorDaySeq` → пада „късният
        отговор не попълва формата“.
     М6 oorLoadDay: list {from: d, to: d} → {from: година-01-01, to: d} → пада
        „list само за деня“.
     М7 (08.12.2026) oorWorkday: неделя `? 2` → `? 1` → пада „неделя → петък“.

   Пускане:  node tests/online-oborot-tab.test.js .
*/
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks, realClick, fire } = H;

const ADMIN = { id: 'u-ad', email: 'ad@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис', notify_groups: [] };
const TEO = { id: 'u-te', email: 'te@temax.bg', display_name: 'Теодор', role: 'accounting', store_name: 'Централен офис', notify_groups: ['online_oborot'] };
const ACC = { id: 'u-ac', email: 'ac@temax.bg', display_name: 'Счетоводител', role: 'accounting', store_name: 'Централен офис', notify_groups: ['co'] };
const MGR = { id: 'u-kr', email: 'kr@temax.bg', display_name: 'Мениджър КР', role: 'manager', store_name: 'Кърджали', notify_groups: [] };
const TODAY = '2026-12-03';
const ID_DEC2 = '11111111-1111-4111-8111-111111111111';
const ID_DEC1 = '22222222-2222-4222-8222-222222222222';
const ID_2025 = '55555555-5555-4555-8555-555555555555';
const ROWS = () => [
  { id: ID_DEC2, date: '2026-12-02', currency: 'EUR', turnover: 3500.4, invoices: 40, ki_returns_cod: 2, refused_cod: 1, unconfirmed: 3, complaints: 0, note: 'Черен петък', created_by: 'Милена', updated_by: 'Теодор' },
  { id: ID_DEC1, date: '2026-12-01', currency: 'EUR', turnover: null, invoices: 0, ki_returns_cod: 0, refused_cod: 0, unconfirmed: 5, complaints: 1, note: null, created_by: 'Милена', updated_by: null },
  { id: ID_2025, date: '2025-06-16', currency: 'BGN', turnover: 4100.5, invoices: 33, ki_returns_cod: 0, refused_cod: 2, unconfirmed: 1, complaints: 0, note: 'внос', created_by: 'Внос 2025', updated_by: null },
];

/* Емулацията на online-oborot-api — правото е като в handler.ts (canAccess);
   edit пази date и currency (FIELDS в handler.ts ги няма). */
function server(user, opts) {
  opts = opts || {};
  const rows = ROWS();
  const can = user.role === 'admin' || (user.notify_groups || []).indexOf('online_oborot') >= 0;
  return {
    rows,
    fn(b) {
      if (opts.down) return { status: 0, body: null };
      if (!b || !b.session) return { status: 401, body: { ok: false, reason: 'session_expired' } };
      if (!can) return { status: 403, body: { ok: false, reason: 'forbidden', message: 'Нямате достъп.' } };
      if (b.action === 'me') return { status: 200, body: { ok: true, admin: user.role === 'admin', group: !!can, name: user.display_name, today: opts.today || TODAY, currency: 'EUR' } };
      if (b.action === 'list') {
        if (opts.listFail) return { status: 500, body: { ok: false, reason: 'db', message: 'Базата не отговори.' } };
        return { status: 200, body: { ok: true, from: b.from, to: b.to, today: TODAY, rows: rows.filter(r => r.date >= b.from && r.date <= b.to).map(r => Object.assign({}, r)) } };
      }
      if (b.action === 'save') {
        if (opts.conflict || rows.some(r => r.date === b.date)) {
          if (opts.conflict && !rows.some(r => r.date === b.date)) rows.push({ id: '66666666-6666-4666-8666-666666666666', date: b.date, currency: 'EUR', turnover: 10, invoices: 1, ki_returns_cod: 0, refused_cod: 0, unconfirmed: 0, complaints: 0, note: null, created_by: 'Милена', updated_by: null });
          return { status: 409, body: { ok: false, reason: 'conflict', message: 'За тази дата вече има въведен оборот — редактирай реда в списъка.' } };
        }
        const r = Object.assign({ id: '44444444-4444-4444-8444-444444444444', date: b.date, currency: 'EUR', created_by: user.display_name, updated_by: null }, b.fields);
        rows.unshift(r);
        return { status: 200, body: { ok: true, row: Object.assign({}, r) } };
      }
      if (b.action === 'edit') {
        const r = rows.find(x => x.id === b.id);
        if (!r) return { status: 404, body: { ok: false, reason: 'not_found', message: 'Няма такъв ред.' } };
        Object.assign(r, b.fields, { updated_by: user.display_name });
        return { status: 200, body: { ok: true, row: Object.assign({}, r) } };
      }
      return { status: 400, body: { ok: false, reason: 'bad_action' } };
    }
  };
}

function env(user, opts) {
  const srv = server(user, opts);
  const h = boot({ modules: ['online-oborot.js'], user, onlineOborot: (b) => srv.fn(b), globals: { currentSession: 'p.s' } });
  const urls = [];
  const orig = h.w.fetch;
  h.w.fetch = function (u, i) { urls.push(String(u)); return orig.call(this, u, i); };
  h.srv = srv; h.urls = urls;
  h.$ = (id) => h.doc.getElementById(id);
  h.api = () => h.calls.onlineOborot;
  return h;
}
const ALL = [];
async function login(h) { ALL.push(h); h.w.setupTabsForRole(); await ticks(4); }
const tab = (h) => h.$('tab-online-oborot');
const visible = (el) => !!el && el.style.display !== 'none';
function setVal(h, id, v) { const el = h.$(id); el.value = v; return el; }
async function openTab(h) { realClick(h.w, tab(h), 'таб Онлайн магазин'); await ticks(6); }
/* Смяна на датата — като браузъра: стойност + inline onchange (fire от harness-а). */
async function pickDate(h, d, n) {
  const el = setVal(h, 'oor-date', d);
  fire(h.w, el, "change");
  await ticks(n === undefined ? 6 : n);
}
function fillForm(h, f) {
  setVal(h, 'oor-turnover', f.turnover);
  ['invoices', 'ki_returns_cod', 'refused_cod', 'unconfirmed', 'complaints'].forEach(k => setVal(h, 'oor-' + k, f[k]));
  setVal(h, 'oor-note', f.note || '');
}
const FILL = { turnover: '1 234,56', invoices: '12', ki_returns_cod: '1', refused_cod: '0', unconfirmed: '2', complaints: '0', note: '  проба  ' };
const saveBtn = (h) => h.$('oor-save');
const savedLine = (h) => (h.$('oor-saved') || {}).textContent || '';
const turnoverLabel = (h) => h.$('mod-online-oborot').querySelector('label[for="oor-turnover"]').textContent;

(async function run() {
  section('1. Видимост на таба');
  {
    const a = env(ADMIN); await login(a);
    ok('admin — видим', visible(tab(a)));
    ok('admin — „me“ е питан с пропуска', a.api().length === 1 && a.api()[0].action === 'me' && a.api()[0].session === 'p.s');
    const t = env(TEO); await login(t);
    ok('accounting с група online_oborot — видим', visible(tab(t)));
    const c = env(ACC); await login(c);
    ok('accounting без група (403) — скрит', !visible(tab(c)));
    const m = env(MGR); await login(m);
    ok('обект (403) — скрит', !visible(tab(m)));
    const d = env(ADMIN, { down: true }); await login(d);
    ok('мрежов срив — скрит', !visible(tab(d)));
    /* Смяна на потребителя без презареждане: admin → manager. */
    const s = env(ADMIN); await login(s);
    ok('смяна: admin видим', visible(tab(s)));
    s.w.currentUser = MGR;
    const srv2 = server(MGR);
    const orig = s.w.fetch;
    s.w.fetch = function (u, i) {
      if (String(u).indexOf('online-oborot-api') >= 0) {
        const r = srv2.fn(JSON.parse(i.body));
        return Promise.resolve({ ok: r.status < 400, status: r.status, json: () => Promise.resolve(r.body) });
      }
      return orig.call(this, u, i);
    };
    s.w.setupTabsForRole();
    ok('смяна: скрит веднага (до отговора)', !visible(tab(s)));
    await ticks(4);
    ok('смяна: manager — скрит', !visible(tab(s)));
  }

  section('2. Отваряне — реален клик по таба; само формата за деня');
  const h = env(TEO); await login(h);
  await openTab(h);
  {
    const mod = h.$('mod-online-oborot');
    ok('контейнерът е показан', mod && mod.style.display === 'block');
    const list = h.api().filter(b => b.action === 'list');
    ok('list само за деня (днес от сървъра)', list.length === 1 && list[0].from === TODAY && list[0].to === TODAY, JSON.stringify(list));
    ok('датата по подразбиране = днес от сървъра', h.$('oor-date').value === TODAY && h.$('oor-date').getAttribute('max') === TODAY);
    ok('няма <table> в таба', mod.querySelectorAll('table').length === 0);
    ok('няма <select> (филтър Година/Месец)', mod.querySelectorAll('select').length === 0);
    const btns = Array.from(mod.querySelectorAll('button'));
    ok('единственият бутон е „Запази“ (без Excel / ✏️ / Откажи)', btns.length === 1 && btns[0].id === 'oor-save', btns.map(b => b.textContent).join(' | '));
    ok('без Excel и ✏️ никъде в бутоните', !btns.some(b => /Excel|✏️|Откажи/.test(b.textContent)));
    ok('незаписан ден → „💾 Запази“, бутонът е отключен', saveBtn(h).textContent === '💾 Запази' && !saveBtn(h).disabled);
    ok('незаписан ден → без ред „Записано за“', !/Записано за/.test(mod.textContent));
    const sub = mod.querySelector('.pg-sub').textContent;
    ok('текстът под заглавието не казва „по дни“', !/по дни/.test(sub), sub);
    ok('текстът казва кой го вижда', /администраторите/.test(sub) && /Онлайн магазин/.test(sub));
    ok('етикетите на бройките', ['бр. фактури', 'бр. КИ/върнати пратки НП', 'бр. отказани поръчки НП', 'бр. непотвърдени', 'бр. постъпили рекламации']
      .every(l => h.$('oor-form').textContent.indexOf(l) >= 0));
    ok('оборотът за днес е в €', /\(€\)/.test(turnoverLabel(h)));
  }

  section('3. Запис на нов ден — реален клик');
  {
    fillForm(h, FILL);
    const n0 = h.api().length;
    realClick(h.w, saveBtn(h), 'Запази'); await ticks(6);
    const saves = h.api().slice(n0).filter(b => b.action === 'save');
    ok('една заявка save', saves.length === 1);
    const b = saves[0] || {};
    ok('1 234,56 → 1234.56', b.fields && b.fields.turnover === 1234.56, JSON.stringify(b.fields));
    ok('бройките са числа', b.fields && b.fields.invoices === 12 && b.fields.ki_returns_cod === 1 && b.fields.refused_cod === 0 && b.fields.unconfirmed === 2 && b.fields.complaints === 0);
    ok('бележката е изпратена', b.fields && /проба/.test(b.fields.note));
    ok('дата = днес', b.date === TODAY);
    ok('тялото: само action / session / date / fields', JSON.stringify(Object.keys(b).sort()) === JSON.stringify(['action', 'date', 'fields', 'session']), Object.keys(b).join(','));
    ok('fields: без currency / store_name / created_by', b.fields && !('currency' in b.fields) && !('store_name' in b.fields) && !('created_by' in b.fields));
    ok('след записа бутонът е „💾 Поправи“', saveBtn(h).textContent === '💾 Поправи');
    ok('ред „Записано за 03.12.2026 · от Теодор“', /Записано за 03\.12\.2026 · от Теодор/.test(savedLine(h)), savedLine(h));
    ok('полетата показват записаното', h.$('oor-turnover').value === '1234.56' && h.$('oor-invoices').value === '12');
    ok('тост за успех', h.calls.toast.some(t => /записан/.test(t)));
    /* Втори клик → edit на същия ден, не втори save. */
    setVal(h, 'oor-invoices', '13');
    const n1 = h.api().length;
    realClick(h.w, saveBtn(h), 'Поправи'); await ticks(6);
    const after = h.api().slice(n1);
    ok('втори клик → edit (не save)', after.length === 1 && after[0].action === 'edit' && after[0].id === '44444444-4444-4444-8444-444444444444');
  }

  section('4. Празен оборот с бройки — да; празна бройка — не');
  {
    const e = env(ADMIN); await login(e); await openTab(e);
    fillForm(e, Object.assign({}, FILL, { turnover: '' }));
    realClick(e.w, saveBtn(e), 'Запази'); await ticks(6);
    const s = e.api().filter(b => b.action === 'save');
    ok('празен оборот → turnover null', s.length === 1 && s[0].fields.turnover === null);
    const f = env(ADMIN); await login(f); await openTab(f);
    fillForm(f, Object.assign({}, FILL, { refused_cod: '' }));
    const n0 = f.api().length;
    realClick(f.w, saveBtn(f), 'Запази'); await ticks(4);
    ok('празна бройка → без заявка', f.api().length === n0);
    ok('празна бройка → грешка на екрана', f.$('oor-err').style.display === 'block' && /отказани поръчки/.test(f.$('oor-err').textContent));
    fillForm(f, Object.assign({}, FILL, { turnover: '12,5abc' }));
    realClick(f.w, saveBtn(f), 'Запази'); await ticks(4);
    ok('нечислов оборот → без заявка', f.api().length === n0);
    fillForm(f, Object.assign({}, FILL, { invoices: '1,5' }));
    realClick(f.w, saveBtn(f), 'Запази'); await ticks(4);
    ok('дробна бройка → без заявка (oorValidate)', f.api().length === n0 && /фактури/.test(f.$('oor-err').textContent));
  }

  section('5. 409 — денят е записан междувременно');
  {
    const c = env(ADMIN, { conflict: true }); await login(c); await openTab(c);
    fillForm(c, FILL);
    realClick(c.w, saveBtn(c), 'Запази'); await ticks(8);
    ok('съобщението на екрана (без „в списъка“)', /вече има запис/.test(c.$('oor-err').textContent) && !/списъка/.test(c.$('oor-err').textContent), c.$('oor-err').textContent);
    ok('записът от сървъра е показан, бутонът е „Поправи“', saveBtn(c).textContent === '💾 Поправи' && c.$('oor-turnover').value === '10');
    ok('ред „Записано за … · от Милена“', /Записано за 03\.12\.2026 · от Милена/.test(savedLine(c)), savedLine(c));
  }

  section('6. Смяна на датата към записан ден → Поправи → edit');
  {
    const n0 = h.api().length;
    await pickDate(h, '2026-12-02');
    const l = h.api().slice(n0).filter(b => b.action === 'list');
    ok('list {from: 2026-12-02, to: 2026-12-02}', l.length === 1 && l[0].from === '2026-12-02' && l[0].to === '2026-12-02', JSON.stringify(l));
    ok('полетата са попълнени', h.$('oor-turnover').value === '3500.4' && h.$('oor-invoices').value === '40' && h.$('oor-refused_cod').value === '1' && h.$('oor-note').value === 'Черен петък');
    ok('бутонът е „💾 Поправи“', saveBtn(h).textContent === '💾 Поправи' && !saveBtn(h).disabled);
    ok('„Записано за 02.12.2026 · от Теодор“ (updated_by)', /^Записано за 02\.12\.2026 · от Теодор$/.test(savedLine(h).trim()), savedLine(h));
    ok('заглавието — поправка за деня', /Поправка — 02\.12\.2026 \(Ср\)/.test(h.$('oor-title').textContent), h.$('oor-title').textContent);
    setVal(h, 'oor-turnover', '3 600,00');
    const n1 = h.api().length;
    realClick(h.w, saveBtn(h), 'Поправи'); await ticks(6);
    const ed = h.api().slice(n1);
    ok('клик → една заявка edit', ed.length === 1 && ed[0].action === 'edit');
    ok('edit: id на деня, без date и currency', ed[0] && ed[0].id === ID_DEC2 && !('date' in ed[0]) && !('currency' in ed[0]) && !('currency' in (ed[0].fields || {})));
    ok('edit: новият оборот 3600', ed[0] && ed[0].fields.turnover === 3600);
    ok('тост за поправката', h.calls.toast.some(t => /Поправката за 02\.12\.2026/.test(t)));
    ok('остава в режим „Поправи“ със записаното', saveBtn(h).textContent === '💾 Поправи' && h.$('oor-turnover').value === '3600');
    /* Ден без updated_by → от created_by. */
    await pickDate(h, '2026-12-01');
    ok('„от Милена“ (created_by, когато updated_by е празно)', /Записано за 01\.12\.2026 · от Милена/.test(savedLine(h)), savedLine(h));
    ok('празен оборот → празно поле', h.$('oor-turnover').value === '' && h.$('oor-unconfirmed').value === '5');
  }

  section('7. Смяна към незаписан ден → празна форма → save');
  {
    await pickDate(h, '2026-11-30');
    ok('празна форма', h.$('oor-turnover').value === '' && h.$('oor-invoices').value === '' && h.$('oor-note').value === '');
    ok('бутонът е „💾 Запази“', saveBtn(h).textContent === '💾 Запази');
    ok('без ред „Записано за“', h.$('oor-saved').style.display === 'none' && !/Записано/.test(savedLine(h)));
    fillForm(h, FILL);
    const n0 = h.api().length;
    realClick(h.w, saveBtn(h), 'Запази'); await ticks(6);
    const s = h.api().slice(n0);
    ok('клик → save с датата 2026-11-30', s.length === 1 && s[0].action === 'save' && s[0].date === '2026-11-30');
  }

  section('8. Ден от 2025 — лв.');
  {
    await pickDate(h, '2025-06-16');
    ok('етикетът е „Оборот (лв.)“', /\(лв\.\)/.test(turnoverLabel(h)) && !/€/.test(turnoverLabel(h)), turnoverLabel(h));
    ok('бележката за лева', /2025 г\. — оборотът е в лева/.test(h.$('oor-form').textContent));
    setVal(h, 'oor-turnover', '4200');
    const n0 = h.api().length;
    realClick(h.w, saveBtn(h), 'Поправи'); await ticks(6);
    const ed = h.api().slice(n0)[0] || {};
    ok('edit без currency', ed.action === 'edit' && ed.id === ID_2025 && !('currency' in ed) && !('currency' in (ed.fields || {})));
    ok('след поправката — пак „лв.“ (сървърът пази BGN)', /\(лв\.\)/.test(turnoverLabel(h)) && h.srv.rows.find(r => r.id === ID_2025).currency === 'BGN');
    await pickDate(h, TODAY);
    ok('обратно към днес → „€“', /\(€\)/.test(turnoverLabel(h)));
  }

  section('9. Бърза смяна на датата, заключен бутон, грешка');
  {
    const r = env(ADMIN); await login(r); await openTab(r);
    /* Отговорите на list се задържат и се пускат в обратен ред. */
    const held = [];
    const orig = r.w.fetch;
    r.w.fetch = function (u, i) {
      const p = orig.call(this, u, i);
      if (String(u).indexOf('online-oborot-api') >= 0 && JSON.parse(i.body).action === 'list') {
        return new Promise(res => held.push(() => res(p)));
      }
      return p;
    };
    await pickDate(r, '2026-12-02', 2);
    ok('докато се проверява — бутонът е заключен', saveBtn(r).disabled === true && /Проверка/.test(savedLine(r)));
    realClick(r.w, saveBtn(r), 'Запази (заключен)'); await ticks(2);
    ok('клик по заключения бутон → без заявка', !r.api().some(b => b.action === 'save' || b.action === 'edit'));
    await pickDate(r, '2026-11-30', 2);
    ok('две задържани list заявки', held.length === 2, String(held.length));
    held[1](); await ticks(6);   /* новият ден (незаписан) */
    held[0](); await ticks(6);   /* старият (записан) идва късно */
    ok('късният отговор не попълва формата', r.$('oor-date').value === '2026-11-30' && r.$('oor-turnover').value === '' && saveBtn(r).textContent === '💾 Запази');
    r.w.fetch = orig;
    const x = env(ADMIN, { listFail: true }); await login(x); await openTab(x);
    ok('грешка при list → съобщение и заключен бутон', /Базата не отговори/.test(savedLine(x)) && saveBtn(x).disabled === true);
    ok('„🔁 Опитай пак“ го има', !!x.$('oor-retry'));
    const n0 = x.api().length;
    realClick(x.w, x.$('oor-retry'), 'Опитай пак'); await ticks(6);
    ok('„Опитай пак“ → нов list за деня', x.api().slice(n0).filter(b => b.action === 'list' && b.from === TODAY).length === 1);
  }

  section('10. Нищо през /rest/v1/online_turnover');
  {
    const all = ALL.map(x => x.urls).reduce((a, b) => a.concat(b), []);
    ok('нула заявки към /rest/v1/online_turnover (всички среди)', all.length > 0 && !all.some(u => /\/rest\/v1\/online_turnover/.test(u)));
    ok('заявките към функцията са ' + h.api().length + ' и всички с пропуска', h.api().length > 5 && h.api().every(b => b.session === 'p.s'));
    ok('адресът е /functions/v1/online-oborot-api', h.urls.filter(u => /online-oborot-api/.test(u)).length === h.api().length);
  }

  section('11. Уикенд → последният петък (реален клик по таба)');
  {
    const cases = [
      ['2026-12-05', '2026-12-04', 'събота 05.12 → петък 04.12'],
      ['2026-12-06', '2026-12-04', 'неделя 06.12 → петък 04.12'],
      ['2026-12-04', '2026-12-04', 'петък 04.12 → същият ден'],
      ['2026-12-07', '2026-12-07', 'понеделник 07.12 → същият ден'],
      ['2027-01-03', '2027-01-01', 'неделя 03.01.2027 → петък 01.01.2027 (през годината)']
    ];
    for (const c of cases) {
      const x = env(ADMIN, { today: c[0] }); await login(x);
      await openTab(x);
      const list = x.api().filter(b => b.action === 'list');
      ok(c[2] + ': датата във формата', x.$('oor-date').value === c[1], x.$('oor-date').value);
      ok(c[2] + ': list за същия ден', list.length === 1 && list[0].from === c[1] && list[0].to === c[1], JSON.stringify(list));
      ok(c[2] + ': max = днес', x.$('oor-date').getAttribute('max') === c[0]);
    }
    ok('oorWorkday с празно → без промяна', h.w.oorWorkday('') === '');
  }

  report();
})();
