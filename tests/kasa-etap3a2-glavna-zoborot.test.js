/* Каса, етап 3а-2 (09.12.2026, сесия kasa-etap3a2): Главна каса (W4–W6) и
   Равнение (W8–W10) пишат САМО през kasa-api — glavna_save / glavna_confirm /
   glavna_unlock, zoborot_save / zoborot_confirm / zoborot_unlock. Затварянето
   на върнатия ден (W3) е част от report_confirm на сървъра — браузърът само
   показва day_close.failed с червен toast.

   Шпион на fetch на ВЪНШНО ниво (вижда и заявките, които harness-ът обслужва):
   нито един POST / PATCH към /rest/v1/kasa_glavna, /rest/v1/kasa_zoborot и
   /rest/v1/kasa_reports при истински клик.

   Покрива (за двете):
     1. Нов запис (няма ред) → *_save без id; полетата — ТОЧНО белият списък
        на сървъра (чете се от handler.ts — не преписан тук); без store_name /
        status; маркерът data-portal-dirty пада след успеха.
     2. Редакция (има ред, вкл. върнат) → *_save с id.
     3. Двоен клик по „Запази“ → една заявка.
     4. Грешка → червен toast с причината, полетата остават попълнени и
        маркирани, ключалката е свалена (втори опит тръгва).
     5. ✅ Потвърди → *_confirm {id} (без кой / кога / статус); двоен клик →
        една заявка; грешка → червен toast.
     6. 🔓 Разключи (admin / accounting) → *_unlock {id}; двоен клик; грешка.
     7. W3: report_confirm с day_close.failed → червен toast „НЕ се
        затвориха“ с документа и причината; с closed → без предупреждение;
        браузърът не пише в kasa_glavna / kasa_zoborot.

   Пускане:  node tests/kasa-etap3a2-glavna-zoborot.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks, realClick, dayOffset } = H;

const ROOT = path.resolve(process.argv[2] || '.');
const KR = 'Кърджали', CO = 'Централен офис';
const MGR = { id: 'u-kr', email: 'kr@temax.bg', display_name: 'Мениджър КР', role: 'manager', store_name: KR };
const ADMIN = { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: CO };
const ACC = { id: 'u-acc', email: 'acc@temax.bg', display_name: 'Счетоводство', role: 'accounting', store_name: CO };
const Y = dayOffset(-1);                       /* работният ден на Каса = вчера */
const GID = '33333333-3333-4333-8333-333333333333';
const ZID = '44444444-4444-4444-8444-444444444444';
const RID = '55555555-5555-4555-8555-555555555555';

/* Белият списък — от СЪРВЪРА (handler.ts), за да не се разминат двете. */
const HANDLER = fs.readFileSync(path.join(ROOT, 'supabase/functions/kasa-api/handler.ts'), 'utf8');
function constList(name) {
  const m = new RegExp('const ' + name + '\\s*=\\s*\\[([\\s\\S]*?)\\]').exec(HANDLER);
  return m ? (m[1].match(/"([a-z0-9_]+)"/g) || []).map(s => s.slice(1, -1)) : [];
}
const DENOMS = constList('DENOM_COLS');
const GL_WL = ['date'].concat(DENOMS, constList('GLAVNA_NUM_FIELDS')).sort().join(',');
const ZO_WL = ['date'].concat(constList('ZOBOROT_NUM_FIELDS')).sort().join(',');

