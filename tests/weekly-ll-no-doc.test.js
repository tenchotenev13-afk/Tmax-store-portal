/* Седмичен отчет — „📦 Товарни листи — стока без документ (N)" (03.12.2026,
   сесия weekly-ll-no-doc; Теодор, писма 02.12 и 03.12).

   ПРАВИЛОТО е едно — reportLlRowNoDoc() / reportLlNoDoc() в report.js (копие
   в send-scheduled-report, заковано в report-edge-sync). Стока без документ =
   ред в loading_list_items с празна стокова (purchase_doc, trim) и без
   clears_doc; вън — добавените от обекта (added_by_store), отхвърлените
   (approval_status 'rejected') и листовете чернова. Изпращачът е складът
   (loading_lists.warehouse). Седмицата е по list_date (дата, не момент).

   Какво заковава файлът:
     A) правилото за реда: празен / само интервали → вътре; с документ, с
        clears_doc, added_by_store, rejected → вън; pending (не от обекта) → вътре.
     B) групирането: склад → обект, брой по вид, датите на листа; чернова вън;
        границите на седмицата — неделя (list_date = последния ден, изпратен
        23:59 местно) вътре, понеделник след нея (изпратен 00:00 местно) вън,
        понеделникът на седмицата вътре, неделята преди нея вън; обхват.
     C) HTML: заглавие с (N), склад с rowspan и сбора си, „3 палета, 1 руло",
        дати дд.мм, 0 → сив ред „… · Няма стока без документ", null → ''.
     D) колекторът: заявка с list_date gte/lte и status=neq.draft; секцията е
        в седмичния веднъж, след застоялите трансфери; подвижен прозорец (таб
        „Днес") → без заявка и без секция; паднала заявка → „Непълни данни
        (loading_lists)"; обхват на регионалния.
     E) къде НЕ се показва: дневният отчет, складовият неделен, „Днес",
        Бюлетинът. Етикетите (REPORT_LL_KINDS) — еднакви в report.js и в едж
        копието и съвпадат с LL_KIND_WORD от loading.js; dry_run носи ll_nodoc.

   Мутации (пуснати на 03.12.2026 върху report.js, всяка поотделно → тестът
   пада; чистият код → exit 0):
     M1  без .trim() на purchase_doc            → A „само интервали" и B падат
     M2  без проверката added_by_store          → A и B (брой 9 → 10) падат
     M3  `d > toISO` → `d >= toISO`             → B „неделя вътре" пада
     M4  без клона за 0 (сивия ред)             → C „0 → сив ред" пада
     M5  `n === 1` → `n > 0` (винаги единствено) → C „3 палета" пада
     M6  без сбора на склада в реда му          → C „склад (7)" пада

   Пускане:  node tests/weekly-ll-no-doc.test.js .
*/
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks } = H;

