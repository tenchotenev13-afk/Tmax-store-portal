/* „🔐 ЕГН“ → „💾 Запиши N“ (grEgnApply в grafik.js), 15.12.2026: на живо записът на 259 ЕГН отне 34 сек. без знак на
   екрана и беше натиснат два пъти. Докато сървърът отговори — бутонът е заключен и пише „⏳ Записва…“; повторен клик —
   нищо (една заявка); грешка — червен toast и бутонът се отключва със стария текст; успех — „🔐 Записани N ЕГН“.
   Истински кликове по inline onclick (realClick), grApi — с отложен отговор.
   node tests/grafik-egn-busy.test.js . */
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, realClick, ticks } = H;

(async () => {
  section('„💾 Запиши N“ — заключване по време на записа');
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' }, data: {}, globals: { currentSession: 'sess.sig' } });
  const w = h.w, d = h.doc;
  const toasts = [];
  const t0 = w.toast; w.toast = (m, c) => { toasts.push({ m, c }); return t0(m, c); };
  const calls = [];
  let resolveNext = null;
  w.grApi = (action, payload) => { calls.push({ action, payload }); return new Promise(res => { resolveNext = res; }); };
  let shown = 0;
  w.grEgnShow = () => { shown++; const x = d.getElementById('gr-egn-host'); if (x) x.innerHTML = ''; return Promise.resolve(); };
  const render = () => {
    w.grEgnImp = { res: { counts: { new: 2 }, rows: [{ i: 0, status: 'new' }, { i: 1, status: 'new' }] },
      rows: [{ name: 'Иван Тестов', store: 'Кърджали', egn: '7501020018', line: 3 }, { name: 'Петя Тестова', store: 'Кърджали', egn: '8805151235', line: 4 }] };
    let host = d.getElementById('gr-egn-host');
    if (!host) { host = d.createElement('div'); host.id = 'gr-egn-host'; d.body.appendChild(host); }
    host.innerHTML = w.grEgnImpHtml();
    return d.getElementById('gr-egn-apply');
  };
  const b0 = render();
  const txt0 = b0 && b0.textContent;
  ok('бутонът „💾 Запиши 2 (нови и смени)“ е на екрана, отключен', !!b0 && /💾 Запиши 2/.test(txt0) && !b0.disabled, txt0);

  await guard('клик 1', () => { realClick(w, b0, '💾 Запиши'); });
  const b1 = d.getElementById('gr-egn-apply');
  ok('след клика, докато сървърът мълчи: заключен, „⏳ Записва…“, една заявка egn_import apply: true',
    b1.disabled === true && b1.textContent === '⏳ Записва…' && calls.length === 1 && calls[0].action === 'egn_import' && calls[0].payload.apply === true && calls[0].payload.rows.length === 2,
    JSON.stringify([b1.disabled, b1.textContent, calls.length]));
  // Повторен клик по време на записа: realClick изпълнява onclick и на disabled бутон — проверява се и защитата в кода.
  await guard('клик 2 (по време на записа)', () => { realClick(w, b1, '💾 Запиши повторно'); w.grEgnApply(); });
  ok('повторен клик по време на записа — нищо: пак една заявка, бутонът — същият', calls.length === 1 && b1.disabled === true && b1.textContent === '⏳ Записва…', calls.length);

  resolveNext({ ok: false, status: 500, data: { message: 'Вътрешна грешка.' } });
  await ticks(4);
  const b2 = d.getElementById('gr-egn-apply');
  const red = toasts.filter(t => t.c === '#dc2626').pop();
  ok('грешка от сървъра → червен toast със съобщението', !!red && red.m === 'Вътрешна грешка.', JSON.stringify(toasts));
  ok('…бутонът се отключва със стария текст, прегледът остава', !!b2 && b2.disabled === false && b2.textContent === txt0 && !!w.grEgnImp && shown === 0, b2 && b2.textContent);

  await guard('клик 3 (след грешката)', () => { realClick(w, b2, '💾 Запиши пак'); });
  ok('след грешката бутонът пак работи: втора заявка, заключен', calls.length === 2 && b2.disabled === true && b2.textContent === '⏳ Записва…', calls.length);
  resolveNext({ ok: true, status: 200, data: { ok: true, written: 2 } });
  await ticks(4);
  ok('успех → „🔐 Записани 2 ЕГН“, прегледът се затваря (grEgnShow), повече заявки няма',
    toasts.some(t => t.m === '🔐 Записани 2 ЕГН') && w.grEgnImp === null && shown === 1 && calls.length === 2, JSON.stringify(toasts.map(t => t.m)));

  const b4 = render();
  await guard('клик 4 (нов импорт)', () => { realClick(w, b4, '💾 Запиши — нов импорт'); });
  ok('нов импорт след успеха — бутонът не е останал „зает“: трета заявка', calls.length === 3 && b4.textContent === '⏳ Записва…', calls.length);
  resolveNext({ ok: true, status: 200, data: { ok: true, written: 2 } });
  await ticks(4);

  report();
})();
