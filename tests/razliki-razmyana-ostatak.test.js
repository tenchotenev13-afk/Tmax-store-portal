/* Разлики — остатък след частична размяна (сесия razliki-razmyana-ostatak,
   решение на Тенчо 02.12.2026).

   Проблемът (склад, 02.12): „🏁 Приключи размяната" слагаше status='received'
   и на двата реда, колкото и малко да покрива размяната — остатъкът се губеше
   и се налагаше нова бланка (8 размени от 25–26.11 на живо).

   Новото правило: приключването затваря размяната и САМО реда, чиято разлика
   е покрита от сумата на всички неотменени размени по него. Непокритият ред
   остава 'new', отговорът на склада се нулира (старият се дописва в
   warehouse_comment), редът показва „🔗 разменени N · остават M", ходът е на
   склада. Модалът „🔗 Свържи" и сигналът „⚠️ Възможна размяна" смятат с
   остатъка.

   Тестът държи малка „жива база": PATCH и DELETE се прилагат върху данните,
   така че презареждането след клика (loadStockDiff) рисува истинското
   състояние след записа, а не fixture-а отпреди него.

   Мутационна проверка (02.12.2026; чистият код — exit 0, 67/67; всеки мутант
   върнат от копие веднага след пуска, `cmp` = идентичен):
     M1 sdSwapRemainder брои само неприключените размени (status!=='closed')
        → exit 1, 17 ❌ (§2–§4, §6, §7: „разменени 0 · остават 20" и др.).
     M2 sdCloseSwapLineFate: условието `left > 0` → `left > 1`
        → exit 1, 2 ❌ (§7: „остава 1" затваря реда).
     M3 sdCloseSwap: reopenLine не праща warehouse_response:null
        → exit 1, 6 ❌ (§2/§3: тялото на PATCH-а, ходът става на обекта,
        активен ✓ бутон, чипът „Без отговор").
     M4 sdSwapLinkInfo: shortage = цялата липса (dSh.shortage) вместо остатъка
        → exit 1, 3 ❌ (§6: „остават 30", подразбиране 30, мина POST с 21).
     M5 sdSwapCandidates без `if(spent(line)) return []`
        → exit 1, 1 ❌ (§6, несиметричният случай — в първия вариант на теста
        оцеля, затова случаят е добавен).
     След прегледа на останалите файлове (две поправки, същия ден):
     M6 бележката „🔁 …" не се показва при нулиран отговор (само за оглед)
        → exit 1, 1 ❌ (§3: обектът не вижда „остават 120").
     M7 незареден ред → 'gone' без проверка за друга отворена размяна
        → exit 1, 1 ❌ (§3б: излишъкът се затваря).
   Резултат: 7/7 убити.

   Р4 (18.12.2026, сесия razliki-r4): записите на „🏁 Приключи“ / „✖ Развържи“
   минават през razliki-api (swap_close / swap_unlink, една транзакция);
   „живата база“ прилага и техните записи. §3б — съдбата на НЕзаредения ред се
   смята на сървъра от базата (истинският остатък), не „gone“ (решение на Тенчо
   18.12): M7 по-горе е за стария браузърен път. §7 — провал = нищо не е записано.

   Пускане:  node tests/razliki-razmyana-ostatak.test.js .
*/
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, section, report, realClick, btn, btnExact, ticks } = H;

const WH = 'Логистичен склад Търговище';
const clone = x => JSON.parse(JSON.stringify(x));
const settle = async () => { for (let i = 0; i < 6; i++) await ticks(); };

function rep(o) {
  return Object.assign({
    id: 'rep-x', direction: 'interstore', store_name: 'Враца', counterpart: WH,
    document_number: '4600', doc_date: '2026-11-20', submitted_by: 'Управител',
    general_comment: '', photos: [], reviewed: false, created_at: '2026-11-20T09:00:00.000Z'
  }, o);
}
function line(o) {
  return Object.assign({
    id: 'l-x', report_id: 'rep-x', store_name: 'Враца', supplier: null,
    material_code: '102356', material_name: 'ДЮБЕЛ ПЛАСТМАСОВ',
    quantity: 60, quantity_received: 55, quantity_supplier_doc: null,
    order_number: null, confirmed_date: null, comment: null,
    resolution_comment: null, attachments: [], credit_note_issued: false,
    difference_category: 'undelivered', unit: 'бр.', status: 'new', type: null,
    resolved_by: null, resolved_at: null, completed_by: null, completed_at: null,
    store_corrected_at: null, warehouse_response: null, warehouse_comment: null,
    store_response: null, store_response_by: null, store_response_at: null,
    store_response_comment: null, swap_id: null, to_co_at: null, created_at: '2026-11-20T09:00:00.000Z'
  }, o);
}
function swap(o) {
  return Object.assign({
    id: 'sw-1', from_line_id: 'l-ex', to_line_id: 'l-sh', from_store: 'Козлодуй', to_store: 'Враца',
    warehouse: WH, material_code: '102356', material_name: 'ДЮБЕЛ ПЛАСТМАСОВ', qty: 5, status: 'received',
    kind: 'doc', transport_mode: null, sap_doc_num: '4900', note: null, created_by: 'Склад Търговище',
    created_at: '2026-11-21T09:00:00.000Z', sent_by: null, sent_at: '2026-11-21T10:00:00.000Z',
    received_by: null, received_at: '2026-11-22T10:00:00.000Z', closed_by: null, closed_at: null
  }, o);
}

