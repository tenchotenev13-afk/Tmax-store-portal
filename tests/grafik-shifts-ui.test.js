/* Работен график, т.4 — екранът „🕐 Смени и букви“ (grafik.js), зареден с grafik-engine.js в реда от
   index.html. grafik-api е фалшив сървър в паметта (същите действия и отговори като handler.ts —
   shifts_get / letter_save / letter_delete / code_save); проверките на сървъра са в handler.test.ts.
   Тук: кой вижда бутона, кой пише, обхват общо / магазин, „➕ За магазина“, редакция само на
   позволените полета, ✕ само на магазинен ред, кодовете на ТРЗ, нова буква = смяна в броенето,
   ⚠ извън сезона (само admin, за магазин, с причина).
   node tests/grafik-shifts-ui.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, btn, ok, guard, section, report, ticks } = H;
const { fire } = H;

const ADM = { id: 'u-adm', email: 'ten.tenev@temax.bg', display_name: 'Тенчо', role: 'admin', store_name: 'Централен офис' };
const TRZ = { id: 'u-trz', email: 'trz@temax.bg', display_name: 'ТРЗ', role: 'accounting', store_name: 'Централен офис' };
const REG = { id: 'u-reg', email: 'reg@temax.bg', display_name: 'Регионален', role: 'admin', store_name: 'Централен офис', is_regional: true, assigned_stores: ['Враца'] };
const MGR = { id: 'u-mgr', email: 'mgr@temax.bg', display_name: 'Управител', role: 'manager', store_name: 'Враца' };
const VTR = 'vtr1';
const C = (id, code, hours, kind, seasons, st, en, vf, vt) => ({ id, vtr_id: VTR, code, hours, kind: kind || 'work', seasons: seasons || null, start_time: st || null, end_time: en || null, legend: null, sort_order: 0, valid_from: vf || null, valid_to: vt || null });
const L = (id, letter, dk, code, extra) => Object.assign({ id, vtr_id: VTR, store_name: null, letter, day_kind: dk, code, hours_per_day: null, valid_from: null, valid_to: null,
  internal_hours: null, internal_start: null, internal_end: null, flex: null, in_hint: null }, extra || {});

function makeServer() {
  const S = {
    calls: [], fail: {}, seq: 0,
    codes: [C('c1', 'Д1/З', 8, 'work', ['З'], '08:00:00', '17:00:00'), C('c2', 'Д4/З', 10, 'work', ['З'], '08:00:00', '19:00:00'),
      C('c3', 'Д5/З', 10.5, 'work', ['З'], '08:00:00', '19:30:00', '2026-11-01'), C('c4', 'Д4/Л', 11, 'work', ['Л'], '08:00:00', '20:00:00'),
      C('c5', 'Б', null, 'absence'), C('c6', 'Д7', 8, 'work', null, null, null, null, '2026-10-31')],
    letters: [L('l1', 'ЛД', 'З1', 'Д5/З'), L('l2', 'ЗД', 'З1', 'Д4/З'), L('l3', 'П', 'З1', 'Д1/З'), L('l4', 'Б', 'З1', 'Б'),
      L('l5', 'ЗД', 'З1', 'Д5/З', { store_name: 'Враца', internal_hours: '10.5', internal_start: '08:00:00', internal_end: '19:30:00' })],
    stores: ['Враца', 'Кърджали']
  };
  const kind = u => u.email === 'trz@temax.bg' ? 'trz' : u.is_regional ? 'regional' : u.role === 'admin' ? 'admin' : 'manager';
  S.handle = (u, b) => {
    S.calls.push(b);
    if (S.fail[b.action]) return S.fail[b.action];
    const k = kind(u), can = k === 'admin' || k === 'trz';
    switch (b.action) {
      case 'me': return { status: 200, body: { ok: true, kind: k, email: u.email, name: u.display_name, can_admin: k === 'admin', unlocked: true,
        stores: (k === 'manager' || k === 'regional' ? ['Враца'] : S.stores).map(n => ({ name: n, can_edit: k !== 'trz', in_scope: true })) } };
      case 'overview': return { status: 200, body: { ok: true, month: '2026-11-01', stores: [], no_company: [] } };
      case 'shifts_get':
        if (k === 'manager') return { status: 403, body: { ok: false, reason: 'forbidden', message: 'Нямаш достъп до „Смени и букви“.' } };
        return { status: 200, body: { ok: true, vtrs: [{ id: VTR, name: 'ВТР ТЦД 3' }], codes: S.codes, letters: S.letters, stores: S.stores, can_edit: can } };
      case 'letter_save': {
        if (!can) return { status: 403, body: { ok: false, reason: 'forbidden', message: 'Буквите сменят admin и ТРЗ.' } };
        if (b.id) { const r = S.letters.filter(x => x.id === b.id)[0]; Object.assign(r, b.fields); return { status: 200, body: { ok: true, row: r } }; }
        const r = Object.assign({ id: 'n' + (++S.seq) }, b.fields); S.letters.push(r); return { status: 200, body: { ok: true, row: r } };
      }
      case 'letter_delete': S.letters = S.letters.filter(x => x.id !== b.id); return { status: 200, body: { ok: true, deleted: 1 } };
      case 'code_save': {
        if (b.id) { const c = S.codes.filter(x => x.id === b.id)[0]; Object.assign(c, b.fields); return { status: 200, body: { ok: true, row: c } }; }
        const c = Object.assign({ id: 'nc' + (++S.seq) }, b.fields); S.codes.push(c); return { status: 200, body: { ok: true, row: c } };
      }
    }
    return { status: 400, body: { ok: false, message: 'Непознато действие: ' + b.action } };
  };
  return S;
}
function env(user, opt) {
  opt = opt || {};
  const S = makeServer();
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user, data: {}, confirm: opt.confirm === undefined ? true : opt.confirm, globals: { currentSession: 'sess.sig' } });
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') >= 0) {
      const r = S.handle(user, JSON.parse(init.body));
      return Promise.resolve({ ok: r.status < 400, status: r.status, json: () => Promise.resolve(r.body) });
    }
    return orig.apply(this, arguments);
  };
  h.w.grMonth = '2026-11';
  h.w.today = () => '2026-12-02';
  h.S = S;
  return h;
}
const mod = h => h.doc.getElementById('mod-grafik');
const rows = h => Array.from(h.doc.querySelectorAll('#gr-sh-letters tbody tr.gr-sh-row'));
const row = (h, letter, dk, own) => rows(h).filter(r => r.dataset.letter === letter && r.dataset.dk === dk && r.dataset.own === (own ? '1' : '0'))[0] || null;
const last = (h, a) => h.S.calls.filter(c => c.action === a).slice(-1)[0];
const setVal = (h, id, v) => { const el = h.doc.getElementById(id); if (!el) throw new Error('няма ' + id); el.value = v; };
async function openShifts(h, pre) {
  if (pre) h.w.grView = 'shifts';
  await guard('loadGrafik()', () => h.w.loadGrafik()); await ticks(6);
  if (!pre) { const b = h.doc.getElementById('gr-shifts-tab'); if (b) { realClick(h.w, b, '🕐'); await ticks(6); } }
}

(async () => {
  section('1. ТРЗ (accounting в портала): бутонът е в таба, пише');
  {
    const h = env(TRZ);
    await openShifts(h);
    ok('ТРЗ започва от обзора и вижда „🕐 Смени и букви“', !!h.S.calls.some(c => c.action === 'overview') && !!h.S.calls.some(c => c.action === 'shifts_get'));
    ok('изгледът е „shifts“, таблиците са на екрана', h.w.grView === 'shifts' && !!h.doc.getElementById('gr-sh-letters') && !!h.doc.getElementById('gr-sh-codes'));
    ok('без ◀ ▶ (месецът няма значение тук)', !btn(mod(h), '◀') && !h.doc.getElementById('gr-month-label'));
    ok('общо: 4 общи реда, магазинният не се вижда', rows(h).length === 4 && !row(h, 'ЗД', 'З1', true), rows(h).length);
    ok('сивото е подразбирането: ЛД в З1 — 11 от двигателя (константата от 09.12.2026)', row(h, 'ЛД', 'З1').querySelector('.gr-sh-ih').textContent === '11');
    ok('Б — „по договора“', /по договора/.test(row(h, 'Б', 'З1').querySelector('.gr-sh-ih').textContent));
    ok('кодът с часовете и от–до', /Д5\/З.*10,5 ч\. · 08:00–19:30/.test(row(h, 'ЛД', 'З1').textContent));
    ok('бутони: ➕ Буква (общо), ✏️, ➕ Код; ✕ — няма (общ ред не се трие)', !!h.doc.getElementById('gr-sh-add') && /общо/.test(h.doc.getElementById('gr-sh-add').textContent) &&
      !!row(h, 'П', 'З1').querySelector('.gr-sh-edit') && !!h.doc.getElementById('gr-sh-code-add') && !h.doc.querySelector('.gr-sh-del'));
    const srt = [{ r: { letter: 'П', day_kind: 'З1', hours_per_day: 4 } }, { r: { letter: 'П', day_kind: 'З1', hours_per_day: null } }].sort(h.w.grShSort);
    ok('редът: общият договор (8 ч., без hours_per_day) преди 4 ч.', srt[0].r.hours_per_day === null, JSON.stringify(srt));
    ok('изтеклият код Д7 — сив', /color:#94a3b8/.test(h.doc.querySelector('#gr-sh-codes tr[data-code="Д7"]').getAttribute('style') || ''));
  }

  section('2. Обхват Враца: магазинният бие общия, „➕ За магазина“');
  {
    const h = env(ADM);
    await openShifts(h, true);
    ok('admin отваря направо (grView = shifts при зареждане)', h.w.grView === 'shifts' && h.S.calls.some(c => c.action === 'shifts_get') && !h.S.calls.some(c => c.action === 'load_month'));
    fire(h.w, h.doc.getElementById('gr-sh-scope'), 'change');   // стойността още е „общо“ — без промяна
    setVal(h, 'gr-sh-scope', 'Враца'); fire(h.w, h.doc.getElementById('gr-sh-scope'), 'change');
    const own = row(h, 'ЗД', 'З1', true), gen = row(h, 'ЗД', 'З1', false);
    ok('Враца: ЗД З1 — своят ред (10,5, 08:00–19:30) и общият „бит от магазина“', !!own && own.querySelector('.gr-sh-ih').textContent === '10,5' && /08:00–19:30/.test(own.textContent) &&
      !!gen && /бит от магазина/.test(gen.textContent) && /94a3b8/.test(gen.getAttribute('style')));
    ok('своят ред: ✏️ и ✕; битият общ — без бутони; другите общи — „➕ За магазина“', !!own.querySelector('.gr-sh-edit') && !!own.querySelector('.gr-sh-del') &&
      !gen.querySelector('button') && !!row(h, 'П', 'З1').querySelector('.gr-sh-over') && !row(h, 'П', 'З1').querySelector('.gr-sh-edit'));
    ok('➕ Буква за Враца', /за Враца/.test(h.doc.getElementById('gr-sh-add').textContent));
    realClick(h.w, row(h, 'П', 'З1').querySelector('.gr-sh-over'), 'За магазина');
    ok('формулярът — попълнен от общия ред, обхват Враца', h.doc.getElementById('gr-sh-f-letter').value === 'П' && h.doc.getElementById('gr-sh-f-dk').value === 'З1' &&
      h.doc.getElementById('gr-sh-f-code').value === 'Д1/З' && h.doc.getElementById('gr-sh-f-scope').textContent === 'Враца' && !h.doc.getElementById('gr-sh-f-letter').disabled);
    setVal(h, 'gr-sh-f-ih', '7,5'); setVal(h, 'gr-sh-f-st', '08:00'); setVal(h, 'gr-sh-f-en', '16:00'); setVal(h, 'gr-sh-f-hint', '0');
    realClick(h.w, h.doc.getElementById('gr-sh-save'), 'Запиши'); await ticks(6);
    const s = last(h, 'letter_save');
    ok('letter_save: нов ред за Враца с вътрешните 7,5 и 💡 не', !!s && !s.id && s.fields.store_name === 'Враца' && s.fields.letter === 'П' && s.fields.day_kind === 'З1' && s.fields.code === 'Д1/З' &&
      s.fields.internal_hours === 7.5 && s.fields.internal_start === '08:00' && s.fields.in_hint === false && s.fields.flex === null && s.fields.hours_per_day === null, JSON.stringify(s && s.fields));
    ok('след записа — презаредено, модалът затворен, обхватът остава Враца', !h.doc.querySelector('#gr-sh-modal.open') && h.w.grShiftsScope === 'Враца' && !!row(h, 'П', 'З1', true));
  }

  section('3. Проверки в браузъра — без заявка');
  {
    const h = env(ADM);
    await openShifts(h, true);
    realClick(h.w, h.doc.getElementById('gr-sh-add'), '➕ Буква');
    setVal(h, 'gr-sh-f-letter', 'лд'); setVal(h, 'gr-sh-f-dk', 'З1'); fire(h.w, h.doc.getElementById('gr-sh-f-dk'), 'change'); setVal(h, 'gr-sh-f-code', 'Д5/З');
    const n0 = h.S.calls.length;
    const ihw = () => h.doc.getElementById('gr-sh-f-ihw').textContent;
    ok('без вътрешни часове — без предупреждение', ihw() === '', ihw());
    setVal(h, 'gr-sh-f-ih', '11'); fire(h.w, h.doc.getElementById('gr-sh-f-ih'), 'input');
    ok('11 ч. върху Д5/З (10,5) — само предупреждение в модала (09.12.2026), без заявка и без грешка',
      h.S.calls.length === n0 && ihw() === '⚠ Работният график ще брои 11 ч., официалният — 10,5 ч. по кода Д5/З.' && h.doc.getElementById('gr-sh-f-err').textContent === '', ihw());
    setVal(h, 'gr-sh-f-ih', '10,5'); fire(h.w, h.doc.getElementById('gr-sh-f-ih'), 'input');
    ok('точно на кода (10,5) — без предупреждение', ihw() === '', ihw());
    setVal(h, 'gr-sh-f-ih', '11'); setVal(h, 'gr-sh-f-code', 'Д4/З'); fire(h.w, h.doc.getElementById('gr-sh-f-code'), 'change');
    ok('смяна на кода → предупреждението следва (11 срещу Д4/З 10)', /брои 11 ч\., официалният — 10 ч\. по кода Д4\/З/.test(ihw()), ihw());
    setVal(h, 'gr-sh-f-code', 'Д5/З');
    setVal(h, 'gr-sh-f-ih', '12,5'); realClick(h.w, h.doc.getElementById('gr-sh-save'), 'Запиши'); await ticks(3);
    ok('12,5 — отказ (над 12)', h.S.calls.length === n0 && /от 0,5 до 12/.test(h.doc.getElementById('gr-sh-f-err').textContent));
    setVal(h, 'gr-sh-f-ih', '10,3'); realClick(h.w, h.doc.getElementById('gr-sh-save'), 'Запиши'); await ticks(3);
    ok('10,3 — отказ (0,5 стъпка)', h.S.calls.length === n0 && /0,5/.test(h.doc.getElementById('gr-sh-f-err').textContent));
    setVal(h, 'gr-sh-f-ih', '10,5'); setVal(h, 'gr-sh-f-st', '08:00');
    realClick(h.w, h.doc.getElementById('gr-sh-save'), 'Запиши'); await ticks(3);
    ok('само „от“ — отказ', h.S.calls.length === n0 && /и двете/.test(h.doc.getElementById('gr-sh-f-err').textContent));
    setVal(h, 'gr-sh-f-st', ''); setVal(h, 'gr-sh-f-code', ''); realClick(h.w, h.doc.getElementById('gr-sh-save'), 'Запиши'); await ticks(3);
    ok('без код — отказ', h.S.calls.length === n0 && /код/.test(h.doc.getElementById('gr-sh-f-err').textContent));
    ok('изтеклият Д7 не е в избора на код', !Array.from(h.doc.getElementById('gr-sh-f-code').options).some(o => o.value === 'Д7'));
    const opts = () => Array.from(h.doc.getElementById('gr-sh-f-code').options).map(o => o.value).filter(Boolean).join();
    setVal(h, 'gr-sh-f-dk', 'Л'); fire(h.w, h.doc.getElementById('gr-sh-f-dk'), 'change');
    ok('Лято (вид ден Л): само кодовете без сезон или за Л — без Д5/З, с Д4/Л', opts() === 'Д4/Л,Б', opts());
    setVal(h, 'gr-sh-f-dk', 'З1'); fire(h.w, h.doc.getElementById('gr-sh-f-dk'), 'change');
    ok('Зима 1: зимните, без Д4/Л (затова ЛД 11 ч. не се избира през зимата)', opts() === 'Д1/З,Д4/З,Д5/З,Б', opts());
    setVal(h, 'gr-sh-f-code', 'Д4/З'); setVal(h, 'gr-sh-f-dk', 'З2'); fire(h.w, h.doc.getElementById('gr-sh-f-dk'), 'change');
    ok('смяна на вида ден пази избрания код, ако е позволен', h.doc.getElementById('gr-sh-f-code').value === 'Д4/З');
    setVal(h, 'gr-sh-f-dk', 'Н'); fire(h.w, h.doc.getElementById('gr-sh-f-dk'), 'change');
    ok('неделя — всички валидни', opts() === 'Д1/З,Д4/З,Д5/З,Д4/Л,Б', opts());
    setVal(h, 'gr-sh-f-dk', 'З1'); fire(h.w, h.doc.getElementById('gr-sh-f-dk'), 'change');
    setVal(h, 'gr-sh-f-code', 'Д5/З'); setVal(h, 'gr-sh-f-ih', '10,5');
    h.S.fail.letter_save = { status: 400, body: { ok: false, reason: 'bad_request', message: 'Кодът „Д5/З“ е само за сезон З — не и за „Л“.' } };
    realClick(h.w, h.doc.getElementById('gr-sh-save'), 'Запиши'); await ticks(6);
    ok('отказът на сървъра — в модала, модалът остава', !!h.doc.querySelector('#gr-sh-modal.open') && /само за сезон З/.test(h.doc.getElementById('gr-sh-f-err').textContent));
    ok('буквата — главни (лд → ЛД)', last(h, 'letter_save').fields.letter === 'ЛД');
  }

  section('3б. Вътрешни над кода (09.12.2026): записът минава, предупреждението — в съобщението; нов ред и редакция');
  {
    const h = env(ADM);
    await openShifts(h, true);
    realClick(h.w, h.doc.getElementById('gr-sh-add'), '➕ Буква');
    setVal(h, 'gr-sh-f-letter', 'ЛД'); setVal(h, 'gr-sh-f-dk', 'З2'); fire(h.w, h.doc.getElementById('gr-sh-f-dk'), 'change'); setVal(h, 'gr-sh-f-code', 'Д5/З');
    setVal(h, 'gr-sh-f-ih', '11'); setVal(h, 'gr-sh-f-st', '08:00'); setVal(h, 'gr-sh-f-en', '20:00');
    realClick(h.w, h.doc.getElementById('gr-sh-save'), 'Запиши'); await ticks(6);
    const s = last(h, 'letter_save');
    ok('нов ред ЛД · З2 → Д5/З с 11 ч. стига до сървъра', !!s && !s.id && s.fields.code === 'Д5/З' && s.fields.internal_hours === 11 && s.fields.internal_end === '20:00', JSON.stringify(s && s.fields));
    ok('модалът е затворен; съобщението носи предупреждението', !h.doc.querySelector('#gr-sh-modal.open') &&
      h.calls.toast.some(t => /^✔ Записано\. ⚠ Работният график ще брои 11 ч\., официалният — 10,5 ч\. по кода Д5\/З\./.test(t)), JSON.stringify(h.calls.toast));
    realClick(h.w, row(h, 'ЛД', 'З1').querySelector('.gr-sh-edit'), '✏️ ЛД');
    ok('редакция на общия ЛД (Д5/З, без часове) — без предупреждение при отваряне', h.doc.getElementById('gr-sh-f-ihw').textContent === '');
    setVal(h, 'gr-sh-f-ih', '11'); setVal(h, 'gr-sh-f-st', '08:00'); setVal(h, 'gr-sh-f-en', '20:00'); fire(h.w, h.doc.getElementById('gr-sh-f-ih'), 'input');
    ok('редакция → 11 ч. — предупреждение в модала', /брои 11 ч\., официалният — 10,5 ч\./.test(h.doc.getElementById('gr-sh-f-ihw').textContent));
    realClick(h.w, h.doc.getElementById('gr-sh-save'), 'Запиши'); await ticks(6);
    const e = last(h, 'letter_save');
    ok('редакцията записва 11 ч. върху Д5/З (l1)', e.id === 'l1' && e.fields.code === 'Д5/З' && e.fields.internal_hours === 11 && e.fields.internal_start === '08:00', JSON.stringify(e));
    realClick(h.w, row(h, 'ЛД', 'З1').querySelector('.gr-sh-edit'), '✏️ ЛД');
    ok('повторно отваряне на реда с 11 ч. — предупреждението се вижда веднага', /брои 11 ч\., официалният — 10,5 ч\./.test(h.doc.getElementById('gr-sh-f-ihw').textContent), h.doc.getElementById('gr-sh-f-ihw').textContent);
    const nT = h.calls.toast.length;
    setVal(h, 'gr-sh-f-ih', '10,5'); realClick(h.w, h.doc.getElementById('gr-sh-save'), 'Запиши'); await ticks(6);
    ok('без разлика — обичайното съобщение, без ⚠', h.calls.toast.slice(nT).some(t => /^✔ Записано\. Важи/.test(t)) && !h.calls.toast.slice(nT).some(t => /⚠/.test(t)), JSON.stringify(h.calls.toast.slice(nT)));
  }

  section('4. Редакция: само позволените полета; ✕ само на магазинен ред');
  {
    const h = env(TRZ);
    await openShifts(h);
    realClick(h.w, row(h, 'ЗД', 'З1').querySelector('.gr-sh-edit'), '✏️ ЗД');
    ok('ключовите полета са заключени', ['gr-sh-f-letter', 'gr-sh-f-dk', 'gr-sh-f-hpd', 'gr-sh-f-from'].every(id => h.doc.getElementById(id).disabled));
    setVal(h, 'gr-sh-f-ih', '10'); setVal(h, 'gr-sh-f-flex', '1'); setVal(h, 'gr-sh-f-to', '2027-03-31');
    realClick(h.w, h.doc.getElementById('gr-sh-save'), 'Запиши'); await ticks(6);
    const s = last(h, 'letter_save');
    ok('letter_save с id и само EDIT полетата', s.id === 'l2' && Object.keys(s.fields).sort().join() === 'code,flex,in_hint,internal_end,internal_hours,internal_start,valid_to' &&
      s.fields.internal_hours === 10 && s.fields.flex === true && s.fields.valid_to === '2027-03-31', JSON.stringify(s));
    setVal(h, 'gr-sh-scope', 'Враца'); fire(h.w, h.doc.getElementById('gr-sh-scope'), 'change');
    realClick(h.w, row(h, 'ЗД', 'З1', true).querySelector('.gr-sh-del'), '✕'); await ticks(6);
    ok('✕ → confirm → letter_delete на магазинния', last(h, 'letter_delete') && last(h, 'letter_delete').id === 'l5' && h.calls.confirm.some(t => /Враца.*важи общият/.test(t)));
    ok('след махането — общият ЗД вече не е „бит“', !row(h, 'ЗД', 'З1', true) && !/бит/.test(row(h, 'ЗД', 'З1', false).textContent));
  }
  {
    const h = env(ADM, { confirm: false });
    await openShifts(h, true);
    setVal(h, 'gr-sh-scope', 'Враца'); fire(h.w, h.doc.getElementById('gr-sh-scope'), 'change');
    realClick(h.w, row(h, 'ЗД', 'З1', true).querySelector('.gr-sh-del'), '✕'); await ticks(3);
    ok('отказан confirm — нищо не се трие', !h.S.calls.some(c => c.action === 'letter_delete'));
  }

  section('5. Кодовете на ТРЗ');
  {
    const h = env(ADM);
    await openShifts(h, true);
    realClick(h.w, h.doc.getElementById('gr-sh-code-add'), '➕ Код');
    setVal(h, 'gr-shc-code', 'Д7/З'); setVal(h, 'gr-shc-hours', '11'); setVal(h, 'gr-shc-st', '08:00'); setVal(h, 'gr-shc-en', '20:00');
    setVal(h, 'gr-shc-seasons', 'З'); setVal(h, 'gr-shc-from', '2027-01-01'); setVal(h, 'gr-shc-legend', 'зимен 11 ч.');
    realClick(h.w, h.doc.getElementById('gr-shc-save'), 'Запиши'); await ticks(6);
    const c = last(h, 'code_save');
    ok('code_save: нов код с всичко', !c.id && c.fields.vtr_id === VTR && c.fields.code === 'Д7/З' && c.fields.kind === 'work' && c.fields.hours === 11 && c.fields.seasons.join() === 'З' &&
      c.fields.start_time === '08:00' && c.fields.valid_from === '2027-01-01', JSON.stringify(c.fields));
    ok('новият код е в таблицата', !!h.doc.querySelector('#gr-sh-codes tr[data-code="Д7/З"]'));
    realClick(h.w, h.doc.querySelector('#gr-sh-codes tr[data-code="Д4/З"] button'), '✏️ Д4/З');
    ok('записан код: часове / от–до / сезон / „от“ — заключени', ['gr-shc-code', 'gr-shc-kind', 'gr-shc-hours', 'gr-shc-st', 'gr-shc-seasons', 'gr-shc-from'].every(id => h.doc.getElementById(id).disabled));
    setVal(h, 'gr-shc-to', '2027-02-28'); setVal(h, 'gr-shc-legend', 'до края на февруари');
    realClick(h.w, h.doc.getElementById('gr-shc-save'), 'Запиши'); await ticks(6);
    const c2 = last(h, 'code_save');
    ok('code_save с id: само „до“, легенда, ред', c2.id === 'c2' && Object.keys(c2.fields).sort().join() === 'legend,sort_order,valid_to' && c2.fields.valid_to === '2027-02-28', JSON.stringify(c2));
    realClick(h.w, h.doc.getElementById('gr-sh-code-add'), '➕ Код');
    setVal(h, 'gr-shc-code', 'Х'); setVal(h, 'gr-shc-kind', 'absence'); setVal(h, 'gr-shc-hours', '8'); setVal(h, 'gr-shc-st', '08:00');
    realClick(h.w, h.doc.getElementById('gr-shc-save'), 'Запиши'); await ticks(6);
    const c3 = last(h, 'code_save');
    ok('отсъствие — без часове и от–до (каквото и да е въведено)', c3.fields.kind === 'absence' && c3.fields.hours === null && c3.fields.start_time === null);
  }

  section('6. Регионален — само преглед; управител — без бутона');
  {
    const h = env(REG);
    await openShifts(h, true);
    ok('регионален: таблиците, „Само преглед“', !!h.doc.getElementById('gr-sh-letters') && /Само преглед/.test(h.doc.getElementById('gr-shifts').textContent));
    ok('регионален: без ➕ / ✏️ / ✕ / „За магазина“', !h.doc.getElementById('gr-sh-add') && !h.doc.getElementById('gr-sh-code-add') && !h.doc.querySelector('#gr-shifts tbody button'));
    setVal(h, 'gr-sh-scope', 'Враца'); fire(h.w, h.doc.getElementById('gr-sh-scope'), 'change');
    ok('регионален: Враца — пак без бутони', !h.doc.querySelector('#gr-shifts tbody button') && !!row(h, 'ЗД', 'З1', true));
    const n0 = h.S.calls.length;
    h.w.grShEdit('l1'); h.w.grShCodeEdit('c1');
    ok('регионален: формулярите не се отварят и от конзолата', !h.doc.querySelector('#gr-sh-modal.open') && !h.doc.querySelector('#gr-shc-modal.open') && h.S.calls.length === n0);
  }
  {
    const h = env(MGR);
    await openShifts(h, false);
    ok('управител: бутонът го няма', !h.doc.getElementById('gr-shifts-tab'));
    const n0 = h.S.calls.length;
    h.w.grSetView('shifts'); await ticks(4);
    ok('управител: grSetView(shifts) не прави нищо', h.w.grView !== 'shifts' && !h.S.calls.slice(n0).some(c => c.action === 'shifts_get'));
  }
  {
    const h = env(ADM);
    h.S.fail.shifts_get = { status: 403, body: { ok: false, reason: 'forbidden', message: 'Нямаш достъп до „Смени и букви“.' } };
    await openShifts(h, true);
    ok('отказ на сървъра — съобщение, не празен екран', /Нямаш достъп/.test((h.doc.getElementById('gr-shifts-error') || {}).textContent || ''));
  }

  section('7. Нова буква е смяна в броенето на екрана; одитът има имена');
  {
    const h = env(ADM);
    h.w.grData = { setup: { season: 'З1', codes: [{ code: 'Д4/З', hours: 10, kind: 'work' }, { code: 'К', hours: null, kind: 'trip' }, { code: 'Д5/1', hours: 4, kind: 'work' }],
      letter_map: [{ letter: 'ДЗ', day_kind: 'З1', code: 'Д4/З', hours_per_day: null, internal_hours: 10 }, { letter: 'КМ', day_kind: 'З1', code: 'К', hours_per_day: null }, { letter: 'О4', day_kind: 'З1', code: 'Д5/1', hours_per_day: null }] } };
    ok('grIsWork: старите — да, новата работна и командировка — да, О4 / празно / непозната — не',
      h.w.grIsWork('П') && h.w.grIsWork('К') && h.w.grIsWork('ДЗ') && h.w.grIsWork('КМ') && !h.w.grIsWork('О4') && !h.w.grIsWork('') && !h.w.grIsWork('ЯЯ'));
    h.w.grData = { setup: { season: 'З1', codes: [], letter_map: [] } };
    ok('grIsWork: друг месец (друга настройка) — смята наново', !h.w.grIsWork('ДЗ') && h.w.grIsWork('ЛД'));
    ok('одит: имената на новите събития', ['grafik_letter_create', 'grafik_letter_update', 'grafik_letter_delete', 'grafik_code_create', 'grafik_code_update'].every(k => /🕐/.test(h.w.GR_AUDIT_LABEL[k] || '')));
  }

  section('8. ⚠ извън сезона (02.12.2026): само admin, само за магазин, с причина');
  {
    const h = env(ADM);
    h.S.letters.push(L('l6', 'ЛД', 'З1', 'Д4/Л', { store_name: 'Враца', internal_hours: '11', internal_start: '08:00:00', internal_end: '20:00:00' }), L('l7', 'ЛД', 'Н', 'Д4/Л'));
    await openShifts(h, true);
    realClick(h.w, h.doc.getElementById('gr-sh-add'), '➕ Буква');
    ok('общо: формулярът е без отметката „извън сезона“', !!h.doc.getElementById('gr-sh-f-code') && !h.doc.getElementById('gr-sh-f-os') && !h.doc.getElementById('gr-sh-f-osr'));
    h.w.closeModal('gr-sh-modal');
    setVal(h, 'gr-sh-scope', 'Враца'); fire(h.w, h.doc.getElementById('gr-sh-scope'), 'change');
    const os = row(h, 'ЛД', 'З1', true);
    ok('Враца: ЛД · З1 → Д4/Л — ясно „⚠ извън сезона“', !!os && !!os.querySelector('.gr-sh-os') && /⚠ извън сезона/.test(os.textContent) && /сезон Л/.test(os.querySelector('.gr-sh-os').getAttribute('title')));
    ok('другите редове — без значката (общите, вкл. Д4/Л в неделя, + ЗД на Враца)', h.doc.querySelectorAll('#gr-sh-letters .gr-sh-os').length === 1 && !row(h, 'ЗД', 'З1', true).querySelector('.gr-sh-os'));
    // нов ред за магазина от общия ЛД
    realClick(h.w, row(h, 'П', 'З1').querySelector('.gr-sh-over'), 'За магазина');
    const box = () => h.doc.getElementById('gr-sh-f-os');
    const opts = () => Array.from(h.doc.getElementById('gr-sh-f-code').options).map(o => o.value).filter(Boolean).join();
    ok('Враца, нов ред: отметката е там, неотметната; изборът — само зимните', !!box() && !box().checked && !!h.doc.getElementById('gr-sh-f-osr') && opts() === 'Д1/З,Д4/З,Д5/З,Б', opts());
    box().checked = true; fire(h.w, box(), 'change');
    ok('отметнато → и кодовете от другия сезон (Д4/Л)', opts() === 'Д1/З,Д4/З,Д5/З,Д4/Л,Б', opts());
    setVal(h, 'gr-sh-f-code', 'Д4/Л'); setVal(h, 'gr-sh-f-ih', '11'); setVal(h, 'gr-sh-f-st', '08:00'); setVal(h, 'gr-sh-f-en', '20:00');
    const n0 = h.S.calls.length;
    realClick(h.w, h.doc.getElementById('gr-sh-save'), 'Запиши'); await ticks(3);
    ok('без причина — отказ преди сървъра', h.S.calls.length === n0 && /причина/.test(h.doc.getElementById('gr-sh-f-err').textContent));
    setVal(h, 'gr-sh-f-osr', '  абвг  '); realClick(h.w, h.doc.getElementById('gr-sh-save'), 'Запиши'); await ticks(3);
    ok('4 знака (след интервалите) — отказ', h.S.calls.length === n0);
    setVal(h, 'gr-sh-f-osr', '  Работи до 20:00 и през зимата '); realClick(h.w, h.doc.getElementById('gr-sh-save'), 'Запиши'); await ticks(6);
    const s = last(h, 'letter_save');
    ok('letter_save: off_season + причината (без интервалите), полетата — без тях', !!s && s.off_season === true && s.off_season_reason === 'Работи до 20:00 и през зимата' &&
      s.fields.code === 'Д4/Л' && s.fields.store_name === 'Враца' && !('off_season' in s.fields), JSON.stringify(s));
    // редакция на реда извън сезона: отметката е отметната, кодът е избран
    realClick(h.w, row(h, 'ЛД', 'З1', true).querySelector('.gr-sh-edit'), '✏️ ЛД');
    ok('✏️ на реда извън сезона: отметнато, Д4/Л избран', box().checked && h.doc.getElementById('gr-sh-f-code').value === 'Д4/Л');
    setVal(h, 'gr-sh-f-to', '2027-02-28');
    const n1 = h.S.calls.length;
    realClick(h.w, h.doc.getElementById('gr-sh-save'), 'Запиши'); await ticks(3);
    ok('редакция без причина — отказ', h.S.calls.length === n1);
    setVal(h, 'gr-sh-f-osr', 'Краят на зимата'); realClick(h.w, h.doc.getElementById('gr-sh-save'), 'Запиши'); await ticks(6);
    const e = last(h, 'letter_save');
    ok('редакция: с id, отметка и причина', e.id === 'l6' && e.off_season === true && e.off_season_reason === 'Краят на зимата' && e.fields.valid_to === '2027-02-28', JSON.stringify(e));
    // отметнато, но кодът е в сезона — нищо допълнително
    realClick(h.w, row(h, 'ЗД', 'З1', true).querySelector('.gr-sh-edit'), '✏️ ЗД');
    ok('ред в сезона: отметката е там, неотметната', !!box() && !box().checked);
    box().checked = true; fire(h.w, box(), 'change'); setVal(h, 'gr-sh-f-code', 'Д5/З');
    realClick(h.w, h.doc.getElementById('gr-sh-save'), 'Запиши'); await ticks(6);
    const z = last(h, 'letter_save');
    ok('отметнато при код в сезона — без off_season и без причина', z.id === 'l5' && !('off_season' in z) && !('off_season_reason' in z), JSON.stringify(z));
  }
  {
    const h = env(TRZ);
    h.S.letters.push(L('l6', 'ЛД', 'З1', 'Д4/Л', { store_name: 'Враца', internal_hours: '11' }));
    await openShifts(h);
    setVal(h, 'gr-sh-scope', 'Враца'); fire(h.w, h.doc.getElementById('gr-sh-scope'), 'change');
    ok('ТРЗ вижда „⚠ извън сезона“', !!row(h, 'ЛД', 'З1', true).querySelector('.gr-sh-os'));
    realClick(h.w, row(h, 'П', 'З1').querySelector('.gr-sh-over'), 'За магазина');
    ok('ТРЗ: формулярът за магазин е без отметката (само admin)', !!h.doc.getElementById('gr-sh-f-code') && !h.doc.getElementById('gr-sh-f-os'));
    h.w.grShDkChange();
    ok('ТРЗ: изборът остава само зимните', Array.from(h.doc.getElementById('gr-sh-f-code').options).map(o => o.value).filter(Boolean).join() === 'Д1/З,Д4/З,Д5/З,Б');
  }

  report();
})();
