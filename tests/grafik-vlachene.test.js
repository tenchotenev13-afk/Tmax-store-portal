/* Работен график — маркиране с мишката в мрежата (като в Excel, 18.12.2026).
   Натискане в клетка → влачене → пускане = правоъгълник (същите grAnc / grSel, без нов модел);
   Delete след това чисти целия правоъгълник през съществуващия код (grKey → grSetCell) и записва.
   Не чупи: единичния клик, двойния клик (списъка), Shift+клик, писането, квадратчето за попълване.
   В подаден график и на телефона влаченето не прави нищо.
   Inline onmousedown / onmouseover / onkeydown се пускат с bubbling като в браузъра (от клетката
   нагоре до таблицата, спира при stopPropagation); mouseup — истинско събитие (слушателят е на document).
   node tests/grafik-vlachene.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const ET = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'));
const SETUP = ET.setups['2026-11'];
const wait = ms => new Promise(r => setTimeout(r, ms));

const MGR = { id: 'u-mgr', email: 'mgr.k@temax.bg', display_name: 'Управител Кърджали', role: 'manager', store_name: 'Кърджали' };
const STAFF = [
  { id: 'st-1', store_name: 'Кърджали', short_name: 'ИВАН', full_name: 'Иван Иванов', sector: 'каса', sector_id: null, hours_per_day: 8, sort_order: 10, hired_on: null, left_on: null },
  { id: 'st-2', store_name: 'Кърджали', short_name: 'МАРИЯ', full_name: 'Мария Петрова', sector: 'каса', sector_id: null, hours_per_day: 8, sort_order: 20, hired_on: null, left_on: null },
  { id: 'st-3', store_name: 'Кърджали', short_name: 'ПЕТЯ', full_name: 'Петя Петрова', sector: 'каса', sector_id: null, hours_per_day: 8, sort_order: 30, hired_on: null, left_on: null },
];
const FULL = () => { const a = new Array(30).fill(''); for (let i = 0; i < 10; i++) a[i] = 'П'; return a; };

function makeServer(status) {
  const S = { calls: [], status, rows: STAFF.map(s => ({ month_id: 'm-1', staff_id: s.id, letters: FULL(), locked: {} })) };
  S.handle = (u, b) => {
    S.calls.push(b);
    switch (b.action) {
      case 'me': return { status: 200, body: { ok: true, kind: 'manager', name: u.display_name, email: u.email, unlocked: true, pin: { state: 'set' },
        can_admin: false, can_reopen: false, can_approve: false, can_approve_regional: false, stores: [{ name: 'Кърджали', can_edit: true, in_scope: true }] } };
      case 'load_month': return { status: 200, body: { ok: true, store: 'Кърджали', month: '2026-11-01', days: 30, status: S.status,
        month_row: { id: 'm-1', store_name: 'Кърджали', month: '2026-11-01', status: S.status, submitted_by_name: S.status === 'draft' ? null : 'Управител', submitted_at: S.status === 'draft' ? null : '2026-11-02T10:00:00Z', snapshot: S.status === 'draft' ? null : { rows: [], header: {} } },
        can_edit: S.status === 'draft', can_reopen: false, can_approve: false, can_approve_regional: false, can_return: false, reopened: null,
        staff: STAFF, rows: JSON.parse(JSON.stringify(S.rows)), prev_rows: [], prev_month: null,
        setup: Object.assign({}, SETUP, { missing: [], extra_days: [], sectors: [], season_label: 'Зима 1' }) } };
      case 'save_rows': {
        b.rows.forEach(r => { const cur = S.rows.filter(x => x.staff_id === r.staff_id)[0]; if (cur) Object.assign(cur, JSON.parse(JSON.stringify(r))); });
        return { status: 200, body: { ok: true, saved: b.rows.length, derived: [] } };
      }
      case 'changes_list': return { status: 200, body: { ok: true, rows: [], names: {}, trip_stores: [] } };
      case 'staff_list': return { status: 200, body: { ok: true, staff: STAFF } };
      default: return { status: 200, body: { ok: true } };
    }
  };
  return S;
}
function env(status, opts) {
  opts = opts || {};
  const S = makeServer(status);
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: MGR, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  try { h.w.localStorage.setItem('gr-grid-group', 'flat'); } catch (e) { /* по подразбиране */ }
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') >= 0) {
      const r = S.handle(MGR, JSON.parse(init.body));
      return Promise.resolve({ ok: r.status < 400, status: r.status, json: () => Promise.resolve(r.body) });
    }
    return orig.apply(this, arguments);
  };
  h.w.matchMedia = q => ({ matches: !!opts.mobile && /max-width:\s*767px/.test(q) });
  h.w.grMonth = '2026-11';
  h.S = S;
  return h;
}
async function load(h) {
  await guard('loadGrafik() не хвърля', () => h.w.loadGrafik()); await ticks(6);
  if (h.w.grStore !== 'Кърджали' || !h.w.grData) { h.w.grStore = 'Кърджали'; await h.w.grLoadMonth(); await ticks(6); }
}
const cell = (h, r, d) => h.doc.getElementById('gr-c-' + r + '-' + d);
// Inline on<type> от el нагоре (като браузъра), спира при stopPropagation. Връща изпълнените кодове.
function bubble(h, el, type, props) {
  if (!el) throw new Error('няма елемент за ' + type);
  const ev = Object.assign({ type, target: el, currentTarget: el, button: 0, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false,
    propagationStopped: false, defaultPrevented: false,
    stopPropagation() { ev.propagationStopped = true; }, preventDefault() { ev.defaultPrevented = true; } }, props || {});
  const ran = [];
  for (let n = el; n && n.getAttribute && !ev.propagationStopped; n = n.parentElement) {
    const code = n.getAttribute('on' + type);
    if (!code) continue;
    ev.currentTarget = n; ran.push(code);
    h.w.eval('(function(event){' + code + '})').call(n, ev);
  }
  return ran;
}
const mouseup = (h, el) => el.dispatchEvent(new h.w.MouseEvent('mouseup', { bubbles: true }));
// Влачене: натискане в (r0,d0), минаване през клетките до (r1,d1), пускане; после клик там, където е пуснато
// (най-лошият случай — в браузъра кликът при различни клетки отива на общия родител, не на клетката).
function drag(h, r0, d0, r1, d1) {
  bubble(h, cell(h, r0, d0), 'mousedown');
  bubble(h, cell(h, r0, d0), 'mouseover');
  if (d1 !== d0) bubble(h, cell(h, r0, d1), 'mouseover');
  bubble(h, cell(h, r1, d1), 'mouseover');
  const end = cell(h, r1, d1);
  mouseup(h, end);
  bubble(h, cell(h, r1, d1), 'click');
}
const delKey = h => bubble(h, h.doc.getElementById('gr-grid'), 'keydown', { key: 'Delete' });
const letters = (h, id) => ((h.w.grRows[id] || {}).letters || []).slice();
const saves = h => h.S.calls.filter(c => c.action === 'save_rows');

