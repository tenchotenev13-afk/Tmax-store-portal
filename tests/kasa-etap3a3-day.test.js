/* Каса, етап 3а-3 (09.12.2026, сесия kasa-etap3a3): „📤 Изпрати за проверка
   към счетоводство“ (W19, markReady) и „↩ Върни за корекция“ (W20,
   returnKasaForRevision) пишат САМО през kasa-api — day_mark_ready {date} и
   day_return {store, date, reason}. С това в Каса не остава запис от
   браузъра с публичния ключ.

   Шпион на fetch на ВЪНШНО ниво (вижда и заявките, които harness-ът обслужва):
   нито един POST / PATCH към /rest/v1/kasa_reports, kasa_glavna, kasa_zoborot
   при истински клик.

   Покрива:
     1. 📤 истински клик → една day_mark_ready САМО с датата (без обект, без
        кой / кога); зелено; „Изпратено…“ след презареждането.
     2. Двоен клик → една заявка; ключалката пада след отговора.
     3. Сървърът връща failed → червено с кой ПОС и защо, без зелено.
     4. Грешка (409) → червено с причината; втори клик тръгва.
     5. pending от сървъра → оранжево поименно (вкл. върнатия).
     6. Без потвърден в браузъра → заявка няма, червено с изброените (както
        днес); admin (ЦО) — само своя обект.
     7. ↩ истински клик в прозореца „Детайлен преглед“ (prompt → opener) →
        една day_return {store, date, reason}; успех → оранжев toast.
     8. Отказ / празна причина → заявка няма; двоен опит → една заявка.
     9. Грешка → червено „Връщането НЕ мина“ с причината, без успех;
        ключалката пада.
    10. Бутонът ↩ — само admin / accounting (manager не го вижда).
    11. Миграцията kasa-day-return-schema.sql: SECURITY INVOKER, EXECUTE само
        за service_role, трите таблици в една функция, без confirmed_at в
        kasa_zoborot; rollback-ът я маха.

   CI (Linux) падаше на секция 2 от 09.12 до 14.12.2026: openPos() не чакаше
   setTimeout(initKasaDocsView, 50) от renderKasa() и той подменяше бутона
   между двата клика. Сега openPos() чака, докато бутонът спре да се
   подменя — подробно при openPos() (сесия ci-kasa-day-flaky).

   Пускане:  node tests/kasa-etap3a3-day.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks, realClick, dayOffset } = H;

const ROOT = path.resolve(process.argv[2] || '.');
const KR = 'Кърджали', CO = 'Централен офис';
const MGR = { id: 'u-kr', email: 'kr@temax.bg', display_name: 'Мениджър КР', role: 'manager', store_name: KR };
const ADMIN = { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: CO };
const ACC = { id: 'u-acc', email: 'acc@temax.bg', display_name: 'Счетоводство', role: 'accounting', store_name: CO };
const Y = dayOffset(-1);                       /* работният ден на Каса = вчера */

function rep(id, n, status, extra) {
  return Object.assign({ id: id, store_name: KR, date: Y, pos_number: n, kasa_number: n, cashier_name: 'Касиер ' + n,
    status: status, total_turnover: 100, cash_turnover: 100, card_turnover: 0, storna_total: 0, counted_cash: 100, razlika: 0,
    ready_at: null, ready_by: null }, extra || {});
}