function env(opts) {
  opts = opts || {};
  const DB = { kasa_glavna: (opts.glavna || []).map(r => Object.assign({}, r)), kasa_zoborot: (opts.zoborot || []).map(r => Object.assign({}, r)),
    kasa_reports: (opts.reports || []).map(r => Object.assign({}, r)) };
  const h = boot({
    modules: ['transport.js', 'client-orders.js', 'kasa.js', 'kasa-docs.js', 'daily-turnover.js', 'history.js', 'notifications.js'],
    user: Object.assign({}, opts.user || MGR),
    confirm: opts.confirm === undefined ? true : opts.confirm,
    data: {
      app_settings: [],
      kasa_reports: DB.kasa_reports, kasa_glavna: DB.kasa_glavna, kasa_zoborot: DB.kasa_zoborot, kasa_documents: [],
      kasa_storno: [], kasa_storno_items: [], daily_turnover: [], stores: [{ name: KR }],
      transport_orders: [], client_orders: [], loading_lists: [], loading_list_items: [], transfers: [], transfer_cargo: []
    }
  });
  const w = h.w;
  w.currentSession = 'sess-ok';
  w.transportOrders = []; w.clientOrders = [];
  const spy = { all: [], api: [], reply: opts.reply || {}, hold: null };
  const inner = w.fetch;
  const res = o => ({ ok: o.status < 400, status: o.status, json: () => Promise.resolve(o.body), text: () => Promise.resolve(JSON.stringify(o.body)) });
  /* Сървърът в паметта: прилага записа в DB, за да покаже презареждането новия статус. */
  function serve(b) {
    const gl = b.action.indexOf('glavna') === 0;
    const tbl = b.action === 'report_confirm' ? 'kasa_reports' : (gl ? 'kasa_glavna' : 'kasa_zoborot');
    const op = b.action.split('_')[1];
    const rows = DB[tbl];
    let cur = rows.find(r => r.id === b.id);
    if (b.action === 'report_confirm') {
      if (cur) Object.assign(cur, { status: 'confirmed', confirmed_by: 'Подпис от сървъра' });
      return { status: 200, body: { ok: true, id: b.id, store: KR, date: Y, status: 'confirmed', day_close: null } };
    }
    if (op === 'save') {
      if (!cur) cur = rows.find(r => r.store_name === w.currentUser.store_name && r.date === b.fields.date);
      if (cur) Object.assign(cur, b.fields, { status: 'draft' });
      else { cur = Object.assign({ id: 'new-' + rows.length, store_name: w.currentUser.store_name }, b.fields, { status: 'draft' }); rows.push(cur); }
      return { status: 200, body: { ok: true, id: cur.id, store: cur.store_name, date: cur.date, mode: b.id ? 'update' : 'insert', status: 'draft' } };
    }
    if (op === 'confirm') { if (cur) Object.assign(cur, { status: 'confirmed', confirmed_by: 'Подпис от сървъра' }); }
    else if (cur) Object.assign(cur, { status: 'draft', confirmed_by: null });
    return { status: 200, body: { ok: true, id: b.id, store: cur && cur.store_name, date: cur && cur.date, status: cur && cur.status } };
  }
  w.fetch = function (url, init) {
    const u = String(url);
    const method = ((init && init.method) || 'GET').toUpperCase();
    spy.all.push({ method: method, url: u });
    if (u.indexOf('/functions/v1/kasa-api') >= 0) {
      const body = JSON.parse(init.body);
      if (/^(glavna|zoborot)_/.test(body.action) || body.action === 'report_confirm') {
        spy.api.push(body);
        let out;
        if (spy.reply[body.action]) out = spy.reply[body.action](body, spy.api.filter(c => c.action === body.action).length);
        if (!out) out = serve(body);
        const r = res(out);
        return spy.hold ? spy.hold.then(() => r) : Promise.resolve(r);
      }
    }
    return inner.apply(this, arguments);
  };
  const t0 = w.toast;
  h.toastC = [];
  w.toast = function (m, c) { h.toastC.push({ m: String(m), c: String(c || '') }); return t0.apply(this, arguments); };
  h.spy = spy; h.DB = DB;
  return h;
}
async function settle(n) { for (let i = 0; i < (n || 20); i++) await ticks(); }
const forbidden = h => h.spy.all.filter(c => c.method !== 'GET' && /\/rest\/v1\/kasa_(glavna|zoborot|reports)/.test(c.url));
const acts = (h, a) => h.spy.api.filter(c => c.action === a);
const root = h => h.doc.getElementById('mod-kasa');
const findBtn = (r, txt) => Array.from(r.querySelectorAll('button')).find(b => b.textContent.indexOf(txt) >= 0);
const toasts = h => JSON.stringify(h.toastC.map(t => t.m));
const redToast = (h, re) => h.toastC.some(t => re.test(t.m) && /dc2626/i.test(t.c));
const portalDirty = h => !!root(h).querySelector('[data-portal-dirty]');
const set = (h, id, v) => { const el = h.doc.getElementById(id); if (el) { el.value = String(v); el.dispatchEvent(new h.w.Event('input', { bubbles: true })); } return !!el; };