(async () => {
  section('1. Влачене → правоъгълник; Delete чисти точно него и записва');
  {
    const h = env('draft'); await load(h);
    ok('мрежата е на екрана, с onmousedown на таблицата', !!h.doc.getElementById('gr-grid') && /grDragStart/.test(h.doc.getElementById('gr-grid').getAttribute('onmousedown') || ''));
    drag(h, 0, 2, 1, 4);
    const rg = h.w.grRange();
    ok('изборът е правоъгълникът редове 0–1 × дни 2–4', rg.multi && rg.r0 === 0 && rg.r1 === 1 && rg.d0 === 2 && rg.d1 === 4, JSON.stringify(rg));
    ok('котвата е клетката на натискането', h.w.grAnc && h.w.grAnc.r === 0 && h.w.grAnc.d === 2, JSON.stringify(h.w.grAnc));
    ok('маркираните клетки са оцветени (gr-insel)', h.doc.querySelectorAll('#gr-grid td.gr-insel').length === 6, String(h.doc.querySelectorAll('#gr-grid td.gr-insel').length));
    ok('след пускането влаченето е приключило', h.w.grDrag === null);
    bubble(h, cell(h, 2, 6), 'mouseover');
    ok('мишката след пускането не мести избора', h.w.grSel.r === 1 && h.w.grSel.d === 4, JSON.stringify(h.w.grSel));
    const n0 = saves(h).length;
    delKey(h);
    const want = FULL(); for (let d = 2; d <= 4; d++) want[d] = '';
    ok('Иван: изчистени дни 2–4, останалото — П', JSON.stringify(letters(h, 'st-1').slice(0, 10)) === JSON.stringify(want.slice(0, 10)), letters(h, 'st-1').slice(0, 10).join(','));
    ok('Мария: изчистени дни 2–4', JSON.stringify(letters(h, 'st-2').slice(0, 10)) === JSON.stringify(want.slice(0, 10)), letters(h, 'st-2').slice(0, 10).join(','));
    ok('Петя (извън правоъгълника) — непипната', letters(h, 'st-3').slice(0, 10).every(x => x === 'П'), letters(h, 'st-3').slice(0, 10).join(','));
    await wait(1200); await ticks(6);
    const s = saves(h).slice(n0);
    const sent = s.reduce((a, c) => a.concat(c.rows.map(r => r.staff_id)), []);
    ok('тръгнал е запис (save_rows) за Иван и Мария, без Петя', s.length >= 1 && sent.indexOf('st-1') >= 0 && sent.indexOf('st-2') >= 0 && sent.indexOf('st-3') < 0, JSON.stringify(sent));
    ok('в сървъра: Иван ден 3 е празен, ден 2 (индекс 1) — П', h.S.rows[0].letters[3] === '' && h.S.rows[0].letters[1] === 'П', h.S.rows[0].letters.slice(0, 6).join(','));
  }

  section('2. Влачене нагоре-наляво — същият правоъгълник');
  {
    const h = env('draft'); await load(h);
    drag(h, 2, 5, 1, 3);
    const rg = h.w.grRange();
    ok('редове 1–2 × дни 3–5', rg.r0 === 1 && rg.r1 === 2 && rg.d0 === 3 && rg.d1 === 5, JSON.stringify(rg));
  }

  section('2б. Изпуснато пускане (извън прозореца) — минаване без натиснат бутон приключва влаченето');
  {
    const h = env('draft'); await load(h);
    realClick(h.w, cell(h, 0, 0));
    bubble(h, cell(h, 0, 2), 'mousedown');
    bubble(h, cell(h, 1, 4), 'mouseover', { buttons: 0 });          // mouseup не е дошъл
    ok('без натиснат бутон → край на влаченето, изборът не се мести', h.w.grDrag === null && h.w.grAnc === null && h.w.grSel.r === 0 && h.w.grSel.d === 0, JSON.stringify([h.w.grSel, h.w.grAnc]));
    bubble(h, cell(h, 2, 6), 'mouseover', { buttons: 0 });
    ok('по-нататъшното движение не мести нищо', h.w.grSel.r === 0 && h.w.grSel.d === 0);
  }

  section('3. Не чупи: единичен клик, двоен клик, Shift+клик, писане, квадратчето');
  {
    const h = env('draft'); await load(h);
    // Единичен клик: натискане и пускане в една клетка.
    bubble(h, cell(h, 1, 6), 'mousedown'); bubble(h, cell(h, 1, 6), 'mouseover'); mouseup(h, cell(h, 1, 6)); realClick(h.w, cell(h, 1, 6));
    ok('единичен клик → избрана клетката, без котва', h.w.grSel.r === 1 && h.w.grSel.d === 6 && h.w.grAnc === null, JSON.stringify([h.w.grSel, h.w.grAnc]));
    delKey(h);
    ok('Delete след единичен клик → само тази клетка', letters(h, 'st-2')[6] === '' && letters(h, 'st-2')[5] === 'П' && letters(h, 'st-2')[7] === 'П' && letters(h, 'st-1')[6] === 'П');
    // Двоен клик: списъкът.
    bubble(h, cell(h, 0, 8), 'mousedown'); mouseup(h, cell(h, 0, 8)); realClick(h.w, cell(h, 0, 8));
    bubble(h, cell(h, 0, 8), 'mousedown'); mouseup(h, cell(h, 0, 8)); realClick(h.w, cell(h, 0, 8));
    bubble(h, cell(h, 0, 8), 'dblclick');
    ok('двоен клик → списъкът с буквите', h.w.grDrop === true && !!h.doc.getElementById('gr-drop-sel'));
    h.w.grDrop = false; h.w.grUpdate();
    // Shift+клик: натискане с Shift не почва влачене; котвата — от досегашния избор.
    realClick(h.w, cell(h, 0, 0));
    bubble(h, cell(h, 2, 1), 'mousedown', { shiftKey: true });
    ok('Shift+натискане не почва влачене', h.w.grDrag === null);
    h.w.grSelect(2, 1, { shiftKey: true });
    const rg = h.w.grRange();
    ok('Shift+клик → правоъгълник 0–2 × 0–1', rg.r0 === 0 && rg.r1 === 2 && rg.d0 === 0 && rg.d1 === 1, JSON.stringify(rg));
    // Писане, после влачене — написаното се записва, не се губи.
    realClick(h.w, cell(h, 2, 20));
    h.w.grKey({ key: 'В', preventDefault() {}, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false });
    drag(h, 2, 20, 2, 22);
    ok('написаното „В“ преди влаченето е записано в клетката', letters(h, 'st-3')[20] === 'В', letters(h, 'st-3')[20]);
    // Непозната стойност в клетката → влачене не почва (както Enter / стрелките — остава за поправка).
    realClick(h.w, cell(h, 1, 25));
    h.w.grKey({ key: 'Ж', preventDefault() {}, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false });
    drag(h, 1, 25, 1, 27);
    ok('непозната стойност → влачене не почва, без правоъгълник', h.w.grAnc === null && !h.w.grRange().multi && h.w.grDrag === null, JSON.stringify([h.w.grAnc, h.w.grSel]));
    // Квадратчето: натискането му спира и не стига до таблицата (влачене няма), попълването работи.
    realClick(h.w, cell(h, 0, 0)); h.w.grSelect(0, 1, { shiftKey: true });
    const fill = h.doc.querySelector('#gr-c-0-1 .gr-fill');
    ok('квадратчето е на последната клетка на избора', !!fill);
    const ran = bubble(h, fill, 'mousedown');
    ok('натискането на квадратчето не стига до таблицата (stopPropagation)', ran.length === 1 && /grFillStart/.test(ran[0]) && h.w.grDrag === null, JSON.stringify(ran));
    bubble(h, cell(h, 0, 3), 'mouseover');
    mouseup(h, cell(h, 0, 3));
    ok('квадратчето попълва (дни 2–3 = дни 0–1)', letters(h, 'st-1')[2] === 'П' && letters(h, 'st-1')[3] === 'П' && h.w.grFill === null, letters(h, 'st-1').slice(0, 5).join(','));
  }

  section('4. Подаден график и телефон — влаченето не прави нищо');
  {
    const h = env('submitted'); await load(h);
    const g = h.doc.getElementById('gr-grid');
    ok('подаден: мрежата е на екрана (само преглед)', !!g && !h.w.grCellEdit());
    realClick(h.w, cell(h, 0, 0));
    drag(h, 0, 2, 1, 4);
    ok('подаден: влачене → без правоъгълник', h.w.grAnc === null && !h.w.grRange().multi && h.w.grDrag === null, JSON.stringify(h.w.grRange()));
    const before = JSON.stringify(h.w.grRows);
    delKey(h);
    ok('подаден: Delete не пипа нищо', JSON.stringify(h.w.grRows) === before);
  }
  {
    const h = env('draft', { mobile: true }); await load(h);
    const g = h.doc.getElementById('gr-grid');
    if (g) { drag(h, 0, 2, 1, 4); ok('телефон: влачене → без правоъгълник', h.w.grAnc === null && h.w.grDrag === null); }
    else {
      h.w.grDragStart({ button: 0, target: h.doc.body });
      ok('телефон: мрежата я няма (само преглед), grDragStart не почва влачене', h.w.grDrag === null);
    }
  }

  report();
})();
