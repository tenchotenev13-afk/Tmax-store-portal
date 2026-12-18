/* Товарни листи — „🚛 Общ камион“ (18.12.2026, сесия ll-obsht-kamion).

   Решение на Тенчо 18.12: видима връзка между два товарни листа на двата
   логистични склада, без да се сменя изпращачът. Колоната
   loading_lists.shared_truck_list_id се пише САМО от собственика на листа,
   който я носи; показването е симетрично.

   ТВЪРДЕНИЯТА (реалният ред от index.html, loadLoadingLists):
   1. Склад Добрич, отворен лист без връзка → бутон „🚛 Общ камион с…“,
      без банер. Реален клик → изборът: листи САМО на Търговище, ±3 дни
      (точно 3 — да, 4 — не, в двете посоки), без чернови, без вече свързани,
      без листи на същия склад. Етикетът носи обектите.
   2. Клик на кандидат → ЕДИН PATCH, само на собствения лист, тялото е само
      колоната. Банерът „🚛 Общ камион с Търговище · лист от …“, бутон
      „✕ Махни връзката“; бутонът за избор изчезва.
   3. Реален клик „✕ Махни връзката“ → PATCH null на собствения лист; банерът
      изчезва, бутонът за избор се връща.
   4. Обратната посока: склад Търговище, лист T0, към който сочи D1 → банер
      „… с Добрич“, БЕЗ „✕“ и без нов избор; линкът отваря преглед на D1.
   5. done / partial лист → без бутон за избор; със своя връзка → банер без „✕“.
   6. Празно shared_truck_list_id → няма банер (склад и обект).
   7. Обект с редове и в двата листа → банер с линк (разгъва другата карта);
      обект само в единия → банерът е само текст. Глобален профил — банер.
   8. Провален PATCH → червен toast, банер НЯМА, колоната в паметта е празна.
   9. Печатът на листа: ред „Общ камион с … · лист от …“ в хедъра; без връзка — няма.
   10. Интеграционно: loading.js + notifications.js в реда от index.html.

   МУТАЦИИ (ръчно, 18.12.2026 — всяка пада): виж claude/log/2026-12-18-ll-obsht-kamion.md.

   Пускане:  node tests/loading-shared-truck.test.js . */
'use strict';

const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, guard, realClick, ticks } = H;

const D = 'Логистичен склад Добрич';
const T = 'Логистичен склад Търговище';
const WH_D = { email: 'sklad.dobrich@temax.bg', display_name: 'Склад Добрич', role: 'sklad', store_name: D, assigned_stores: [] };
const WH_T = { email: 'sklad.tg@temax.bg', display_name: 'Склад Търговище', role: 'sklad', store_name: T, assigned_stores: [] };
const ST_SHUMEN = { email: 'shumen@temax.bg', display_name: 'Управител Шумен', role: 'manager', store_name: 'Шумен', assigned_stores: [] };
const ST_KARDZHALI = { email: 'kardzhali@temax.bg', display_name: 'Управител Кърджали', role: 'manager', store_name: 'Кърджали', assigned_stores: [] };
const ACC = { email: 'c@temax.bg', display_name: 'Контролинг', role: 'accounting', store_name: 'Централен офис', assigned_stores: [] };

function L(id, wh, date, status, link) {
  return { id: id, warehouse: wh, list_date: date, status: status, executed_by: 'Иван', comment: '',
    created_by: 'склад', created_at: date + 'T06:00:00.000Z', sent_at: status === 'draft' ? null : date + 'T08:00:00.000Z',
    done_at: null, shared_truck_list_id: link || null };
}
let seq = 0;
function I(list, store, o) {
  seq++;
  return Object.assign({ id: 'i' + seq, list_id: list, position: seq, kind: 'pallet', pallet_no: seq, pallet_total: 1,
    purchase_doc: 'D-' + seq, clears_doc: null, store_name: store, warehouse_comment: null, store_comment: null,
    partial: false, received: false, received_by: null, received_at: null, missing: false,
    approval_status: null, created_at: '2026-12-01T06:00:00.000Z' }, o || {});
}

