/* Каса, етап 3г (02.12.2026, сесия kasa-etap3g) — поведенчески: нито една
   заявка с публичния ключ към касовите таблици и към подписването на файлове.

   Статичната половина е в no-anon-kasa-reads.test.js (кодът). Тук — какво
   браузърът РЕАЛНО праща: шпионин на fetch записва всеки адрес и тестът пада
   при заявка към
     /rest/v1/kasa_*  ·  /rest/v1/daily_turnover  ·  /storage/v1/object/sign
   (каквото и да е — GET, POST, с anon ключа или без). Касовите четения са само
   през /functions/v1/kasa-api.

   Минава по пътищата от задачата, за обект (manager Кърджали) и за офиса
   (admin): таб Каса (ПОС, Главна каса, Равнение, Сторно, формата на сторно),
   История (търсене, „Виж“ на документ, Excel), Вечерен оборот (обект и
   ЦО-справка), банерът при вход, печатът на ПОС отчетите и детайлът на
   документите — „Виж“ в генерирания прозорец минава през
   window.opener.kasaOpenDocById → kasa-api doc_url.

   Без пропуск (currentSession = null): kasa-api дава 401 session_expired →
   модалът за повторен вход (#kasa-reauth), не тиха празнота и не /rest/v1.

   ГРАНИЦА: записите (sbPost / sbPatch към kasa_* и качването на файл в
   kasa-docs) остават с anon ключа до 3б — тестът ги отделя по метод и не ги
   брои; ограничението е за ЧЕТЕНЕ и за подписване.

   Пускане:  node tests/kasa-etap3g-no-anon.test.js .
*/
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks, realClick, btn, dayOffset } = H;

