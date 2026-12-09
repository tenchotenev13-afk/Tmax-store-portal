/* portal-version-dirty-forms.test.js — формите направо в таба (не в модал),
   в които обектите въвеждат всеки ден, спират автоматичното презареждане при
   нова версия на портала (data-dirty-track, 08.12.2026, portal-version-refresh):
   ПОС отчет, Главна каса, Z-оборот, Сторно (Каса), Онлайн магазин, бланката в
   Разлики. За всяка: рендер → без въвеждане НЕ е незаписана работа → реално
   въвеждане (стойност + input събитие) → нова версия → лента, без reload →
   нов рендер (както след запис) → маркерът го няма.

   node tests/portal-version-dirty-forms.test.js .                            */
'use strict';

const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, section, report, ticks } = H;

async function guard(name, fn) {
  try { await fn(); ok(name + ' — без грешка', true); }
  catch (e) { ok(name + ' — без грешка', false, e && e.stack); }
}

const KASA_USER = { id: 'u-k', email: 'karlovo@temax.bg', display_name: 'Управител Карлово', role: 'manager', store_name: 'Карлово' };
const ADMIN = { id: 'u-ad', email: 'ad@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис', notify_groups: [] };
const STORE = { id: 'u-vr', email: 'vraca@temax.bg', display_name: 'Враца', role: 'manager', store_name: 'Враца', assigned_stores: ['Враца'] };

/* Обща подготовка: версия v1 в таба, v2 в базата, reload се брои. */
function arm(h) {
  const st = { reloads: 0 };
  h.w.portalReload = () => { st.reloads++; };
  h.w.portalVersionLoaded = 'v1';
  h.setData('app_settings', [{ value: 'v2' }]);
  return st;
}
/* Първото видимо текстово/числово поле в контейнера — като човек, който пише. */
function firstField(box) {
  const els = box.querySelectorAll('input,textarea');
  for (let i = 0; i < els.length; i++) {
    const t = (els[i].getAttribute('type') || 'text').toLowerCase();
    if (['hidden', 'date', 'checkbox', 'radio', 'file', 'button', 'submit'].indexOf(t) >= 0) continue;
    if (els[i].disabled || els[i].readOnly) continue;
    return els[i];
  }
  return null;
}
function typeInto(w, el, v) { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); }

/* Една форма: render() рисува, box() връща контейнера на формата. */
async function checkForm(label, h, render, box) {
  const { w, doc } = h;
  const st = arm(h);
  render();
  await ticks(4);
  const b = box();
  ok(label + ': формата е на екрана', !!b);
  if (!b) return;
  const tr = b.closest('[data-dirty-track]') || b.querySelector('[data-dirty-track]');
  ok(label + ': има data-dirty-track', !!tr);
  ok(label + ': без въвеждане → НЕ е незаписана работа', w.portalHasUnsaved() === false);
  const f = firstField(b);
  ok(label + ': има поле за въвеждане', !!f);
  if (!f) return;
  typeInto(w, f, '12');
  ok(label + ': след въвеждане → незаписана работа', w.portalHasUnsaved() === true);
  const r = await w.portalVersionCheck();
  ok(label + ': нова версия → лента, без reload', r === 'banner' && st.reloads === 0 && !!doc.getElementById('portal-version-banner'), r + ' / reloads ' + st.reloads);
  render();
  await ticks(4);
  ok(label + ': нов рендер (както след запис) → маркерът е махнат', w.portalHasUnsaved() === false);
  const ban = doc.getElementById('portal-version-banner'); if (ban) ban.remove();
}

(async () => {
  section('1. Каса — ПОС отчет, Главна каса, Z-оборот, Сторно');
  await guard('kasa', async () => {
    const h = boot({ modules: ['kasa.js', 'kasa-docs.js', 'history.js'], user: KASA_USER,
      data: { kasa_reports: [], kasa_glavna: [], kasa_zoborot: [], kasa_storno: [], kasa_storno_items: [], product_catalog: [], stores: [] } });
    const kasa = () => h.doc.getElementById('mod-kasa');
    const formBox = () => kasa().firstElementChild;
    await checkForm('ПОС отчет', h, () => h.w.openKasaForm(null), formBox);
    h.w.kasaGlavna = {};
    await checkForm('Главна каса', h, () => h.w.renderGlavna(), formBox);
    h.w.zoborotData = {};
    await checkForm('Z-оборот', h, () => h.w.renderZoborot(), formBox);
    h.w.kasaView = 'storno';
    await checkForm('Сторно', h, () => h.w.openStornoForm(null), formBox);
    h.close();
  });

  section('2. Онлайн магазин — формата за деня');
  await guard('online-oborot', async () => {
    const h = boot({ modules: ['online-oborot.js'], user: ADMIN, globals: { currentSession: 'p.s' },
      onlineOborot: (b) => b.action === 'me'
        ? { status: 200, body: { ok: true, admin: true, group: true, name: 'Админ', today: '2026-12-08', currency: 'EUR' } }
        : { status: 200, body: { ok: true, rows: [], today: '2026-12-08' } } });
    h.w.setupTabsForRole(); await ticks(4);
    realClick(h.w, h.doc.getElementById('tab-online-oborot'), 'таб Онлайн магазин'); await ticks(8);
    await checkForm('Онлайн магазин', h, () => h.w.oorRender(), () => h.doc.getElementById('oor-form'));
    h.close();
  });

  section('3. Разлики — бланката');
  await guard('diff-blank', async () => {
    const h = boot({ modules: ['stock-returns.js', 'stock-differences.js'], user: STORE,
      data: { stock_differences: [], differences_reports: [], stock_returns: [], product_catalog: [] } });
    h.w.sdData = []; h.w.diffReports = [];
    await checkForm('Бланка в Разлики', h, () => h.w.openDiffSubmitModal(), () => h.doc.getElementById('diff-submit-ov'));
    /* Затворена без запис (класът open пада) → пак не се брои */
    const ov = h.doc.getElementById('diff-submit-ov');
    typeInto(h.w, firstField(ov), '5');
    ov.classList.remove('open'); await ticks(2);
    ok('Бланка в Разлики: затворена без запис → не е незаписана работа', h.w.portalHasUnsaved() === false);
    h.close();
  });

  report();
})();
