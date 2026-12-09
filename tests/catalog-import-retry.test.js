/* Импорт на SAP каталога (admin.js → batchUpsertCatalog / startCatalogImport).
   23.11.2026 при ~108 хил. реда една порция от 500 падна с 57014 (statement
   timeout — anon е с 3s); тогава браузърът започна да я дели на две половини.

   От С2 (09.12.2026, сесия spravochnici-s2) порциите минават през едж
   функцията spravochnici-api (catalog_upsert_batch) и ДЕЛЕНЕТО Е НА СЪРВЪРА
   (handler.ts upsertSplit, заковано в handler.test.ts). Браузърът:
     · праща порции по 500 с един import_id и part 1…N / parts / total;
     · 200 → минала; 500 partial → незаписани = failed от сървъра;
     · друг отказ (400 / 403) → цялата порция незаписана, БЕЗ повторен опит;
     · мрежов срив / 502–504 / 546 → същата порция още веднъж, после грешка;
     · съобщението казва точния брой НЕзаписани редове и номерата на порциите.

   Fetch е мокнат: всяка заявка към spravochnici-api се записва с размера и
   SAP кодовете си; сценарият решава отговора.

   Пускане:  node tests/catalog-import-retry.test.js .
*/
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, section, report, ticks } = H;

const ADMIN = { email: 'admin@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };

function rowsOf(n) {
  const out = [];
  for (let k = 0; k < n; k++) out.push({ sap_code: String(100000 + k), product_name: 'АРТ ' + k, default_unit: 'бр.' });
  return out;
}

/* decide(req) → 'ok' | {partial: N} | '400' | 'net' | '504'. req = {n, first, idx, body} */
function env(decide) {
  const h = boot({ modules: ['admin.js'], user: ADMIN, data: {} });
  h.w.currentSession = 'test-session';
  const sent = [];
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/spravochnici-api') < 0) return Promise.reject(new Error('неочакван адрес ' + url));
    const body = JSON.parse(init.body);
    const req = { n: body.rows.length, first: body.rows[0].sap_code, codes: body.rows.map(r => r.sap_code), idx: sent.length, body };
    const res = decide(req);
    req.res = res;
    sent.push(req);
    const reply = (st, b) => Promise.resolve({ ok: st < 400, status: st, json: () => Promise.resolve(b) });
    if (res === 'net') return Promise.reject(new TypeError('Failed to fetch'));
    if (res === 'ok') return reply(200, { ok: true, written: req.n, failed: 0, split: false });
    if (res === '504') return reply(504, { message: 'Gateway Timeout' });
    if (res && res.partial) return reply(500, { ok: false, reason: 'partial', message: 'Незаписани ' + res.partial + ' от ' + req.n + ' реда в порцията (statement timeout и при двете половини).', written: req.n - res.partial, failed: res.partial });
    return reply(400, { ok: false, reason: 'check', message: 'Базата отказа стойностите — провери ги.' });
  };
  h.w.console.error = () => {}; h.w.console.warn = () => {};
  h.sent = sent;
  return h;
}

function runUpsert(h, rows) {
  return new Promise(resolve => {
    const progress = [];
    h.w.batchUpsertCatalog(rows, (d, t, e) => progress.push([d, t, e]),
      (errorCount, firstError, failedRows, failedParts) => resolve({ errorCount, firstError, failedRows, failedParts, progress }));
  });
}
const shape = h => h.sent.map(x => x.n + (x.res === 'ok' ? '' : '!')).join('/');

