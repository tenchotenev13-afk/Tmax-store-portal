/* Работен график (Тенчо, 23.12.2026): „📨 Кой получава писмата за обекта“ в Администрация — ред = имейл + обекти;
   добавяне, махане на един обект и на целия ред, само admin (Теодор с „нулира ПИН“ не я вижда); бележката
   за известието при „✔ Одобри“ (стъпка 2). grafik-api е фалшив сървър; правилата му — в handler.test.ts.
   node tests/grafik-poluchateli.test.js . */
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, ticks, realClick } = H;
const ADM = { id: 'u-adm', email: 'ten.tenev@temax.bg', display_name: 'Тенчо', role: 'admin', store_name: 'Централен офис' };
const TEO = { id: 'u-teo', email: 'teo@temax.bg', display_name: 'Теодор', role: 'admin', store_name: 'Централен офис' };
const YELLOW = '#d97706';

function env(user, opt) {
  opt = opt || {};
  const full = user === ADM;
  const S = { calls: [], seq: 0, rows: [
    { id: 'x1', email: 'dop@temax.bg', store_name: 'Кърджали', name: 'Допълнителен', active: true },
    { id: 'x2', email: 'dop@temax.bg', store_name: 'Раднево', name: 'Допълнителен', active: true },
    { id: 'x3', email: 'star@temax.bg', store_name: 'Шумен', name: '<img src=x>', active: false }] };
  const R = body => ({ status: 200, body: Object.assign({ ok: true }, body) });
  const deny = { status: 403, body: { ok: false, reason: 'forbidden', message: 'Само admin.' } };
  S.handle = b => {
    S.calls.push(JSON.parse(JSON.stringify(b)));
    switch (b.action) {
      case 'me': return R({ kind: full ? 'admin' : 'view', can_admin: full, can_reset_pin: true, email: user.email, unlocked: true, pin: { state: 'set' }, stores: [] });
      case 'access_list': return R({ rows: [], pins: [] });
      case 'admin_get': return full ? R({ companies: [], grafik_store_company: [], grafik_company_terms: [], grafik_extra_days: [], vtrs: [], stores: ['Кърджали', 'Раднево', 'Шумен'] }) : deny;
      case 'common_sector_list': return full ? R({ sectors: [], counts: {}, overrides: [] }) : deny;
      case 'position_list': return full ? R({ positions: [], counts: {}, overrides: [], stores: [] }) : deny;
      case 'notify_extra_list': return !full ? deny : opt.listFails ? { status: 500, body: { ok: false, message: 'Вътрешна грешка.' } } : R({ rows: S.rows.slice() });
      case 'notify_extra_add':
        if (b.email === 'nyama@temax.bg') return { status: 400, body: { ok: false, reason: 'no_user', message: 'Няма активен потребител с този имейл.' } };
        b.stores.forEach(s => S.rows.push({ id: 'n' + (++S.seq), email: b.email, store_name: s, name: 'Нов', active: true }));
        return R({ added: b.stores });
      case 'notify_extra_remove': S.rows = S.rows.filter(r => b.ids.indexOf(r.id) < 0); return R({ deleted: b.ids.length });
      case 'approve': return R({ results: b.stores.map(s => ({ store: s, ok: true })), approved: b.stores.length, notify: opt.notify });
    }
    return { status: 400, body: { ok: false, message: 'Непознато действие: ' + b.action } };
  };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js', 'admin.js'], user, data: {}, confirm: opt.confirm !== false, globals: { currentSession: 'sess.sig' } });
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') >= 0) {
      const r = S.handle(JSON.parse(init.body));
      return Promise.resolve({ ok: r.status < 400, status: r.status, json: () => Promise.resolve(r.body) });
    }
    return orig.apply(this, arguments);
  };
  h.toasts = [];
  const t0 = h.w.toast;
  h.w.toast = function (msg, col) { h.toasts.push({ msg: String(msg), col: col || null }); return t0.apply(this, arguments); };
  h.S = S;
  return h;
}
const load = async h => { await guard('grAdminLoad() не хвърля', () => h.w.grAdminLoad()); await ticks(8); };
const box = h => h.doc.getElementById('gr-adm-extra-mail');
const btns = (root, t) => root ? Array.from(root.querySelectorAll('button')).filter(b => b.textContent.indexOf(t) >= 0) : [];
const row = (h, e) => h.doc.querySelector('#gr-adm-extra-tbl tr[data-email="' + e + '"]');
const calls = (h, a) => h.S.calls.filter(c => c.action === a);
const last = h => h.toasts[h.toasts.length - 1] || { msg: '', col: null };

