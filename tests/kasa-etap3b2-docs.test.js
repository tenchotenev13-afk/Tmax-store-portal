/* Каса, етап 3б-2 (03.12.2026) — Документи (W17–W18) само през kasa-api.

   Каса → „📎 Прикачени документи“ → „+ Прикачи“ (kasa-docs.js handleDocUpload
   → uploadKasaDoc → kasaDocRegister):
     1) kasa-api doc_upload_url {store, date, report_type, doc_type, file_name, size, mime}
     2) PUT на файла към подписания адрес (без публичния ключ)
     3) kasa-api doc_register {path, file_name}
   Шпионин на fetch: 0 заявки към /storage/v1/object/kasa-docs (старият POST с
   anon ключа) и 0 POST към /rest/v1/kasa_documents. Над 15 MB и вид извън
   JPG / PNG / PDF не тръгват изобщо (нито kasa-api, нито PUT). Паднал
   doc_register след успешно качване → червено + видим маркер „🔁 Впиши пак“.

   Мутанти (03.12.2026) — резултатът е в отчета на сесията и в
   claude/log/2026-12-03-kasa-etap3b2.md.

   Пускане:  node tests/kasa-etap3b2-docs.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, fire, ok, section, report, dayOffset, ticks, realClick } = H;

const ROOT = path.resolve(process.argv[2] || '.');
const STORE = 'Троян';
const USER = { email: 'troyan@temax.bg', display_name: 'Управител Троян', role: 'manager', store_name: STORE };
const DAY = dayOffset(-1);
const MB15 = 15 * 1024 * 1024;

function env(opts) {
  opts = opts || {};
  const h = boot({ modules: ['kasa.js', 'kasa-docs.js', 'history.js'], user: USER, fail: opts.fail, kasaApi: opts.kasaApi,
    data: { kasa_reports: [], kasa_glavna: [], kasa_zoborot: [], kasa_documents: [], stores: [] } });
  try { h.w.localStorage.removeItem('kasaDocPending'); } catch (e) {}
  h.w.kasaSetDate(DAY);
  /* Шпионин: ВСЯКА заявка на браузъра, с метода и заглавните редове. */
  h.net = [];
  const base = h.w.fetch;
  h.w.fetch = function (url, o) {
    o = o || {};
    h.net.push({ url: String(url), method: String(o.method || 'GET').toUpperCase(), headers: o.headers || {}, body: o.body });
    return base.apply(this, arguments);
  };
  h.prompts = 0;
  h.w.prompt = () => { h.prompts++; return Object.prototype.hasOwnProperty.call(opts, 'answer') ? opts.answer : '1'; };
  h.toasts = [];
  const prev = h.w.toast;
  h.w.toast = (m, c) => { h.toasts.push({ m: m, c: c }); return prev(m, c); };
  const box = h.doc.createElement('div'); box.id = 'docs-section-pos';
  h.doc.getElementById('mod-kasa').appendChild(box);
  h.w.renderDocsSection('docs-section-pos', 'pos', []);
  return h;
}
const settle = async () => { for (let i = 0; i < 25; i++) { await ticks(3); await new Promise(r => setTimeout(r, 5)); } };
/* Реален клик по „+ Прикачи“ (label → input) и избор на файлове. spec: [име, вид, размер]. */
async function pick(h, specs) {
  const inp = h.doc.getElementById('doc-file-pos');
  let clicked = 0;
  inp.addEventListener('click', () => { clicked++; });
  inp.closest('label').click();
  h.labelOpened = clicked;
  const files = specs.map(s => {
    const f = new h.w.File(['x'], s[0], { type: s[1] });
    if (s[2] !== undefined) Object.defineProperty(f, 'size', { value: s[2] });
    return f;
  });
  Object.defineProperty(inp, 'files', { value: files, configurable: true });
  let v = 'C:\\fakepath\\' + specs[0][0];
  Object.defineProperty(inp, 'value', { get: () => v, set: x => { v = x; }, configurable: true });
  fire(h.w, inp, 'change');
  await settle();
  return { value: () => v };
}
const ANON = /eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inhpd2tkaXFxcGxnZGNya2V3Z3R2Iiwicm9sZSI6ImFub24i/;
const hdrs = c => JSON.stringify(c.headers || {});
const oldStorage = h => h.net.filter(c => c.url.indexOf('/storage/v1/object/kasa-docs') >= 0);
const anonStorage = h => h.net.filter(c => c.url.indexOf('/storage/v1/') >= 0 && ANON.test(hdrs(c)));
const restDocPost = h => h.net.filter(c => c.url.indexOf('/rest/v1/kasa_documents') >= 0 && c.method !== 'GET');
const puts = h => h.net.filter(c => c.method === 'PUT');
const acts = (h, a) => h.calls.kasaApi.filter(b => b && b.action === a);
const green = h => h.toasts.filter(t => t.m.indexOf('✅') === 0);
const red = h => h.toasts.filter(t => t.c === '#dc2626');
const noTraffic = (h, label) => {
  ok(label + ': нито doc_upload_url', acts(h, 'doc_upload_url').length === 0, acts(h, 'doc_upload_url').length);
  ok(label + ': нито PUT', puts(h).length === 0, puts(h).length);
  ok(label + ': нито doc_register', acts(h, 'doc_register').length === 0);
};