(async function () {

  section('а) всичко OK → 0 грешки, порции по 500, един import_id, part 1…3');
  {
    const h = env(() => 'ok');
    const r = await runUpsert(h, rowsOf(1234));
    ok('0 грешки', r.errorCount === 0, r.errorCount);
    ok('0 незаписани реда', r.failedRows === 0, r.failedRows);
    ok('3 заявки: 500 / 500 / 234', shape(h) === '500/500/234', shape(h));
    ok('прогресът стига до 1234 / 1234', JSON.stringify(r.progress[r.progress.length - 1]) === '[1234,1234,0]');
    const b = h.sent.map(x => x.body);
    ok('действие catalog_upsert_batch, пропускът в тялото', b.every(x => x.action === 'catalog_upsert_batch' && x.session === 'test-session'));
    ok('един import_id (uuid) за целия импорт', /^[0-9a-f-]{36}$/.test(b[0].import_id) && b.every(x => x.import_id === b[0].import_id), b.map(x => x.import_id).join(','));
    ok('part 1,2,3 · parts 3 · total 1234', b.map(x => x.part).join(',') === '1,2,3' && b.every(x => x.parts === 3 && x.total === 1234),
      JSON.stringify(b.map(x => [x.part, x.parts, x.total])));
    ok('ключовете на тялото — само бял списък', b.every(x => Object.keys(x).sort().join(',') === 'action,import_id,part,parts,rows,session,total'), Object.keys(b[0]).join(','));
  }

  section('б) сървърът връща partial за порция 2 → точните незаписани, без повторение от браузъра');
  {
    const h = env(req => req.first === '100500' ? { partial: 250 } : 'ok');
    const r = await runUpsert(h, rowsOf(1234));
    ok('1 грешка, 250 незаписани (от сървъра, не 500)', r.errorCount === 1 && r.failedRows === 250, r.errorCount + '/' + r.failedRows);
    ok('3 заявки, без повторение', shape(h) === '500/500!/234', shape(h));
    ok('порция 2 в списъка', JSON.stringify(r.failedParts) === '[2]', JSON.stringify(r.failedParts));
    ok('firstError носи номера на порцията и текста на сървъра', /^порция 2 — 500: Незаписани 250/.test(String(r.firstError)), r.firstError);
  }

  section('в) 400 от сървъра → цялата порция незаписана, БЕЗ повторен опит');
  {
    const h = env(req => req.first === '100000' ? '400' : 'ok');
    const r = await runUpsert(h, rowsOf(1000));
    ok('само 2 заявки', shape(h) === '500!/500', shape(h));
    ok('1 грешка, 500 незаписани', r.errorCount === 1 && r.failedRows === 500, r.errorCount + '/' + r.failedRows);
  }

  section('г) мрежов срив → същата порция още веднъж');
  {
    const h = env(req => req.idx === 0 ? 'net' : 'ok');
    const r = await runUpsert(h, rowsOf(1000));
    ok('0 грешки след повтора', r.errorCount === 0 && r.failedRows === 0, r.errorCount + '/' + r.failedRows);
    ok('заявки: 500(net) / 500 / 500, повторът е със същите кодове', shape(h) === '500!/500/500' && h.sent[1].first === '100000', shape(h));
  }

  section('г2) 504 и на повтора → порцията е незаписана, импортът продължава');
  {
    const h = env(req => req.first === '100000' ? '504' : 'ok');
    const r = await runUpsert(h, rowsOf(1000));
    ok('два опита за порция 1, после порция 2', shape(h) === '500!/500!/500', shape(h));
    ok('1 грешка, 500 незаписани', r.errorCount === 1 && r.failedRows === 500, r.errorCount + '/' + r.failedRows);
  }

  section('д) цял импорт през бутона: порция 2 — partial 250; двоен клик — един импорт');
  {
    const h = env(req => req.first === '100500' ? { partial: 250 } : 'ok');
    const { w, doc } = h;
    let loaded = 0;
    w.loadCatalogAdmin = () => { loaded++; };
    w.openCatalogImportModal();
    const csv = 'Материал;Описание на Материал;БМЕ\n' +
      rowsOf(1234).map(x => x.sap_code + ';' + x.product_name + ';БР').join('\n');
    const file = new w.File([csv], 'ZMATERIALS.csv', { type: 'text/csv' });
    Object.defineProperty(doc.getElementById('catalog-file-inp'), 'files', { value: [file] });
    const go = [...doc.querySelectorAll('#catalog-import-ov button')].find(b => /Започни импорт/.test(b.textContent));
    realClick(w, go, 'Започни импорт');
    realClick(w, go, 'Започни импорт (втори път)');
    for (let k = 0; k < 60 && !loaded; k++) { await new Promise(r => setTimeout(r, 10)); await ticks(); }
    const txt = doc.getElementById('catalog-import-progress').textContent;
    ok('импортът стигна до края (loadCatalogAdmin)', loaded === 1, loaded);
    ok('двоен клик → 3 заявки, не 6', h.sent.length === 3, shape(h));
    ok('редовете — без updated_at (от сървъра)', h.sent.every(x => x.body.rows.every(r => !('updated_at' in r))));
    ok('съобщението: „250 от 1234 реда не са записани (порция 2)"', txt.indexOf('250 от 1234 реда не са записани (порция 2)') >= 0, txt);
    ok('червено', !!doc.getElementById('catalog-import-error') && !doc.getElementById('catalog-import-done'));
    ok('съобщението казва, че повторното пускане само обновява', txt.indexOf('повторното пускане само обновява') >= 0, txt);
  }

  report();
})();