(async () => {
  section('1. Картата: ред = имейл + обектите му');
  const h = env(ADM);
  await load(h);
  ok('картата е в Администрация', !!box(h) && box(h).textContent.indexOf('📨 Кой получава писмата за обекта') >= 0);
  ok('един ред на имейл', h.doc.querySelectorAll('#gr-adm-extra-tbl tbody tr').length === 2);
  ok('двата обекта — в реда му', /Кърджали/.test(row(h, 'dop@temax.bg').textContent) && /Раднево/.test(row(h, 'dop@temax.bg').textContent));
  ok('неактивният е отбелязан, активният — не', !!row(h, 'star@temax.bg').querySelector('.gr-adm-extra-off') && !row(h, 'dop@temax.bg').querySelector('.gr-adm-extra-off'));
  ok('името е екранирано', !box(h).querySelector('img'));

  section('2. Добавяне');
  const add = () => btns(box(h), 'Добави получател')[0];
  const pick = names => h.doc.querySelectorAll('.gr-adm-extra-cb').forEach(c => { c.checked = names.indexOf(c.value) >= 0; });
  h.doc.getElementById('gr-adm-extra-email').value = 'не е имейл'; pick(['Раднево']);
  realClick(h.w, add()); await ticks(4);
  ok('невалиден имейл → без заявка', calls(h, 'notify_extra_add').length === 0 && last(h).msg === 'Невалиден имейл.', last(h).msg);
  h.doc.getElementById('gr-adm-extra-email').value = 'Nov@Temax.bg'; pick([]);
  realClick(h.w, add()); await ticks(4);
  ok('без обект → без заявка', calls(h, 'notify_extra_add').length === 0 && last(h).msg === 'Избери поне един обект.', last(h).msg);
  pick(['Кърджали', 'Раднево']);
  realClick(h.w, add()); await ticks(10);
  const a = calls(h, 'notify_extra_add')[0] || {};
  ok('заявката: имейл с малки букви и двата обекта', a.email === 'nov@temax.bg' && (a.stores || []).join() === 'Кърджали,Раднево', JSON.stringify(a));
  ok('новият ред се вижда', !!row(h, 'nov@temax.bg'));
  h.doc.getElementById('gr-adm-extra-email').value = 'nyama@temax.bg'; pick(['Шумен']);
  realClick(h.w, add()); await ticks(6);
  ok('отказът на сървъра се показва', last(h).msg.indexOf('Няма активен потребител') >= 0 && !row(h, 'nyama@temax.bg'), last(h).msg);

  section('3. Махане');
  const one = Array.from(row(h, 'dop@temax.bg').querySelectorAll('span')).filter(s => /Раднево/.test(s.textContent))[0];
  realClick(h.w, one.querySelector('button')); await ticks(10);
  ok('✕ до обекта — маха само него', (calls(h, 'notify_extra_remove')[0] || {}).ids.join() === 'x2' && /Кърджали/.test(row(h, 'dop@temax.bg').textContent) && !/Раднево/.test(row(h, 'dop@temax.bg').textContent));
  realClick(h.w, btns(row(h, 'nov@temax.bg'), '✕ Махни')[0]); await ticks(10);
  ok('„✕ Махни“ — всички обекти на имейла', calls(h, 'notify_extra_remove')[1].ids.length === 2 && !row(h, 'nov@temax.bg'));
  const no = env(ADM, { confirm: false });
  await load(no);
  realClick(no.w, btns(row(no, 'dop@temax.bg'), '✕ Махни')[0]); await ticks(4);
  ok('отказан confirm → без заявка', calls(no, 'notify_extra_remove').length === 0);

  section('4. Само admin; паднало четене не спира картата');
  const t = env(TEO);
  await load(t);
  const card = t.doc.getElementById('gr-admin-card');
  ok('Теодор вижда ПИН-овете', !!card && /ПИН-ове/.test(card.textContent));
  ok('няма бутон „Добави получател“ (по <button>) и няма заявка за списъка', btns(card, 'Добави получател').length === 0 && calls(t, 'notify_extra_list').length === 0);
  const f = env(ADM, { listFails: true });
  await load(f);
  ok('паднал списък → съобщение, без бутон за добавяне; другите секции стоят', !!f.doc.getElementById('gr-adm-extra-err') && btns(box(f), 'Добави получател').length === 0 && !!f.doc.getElementById('gr-adm-access'));

  section('5. „✔ Одобри“ (стъпка 2) — бележката за известието');
  for (const [notify, msg, yellow] of [
    [{ to: 2, mail: true, push: true, ok: true }, '✔ Одобрени: 1', false],
    [undefined, '✔ Одобрени: 1', false],
    [{ to: 2, mail: false, push: true, ok: false }, '✔ Одобрени: 1, но известието до обекта не е изпратено', true],
    [{ to: 0, mail: false, push: false, ok: true }, '✔ Одобрени: 1. Няма получатели за обекта — никой не е уведомен', true]]) {
    const x = env(ADM, { notify });
    x.w.grMonth = '2026-11';
    await guard('grApprove не хвърля', () => x.w.grApprove(['Кърджали'], 'approve')); await ticks(4);
    ok(msg, last(x).msg === msg && (last(x).col === YELLOW) === yellow, JSON.stringify(last(x)));
  }
  report();
})();
