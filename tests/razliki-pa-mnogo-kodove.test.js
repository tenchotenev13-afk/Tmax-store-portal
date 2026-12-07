/* Разлики / Проблемни артикули — няколко кода в „чете се като“
   (сесия razliki-pa-mnogo-kodove, 06.12.2026; писмо на Миглена Павлова
   04.12.2026: минус 65479 в Минуси Козлодуй без значка „🏷️ Проблемен
   артикул“, въпреки активния запис 93601).

   problem_articles.reads_as_code е свободен текст. Записите 93601
   („69784-… или 65479-…“) и 102210 („налепен е с етикет на 102211“) — точно
   както са в базата на 06.12.2026. Решение на Тенчо 06.12: без схема и без
   пипане на данните — sdPaReadsCodes вади всички кодове (5–7 цифри, не част
   от по-дълго число) и sdPaMatch брои всеки от тях.

   а) Минуси: значка при минус 65479 и при 69784; в текста е търсеният код,
      не целият низ.
   б) Жълтата кутийка във формата за подаване (SAP 65479).
   в) НЕ при 500, 60, 1 и при 12/13-цифрени числа, които съдържат 65479.
   г) „налепен е с етикет на 102211“ → при 102211.
   д) Регресия: само код („53597“), material_code (own, текстът — както
      преди), затворен запис — не се брои.
   е) Два записа с един код в текста → и двата в „Този баркод се чете и за …“.

   Мутационна проверка (06.12.2026, мутант върху stock-differences.js, файлът —
   върнат от копие и сверен с cmp; чистият код: exit 0, 40/40):
     М1  точно сравнение, както преди (sdPaCode(reads_as_code) === c)  → 11 ❌
     М2  без „не е част от по-дълго число“ (/()(\d{5,7})/g)            →  9 ❌
     М2б само без (?!\d) отзад                                          →  3 ❌
     М3  диапазон 3–7 цифри                                            →  6 ❌
     М4  sdPaWarnText пак с целия текст на полето (r0.reads_as_code)    →  7 ❌
   Всички — exit 1.

   Пускане:  node tests/razliki-pa-mnogo-kodove.test.js .
*/
process.env.TZ = 'Europe/Sofia';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, ticks, fire } = H;

const T93601 = '69784-РАЗМРАЗИТЕЛ СТЪКЛА HILBER DE ICER 500МЛ или 65479-ЗИМНА ТЕЧНОСТ ЗА ЧИСТАЧКИ MARENOL -60 1Л';
const N93601 = 'Доставчик Карио-да се маркира баркода на опаковката на комплекта, за да не излезе през касата като отделен артикул -69784 или 65479';
const pa = (id, code, name, rcode, rname, extra) => Object.assign({ id, material_code: code, material_name: name, reads_as_code: rcode, reads_as_name: rname,
  store_action: 'за преналепяне', note: null, photos: [], valid_from: '2026-10-22', status: 'active', source: 'seed' }, extra || {});
const PA = [
  pa('p93601', '93601', 'ЗИМНА ТЕЧНОСТ -60 1L + РАЗМР СТЪКЛА 0.5Л', T93601, null, { store_action: 'касиерките да внимават какво маркират', note: N93601 }),
  pa('p102210', '102210', 'ПАНЕР BAMBOO BLACK 30/20/12СМ', 'налепен е с етикет на 102211', 'ПАНЕР BAMBOO BLACK 28/18/10СМ'),
  pa('p1', '62081', 'СТОЛ PVC MEGA БЯЛ', '53597', 'СТОЛ PVC MEGA T.ЗЕЛЕН'),
  pa('pbar', '44001', 'АРТ С БАРКОД', 'баркод 3800065479123 и 460000065479', null),
  pa('pcl', '11111', 'СТАР ЗАПИС', 'чете като 77001 или 77002', null, { status: 'closed', closed_by: 'Миглена Павлова', closed_at: '2026-11-01T10:00:00Z' })
];
const STORE = { id: 'u-st', email: 'kozloduy@temax.bg', display_name: 'Управител Козлодуй', role: 'manager', store_name: 'Козлодуй' };
const clone = x => JSON.parse(JSON.stringify(x));
const settle = async () => { for (let i = 0; i < 8; i++) await ticks(); };
const txt = (h, html) => { const d = h.doc.createElement('div'); d.innerHTML = html; return d.textContent; };