const REP_EX = rep({ id: 'rep-ex', store_name: 'Козлодуй', created_at: '2026-11-21T09:00:00.000Z' });
const REP_SH = rep({ id: 'rep-sh', store_name: 'Враца' });
/* exQ / shQ — [по док., реално] */
function pair(exQ, shQ, exO, shO) {
  return [
    line(Object.assign({ id: 'l-ex', report_id: 'rep-ex', store_name: 'Козлодуй', difference_category: 'excess',
      quantity: exQ[0], quantity_received: exQ[1], created_at: '2026-11-21T09:00:00.000Z' }, exO || {})),
    line(Object.assign({ id: 'l-sh', report_id: 'rep-sh', store_name: 'Враца', difference_category: 'undelivered',
      quantity: shQ[0], quantity_received: shQ[1], swap_id: 'sw-1' }, shO || {}))
  ];
}

const WAREHOUSE = { email: 'sklad.tg@temax.bg', display_name: 'Склад Търговище', role: 'sklad', store_name: WH, assigned_stores: [] };
const VRATSA = { email: 'vratsa@temax.bg', display_name: 'Управител Враца', role: 'manager', store_name: 'Враца', assigned_stores: [] };

/* „Жива база": PATCH ?id=eq.X прилага полетата, DELETE ?id=eq.X трие. */
function env(user, opts) {
  const db = {
    stock_differences: clone(opts.lines), differences_reports: clone(opts.reports || [REP_EX, REP_SH]),
    stock_diff_swaps: clone(opts.swaps || [])
  };
  const h = boot({
    modules: ['transport.js', 'stock-returns.js', 'stock-differences.js'],
    user: user, confirm: opts.confirm === undefined ? true : opts.confirm, fail: opts.fail,
    data: {
      stock_differences: () => db.stock_differences, differences_reports: () => db.differences_reports,
      stock_diff_swaps: () => db.stock_diff_swaps,
      stock_returns: [], transport_orders: [], users: [],
      stores: [{ name: 'Враца' }, { name: 'Козлодуй' }, { name: 'Сливен' }], contacts: []
    }
  });
  h.db = db;
  const orig = h.w.fetch;
  /* Р4 (18.12.2026): записите вече минават през razliki-api — емулацията в
     harness-а ги вписва в calls.patch / calls.del с адрес …?<кол>=eq.X&via=razliki-api.
     След всеки успешен POST към функцията новите записи се прилагат към „базата“
     по същото правило (id=eq. / swap_id=eq.), иначе презареждането би рисувало
     fixture-а отпреди записа. */
  let seenP = 0, seenD = 0;
  const apply = function (method, url, body) {
    const m = /\/rest\/v1\/([a-z_]+)\?(id|swap_id)=eq\.([^&]+)/.exec(String(url));
    if (!m || !db[m[1]]) return;
    const key = m[2], val = decodeURIComponent(m[3]);
    if (method === 'PATCH') db[m[1]].forEach(function (row) { if (String(row[key]) === val) Object.assign(row, body); });
    if (method === 'DELETE') db[m[1]] = db[m[1]].filter(function (row) { return String(row[key]) !== val; });
  };
  h.w.fetch = function (url, init) {
    const method = ((init && init.method) || 'GET').toUpperCase();
    return orig(url, init).then(function (r) {
      if (!r.ok) return r;
      if (/\/functions\/v1\/razliki-api/.test(String(url))) {
        h.calls.patch.slice(seenP).forEach(function (p) { if (p.via === 'razliki-api') apply('PATCH', p.url, p.body); });
        h.calls.del.slice(seenD).forEach(function (u) { if (/via=razliki-api/.test(String(u))) apply('DELETE', u); });
        seenP = h.calls.patch.length; seenD = h.calls.del.length;
        return r;
      }
      if (method === 'PATCH') apply('PATCH', url, JSON.parse(init.body));
      if (method === 'DELETE') apply('DELETE', url);
      return r;
    });
  };
  /* opts.loaded — кои редове вижда браузърът (по подразбиране всички от „базата“). */
  h.w.sdData = clone(opts.loaded || db.stock_differences);
  h.w.diffReports = clone(db.differences_reports);
  h.w.sdSwaps = clone(db.stock_diff_swaps);
  h.w.transportOrders = [];
  h.w.sdFilter = 'pending'; h.w.sdTypeFilter = 'all';
  h.w.sdStoreFilter = ''; h.w.sdSearch = ''; h.w.sdDirTab = 'interstore';
  h.w.invalidateStoreCaches(); h.w.invalidateSuppliersCache();
  return h;
}
const card = (h, repId) => h.doc.getElementById('diff-rep-' + repId);
const rowIn = (h, repId, name) => {
  const c = card(h, repId);
  if (!c) return null;
  return Array.prototype.find.call(c.querySelectorAll('tr'), tr => tr.textContent.indexOf(name || 'ДЮБЕЛ') >= 0) || null;
};
const toasts = h => h.calls.toast.map(t => String(t.msg || t));
const rowDb = (h, id) => h.db.stock_differences.find(x => x.id === id);
/* Адресът без опашката &via=razliki-api (Р4) — регексите отдолу са закотвени с $. */
const patchesOf = (h, re) => h.calls.patch.filter(p => re.test(String(p.url).replace(/&via=razliki-api$/, '')));
async function closeVia(h, repId) {
  h.w.renderStockDiff();
  const r = rowIn(h, repId);
  const b = r && btn(r, '🏁 Приключи размяната');
  if (!b) return false;
  realClick(h.w, b);
  await settle();
  return true;
}

