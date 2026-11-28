/* Работен график, пакет 2Б (решения на Тенчо 28.11.2026):
   т.1 — сигнал за нормата и ВТР чл. 19 в „✅ Днес“ (на реда, с незаписаните отметки) и в „✎ Промени“
         (прозорецът „Промяна“ преди „Запиши“; „Проверка — реално“: ⚠ от промените, сиво — от плана).
         Само предупреждение — записът минава. Сигналът за ВТР — само за нарушения, дошли от промените.
   т.2 — лист за подпис на дневната присъствена: ден (A4 портрет) и седмица (A4 хоризонтално, по ден
         „реално“ с графика дребно отдолу + „подпис“), кой и кога е отбелязал.
   grafik-api е фалшив сървър в паметта (формата — като handler.ts: daily_get.norm_ctx, daily_range);
   правилата на сървъра са в supabase/functions/grafik-api/handler.test.ts. Изчислението е истинският
   grafik-engine.js върху настройката от живата база (tests/fixtures/grafik-etalon.json, ноември 2026).
   node tests/grafik-2b.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, fire, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const E = require(path.join(ROOT, 'grafik-engine.js'));
const ET = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-etalon.json'));
const SETUP = ET.setups['2026-11'];                  // сезон З1; П → Д1/З (08:00–17:00, 8 ч.)
const M = E.monthInfo('2026-11', []);

const MGR = { id: 'u-mgr', email: 'tencho.tenev13@gmail.com', display_name: 'Управител Кърджали', role: 'manager', store_name: 'Кърджали' };

// Кодовете от снимката. s1 — П в делничните дни (на нормата). s2 — всеки ден (нарушение още в плана).
// s3 — Д1/З 21–26 и 28–30, на 27 почива: в плана почивката 26 17:00 → 28 08:00 (39 ч.) е наред;
// „дошъл без смяна“ на 27 прави 10 поредни работни дни → ново нарушение (идва от промяната).
const P1 = E.translate(E.prepare(SETUP), 'П', 1, 8);
const codesS1 = M.dates.map((d, i) => M.dow[i] <= 5 && !M.holiday[i] ? P1 : '');
const codesS2 = M.dates.map(() => P1);
const codesS3 = M.dates.map((d, i) => (i + 1 >= 21 && i + 1 !== 27) ? P1 : '');
const normOf = c => c.filter(Boolean).length * 8;     // нормата = плана → разликата в плана е 0
const SNAP = [
  { staff_id: 's1', full_name: 'Иван Иванов', hours_per_day: 8, codes: codesS1, norm: normOf(codesS1) },
  { staff_id: 's2', full_name: 'Мария Петрова', hours_per_day: 8, codes: codesS2, norm: normOf(codesS2) },
  { staff_id: 's3', full_name: "Петя О'Нийл", hours_per_day: 8, codes: codesS3, norm: normOf(codesS3) }
];
const PEOPLE = () => [
  { staff_id: 's1', name: 'Иван Иванов', short_name: 'ИВАН', sector: 'Каса', sector_order: 10, hpd: 8, planned_letter: 'П', planned_code: P1, planned_legend: 'от 08:00 до 17:00 часа – 8 часа', on_shift: true, change: null, mark: null },
  { staff_id: 's2', name: 'Мария Петрова', short_name: 'МАРИЯ', sector: 'Склад', sector_order: 20, hpd: 8, planned_letter: 'П', planned_code: P1, planned_legend: null, on_shift: true, change: null, mark: null },
  { staff_id: 's3', name: "Петя О'Нийл", short_name: 'ПЕТЯ', sector: 'Каса', sector_order: 10, hpd: 8, planned_letter: '', planned_code: '', planned_legend: null, on_shift: false, change: null, mark: null }
];

function makeServer() {
  const S = { calls: [], people: PEOPLE(), daily: null, other: [] };
  const normCtx = (date) => ({
    setup: { season: SETUP.season, codes: SETUP.codes, letter_map: SETUP.letter_map, extra_days: [] },
    rows: SNAP.map(r => ({ staff_id: r.staff_id, hours_per_day: 8, codes: r.codes, norm: r.norm })),
    changes: S.other.concat(S.people.filter(p => p.change).map(p => ({ staff_id: p.staff_id, day: +date.slice(8, 10), actual: p.change.actual })))
  });
  S.view = (date) => {
    date = date || '2026-11-27';
    return { store: 'Кърджали', month: '2026-11-01', date, today: '2026-11-27', status: 'submitted', filed: true,
      min_date: '2026-11-25', max_date: '2026-11-27', window_from: '2026-11-25', back_days: 2,
      daily: S.daily, people: S.people, missing: [], can_mark: true, needs_reason: false, late: date < '2026-11-27', can_resolve: true,
      trip_stores: ['Шумен'], norm_ctx: normCtx(date) };
  };
  S.handle = (u, b) => {
    S.calls.push(b);
    switch (b.action) {
      case 'me': return { status: 200, body: { ok: true, kind: 'manager', can_admin: false, name: u.display_name, email: u.email, unlocked: true, pin: { state: 'set' },
        stores: [{ name: 'Кърджали', can_edit: true, in_scope: true }] } };
      case 'daily_get': return { status: 200, body: Object.assign({ ok: true }, S.view(b.date)) };
      case 'daily_save': {
        S.daily = { marked_by: u.email, marked_by_name: u.display_name, marked_at: '2026-11-27T06:42:00.000Z', late: false };
        S.people = S.people.map(p => {
          const m = b.marks.filter(x => x.staff_id === p.staff_id)[0];
          const dev = m && m.actual && ['absent', 'other_shift', 'extra', 'trip'].indexOf(m.state) >= 0;
          return Object.assign({}, p, { mark: m ? { state: m.state, actual: m.actual || null, trip_store: m.trip_store || null, note: m.note || null } : null,
            change: dev ? { id: 'c-' + p.staff_id, actual: m.actual, trip_store: m.trip_store || null, source: 'daily' } : null });
        });
        return { status: 200, body: Object.assign({ ok: true }, S.view(b.date)) };
      }
      case 'daily_range': {
        const list = [];
        for (let i = 0; i < b.days; i++) {
          const d = new Date(b.from + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + i);
          const iso = d.toISOString().slice(0, 10);
          if (iso.slice(0, 7) !== '2026-11') { list.push({ date: iso, filed: false, status: null, daily: null, people: [], missing: [] }); continue; }
          const today = iso === '2026-11-27';
          list.push({ date: iso, filed: true, status: 'submitted', daily: today ? S.daily : null, people: today ? S.people : PEOPLE(), missing: [] });
        }
        return { status: 200, body: { ok: true, store: 'Кърджали', from: b.from, days: b.days, today: '2026-11-27', list } };
      }
      case 'log': return { status: 200, body: { ok: true } };
      default: return { status: 400, body: { ok: false, reason: 'bad_request', message: 'непознато: ' + b.action } };
    }
  };
  return S;
}
function env() {
  const S = makeServer();
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: MGR, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') >= 0) {
      const r = S.handle(MGR, JSON.parse(init.body));
      return Promise.resolve({ ok: r.status < 400, status: r.status, json: () => Promise.resolve(r.body) });
    }
    return orig.apply(this, arguments);
  };
  h.w.matchMedia = q => ({ matches: /max-width:\s*767px/.test(q) });
  h.w.grMonth = '2026-11';
  h.S = S;
  return h;
}
const row = (h, id) => h.doc.getElementById('gr-att-' + id);
const sigOf = (h, id) => { const s = row(h, id).querySelector('.gr-att-sig'); return s ? s.textContent : ''; };
const pickRadio = (h, val) => { const r = h.doc.querySelector('#gr-att-modal input[name="gr-att-st"][value="' + val + '"]'); r.checked = true; h.doc.querySelectorAll('#gr-att-modal input[name="gr-att-st"]').forEach(x => { if (x !== r) x.checked = false; }); };
const lastOf = (h, a) => h.S.calls.filter(c => c.action === a).slice(-1)[0];

(async () => {
  section('0. Engine: changeSignals = presence; ВТР — само новото спрямо плана');
  {
    const base = E.changeSignals(SETUP, '2026-11', SNAP, []);
    ok('без промени: всички на нормата, без нови нарушения', ['s1', 's2', 's3'].every(id => base[id].diff === 0 && base[id].warnings.length === 0), JSON.stringify(base));
    ok('s2: нарушението в плана е в „planned“, не в „warnings“', base.s2.planned.length > 0 && base.s2.warnings.length === 0);
    const c = E.changeSignals(SETUP, '2026-11', SNAP, [{ staff_id: 's1', day: 27, actual: 'С' }, { staff_id: 's3', day: 27, actual: 'П' }]);
    ok('С (самоотлъчка) → −8 ч.', c.s1.diff === -8 && c.s1.warnings.length === 0, JSON.stringify(c.s1));
    ok('дошъл без смяна → +8 ч. и ново нарушение (няма 36 ч. почивка)', c.s3.diff === 8 && c.s3.warnings.some(w => w.type === 'no_weekly_rest'), JSON.stringify(c.s3));
    ok('Б → 0 (намалява нормата)', E.changeSignals(SETUP, '2026-11', SNAP, [{ staff_id: 's1', day: 27, actual: 'Б' }]).s1.diff === 0);
    const d = E.changeSignals(SETUP, '2026-11', SNAP, [{ staff_id: 's1', day: 27, actual: 'Д' }]).s1;
    ok('Д → −8 ч. и da = 1 (Д / А не намаляват нормата — claude/open/28-11-grafik-d-a-norma.md)', d.diff === -8 && d.da === 1);
    ok('сигналът е същият като presence().realDiff', E.presence(SETUP, '2026-11', SNAP, [{ staff_id: 's1', day: 27, actual: 'С' }]).rows[0].realDiff === c.s1.diff);
  }

  section('1. „✅ Днес“: без отклонения — без сигнал; плановото нарушение на Мария — не се показва');
  const h = env();
  await guard('loadGrafik() не хвърля', () => h.w.loadGrafik()); await ticks(6);
  const d = h.doc, W = h.w;
  ok('екранът „Днес“ е отворен', h.w.grView === 'att' && !!d.getElementById('gr-att-on'));
  ok('няма сигнал на нито един ред, няма обобщение', ['s1', 's2', 's3'].every(id => sigOf(h, id) === '') && !d.getElementById('gr-att-sig-sum'));

  section('2. Незаписано отклонение → сигналът е на реда още преди „Запиши“');
  realClick(W, row(h, 's1').querySelector('.gr-att-name')); await ticks(1);
  pickRadio(h, 'absent'); W.grAttOptShow(); d.getElementById('gr-att-abs').value = 'С';
  realClick(W, d.getElementById('gr-att-ok')); await ticks(1);
  ok('Иван: „⚠ месец: −8 ч. под нормата“', /⚠ месец: −8 ч\. под нормата/.test(sigOf(h, 's1')), sigOf(h, 's1'));
  ok('…без бележката за Д / А', !row(h, 's1').querySelector('.gr-sig-da'));
  ok('обобщението: „⚠ 1 човек извън нормата / ВТР чл. 19 … записът минава“', /⚠ 1 човек извън нормата \/ ВТР чл\. 19.*записът минава/.test((d.getElementById('gr-att-sig-sum') || {}).textContent || ''));
  ok('Мария (нарушение само в плана) — пак без сигнал', sigOf(h, 's2') === '');
  // Петя: „дошъл без смяна“ → +8 и новото нарушение по ВТР.
  realClick(W, row(h, 's3').querySelector('.gr-att-name')); await ticks(1);
  pickRadio(h, 'extra'); W.grAttOptShow(); d.getElementById('gr-att-shift').value = 'П';
  realClick(W, d.getElementById('gr-att-ok')); await ticks(1);
  ok("Петя О'Нийл: „+8 ч. над нормата“ и „ВТР чл. 19: … 36 ч.“", /месец: \+8 ч\. над нормата/.test(sigOf(h, 's3')) && /ВТР чл\. 19: .*36 ч\./.test(sigOf(h, 's3')), sigOf(h, 's3'));
  ok('обобщението — 2 души', /⚠ 2 души/.test(d.getElementById('gr-att-sig-sum').textContent));

  section('3. Записът НЕ се спира; след него сигналът остава (вече от сървъра)');
  realClick(W, d.getElementById('gr-att-save')); await ticks(4);
  const sv = lastOf(h, 'daily_save');
  ok('daily_save е изпратен с двете отклонения', !!sv && sv.marks.filter(m => m.state === 'absent' && m.actual === 'С').length === 1 && sv.marks.filter(m => m.state === 'extra' && m.actual === 'П').length === 1, sv && JSON.stringify(sv.marks));
  ok('след записа — сигналите са пак там (norm_ctx.changes от сървъра)', /−8 ч\. под нормата/.test(sigOf(h, 's1')) && /\+8 ч\. над нормата/.test(sigOf(h, 's3')));

  section('4. Б (намалява нормата) — сигналът изчезва; Д — с бележка „чака ТРЗ“');
  realClick(W, row(h, 's1').querySelector('.gr-att-q[data-r="Б"]') || row(h, 's1').querySelector('.gr-att-no')); await ticks(1);
  if (row(h, 's1').querySelector('.gr-att-q[data-r="Б"]')) { realClick(W, row(h, 's1').querySelector('.gr-att-q[data-r="Б"]')); await ticks(1); }
  ok('Иван с Б — без сигнал', sigOf(h, 's1') === '', sigOf(h, 's1'));
  realClick(W, row(h, 's1').querySelector('.gr-att-name')); await ticks(1);
  pickRadio(h, 'absent'); W.grAttOptShow(); d.getElementById('gr-att-abs').value = 'Д';
  realClick(W, d.getElementById('gr-att-ok')); await ticks(1);
  ok('Иван с Д — −8 ч. и „(Д / А не намаляват нормата — чака ТРЗ)“', /−8 ч\. под нормата/.test(sigOf(h, 's1')) && !!row(h, 's1').querySelector('.gr-sig-da'), sigOf(h, 's1'));
  realClick(W, d.getElementById('gr-att-save-box').querySelector('button')); await ticks(1);   // „Откажи“

  section('5. Лист за подпис — ден');
  realClick(W, d.getElementById('gr-att-print')); await ticks(1);
  ok('прозорецът: „Ден — 27.11 Пт“ и „Седмица — 23.11 – 29.11.2026“', /Ден — 27\.11 Пт/.test(d.getElementById('gr-attp-day').textContent) && /Седмица — 23\.11 – 29\.11\.2026/.test(d.getElementById('gr-attp-week').textContent),
    d.getElementById('gr-attp-week').textContent);
  realClick(W, d.getElementById('gr-attp-day')); await ticks(4);
  const rq = lastOf(h, 'daily_range');
  ok('daily_range: from 2026-11-27, days 1, месецът — за одита', rq && rq.from === '2026-11-27' && rq.days === 1 && rq.month === '2026-11' && rq.store === 'Кърджали', JSON.stringify(rq));
  ok('одит: log print_daily', !!h.S.calls.filter(c => c.action === 'log' && c.what === 'print_daily').length);
  ok('прозорецът се затвори', !d.querySelector('#gr-attp-modal.open'));
  const pr = d.getElementById('mod-print');
  const tbl = () => pr.querySelector('#gra-tbl');
  ok('ден: заглавие и колоните Служител / Смяна по график / Реално / Подпис', pr.querySelector('#gra-wrap').getAttribute('data-kind') === 'day' &&
    Array.from(tbl().querySelectorAll('thead th')).map(x => x.textContent).join('|') === '№|Служител|Смяна по график|Реално|Подпис');
  ok('кой и кога: „Отбелязано от Управител Кърджали · …“', /^Отбелязано от Управител Кърджали · /.test(pr.querySelector('#gra-who').textContent), pr.querySelector('#gra-who').textContent);
  const drows = Array.from(tbl().querySelectorAll('tr.gra-row')).map(r => Array.from(r.children).map(c => c.textContent));
  ok('редовете по сектор (Каса: Иван, Петя; Склад: Мария)', drows.map(r => r[1]).join('|') === "Иван Иванов|Петя О'Нийл|Мария Петрова", drows.map(r => r[1]).join('|'));
  ok('Иван: „П · от 08:00 до 17:00…“ → „С — самоотлъчка“; Петя: „почивка“ → „+ П (без смяна)“; Мария: „дошъл“',
    /^П · от 08:00/.test(drows[0][2]) && drows[0][3] === 'С — самоотлъчка' && drows[1][2] === 'почивка' && drows[1][3] === '+ П (без смяна)' && drows[2][3] === 'дошъл', JSON.stringify(drows));
  ok('секторите — като редове през цялата ширина', Array.from(tbl().querySelectorAll('tr.gra-sec td')).map(x => x.textContent + '/' + x.getAttribute('colspan')).join('|') === 'Каса/5|Склад/5');
  const css = pr.querySelector('style').textContent;
  ok('правило 12: white-space:normal, border-box и долната рамка — изрично; A4 портрет', /\.gra-tbl th,\.gra-tbl td\{[^}]*box-sizing:border-box[^}]*white-space:normal/.test(css) &&
    /\.gra-tbl tr:last-child td\{border-bottom:1px solid #333/.test(css) && /@page\{size:A4 portrait/.test(css));
  ok('колоните на деня — точно 190 мм', Array.from(tbl().querySelectorAll('col')).reduce((s, c) => s + parseFloat(/width:([\d.]+)mm/.exec(c.getAttribute('style'))[1]), 0) === 190);

  section('6. Лист за подпис — седмица през границата на месеца (30.11 – 06.12)');
  W.showModule('grafik'); await ticks(2);
  W.grAtt.date = '2026-11-30';
  await W.grAttPrint(true); await ticks(2);
  const rw = lastOf(h, 'daily_range');
  ok('daily_range: от понеделник 30.11, 7 дни, месец 2026-11', rw.from === '2026-11-30' && rw.days === 7 && rw.month === '2026-11');
  ok('седмица: A4 хоризонтално, 7 дни × „реално / подпис“', /@page\{size:A4 landscape/.test(pr.querySelector('style').textContent) &&
    tbl().querySelectorAll('th.gra-day').length === 7 && Array.from(tbl().querySelectorAll('thead tr')[1].children).map(x => x.textContent).join(',') === 'реално,подпис,'.repeat(7).slice(0, -1));
  ok('колоните на седмицата — точно 277 мм', Array.from(tbl().querySelectorAll('col')).reduce((s, c) => s + parseFloat(/width:([\d.]+)mm/.exec(c.getAttribute('style'))[1]), 0) === 277);
  const who = Array.from(tbl().querySelectorAll('td.gra-who-day')).map(x => x.textContent);
  ok('долу: 30.11 — „денят не е отбелязан“; декември — „няма подаден график“', who[0] === 'денят не е отбелязан' && who.slice(1).every(t => t === 'няма подаден график'), who.join(' | '));
  const r1 = tbl().querySelector('tr.gra-row');
  const c30 = r1.children[2];
  ok('неотбелязан ден: „реално“ празно, графикът дребно отдолу („П“)', c30.querySelector('.gra-plan').textContent === 'П' && c30.textContent === 'П', c30.textContent);
  ok('декември — „—“ (човекът не е в графика на деня)', r1.children[4].textContent === '—');

  section('7. Седмица с отбелязан ден (23–29.11): „реално“ кратко, графикът под него');
  W.grAtt.date = '2026-11-27';
  await W.grAttPrint(true); await ticks(2);
  const wr = Array.from(tbl().querySelectorAll('tr.gra-row'));
  const cell = (r, i) => r.children[2 + i * 2];
  ok('27.11 (пети ден): Иван „С“ / „П“, Петя „+П“ / „почивка“, Мария „✓“ / „П“',
    cell(wr[0], 4).childNodes[0].textContent === 'С' && cell(wr[0], 4).querySelector('.gra-plan').textContent === 'П' &&
    cell(wr[1], 4).childNodes[0].textContent === '+П' && cell(wr[1], 4).querySelector('.gra-plan').textContent === 'почивка' &&
    cell(wr[2], 4).childNodes[0].textContent === '✓', wr.map(r => cell(r, 4).textContent).join(' | '));
  ok('подписът — празна клетка до всеки ден', cell(wr[0], 4).nextElementSibling.classList.contains('gra-sig') && cell(wr[0], 4).nextElementSibling.textContent === '');
  ok('долу за 27.11: кой и кога', /^Отбелязано от Управител Кърджали/.test(tbl().querySelectorAll('td.gra-who-day')[4].textContent));
  const wt = W.grAttWhoText({ filed: true, daily: { marked_by_name: 'Управител', marked_at: '2026-11-25T16:00:00Z', late: true, updated_by_name: 'Регионален', updated_at: '2026-11-26T08:00:00Z',
    corrected_by_name: 'Регионален', corrected_at: '2026-11-26T08:00:00Z', correct_reason: 'грешен човек' } });
  ok('„късно“, „променено от“ и „корекция от … : основание“', /^Отбелязано от Управител · .* \(късно\); променено от Регионален · .*; корекция от Регионален · .*: грешен човек$/.test(wt), wt);

  section('8. „✎ Промени“: прозорецът „Промяна“ казва какво става след промяната, преди „Запиши“');
  {
    const x = env(), X = x.w, xd = x.doc;
    X.grStore = 'Кърджали'; X.grMonth = '2026-11';
    X.grMe = { kind: 'admin', can_admin: true, stores: [{ name: 'Кърджали', can_edit: true }] };
    X.grData = { store: 'Кърджали', month: '2026-11-01', status: 'submitted', setup: { season: SETUP.season, codes: SETUP.codes, letter_map: SETUP.letter_map, extra_days: [] },
      staff: [], month_row: { snapshot: { header: {}, rows: SNAP } } };
    X.grCalc = { month: X.GrafikEngine.monthInfo('2026-11', []) };
    X.grRows = { s1: { letters: codesS1.map(c => c ? 'П' : '') }, s2: { letters: codesS2.map(() => 'П') }, s3: { letters: codesS3.map(c => c ? 'П' : '') } };
    X.grChanges = []; X.grChTripStores = [];
    X.grChOpen('');
    const set = (id, val) => { xd.getElementById(id).value = String(val); fire(X, xd.getElementById(id), 'change'); };
    set('gr-ch-staff', 's1'); set('gr-ch-day', 27);
    ok('без избрано „реално“ — без сигнал', xd.getElementById('gr-ch-sig').textContent === '');
    set('gr-ch-actual', 'С');
    ok('С: „След тази промяна … −8 ч. под нормата“', /След тази промяна.*записът минава/.test(xd.getElementById('gr-ch-sig').textContent) && /−8 ч\. под нормата/.test(xd.getElementById('gr-ch-sig').textContent), xd.getElementById('gr-ch-sig').textContent);
    set('gr-ch-actual', 'Б');
    ok('Б: „✓ … в нормата, без нови нарушения“', !!xd.querySelector('#gr-ch-sig .gr-ch-sig-ok'));
    set('gr-ch-staff', 's3'); set('gr-ch-actual', 'П');
    ok("смяна на служителя (Петя, П на 27): +8 и ВТР чл. 19", /\+8 ч\. над нормата/.test(xd.getElementById('gr-ch-sig').textContent) && /ВТР чл\. 19/.test(xd.getElementById('gr-ch-sig').textContent));
    // Редакция на съществуваща промяна: старата не се брои двойно.
    X.grChanges = [{ id: 'c1', staff_id: 's1', day: 27, actual: 'С', reason: 'x', trz_done: false }];
    X.grChOpen('c1');
    ok('редакция на „С“: сигналът е −8 (не −16)', /−8 ч\. под нормата/.test(xd.getElementById('gr-ch-sig').textContent), xd.getElementById('gr-ch-sig').textContent);
    set('gr-ch-actual', 'Б');
    ok('…сменена на Б — в нормата', !!xd.querySelector('#gr-ch-sig .gr-ch-sig-ok'));
    set('gr-ch-actual', 'С'); set('gr-ch-day', 26);
    ok('…преместена на 26.11: старата (27.11) не остава в сметката — −8, не −16', /−8 ч\. под нормата/.test(xd.getElementById('gr-ch-sig').textContent), xd.getElementById('gr-ch-sig').textContent);

    section('9. „Проверка — реално“: ⚠ — от промените; сиво „(в плана)“ — от подадения график');
    X.grChanges = [{ id: 'c3', staff_id: 's3', day: 27, actual: 'П', reason: 'x', trz_done: false }];
    const holder = xd.createElement('div'); holder.innerHTML = X.grPresenceCheckHtml(); xd.body.appendChild(holder);
    const rr = Array.from(holder.querySelectorAll('#gr-real-tbl tbody tr'));
    ok('Петя: ⚠ ново нарушение (gr-real-new)', !!rr[2].querySelector('.gr-real-new') && /^⚠ /.test(rr[2].querySelector('.gr-real-new').textContent) && !rr[2].querySelector('.gr-real-plan'));
    ok('Мария: нарушението от плана — сиво, „(в плана)“, без ⚠', !!rr[1].querySelector('.gr-real-plan') && /\(в плана\)$/.test(rr[1].querySelector('.gr-real-plan').textContent) && !rr[1].querySelector('.gr-real-new'));
    ok('Иван: без нарушения', rr[0].children[4].textContent === '');
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