async function openTab(h, tab) {
  h.w.kasaTab(tab);
  await settle();
  return root(h);
}
const K = {
  glavna: { tab: 'glavna', WL: GL_WL, id: GID, name: 'Главна каса', fill: h => { set(h, 'gl-bills_100', 2); set(h, 'gl-sap', '150.5'); set(h, 'gl-slujebno', '0'); },
    field: 'gl-sap', fieldVal: '150.5', saved: /Главна каса е запазена/, savedErr: /Главна каса НЕ е запазена: /,
    confErr: /Главна каса НЕ е потвърдена: /, unlErr: /Главна каса НЕ е разключена: / },
  zoborot: { tab: 'zoborot', WL: ZO_WL, id: ZID, name: 'Равнение', fill: h => { set(h, 'zf-cash_eur', '100'); set(h, 'zf-card_eur', '50'); set(h, 'zf-fu1_gross', '150'); },
    field: 'zf-cash_eur', fieldVal: '100', saved: /Равнението е запазено/, savedErr: /Равнението НЕ е запазено: /,
    confErr: /Равнението НЕ е потвърдено: /, unlErr: /Равнението НЕ е разключено: / },
};
const docRow = (kind, over) => Object.assign({ id: K[kind].id, store_name: KR, date: Y, status: 'draft', confirmed_by: null }, over || {});