(async () => {
  section('1. Пълна размяна: покрива и двата реда → и двата received, бланките се затварят');
  {
    /* Излишък 80−60 = 20, липса 60−40 = 20, размяна 20. Без съседни редове. */
    const h = env(WAREHOUSE, { lines: pair([60, 80], [60, 40]), swaps: [swap({ qty: 20 })] });
    ok('бутонът е натиснат', await closeVia(h, 'rep-sh'));
    ok('потвърждението: „И двата реда стават приключени."', /И двата реда стават приключени\./.test(h.calls.confirm[0] || ''), h.calls.confirm[0]);
    ok('размяната → closed', h.db.stock_diff_swaps[0].status === 'closed');
    ok('излишъкът → received', rowDb(h, 'l-ex').status === 'received', rowDb(h, 'l-ex').status);
    ok('липсата → received', rowDb(h, 'l-sh').status === 'received');
    ok('нито един ред не е нулиран (warehouse_response не е пратен)', h.calls.patch.every(p => !('warehouse_response' in p.body)));
    ok('и двете бланки → reviewed:true', ['rep-ex', 'rep-sh'].every(id => patchesOf(h, new RegExp('differences_reports\\?id=eq\\.' + id)).some(p => p.body.reviewed === true)),
      JSON.stringify(h.calls.patch.map(p => p.url)));
    ok('toast без „остават"', toasts(h).indexOf('🏁 Размяната е приключена') >= 0, JSON.stringify(toasts(h)));
  }

  section('2. Частична: излишък 20, липса 5, размяна 5 → липсата received, излишъкът new „остават 15"');
  {
    const lines = pair([60, 80], [60, 55], { warehouse_response: 'return', warehouse_comment: 'връщаме' });
    const h = env(WAREHOUSE, { lines: lines, swaps: [swap({ qty: 5 })] });
    ok('бутонът е натиснат', await closeVia(h, 'rep-sh'));
    const cf = h.calls.confirm[0] || '';
    ok('потвърждението казва за Козлодуй: „остава отворен — остават 15 бр."', cf.indexOf('Редът на Козлодуй остава отворен — остават 15 бр.') >= 0, cf);
    ok('и че редът на Враца се приключва', cf.indexOf('Редът на Враца става приключен.') >= 0, cf);
    ok('липсата → received', rowDb(h, 'l-sh').status === 'received');
    ok('излишъкът остава new', rowDb(h, 'l-ex').status === 'new', rowDb(h, 'l-ex').status);
    const pEx = patchesOf(h, /stock_differences\?id=eq\.l-ex$/)[0];
    ok('PATCH на излишъка: warehouse_response:null, без status', !!pEx && pEx.body.warehouse_response === null && !('status' in pEx.body), pEx && JSON.stringify(pEx.body));
    ok('коментарът пази стария и дописва „покрива 5 от 20, остават 15"',
      /^връщаме\n🔁 \d\d\.\d\d: размяната покрива 5 от 20, остават 15 · предишен отговор: /.test(rowDb(h, 'l-ex').warehouse_comment || ''), rowDb(h, 'l-ex').warehouse_comment);
    ok('бланката на Враца (покрита) → reviewed', patchesOf(h, /differences_reports\?id=eq\.rep-sh/).some(p => p.body.reviewed === true));
    ok('бланката на Козлодуй (отворен ред) НЕ се затваря', !patchesOf(h, /differences_reports\?id=eq\.rep-ex/).length);
    ok('toast казва остатъка', toasts(h).some(t => t === '🏁 Размяната е приключена · остават 15 при Козлодуй'), JSON.stringify(toasts(h)));
    /* След презареждането от „живата база". */
    h.w.renderStockDiff();
    const r = rowIn(h, 'rep-ex');
    const left = r && r.querySelector('.sd-swap-left');
    ok('редът на Козлодуй показва „🔗 разменени 5 · остават 15"', !!left && left.textContent === '🔗 разменени 5 · остават 15', left && left.textContent);
    const turn = r && r.querySelector('.sd-turn');
    ok('Ход: склада — да отговори за остатъка (15 бр.)', !!turn && turn.dataset.who === 'warehouse' && /да отговори за остатъка \(15 бр\.\)/.test(turn.textContent), turn && turn.textContent);
    ok('складът има отново бутоните си, нито един не е активен (✓)', !!btn(r, 'ZSTR') &&
      !Array.prototype.some.call(r.querySelectorAll('button'), b => /^✓/.test(b.textContent.trim())), r && r.textContent);
    ok('коментарът „🔁 … остават 15" е на екрана при склада', !!r && r.textContent.indexOf('размяната покрива 5 от 20, остават 15') >= 0);
    const l = h.w.sdData.find(x => x.id === 'l-ex');
    ok('чип „📝 Без отговор" го брои', h.w.sdWhChipKind(l, h.w.diffReports.find(x => x.id === 'rep-ex')) === 'noanswer');
  }

  section('2в. Частична върху излишък „📄 Изписано към склада“ (razliki-vrashtane-kam-sklad, 02.12.2026)');
  {
    /* Обектът е изписал целия излишък към склада по документ 4900777; размяната
       покрива 5 от 20 → отговорът на обекта и номерът падат, номерът остава в
       бележката. Иначе нов „↩️ Върнете…“ заварва стария документ. */
    const lines = pair([60, 80], [60, 55], { warehouse_response: 'send_back', store_response: 'sent_back', store_response_by: 'Козлодуй',
      store_response_at: '2026-11-25T09:00:00.000Z', store_response_comment: 'изписано', return_order_number: '4900777' });
    const h = env(WAREHOUSE, { lines: lines, swaps: [swap({ qty: 5 })] });
    ok('бутонът е натиснат', await closeVia(h, 'rep-sh'));
    const pEx = patchesOf(h, /stock_differences\?id=eq\.l-ex$/)[0];
    const b = pEx ? pEx.body : {};
    ok('PATCH: warehouse_response, store_response* и return_order_number → null',
      b.warehouse_response === null && b.store_response === null && b.store_response_by === null && b.store_response_at === null &&
      b.store_response_comment === null && b.return_order_number === null, JSON.stringify(b));
    ok('бележката пази документа', /обектът беше изписал към склада · документ № 4900777/.test(rowDb(h, 'l-ex').warehouse_comment || ''), rowDb(h, 'l-ex').warehouse_comment);
    ok('излишъкът остава new', rowDb(h, 'l-ex').status === 'new');
  }
  {
    /* Контрола: без sent_back store_response не се праща (поведението отпреди). */
    const lines = pair([60, 80], [60, 55], { warehouse_response: 'return', store_response: 'sap_done' });
    const h = env(WAREHOUSE, { lines: lines, swaps: [swap({ qty: 5 })] });
    await closeVia(h, 'rep-sh');
    const pEx = patchesOf(h, /stock_differences\?id=eq\.l-ex$/)[0];
    ok('return + sap_done: store_response не се праща', !!pEx && !('store_response' in pEx.body) && !('return_order_number' in pEx.body), pEx && JSON.stringify(pEx.body));
  }

  section('3. Обратното: липса 130, излишък 10 → излишъкът received, липсата new „остават 120"');
  {
    /* Като Карлово 85641: 130 по док., реално празно, „Ще изпрати" отпреди. */
    const lines = pair([110, 120], [130, null], null, { store_name: 'Враца', warehouse_response: 'will_send', warehouse_comment: 'на следващ камион' });
    const h = env(WAREHOUSE, { lines: lines, swaps: [swap({ qty: 10 })] });
    ok('бутонът е натиснат', await closeVia(h, 'rep-sh'));
    const cf = h.calls.confirm[0] || '';
    ok('потвърждението: „Редът на Враца остава отворен — остават 120 бр."', cf.indexOf('Редът на Враца остава отворен — остават 120 бр.') >= 0, cf);
    ok('излишъкът → received', rowDb(h, 'l-ex').status === 'received');
    ok('липсата остава new', rowDb(h, 'l-sh').status === 'new');
    ok('отговорът „Ще изпрати" е нулиран', rowDb(h, 'l-sh').warehouse_response === null);
    ok('коментар: „на следващ камион" + „покрива 10 от 130, остават 120 · предишен отговор"',
      /^на следващ камион\n🔁 \d\d\.\d\d: размяната покрива 10 от 130, остават 120 · предишен отговор: \S/.test(rowDb(h, 'l-sh').warehouse_comment || ''), rowDb(h, 'l-sh').warehouse_comment);
    ok('бланката на Враца НЕ се затваря', !patchesOf(h, /differences_reports\?id=eq\.rep-sh/).length);
    /* Обектът също вижда остатъка и кой е на ход. */
    const s = env(VRATSA, { lines: h.db.stock_differences, swaps: h.db.stock_diff_swaps });
    s.w.renderStockDiff();
    const r = rowIn(s, 'rep-sh');
    ok('обектът вижда „остават 120"', !!r && /🔗 разменени 10 · остават 120/.test(r.textContent), r && r.textContent);
    ok('и хода на склада', !!r && /Ход: склада — да отговори за остатъка \(120 бр\.\)/.test(r.textContent));
    ok('и бележката „🔁 … остават 120" (отговорът е нулиран, коментарът — не)', !!r && r.textContent.indexOf('размяната покрива 10 от 130, остават 120') >= 0);
  }

  section('3б. Незареден ред с излишък, който захранва и друга отворена размяна → не се затваря');
  {
    /* Складът вижда липсата, но не и бланката на излишъка (няма я в sdData);
       в базата я има (FK) — от Р4 сървърът чете оттам. */
    const lines = pair([60, 100], [60, 55]);
    const other = swap({ id: 'sw-2', to_line_id: 'l-z', to_store: 'Сливен', qty: 10, status: 'linked' });
    const h = env(WAREHOUSE, { lines: lines, loaded: lines.slice(1), reports: [REP_EX, REP_SH], swaps: [swap({ qty: 5 }), other] });
    h.w.diffReports = clone([REP_SH]);
    ok('бутонът е натиснат', await closeVia(h, 'rep-sh'));
    /* До Р4: „wait“ (браузърът не виждаше остатъка) → нула PATCH. От Р4
       сървърът го вижда: 100−60 = 40, разменени 5 + 10 → остават 25 → 'open'
       (същото като при зареден ред) — НЕ received. */
    const pe = patchesOf(h, /id=eq\.l-ex$/);
    ok('незареденият излишък с остатък и друга отворена размяна → НЕ е received', !pe.some(p => p.body.status === 'received'), JSON.stringify(pe));
    ok('… остатъкът е истинският: „покрива 15 от 40, остават 25"', pe.length === 1 && /размяната покрива 15 от 40, остават 25/.test(pe[0].body.warehouse_comment || ''), JSON.stringify(pe));
    ok('липсата → received', patchesOf(h, /id=eq\.l-sh$/).some(p => p.body.status === 'received'));
  }
  {
    /* Същото без друга отворена. До Р4 браузърът не виждаше излишъка и го
       затваряше („gone“ — received без проверка на остатъка). От Р4 (решение на
       Тенчо 18.12) сървърът смята истинския остатък: 100−60 = 40, разменени 5 →
       остават 35 → редът остава отворен, отговорът на склада пада. */
    const lines = pair([60, 100], [60, 55], { warehouse_response: 'return' });
    const h = env(WAREHOUSE, { lines: lines, loaded: lines.slice(1), reports: [REP_EX, REP_SH], swaps: [swap({ qty: 5 })] });
    h.w.diffReports = clone([REP_SH]);
    ok('бутонът е натиснат', await closeVia(h, 'rep-sh'));
    const pe = patchesOf(h, /id=eq\.l-ex$/);
    ok('незареден излишък с остатък → НЕ е received (истинският остатък, не „gone“)', pe.length === 1 && pe[0].body.status === undefined, JSON.stringify(pe));
    ok('незареденият излишък: отговорът пада, бележката „остават 35"', pe.length === 1 && pe[0].body.warehouse_response === null &&
      /размяната покрива 5 от 40, остават 35/.test(pe[0].body.warehouse_comment || ''), JSON.stringify(pe));
    ok('тостът казва остатъка при Козлодуй', toasts(h).some(t => /остават 35 при Козлодуй/.test(t)), JSON.stringify(toasts(h)));
    ok('липсата → received', patchesOf(h, /id=eq\.l-sh$/).some(p => p.body.status === 'received'));
  }
  {
    /* Незареден излишък, изцяло покрит (80−60 = 20, размяна 20) → received. */
    const lines = pair([60, 80], [60, 40]);
    const h = env(WAREHOUSE, { lines: lines, loaded: lines.slice(1), reports: [REP_EX, REP_SH], swaps: [swap({ qty: 20 })] });
    h.w.diffReports = clone([REP_SH]);
    ok('бутонът е натиснат', await closeVia(h, 'rep-sh'));
    ok('незареден излишък, покрит изцяло → received', patchesOf(h, /id=eq\.l-ex$/).some(p => p.body.status === 'received'));
  }

  section('4. Две размени от един излишък — сумата');
  {
    /* Излишък 20: приключена 8 към Сливен + тази 12 → покрит → received. */
    const other = line({ id: 'l-a', report_id: 'rep-a', store_name: 'Сливен', status: 'received', quantity: 8, quantity_received: 0 });
    const repA = rep({ id: 'rep-a', store_name: 'Сливен', reviewed: true });
    const sw0 = swap({ id: 'sw-0', to_line_id: 'l-a', to_store: 'Сливен', qty: 8, status: 'closed', closed_at: '2026-11-23T10:00:00.000Z' });
    const h = env(WAREHOUSE, { lines: pair([60, 80], [60, 48]).concat([other]), reports: [REP_EX, REP_SH, repA], swaps: [sw0, swap({ qty: 12 })] });
    ok('бутонът е натиснат', await closeVia(h, 'rep-sh'));
    ok('8 + 12 = 20 → излишъкът received', rowDb(h, 'l-ex').status === 'received', rowDb(h, 'l-ex').status);
    ok('„И двата реда стават приключени."', /И двата реда/.test(h.calls.confirm[0] || ''), h.calls.confirm[0]);
  }
  {
    /* Приключена 8 + тази 10 = 18 от 20 → остават 2. */
    const other = line({ id: 'l-a', report_id: 'rep-a', store_name: 'Сливен', status: 'received', quantity: 8, quantity_received: 0 });
    const repA = rep({ id: 'rep-a', store_name: 'Сливен', reviewed: true });
    const sw0 = swap({ id: 'sw-0', to_line_id: 'l-a', to_store: 'Сливен', qty: 8, status: 'closed' });
    const h = env(WAREHOUSE, { lines: pair([60, 80], [60, 50]).concat([other]), reports: [REP_EX, REP_SH, repA], swaps: [sw0, swap({ qty: 10 })] });
    ok('бутонът е натиснат', await closeVia(h, 'rep-sh'));
    ok('8 + 10 = 18 → излишъкът остава new', rowDb(h, 'l-ex').status === 'new');
    ok('„остават 2 бр."', /Редът на Козлодуй остава отворен — остават 2 бр\./.test(h.calls.confirm[0] || ''), h.calls.confirm[0]);
    h.w.renderStockDiff();
    const left = rowIn(h, 'rep-ex').querySelector('.sd-swap-left');
    ok('„🔗 разменени 18 · остават 2"', !!left && left.textContent === '🔗 разменени 18 · остават 2', left && left.textContent);
  }

  section('5. Отменена (развързана) размяна не се брои');
  {
    /* Излишък 20, свързана 5 → „остават 15"; ✖ Развържи → размяната се трие
       и след презареждането остатъкът е пак цялата разлика, без надпис. */
    const h = env(WAREHOUSE, { lines: pair([60, 80], [60, 55]), swaps: [swap({ qty: 5, status: 'linked' })] });
    h.w.renderStockDiff();
    const before = rowIn(h, 'rep-ex').querySelector('.sd-swap-left');
    ok('преди: „остават 15"', !!before && before.dataset.left === '15', before && before.textContent);
    realClick(h.w, btn(rowIn(h, 'rep-sh'), '✖ Развържи'));
    await settle();
    ok('размяната е изтрита', h.db.stock_diff_swaps.length === 0 && h.w.sdSwaps.length === 0, JSON.stringify(h.w.sdSwaps));
    h.w.renderStockDiff();
    const ex = h.w.sdData.find(x => x.id === 'l-ex');
    const rem = h.w.sdSwapRemainder(ex);
    ok('след: разменени 0, остатък = цялата разлика 20', rem.swapped === 0 && rem.left === 20, JSON.stringify(rem));
    ok('без надпис „остават"', !rowIn(h, 'rep-ex').querySelector('.sd-swap-left'));
    realClick(h.w, btn(rowIn(h, 'rep-sh'), 'Свържи'));
    const nums = h.doc.getElementById('sdswap-nums');
    ok('модалът: налично 20', !!nums && nums.textContent.indexOf('Налично за размяна: 20') >= 0, nums && nums.textContent);
  }

  section('6. Модалът „🔗 Свържи" и сигналът ползват остатъка');
  {
    /* Излишък 40 (приключена 5 към Сливен → остават 35), липса 30 (приключена
       10 от Шумен → остават 20). Нова двойка l-ex → l-sh. */
    const shL = line({ id: 'l-a', report_id: 'rep-a', store_name: 'Сливен', status: 'received', quantity: 5, quantity_received: 0 });
    const exL = line({ id: 'l-b', report_id: 'rep-b', store_name: 'Шумен', difference_category: 'excess', status: 'received', quantity: 10, quantity_received: 20 });
    const reps = [REP_EX, REP_SH, rep({ id: 'rep-a', store_name: 'Сливен', reviewed: true }), rep({ id: 'rep-b', store_name: 'Шумен', reviewed: true })];
    const sws = [
      swap({ id: 'sw-a', from_line_id: 'l-ex', to_line_id: 'l-a', to_store: 'Сливен', qty: 5, status: 'closed' }),
      swap({ id: 'sw-b', from_line_id: 'l-b', to_line_id: 'l-sh', from_store: 'Шумен', qty: 10, status: 'closed' })
    ];
    const h = env(WAREHOUSE, { lines: pair([60, 100], [30, null], null, { swap_id: 'sw-b' }).concat([shL, exL]), reports: reps, swaps: sws });
    h.w.renderStockDiff();
    const sig = rowIn(h, 'rep-ex').querySelector('.sd-swap[data-swap="opposite"]');
    ok('сигналът при излишъка показва остатъка на липсата: „остават 20 бр."', !!sig && /Враца \(.*остават 20 бр\./.test(sig.textContent), sig && sig.textContent);
    const sig2 = rowIn(h, 'rep-sh').querySelector('.sd-swap[data-swap="opposite"]');
    ok('сигналът при липсата показва остатъка на излишъка: „остават 35 бр."', !!sig2 && /Козлодуй \(.*остават 35 бр\./.test(sig2.textContent), sig2 && sig2.textContent);
    realClick(h.w, btn(rowIn(h, 'rep-sh'), 'Свържи с Козлодуй'));
    const nums = h.doc.getElementById('sdswap-nums');
    ok('налично = 40 − 5 = 35', !!nums && nums.textContent.indexOf('Налично за размяна: 35') >= 0, nums && nums.textContent);
    ok('липсата: „(разменени 10, остават 20)"', !!nums && nums.textContent.indexOf('Липса: 30 (разменени 10, остават 20)') >= 0, nums && nums.textContent);
    ok('подразбиране = min(35, 20) = 20', h.doc.getElementById('sdswap-qty').value === '20', h.doc.getElementById('sdswap-qty').value);
    h.doc.getElementById('sdswap-qty').value = '21';
    realClick(h.w, btnExact(h.doc.getElementById('sdswap-ov'), '🔗 Свържи'));
    await settle();
    ok('21 > остатъка на липсата 20 → toast, без POST', toasts(h).some(t => /над липсата \(20\)/.test(t)) && !h.calls.post.length, JSON.stringify(toasts(h)));
  }
  {
    /* Изцяло покрит ред (отворена размяна = цялата разлика, маркирана) — без сигнал. */
    const h = env(WAREHOUSE, { lines: pair([60, 80], [60, 40]), swaps: [swap({ qty: 20, status: 'linked' })] });
    h.w.renderStockDiff();
    ok('покрит излишък: нула „⚠️ Възможна размяна"', !rowIn(h, 'rep-ex').querySelector('.sd-swap'), rowIn(h, 'rep-ex').textContent);
    ok('покрита липса: нула „⚠️ Възможна размяна"', !rowIn(h, 'rep-sh').querySelector('.sd-swap'));
    ok('и нула „остават"', !h.doc.querySelector('.sd-swap-left'));
  }
  {
    /* Несиметрично: липсата (20) е изцяло покрита от отворената размяна, а
       излишъкът (40) — не. Покритата липса не дава сигнал, макар че насрещният
       ред още има какво да разменя; излишъкът не я предлага като кандидат. */
    const h = env(WAREHOUSE, { lines: pair([60, 100], [60, 40]), swaps: [swap({ qty: 20, status: 'linked' })] });
    h.w.renderStockDiff();
    ok('покрита липса срещу непокрит излишък: нула сигнал на липсата', !rowIn(h, 'rep-sh').querySelector('.sd-swap'), rowIn(h, 'rep-sh').textContent);
    ok('излишъкът не предлага покритата липса', !rowIn(h, 'rep-ex').querySelector('.sd-swap'));
    const left = rowIn(h, 'rep-ex').querySelector('.sd-swap-left');
    ok('излишъкът: „остават 20" и при отворена размяна', !!left && left.dataset.left === '20', left && left.textContent);
  }

  section('7. Граничен случай: размяна точно колкото остатъка → редът се затваря');
  {
    /* Липса 130: приключена 120 (от Сливен) + тази 10 = 130 → received. */
    const exL = line({ id: 'l-b', report_id: 'rep-b', store_name: 'Сливен', difference_category: 'excess', status: 'received', quantity: 0, quantity_received: 120 });
    const sw0 = swap({ id: 'sw-0', from_line_id: 'l-b', from_store: 'Сливен', qty: 120, status: 'closed' });
    const reps = [REP_EX, REP_SH, rep({ id: 'rep-b', store_name: 'Сливен', reviewed: true })];
    const h = env(WAREHOUSE, { lines: pair([110, 120], [130, null]).concat([exL]), reports: reps, swaps: [sw0, swap({ qty: 10 })] });
    ok('бутонът е натиснат', await closeVia(h, 'rep-sh'));
    ok('120 + 10 = 130 → липсата received', rowDb(h, 'l-sh').status === 'received', rowDb(h, 'l-sh').status);
    ok('без нулиране', !patchesOf(h, /id=eq\.l-sh$/).some(p => 'warehouse_response' in p.body));
  }
  {
    /* Същото, но 119 + 10 = 129 → остава 1 — не се закръгля към „покрит". */
    const exL = line({ id: 'l-b', report_id: 'rep-b', store_name: 'Сливен', difference_category: 'excess', status: 'received', quantity: 0, quantity_received: 119 });
    const sw0 = swap({ id: 'sw-0', from_line_id: 'l-b', from_store: 'Сливен', qty: 119, status: 'closed' });
    const reps = [REP_EX, REP_SH, rep({ id: 'rep-b', store_name: 'Сливен', reviewed: true })];
    const h = env(WAREHOUSE, { lines: pair([110, 120], [130, null]).concat([exL]), reports: reps, swaps: [sw0, swap({ qty: 10 })] });
    ok('бутонът е натиснат', await closeVia(h, 'rep-sh'));
    ok('остава 1 → липсата остава new', rowDb(h, 'l-sh').status === 'new');
    ok('„остават 1 бр."', /Редът на Враца остава отворен — остават 1 бр\./.test(h.calls.confirm[0] || ''), h.calls.confirm[0]);
  }
  {
    /* Отказ в confirm → нула записи. */
    const h = env(WAREHOUSE, { lines: pair([60, 80], [60, 55]), swaps: [swap({ qty: 5 })], confirm: false });
    ok('бутонът е натиснат', await closeVia(h, 'rep-sh'));
    ok('отказ → нула PATCH', h.calls.patch.length === 0, JSON.stringify(h.calls.patch.map(p => p.url)));
  }
  {
    /* Провал на нулирането → червен toast, нищо не е записано. До Р4 —
       „редът на Козлодуй НЕ е върнат към склада“ при вече приключена размяна;
       от Р4 записите са в ЕДНА транзакция (rpc razliki_swap_close) — всичко или нищо. */
    const h = env(WAREHOUSE, { lines: pair([60, 80], [60, 55]), swaps: [swap({ qty: 5 })], fail: { PATCH: /stock_differences\?id=eq\.l-ex(&|$)/ } });
    ok('бутонът е натиснат', await closeVia(h, 'rep-sh'));
    ok('toast „Размяната НЕ е приключена"', toasts(h).some(t => /^Размяната НЕ е приключена/.test(t)), JSON.stringify(toasts(h)));
    ok('нищо не е записано — нито размяната, нито редовете', h.calls.patch.length === 0 && h.db.stock_diff_swaps[0].status === 'received', JSON.stringify(h.calls.patch.map(p => p.url)));
    ok('липсата не е пипана след провала', !patchesOf(h, /id=eq\.l-sh$/).length);
  }

  report();
})();
