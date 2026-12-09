/* Справочници, етап С2 (сесия spravochnici-s2, 09.12.2026) — product_catalog
   (S4–S7) се пише САМО през едж функцията spravochnici-api; цените — през
   catalog_prices_batch (функцията вика rpc/catalog_set_sale_prices със service
   ключа). Проектът: claude/spravochnici-razliki-dizajn.md.

   Какво заковава:
   1. Реален клик: S4 „+ Добави артикул“ → Запази (двоен клик → една заявка);
      грешка → червен тост с причината, модалът остава.
   2. S5 „✕“ в резултатите от търсенето → confirm → catalog_item_delete.
   3. S6 импорт през бутона с малък файл от 2 порции (CATALOG_BATCH = 3), втората
      връща грешка → червено с номера на порцията, без „Готово“.
   4. S7 „💶 Цени (VKP2)“ → change на файловото поле → catalog_prices_batch.
   5. Шпионин на fetch през всичко: 0 POST / PATCH / DELETE към
      /rest/v1/product_catalog и 0 заявки към /rpc/catalog_set_sale_prices.
   6. Ключовете, които браузърът праща ⊆ белите списъци в handler.ts.
   7. reference.js: редакция от 5 на 3 въпроса → question_4…10 = null в заявката
      (точка 09-12-ref-entry-vaprosi-ne-se-chistyat, решение А).
   8. Статично (правило 7): в браузърния код (корена) и в tools/ няма запис към
      product_catalog и няма низ „/rpc/catalog_set_sale_prices“ в код.

   Мутационна проверка (09.12.2026) — всеки мутант върнат след пуска; базата
   преди и след кръга — exit 0 (този тест, catalog-import-retry,
   sap-prices-vkp2 и Deno тестовете на функцията). Резултатите — в
   claude/log/2026-12-09-spravochnici-s2.md.

   Пускане: node tests/spravochnici-s2.test.js .
*/
'use strict';

const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, fire, ok, section, report, ticks, btn } = H;

const ROOT = path.resolve(process.argv[2] || '.');
const HANDLER = fs.readFileSync(path.join(ROOT, 'supabase/functions/spravochnici-api/handler.ts'), 'utf8');
function constList(name) {
  const m = HANDLER.match(new RegExp('export const ' + name + ' = (\\[[\\s\\S]*?\\]);'));
  if (!m) throw new Error('няма ' + name + ' в handler.ts');
  return JSON.parse(m[1].replace(/,\s*\]/, ']'));
}
const BODY_KEYS_SRC = (HANDLER.match(/export const BODY_KEYS[\s\S]*?\n\};/) || [''])[0];
function bodyKeys(action) {
  const m = BODY_KEYS_SRC.match(new RegExp('\\b' + action + ': (\\[[^\\]]*\\])'));
  if (!m) throw new Error('няма BODY_KEYS за ' + action);
  return JSON.parse(m[1]);
}
const ROW_WL = { catalog_item_save: constList('CAT_ITEM_FIELDS'), catalog_upsert_batch: constList('CAT_IMPORT_FIELDS'),
  catalog_prices_batch: constList('CAT_PRICE_FIELDS') };

const ADMIN = { id: 'u-a', email: 'a@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };
const ACC = { id: 'u-b', email: 'b@temax.bg', display_name: 'Счетоводство', role: 'accounting', store_name: 'Централен офис' };
const TODAY = '2026-12-09';

function env(user, extra) {
  const h = boot(Object.assign({ modules: ['admin.js', 'reference.js'], user, data: {
    product_catalog: [{ sap_code: '1001', product_name: 'Бормашина', default_unit: 'бр.' }],
    warranty_subcategories: [{ id: 10, name: 'Бормашини' }], warranty_brands: [{ id: 1, name: 'Bosch' }],
    warranty_entries: [], warranty_templates: [], warranty_service_locations: [],
  } }, extra || {}));
  h.w.currentSession = 'test-session';
  h.w.today = () => TODAY;
  h.toasts = [];
  const t = h.w.toast;
  h.w.toast = (m, c) => { h.toasts.push([String(m), c]); return t(m, c); };
  h.raw = [];
  const orig = h.w.fetch;
  h.w.fetch = function (u, i) {
    h.raw.push({ url: String(u), method: String((i && i.method) || 'GET').toUpperCase() });
    return orig.apply(this, arguments);
  };
  h.w.console.error = () => {}; h.w.console.warn = () => {};
  return h;
}
const ALL = [];   /* всички заявки от всички секции — за шпионина */
const spr = h => h.calls.spravochnici;
const of = (h, a) => spr(h).filter(b => b.action === a);
const red = h => h.toasts.filter(t => t[1] === '#dc2626').map(t => t[0]);
const green = h => h.toasts.filter(t => t[1] !== '#dc2626').map(t => t[0]);
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn) { for (let k = 0; k < 100 && !fn(); k++) { await wait(10); await ticks(); } }
function done(h) { ALL.push(...h.raw); spr(h).forEach(b => BODIES.push(b)); }
const BODIES = [];