(async function run() {

  section('1. Статично: в kasa-docs.js няма стария път');
  {
    const src = fs.readFileSync(path.join(ROOT, 'kasa-docs.js'), 'utf8');
    ok('без публичния ключ (JWT) в kasa-docs.js', !ANON.test(src));
    ok('без /storage/v1 адрес в kasa-docs.js', src.indexOf('/storage/v1') < 0);
    ok("без sbPost('kasa_documents')", !/sbPost\w*\(\s*'kasa_documents'/.test(src));
    ok('accept остава .pdf,.jpg,.jpeg,.png', /accept="\.pdf,\.jpg,\.jpeg,\.png"/.test(src));
  }

  section('2. Успешно качване (реален клик) → doc_upload_url → PUT → doc_register');
  {
    const h = env({ answer: '1' });
    await pick(h, [['z-отчет.jpg', 'image/jpeg', 2 * 1024 * 1024]]);
    ok('кликът по „+ Прикачи“ стига до полето за файл', h.labelOpened === 1, h.labelOpened);
    const u = acts(h, 'doc_upload_url');
    if (ok('една doc_upload_url', u.length === 1, u.length)) {
      ok('тялото: обект, ден, видове, име, размер, вид', u[0].store === STORE && u[0].date === DAY && u[0].report_type === 'pos' &&
        u[0].doc_type === 'z_report' && u[0].file_name === 'z-отчет.jpg' && u[0].size === 2 * 1024 * 1024 && u[0].mime === 'image/jpeg', JSON.stringify(u[0]));
      ok('пропускът е в тялото', 'session' in u[0]);
    }
    const p = puts(h);
    if (ok('един PUT', p.length === 1, p.length)) {
      ok('PUT към подписания адрес', /\/storage\/v1\/object\/upload\/sign\/kasa-docs\/s\/.+\?token=test$/.test(p[0].url), p[0].url);
      ok('PUT без Authorization / apikey', !/authorization|apikey/i.test(hdrs(p[0])), hdrs(p[0]));
      ok('PUT с Content-Type = вида', p[0].headers['Content-Type'] === 'image/jpeg', hdrs(p[0]));
      ok('PUT носи самия файл', p[0].body && p[0].body.name === 'z-отчет.jpg');
    }
    const r = acts(h, 'doc_register');
    if (ok('една doc_register', r.length === 1, r.length)) {
      ok('doc_register с пътя от сървъра', r[0].path === h.calls.storagePut[0].url.split('/kasa-docs/')[1].split('?')[0], r[0].path);
      ok('doc_register — само път и име (без обект / размер / кой)', Object.keys(r[0]).sort().join() === 'action,file_name,path,session', Object.keys(r[0]).join());
    }
    ok('0 заявки към /storage/v1/object/kasa-docs', oldStorage(h).length === 0, JSON.stringify(oldStorage(h).map(c => c.url)));
    ok('0 заявки към storage с публичния ключ', anonStorage(h).length === 0);
    ok('0 POST към /rest/v1/kasa_documents', restDocPost(h).length === 0);
    ok('зелено „✅ Документът е качен!“', green(h).some(t => t.m.indexOf('Документът е качен') >= 0), JSON.stringify(h.toasts));
    ok('червено няма', red(h).length === 0, JSON.stringify(h.toasts));
    const seq = h.net.map(c => c.method === 'PUT' ? 'PUT' : (/kasa-api/.test(c.url) ? JSON.parse(c.body).action : '')).filter(x => /^(PUT|doc_)/.test(x));
    ok('редът: doc_upload_url → PUT → doc_register', seq.join(',') === 'doc_upload_url,PUT,doc_register', seq.join(','));
    h.close();
  }

  section('3. Над 15 MB → не тръгва; точно 15 MB → тръгва');
  {
    const h = env({ answer: '1' });
    await pick(h, [['голям.jpg', 'image/jpeg', MB15 + 1]]);
    noTraffic(h, '15 MB + 1 байт');
    ok('без въпрос за вида', h.prompts === 0, h.prompts);
    ok('червено „файлът е над 15 MB“', red(h).some(t => t.m.indexOf('файлът е над 15 MB') >= 0 && t.m.indexOf('голям.jpg') >= 0), JSON.stringify(h.toasts));
    h.close();
    const h2 = env({ answer: '1' });
    await pick(h2, [['точно.pdf', 'application/pdf', MB15]]);
    ok('точно 15 MB: doc_upload_url + PUT + doc_register', acts(h2, 'doc_upload_url').length === 1 && puts(h2).length === 1 && acts(h2, 'doc_register').length === 1);
    h2.close();
  }

  section('4. Грешен вид (BMP, Excel) → не тръгва, със съобщение; празен вид + .jpg → JPG');
  {
    const h = env({ answer: '1' });
    await pick(h, [['скан.bmp', 'image/bmp', 1000]]);
    noTraffic(h, 'BMP');
    ok('червено „качи JPG, PNG или PDF — BMP запази като JPG“', red(h).some(t => t.m.indexOf('качи JPG, PNG или PDF — BMP запази като JPG') >= 0), JSON.stringify(h.toasts));
    h.close();
    const h2 = env({ answer: '1' });
    await pick(h2, [['таблица.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 1000]]);
    noTraffic(h2, 'Excel');
    h2.close();
    const h3 = env({ answer: '1' });
    await pick(h3, [['снимка.JPG', '', 1000]]);
    const u = acts(h3, 'doc_upload_url');
    ok('празен вид + .JPG → mime image/jpeg', u.length === 1 && u[0].mime === 'image/jpeg', JSON.stringify(u));
    h3.close();
  }

  section('4б. Content-Type на PUT = проверения вид, не суровия file.type (празен тип — PDF на Windows)');
  {
    const cases = [['отчет.pdf', '', 'application/pdf'], ['снимка.jpeg', '', 'image/jpeg'], ['екран.PNG', '', 'image/png'],
      ['z.pdf', 'APPLICATION/PDF', 'application/pdf']];
    for (const [name, type, want] of cases) {
      const h = env({ answer: '1' });
      await pick(h, [[name, type, 1000]]);
      const p = puts(h), u = acts(h, 'doc_upload_url');
      ok(name + ' (тип „' + type + '“): PUT с Content-Type ' + want,
        p.length === 1 && p[0].headers['Content-Type'] === want, p.length && hdrs(p[0]));
      ok(name + ': същият вид и в doc_upload_url', u.length === 1 && u[0].mime === want, JSON.stringify(u.map(x => x.mime)));
      h.close();
    }
  }

  section('5. Няколко файла — всеки със свой резултат; въпросът — веднъж');
  {
    let n = 0;
    const h = env({ answer: '4', fail: { POST: url => (/kasa_documents/.test(url) && ++n === 2) ? { status: 500, body: { message: 'boom' } } : null } });
    await pick(h, [['a.pdf', 'application/pdf', 100], ['b.bmp', 'image/bmp', 100], ['c.png', 'image/png', 100], ['d.jpg', 'image/jpeg', 100]]);
    ok('въпросът за вида — веднъж', h.prompts === 1, h.prompts);
    ok('BMP не тръгва: 3 doc_upload_url', acts(h, 'doc_upload_url').length === 3, acts(h, 'doc_upload_url').length);
    ok('3 PUT', puts(h).length === 3);
    ok('2 зелени', green(h).length === 2, JSON.stringify(h.toasts));
    ok('2 червени (BMP + паднало вписване)', red(h).length === 2, JSON.stringify(h.toasts));
    ok('червеното за BMP носи името', red(h).some(t => t.m.indexOf('b.bmp') >= 0));
    h.close();
  }

  section('6. doc_register пада след качване → червено + маркер „🔁 Впиши пак“; повторът го маха');
  {
    let failing = true;
    const h = env({ answer: '1', fail: { POST: url => (failing && /kasa_documents/.test(url)) ? { status: 500, body: { message: 'boom' } } : null } });
    await pick(h, [['z.pdf', 'application/pdf', 100]]);
    ok('PUT е минал', puts(h).length === 1);
    const r = red(h);
    ok('червено „качен, но НЕ е вписан“ с името', r.length === 1 && r[0].m.indexOf('z.pdf') >= 0 && r[0].m.indexOf('НЕ е вписан') >= 0, JSON.stringify(h.toasts));
    ok('зелено НЯМА', green(h).length === 0, JSON.stringify(h.toasts));
    const mark = h.doc.getElementById('kasa-doc-pending');
    ok('маркерът се вижда в секцията', !!mark && mark.textContent.indexOf('z.pdf') >= 0, mark && mark.textContent);
    const btnR = h.doc.querySelector('#kasa-doc-pending .kasa-doc-retry');
    if (ok('бутон „🔁 Впиши пак“', !!btnR)) {
      failing = false;
      const before = acts(h, 'doc_register').length;
      realClick(h.w, btnR, 'Впиши пак');
      await settle();
      const regs = acts(h, 'doc_register');
      ok('повторът вика doc_register със същия път, без ново качване', regs.length === before + 1 && regs[regs.length - 1].path === regs[0].path && puts(h).length === 1);
      ok('зелено след повтора', green(h).length === 1, JSON.stringify(h.toasts));
      ok('маркерът изчезва', !h.doc.getElementById('kasa-doc-pending'));
    }
    ok('0 POST към /rest/v1/kasa_documents', restDocPost(h).length === 0);
    h.close();
  }

  section('7. Отказ от kasa-api при doc_upload_url → червено със съобщението, без PUT');
  {
    const h = env({ answer: '1', kasaApi: b => b && b.action === 'doc_upload_url'
      ? { status: 400, body: { ok: false, reason: 'too_big', message: 'Файлът е над 15 MB — намали го (по-ниска резолюция) и опитай пак.' } } : null });
    await pick(h, [['z.jpg', 'image/jpeg', 100]]);
    ok('без PUT', puts(h).length === 0);
    ok('без doc_register', acts(h, 'doc_register').length === 0);
    ok('червено със съобщението на сървъра', red(h).some(t => t.m.indexOf('над 15 MB') >= 0 && t.m.indexOf('z.jpg') >= 0), JSON.stringify(h.toasts));
    h.close();
  }

  section('8. PUT пада → червено, без doc_register, без маркер');
  {
    const h = env({ answer: '1', fail: { PUT: { status: 413, body: { message: 'too large' } } } });
    await pick(h, [['z.jpg', 'image/jpeg', 100]]);
    ok('PUT опитан', puts(h).length === 1);
    ok('без doc_register', acts(h, 'doc_register').length === 0);
    ok('червено с името', red(h).some(t => t.m.indexOf('z.jpg') >= 0 && t.m.indexOf('413') >= 0), JSON.stringify(h.toasts));
    ok('маркер няма (нищо не е качено)', !h.doc.getElementById('kasa-doc-pending'));
    h.close();
  }

  report();
})();