function env(opts) {
  opts = opts || {};
  const DB = { kasa_reports: (opts.reports || []).map(r => Object.assign({}, r)) };
  const h = boot({
    modules: ['transport.js', 'client-orders.js', 'kasa.js', 'kasa-docs.js', 'daily-turnover.js', 'history.js', 'notifications.js'],
    user: Object.assign({}, opts.user || MGR),
    data: {
      app_settings: [],
      kasa_reports: DB.kasa_reports, kasa_glavna: [], kasa_zoborot: [], kasa_documents: [],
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
  /* Сървърът в паметта: прилага записа в DB, за да покаже презареждането новото. */
  function serve(b) {
    if (b.action === 'day_mark_ready') {
      const day = DB.kasa_reports.filter(r => r.store_name === w.currentUser.store_name && r.date === b.date);
      const conf = day.filter(r => r.status === 'confirmed');
      const at = new Date().toISOString();
      conf.forEach(r => Object.assign(r, { ready_at: at, ready_by: 'Подпис от сървъра' }));
      return { status: 200, body: { ok: true, store: w.currentUser.store_name, date: b.date, ready_at: at, ready_by: 'Подпис от сървъра',
        sent: conf.map(r => r.id), failed: [],
        pending: day.filter(r => r.status === 'draft' || r.status === 'returned').map(r => ({ id: r.id, pos_number: r.pos_number, cashier_name: r.cashier_name, status: r.status })) } };
    }
    /* day_return */
    DB.kasa_reports.filter(r => r.store_name === b.store && r.date === b.date)
      .forEach(r => Object.assign(r, { status: 'returned', return_reason: b.reason, returned_by: 'Подпис от сървъра', ready_at: null, ready_by: null }));
    return { status: 200, body: { ok: true, store: b.store, date: b.date, status: 'returned', returned: { reports: 1, glavna: 1, zoborot: 1 } } };
  }
  w.fetch = function (url, init) {
    const u = String(url);
    const method = ((init && init.method) || 'GET').toUpperCase();
    spy.all.push({ method: method, url: u });
    if (u.indexOf('/functions/v1/kasa-api') >= 0) {
      const body = JSON.parse(init.body);
      if (/^day_/.test(body.action)) {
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
const ALL_FORBIDDEN = [];
const forbidden = h => h.spy.all.filter(c => c.method !== 'GET' && /\/rest\/v1\/kasa_(glavna|zoborot|reports)/.test(c.url));
const acts = (h, a) => h.spy.api.filter(c => c.action === a);
const toasts = h => JSON.stringify(h.toastC.map(t => t.m));
const isRed = t => /dc2626/i.test(t.c);
const redToast = (h, re) => h.toastC.some(t => re.test(t.m) && isRed(t));
function closeH(h) { forbidden(h).forEach(c => ALL_FORBIDDEN.push(c)); h.close(); }

/* Таб „ПОС отчети“ на работния ден с бутона „📤 Изпрати…“. */
async function openPos(h) {
  h.w.kasaSetDate(Y);
  h.w.kasaView = 'pos';
  h.w.kasaReports = JSON.parse(JSON.stringify(h.DB.kasa_reports));
  h.w.renderKasa();
  h.w.initKasaDocsView();
  await settle(4);
  /* CI „test“ червен от 09.12.2026 (сесия ci-kasa-day-flaky): renderKasa()
     насрочва setTimeout(initKasaDocsView, 50) (kasa.js), а той подменя
     #k-btn-mark-ready с нов, незаключен бутон. На Windows settle(4) =
     4 × setTimeout(0) при ~15.6 ms резолюция ≈ 62 ms > 50 и минаваше; на
     Linux е ~4 ms, таймерът пада между двата клика в секция 2 и „бутонът е
     заключен“ гледа новия елемент. Чакаме, докато бутонът спре да се
     подменя (същият елемент след afterReload()), и чак тогава тестът
     кликва. Кодът на портала е правилен — kasaLock заключва синхронно. */
  let prev = sendBtn(h);
  for (let i = 0; i < 20; i++) {
    await afterReload();
    const cur = sendBtn(h);
    if (cur === prev) return;
    prev = cur;
  }
  throw new Error('openPos: #k-btn-mark-ready не спира да се подменя');
}
const sendBtn = h => h.doc.getElementById('k-btn-mark-ready');
async function afterReload() { await settle(10); await new Promise(r => setTimeout(r, 120)); }

/* „Детайлен преглед“ — window.open с празен прозорец; събира написаното. */
function stubWindowOpen(h) {
  const box = { html: '', opened: 0 };
  h.w.open = function () {
    box.opened++;
    /* head.innerHTML — второто писане преписва <head> от първото (стиловете). */
    const head = { get innerHTML() { const m = /<head>([\s\S]*?)<\/head>/.exec(box.html); return m ? m[1] : ''; } };
    return { closed: false, close: function () { this.closed = true; },
      document: { write: s => { box.html += s; }, open: () => { box.html = ''; }, close: () => {}, head: head, body: box.body = {} } };
  };
  return box;
}
/* Генерираният HTML — в отделен JSDOM със скриптовете му; prompt → reason;
   window.opener → порталът. */
function popup(h, html, reason) {
  const pd = new JSDOM(html, { runScripts: 'dangerously', url: 'https://example.org/detail',
    beforeParse: win => { win.prompt = () => reason; win.opener = h.w; win.close = () => { pd.closedByScript = true; }; } });
  return pd;
}
const retBtn = pd => Array.from(pd.window.document.querySelectorAll('button')).find(b => b.textContent.indexOf('Върни за корекция') >= 0);
async function openDetail(h, store) {
  const box = stubWindowOpen(h);
  h.w.openKasaDetail(store || KR, Y);
  await settle(10);
  return box;
}

(async function run() {

  section('1. 📤 истински клик → една day_mark_ready САМО с датата; зелено; „Изпратено…“');
  {
    const h = env({ reports: [rep('r-1', 1, 'confirmed'), rep('r-2', 2, 'confirmed')] });
    await openPos(h);
    const b = sendBtn(h);
    if (ok('бутонът го има', !!b)) {
      realClick(h.w, b);
      await afterReload();
      const a = acts(h, 'day_mark_ready');
      ok('точно една заявка', a.length === 1, a.length);
      if (a[0]) {
        const keys = Object.keys(a[0]).filter(k => k !== 'session').sort().join(',');
        ok('тялото: action + date — без обект, без кой / кога', keys === 'action,date', keys);
        ok('датата е работният ден', a[0].date === Y, a[0].date);
      }
      ok('зелен toast „📤 Изпратено за проверка!“', h.toastC.some(t => t.m === '📤 Изпратено за проверка!' && !isRed(t)), toasts(h));
      ok('червено няма', !h.toastC.some(isRed), toasts(h));
      ok('след презареждането — ред „Изпратено за проверка на …“', !!h.doc.getElementById('kasa-ready-sent'));
      ok('0 POST / PATCH към /rest/v1/kasa_*', forbidden(h).length === 0, JSON.stringify(forbidden(h)));
    }
    closeH(h);
  }

  section('2. Двоен клик → една заявка; ключалката пада след отговора');
  {
    const h = env({ reports: [rep('r-1', 1, 'confirmed')] });
    await openPos(h);
    let release; h.spy.hold = new Promise(x => { release = x; });
    realClick(h.w, sendBtn(h));
    realClick(h.w, sendBtn(h));
    await settle();
    ok('в полет — една заявка', acts(h, 'day_mark_ready').length === 1, acts(h, 'day_mark_ready').length);
    ok('бутонът е заключен', sendBtn(h).disabled === true);
    h.spy.hold = null; release(); await afterReload();
    ok('ключалката е свалена (kasaInFlight)', !h.w.kasaInFlight['day-ready']);
    closeH(h);
  }

  section('3. Сървърът връща failed → червено с кой ПОС и защо, без зелено');
  {
    const h = env({ reports: [rep('r-1', 1, 'confirmed'), rep('r-2', 2, 'confirmed')], reply: {
      day_mark_ready: () => ({ status: 200, body: { ok: true, store: KR, date: Y, sent: ['r-1'],
        failed: [{ id: 'r-2', pos_number: 2, cashier_name: 'Касиер 2', status: 'confirmed', message: 'boom' }], pending: [] } }) } });
    await openPos(h);
    realClick(h.w, sendBtn(h));
    await afterReload();
    const red = h.toastC.filter(isRed);
    if (ok('един червен toast', red.length === 1, toasts(h))) {
      ok('казва ПОС 2 (Касиер 2) и причината', /НЕ е изпратено за проверка: ПОС 2 \(Касиер 2\) \(boom\)/.test(red[0].m), red[0].m);
      ok('не обвинява ПОС 1', red[0].m.indexOf('ПОС 1') < 0, red[0].m);
    }
    ok('зелено няма', !h.toastC.some(t => /^📤/.test(t.m)), toasts(h));
    closeH(h);
  }

  section('4. Грешка (409) → червено с причината; втори клик тръгва');
  {
    const h = env({ reports: [rep('r-1', 1, 'confirmed')], reply: {
      day_mark_ready: (b, n) => n === 1 ? { status: 409, body: { ok: false, reason: 'none_confirmed', message: 'Няма потвърдени отчети за изпращане. Потвърди ги първо!' } } : null } });
    await openPos(h);
    realClick(h.w, sendBtn(h));
    await settle();
    ok('червено с причината от сървъра', redToast(h, /НЕ е изпратено за проверка: Няма потвърдени отчети/), toasts(h));
    ok('зелено няма', !h.toastC.some(t => /^📤/.test(t.m)), toasts(h));
    ok('бутонът е отключен', sendBtn(h) && sendBtn(h).disabled === false);
    realClick(h.w, sendBtn(h));
    await afterReload();
    ok('вторият опит тръгва и минава', acts(h, 'day_mark_ready').length === 2 && h.toastC.some(t => t.m === '📤 Изпратено за проверка!'), toasts(h));
    closeH(h);
  }

  section('5. pending от сървъра → оранжево, поименно (вкл. върнатия)');
  {
    const h = env({ reports: [rep('r-1', 1, 'confirmed'), rep('r-2', 2, 'returned', { cashier_name: 'Иванка' }), rep('r-3', 3, 'draft')] });
    await openPos(h);
    realClick(h.w, sendBtn(h));
    await afterReload();
    const t = h.toastC.find(x => /Останаха непотвърдени/.test(x.m));
    if (ok('оранжево „Останаха непотвърдени“', !!t && /d97706/i.test(t.c), toasts(h))) {
      ok('изпратени 1', /Изпратени 1 потвърдени/.test(t.m), t.m);
      ok('ПОС 2 (Иванка) — върнат за корекция', /ПОС 2 \(Иванка\) — върнат за корекция/.test(t.m), t.m);
      ok('ПОС 3 — чернова', /ПОС 3 \(Касиер 3\)/.test(t.m), t.m);
    }
    closeH(h);
  }

  section('6. Без потвърден → заявка няма, червено с изброените; admin (ЦО) — само своя обект');
  {
    const h = env({ reports: [rep('r-1', 1, 'draft'), rep('r-2', 2, 'returned')] });
    await openPos(h);
    realClick(h.w, sendBtn(h));
    await settle();
    ok('заявка няма', acts(h, 'day_mark_ready').length === 0);
    ok('червено „Няма потвърдени … Непотвърдени: ПОС 1 …, ПОС 2 … — върнат за корекция“',
      redToast(h, /Няма потвърдени отчети за изпращане\. Непотвърдени: ПОС 1 .*ПОС 2 .*върнат за корекция/), toasts(h));
    closeH(h);
  }
  {
    const h = env({ user: ADMIN, reports: [rep('r-1', 1, 'confirmed')] });
    await openPos(h);
    const b = sendBtn(h);
    if (ok('admin вижда бутона', !!b)) {
      realClick(h.w, b);
      await settle();
      ok('admin в ЦО: отчетът на Кърджали не е негов — заявка няма', acts(h, 'day_mark_ready').length === 0);
      ok('червено „Няма касови отчети за дд.мм“', redToast(h, /^Няма касови отчети за \d\d\.\d\d$/), toasts(h));
    }
    closeH(h);
  }

  section('7. ↩ истински клик в „Детайлен преглед“ → една day_return {store, date, reason}');
  {
    const h = env({ user: ACC, reports: [rep('r-1', 1, 'confirmed'), rep('r-2', 2, 'draft')] });
    const box = await openDetail(h);
    ok('прозорецът е отворен и попълнен с данните (не с грешка)', box.opened === 1 && box.html.indexOf('<h2>ПОС Отчети</h2>') >= 0 && !box.body.innerHTML,
      (box.body.innerHTML || '') + ' / ' + box.html.length);
    const pd = popup(h, box.html, '  Липсва бележка  ');
    const b = retBtn(pd);
    if (ok('бутонът „↩ Върни за корекция“ го има (accounting)', !!b)) {
      realClick(pd.window, b);
      await settle();
      const a = acts(h, 'day_return');
      ok('точно една заявка', a.length === 1, a.length);
      if (a[0]) {
        const keys = Object.keys(a[0]).filter(k => k !== 'session').sort().join(',');
        ok('тялото: action, date, reason, store — без кой / кога / статус', keys === 'action,date,reason,store', keys);
        ok('обект и ден — от прегледа', a[0].store === KR && a[0].date === Y, a[0].store + ' ' + a[0].date);
        ok('причината — каквото е въведено', a[0].reason === '  Липсва бележка  ', JSON.stringify(a[0].reason));
      }
      ok('прозорецът се затваря', pd.closedByScript === true);
      ok('оранжево „↩ Отчетът е върнат за корекция на Кърджали“',
        h.toastC.some(t => t.m === '↩ Отчетът е върнат за корекция на ' + KR && /d97706/i.test(t.c)), toasts(h));
      ok('червено няма', !h.toastC.some(isRed), toasts(h));
      ok('0 POST / PATCH към /rest/v1/kasa_*', forbidden(h).length === 0, JSON.stringify(forbidden(h)));
    }
    pd.window.close();
    closeH(h);
  }

  section('8. Отказ / празна причина → заявка няма; двоен опит → една заявка');
  {
    const h = env({ user: ADMIN, reports: [rep('r-1', 1, 'confirmed')] });
    const box = await openDetail(h);
    for (const [name, reason] of [['Отказ (null)', null], ['празно', ''], ['само интервали', '   ']]) {
      const pd = popup(h, box.html, reason);
      const b = retBtn(pd);
      ok(name + ': бутонът го има (иначе проверката е на празно)', !!b);
      if (b) realClick(pd.window, b);
      await settle(4);
      ok(name + ' → заявка няма', acts(h, 'day_return').length === 0, acts(h, 'day_return').length);
      pd.window.close();
    }
    let release; h.spy.hold = new Promise(x => { release = x; });
    h.w.returnKasaForRevision(KR, Y, 'р');
    h.w.returnKasaForRevision(KR, Y, 'р');
    await settle();
    ok('двоен опит в полет → една заявка', acts(h, 'day_return').length === 1, acts(h, 'day_return').length);
    h.spy.hold = null; release(); await settle();
    ok('ключалката пада след отговора', !h.w.kasaInFlight['day-return:' + KR + ':' + Y]);
    closeH(h);
  }

  section('9. Грешка → червено „Връщането НЕ мина“ с причината, без успех; ключалката пада');
  {
    const h = env({ user: ACC, reports: [rep('r-1', 1, 'confirmed')], reply: {
      day_return: (b, n) => n === 1 ? { status: 500, body: { ok: false, reason: 'return_failed', message: 'Нищо не е променено — опитай пак.' } } : null } });
    h.w.returnKasaForRevision(KR, Y, 'Причина');
    await settle();
    ok('червено с причината', redToast(h, /^⚠️ Връщането НЕ мина: Нищо не е променено/), toasts(h));
    ok('успешен toast няма', !h.toastC.some(t => /върнат за корекция на/.test(t.m)), toasts(h));
    h.w.returnKasaForRevision(KR, Y, 'Причина');
    await settle();
    ok('вторият опит тръгва и минава', acts(h, 'day_return').length === 2 && h.toastC.some(t => /върнат за корекция на/.test(t.m)), toasts(h));
    const h403 = env({ user: ACC, reply: { day_return: () => ({ status: 403, body: { ok: false, reason: 'forbidden_store', message: 'Нямате достъп до касата на този обект.' } }) } });
    h403.w.returnKasaForRevision('Шумен', Y, 'р');
    await settle();
    ok('403 → червено с причината от сървъра', redToast(h403, /Връщането НЕ мина: Нямате достъп/), toasts(h403));
    closeH(h403);
    closeH(h);
  }

  section('10. Бутонът ↩ — само admin / accounting');
  {
    const h = env({ user: MGR, reports: [rep('r-1', 1, 'confirmed')] });
    const box = await openDetail(h);
    ok('manager — без бутон „↩ Върни за корекция“', box.html.length > 0 && box.html.indexOf('Върни за корекция</button>') < 0);
    closeH(h);
    const ha = env({ user: ADMIN, reports: [rep('r-1', 1, 'confirmed')] });
    const boxa = await openDetail(ha);
    ok('admin — с бутона', boxa.html.indexOf('Върни за корекция</button>') >= 0);
    closeH(ha);
  }

  section('11. Миграцията kasa-day-return-schema.sql и rollback-ът');
  {
    const up = fs.readFileSync(path.join(ROOT, 'kasa-day-return-schema.sql'), 'utf8');
    const down = fs.readFileSync(path.join(ROOT, 'kasa-day-return-schema-down.sql'), 'utf8');
    const code = up.split('\n').filter(l => !/^\s*--/.test(l)).join('\n');
    ok('create function public.kasa_day_return(p jsonb) returns jsonb', /create function public\.kasa_day_return\(p jsonb\) returns jsonb/.test(code));
    ok('SECURITY INVOKER, search_path = public', /security invoker set search_path = public/.test(code));
    ok('revoke от public, anon, authenticated', /revoke all on function public\.kasa_day_return\(jsonb\) from public, anon, authenticated;/.test(code));
    const grants = code.match(/grant execute on function[^;]*;/g) || [];
    ok('EXECUTE — само service_role', grants.length === 1 && /to service_role;$/.test(grants[0]), grants.join(' | '));
    const upd = t => { const m = new RegExp('update ' + t + ' set([\\s\\S]*?)where store_name = v_store and date = v_date;').exec(code); return m ? m[1] : null; };
    const r = upd('kasa_reports'), g = upd('kasa_glavna'), z = upd('kasa_zoborot');
    ok('трите UPDATE-а са в функцията, по обект + дата', !!r && !!g && !!z);
    ok('kasa_reports: returned + ready_at / ready_by = null', !!r && /status = 'returned'/.test(r) && /ready_at = null/.test(r) && /ready_by = null/.test(r));
    ok('kasa_glavna: returned + confirmed_at / confirmed_by = null', !!g && /status = 'returned'/.test(g) && /confirmed_at = null/.test(g) && /confirmed_by = null/.test(g));
    ok('kasa_zoborot: returned + confirmed_by = null, БЕЗ confirmed_at', !!z && /status = 'returned'/.test(z) && /confirmed_by = null/.test(z) && !/confirmed_at/.test(z));
    ok('0 ПОС отчета → P0002 (kasa-api → 404)', /if n_rep = 0 then\s+raise exception[^;]*errcode = 'P0002'/.test(code));
    ok('без нова колона / таблица (само функция — без ред за Живко)', !/alter table|create table/i.test(code));
    ok('rollback: drop function public.kasa_day_return(jsonb)', /drop function public\.kasa_day_return\(jsonb\);/.test(down));
  }

  section('12. Общо: 0 POST / PATCH към /rest/v1/kasa_reports | kasa_glavna | kasa_zoborot');
  ok('нито едно място във всички секции', ALL_FORBIDDEN.length === 0, JSON.stringify(ALL_FORBIDDEN));

  report();
})();
