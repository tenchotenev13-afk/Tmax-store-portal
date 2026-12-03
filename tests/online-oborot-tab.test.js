/* Таб „🛒 Онлайн магазин“ (online-oborot.js, сесия online-oborot-1, 03.12.2026).

   Реалният index.html + shared.js + online-oborot.js в реда от index.html;
   online-oborot-api е емулирана (opts.onlineOborot в harness-а) с правото на
   функцията: admin или група 'online_oborot'. Шпионин на fetch записва всеки
   адрес — нула заявки към /rest/v1/online_turnover.

     1. Видимост: admin да, група да, обект (403) не, мрежа не; смяна на
        потребителя без презареждане → скрит.
     2. Отваряне с реален клик по таба → list за годината, редовете, датата по
        подразбиране = „днес“ от сървъра.
     3. Запис с реален клик: „1 234,56“ → 1234.56, бройките, бележката; тялото
        е само action/date/fields/session — без валута, обект, created_by.
     4. Празен оборот с бройки → turnover null; празна бройка → без заявка.
     5. 409 (заета дата) → съобщението от сървъра на екрана.
     6. Редакция: ✏️ → стойностите във формата, датата заключена; запис →
        action edit с id и без date.
     7. Филтър по месец и Excel (SheetJS подменен) — само редовете на месеца.
     8. Мобилен изглед: картите ги има, правилото @media ги показва.
     9. Нула заявки към /rest/v1/online_turnover; всяка към функцията носи пропуска.

   МУТАЦИИ (ръчно, 03.12.2026 — всяка чупи поне една проверка, после върната):
     М1 oorSyncButton: `oorOk ? '' : 'none'` → `''` → пада „обект (403) — скрит“.
     М2 oorParse: махнато `.replace(',', '.')` → пада „1 234,56 → 1234.56“.
     М3 oorSubmit: при редакция payload = { id, date, fields } → пада „edit без date“.
     М4 oorVisible: без филтъра по месец → пада „само март“.

   Пускане:  node tests/online-oborot-tab.test.js .
*/
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks, realClick } = H;

const ADMIN = { id: 'u-ad', email: 'ad@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис', notify_groups: [] };
const TEO = { id: 'u-te', email: 'te@temax.bg', display_name: 'Теодор', role: 'accounting', store_name: 'Централен офис', notify_groups: ['online_oborot'] };
const ACC = { id: 'u-ac', email: 'ac@temax.bg', display_name: 'Счетоводител', role: 'accounting', store_name: 'Централен офис', notify_groups: ['co'] };
const MGR = { id: 'u-kr', email: 'kr@temax.bg', display_name: 'Мениджър КР', role: 'manager', store_name: 'Кърджали', notify_groups: [] };
const TODAY = '2026-12-03';
const ROWS = () => [
  { id: '11111111-1111-4111-8111-111111111111', date: '2026-12-02', currency: 'EUR', turnover: 3500.4, invoices: 40, ki_returns_cod: 2, refused_cod: 1, unconfirmed: 3, complaints: 0, note: 'Черен петък', created_by: 'Милена' },
  { id: '22222222-2222-4222-8222-222222222222', date: '2026-12-01', currency: 'EUR', turnover: null, invoices: 0, ki_returns_cod: 0, refused_cod: 0, unconfirmed: 5, complaints: 1, note: null, created_by: 'Милена' },
  { id: '33333333-3333-4333-8333-333333333333', date: '2026-03-10', currency: 'EUR', turnover: 2000, invoices: 20, ki_returns_cod: 1, refused_cod: 0, unconfirmed: 0, complaints: 0, note: null, created_by: 'Теодор' },
];