const ROOT = process.argv[2] || path.join(__dirname, '..');
const ADMIN = { id: 'adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };
const USERS = ['Пирдоп', 'Троян', 'Карлово', 'Варна', 'Централен офис'].map(s => ({ store_name: s }));
const TG = 'Логистичен склад Търговище', DB = 'Логистичен склад Добрич';

function freeze(w, iso) {
  const Real = w.Date, ms = new Real(iso).getTime();
  w.Date = class extends Real {
    constructor(...a) { if (a.length === 0) super(ms); else super(...a); }
    static now() { return ms; }
  };
}

const it = (store, kind, extra) => Object.assign({ store_name: store, kind: kind, purchase_doc: null, clears_doc: null,
  added_by_store: false, approval_status: null }, extra || {});
const list = (id, wh, date, status, items, sentAt) => ({ id, warehouse: wh, list_date: date, status: status,
  sent_at: sentAt || null, loading_list_items: items });

/* Седмица 37/2026 = 07.09 – 13.09.2026; „сега" = неделя 13.09 21:00. */
const LISTS = [
  list('l1', TG, '2026-09-08', 'done', [
    it('Пирдоп', 'pallet'), it('Пирдоп', 'pallet'), it('Пирдоп', 'pallet'), it('Пирдоп', 'roll'),
    it('Пирдоп', 'pallet', { purchase_doc: '4500012345' }),        /* с документ — вън */
    it('Пирдоп', 'pallet', { purchase_doc: '   ' }),                /* само интервали — без документ */
    it('Пирдоп', 'pallet', { clears_doc: '4500099999' }),          /* изчиства документ — вън */
    it('Пирдоп', 'pallet', { added_by_store: true, approval_status: 'pending' }), /* от обекта — вън */
    it('Пирдоп', 'pallet', { approval_status: 'rejected' })        /* отхвърлен — вън */
  ]),
  /* Неделя = последният ден, изпратен в 23:59 по София → ВЪТРЕ. */
  list('l2', TG, '2026-09-13', 'sent', [it('Троян', 'oversize')], '2026-09-13T20:59:00Z'),
  /* Понеделникът на седмицата → ВЪТРЕ (Добрич). */
  list('l3', DB, '2026-09-07', 'partial', [it('Карлово', 'bulk'), it('Карлово', 'bulk')]),
  /* Понеделник след седмицата, изпратен в 00:00 по София → ВЪН. */
  list('l4', TG, '2026-09-14', 'sent', [it('Троян', 'pallet')], '2026-09-13T21:00:00Z'),
  /* Неделя преди седмицата → ВЪН. */
  list('l5', TG, '2026-09-06', 'done', [it('Троян', 'pallet')]),
  /* Чернова → ВЪН. */
  list('l6', TG, '2026-09-10', 'draft', [it('Варна', 'pallet')]),
  /* Втори лист за Пирдоп от същия склад → датите се събират. */
  list('l7', TG, '2026-09-11', 'sent', [it('Пирдоп', 'roll')])
];

function env(opts) {
  opts = opts || {};
  const llCalls = [];
  const h = boot({
    modules: ['bulletin.js', 'report.js'],
    user: ADMIN,
    fail: opts.fail,
    data: {
      users: USERS, bulletins: [{ id: 'b-37', week_number: 37, year: 2026, status: 'published' }],
      bulletin_tasks: [], recurring_tasks: [], recurring_task_periods: [], recurring_task_skips: [],
      task_completions: [], report_snapshots: [], app_settings: [],
      weekly_checklist_metrics: [], weekly_checklist: [],
      differences_reports: [], stock_differences: [], stock_returns: [],
      kasa_storno: [], kasa_zoborot: [], goods_transit: [], transport_pallets: [],
      client_orders: [], transport_orders: [],
      transfers: [], transfer_cargo: [], transfer_cargo_events: [],
      loading_lists: function (url) { llCalls.push(decodeURIComponent(url)); return opts.lists || LISTS; }
    }
  });
  freeze(h.w, '2026-09-13T21:00:00');
  h.llCalls = llCalls;
  return h;
}
const weekly = (h, scope) => new Promise(res => { h.w.collectWeeklyReportData(res, scope); });

(async function main() {
  section('A) правилото за реда');
  {
    const h = env();
    const R = h.w.reportLlRowNoDoc;
    ok('празна стокова (null) → без документ', R(it('X', 'pallet')) === true);
    ok('празен низ → без документ', R(it('X', 'pallet', { purchase_doc: '' })) === true);
    ok('само интервали → без документ (trim)', R(it('X', 'pallet', { purchase_doc: '  \t ' })) === true);
    ok('със стокова → не', R(it('X', 'pallet', { purchase_doc: '4500012345' })) === false);
    ok('с clears_doc → не', R(it('X', 'pallet', { clears_doc: '4500012345' })) === false);
    ok('added_by_store → не', R(it('X', 'pallet', { added_by_store: true })) === false);
    ok('approval_status rejected → не', R(it('X', 'pallet', { approval_status: 'rejected' })) === false);
    ok('approval_status pending, не от обекта → да', R(it('X', 'pallet', { approval_status: 'pending' })) === true);
    ok('null / празен ред → не', R(null) === false);
    h.close();
  }

  section('B) групиране, вид, граници на седмицата, чернова, обхват');
  {
    const h = env();
    const nd = h.w.reportLlNoDoc(LISTS, '2026-09-07', '2026-09-13', null);
    ok('общо 9 реда (Пирдоп 6 + Троян 1 + Карлово 2)', nd.total === 9, String(nd.total));
    const whs = nd.byWarehouse.map(w => w.warehouse + ':' + w.total);
    ok('складовете по азбучен ред със сбора си', JSON.stringify(whs) === JSON.stringify([DB + ':2', TG + ':7']), JSON.stringify(whs));
    const tg = nd.byWarehouse[1];
    const pir = tg.stores[0];
    ok('Търговище → Пирдоп първи (най-много), после Троян', tg.stores.map(s => s.store).join(',') === 'Пирдоп,Троян');
    ok('Пирдоп: 4 палета (едното с интервали) и 2 рула = 6', pir.kinds.pallet === 4 && pir.kinds.roll === 2 && pir.total === 6,
      JSON.stringify(pir));
    ok('Пирдоп: двете дати на листовете, по ред', JSON.stringify(pir.dates) === '["2026-09-08","2026-09-11"]', JSON.stringify(pir.dates));
    ok('неделя (последният ден, 23:59 местно) → вътре', tg.stores.some(s => s.store === 'Троян' && s.dates.join() === '2026-09-13'));
    ok('понеделникът на седмицата → вътре', nd.byWarehouse[0].stores[0].dates.join() === '2026-09-07');
    const all = JSON.stringify(nd);
    ok('понеделникът след седмицата (00:00 местно) → вън', all.indexOf('2026-09-14') < 0);
    ok('неделята преди седмицата → вън', all.indexOf('2026-09-06') < 0);
    ok('черновата → вън (Варна я няма)', all.indexOf('Варна') < 0);
    const sc = h.w.reportLlNoDoc(LISTS, '2026-09-07', '2026-09-13', s => s === 'Троян' || s === 'Карлово');
    ok('обхват Троян + Карлово → 3 реда, без Пирдоп', sc.total === 3 && JSON.stringify(sc).indexOf('Пирдоп') < 0, String(sc.total));
    const empty = h.w.reportLlNoDoc([], '2026-09-07', '2026-09-13', null);
    ok('без листове → total 0, без складове', empty.total === 0 && empty.byWarehouse.length === 0);
    ok('не-масив → total 0 (не гърми)', h.w.reportLlNoDoc(null, '2026-09-07', '2026-09-13', null).total === 0);
    h.close();
  }

  section('C) HTML на секцията');
  {
    const h = env();
    const nd = h.w.reportLlNoDoc(LISTS, '2026-09-07', '2026-09-13', null);
    const html = h.w.reportLlNoDocHtml({ llNoDoc: nd });
    ok('заглавие „📦 Товарни листи — стока без документ (9)"', html.indexOf('📦 Товарни листи — стока без документ (9)') >= 0);
    ok('колони Склад | Обект | Брой | Лист (дата)', /Склад<\/th>.*Обект<\/th>.*Брой<\/th>.*Лист \(дата\)<\/th>/.test(html));
    ok('складът с rowspan и сбора си: „' + TG + ' (7)"', html.indexOf('rowspan="2"') >= 0 && html.indexOf(TG + ' (7)') >= 0);
    ok('„' + DB + ' (2)"', html.indexOf(DB + ' (2)') >= 0);
    ok('Пирдоп: „4 палета, 2 рула"', html.indexOf('4 палета, 2 рула') >= 0);
    ok('Троян: „1 извънгабаритен"', html.indexOf('1 извънгабаритен') >= 0);
    ok('Карлово: „2 насипа"', html.indexOf('2 насипа') >= 0);
    ok('дати дд.мм: „08.09, 11.09"', html.indexOf('08.09, 11.09') >= 0);
    ok('клетките се пречупват (overflow-wrap:anywhere)', /<td[^>]*overflow-wrap:anywhere;word-break:break-word;/.test(html));
    ok('„3 палета, 1 руло" (реда на видовете, единствено/множествено)',
      h.w.reportLlKindsText({ roll: 1, pallet: 3 }) === '3 палета, 1 руло', h.w.reportLlKindsText({ roll: 1, pallet: 3 }));
    ok('непознат вид — накрая с ключа си', h.w.reportLlKindsText({ carton: 2, pallet: 1 }) === '1 палет, 2 carton');
    const zero = h.w.reportLlNoDocHtml({ llNoDoc: { total: 0, byWarehouse: [] } });
    ok('0 → сив ред „… · Няма стока без документ"', zero.indexOf('color:#94a3b8') >= 0 &&
      zero.indexOf('📦 Товарни листи — стока без документ · Няма стока без документ') >= 0 && zero.indexOf('<table') < 0, zero);
    ok('null (няма седмица) → празен низ', h.w.reportLlNoDocHtml({ llNoDoc: null }) === '' && h.w.reportLlNoDocHtml(null) === '');
    const esc1 = h.w.reportLlNoDocHtml({ llNoDoc: h.w.reportLlNoDoc([list('x', '<b>С</b>', '2026-09-08', 'sent', [it('Пирдоп', 'pallet')])], '2026-09-07', '2026-09-13', null) });
    ok('името на склада се ескейпва', esc1.indexOf('&lt;b&gt;С&lt;/b&gt;') >= 0 && esc1.indexOf('<b>С</b>') < 0);
    h.close();
  }

  section('D) колекторът и седмичният отчет');
  {
    const h = env();
    const data = await weekly(h, null);
    const q = h.llCalls.join(' | ');
    ok('една заявка към loading_lists с list_date 07.09–13.09 и без черновите',
      h.llCalls.length === 1 && q.indexOf('list_date=gte.2026-09-07') >= 0 && q.indexOf('list_date=lte.2026-09-13') >= 0 &&
      q.indexOf('status=neq.draft') >= 0 && q.indexOf('loading_list_items(') >= 0, q);
    ok('cross.llNoDoc.total = 9', data.cross && data.cross.llNoDoc && data.cross.llNoDoc.total === 9);
    const html = h.w.buildWeeklyReportHtml(data);
    const sec = h.w.reportLlNoDocHtml(data.cross);
    ok('секцията е в седмичния точно веднъж', sec.length > 0 && html.split(sec).length === 2);
    const ts = h.w.reportTransfersStaleHtml(data.cross);
    ok('стои след застоялите трансфери', ts.length > 0 && html.indexOf(ts) >= 0 && html.indexOf(sec) > html.indexOf(ts));
    const before = h.llCalls.length;
    const today = await new Promise(res => { h.w.collectCrossModuleWeeklySummary(res, null, null); });
    ok('подвижен прозорец (таб „Днес") → без заявка и без секция',
      h.llCalls.length === before && today.llNoDoc === null && h.w.buildCrossModuleSectionHtml(today).indexOf('Товарни листи') < 0);
    h.close();
  }
  {
    const h = env({ lists: [] });
    const data = await weekly(h, null);
    ok('0 реда → сивият ред е в седмичния', h.w.buildWeeklyReportHtml(data).indexOf('📦 Товарни листи — стока без документ · Няма стока без документ') >= 0);
    h.close();
  }
  {
    const h = env();
    const data = await weekly(h, ['Троян', 'Карлово']);
    ok('регионален с Троян + Карлово → 3, без Пирдоп', data.cross.llNoDoc.total === 3 &&
      h.w.reportLlNoDocHtml(data.cross).indexOf('Пирдоп') < 0, String(data.cross.llNoDoc.total));
    h.close();
  }
  {
    const h = env({ fail: { GET: /loading_lists/ } });
    const data = await weekly(h, null);
    const html = h.w.buildWeeklyReportHtml(data);
    ok('паднала заявка → червен ред „Непълни данни … (loading_lists)"', html.indexOf('Непълни данни') >= 0 && html.indexOf('(loading_lists)') >= 0);
    h.close();
  }

  section('E) къде НЕ се показва; етикети; едж копието');
  {
    const src = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
    const rep = src('report.js');
    const edge = src('supabase/functions/send-scheduled-report/index.ts');
    const body = (s, name) => { const i = s.indexOf('function ' + name + '('); if (i < 0) return null; const j = s.indexOf('\nfunction ', i + 10); return s.slice(i, j < 0 ? undefined : j); };
    ok('дневният отчет не вика секцията', !/reportLlNoDoc/.test(body(rep, 'buildDailyReportHtml') || 'x'));
    ok('складовият неделен отчет не я вика', !/reportLlNoDoc/.test(body(rep, 'reportWarehouseHtml') || 'x'));
    ok('само buildCrossModuleSectionHtml (седмичния) я вика',
      rep.split('h += reportLlNoDocHtml(').length === 2 && /h \+= reportLlNoDocHtml\(cross\)/.test(body(rep, 'buildCrossModuleSectionHtml')));
    ['today.js', 'bulletin.js', 'loading.js'].forEach(f => ok(f + ' не я споменава', src(f).indexOf('reportLlNoDoc') < 0));
    const decl = s => (s.match(/^var REPORT_LL_KINDS = \[[\s\S]*?\];/m) || [])[0];
    ok('REPORT_LL_KINDS — еднакъв в report.js и в send-scheduled-report', !!decl(rep) && decl(rep) === decl(edge));
    const lw = JSON.parse(src('loading.js').match(/var LL_KIND_WORD = (\{[^}]*\});/)[1].replace(/(\w+):/g, '"$1":').replace(/'/g, '"'));
    const K = {}; eval(decl(rep).replace('var REPORT_LL_KINDS', 'K.v'));
    const mine = {}; K.v.forEach(k => { mine[k[0]] = k[1]; });
    ok('етикетите съвпадат с LL_KIND_WORD от loading.js', Object.keys(lw).every(k => mine[k] === lw[k]), JSON.stringify(lw));
    const kindsLL = (src('loading.js').match(/var LL_KINDS = \[([\s\S]*?)\];/)[1].match(/\['(\w+)'/g) || []).map(x => x.slice(2, -1));
    ok('видовете и редът им = LL_KINDS', JSON.stringify(kindsLL) === JSON.stringify(K.v.map(k => k[0])), JSON.stringify(kindsLL));
    ok('едж: dry_run weekly връща ll_nodoc и приема from/to', /ll_nodoc: wkCross\.llNoDoc/.test(edge) && /collectCrossModuleWeeklySummary\(resolve, wkWin, null\)/.test(edge));
    ok('едж: бележка v80 над v79', edge.indexOf('v80 (03.12.2026)') >= 0 && edge.indexOf('v80 (03.12.2026)') < edge.indexOf('v79 (03.12.2026)'));
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