/* D1 (Добрич, 16.12) е „моят“ лист. Кандидатите на Търговище около него. */
function fixture(d1link) {
  seq = 0;
  const lists = [
    L('D1', D, '2026-12-16', 'sent', d1link),
    L('D2', D, '2026-12-17', 'sent'),                  /* същият склад — не се предлага */
    L('DDONE', D, '2026-12-16', 'done'),
    L('DPART', D, '2026-12-16', 'partial'),
    L('DDRAFT', D, '2026-12-16', 'draft'),
    L('DX', D, '2026-12-10', 'sent', 'TLINK'),        /* чужда връзка: DX → TLINK */
    L('T0', T, '2026-12-16', 'sent'),
    L('T3', T, '2026-12-19', 'sent'),                  /* +3 → да */
    L('T4', T, '2026-12-20', 'sent'),                  /* +4 → не */
    L('TM3', T, '2026-12-13', 'done'),                 /* −3, приключен → да */
    L('TM4', T, '2026-12-12', 'sent'),                 /* −4 → не */
    L('TDRAFT', T, '2026-12-17', 'draft'),             /* чернова → не */
    L('TLINK', T, '2026-12-17', 'sent')                /* вече свързан → не */
  ];
  const items = [
    I('D1', 'Шумен'), I('D1', 'Варна'),
    I('D2', 'Варна'), I('DDONE', 'Варна'), I('DPART', 'Варна'), I('DDRAFT', 'Варна'), I('DX', 'Варна'),
    I('T0', 'Кърджали'), I('T0', 'Шумен'),
    I('T3', 'Хасково'), I('T4', 'Русе'), I('TM3', 'Габрово'), I('TM4', 'Плевен'),
    I('TDRAFT', 'Сливен'), I('TLINK', 'Ямбол')
  ];
  return { lists, items };
}

function env(user, f, extra) {
  let ref = null;
  const applyPatches = (rows, table) => {
    if (!ref) return rows;
    ref.calls.patch.filter(p => p.table === table).forEach(p => {
      const m = /id=eq\.([^&]*)/.exec(p.url);
      if (!m) return;
      if (ref.failPatch) return;
      const row = rows.find(r => String(r.id) === decodeURIComponent(m[1]));
      if (row) Object.assign(row, p.body);
    });
    return rows;
  };
  const listFilter = (url, rows) => {
    const u = decodeURIComponent(url);
    let m;
    if ((m = /[?&]id=in\.\(([^)]*)\)/.exec(u))) { const s = m[1].split(','); rows = rows.filter(r => s.indexOf(String(r.id)) >= 0); }
    if ((m = /[?&]id=eq\.([^&]*)/.exec(u))) rows = rows.filter(r => String(r.id) === m[1]);
    if ((m = /[?&]warehouse=eq\.([^&]*)/.exec(u))) rows = rows.filter(r => r.warehouse === m[1]);
    if ((m = /[?&]warehouse=in\.\(([^)]*)\)/.exec(u))) { const s = m[1].split(',').map(x => x.replace(/^"|"$/g, '')); rows = rows.filter(r => s.indexOf(r.warehouse) >= 0); }
    if ((m = /[?&]status=in\.\(([^)]*)\)/.exec(u))) { const s = m[1].split(','); rows = rows.filter(r => s.indexOf(r.status) >= 0); }
    if ((m = /[?&]status=neq\.([^&]*)/.exec(u))) rows = rows.filter(r => r.status !== m[1]);
    if (/[?&]shared_truck_list_id=not\.is\.null/.test(u)) rows = rows.filter(r => r.shared_truck_list_id);
    /* list_date gte/lte НАРОЧНО не се прилагат: границата ±3 дни трябва да се
       пази от кода, не само от заявката (мутация M3). */
    return rows;
  };
  const h = boot({
    modules: ['transport.js', 'client-orders.js', 'stock-returns.js', 'stock-differences.js', 'loading.js', 'notifications.js'],
    user: user, confirm: true,
    fail: extra && extra.failPatch ? { PATCH: /loading_lists/ } : undefined,
    data: {
      loading_list_items: function (url) {
        const u = decodeURIComponent(url);
        let rows = f.items.map(r => Object.assign({}, r));
        let m;
        if ((m = /[?&]store_name=eq\.([^&]*)/.exec(u))) rows = rows.filter(r => r.store_name === m[1]);
        if ((m = /[?&]list_id=eq\.([^&]*)/.exec(u))) rows = rows.filter(r => r.list_id === m[1]);
        if ((m = /[?&]list_id=in\.\(([^)]*)\)/.exec(u))) { const s = m[1].split(','); rows = rows.filter(r => s.indexOf(r.list_id) >= 0); }
        return rows;
      },
      loading_lists: function (url) {
        return listFilter(url, applyPatches(f.lists.map(r => Object.assign({}, r)), 'loading_lists'));
      },
      loading_list_photos: [], app_settings: [],
      goods_transit: [], users: [], stores: [], contacts: [], transport_orders: [],
      stock_differences: [], differences_reports: [], stock_returns: []
    }
  });
  ref = h;
  ref.failPatch = !!(extra && extra.failPatch);
  return h;
}
async function settle(n) { for (let i = 0; i < (n || 14); i++) await ticks(); }
async function open(user, f, extra) {
  const h = env(user, f, extra);
  if (!guard('loadLoadingLists не хвърля', () => h.w.loadLoadingLists())) return null;
  await settle();
  return h;
}
const txt = el => (el && el.textContent || '').replace(/\s+/g, ' ').trim();
const mod = h => h.doc.getElementById('mod-loading');
const q = (h, sel) => mod(h).querySelector(sel);
const qa = (h, sel) => Array.from(mod(h).querySelectorAll(sel));
const modal = h => h.doc.getElementById('ll-truck-modal');
const banners = h => qa(h, '[data-ll-truck-banner]');

