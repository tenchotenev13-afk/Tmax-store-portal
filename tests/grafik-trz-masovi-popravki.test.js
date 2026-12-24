/* Работен график — масови поправки на ТРЗ в официалния (решение на Тенчо 24.12.2026; сесия grafik-trz-masovi-popravki).
   Проверява екрана:
   — клик избира, Shift — правоъгълник, Ctrl — добавя / маха, името — ред, денят — колона, стрелки, Ctrl+A, Esc;
     двоен клик и Enter — модалът за една клетка;
   — лентата: винаги за ТРЗ / admin в официалния, неактивна без избор и преди одобрението на регионалния; управител,
     „преглед“ и телефон — без нея;
   — Delete / „🛌“ / „✏️ Смени кода“ → една заявка fixes_bulk_set с една причина; само общите кодове; без общ код —
     съобщение кои клетки пречат; „↩“ → fixes_bulk_delete само за поправените;
   — отказ → червено, модалът остава; прескочените — в съобщението; хората извън нормата — лента над
     таблицата, която стои до ✕ (или до следващото масово действие), само за своя обект и месец.
   grafik-api е фалшив сървър в паметта; правилата на сървъра — в handler.test.ts („fixes_bulk …“, Deno).
   МУТАЦИИ (24.12.2026): 23 от 23 убити — екран: лентата за нормата (скрива се сама; за друг месец; старата остава; ✕ само крие; остава след ПИН), лентата и за manager, изборът без can_fix, обединение вместо сечение, „↩“ за
   всички клетки, Shift без правоъгълник, Delete без действие, бутони без disabled, отказ като успех, без пазач за двоен запис, пазачът остава след изтекъл ПИН;
   сървър: запис преди проверката на всички, без prev_code, без връщане (две), връщане и на чуждото, лимит 501, прескочените
   като грешка, одит без was. Оцелели няма.
   node tests/grafik-trz-masovi-popravki.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, ticks, realClick } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const ET = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'), 'utf8'));
const HANDLER = fs.readFileSync(path.join(ROOT, 'supabase/functions/grafik-api/handler.ts'), 'utf8');
const TRZ = { id: 'u-trz', email: 'trz@temax.bg', display_name: 'Ваня ТРЗ', role: 'admin', store_name: 'Централен офис' };
const ADM = { id: 'u-adm', email: 'ten.tenev@temax.bg', display_name: 'Тенчо', role: 'admin', store_name: 'Централен офис' };
const MGR = { id: 'u-mgr', email: 'mgr.k@temax.bg', display_name: 'Управител', role: 'manager', store_name: 'Кърджали' };
const VIEW = { id: 'u-view', email: 'view@temax.bg', display_name: 'Преглед', role: 'admin', store_name: 'Централен офис' };
const SETUP = Object.assign({}, ET.setups['2026-11'], { missing: [], extra_days: [], day_codes: [], sectors: [],
  company: { name: 'ТЕМАКС ЮГ ЕООД', eik: '1', addr: 'София' }, store: { blank_name: 'Темакс' }, approver: 'Т' });
// Ноември 2026: 1-ви — неделя. st-3 — договор 4 ч.
const STAFF = () => [['st-1', 'ИВАН', 'Иван Иванов', 8], ['st-2', 'МАРИЯ', 'Мария Петрова', 8], ['st-3', 'ЯНА', 'Яна Янева', 4]]
  .map((a, i) => ({ id: a[0], store_name: 'Кърджали', short_name: a[1], full_name: a[2], hours_per_day: a[3], sort_order: 10 * (i + 1), left_on: null }));
const LET = () => Array.from({ length: 30 }, (_, i) => { const w = new Date(Date.UTC(2026, 10, i + 1)).getUTCDay(); return w === 0 || w === 6 ? '' : 'П'; });

function env(user, opt) {
  opt = opt || {};
  const S = { calls: [], staff: STAFF(), snapshot: null, status: 'draft', fixes: [], seq: 0, fail: null, setup: opt.setup || SETUP };
  const kind = user === TRZ ? 'trz' : user === VIEW ? 'view' : user.role === 'admin' ? 'admin' : 'manager';
  const canFix = () => (S.status === 'approved_regional' || S.status === 'approved') && (kind === 'trz' || kind === 'admin');
  const ans = (status, body) => ({ status, body: Object.assign({ ok: status < 400 }, body) });
  S.handle = b => {
    S.calls.push(JSON.parse(JSON.stringify(b)));
    if (S.fail && /^fixes_bulk/.test(b.action)) return S.fail;
    switch (b.action) {
      case 'me': return ans(200, { kind, can_admin: kind === 'admin', name: user.display_name, email: user.email, unlocked: true, can_approve: false, stores: [{ name: 'Кърджали', can_edit: kind === 'admin' || kind === 'manager', in_scope: true }] });
      case 'load_month': {
        const filed = S.status !== 'draft';
        return ans(200, { store: b.store, month: b.month + '-01', can_edit: !filed && kind !== 'view', can_reopen: false, status: S.status,
          month_row: filed ? { id: 'm-1', store_name: b.store, month: b.month + '-01', status: S.status, submitted_by_name: 'У', snapshot: S.snapshot } : null,
          staff: S.staff.slice(), rows: S.staff.map(s => ({ staff_id: s.id, letters: LET(), locked: {} })), prev_rows: [], setup: S.setup,
          fixes: filed ? JSON.parse(JSON.stringify(S.fixes)) : [], fix_names: { 'trz@temax.bg': 'Ваня ТРЗ' }, can_fix: canFix() });
      }
      case 'fixes_bulk_set': {
        let saved = 0, skipped = 0;
        b.items.forEach(i => {
          const cur = S.fixes.filter(f => f.staff_id === i.staff_id && f.day === i.day)[0], prev = S.snapshot.rows.filter(r => r.staff_id === i.staff_id)[0].codes[i.day - 1] || '';
          if (!cur && prev === i.code) { skipped++; return; }
          saved++;
          if (cur) Object.assign(cur, { code: i.code, reason: b.reason });
          else S.fixes.push({ id: 'fx-' + (++S.seq), staff_id: i.staff_id, day: i.day, code: i.code, prev_code: prev, reason: b.reason, created_by: user.email, updated_by: user.email });
        });
        return ans(200, { rows: [], saved, skipped });
      }
      case 'fixes_bulk_delete': S.fixes = S.fixes.filter(f => b.ids.indexOf(f.id) < 0); return ans(200, { deleted: b.ids.length });
      case 'audit_list': return ans(200, { rows: [] });
    }
    return ans(200, {});
  };
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  h.w.localStorage.setItem('gr-grid-group', 'flat');
  h.w.matchMedia = q => ({ matches: !!S.mobile && /max-width:\s*767px/.test(q) });
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const r = S.handle(JSON.parse(init.body));
    return Promise.resolve({ ok: r.status < 400, status: r.status, json: () => Promise.resolve(r.body) });
  };
  h.w.grMonth = '2026-11'; h.S = S;
  return h;
}
async function ready(user, status, opt) {
  const h = env(user, opt);
  await guard('loadGrafik() не хвърля', () => h.w.loadGrafik()); await ticks(6);
  h.w.grView = 'grid'; h.w.grStore = 'Кърджали';
  h.w.localStorage.setItem('gr-official', '0'); h.w.grOfficial = null;
  await h.w.grLoadMonth(); await ticks(6);
  h.S.snapshot = JSON.parse(JSON.stringify(h.w.grSnapshot()));
  h.S.status = status || 'approved_regional';
  h.w.localStorage.setItem('gr-official', '1'); h.w.grOfficial = null;
  await h.w.grLoadMonth(); await ticks(6);
  return h;
}
const $ = (h, id) => h.doc.getElementById(id);
const cell = (h, sid, day) => $(h, 'gr-row-' + sid).querySelectorAll('td.gr-c')[day - 1];
const inline = (h, el, attr, ev) => h.w.eval('(function(event){' + el.getAttribute(attr) + '})').call(el, Object.assign({ target: el, preventDefault() {}, stopPropagation() {} }, ev));
const click = (h, sid, day, ev) => inline(h, cell(h, sid, day), 'onclick', ev);
const key = (h, k, ev) => inline(h, $(h, 'gr-grid'), 'onkeydown', Object.assign({ key: k, code: '' }, ev));
const picked = h => Array.from(h.doc.querySelectorAll('#gr-grid td.gr-insel')).map(td => td.closest('tr').id.slice(7) + ':' + (+td.getAttribute('data-d') + 1)).sort().join(' ');
const nTxt = h => $(h, 'gr-fixb-n').textContent;
const BTN = ['gr-fixb-rest', 'gr-fixb-code', 'gr-fixb-back'];
const isOff = h => BTN.map(id => $(h, id).disabled).join();
const calls = (h, a) => h.S.calls.filter(c => c.action === a);
const open = (h, id) => !!$(h, id) && $(h, id).classList.contains('open');
const lastToast = h => String(h.calls.toast.slice(-1)[0] || '');
const btnTxt = h => Array.from(h.doc.querySelectorAll('#mod-grafik button')).map(b => b.textContent).join('|');

(async () => {
  section('1. Лентата: неактивна без избор, с подсказка; изборът с клик / Shift / Ctrl / ред / колона / клавиши');
  const h = await ready(TRZ);
  {
    ok('трите бутона ги има', BTN.every(id => $(h, id) && $(h, id).tagName === 'BUTTON'));
    ok('без избор — неактивни, с подсказка', isOff(h) === 'true,true,true' && BTN.every(id => /Първо избери клетки/.test($(h, id).parentNode.title)), isOff(h));
    ok('без избор — нищо не е маркирано', picked(h) === '' && nTxt(h) === 'Няма избрани клетки', picked(h));
    key(h, 'Delete');
    ok('Delete без избор — без модал', !open(h, 'gr-fixb-modal') && /Първо избери/.test(lastToast(h)));
    click(h, 'st-1', 3);
    ok('клик — избира, без модал; бутоните активни', picked(h) === 'st-1:3' && nTxt(h) === 'Избрани: 1 клетка' && isOff(h) === 'false,false,false' && !$(h, 'gr-fix-modal'), picked(h));
    const el = cell(h, 'st-1', 3); click(h, 'st-1', 3);
    ok('втори клик — без рендер (иначе двойният клик пада върху откачен елемент)', cell(h, 'st-1', 3) === el);
    click(h, 'st-2', 5, { shiftKey: true });
    ok('Shift+клик — правоъгълник', picked(h) === 'st-1:3 st-1:4 st-1:5 st-2:3 st-2:4 st-2:5' && nTxt(h) === 'Избрани: 6 клетки', picked(h));
    click(h, 'st-1', 2, { shiftKey: true });
    ok('…и пак от същата котва, обратно', picked(h) === 'st-1:2 st-1:3', picked(h));
    click(h, 'st-3', 9, { ctrlKey: true });
    ok('Ctrl+клик — добавя', picked(h) === 'st-1:2 st-1:3 st-3:9', picked(h));
    click(h, 'st-1', 2, { ctrlKey: true });
    ok('Ctrl+клик върху избрана — маха', picked(h) === 'st-1:3 st-3:9', picked(h));
    click(h, 'st-2', 2);
    ok('обикновен клик — нов избор', picked(h) === 'st-2:2', picked(h));
    realClick(h.w, $(h, 'gr-row-st-1').querySelector('td.gr-name'));
    ok('името — целият ред', nTxt(h) === 'Избрани: 30 клетки' && picked(h).indexOf('st-2') < 0);
    realClick(h.w, h.doc.querySelectorAll('#gr-grid th.gr-dh')[8]);
    ok('денят — цялата колона', picked(h) === 'st-1:9 st-2:9 st-3:9', picked(h));
    inline(h, h.doc.querySelectorAll('#gr-grid th.gr-dh')[9], 'onclick', { ctrlKey: true });
    ok('Ctrl+ден — още една колона', nTxt(h) === 'Избрани: 6 клетки', picked(h));
    click(h, 'st-1', 3); key(h, 'ArrowRight');
    ok('стрелка — мести избора', picked(h) === 'st-1:4', picked(h));
    key(h, 'ArrowDown', { shiftKey: true });
    ok('Shift+стрелка — разширява', picked(h) === 'st-1:4 st-2:4', picked(h));
    key(h, 'Enter');
    ok('Enter при няколко — без модал, казва защо', !open(h, 'gr-fix-modal') && /Enter е за една клетка/.test(lastToast(h)));
    key(h, 'a', { ctrlKey: true });
    ok('Ctrl+A — целият месец', nTxt(h) === 'Избрани: 90 клетки', nTxt(h));
    ok('„Как се работи“ — за официалния', /Двоен клик или Enter — поправка/.test($(h, 'gr-howto').textContent) && !/списък с буквите/.test($(h, 'gr-howto').textContent));
    click(h, 'st-1', 2); click(h, 'st-2', 4, { shiftKey: true });
    let clip = ''; inline(h, $(h, 'gr-grid'), 'oncopy', { clipboardData: { setData(t, v) { clip = v; } } });
    ok('Ctrl+C — целият избор', clip === 'П\tП\tП\r\nП\tП\tП' && /Копирани 6 клетки/.test(lastToast(h)), JSON.stringify(clip));
    click(h, 'st-1', 2); h.w.grVisible.reverse();
    ok('котвата за Shift е по служител, не по ред', h.w.grFixAnc({ shiftKey: true }).r === 2);
    h.w.grVisible.reverse();
    key(h, 'Escape');
    ok('Esc — без избор, бутоните пак неактивни', picked(h) === '' && isOff(h) === 'true,true,true');
    click(h, 'st-1', 3); key(h, 'Enter');
    ok('Enter при една — сегашният модал', open(h, 'gr-fix-modal') && !!$(h, 'gr-fix-save'));
    h.w.closeModal('gr-fix-modal');
    inline(h, cell(h, 'st-1', 3), 'ondblclick');
    ok('двоен клик — сегашният модал', open(h, 'gr-fix-modal'));
    h.w.closeModal('gr-fix-modal');
  }

  section('2. Delete → „🛌 Направи почивка“ за целия избор, една причина; прескочените; нормата; одитът е на сървъра');
  {
    click(h, 'st-1', 6); click(h, 'st-2', 7, { shiftKey: true });          // 6-и (петък) — работен, 7-и (събота) — почивка по графика
    const loads = () => calls(h, 'load_month').filter(c => c.month === '2026-11').length, before = loads();
    let prevented = false; key(h, 'Delete', { preventDefault() { prevented = true; } });
    ok('Delete — модалът за избора', open(h, 'gr-fixb-modal') && prevented && $(h, 'gr-fixb-cnt').textContent === '4 клетки' && !$(h, 'gr-fixb-sel'));
    ok('…с имената и дните', /ИВАН — 06, 07; МАРИЯ — 06, 07/.test($(h, 'gr-fixb-modal').textContent), $(h, 'gr-fixb-modal').textContent);
    ok('…незаписана работа (нова версия не го затваря)', $(h, 'gr-fixb-modal').hasAttribute('data-portal-dirty') && $(h, 'gr-fixb-reason').getAttribute('maxlength') === '300');
    $(h, 'gr-fixb-reason').value = '   ';
    realClick(h.w, $(h, 'gr-fixb-save')); await ticks(4);
    ok('без причина — без заявка', !calls(h, 'fixes_bulk_set').length && /причина/.test(lastToast(h)));
    $(h, 'gr-fixb-reason').value = ' обща причина ';
    realClick(h.w, $(h, 'gr-fixb-save')); realClick(h.w, $(h, 'gr-fixb-save')); await ticks(10);
    const c = calls(h, 'fixes_bulk_set');
    ok('една заявка (и при двоен клик върху „Запиши“), с целия избор', c.length === 1 && c[0].store === 'Кърджали' && c[0].month === '2026-11' && c[0].reason === 'обща причина' &&
      JSON.stringify(c[0].items) === JSON.stringify([['st-1', 6], ['st-1', 7], ['st-2', 6], ['st-2', 7]].map(x => ({ staff_id: x[0], day: x[1], code: '' }))), JSON.stringify(c));
    ok('месецът е зареден наново, модалът — затворен', loads() === before + 1 && !open(h, 'gr-fixb-modal'));
    ok('клетките — почивка, с маркировка; прескочената — без', ['st-1', 'st-2'].every(s => cell(h, s, 6).classList.contains('gr-fixed') && cell(h, s, 6).textContent === '✎' && !cell(h, s, 7).classList.contains('gr-fixed')));
    ok('съобщението: поправени и прескочени', lastToast(h) === '✏️ 2 клетки поправени, 2 прескочени (вече така).', lastToast(h));
    const note = () => $(h, 'gr-fixnote') ? $(h, 'gr-fixnote').textContent : '';
    const RN = /^⚠ Извън нормата след масовата поправка: ИВАН: .* вместо .* ч\.; МАРИЯ: .* ч\.✕$/;
    ok('извън нормата — лента с двамата, над таблицата', RN.test(note()) && !!($(h, 'gr-fixnote').compareDocumentPosition($(h, 'gr-grid')) & 4), note());
    await new Promise(r => setTimeout(r, 3000));
    ok('…стои и след 3 сек (toast-ът е 2,5)', RN.test(note()));
    await h.w.grLoadMonth(); await ticks(6);
    ok('…и след ново зареждане на месеца', RN.test(note()));
    const nk = h.w.grFixNote.key; h.w.grFixNote.key = 'Кърджали|2026-12'; const other = h.w.grFixNoteHtml(); h.w.grFixNote.key = nk;
    ok('…но не за друг месец', other === '');
    realClick(h.w, $(h, 'gr-fixnote-x'));
    ok('✕ — затваря я', !$(h, 'gr-fixnote'));
    h.w.grRender();
    ok('…и не се връща при прерисуване; изборът остава', !$(h, 'gr-fixnote') && nTxt(h) === 'Избрани: 4 клетки');
    h.w.grFixNoteSet('⚠ стара');
    ok('работният не е пипнат', h.w.grRows['st-1'].letters[5] === 'П');
    ok('изборът остава (за „↩“ веднага след това)', nTxt(h) === 'Избрани: 4 клетки');
  }

  section('3. „↩ Върни изчисленото“ — само поправените');
  {
    realClick(h.w, $(h, 'gr-fixb-back')); await ticks(10);
    const d = calls(h, 'fixes_bulk_delete');
    ok('само двете поправени', d.length === 1 && d[0].ids.slice().sort().join() === 'fx-1,fx-2' && h.S.fixes.length === 0, JSON.stringify(d));
    ok('съобщението', /^↩ 2 клетки върнати, 2 прескочени \(без поправка\)\./.test(lastToast(h)), lastToast(h));
    ok('всички са в нормата → старата лента се маха сама', !$(h, 'gr-fixnote'), $(h, 'gr-fixnote') && $(h, 'gr-fixnote').textContent);
    ok('клетката — изчисленото', !cell(h, 'st-1', 6).classList.contains('gr-fixed') && cell(h, 'st-1', 6).textContent !== '✎');
    realClick(h.w, $(h, 'gr-fixb-back')); await ticks(4);
    ok('без поправки в избора — без заявка', calls(h, 'fixes_bulk_delete').length === 1 && /няма поправки/.test(lastToast(h)));
  }

  section('4. „✏️ Смени кода“ — само общите кодове; без общ код — кои клетки пречат');
  {
    const codes = (hpd, d) => h.w.grFixCodes(SETUP, hpd, d === 1, '2026-11-0' + d).filter(Boolean);
    const optsOf = x => Array.from($(x, 'gr-fixb-sel').options).map(o => o.value).filter(Boolean);
    const kind = {}; SETUP.codes.forEach(c => { kind[c.code] = c.kind; });
    click(h, 'st-1', 2); click(h, 'st-2', 3, { shiftKey: true });
    realClick(h.w, $(h, 'gr-fixb-code'));
    ok('еднакви дни и договор — всички кодове на деня, без почивка', optsOf(h).join() === codes(8, 2).join() && optsOf(h).some(c => kind[c] === 'work'), optsOf(h).join());
    ok('няма избран по подразбиране', $(h, 'gr-fixb-sel').value === '');
    $(h, 'gr-fixb-reason').value = 'смяна'; const n0 = calls(h, 'fixes_bulk_set').length;
    realClick(h.w, $(h, 'gr-fixb-save')); await ticks(3);
    ok('без код — без заявка', calls(h, 'fixes_bulk_set').length === n0 && /Избери код/.test(lastToast(h)));
    const nc = optsOf(h).filter(c => kind[c] === 'work' && !h.S.snapshot.rows.slice(0, 2).some(r => r.codes[1] === c || r.codes[2] === c))[0];
    $(h, 'gr-fixb-sel').value = nc; realClick(h.w, $(h, 'gr-fixb-save')); await ticks(10);
    ok('кодът — за четирите', h.S.fixes.length === 4 && h.S.fixes.every(f => f.code === nc && f.reason === 'смяна') && cell(h, 'st-2', 3).textContent.indexOf(nc) === 0);
    click(h, 'st-1', 1); click(h, 'st-1', 3, { shiftKey: true });           // неделя + два делника
    realClick(h.w, $(h, 'gr-fixb-code'));
    const both = codes(8, 1).filter(c => codes(8, 2).indexOf(c) >= 0);
    ok('неделя + делник — сечението (не обединението)', optsOf(h).slice().sort().join() === both.slice().sort().join() && both.length < codes(8, 2).length, optsOf(h).join());
    h.w.closeModal('gr-fixb-modal');
    // ВТР без отсъствия и без общи кодове: 8 ч. и 4 ч. нямат нито един общ.
    const c4 = codes(4, 2), LM = SETUP.letter_map.filter(l => l.hours_per_day || c4.indexOf(l.code) < 0);
    const y = await ready(TRZ, 'approved', { setup: Object.assign({}, SETUP, { letter_map: LM }) });
    click(y, 'st-1', 2); click(y, 'st-3', 2, { shiftKey: true }); realClick(y.w, $(y, 'gr-fixb-code'));
    ok('общи са само отсъствия → дава тях и казва кой пречи за работен код', optsOf(y).length > 0 && optsOf(y).every(c => kind[c] !== 'work') && /За работен код пречат: ЯНА — 02\./.test($(y, 'gr-fixb-note').textContent), optsOf(y).join() + ' ' + ($(y, 'gr-fixb-note') || {}).textContent);
    const z = await ready(TRZ, 'approved', { setup: Object.assign({}, SETUP, { codes: SETUP.codes.filter(c => c.kind === 'work'), letter_map: LM }) });
    click(z, 'st-1', 2); click(z, 'st-3', 2, { shiftKey: true });
    realClick(z.w, $(z, 'gr-fixb-code'));
    ok('празно сечение → съобщение кои клетки пречат, без списък и „Запиши“', open(z, 'gr-fixb-modal') && /Няма код, позволен за всички.*Пречат: ЯНА — 02\./.test($(z, 'gr-fixb-none').textContent) && !$(z, 'gr-fixb-sel') && !$(z, 'gr-fixb-save'), $(z, 'gr-fixb-none') && $(z, 'gr-fixb-none').textContent);
    // Служител, добавен след подаването — не е в снимката.
    z.S.snapshot.rows = z.S.snapshot.rows.filter(r => r.staff_id !== 'st-2'); await z.w.grLoadMonth(); await ticks(6);
    key(z, 'Delete');
    ok('човек извън снимката → казва кой, без „Запиши“', /не са в подадения график.*МАРИЯ — 02/.test($(z, 'gr-fixb-none').textContent) && !$(z, 'gr-fixb-save'));
  }

  section('5. Отказ: червено, модалът остава, нищо не изглежда успешно; над 500 — без заявка');
  {
    const n = h.S.fixes.length;
    for (const [st, re] of [[400, 0], [500, 1], [409, 1]]) {
      click(h, 'st-2', 10); key(h, 'Delete'); $(h, 'gr-fixb-reason').value = 'x';
      h.S.fail = { status: st, body: { ok: false, reason: 'r', message: 'Нищо не е записано — проба ' + st + '.' } };
      const nLm = () => calls(h, 'load_month').filter(c => c.month === '2026-11').length, lm = nLm();
      realClick(h.w, $(h, 'gr-fixb-save')); await ticks(10);
      ok(st + ': съобщението, в прозореца и като известие', /^Не е записано: Нищо не е записано — проба/.test(lastToast(h)) && $(h, 'gr-fixb-err').textContent.indexOf('проба ' + st) > 0, lastToast(h));
      ok(st + ': модалът остава, бутонът пак работи; месецът ' + (re ? 'се чете наново' : 'не се чете'), open(h, 'gr-fixb-modal') && !$(h, 'gr-fixb-save').disabled && nLm() === lm + re);
      ok(st + ': клетката — без маркировка', !cell(h, 'st-2', 10).classList.contains('gr-fixed') && h.S.fixes.length === n);
    }
    h.S.fail = null; realClick(h.w, $(h, 'gr-fixb-save')); await ticks(10);
    ok('повторен опит минава', h.S.fixes.length === n + 1 && !open(h, 'gr-fixb-modal'));
    h.w.GR_FIX_BULK_MAX = 89; const c0 = calls(h, 'fixes_bulk_set').length;
    ok('лимитът е същият като на сървъра (500)', /export const FIX_BULK_MAX = 500;/.test(HANDLER) && /var GR_FIX_BULK_MAX = 500;/.test(fs.readFileSync(path.join(ROOT, 'grafik.js'), 'utf8')));
    key(h, 'a', { ctrlKey: true }); key(h, 'Delete');
    ok('над лимита — съобщение, без модал', !open(h, 'gr-fixb-modal') && /Най-много 89 клетки наведнъж — избрани са 90/.test(lastToast(h)) && calls(h, 'fixes_bulk_set').length === c0, lastToast(h));
    h.w.GR_FIX_BULK_MAX = 90; key(h, 'Delete');
    ok('точно на лимита — да', open(h, 'gr-fixb-modal')); h.w.closeModal('gr-fixb-modal');
  }

  section('6. Кой вижда лентата: admin — да; управител и „преглед“ — не; работният, преди одобрението, друг месец, телефон');
  {
    const RE = /Направи почивка|Смени кода|Върни изчисленото/;
    const a = await ready(ADM);
    ok('admin — лентата', !!$(a, 'gr-fixbar'));
    a.w.grToggleOfficial(); await ticks(2);
    ok('в работния — без лентата, клик — както досега', !$(a, 'gr-fixbar') && !RE.test(btnTxt(a)) && /^grSelect\(/.test(cell(a, 'st-1', 2).getAttribute('onclick')));
    for (const u of [MGR, VIEW]) {
      const m = await ready(u);
      ok(u.display_name + ': без бутоните', !RE.test(btnTxt(m)) && !$(m, 'gr-fixbar'), btnTxt(m));
      click(m, 'st-1', 2); key(m, 'Delete');
      ok(u.display_name + ': Delete — нищо', !open(m, 'gr-fixb-modal') && !calls(m, 'fixes_bulk_set').length);
      m.w.grFixSel = { key: 'Кърджали|2026-11', cells: { 'st-1|2': 1 }, anc: null }; m.w.grFixBulkOpen('rest');
      ok(u.display_name + ': и през конзолата', !open(m, 'gr-fixb-modal'));
    }
    const s = await ready(TRZ, 'submitted');
    ok('подаден (преди регионалния): лентата е там, неактивна, казва защо', isOff(s) === 'true,true,true' && /след одобрението на регионалния/.test($(s, 'gr-fixb-rest').parentNode.title));
    click(s, 'st-1', 2); key(s, 'Delete');
    ok('…и Delete — нищо', !open(s, 'gr-fixb-modal') && isOff(s) === 'true,true,true');
    click(h, 'st-1', 2); h.w.grMonth = '2026-12';
    ok('друг месец — изборът не се пренася', Object.keys(h.w.grFixSelMap()).length === 0);
    h.w.grMonth = '2026-11';
    h.S.mobile = true; h.w.grRender();
    ok('телефон — без лента, без мрежа', !$(h, 'gr-fixbar') && !$(h, 'gr-grid') && !RE.test(btnTxt(h)));
  }

  section('7. Изтекъл ПИН по време на запис: прозорецът се затваря, след отключване пак се работи');
  {
    const p = await ready(TRZ);
    p.w.grFixNoteSet('⚠ проба');
    click(p, 'st-1', 2); key(p, 'Delete'); $(p, 'gr-fixb-reason').value = 'x';
    p.S.fail = { status: 401, body: { ok: false, reason: 'pin_required', message: 'ПИН' } };
    realClick(p.w, $(p, 'gr-fixb-save')); await ticks(8);
    ok('заключено, прозорецът и лентата за нормата ги няма', !open(p, 'gr-fixb-modal') && p.w.grData === null && p.w.grFixNote === null);
    p.S.fail = null; await p.w.loadGrafik(); await ticks(4); p.w.grView = 'grid'; p.w.grStore = 'Кърджали'; await p.w.grLoadMonth(); await ticks(8);
    click(p, 'st-1', 2); key(p, 'Delete');
    ok('след отключване — Delete пак отваря', open(p, 'gr-fixb-modal'));
    if (open(p, 'gr-fixb-modal')) { $(p, 'gr-fixb-reason').value = 'x'; realClick(p.w, $(p, 'gr-fixb-save')); await ticks(8); }
    ok('…и записва', p.S.fixes.length === 1);
  }
  report();
})().catch(e => { console.error(e); process.exit(1); });