/* Емулацията на online-oborot-api — правото е като в handler.ts (canAccess). */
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
      if (b.action === 'me') return { status: 200, body: { ok: true, admin: user.role === 'admin', group: !!can, name: user.display_name, today: TODAY, currency: 'EUR' } };
      if (b.action === 'list') return { status: 200, body: { ok: true, from: b.from, to: b.to, today: TODAY, rows: rows.filter(r => r.date >= b.from && r.date <= b.to) } };
      if (b.action === 'save') {
        if (opts.conflict) return { status: 409, body: { ok: false, reason: 'conflict', message: 'За тази дата вече има въведен оборот — редактирай реда в списъка.' } };
        const r = Object.assign({ id: '44444444-4444-4444-8444-444444444444', date: b.date, currency: 'EUR', created_by: user.display_name }, b.fields);
        rows.unshift(r);
        return { status: 200, body: { ok: true, row: r } };
      }
      if (b.action === 'edit') {
        const r = rows.find(x => x.id === b.id);
        Object.assign(r, b.fields, { updated_by: user.display_name });
        return { status: 200, body: { ok: true, row: r } };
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
async function login(h) { h.w.setupTabsForRole(); await ticks(4); }
const tab = (h) => h.$('tab-online-oborot');
const visible = (el) => !!el && el.style.display !== 'none';
function setVal(h, id, v) { const el = h.$(id); el.value = v; return el; }
async function openTab(h) { realClick(h.w, tab(h), 'таб Онлайн магазин'); await ticks(6); }
function fillForm(h, f) {
  setVal(h, 'oor-turnover', f.turnover);
  ['invoices', 'ki_returns_cod', 'refused_cod', 'unconfirmed', 'complaints'].forEach(k => setVal(h, 'oor-' + k, f[k]));
  setVal(h, 'oor-note', f.note || '');
}
const FILL = { turnover: '1 234,56', invoices: '12', ki_returns_cod: '1', refused_cod: '0', unconfirmed: '2', complaints: '0', note: '  проба  ' };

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
    s.srv = server(MGR); /* сървърът вече вижда manager */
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

  section('2. Отваряне — реален клик по таба');
  const h = env(TEO); await login(h);
  await openTab(h);
  {
    const mod = h.$('mod-online-oborot');
    ok('контейнерът е показан', mod && mod.style.display === 'block');
    const list = h.api().filter(b => b.action === 'list');
    ok('list за годината на „днес“ от сървъра', list.length === 1 && list[0].from === '2026-01-01' && list[0].to === '2026-12-31');
    ok('датата по подразбиране = днес от сървъра', h.$('oor-date').value === TODAY && h.$('oor-date').getAttribute('max') === TODAY);
    const trs = mod.querySelectorAll('.oor-tbl tbody tr');
    ok('3 реда в таблицата', trs.length === 3, String(trs.length));
    ok('първият ред е най-новият (02.12.2026)', trs[0] && /02\.12\.2026/.test(trs[0].textContent));
    ok('празен оборот → „—“, бройките се виждат', /—/.test(trs[1].children[1].textContent) && trs[1].children[5].textContent === '5');
    ok('етикетите на бройките — като в таблицата на колегите',
      ['бр. фактури', 'бр. КИ/върнати пратки НП', 'бр. отказани поръчки НП', 'бр. непотвърдени', 'бр. постъпили рекламации']
        .every(l => mod.querySelector('.oor-tbl thead').textContent.indexOf(l) >= 0));
    ok('сбор: 5500,40 €', /5 500,40 €/.test(h.$('oor-sum').textContent), h.$('oor-sum').textContent);
  }

  section('3. Запис на нов ден — реален клик');
  {
    fillForm(h, FILL);
    const n0 = h.api().length;
    realClick(h.w, h.$('oor-save'), 'Запази'); await ticks(6);
    const saves = h.api().slice(n0).filter(b => b.action === 'save');
    ok('една заявка save', saves.length === 1);
    const b = saves[0] || {};
    ok('1 234,56 → 1234.56', b.fields && b.fields.turnover === 1234.56, JSON.stringify(b.fields));
    ok('бройките са числа', b.fields && b.fields.invoices === 12 && b.fields.ki_returns_cod === 1 && b.fields.refused_cod === 0 && b.fields.unconfirmed === 2 && b.fields.complaints === 0);
    ok('бележката е изпратена (сървърът я подрязва)', b.fields && /проба/.test(b.fields.note));
    ok('дата = днес', b.date === TODAY);
    ok('тялото: само action / session / date / fields', JSON.stringify(Object.keys(b).sort()) === JSON.stringify(['action', 'date', 'fields', 'session']), Object.keys(b).join(','));
    ok('fields: без currency / store_name / created_by', b.fields && !('currency' in b.fields) && !('store_name' in b.fields) && !('created_by' in b.fields));
    ok('след записа — нов list', h.api().slice(n0).some(x => x.action === 'list'));
    ok('новият ред е в таблицата', h.$('mod-online-oborot').querySelectorAll('.oor-tbl tbody tr').length === 4);
    ok('тост за успех', h.calls.toast.some(t => /записан/.test(t)));
  }

  section('4. Празен оборот с бройки — да; празна бройка — не');
  {
    const e = env(ADMIN); await login(e); await openTab(e);
    fillForm(e, Object.assign({}, FILL, { turnover: '' }));
    realClick(e.w, e.$('oor-save'), 'Запази'); await ticks(6);
    const s = e.api().filter(b => b.action === 'save');
    ok('празен оборот → turnover null', s.length === 1 && s[0].fields.turnover === null);
    const f = env(ADMIN); await login(f); await openTab(f);
    fillForm(f, Object.assign({}, FILL, { refused_cod: '' }));
    const n0 = f.api().length;
    realClick(f.w, f.$('oor-save'), 'Запази'); await ticks(4);
    ok('празна бройка → без заявка', f.api().length === n0);
    ok('празна бройка → грешка на екрана', f.$('oor-err').style.display === 'block' && /отказани поръчки/.test(f.$('oor-err').textContent));
    fillForm(f, Object.assign({}, FILL, { turnover: '12,5abc' }));
    realClick(f.w, f.$('oor-save'), 'Запази'); await ticks(4);
    ok('нечислов оборот → без заявка', f.api().length === n0);
    fillForm(f, Object.assign({}, FILL, { invoices: '1,5' }));
    realClick(f.w, f.$('oor-save'), 'Запази'); await ticks(4);
    ok('дробна бройка → без заявка (oorValidate)', f.api().length === n0 && /фактури/.test(f.$('oor-err').textContent));
  }

  section('5. Заета дата → 409');
  {
    const c = env(ADMIN, { conflict: true }); await login(c); await openTab(c);
    fillForm(c, FILL);
    realClick(c.w, c.$('oor-save'), 'Запази'); await ticks(6);
    ok('съобщението от сървъра на екрана', /вече има въведен оборот/.test(c.$('oor-err').textContent));
    ok('формата остава попълнена', c.$('oor-turnover').value === '1 234,56');
  }

  section('6. Редакция на минал ден — реален клик');
  {
    const row = h.$('mod-online-oborot').querySelector('.oor-tbl tr[data-date="2026-12-01"]');
    realClick(h.w, row.querySelector('.oor-edit'), '✏️ 01.12'); await ticks(2);
    ok('формата е за редакция', /Редакция — 01\.12\.2026/.test(h.$('oor-form').textContent));
    ok('датата е заключена', h.$('oor-date').disabled === true && h.$('oor-date').value === '2026-12-01');
    ok('празен оборот → празно поле', h.$('oor-turnover').value === '');
    ok('бройките са попълнени', h.$('oor-unconfirmed').value === '5' && h.$('oor-complaints').value === '1');
    setVal(h, 'oor-turnover', '99,9');
    const n0 = h.api().length;
    realClick(h.w, h.$('oor-save'), 'Запази промяната'); await ticks(6);
    const ed = h.api().slice(n0).filter(b => b.action === 'edit');
    ok('една заявка edit', ed.length === 1);
    ok('edit без date, с id', ed[0] && !('date' in ed[0]) && ed[0].id === '22222222-2222-4222-8222-222222222222');
    ok('edit: новият оборот', ed[0] && ed[0].fields.turnover === 99.9);
    ok('след записа формата е пак за нов ден', !h.$('oor-date').disabled && /Оборот за деня/.test(h.$('oor-form').textContent));
    ok('таблицата показва новата сума', /99,90/.test(h.$('mod-online-oborot').querySelector('.oor-tbl tr[data-date="2026-12-01"]').textContent));
    /* Откажи */
    realClick(h.w, h.$('mod-online-oborot').querySelector('.oor-edit'), '✏️'); await ticks(2);
    realClick(h.w, Array.from(h.$('oor-form').querySelectorAll('button')).find(b => /Откажи/.test(b.textContent)), 'Откажи'); await ticks(2);
    ok('„Откажи“ → формата за нов ден', !h.$('oor-date').disabled);
  }

  section('7. Филтър по месец и Excel');
  {
    const sel = h.$('oor-month');
    sel.value = '03';
    new h.w.Function(sel.getAttribute('onchange')).call(sel);
    const trs = h.$('mod-online-oborot').querySelectorAll('.oor-tbl tbody tr');
    ok('само март', trs.length === 1 && trs[0].getAttribute('data-date') === '2026-03-10', String(trs.length));
    let aoa = null, file = null;
    h.w.XLSX = { utils: { book_new: () => ({}), aoa_to_sheet: (x) => { aoa = x; return {}; }, book_append_sheet: () => {} }, writeFile: (wb, f) => { file = f; } };
    realClick(h.w, h.$('oor-xlsx'), 'Excel'); await ticks(1);
    ok('Excel: заглавие + 1 ред', aoa && aoa.length === 2, aoa && String(aoa.length));
    ok('Excel: колоните с етикетите', aoa && aoa[0].indexOf('бр. КИ/върнати пратки НП') >= 0 && aoa[0][3] === 'Оборот');
    ok('Excel: числата са числа', aoa && aoa[1][3] === 2000 && aoa[1][4] === 20);
    ok('Excel: име на файла', file === 'online-oborot-2026-03.xlsx', file);
    sel.value = '';
    new h.w.Function(sel.getAttribute('onchange')).call(sel);
    ok('„Всички“ → пак всички', h.$('mod-online-oborot').querySelectorAll('.oor-tbl tbody tr').length === 4);
  }

  section('8. Мобилен изглед');
  {
    const mod = h.$('mod-online-oborot');
    ok('картите ги има (по една на ден)', mod.querySelectorAll('.oor-cards .oor-c').length === 4);
    ok('@media: таблицата скрита, картите видими', /@media \(max-width:700px\)\{#mod-online-oborot \.oor-tblwrap\{display:none;\}#mod-online-oborot \.oor-cards\{display:block;\}/.test(mod.innerHTML));
    ok('полетата за числа — цифрова клавиатура', h.$('oor-turnover').getAttribute('inputmode') === 'decimal' && h.$('oor-invoices').getAttribute('inputmode') === 'numeric');
  }

  section('9. Нищо през /rest/v1/online_turnover');
  {
    const all = [h].concat([]).map(x => x.urls).reduce((a, b) => a.concat(b), []);
    ok('нула заявки към /rest/v1/online_turnover', !all.some(u => /\/rest\/v1\/online_turnover/.test(u)));
    ok('заявките към функцията са ' + h.api().length + ' и всички с пропуска', h.api().length > 3 && h.api().every(b => b.session === 'p.s'));
    ok('адресът е /functions/v1/online-oborot-api', all.filter(u => /online-oborot-api/.test(u)).length === h.api().length);
  }

  report();
})();