(async function () {

  section('1–3. Склад Добрич: избор, свързване, махане');
  {
    const f = fixture(null);
    const h = await open(WH_D, f);
    if (h) {
      h.w.llOpenView('D1');
      ok('без връзка — няма банер', banners(h).length === 0);
      const pick = q(h, 'button[data-ll-truck-pick]');
      if (ok('бутон „🚛 Общ камион с…“ в отворения лист', !!pick && txt(pick) === '🚛 Общ камион с…', txt(pick))) {
        realClick(h.w, pick);
        await settle();
        const m = modal(h);
        if (ok('изборът се отваря', !!m)) {
          const ids = Array.from(m.querySelectorAll('button[data-ll-truck-cand]')).map(b => b.dataset.id).sort();
          ok('кандидатите: T0, T3 (+3), TM3 (−3, done)', JSON.stringify(ids) === JSON.stringify(['T0', 'T3', 'TM3']), JSON.stringify(ids));
          ok('+4 дни (T4) и −4 дни (TM4) — не', ids.indexOf('T4') < 0 && ids.indexOf('TM4') < 0);
          ok('чернова на другия склад — не', ids.indexOf('TDRAFT') < 0);
          ok('вече свързан лист (TLINK) — не', ids.indexOf('TLINK') < 0);
          ok('лист на същия склад (D2) — не', ids.indexOf('D2') < 0 && !ids.some(i => i.charAt(0) === 'D'));
          const t0 = m.querySelector('button[data-id="T0"]');
          ok('етикет: „<склад> · <дата> · <обекти>“',
            txt(t0) === T + ' · 16.12.2026 · Кърджали, Шумен', txt(t0));
          const before = h.calls.patch.length;
          realClick(h.w, t0);
          await settle();
          const p = h.calls.patch.slice(before);
          ok('точно ЕДИН PATCH', p.length === 1, String(p.length));
          if (p[0]) {
            ok('PATCH само на собствения лист (id=eq.D1)', p[0].table === 'loading_lists' && /[?&]id=eq\.D1(&|$)/.test(p[0].url), p[0].url);
            ok('тялото е само колоната → T0', JSON.stringify(p[0].body) === JSON.stringify({ shared_truck_list_id: 'T0' }), JSON.stringify(p[0].body));
          }
          ok('изборът се затваря', !modal(h));
          const b = banners(h);
          if (ok('банер след запис', b.length === 1)) {
            ok('текстът на банера', txt(b[0]).indexOf('🚛 Общ камион с ' + T + ' · лист от 16.12.2026') === 0, txt(b[0]));
            ok('бутонът за избор изчезва', !q(h, 'button[data-ll-truck-pick]'));
            const un = q(h, 'button[data-ll-truck-unlink]');
            if (ok('„✕ Махни връзката“ при собственика', !!un && txt(un) === '✕ Махни връзката')) {
              const b2 = h.calls.patch.length;
              realClick(h.w, un);
              await settle();
              const p2 = h.calls.patch.slice(b2);
              ok('махане: ЕДИН PATCH на D1 с null', p2.length === 1 && /[?&]id=eq\.D1(&|$)/.test(p2[0].url) &&
                JSON.stringify(p2[0].body) === JSON.stringify({ shared_truck_list_id: null }), JSON.stringify(p2));
              ok('банерът изчезва', banners(h).length === 0);
              ok('бутонът за избор се връща', !!q(h, 'button[data-ll-truck-pick]'));
            }
          }
        }
      }
      ok('без грешни заявки', h.calls.notOk.length === 0, JSON.stringify(h.calls.notOk));
    }
  }

  section('4. Обратната посока: склад Търговище, D1 → T0');
  {
    const f = fixture('T0');
    const h = await open(WH_T, f);
    if (h) {
      h.w.llOpenView('T0');
      const b = banners(h);
      if (ok('банер и в другия лист', b.length === 1)) {
        ok('текст „… с Добрич · лист от 16.12.2026“', txt(b[0]).indexOf('🚛 Общ камион с ' + D + ' · лист от 16.12.2026') === 0, txt(b[0]));
        ok('без „✕“ — колоната е на другия лист', !q(h, 'button[data-ll-truck-unlink]'));
        ok('без нов избор (няма двойна връзка)', !q(h, 'button[data-ll-truck-pick]'));
        const link = q(h, 'button[data-ll-truck-open]');
        if (ok('линк към другия лист', !!link && link.dataset.id === 'D1')) {
          realClick(h.w, link);
          await settle();
          const m = modal(h);
          ok('линкът отваря преглед на D1', !!m && !!m.querySelector('[data-ll-truck-view="D1"]'));
          ok('прегледът носи обектите на D1', !!m && txt(m).indexOf('Шумен') >= 0 && txt(m).indexOf('Варна') >= 0);
          ok('прегледът не пише', h.calls.patch.length === 0);
        }
      }
      /* Директно викане на избора за T0 — отказва, защото вече е свързан. */
      const before = h.calls.patch.length;
      await h.w.llTruckPickOpen('T0');
      await settle();
      ok('llTruckPickOpen на свързан лист не отваря избор', !h.doc.querySelector('#ll-truck-modal button[data-ll-truck-cand]'));
      ok('… и не пише', h.calls.patch.length === before);
    }
  }

  section('5. done / partial лист');
  {
    const f = fixture(null);
    const h = await open(WH_D, f);
    if (h) {
      h.w.llOpenView('DDONE');
      ok('done — без бутон за избор', !q(h, 'button[data-ll-truck-pick]'));
      h.w.llOpenView('DPART');
      ok('partial — без бутон за избор', !q(h, 'button[data-ll-truck-pick]'));
      h.w.llOpenView('DDRAFT');
      ok('draft — бутон за избор има (листът е отворен)', !!q(h, 'button[data-ll-truck-pick]'));
    }
    const f2 = fixture(null);
    f2.lists.find(l => l.id === 'DDONE').shared_truck_list_id = 'T0';
    const h2 = await open(WH_D, f2);
    if (h2) {
      h2.w.llOpenView('DDONE');
      ok('done със своя връзка — банер има', banners(h2).length === 1);
      ok('… но без „✕ Махни връзката“', !q(h2, 'button[data-ll-truck-unlink]'));
    }
  }

  section('6. Празно shared_truck_list_id — няма банер');
  {
    const f = fixture(null);
    f.lists.forEach(l => { l.shared_truck_list_id = null; });
    const h = await open(WH_T, f);
    if (h) { h.w.llOpenView('T0'); ok('склад: няма банер', banners(h).length === 0); }
    const h2 = await open(ST_SHUMEN, f);
    if (h2) ok('обект: няма банер', banners(h2).length === 0);
  }

  section('7. Обекти и глобален профил');
  {
    const f = fixture('T0');
    const h = await open(ST_SHUMEN, f);
    if (h) {
      const b = banners(h);
      ok('Шумен (редове в D1 и T0) — банер в двете карти', b.length === 2, String(b.length));
      ok('без бутони за писане при обекта', !q(h, 'button[data-ll-truck-pick]') && !q(h, 'button[data-ll-truck-unlink]'));
      const card = h.doc.getElementById('ll-card-T0');
      const link = card && card.querySelector('button[data-ll-truck-open]');
      if (ok('в картата на T0 — линк към D1', !!link && link.dataset.id === 'D1')) {
        h.w.llCollapsed.D1 = true;
        realClick(h.w, link);
        await settle();
        ok('линкът разгъва картата на D1', h.w.llCollapsed.D1 === false);
      }
    }
    const h2 = await open(ST_KARDZHALI, f);
    if (h2) {
      const b = banners(h2);
      if (ok('Кърджали (само в T0) — банер има', b.length === 1)) {
        ok('… текст „Общ камион с Добрич“', txt(b[0]).indexOf('🚛 Общ камион с ' + D) === 0, txt(b[0]));
        ok('… без линк (няма редове в D1)', !b[0].querySelector('button'));
      }
    }
    const h3 = await open(ACC, f);
    if (h3) {
      const c1 = h3.doc.getElementById('ll-card-D1'), c2 = h3.doc.getElementById('ll-card-T0');
      ok('глобален профил — банер в картата на D1 и на T0',
        !!(c1 && c1.querySelector('[data-ll-truck-banner="T0"]')) && !!(c2 && c2.querySelector('[data-ll-truck-banner="D1"]')));
    }
  }

  section('8. Провален запис');
  {
    const f = fixture(null);
    const h = await open(WH_D, f, { failPatch: true });
    if (h) {
      h.w.llOpenView('D1');
      realClick(h.w, q(h, 'button[data-ll-truck-pick]'));
      await settle();
      const t0 = modal(h) && modal(h).querySelector('button[data-id="T0"]');
      if (ok('кандидат T0 има', !!t0)) {
        const ts = [], prev = h.w.toast;
        h.w.toast = (m, c) => { ts.push([m, c]); return prev(m, c); };
        realClick(h.w, t0);
        await settle();
        h.w.toast = prev;
        ok('червен toast „НЕ е записана“', ts.some(t => /НЕ е записана/.test(t[0]) && t[1] === '#dc2626'), JSON.stringify(ts));
        ok('банер НЯМА', banners(h).length === 0);
        ok('колоната в паметта е празна', !h.w.llLists.find(l => l.id === 'D1').shared_truck_list_id);
      }
    }
  }

  section('9. Печат на листа');
  {
    const f = fixture('T0');
    const h = await open(WH_D, f);
    if (h) {
      h.w.llPrint('D1');
      const p = h.doc.querySelector('#mod-print [data-ll-truck-print]');
      ok('ред в хедъра на печата', !!p && txt(p) === 'Общ камион с ' + T + ' · лист от 16.12.2026', txt(p));
      h.w.llPrint('D2');
      ok('лист без връзка — няма ред', !h.doc.querySelector('#mod-print [data-ll-truck-print]'));
    }
  }

  section('9б. PDF хедърът (jsPDF) — със и без връзка');
  {
    const f = fixture('T0');
    const h = await open(WH_D, f);
    if (h) {
      /* Фалшив jsPDF: събира текста от doc.text в реда на извикване. */
      let texts = [];
      function Doc() {}
      Doc.prototype.addFileToVFS = function () {};
      Doc.prototype.addFont = function () {};
      Doc.prototype.setFont = function () {};
      Doc.prototype.setFontSize = function () {};
      Doc.prototype.setLineWidth = function () {};
      Doc.prototype.splitTextToSize = function (t) { return [String(t)]; };
      Doc.prototype.text = function (t) { texts.push(String(t)); };
      Doc.prototype.addPage = function () {};
      Doc.prototype.output = function () { return 'data:application/pdf;base64,UERG'; };
      h.w.jspdf = { jsPDF: Doc };
      h.w.llPdfFont = () => Promise.resolve('Rk9OVA==');
      const LINE = 'Общ камион с ' + T + ' · лист от 16.12.2026';
      const d1 = h.w.llLists.find(l => l.id === 'D1');
      d1.comment = 'Стоката ще бъде разтоварена в Търговище';
      let built = true;
      try { await h.w.llBuildPdf(d1, h.w.llItemsOf('D1'), ''); } catch (e) { built = String(e); }
      ok('llBuildPdf минава (D1)', built === true, String(built));
      const iC = texts.indexOf('Коментар: Стоката ще бъде разтоварена в Търговище');
      ok('PDF с връзка: редът е веднага след „Коментар:“', iC >= 0 && texts[iC + 1] === LINE, JSON.stringify(texts.slice(0, 8)));
      ok('… точно веднъж', texts.filter(t => t === LINE).length === 1);
      texts = [];
      const d2 = h.w.llLists.find(l => l.id === 'D2');
      built = true;
      try { await h.w.llBuildPdf(d2, h.w.llItemsOf('D2'), ''); } catch (e) { built = String(e); }
      ok('llBuildPdf минава (D2)', built === true, String(built));
      ok('PDF без връзка: няма ред „Общ камион“', texts.length > 0 && !texts.some(t => /Общ камион/.test(t)), JSON.stringify(texts.slice(0, 6)));
    }
  }

  section('10. Интеграционно: loading.js + notifications.js');
  {
    const f = fixture('T0');
    const h = await open(WH_D, f);
    if (h) {
      ok('updateBadges от notifications.js е зареден', typeof h.w.updateBadges === 'function');
      ok('llTruckLoad е зареден', typeof h.w.llTruckLoad === 'function');
      guard('updateBadges() не хвърля при свързан лист', () => h.w.updateBadges());
      await settle();
    }
  }

  report();
})();