/* ── Минуси — фалшив PostgREST, като в razliki-etap7b.test.js ── */
const PD = 'Козлодуй';
let mseq = 0;
const mv = material => ({ id: 'mv-' + (++mseq), plant: '7720', store_name: PD, material, material_desc: 'АРТИКУЛ ' + material,
  mvt_type: '955', qty: 2, uom: 'БР', mat_doc: '49100' + String(mseq).padStart(5, '0'), doc_item: '1', doc_year: 2026, posting_date: '2026-12-03',
  real_code: null, reason_id: null, employee_name: null, note: null, action: null, filled_by: null, filled_at: null });
function resp(status, body) {
  const t = body == null ? '' : JSON.stringify(body);
  return Promise.resolve({ ok: status < 300, status, json: () => t ? Promise.resolve(JSON.parse(t)) : Promise.reject(new SyntaxError('empty')), text: () => Promise.resolve(t) });
}
function envMn(db) {
  const h = boot({ modules: ['client-orders.js', 'stock-returns.js', 'stock-differences.js', 'revaluation.js', 'revisions.js', 'notifications.js', 'minusi.js'], user: STORE, data: {} });
  h.w.fetch = function (url, init) {
    const m = ((init && init.method) || 'GET').toUpperCase();
    const u = String(url);
    const tbl = (u.match(/\/rest\/v1\/([a-z_]+)/) || [])[1];
    const q = decodeURIComponent(u.split('?')[1] || '');
    if (m !== 'GET') return resp(405, { message: 'not in fake' });
    if (tbl === 'app_settings') return resp(200, [{ key: 'minus_stores', value: PD }]);
    if (tbl === 'minus_plants') return resp(200, [{ plant: '7720', store_name: PD }]);
    if (/offset=[1-9]/.test(q)) return resp(200, []);
    if (tbl === 'minus_movements') return resp(200, db.movs.map(x => Object.assign({}, x)));
    if (tbl === 'problem_articles') return resp(200, clone(db.pa || PA));
    return resp(200, []);
  };
  return h;
}
const mnPa = (h, id) => { const r = h.doc.getElementById('mn-row-' + id); const b = r ? r.querySelector('.mn-pa') : null; return b ? b.textContent.trim() : null; };