const KR = 'Кърджали';
const MGR = { id: 'u-kr', email: 'kr@temax.bg', display_name: 'Мениджър КР', role: 'manager', store_name: KR };
const ADMIN = { id: 'u-ad', email: 'ad@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };
const Y = dayOffset(-1);

const DATA = () => ({
  kasa_reports: [
    { id: 'r1', store_name: KR, date: Y, pos_number: 1, cashier_name: 'Касиер 1', status: 'confirmed', cash_turnover: 100, counted_cash: 100, razlika: 0 },
    { id: 'r2', store_name: KR, date: dayOffset(-5), pos_number: 2, cashier_name: 'Касиер 2', status: 'returned', return_reason: 'Липсва Z', cash_turnover: 50, counted_cash: 50, razlika: 0 }
  ],
  kasa_glavna: [{ id: 'g1', store_name: KR, date: Y, status: 'draft', counted_cash: 50, slujebno: 0, sap_balance: 50 }],
  kasa_zoborot: [{ id: 'z1', store_name: KR, date: Y, status: 'draft', razlika: 0, created_at: Y + 'T18:00:00Z' }],
  kasa_documents: [{ id: 'doc-1', store_name: KR, date: Y, report_type: 'pos', doc_type: 'z_report', file_name: 'z1.pdf',
    file_url: 'Kardzhali/' + Y + '/pos_z_report_1.pdf', uploaded_by: 'Касиер', created_at: Y + 'T10:00:00Z' }],
  kasa_storno: [{ id: '11111111-1111-4111-8111-111111111111', store_name: KR, storno_date: Y, returned_sum: 100, new_sum: 0,
    articles: '123456', status: 'draft', reason: 'Замяна', created_at: Y + 'T12:00:00Z' }],
  kasa_storno_items: [{ id: 'i1', storno_id: '11111111-1111-4111-8111-111111111111', kind: 'returned', sap_code: '123456', article_name: 'Лампа', line_no: 1 }],
  daily_turnover: [{ id: 'dt1', store_name: KR, date: Y, total_turnover: 1000, cash_turnover: 600, card_turnover: 400, customers: 50 }],
  stores: [{ name: KR }], users: [],
  transport_orders: [], client_orders: [], loading_lists: [], loading_list_items: [], transfers: [], transfer_cargo: []
});

const FORBIDDEN = /\/rest\/v1\/(kasa_[a-z_]+|daily_turnover)\b|\/storage\/v1\/object\/sign/;

function env(user, opts) {
  opts = opts || {};
  const h = boot({
    modules: ['bulletin.js', 'transport.js', 'client-orders.js', 'kasa.js', 'kasa-docs.js', 'daily-turnover.js', 'history.js', 'notifications.js', 'report.js'],
    user: Object.assign({}, user),
    data: DATA(),
    kasaApi: opts.kasaApi
  });
  const w = h.w;
  w.currentSession = opts.noSession ? null : 'sess-ok';
  w.transportOrders = []; w.clientOrders = [];
  /* Шпионинът: всеки адрес, който браузърният код подава на fetch. */
  h.spy = [];
  const inner = w.fetch;
  w.fetch = function (url, init) {
    h.spy.push({ url: String(url), method: ((init && init.method) || 'GET').toUpperCase() });
    return inner.apply(this, arguments);
  };
  h.opened = [];
  w.open = function () {
    const tab = { location: { href: '' }, closed: false, close() { this.closed = true; } };
    h.opened.push({ args: [].slice.call(arguments), tab: tab });
    return tab;
  };
  h.XLSXfiles = [];
  w.XLSX = { utils: { book_new: () => ({ SheetNames: [], Sheets: {} }), aoa_to_sheet: () => ({}), book_append_sheet: () => {}, json_to_sheet: () => ({}) },
    writeFile: (wb, f) => h.XLSXfiles.push(f) };
  /* Четене = всичко, което не е запис (POST/PATCH/DELETE към таблица или качване). */
  h.bad = () => h.spy.filter(c => FORBIDDEN.test(c.url) && (c.method === 'GET' || /object\/sign/.test(c.url)));
  h.badAny = () => h.spy.filter(c => FORBIDDEN.test(c.url));
  h.api = a => h.calls.kasaApi.filter(b => b && b.action === a);
  return h;
}
async function settle(n) { for (let i = 0; i < (n || 15); i++) await ticks(); }
async function until(cond, ms) {
  const end = Date.now() + (ms || 4000);
  while (Date.now() < end) { if (cond()) return true; await new Promise(r => setTimeout(r, 20)); }
  return !!cond();
}
function fakeWin() {
  const fw = { html: '', closed: false, focus() {}, close() {}, print() {},
    document: { head: { innerHTML: '' }, body: { innerHTML: '' }, write(s) { fw.html += s; }, open() { fw.html = ''; }, close() {} } };
  return fw;
}
/* Изпълнява функцията „Виж“ от генерирания прозорец с основната страница като opener. */
function runChildOpener(h, html, fnName) {
  const m = new RegExp('<script>(function ' + fnName + '[\\s\\S]*?)<\\/script>').exec(html);
  if (!m) return null;
  const tab = { location: { href: '' }, closed: false, close() { this.closed = true; } };
  const fn = new Function('window', 'alert', m[1] + '; return ' + fnName + ';')({ opener: h.w, open: () => tab }, () => {});
  return { fn: fn, tab: tab, src: m[1] };
}
const show = h => h.badAny().map(c => c.method + ' ' + c.url).join(' ; ');

(async function main() {
  for (const [who, user] of [['обект', MGR], ['офис', ADMIN]]) {
    section('1. Таб Каса — ' + who);
    {
      const h = env(user);
      h.w.kasaView = 'pos';
      h.w.loadKasa();
      await settle();
      const posText = h.doc.getElementById('mod-kasa').textContent;
      for (const v of ['glavna', 'zoborot', 'storno', 'pos']) { h.w.kasaTab(v); await settle(); }
      h.w.openStornoForm('11111111-1111-4111-8111-111111111111');
      await settle();
      ok(who + ': kasa-api е викан (range + day + storno_items)', h.api('range').length >= 1 && h.api('day').length >= 1 && h.api('storno_items').length === 1);
      ok(who + ': нула заявки към /rest/v1/kasa_*, daily_turnover, /object/sign', h.badAny().length === 0, show(h));
      ok(who + ': отчетите са на екрана (Касиер 1)', /Касиер 1/.test(posText), posText.slice(0, 200));
      h.close();
    }

    section('2. История — ' + who + ' (търсене, „Виж“, Excel)');
    {
      const h = env(user);
      h.w.renderHistoryShell();
      h.doc.getElementById('h-from').value = dayOffset(-30);
      h.doc.getElementById('h-to').value = Y;
      h.doc.getElementById('h-type').value = 'kasa';
      realClick(h.w, btn(h.doc.getElementById('mod-history'), 'Търси →'), 'Търси →');
      await settle();
      const res = h.doc.getElementById('h-results');
      ok(who + ': резултатите са от kasa-api (Касиер 1 на екрана)', /Касиер 1/.test(res.textContent) && h.api('range').length >= 1, res.textContent.slice(0, 160));
      const view = res.querySelector('[data-id="doc-1"]');
      if (ok(who + ': бутонът „Виж“ за документа е на екрана (data-id)', !!view)) {
        realClick(h.w, view);
        await settle();
        ok(who + ': „Виж“ → kasa-api doc_url с id → подписаният линк', h.api('doc_url').some(b => b.document_id === 'doc-1') &&
          h.opened.some(o => o.args[0] === 'https://signed.test/doc-1' || o.tab.location.href === 'https://signed.test/doc-1'),
          JSON.stringify(h.opened.map(o => [o.args[0], o.tab.location.href])));
      }
      const xb = btn(res, 'Експорт Excel');
      if (ok(who + ': бутонът „Експорт Excel“', !!xb)) {
        realClick(h.w, xb, 'Експорт Excel');
        await settle(25);
        ok(who + ': Excel е създаден', h.XLSXfiles.length === 1, h.calls.toast.join(' | '));
      }
      ok(who + ': нула заявки към /rest/v1/kasa_*, daily_turnover, /object/sign', h.badAny().length === 0, show(h));
      h.close();
    }

    section('3. Вечерен оборот — ' + who);
    {
      const h = env(user);
      h.w.loadOborot();
      await settle();
      ok(who + ': kasa-api range с kinds [oborot]', h.api('range').some(b => (b.kinds || []).join() === 'oborot'), JSON.stringify(h.calls.kasaApi));
      ok(who + ': нула заявки към /rest/v1/daily_turnover и kasa_*', h.badAny().length === 0, show(h));
      h.close();
    }

    section('4. Банерът при вход — ' + who);
    {
      const h = env(user);
      await settle();
      h.w.showLoginBanner();
      await settle(20);
      ok(who + ': една заявка kasa-api banner', h.api('banner').length >= 1);
      ok(who + ': нула заявки към /rest/v1/kasa_*', h.badAny().length === 0, show(h));
      h.close();
    }
  }

  section('5. Печат на ПОС отчетите — „Виж“ през opener → doc_url');
  {
    const h = env(MGR);
    h.w.loadKasa();
    await settle();
    const fw = fakeWin();
    h.w.open = () => fw;
    h.w.printKasaReport();
    await settle(20);
    ok('печатът е генериран (z1.pdf в него)', /z1\.pdf/.test(fw.html), fw.html.length);
    ok('в печата няма anon ключ и /object/sign', !/eyJhbGci/.test(fw.html) && !/object\/sign/.test(fw.html));
    const r = runChildOpener(h, fw.html, 'openDocFromPrint');
    if (ok('скриптът openDocFromPrint е в печата', !!r)) {
      ok('„Виж“ носи id', /openDocFromPrint\('doc-1'\)/.test(fw.html));
      const before = h.api('doc_url').length;
      r.fn('doc-1');
      await settle();
      ok('клик „Виж“ → kasa-api doc_url → разделът е насочен към подписания линк',
        h.api('doc_url').length === before + 1 && r.tab.location.href === 'https://signed.test/doc-1', r.tab.location.href);
    }
    ok('нула заявки към /rest/v1/kasa_*, /object/sign', h.badAny().length === 0, show(h));
    h.close();
  }

  section('6. Детайл на документите (admin) — „Виж“ през opener → doc_url');
  {
    const h = env(ADMIN);
    await settle();
    const fw = fakeWin();
    h.w.open = () => fw;
    h.w.openKasaDetail(KR, Y);
    await settle(20);
    ok('детайлът е генериран от kasa-api day (z1.pdf)', /z1\.pdf/.test(fw.html) && h.api('day').length >= 1, fw.html.length);
    ok('в детайла няма anon ключ и /object/sign', !/eyJhbGci/.test(fw.html) && !/object\/sign/.test(fw.html));
    const r = runChildOpener(h, fw.html, 'openKasaDocFromDetail');
    if (ok('скриптът openKasaDocFromDetail е в детайла', !!r)) {
      r.fn('doc-1');
      await settle();
      ok('клик „Виж“ → doc_url → подписаният линк', r.tab.location.href === 'https://signed.test/doc-1', r.tab.location.href);
    }
    ok('нула заявки към /rest/v1/kasa_*, /object/sign', h.badAny().length === 0, show(h));
    h.close();
  }

  section('7. Без пропуск → модалът за повторен вход, не тиха празнота');
  {
    const h = env(MGR, {
      noSession: true,
      kasaApi: b => (b && !b.session) ? { status: 401, body: { ok: false, reason: 'session_expired', message: 'Сесията е изтекла — влез отново.' } } : null
    });
    h.w.kasaView = 'pos';
    h.w.loadKasa();
    const shown = await until(() => !!h.doc.getElementById('kasa-reauth'));
    ok('kasa-api е викан без пропуск', h.calls.kasaApi.some(b => b && b.action === 'range' && !b.session));
    ok('модалът #kasa-reauth е на екрана', shown);
    ok('имейлът в модала е на потребителя (заключен)', shown && h.doc.getElementById('kasa-reauth-email').value === MGR.email);
    ok('и нула заявки към /rest/v1/kasa_* (няма резервен път)', h.badAny().length === 0, show(h));
    h.close();
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