(async function run() {
  section('1. S4 — „+ Добави артикул“ → Запази (admin)');
  {
    const h = env(ADMIN);
    const { w, doc } = h;
    w.loadCatalogAdmin();
    await ticks();
    realClick(w, btn(doc.getElementById('catalog-admin-body'), '+ Добави артикул'), '+ Добави артикул');
    doc.getElementById('ci-sap').value = ' 2002 ';
    doc.getElementById('ci-name').value = 'Ъглошлайф';
    doc.getElementById('ci-unit').value = 'кашон';
    const save = btn(doc.getElementById('catalog-item-ov'), 'Запази');
    realClick(w, save, 'Запази');
    realClick(w, save, 'Запази (втори път)');
    await ticks();
    const s = of(h, 'catalog_item_save');
    ok('двоен клик → една заявка catalog_item_save', s.length === 1, 'заявки: ' + s.length);
    ok('тяло: fields {sap_code (trim), product_name, default_unit} — без updated_at',
      s[0] && JSON.stringify(s[0].fields) === '{"sap_code":"2002","product_name":"Ъглошлайф","default_unit":"кашон"}', JSON.stringify(s[0]));
    ok('пропускът е в тялото', s[0] && s[0].session === 'test-session');
    ok('модалът е затворен, зелен тост', !doc.getElementById('catalog-item-ov') && green(h).indexOf('✅ Запазено!') >= 0, JSON.stringify(h.toasts));
    done(h);
  }
  {
    const h = env(ADMIN, { spravochnici: () => ({ status: 403, body: { ok: false, reason: 'forbidden', message: 'Нямате право за това действие.' } }) });
    const { w, doc } = h;
    w.openAddCatalogItemModal();
    doc.getElementById('ci-sap').value = '2002';
    doc.getElementById('ci-name').value = 'Ъглошлайф';
    realClick(w, btn(doc.getElementById('catalog-item-ov'), 'Запази'), 'Запази (403)');
    await ticks();
    ok('403 → червен тост с причината', red(h).indexOf('Грешка при запис: Нямате право за това действие.') >= 0, JSON.stringify(h.toasts));
    ok('403 → модалът остава, без зелен тост', !!doc.getElementById('catalog-item-ov') && green(h).length === 0);
    realClick(w, btn(doc.getElementById('catalog-item-ov'), 'Запази'), 'Запази пак');
    await ticks();
    ok('след грешка може пак', of(h, 'catalog_item_save').length === 2);
    done(h);
  }

  section('2. S5 — „✕“ в търсенето → confirm → catalog_item_delete');
  {
    const h = env(ADMIN);
    const { w, doc } = h;
    w.loadCatalogAdmin();
    await ticks();
    doc.getElementById('catalog-search-inp').value = '1001';
    realClick(w, btn(doc.getElementById('catalog-admin-body'), 'Търси'), 'Търси');
    await ticks();
    const x = doc.querySelector('#catalog-search-results button[data-sap="1001"]');
    ok('редът 1001 е в резултатите', !!x);
    realClick(w, x, '✕ 1001');
    await ticks();
    const d = of(h, 'catalog_item_delete');
    ok('confirm и ЕДНА заявка catalog_item_delete {sap_code}', h.calls.confirm.length === 1 && d.length === 1 && d[0].sap_code === '1001' &&
      Object.keys(d[0]).sort().join(',') === 'action,sap_code,session', JSON.stringify(d));
    ok('зелен „Изтрито“', green(h).indexOf('✅ Изтрито!') >= 0, JSON.stringify(h.toasts));
    done(h);
  }

  section('3. S6 — импорт през бутона, 2 порции, втората с грешка');
  {
    let n = 0;
    const h = env(ADMIN, { spravochnici: b => b.action !== 'catalog_upsert_batch' ? null : (++n === 2
      ? { status: 500, body: { ok: false, reason: 'partial', message: 'Незаписани 2 от 2 реда в порцията (statement timeout и при двете половини).', written: 0, failed: 2 } }
      : { status: 200, body: { ok: true, written: b.rows.length, failed: 0 } }) });
    const { w, doc } = h;
    w.CATALOG_BATCH = 3;
    let loaded = 0;
    w.loadCatalogAdmin = () => { loaded++; };
    w.openCatalogImportModal();
    const csv = 'Материал;Описание на Материал;БМЕ;Група материали;EAN/UPC код\n' +
      '3001;Боя бяла;БР;Бои;3800001\n3002;Боя синя;КАШ;Бои;\n3003;"Резервоар, 80 л";M3;;\n3004;Валяк;БР;;\n3005;Четка;БР;;\n';
    Object.defineProperty(doc.getElementById('catalog-file-inp'), 'files', { value: [new w.File([csv], 'mini.csv', { type: 'text/csv' })] });
    const go = btn(doc.getElementById('catalog-import-ov'), 'Започни импорт');
    realClick(w, go, 'Започни импорт');
    realClick(w, go, 'Започни импорт (втори път)');
    await until(() => loaded);
    const s = of(h, 'catalog_upsert_batch');
    ok('двоен клик → един импорт: 2 заявки (3 + 2 реда)', s.length === 2 && s[0].rows.length === 3 && s[1].rows.length === 2, s.map(b => b.rows.length).join('/'));
    ok('import_id общ, part 1 / 2, parts 2, total 5', s.length === 2 && s[0].import_id === s[1].import_id && s[0].part === 1 && s[1].part === 2 &&
      s.every(b => b.parts === 2 && b.total === 5), JSON.stringify(s.map(b => [b.import_id, b.part, b.parts, b.total])));
    ok('редът: мярката нормализирана, празна категория / EAN → null, без updated_at',
      s[0] && JSON.stringify(s[0].rows[1]) === '{"sap_code":"3002","product_name":"Боя синя","default_unit":"кашон","category":"Бои","ean_code":null}' &&
      s[0].rows[2].product_name === 'Резервоар, 80 л' && s[0].rows[2].default_unit === 'm3', JSON.stringify(s[0] && s[0].rows));
    const txt = doc.getElementById('catalog-import-progress').textContent;
    ok('червено: „2 от 5 реда не са записани (порция 2)“', !!doc.getElementById('catalog-import-error') && txt.indexOf('2 от 5 реда не са записани (порция 2)') >= 0, txt);
    ok('първата грешка носи текста на сървъра', txt.indexOf('порция 2 — 500: Незаписани 2 от 2 реда') >= 0, txt);
    ok('без „Готово“ и с червен тост', !doc.getElementById('catalog-import-done') && red(h).some(t => /с грешки/.test(t)), JSON.stringify(h.toasts));
    done(h);
  }
  {
    const h = env(ADMIN);
    const { w, doc } = h;
    w.CATALOG_BATCH = 3;
    let loaded = 0;
    w.loadCatalogAdmin = () => { loaded++; };
    w.openCatalogImportModal();
    Object.defineProperty(doc.getElementById('catalog-file-inp'), 'files', { value: [new w.File(['Материал;Описание на Материал\n3001;А\n3002;Б\n'], 'ok.csv')] });
    realClick(w, btn(doc.getElementById('catalog-import-ov'), 'Започни импорт'), 'Започни импорт');
    await until(() => loaded);
    ok('всичко минало → зелено „Готово! Обработени 2“', (doc.getElementById('catalog-import-done') || {}).textContent === '✅ Готово! Обработени 2 артикула.');
    realClick(w, btn(doc.getElementById('catalog-import-ov'), 'Започни импорт'), 'Започни импорт пак');
    await until(() => loaded === 2);
    ok('след края — нов импорт може (пазачът е свален)', of(h, 'catalog_upsert_batch').length === 2, of(h, 'catalog_upsert_batch').length);
    done(h);
  }

  section('4. S7 — „💶 Цени (VKP2)“ → catalog_prices_batch');
  {
    const h = env(ADMIN, { spravochnici: b => b.action === 'catalog_prices_batch'
      ? { status: 200, body: { ok: true, updated: b.rows.filter(r => r.sap_code !== '9999').length, unknown: b.rows.filter(r => r.sap_code === '9999').map(r => r.sap_code) } } : null });
    const { w, doc } = h;
    const HEAD = ['Вид условие', 'Материал', 'Сума', 'Ценова единица', 'Единица на условие', 'Валиден от', 'Валидна до'];
    const aoa = [HEAD, ['VKP0', '1001', 25, 1, 'БР', '01.12.2026', '31.12.9999'], ['VKP0', '9999', 3, 1, 'БР', '01.12.2026', '31.12.9999'], ['VKA0', '1001', 1, 1, 'БР', '01.12.2026', '31.12.9999']];
    w.XLSX = { read: () => ({ SheetNames: ['S'], Sheets: { S: {} } }), utils: { sheet_to_json: () => aoa } };
    w.loadCatalogAdmin();
    await ticks();
    realClick(w, doc.getElementById('vkp-btn'), '💶 Цени (VKP2)');
    const inp = doc.getElementById('vkp-file');
    Object.defineProperty(inp, 'files', { value: [new w.File([new Uint8Array([1, 2])], 'VKP2.XLSX')], configurable: true });
    fire(w, inp, 'change');
    await until(() => doc.getElementById('vkp-done') || doc.getElementById('vkp-error'));
    const s = of(h, 'catalog_prices_batch');
    ok('една заявка catalog_prices_batch с 2 реда (VKP0)', s.length === 1 && s[0].rows.length === 2, JSON.stringify(s));
    ok('тяло: rows, uploaded_at (ISO), import_id, part 1 / parts 1 / total 2',
      s[0] && /^\d{4}-\d{2}-\d{2}T/.test(s[0].uploaded_at) && /^[0-9a-f-]{36}$/.test(s[0].import_id) && s[0].part === 1 && s[0].parts === 1 && s[0].total === 2,
      JSON.stringify(s[0]));
    ok('редът: {sap_code, price, unit, valid_from}', s[0] && JSON.stringify(s[0].rows[0]) === '{"sap_code":"1001","price":25,"unit":"БР","valid_from":"2026-12-01"}', JSON.stringify(s[0] && s[0].rows[0]));
    ok('„✅ Готово — обновени 1 цени.“ и 1 непознат', (doc.getElementById('vkp-done') || {}).textContent === '✅ Готово — обновени 1 цени.' &&
      /: 1 — 9999/.test((doc.getElementById('vkp-r-unknown') || {}).textContent || ''), (doc.getElementById('vkp-r-unknown') || {}).textContent);
    done(h);
  }
  {
    const h = env(ADMIN, { spravochnici: b => b.action === 'catalog_prices_batch' ? { status: 403, body: { ok: false, reason: 'forbidden', message: 'Нямате право за това действие.' } } : null });
    h.w.VKP_RETRY_MS = 0;
    h.w.loadCatalogAdmin();
    await ticks();
    const r = await h.w.vkpImportAoa([['Вид условие', 'Материал', 'Сума', 'Ценова единица', 'Единица на условие', 'Валиден от', 'Валидна до'],
      ['VKP0', '1001', 25, 1, 'БР', '01.12.2026', '31.12.9999']], 'x.xlsx');
    ok('отказ от сървъра → червено „Незаписани 1“, без „Готово“', !!h.doc.getElementById('vkp-error') && !h.doc.getElementById('vkp-done') && r.failedRows === 1,
      (h.doc.getElementById('vkp-progress') || {}).textContent);
    ok('в отчета — порцията и причината', /порция 1 — 403: Нямате право/.test(String(r.firstError)), r.firstError);
    done(h);
  }
  {
    const h = env(ACC);
    h.w.loadCatalogAdmin();
    await ticks();
    ok('accounting: без бутона „💶 Цени“', !h.doc.getElementById('vkp-btn'));
    done(h);
  }

  section('5. reference.js — редакция от 5 на 3 въпроса → question_4…10 = null');
  {
    const h = env(ACC);
    const { w, doc } = h;
    w.loadReference();
    await ticks();
    w.refSelBrand = '1'; w.refSelSubcat = '10';
    w.refEntry = { id: 100, brand_id: 1, subcategory_id: 10, question_1: 'А?', question_2: 'Б?', question_3: 'В?', question_4: 'Г?', question_5: 'Д?' };
    w.openRefEntryModal(100);
    ok('модалът показва 5-те въпроса', doc.getElementById('re-questions').value === 'А?\nБ?\nВ?\nГ?\nД?', doc.getElementById('re-questions').value);
    doc.getElementById('re-questions').value = 'А?\nБ?\n\nВ?';
    realClick(w, btn(doc.getElementById('refe-ov'), 'Запази'), 'Запази запис');
    await ticks();
    const s = of(h, 'ref_entry_save');
    const f = (s[0] && s[0].fields) || {};
    ok('question_1..3 — новите', f.question_1 === 'А?' && f.question_2 === 'Б?' && f.question_3 === 'В?', JSON.stringify(f));
    const rest = [4, 5, 6, 7, 8, 9, 10].map(i => f['question_' + i]);
    ok('question_4..10 — null (ключът е в заявката)', rest.every(x => x === null) && [4, 5, 10].every(i => ('question_' + i) in f), JSON.stringify(rest));
    w.openRefEntryModal(null);
    doc.querySelectorAll('.re-subcat-cb').forEach(c => { c.checked = true; });
    doc.getElementById('re-brand').value = '1';
    doc.getElementById('re-questions').value = '';
    realClick(w, btn(doc.getElementById('refe-ov'), 'Добави'), 'Добави запис без въпроси');
    await ticks();
    const g = (of(h, 'ref_entry_save')[1] || {}).fields || {};
    ok('нов запис без въпроси → 10 × null', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].every(i => g['question_' + i] === null), JSON.stringify(g));
    done(h);
  }

  section('6. Шпионин на fetch през всички секции');
  {
    const writes = ALL.filter(r => /\/rest\/v1\/product_catalog\b/.test(r.url) && ['POST', 'PATCH', 'DELETE', 'PUT'].indexOf(r.method) >= 0);
    ok('0 POST / PATCH / DELETE към /rest/v1/product_catalog', writes.length === 0, JSON.stringify(writes));
    const rpc = ALL.filter(r => /\/rpc\/catalog_set_sale_prices/.test(r.url));
    ok('0 заявки към /rpc/catalog_set_sale_prices', rpc.length === 0, JSON.stringify(rpc));
    ok('заявките към spravochnici-api са стигнали (иначе горните са празни нули)', ALL.filter(r => /functions\/v1\/spravochnici-api/.test(r.url)).length >= 10,
      ALL.filter(r => /functions\/v1\/spravochnici-api/.test(r.url)).length);
  }

  section('7. Ключовете ⊆ белите списъци в handler.ts');
  {
    const bad = [];
    BODIES.filter(b => /^catalog_/.test(b.action)).forEach(b => {
      const allowed = ['action', 'session'].concat(bodyKeys(b.action));
      Object.keys(b).forEach(k => { if (allowed.indexOf(k) < 0) bad.push(b.action + ': ' + k); });
      const rows = b.action === 'catalog_item_save' ? [b.fields || {}] : (b.rows || []);
      rows.forEach(r => Object.keys(r).forEach(k => { if (ROW_WL[b.action] && ROW_WL[b.action].indexOf(k) < 0) bad.push(b.action + ' ред: ' + k); }));
    });
    ok('проверени ' + BODIES.filter(b => /^catalog_/.test(b.action)).length + ' тела, 0 непозволени ключа', bad.length === 0, bad.join(', '));
  }

  section('8. Правило 7 — product_catalog: никакъв запис в браузърния код и tools/');
  {
    const files = fs.readdirSync(ROOT).filter(f => /\.js$/.test(f)).map(f => path.join(ROOT, f));
    (function walk(d) {
      fs.readdirSync(d, { withFileTypes: true }).forEach(e => {
        const p = path.join(d, e.name);
        if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); } else if (/\.js$/.test(e.name)) files.push(p);
      });
    })(path.join(ROOT, 'tools'));
    const hits = [];
    files.forEach(f => {
      const src = fs.readFileSync(f, 'utf8');
      const rel = path.relative(ROOT, f).replace(/\\/g, '/');
      const line = i => src.slice(0, i).split('\n').length;
      let m;
      const reHelper = /\b(sbPost|sbPostReturn|sbPatch|sbDelete)\(\s*['"]product_catalog['"]/g;
      while ((m = reHelper.exec(src))) hits.push(rel + ':' + line(m.index) + ' ' + m[1]);
      const reRaw = /method\s*:\s*['"](POST|PATCH|DELETE|PUT)['"]/g;
      while ((m = reRaw.exec(src))) {
        const ctx = src.slice(Math.max(0, m.index - 400), m.index + 200);
        if (/\/product_catalog\b/.test(ctx)) hits.push(rel + ':' + line(m.index) + ' fetch ' + m[1]);
      }
      const reRpc = /['"][^'"\n]*rpc\/catalog_set_sale_prices/g;
      while ((m = reRpc.exec(src))) hits.push(rel + ':' + line(m.index) + ' rpc');
    });
    ok('0 места (' + files.length + ' файла)', hits.length === 0, '\n      ' + hits.join('\n      '));
  }

  report();
})();