(async function main() {
  ok('белият списък е прочетен от handler.ts', DENOMS.length === 15 && GL_WL.split(',').length === 20 && ZO_WL.split(',').length === 19, GL_WL + ' | ' + ZO_WL);

  for (const kind of ['glavna', 'zoborot']) {
    const k = K[kind], save = kind + '_save', confirm = kind + '_confirm', unlock = kind + '_unlock';

    /* ─────────────────────────────────────────────── */
    section(k.name + ' 1. Нов запис → ' + save + ' без id; белият списък; маркерът пада');
    {
      const h = env();
      const r = await openTab(h, k.tab);
      k.fill(h);
      ok('въвеждането маркира формата (data-portal-dirty)', portalDirty(h));
      realClick(h.w, findBtn(r, 'Запази'), 'Запази');
      await settle();
      const s = acts(h, save);
      ok(save + ' — веднъж, без id, с пропуска', s.length === 1 && !('id' in s[0]) && s[0].session === 'sess-ok', JSON.stringify(s.map(x => x.id)));
      const b = s[0] || {};
      const keys = Object.keys(b.fields || {}).sort().join(',');
      ok('… полетата — точно белият списък на сървъра', keys === k.WL, keys);
      ok('… без store_name / status / confirmed_* никъде в тялото', !/store_name|"status"|confirmed_/.test(JSON.stringify(b)), JSON.stringify(b));
      const f = b.fields || {};
      if (kind === 'glavna') ok('… числата: купюри, SAP, разлика по екрана', f.bills_100 === 2 && f.sap_balance === 150.5 && f.counted_cash === 200 && f.razlika === 49.5 && f.date === Y, JSON.stringify(f));
      else ok('… числата: ПОС без банков път, ФУ, разлика', f.cash_eur === 100 && f.pos_no_bank === 150 && f.fu_total_net === 150 && f.razlika === 0 && f.date === Y, JSON.stringify(f));
      ok('toast за успех', k.saved.test(toasts(h)), toasts(h));
      ok('след успеха маркерът data-portal-dirty падна (формата е пре-рендирана)', !portalDirty(h));
      ok('редът е в базата (презареждането го показва)', h.DB['kasa_' + kind].length === 1 && h.DB['kasa_' + kind][0].status === 'draft');
      ok('0 POST/PATCH към /rest/v1/kasa_glavna|kasa_zoborot|kasa_reports', forbidden(h).length === 0, JSON.stringify(forbidden(h)));
      h.close();
    }

    section(k.name + ' 2. Редакция на върнат → ' + save + ' с id');
    {
      const h = env({ [kind]: [docRow(kind, { status: 'returned', return_reason: 'грешка' })] });
      const r = await openTab(h, k.tab);
      ok('върнатото се редактира (има „Запази“)', !!findBtn(r, 'Запази'));
      k.fill(h);
      realClick(h.w, findBtn(r, 'Запази'), 'Запази');
      await settle();
      const s = acts(h, save);
      ok(save + ' с id на реда', s.length === 1 && s[0].id === k.id, JSON.stringify(s.map(x => x.id)));
      ok('… без store_name в тялото', !/store_name/.test(JSON.stringify(s[0] || {})));
      ok('0 POST/PATCH към /rest/v1', forbidden(h).length === 0, JSON.stringify(forbidden(h)));
      h.close();
    }

    section(k.name + ' 3. Двоен клик по „Запази“ → една заявка');
    {
      const h = env();
      const r = await openTab(h, k.tab);
      k.fill(h);
      let release; h.spy.hold = new Promise(x => { release = x; });
      const b = findBtn(r, 'Запази');
      realClick(h.w, b, 'Запази 1'); realClick(h.w, b, 'Запази 2');
      await settle(4);
      ok('една заявка', acts(h, save).length === 1, String(acts(h, save).length));
      h.spy.hold = null; release(); await settle();
      ok('и след отговора — пак една', acts(h, save).length === 1);
      h.close();
    }

    section(k.name + ' 4. Грешка → червен toast; полетата остават; ключалката е свалена');
    {
      const h = env({ reply: { [save]: () => ({ status: 409, body: { ok: false, reason: 'locked', message: 'Заключено от сървъра' } }) } });
      const r = await openTab(h, k.tab);
      k.fill(h);
      realClick(h.w, findBtn(r, 'Запази'), 'Запази');
      await settle();
      ok('червен toast с причината', redToast(h, new RegExp(k.savedErr.source + 'Заключено от сървъра')), toasts(h));
      ok('… без toast за успех', !k.saved.test(toasts(h)));
      const el = h.doc.getElementById(k.field);
      ok('… полето е още попълнено', !!el && el.value === k.fieldVal, el && el.value);
      ok('… формата е още маркирана (data-portal-dirty)', portalDirty(h));
      ok('… без резервен запис през /rest/v1', forbidden(h).length === 0, JSON.stringify(forbidden(h)));
      realClick(h.w, findBtn(root(h), 'Запази'), 'Запази пак');
      await settle();
      ok('… втори опит тръгва (ключалката е свалена)', acts(h, save).length === 2);
      h.close();
    }

    section(k.name + ' 5. ✅ Потвърди → ' + confirm + ' {id}; двоен клик; грешка');
    {
      const h = env({ [kind]: [docRow(kind)] });
      const r = await openTab(h, k.tab);
      let release; h.spy.hold = new Promise(x => { release = x; });
      const b = findBtn(r, 'Потвърди');
      ok('бутонът „Потвърди“ е там', !!b);
      realClick(h.w, b, 'Потвърди 1'); realClick(h.w, b, 'Потвърди 2');
      await settle(4);
      ok('двоен клик → една заявка', acts(h, confirm).length === 1, String(acts(h, confirm).length));
      h.spy.hold = null; release(); await settle();
      const c = acts(h, confirm)[0] || {};
      ok(confirm + ' — само {id} (без кой / кога / статус)', c.id === k.id && !/confirmed_|status|fields/.test(JSON.stringify(c)), JSON.stringify(c));
      ok('след потвърждението „Запази“ го няма (заключено)', !findBtn(root(h), 'Запази'));
      ok('0 POST/PATCH към /rest/v1', forbidden(h).length === 0, JSON.stringify(forbidden(h)));
      h.close();

      const h2 = env({ [kind]: [docRow(kind)], reply: { [confirm]: () => ({ status: 409, body: { ok: false, reason: 'changed', message: 'Променено междувременно' } }) } });
      const r2 = await openTab(h2, k.tab);
      realClick(h2.w, findBtn(r2, 'Потвърди'), 'Потвърди');
      await settle();
      ok('грешка → червен toast с причината', redToast(h2, new RegExp(k.confErr.source + 'Променено междувременно')), toasts(h2));
      ok('… без резервен PATCH', forbidden(h2).length === 0, JSON.stringify(forbidden(h2)));
      realClick(h2.w, findBtn(root(h2), 'Потвърди'), 'Потвърди пак');
      await settle();
      ok('… ключалката е свалена', acts(h2, confirm).length === 2);
      h2.close();
    }

    section(k.name + ' 6. 🔓 Разключи → ' + unlock + ' {id}; двоен клик; грешка');
    {
      for (const who of [ADMIN, ACC]) {
        /* Обектът на страницата е на потребителя (currentUser.store_name) — както днес. */
        const h = env({ user: who, [kind]: [docRow(kind, { store_name: who.store_name, status: 'confirmed', confirmed_by: 'Х' })] });
        const r = await openTab(h, k.tab);
        let release; h.spy.hold = new Promise(x => { release = x; });
        const b = findBtn(r, 'Разключи');
        ok(who.role + ': бутонът „Разключи“ е там', !!b);
        realClick(h.w, b, 'Разключи 1'); realClick(h.w, b, 'Разключи 2');
        await settle(4);
        ok(who.role + ': двоен клик → една заявка', acts(h, unlock).length === 1, String(acts(h, unlock).length));
        h.spy.hold = null; release(); await settle();
        const u = acts(h, unlock)[0] || {};
        ok(who.role + ': ' + unlock + ' — само {id}', u.id === k.id && !/confirmed_|status/.test(JSON.stringify(u)), JSON.stringify(u));
        ok(who.role + ': 0 POST/PATCH към /rest/v1', forbidden(h).length === 0, JSON.stringify(forbidden(h)));
        h.close();
      }
      const h2 = env({ user: ADMIN, [kind]: [docRow(kind, { store_name: CO, status: 'confirmed' })],
        reply: { [unlock]: () => ({ status: 403, body: { ok: false, reason: 'forbidden', message: 'Нямате достъп до касовите данни.' } }) } });
      const r2 = await openTab(h2, k.tab);
      realClick(h2.w, findBtn(r2, 'Разключи'), 'Разключи');
      await settle();
      ok('грешка → червен toast с причината', redToast(h2, new RegExp(k.unlErr.source + 'Нямате достъп')), toasts(h2));
      ok('… без резервен PATCH', forbidden(h2).length === 0);
      h2.close();
    }
  }

  /* ─────────────────────────────────────────────── */
  section('W3. Потвърден ПОС отчет на върнат ден — затварянето е на сървъра');
  {
    const R0 = { id: RID, store_name: KR, date: Y, pos_number: 1, kasa_number: 1, cashier_name: 'Мария', status: 'draft',
      total_turnover: 100, cash_turnover: 100, card_turnover: 0, storna_total: 0, counted_cash: 100, razlika: 0,
      returned_at: Y + 'T09:00:00Z', confirmed_at: null, confirmed_by: null };
    const runW3 = async (dayClose) => {
      const h = env({ reports: [R0], glavna: [docRow('glavna', { status: 'returned' })], zoborot: [docRow('zoborot', { status: 'returned' })],
        reply: { report_confirm: () => ({ status: 200, body: { ok: true, id: RID, store: KR, date: Y, status: 'confirmed', day_close: dayClose } }) } });
      h.w.kasaView = 'pos'; h.w.loadKasa(); await settle();
      const r = root(h);
      realClick(h.w, findBtn(r, 'Потвърди'), 'Потвърди');
      await settle(30);
      return h;
    };
    const h = await runW3({ closed: { glavna: 0, zoborot: 1 }, failed: ['Главна каса (column does not exist)'] });
    ok('report_confirm — една заявка {id}', acts(h, 'report_confirm').length === 1 && acts(h, 'report_confirm')[0].id === RID);
    ok('провал в day_close → червен toast с документа и причината', redToast(h, /НЕ се затвориха: Главна каса \(column does not exist\)/), toasts(h));
    ok('… и пак „потвърден и заключен“ (отчетът е потвърден)', /потвърден и заключен/.test(toasts(h)));
    ok('браузърът не пише в kasa_glavna / kasa_zoborot / kasa_reports', forbidden(h).length === 0, JSON.stringify(forbidden(h)));
    h.close();

    const h2 = await runW3({ closed: { glavna: 1, zoborot: 1 }, failed: [] });
    ok('затворено → без предупреждение', !/НЕ се затвориха/.test(toasts(h2)), toasts(h2));
    ok('… 0 записа към /rest/v1', forbidden(h2).length === 0, JSON.stringify(forbidden(h2)));
    h2.close();

    const h3 = await runW3(null);
    ok('day_close: null (денят не е преподаден) → без предупреждение', !/НЕ се затвориха/.test(toasts(h3)) && /потвърден и заключен/.test(toasts(h3)), toasts(h3));
    h3.close();
  }

  section('Код: kasa.js не пише с публичния ключ в главна / равнение и няма kasaCloseReturnedDay');
  {
    const src = fs.readFileSync(path.join(ROOT, 'kasa.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    ok('няма sbPatch/sbPost/kasaUpsert към kasa_glavna / kasa_zoborot', !/\b(sbPatch|sbPost|sbPostReturn|kasaUpsert)\(\s*'kasa_(glavna|zoborot)'/.test(src));
    ok('няма суров fetch към /kasa_zoborot', !/fetch\(\s*API\s*\+\s*'\/kasa_/.test(src));
    ok('kasaCloseReturnedDay и kasaUpsert ги няма', !/function kasaCloseReturnedDay|function kasaUpsert/.test(src));
  }

  report();
})();