(async function run() {

  section('0. sdPaReadsCodes — кои числа са кодове');
  {
    const h = boot({ modules: ['transport.js', 'stock-returns.js', 'stock-differences.js'], user: STORE, data: {} });
    const f = s => JSON.stringify(h.w.sdPaReadsCodes(s));
    ok('93601 → [69784, 65479]', f(T93601) === '["69784","65479"]', f(T93601));
    ok('„налепен е с етикет на 102211“ → [102211]', f('налепен е с етикет на 102211') === '["102211"]', f('налепен е с етикет на 102211'));
    ok('„53598“ → [53598]', f('53598') === '["53598"]');
    ok('„ 53598 “ (интервали) → [53598]', f(' 53598 ') === '["53598"]');
    ok('7 цифри (1234567) — хваща се', f('1234567') === '["1234567"]', f('1234567'));
    ok('500МЛ, -60, 1Л → []', f('500МЛ -60 1Л') === '[]', f('500МЛ -60 1Л'));
    ok('4 цифри (6547) → []', f('6547') === '[]', f('6547'));
    ok('8 цифри (12345678) → []', f('12345678') === '[]', f('12345678'));
    ok('13-цифрен баркод 3800065479123 → []', f('баркод 3800065479123') === '[]', f('баркод 3800065479123'));
    ok('12-цифрено 460000065479 → []', f('460000065479') === '[]', f('460000065479'));
    ok('null / undefined / „“ → []', f(null) === '[]' && f(undefined) === '[]' && f('') === '[]');
    ok('повторен код → веднъж', f('65479 или 65479') === '["65479"]', f('65479 или 65479'));
    ok('число (не низ) 53598 → [53598]', f(53598) === '["53598"]');
    h.close();
  }

  section('а) Минуси — значката при 65479 и 69784');
  {
    mseq = 0;
    const db = { movs: [mv('65479'), mv('69784'), mv('500'), mv('60'), mv('1'), mv('3800065479123'), mv('102211'), mv('53597')] };
    const h = envMn(db);
    await h.w.loadMinusi(); for (let i = 0; i < 10; i++) await ticks();
    const exp = c => '🏷️ Проблемен артикул ' + c + ' — този баркод се чете и за 93601 ЗИМНА ТЕЧНОСТ -60 1L + РАЗМР СТЪКЛА 0.5Л. В обектите: касиерките да внимават какво маркират. (' + N93601 + ')';
    ok('65479 → значката с 93601', mnPa(h, 'mv-1') === exp('65479'), mnPa(h, 'mv-1'));
    ok('69784 → значката с 93601', mnPa(h, 'mv-2') === exp('69784'), mnPa(h, 'mv-2'));
    ok('65479 — в текста няма целия низ от полето', !!mnPa(h, 'mv-1') && mnPa(h, 'mv-1').indexOf('РАЗМРАЗИТЕЛ СТЪКЛА HILBER') < 0 && mnPa(h, 'mv-1').indexOf(T93601) < 0);
    ok('65479 — търсеният код е в <b>', (() => { const r = h.doc.getElementById('mn-row-mv-1'); const b = r && r.querySelector('.mn-pa b'); return !!b && b.textContent === '65479'; })());
    ['mv-3', 'mv-4', 'mv-5'].forEach((id, i) => ok('в) ' + ['500', '60', '1'][i] + ' → без значка', mnPa(h, id) === null, mnPa(h, id)));
    ok('в) 13-цифрен баркод с 65479 → без значка', mnPa(h, 'mv-6') === null, mnPa(h, 'mv-6'));
    ok('г) 102211 → значката с 102210', mnPa(h, 'mv-7') === '🏷️ Проблемен артикул 102211 ПАНЕР BAMBOO BLACK 28/18/10СМ — този баркод се чете и за 102210 ПАНЕР BAMBOO BLACK 30/20/12СМ. В обектите: за преналепяне.', mnPa(h, 'mv-7'));
    ok('д) 53597 (само код) → както преди', mnPa(h, 'mv-8') === '🏷️ Проблемен артикул 53597 СТОЛ PVC MEGA T.ЗЕЛЕН — този баркод се чете и за 62081 СТОЛ PVC MEGA БЯЛ. В обектите: за преналепяне.', mnPa(h, 'mv-8'));
    h.close();
  }

  section('б) Формата за подаване — жълтата кутийка при SAP 65479');
  {
    const h = boot({
      modules: ['transport.js', 'stock-returns.js', 'stock-differences.js'], user: STORE,
      data: { stock_differences: [], differences_reports: [], stock_returns: [], product_catalog: [], suppliers: [], transport_orders: [], stock_diff_swaps: [],
        users: [{ id: 'u-st', notify_groups: [], is_regional: false, assigned_stores: [] }], storno_notes: [], storno_note_replies: [], contacts: [], problem_articles: () => clone(PA) }
    });
    h.w.sdView = 'reports'; h.w.loadStockDiff(); await settle();
    h.w.openDiffSubmitModal(); await settle();
    const inp = h.doc.querySelector('#diff-items .diff-item-row .di-sap');
    const box = () => { const b = h.doc.querySelector('#diff-items .diff-item-row .di-pa-warn'); return b ? b.textContent.trim() : null; };
    inp.value = '65479'; fire(h.w, inp, 'input'); await ticks();
    ok('65479 → кутийката с 93601 и търсения код', box() === '⚠️ Проблемен артикул: 65479 — този баркод се чете и за 93601 ЗИМНА ТЕЧНОСТ -60 1L + РАЗМР СТЪКЛА 0.5Л. В обектите: касиерките да внимават какво маркират. (' + N93601 + ')', box());
    inp.value = '500'; fire(h.w, inp, 'input'); await ticks();
    ok('500 → празна кутийка', box() === '', box());
    inp.value = '93601'; fire(h.w, inp, 'input'); await ticks();
    ok('д) 93601 (own) → текстът както преди: „баркодът чете като <целият текст>“',
      box() === '⚠️ Проблемен артикул: 93601 ЗИМНА ТЕЧНОСТ -60 1L + РАЗМР СТЪКЛА 0.5Л — баркодът чете като ' + T93601 + '. В обектите: касиерките да внимават какво маркират. (' + N93601 + ')', box());
    h.close();
  }

  section('в–е) sdPaMatch — граници, own, затворен, два записа');
  {
    const h = boot({ modules: ['transport.js', 'stock-returns.js', 'stock-differences.js'], user: STORE, data: {} });
    h.w.sdPa = clone(PA);
    const ids = c => { const m = h.w.sdPaMatch(c); return m ? JSON.stringify({ own: m.own && m.own.id, readers: m.readers.map(p => p.id) }) : 'null'; };
    ['500', '60', '1', '3800065479123', '460000065479'].forEach(c => ok('в) ' + c + ' → null', ids(c) === 'null', ids(c)));
    ok('65479 → readers [p93601]; не и pbar (65479 само в по-дълги числа)', ids('65479') === '{"own":null,"readers":["p93601"]}', ids('65479'));
    ok('г) 102211 → readers [p102210]', ids('102211') === '{"own":null,"readers":["p102210"]}', ids('102211'));
    ok('д) 62081 (material_code) → own p1, без readers', ids('62081') === '{"own":"p1","readers":[]}', ids('62081'));
    ok('д) 53597 (само код) → readers [p1]', ids('53597') === '{"own":null,"readers":["p1"]}', ids('53597'));
    ok('д) затворен запис (77001 в текста) → null', ids('77001') === 'null' && ids('77002') === 'null', ids('77001'));
    h.w.sdPa.push(pa('p2', '70001', 'ДРУГ КОМПЛЕКТ', 'чете като 65479 (течност)', null, { store_action: 'внимавайте' }));
    ok('е) два записа с 65479 → и двата', ids('65479') === '{"own":null,"readers":["p93601","p2"]}', ids('65479'));
    const t = txt(h, h.w.sdPaWarnText('65479'));
    ok('е) „този баркод се чете и за 93601 …, 70001 ДРУГ КОМПЛЕКТ“', t.indexOf('65479 — този баркод се чете и за 93601 ЗИМНА ТЕЧНОСТ -60 1L + РАЗМР СТЪКЛА 0.5Л, 70001 ДРУГ КОМПЛЕКТ.') === 0, t);
    ok('е) действията от двата записа', t.indexOf('В обектите: касиерките да внимават какво маркират / внимавайте.') > 0, t);
    h.close();
  }

  section('4. Модалът на регистъра — надписът „код(ове)“');
  {
    const h = boot({ modules: ['transport.js', 'stock-returns.js', 'stock-differences.js'], user: STORE, data: {} });
    h.w.sdMe = { groups: ['razliki_co'] };   /* право за писане (sdPaCanWrite) */
    h.w.openSDPaModal(null, {}); await ticks();
    const ov = h.doc.getElementById('sdpa-ov');
    ok('„Баркодът чете като — код(ове)“', !!ov && ov.textContent.indexOf('Баркодът чете като — код(ове)') >= 0);
    h.close();
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
