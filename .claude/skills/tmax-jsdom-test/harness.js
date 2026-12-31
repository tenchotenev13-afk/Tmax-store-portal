/* ═══════════════════════════════════════════════════════════════════════════
   jsdom harness за Tmax-store-portal.

   Зарежда РЕАЛНИТЕ файлове на портала в jsdom, в реалния ред от index.html,
   и дава помощници за ИСТИНСКИ кликове по inline onclick атрибути.

   Ползване:
     const H = require('./.claude/skills/tmax-jsdom-test/harness');
     const { boot, realClick, btn, ok, section, report } = H;

   Пускане:
     node test-нещо.js            # репото е текущата папка
     node test-нещо.js /път/репо  # или изрично
   ═══════════════════════════════════════════════════════════════════════════ */
'use strict';

const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

/* Реалният ред на <script> таговете в index.html.
   Не се пренарежда — history.js разчита на storno helper-и от kasa.js и т.н. */
const MODULE_ORDER = [
  'shared.js', 'print-blank.js', 'transport.js', 'pallets.js', 'supply.js', 'client-orders.js', 'docs.js',
  'bulletin.js', 'today.js', 'checklist.js', 'kasa.js', 'kasa-docs.js', 'daily-turnover.js',
  'admin.js', 'history.js',
  'contacts.js', 'transit.js', 'calendar.js', 'stock-returns.js',
  'stock-differences.js', 'push.js', 'email.js', 'report.js', 'loading.js', 'transfers.js', 'notifications.js',
  'reference.js', 'handbook.js', 'revaluation.js', 'revisions.js', 'minusi.js', 'picking.js',
  'grafik-engine.js', 'grafik.js', 'online-oborot.js'
];

/* Функции, които showModule() вика; ако модулът им не е зареден, се stub-ват,
   за да не гърми навигацията. */
const LOADERS = [
  'loadTransport', 'loadPallets', 'loadSupply', 'loadClientOrders', 'loadDocs', 'loadBulletin',
  'loadTodayDashboard', 'loadChecklist', 'loadKasa', 'loadKasaDocs', 'loadAdmin', 'loadHistory',
  'loadContacts', 'loadTransit', 'loadCalendar', 'loadStockReturns', 'loadStockDiff',
  'loadPush', 'loadEmail', 'loadReport', 'loadLoadingLists', 'loadTransfers', 'loadNotifications', 'loadReference',
  'loadHandbook', 'loadRevaluation', 'loadRevSchedule', 'loadGrafik', 'loadOnlineOborot'
];

/* ── Броене на резултати ─────────────────────────────────────────────────── */
let pass = 0, fail = 0;
const failures = [];

function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else {
    fail++; failures.push(name);
    console.log('  ❌ ' + name + (extra ? '  →  ' + extra : ''));
  }
  return !!cond;
}

function section(t) { console.log('\n=== ' + t + ' ==='); }

/* Изпълнява fn и се проваля (вместо да убие целия тест), ако хвърли.
   Ползвай за рендери и кликове — един ReferenceError в един модул не бива
   да отнася всички останали проверки.

   Връща true (не хвърли) / false (хвърли) — НЕ стойността на fn.
   Повечето рендер функции в проекта не връщат нищо, така че връщане на
   стойността правеше `if (guard(...) !== undefined)` винаги лъжа и следващите
   проверки се прескачаха мълчаливо. Затова: булево.
   Ако ти трябва стойност — хвани я в променлива вътре в fn:
     let html; guard('рендер', () => { html = buildRow(o); }); */
function guard(name, fn) {
  try {
    fn();
    ok(name, true);
    return true;
  } catch (e) {
    ok(name, false, e && e.message);
    if (e && e.stack) {
      console.log('     ' + e.stack.split('\n').slice(1, 4).map(s => s.trim()).join('\n     '));
    }
    return false;
  }
}

/* Извиква се накрая на теста. Връща exit code през process.exit. */
function report() {
  console.log('\n─────────────────────────────');
  console.log(pass + ' успешни, ' + fail + ' неуспешни');
  if (fail) {
    console.log('\nПаднали проверки:');
    failures.forEach(f => console.log('  · ' + f));
  }
  process.exit(fail ? 1 : 0);
}

/* ── Пътят до репото ─────────────────────────────────────────────────────── */
function repoDir(explicit) {
  const d = explicit || process.argv[2] || process.cwd();
  return d.replace(/[\/\\]*$/, '') + path.sep;
}

/* Име на таблицата от Supabase URL: .../rest/v1/client_orders?select=* */
function tableOf(url) {
  const m = String(url).match(/\/rest\/v1\/([A-Za-z0-9_]+)/) ||
            String(url).match(/\/([A-Za-z0-9_]+)(?:\?|$)/);
  return m ? m[1] : '';
}

/* ═══════════════════════════════════════════════════════════════════════════
   boot(opts) — вдига среда и връща { w, doc, calls, setData, close }

   opts:
     repo      — папка на репото (по подразбиране argv[2] или cwd)
     modules   — кои module файлове да се заредят освен shared.js
                 (подреждат се автоматично по реда от index.html)
     user      — обектът currentUser
     data      — { table: [редове] } или { table: fn(url) } за GET отговорите
     fail      — { GET|POST|PATCH|DELETE: правило } — симулира провалена
                 заявка (res.ok === false). Правилото може да е:
                   true            — всяка заявка с този метод пада (500,
                                     тяло {message:'boom'})
                   /regex/         — падат само URL-ите, които съвпадат
                   fn(url)         — пада, ако върне истина; може да върне
                                     и обект-спецификация (виж долу)
                   { status, body, url } — точен контрол:
                     status  HTTP кодът (по подразбиране 500)
                     body    тялото на отговора; ЛИПСВАЩО, null или ''
                             значи ПРАЗНО тяло — тогава json() ХВЪРЛЯ
                             SyntaxError, точно както прави браузърът
                             (така се симулира 401 без тяло от PostgREST)
                     url     по избор — /regex/ или fn(url), за да падне
                             само част от заявките с този метод
     confirm   — true (по подразбиране) / false / fn(msg)
     html      — 'index' (по подразбиране, реалният index.html) или собствен HTML
     globals   — { име: стойност } зададени СЛЕД зареждането на скриптовете
   ═══════════════════════════════════════════════════════════════════════════ */
function boot(opts) {
  opts = opts || {};
  const DIR = repoDir(opts.repo);

  const html = (!opts.html || opts.html === 'index')
    ? fs.readFileSync(DIR + 'index.html', 'utf8')
    : opts.html;

  /* runScripts: 'outside-only' — НЕ 'dangerously'. При 'dangerously' jsdom би
     се опитал да дърпа истинския OneSignal CDN скрипт от index.html. Файловете
     се зареждат ръчно през w.eval() по-долу, което ги закача на window —
     а именно на window трябва да са, за да ги виждат inline onclick атрибутите. */
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://example.org/' });
  const w = dom.window;

  const calls = {
    get: [], post: [], patch: [], del: [],
    toast: [], confirm: [], alert: [],
    scrollTo: [], scrollIntoView: [],
    notOk: [],       /* заявки, върнали ok:false — за "тихите" грешки */
    adminUsers: [],  /* телата към едж функцията admin-users (записите в users) */
    notifyAdmin: [], /* телата към notify-admin (петте таблици „кой какво получава“) */
    kasaApi: [],     /* телата към kasa-api (касовите таблици — етап 3г, 02.12.2026) */
    onlineOborot: [], /* телата към online-oborot-api (03.12.2026) */
    ordersApi: [],   /* телата към orders-api (Транспорт — четене, 27.12.2026) */
    spravochnici: [], /* телата към spravochnici-api (справочниците, С1 09.12.2026) */
    razliki: [],     /* телата към razliki-api (Разлики, Р1 14.12.2026) */
    storagePut: []   /* PUT към подписан адрес за качване (kasa-docs, етап 3б-2) */
  };

  /* ── Браузърни неща, които jsdom няма ── */
  w.scrollTo = (x, y) => { calls.scrollTo.push([x, y]); w.__y = y; };
  Object.defineProperty(w, 'pageYOffset', { get: () => w.__y || 0, configurable: true });
  w.Element.prototype.scrollIntoView = function (o) {
    calls.scrollIntoView.push({ id: this.id, opt: o });
  };
  w.alert = m => { calls.alert.push(m); };
  w.confirm = m => {
    calls.confirm.push(m);
    if (typeof opts.confirm === 'function') return opts.confirm(m);
    return opts.confirm !== false;
  };
  w.print = () => {};
  if (!w.matchMedia) w.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });

  /* ── fetch stub ── */
  const data = Object.assign({}, opts.data);
  const failSpec = opts.fail || {};

  /* Старата форма (true / regex / fn) значи точно каквото значеше преди:
     500 с тяло {message:'boom'}. Новата обектна форма дава статус и тяло. */
  const LEGACY_FAIL = { status: 500, body: { message: 'boom' }, empty: false };

  function normalizeFail(spec) {
    if (spec === true) return LEGACY_FAIL;
    if (!spec || typeof spec !== 'object') return null;
    const has = Object.prototype.hasOwnProperty.call(spec, 'body') &&
                spec.body !== null && spec.body !== undefined && spec.body !== '';
    return { status: spec.status || 500, body: has ? spec.body : null, empty: !has };
  }

  /* Връща null (заявката минава) или { status, body, empty }. */
  function failureFor(method, url) {
    const rule = failSpec[method];
    if (!rule) return null;
    if (rule === true) return LEGACY_FAIL;
    if (rule instanceof RegExp) return rule.test(url) ? LEGACY_FAIL : null;
    if (typeof rule === 'function') {
      const out = rule(url);
      if (!out) return null;
      return out === true ? LEGACY_FAIL : normalizeFail(out);
    }
    if (typeof rule === 'object') {
      if (rule.url instanceof RegExp && !rule.url.test(url)) return null;
      if (typeof rule.url === 'function' && !rule.url(url)) return null;
      return normalizeFail(rule);
    }
    return null;
  }

  /* Един и същ строеж на отговора за GET и за пишещите методи.
     text() връща реалното тяло, а не празен низ — stub, чийто text() лъже,
     вече веднъж скри разлика между теста и браузъра. */
  let postSeq = 0;
  function mkRes(f, okBody) {
    if (!f) return {
      ok: true, status: 200,
      json: () => Promise.resolve(okBody),
      text: () => Promise.resolve(JSON.stringify(okBody))
    };
    return {
      ok: false, status: f.status,
      json: () => f.empty
        ? Promise.reject(new SyntaxError('Unexpected end of JSON input'))
        : Promise.resolve(f.body),
      text: () => Promise.resolve(f.empty ? '' : JSON.stringify(f.body))
    };
  }

  /* Едж функцията admin-users (етап 3 от затварянето на users): от 29.09.2026
     всички записи в users от admin.js минават оттук, не през /rest/v1/users.
     Телата се пазят в calls.adminUsers ({session, action, id?, fields?}).
     Отговор по подразбиране — като на живата функция при успех: create →
     {ok:true, id:'new-user-1'}, update/delete → {ok:true, count:1}.
     opts.adminUsers(body) → {status, body} го подменя (отказ, 0 реда, грешка
     от базата); върне ли нищо — пак подразбиращият се. */
  function adminUsersReply(body) {
    const custom = typeof opts.adminUsers === 'function' ? opts.adminUsers(body) : null;
    const out = custom || (body && body.action === 'create'
      ? { status: 200, body: { ok: true, id: 'new-user-1' } }
      : { status: 200, body: { ok: true, count: 1 } });
    const st = out.status || 200;
    if (st >= 400) calls.notOk.push({ method: 'POST', url: 'functions/v1/admin-users', status: st });
    return {
      ok: st < 400, status: st,
      json: () => Promise.resolve(out.body),
      text: () => Promise.resolve(JSON.stringify(out.body))
    };
  }

  /* Едж функцията notify-admin (27.11.2026): report_recipients и
     notification_topics / matrix / overrides / schedules вече не се четат и
     пишат през /rest/v1 — anon няма права. Тук тя се ЕМУЛИРА като PostgREST,
     за да виждат тестовете същото, което виждаха досега:
       · list   → calls.get   (URL), отговор от opts.data[table] (масив или fn(url))
       · insert → calls.post  ({url, table, body: fields, via:'notify-admin'})
       · update → calls.patch ({url, table, body: fields, via:'notify-admin'})
       · delete → calls.del   (URL)
     URL-ът е синтетичен — <SB_URL>/rest/v1/<table>?<кол>=eq.<стойност>&…
     (масив → in.(a,b); message_prefix → message=like.<префикс>*) с
     &via=notify-admin накрая; opts.fail по метода (GET/POST/PATCH/DELETE)
     важи за него както за истинския. Суровите тела — в calls.notifyAdmin.
     opts.notifyAdmin(body) → {status, body} подменя отговора изцяло. */
  const NA_METHOD = { list: 'GET', insert: 'POST', update: 'PATCH', delete: 'DELETE' };
  function notifyAdminUrl(b) {
    const parts = [];
    const m = (b && b.match) || {};
    Object.keys(m).forEach(k => {
      const v = m[k];
      parts.push(k + '=' + (Array.isArray(v) ? 'in.(' + v.join(',') + ')' : 'eq.' + encodeURIComponent(String(v))));
    });
    if (b && b.message_prefix) parts.push('message=like.' + encodeURIComponent(b.message_prefix + '*'));
    parts.push('via=notify-admin');
    return (w.SB_URL || '') + '/rest/v1/' + ((b && b.table) || '') + '?' + parts.join('&');
  }
  function notifyAdminReply(b) {
    const reply = (st, body) => ({
      ok: st < 400, status: st,
      json: () => body === null ? Promise.reject(new SyntaxError('Unexpected end of JSON input')) : Promise.resolve(body),
      text: () => Promise.resolve(body === null ? '' : JSON.stringify(body))
    });
    const method = NA_METHOD[b && b.action] || 'POST';
    const url = notifyAdminUrl(b);
    const table = (b && b.table) || '';
    const custom = typeof opts.notifyAdmin === 'function' ? opts.notifyAdmin(b) : null;
    if (custom) {
      const st = custom.status || 200;
      if (st >= 400) calls.notOk.push({ method, url, status: st });
      return reply(st, custom.body === undefined ? null : custom.body);
    }
    const f = failureFor(method, url);
    if (method === 'GET') calls.get.push(url);
    else if (method === 'POST') calls.post.push({ url, table, body: b.fields, via: 'notify-admin' });
    else if (method === 'PATCH') calls.patch.push({ url, table, body: b.fields, via: 'notify-admin' });
    else calls.del.push(url);
    if (f) {
      calls.notOk.push({ method, url, status: f.status });
      return reply(f.status, f.empty ? null : f.body);
    }
    if (method === 'GET') {
      let rows = data[table];
      if (typeof rows === 'function') rows = rows(url);
      rows = rows ? JSON.parse(JSON.stringify(rows)) : [];
      return reply(200, { ok: true, rows: Array.isArray(rows) ? rows : [] });
    }
    if (method === 'POST') return reply(200, { ok: true, rows: [Object.assign({ id: 'na-new-1' }, b.fields || {})] });
    return reply(200, { ok: true, count: 1 });
  }

  /* Едж функцията spravochnici-api (С1, 09.12.2026): записите в
     order_restrictions, bulletin_promotions и петте warranty_* минават оттук.
     Емулира се като някогашния запис, за да виждат тестовете същото:
       · ново (без id) → calls.post, с id → calls.patch, *_delete → calls.del;
         promo_deactivate / promo_extend / restriction_toggle → calls.patch;
       · URL — <SB_URL>/rest/v1/<таблица>?via=spravochnici-api&id=eq.<id>;
       · тяло — полетата (fields / name / active / end_date / rows …);
       · opts.fail по метода важи за URL-а → {ok:false, message} със статуса.
     Суровите тела — в calls.spravochnici. opts.spravochnici(body) →
     {status, body} подменя отговора изцяло. */
  const SPR_TABLE = {
    restriction: 'order_restrictions', promo: 'bulletin_promotions', ref_template: 'warranty_templates',
    ref_entry: 'warranty_entries', ref_locations: 'warranty_service_locations'
  };
  function spravochniciReply(b) {
    const reply = (st, body) => ({
      ok: st < 400, status: st,
      json: () => Promise.resolve(body),
      text: () => Promise.resolve(JSON.stringify(body))
    });
    const custom = typeof opts.spravochnici === 'function' ? opts.spravochnici(b) : null;
    if (custom) {
      const st = custom.status || 200;
      if (st >= 400) calls.notOk.push({ method: 'POST', url: 'functions/v1/spravochnici-api', status: st });
      return reply(st, custom.body === undefined ? { ok: st < 400 } : custom.body);
    }
    const a = String((b && b.action) || '');
    /* Каталогът (С2, 09.12.2026): product_catalog по sap_code — като някогашния
       upsert / DELETE; цените — calls.post с table 'rpc/catalog_set_sale_prices'.
       Отговорите носят числата, които admin.js чете (written / updated). */
    if (/^catalog_/.test(a)) {
      const rows = a === 'catalog_item_save' ? [b.fields || {}] : (b.rows || []);
      if (a === 'catalog_item_delete') {
        const du = (w.SB_URL || '') + '/rest/v1/product_catalog?via=spravochnici-api&sap_code=eq.' + encodeURIComponent(String(b.sap_code));
        const df = failureFor('DELETE', du);
        calls.del.push(du);
        if (df) { calls.notOk.push({ method: 'DELETE', url: du, status: df.status }); return reply(df.status, Object.assign({ ok: false }, df.body || { message: 'boom' })); }
        return reply(200, { ok: true, count: 1 });
      }
      const ctable = a === 'catalog_prices_batch' ? 'rpc/catalog_set_sale_prices' : 'product_catalog';
      const cu = (w.SB_URL || '') + '/rest/v1/' + ctable + '?via=spravochnici-api';
      const cf = failureFor('POST', cu);
      calls.post.push({ url: cu, table: ctable, body: rows, via: 'spravochnici-api', action: a });
      if (cf) { calls.notOk.push({ method: 'POST', url: cu, status: cf.status }); return reply(cf.status, Object.assign({ ok: false }, cf.body || { message: 'boom' })); }
      if (a === 'catalog_prices_batch') return reply(200, { ok: true, updated: rows.length, unknown: [] });
      if (a === 'catalog_upsert_batch') return reply(200, { ok: true, written: rows.length, failed: 0, split: false });
      return reply(200, { ok: true, count: 1 });
    }
    const pre = a.replace(/_(save|toggle|delete|deactivate|extend)$/, '');
    const table = pre === 'ref_name' ? (b.kind === 'brand' ? 'warranty_brands' : 'warranty_subcategories') : (SPR_TABLE[pre] || pre);
    const hasId = b && b.id !== undefined && b.id !== null && b.id !== '';
    const method = /_delete$/.test(a) ? 'DELETE' : (hasId ? 'PATCH' : 'POST');
    const url = (w.SB_URL || '') + '/rest/v1/' + table + '?via=spravochnici-api' + (hasId ? '&id=eq.' + encodeURIComponent(String(b.id)) : '');
    const body = b.fields || (a === 'ref_name_save' ? { name: b.name } :
      a === 'restriction_toggle' ? { active: b.active } : a === 'promo_extend' ? { end_date: b.end_date } :
      a === 'promo_deactivate' ? { active: false } : a === 'ref_locations_save' ? { brand_id: b.brand_id, rows: b.rows } : null);
    const f = failureFor(method, url);
    if (method === 'DELETE') calls.del.push(url);
    else (method === 'POST' ? calls.post : calls.patch).push({ url, table, body, via: 'spravochnici-api', action: a });
    if (f) {
      calls.notOk.push({ method, url, status: f.status });
      return reply(f.status, Object.assign({ ok: false }, f.body || { message: 'boom' }));
    }
    return reply(200, { ok: true });
  }

  /* Едж функцията razliki-api (Р1, 14.12.2026): D1, D2, D3, D18–D21 на
     stock-differences.js. Емулира се като някогашните записи, за да виждат
     тестовете същото, а телата се СМЯТАТ с истинския
     supabase/functions/razliki-api/rules.js (каквото би записал сървърът):
       · report_submit → calls.post ×2: differences_reports (бланката) и
         stock_differences (масив редове с report_id) — URL …?via=razliki-api;
         отказ по правилата (rzSubmitCheck) → 403 без запис; opts.fail.POST
         по който и да е от двата URL → цялото пада (една транзакция);
       · line_save → calls.post (нов) / calls.patch (…?id=eq.<id>&via=…),
         тяло = rzLineSave(…).patch; line_correct → calls.patch (rzLineCorrect);
       · line_attachments_set / report_photos_set → calls.patch с
         {attachments} / {photos} — новият масив.
     Редът / бланката за правилата — от opts.data (масив или fn(url)), иначе
     от w.sdData / w.diffReports; подателите — w.sdStoreSubmitters.names.
     Суровите тела — calls.razliki; opts.razliki(body) → {status, body}
     подменя отговора изцяло.
     Р2 (16.12.2026, razliki-r2) — D4–D11, D23, D24 на обекта, също по
     rules.js (отказ → 403 / 409 без запис, както handler.ts):
       · line_store_response / line_sent_back / line_mark_taken /
         line_wh_response / line_stock_fixed / line_to_co → calls.patch
         (…stock_differences?id=eq.<id>&via=razliki-api);
       · line_late_receive / line_confirm → calls.patch на реда и, ако с него
         всички редове на бланката (w.sdData) са 'received', calls.patch на
         бланката (…differences_reports?id=eq.<rid>&via=…) — opts.fail.PATCH по
         който и да е от двата URL → нищо (една транзакция, rpc);
       · line_delete_own → calls.del (…stock_differences?id=eq.<id>&via=…);
       · report_delete_own → свежото четене като calls.get (…?via=razliki-api,
         данните — от opts.data, т.е. „базата“; opts.fail.GET важи), после
         calls.del на редовете и на бланката; opts.fail.DELETE по който и да е
         от двата → нищо. Отговорът носи files — адресите за Storage.
     Часовникът на обекта: w.today(), w.sdFmtDayMonth, обяд = new Date(d+'T12:00:00'). */
  let RZ = null;
  function rzRules() {
    if (RZ) return RZ;
    const f = DIR + 'supabase/functions/razliki-api/rules.js';
    const raw = fs.readFileSync(f, 'utf8');
    const src = raw.replace(/^export\s*\{[\s\S]*?\};?\s*$/m, '');
    const names = (raw.match(/^export\s*\{([\s\S]*?)\}/m)[1]).split(',').map(x => x.trim()).filter(Boolean);
    const sb = {};
    require('vm').runInNewContext(src + '\nthis.R={' + names.map(n => n + ':' + n).join(',') + '};', sb);
    RZ = sb.R; return RZ;
  }
  function rzRowsOf(table) {
    let rows = data[table];
    if (typeof rows === 'function') rows = rows((w.SB_URL || '') + '/rest/v1/' + table + '?via=razliki-api');
    return Array.isArray(rows) ? rows : [];
  }
  /* Р3а: каквото line_save / line_correct са „записали“ — следващото действие
     (line_return_add от submitSD) го чете от „базата“, както истинският сървър. */
  const rzSaved = {};
  function rzFind(table, glob, id) {
    if (table === 'stock_differences' && rzSaved[String(id)]) return JSON.parse(JSON.stringify(rzSaved[String(id)]));
    /* Първо заредените в браузъра (тестовете често ги сменят след boot), после opts.data. */
    const r = (Array.isArray(w[glob]) ? w[glob].find(x => String(x.id) === String(id)) : null) ||
      rzRowsOf(table).find(x => String(x.id) === String(id));
    return r ? JSON.parse(JSON.stringify(r)) : null;
  }
  /* Р3б2: „бланката е приключена“ по посоката (= razliki_report_close_if_done). */
  function rzReportDone(rp, rest) {
    const d = rp.direction || 'supplier';
    return (d === 'interstore' || d === 'between_stores') ? rest.every(x => x.status === 'received') : rest.every(x => !!x.type);
  }
  function razlikiReply(b) {
    const reply = (st, body) => ({ ok: st < 400, status: st, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
    const custom = typeof opts.razliki === 'function' ? opts.razliki(b) : null;
    if (custom) {
      const st = custom.status || 200;
      if (st >= 400) calls.notOk.push({ method: 'POST', url: 'functions/v1/razliki-api', status: st });
      return reply(st, custom.body === undefined ? { ok: st < 400 } : custom.body);
    }
    const SB = w.SB_URL || '';
    const u = w.currentUser;
    const a = String((b && b.action) || '');
    const deny = (st, msg) => { calls.notOk.push({ method: 'POST', url: 'functions/v1/razliki-api', status: st }); return reply(st, { ok: false, reason: st === 403 ? 'forbidden' : 'bad_request', message: msg }); };
    const failed = (method, url, f) => { calls.notOk.push({ method, url, status: f.status }); return reply(f.status, Object.assign({ ok: false }, f.body || { message: 'boom' })); };
    const nowIso = new Date().toISOString();
    if (a === 'report_submit') {
      const r = b.report || {};
      const chk = rzRules().rzSubmitCheck(u, String(r.store_name || '').trim(), String(r.direction || ''));
      if (chk) return deny(chk.status, chk.msg);
      const rows = rzRules().rzReportRows(u, r, b.lines || []);
      const ru = SB + '/rest/v1/differences_reports?via=razliki-api', lu = SB + '/rest/v1/stock_differences?via=razliki-api';
      const f = failureFor('POST', ru) || failureFor('POST', lu);
      if (f) return failed('POST', ru, f);
      const report = Object.assign({ id: 'differences_reports-new-' + (++postSeq), created_at: nowIso }, rows.report);
      calls.post.push({ url: ru, table: 'differences_reports', body: rows.report, via: 'razliki-api', action: a });
      calls.post.push({ url: lu, table: 'stock_differences', body: rows.lines.map(l => Object.assign({ report_id: report.id }, l)), via: 'razliki-api', action: a });
      return reply(200, { ok: true, report, lines: rows.lines.length });
    }
    const id = b && b.id !== undefined && b.id !== null && b.id !== '' ? String(b.id) : null;
    if (a === 'line_save' || a === 'line_correct' || a === 'line_attachments_set') {
      const orig = id ? rzFind('stock_differences', 'sdData', id) : null;
      const rep = orig && orig.report_id ? rzFind('differences_reports', 'diffReports', orig.report_id) : null;
      let patch;
      if (a === 'line_save') {
        const linked = !!orig && orig.type === 'return' && rzRowsOf('stock_returns').some(x => String(x.diff_line_id) === id);
        const out = rzRules().rzLineSave(u, orig, rep, b.fields || {}, { nowIso, returnLinked: linked });
        if (out.error) return deny(out.error.status, out.error.msg);
        patch = out.patch;
      } else if (a === 'line_correct') {
        if (!orig) return deny(404, 'Записът вече го няма — списъкът е опреснен');
        const names = w.sdStoreSubmitters && w.sdStoreSubmitters.names;
        const out = rzRules().rzLineCorrect(u, orig, rep, names, b.fields || {}, { nowIso });
        if (out.error) return deny(out.error.status, out.error.msg);
        patch = out.patch;
      } else {
        let atts = orig && orig.attachments;
        if (typeof atts === 'string') { try { atts = JSON.parse(atts); } catch (e) { atts = []; } }
        atts = Array.isArray(atts) ? atts : [];
        patch = { attachments: b.op === 'add' ? atts.concat([b.file]) : atts.filter(x => !(x && x.url === b.url)) };
      }
      const url = SB + '/rest/v1/stock_differences?' + (id ? 'id=eq.' + encodeURIComponent(id) + '&' : '') + 'via=razliki-api';
      const method = id ? 'PATCH' : 'POST';
      const f = failureFor(method, url);
      const newId = id ? null : 'stock_differences-new-' + (++postSeq);
      (id ? calls.patch : calls.post).push({ url, table: 'stock_differences', body: patch, via: 'razliki-api', action: a, rowId: id || newId });
      if (f) return failed(method, url, f);
      if (a === 'line_attachments_set') return reply(200, { ok: true, attachments: patch.attachments });
      const saved = Object.assign({}, orig || {}, patch, { id: id || newId });
      rzSaved[String(id || newId)] = saved;
      return reply(200, { ok: true, row: saved });
    }
    /* ── Р2 ── */
    const R2 = ['line_store_response', 'line_sent_back', 'line_late_receive', 'line_confirm', 'line_mark_taken',
      'line_wh_response', 'line_stock_fixed', 'line_to_co', 'line_delete_own'];
    if (R2.indexOf(a) >= 0) {
      const R = rzRules();
      const line = id ? rzFind('stock_differences', 'sdData', id) : null;
      if (!line) return deny(404, 'Редът не е намерен — списъкът е опреснен');
      const rp = line.report_id ? rzFind('differences_reports', 'diffReports', line.report_id) : null;
      const swaps = (Array.isArray(w.sdSwaps) ? w.sdSwaps : []).filter(x => String(x.from_line_id) === id || String(x.to_line_id) === id);
      const refuse = owner => deny(owner ? 409 : 403, owner ? 'Редът вече е променен — списъкът е опреснен' : 'Нямаш права за това действие');
      const ctx = { nowIso, today: typeof w.today === 'function' ? w.today() : nowIso.slice(0, 10),
        doneIso: d => { const t = new Date(d + 'T12:00:00'); return isNaN(t.getTime()) ? '' : t.toISOString(); },
        fmtDM: v => (typeof w.sdFmtDayMonth === 'function' ? w.sdFmtDayMonth(v) : '') };
      const lu = SB + '/rest/v1/stock_differences?id=eq.' + encodeURIComponent(id) + '&via=razliki-api';
      let patch = null, receive = false;
      const side = () => R.rzIsInterstoreStoreSide(u, line, rp), myWh = () => R.rzIsMyWarehouse(u, rp);
      const take = out => { if (out.error) return deny(out.error.status, out.error.msg); patch = out.patch; return null; };
      let r = null;
      if (a === 'line_store_response') {
        if (['sap_done', 'no_stock'].indexOf(b.value) < 0) return deny(400, 'Невалиден отговор.');
        if (!R.rzCanStoreResponse(u, line, rp, swaps)) return refuse(side());
        r = take(R.rzStoreResponsePatch(u, line, rp, b.value, b.comment, b.zstr, ctx));
      } else if (a === 'line_sent_back') {
        if (!R.rzCanSentBack(u, line, rp, swaps)) return refuse(side());
        r = take(R.rzSentBackPatch(u, b.number, b.comment, ctx));
      } else if (a === 'line_late_receive') {
        if (!R.rzLateReceiveAllowed(u, line, rp, swaps)) return refuse(side());
        r = take(R.rzLateReceivePatch(u, rp, { date: b.date, doc: b.doc, note: b.note }, ctx)); receive = true;
      } else if (a === 'line_confirm') {
        if (R.rzConfirmAs(u, line, rp, swaps).indexOf(b.as) < 0) return refuse(b.as === 'warehouse' ? myWh() : side());
        r = take(R.rzConfirmPatch(u, b.as, ctx)); receive = true;
      } else if (a === 'line_mark_taken') {
        const linked = line.type === 'return' && ((w.sdReturnLinked && !!w.sdReturnLinked[id]) || rzRowsOf('stock_returns').some(x => String(x.diff_line_id) === id));
        if (!R.rzCanMarkTaken(u, line, rp, linked)) { const mine = R.rzAssigned(u); return refuse(R.rzCanEditSD(u, line, rp) && (!mine || mine.indexOf(line.store_name) >= 0)); }
        patch = { status: 'taken', completed_by: R.rzActor(u), completed_at: nowIso };
      } else if (a === 'line_wh_response') {
        if (R.rzWhResponseValues(u, line, rp, swaps).indexOf(b.value) < 0) return refuse(myWh());
        r = take(R.rzWhResponsePatch(u, line, rp, swaps, b.value, b.comment, ctx));
      } else if (a === 'line_stock_fixed') {
        if (!R.rzStockFixedAllowed(u, line, rp, swaps)) return refuse(myWh());
        r = take(R.rzStockFixedPatch(u, line, b.comment, ctx));
      } else if (a === 'line_to_co') {
        if (!R.rzCanToCO(u, line, rp, swaps)) return refuse(myWh());
        r = take(R.rzToCOPatch(u, b.comment, ctx));
      } else if (a === 'line_delete_own') {
        const names = w.sdStoreSubmitters && w.sdStoreSubmitters.names;
        if (!R.rzStoreDeleteLineOwner(u, line, rp, names)) return deny(403, 'Нямаш права за това действие');
        const sib = (Array.isArray(w.sdData) ? w.sdData : []).filter(x => String(x.report_id) === String(line.report_id)).length;
        if (sib <= 1) return deny(409, 'Това е последният ред на бланката — за да махнете бланката, обадете се на офиса');
        if (!R.rzCanStoreDeleteLine(u, line, rp, names, swaps, sib)) return deny(409, 'Този ред вече не може да се изтрие — списъкът е опреснен');
        /* Р3б2: rpc razliki_line_delete_own — редът и затварянето в една транзакция. */
        const rest = (Array.isArray(w.sdData) ? w.sdData : []).filter(x => String(x.report_id) === String(line.report_id) && String(x.id) !== id);
        const closes = !!rp && rp.reviewed !== true && rest.length > 0 && rzReportDone(rp, rest);
        const f = failureFor('DELETE', lu) || (closes ? failureFor('PATCH', SB + '/rest/v1/differences_reports?id=eq.' + encodeURIComponent(line.report_id) + '&via=razliki-api') : null);
        if (f) return failed('DELETE', lu, f);
        calls.del.push(lu);
        if (closes) calls.patch.push({ url: SB + '/rest/v1/differences_reports?id=eq.' + encodeURIComponent(line.report_id) + '&via=razliki-api', table: 'differences_reports',
          body: Object.assign({ reviewed: true }, rp.direction !== 'interstore' && rp.direction !== 'wrong_receipt' && rp.direction !== 'between_stores' && !rp.email_sent_at ? { email_pending: true } : {}), via: 'razliki-api', action: a });
        return reply(200, { ok: true, deleted: 1, report_closed: closes });
      }
      if (r) return r;
      const row = Object.assign({}, line, patch);
      if (receive) {
        const sibs = (Array.isArray(w.sdData) ? w.sdData : []).filter(x => String(x.report_id) === String(line.report_id));
        const closes = !!line.report_id && sibs.length > 0 && sibs.every(x => String(x.id) === id || x.status === 'received');
        const ru = SB + '/rest/v1/differences_reports?id=eq.' + encodeURIComponent(line.report_id) + '&via=razliki-api';
        const f = failureFor('PATCH', lu) || (closes ? failureFor('PATCH', ru) : null);
        if (f) return failed('PATCH', lu, f);
        calls.patch.push({ url: lu, table: 'stock_differences', body: patch, via: 'razliki-api', action: a, rowId: id });
        if (closes) {
          const rb = { reviewed: true };
          if (rp && rp.direction !== 'interstore' && rp.direction !== 'wrong_receipt' && !rp.email_sent_at) rb.email_pending = true;
          calls.patch.push({ url: ru, table: 'differences_reports', body: rb, via: 'razliki-api', action: a });
        }
        return reply(200, { ok: true, row, report_closed: closes });
      }
      const f = failureFor('PATCH', lu);
      calls.patch.push({ url: lu, table: 'stock_differences', body: patch, via: 'razliki-api', action: a, rowId: id });
      if (f) return failed('PATCH', lu, f);
      return reply(200, { ok: true, row });
    }
    if (a === 'report_delete_own') {
      const R = rzRules();
      let gf = null;
      const read = (table, q, glob, keep) => {
        const url = SB + '/rest/v1/' + table + '?' + q + '&via=razliki-api';
        calls.get.push(url);
        const f = failureFor('GET', url);
        if (f) { calls.notOk.push({ method: 'GET', url, status: f.status }); if (!gf) gf = f; return []; }
        let rows = data[table];
        if (typeof rows === 'function') rows = rows(url);
        if (!Array.isArray(rows)) rows = Array.isArray(w[glob]) ? w[glob] : [];
        return JSON.parse(JSON.stringify(rows)).filter(keep);
      };
      const rr = read('differences_reports', 'id=eq.' + encodeURIComponent(id), 'diffReports', x => String(x.id) === id)[0] || null;
      const lines = read('stock_differences', 'report_id=eq.' + encodeURIComponent(id), 'sdData', x => String(x.report_id) === id);
      const ids = lines.map(x => String(x.id));
      const swaps = ids.length ? read('stock_diff_swaps', 'or=(from_line_id.in.(' + ids.join(',') + '),to_line_id.in.(' + ids.join(',') + '))', 'sdSwaps',
        x => ids.indexOf(String(x.from_line_id)) >= 0 || ids.indexOf(String(x.to_line_id)) >= 0) : [];
      const notes = read('storno_notes', 'select=id,report_id&report_id=eq.' + encodeURIComponent(id), 'sdNotes', x => String(x.report_id) === id);
      if (gf) return failed('POST', 'functions/v1/razliki-api', { status: 500, body: { message: 'Вътрешна грешка.' } });
      if (!rr) return deny(404, 'Бланката вече я няма — списъкът е опреснен');
      const names = w.sdStoreSubmitters && w.sdStoreSubmitters.names;
      if (!R.rzStoreReportOwner(u, rr, names)) return deny(403, 'Нямаш права за това действие');
      if (!R.rzStoreReportDeletable(u, rr, lines, swaps, notes, false, w.Date.now(), names)) return deny(409, 'Някой вече е действал по бланката — не може да се изтрие');
      const lu = SB + '/rest/v1/stock_differences?report_id=eq.' + encodeURIComponent(id) + '&via=razliki-api';
      const ru = SB + '/rest/v1/differences_reports?id=eq.' + encodeURIComponent(id) + '&via=razliki-api';
      const f = failureFor('DELETE', lu) || failureFor('DELETE', ru);
      if (f) return failed('DELETE', lu, f);
      calls.del.push(lu); calls.del.push(ru);
      return reply(200, { ok: true, lines: lines.length, files: R.rzReportFileUrls(rr, lines) });
    }
    if (a === 'report_photos_set') {
      const rep = id ? rzFind('differences_reports', 'diffReports', id) : null;
      const ph = rep && Array.isArray(rep.photos) ? rep.photos : [];
      const patch = { photos: b.op === 'add' ? ph.concat([b.file]) : ph.filter(x => !(x && x.url === b.url)) };
      const url = SB + '/rest/v1/differences_reports?id=eq.' + encodeURIComponent(id) + '&via=razliki-api';
      const f = failureFor('PATCH', url);
      calls.patch.push({ url, table: 'differences_reports', body: patch, via: 'razliki-api', action: a });
      if (f) return failed('PATCH', url, f);
      return reply(200, { ok: true, photos: patch.photos });
    }
    /* ── Р3а (17.12.2026, razliki-r3) — офисът, по rules.js като handler.ts ──
       · route_close → calls.patch на реда и (последен отворен ред по w.sdData)
         на бланката; групите / регионалният — от w.sdMe (sdLoadMe), както
         браузърът; opts.fail.PATCH по който и да е от двата → нищо (rpc);
       · line_resolve → calls.patch на реда (тяло = rzResolvePatch), при
         „Връщане“ без запис в opts.data.stock_returns → calls.post
         (…stock_returns?via=razliki-api, тяло = rzReturnRow), при друг тип и
         чакащи връщания → calls.del (…stock_returns?diff_line_id=eq.<id>&…),
         всички редове с тип → calls.patch на бланката; изпълнено връщане при
         смяна от „Връщане“ → 409; opts.fail по който и да е URL → нищо;
       · line_return_add → calls.post на stock_returns (или нищо, ако има);
       · line_credit_note / report_email_skip / report_email_mark → calls.patch. */
    const R3A = ['route_close', 'line_resolve', 'line_return_add', 'line_credit_note', 'report_email_skip', 'report_email_mark'];
    if (R3A.indexOf(a) >= 0) {
      const R = rzRules();
      const me = w.sdMe || {};
      const uu = Object.assign({}, u, {
        notify_groups: Array.isArray(me.groups) ? me.groups : (u && u.notify_groups),
        is_regional: me.is_regional === true,
        assigned_stores: Array.isArray(me.stores) && me.stores.length ? me.stores : (u && u.assigned_stores)
      });
      const forbid = m => deny(403, m || 'Нямаш права за това действие');
      const conflict = m => { calls.notOk.push({ method: 'POST', url: 'functions/v1/razliki-api', status: 409 }); return reply(409, { ok: false, reason: 'conflict', message: m }); };
      if (a === 'report_email_skip' || a === 'report_email_mark') {
        const rep = id ? rzFind('differences_reports', 'diffReports', id) : null;
        if (!rep) return deny(404, 'Бланката вече я няма — списъкът е опреснен');
        let patch;
        if (a === 'report_email_skip') {
          if (!R.rzCanSkipDiffEmail(uu, rep)) return R.rzCanSendDiffEmail(uu) ? conflict('Бланката вече не чака имейл — списъкът е опреснен') : forbid();
          patch = { email_pending: false, email_skipped_at: nowIso };
        } else {
          if (!R.rzCanMarkDiffEmail(uu, rep)) return forbid();
          patch = { email_sent_at: nowIso, email_pending: false, email_skipped_at: null };
        }
        const ru = SB + '/rest/v1/differences_reports?id=eq.' + encodeURIComponent(id) + '&via=razliki-api';
        const f = failureFor('PATCH', ru);
        if (f) return failed('PATCH', ru, f);
        calls.patch.push({ url: ru, table: 'differences_reports', body: patch, via: 'razliki-api', action: a });
        return reply(200, { ok: true, report: Object.assign({}, rep, patch) });
      }
      const line = id ? rzFind('stock_differences', 'sdData', id) : null;
      if (!line) return deny(404, 'Редът не е намерен — списъкът е опреснен');
      const rp = line.report_id ? rzFind('differences_reports', 'diffReports', line.report_id) : null;
      const swaps = (Array.isArray(w.sdSwaps) ? w.sdSwaps : []).filter(x => String(x.from_line_id) === id || String(x.to_line_id) === id);
      const lu = SB + '/rest/v1/stock_differences?id=eq.' + encodeURIComponent(id) + '&via=razliki-api';
      const ru = line.report_id ? SB + '/rest/v1/differences_reports?id=eq.' + encodeURIComponent(line.report_id) + '&via=razliki-api' : null;
      const sru = SB + '/rest/v1/stock_returns?via=razliki-api';
      const srdu = SB + '/rest/v1/stock_returns?diff_line_id=eq.' + encodeURIComponent(id) + '&source=eq.diff&status=not.in.(taken,completed)&via=razliki-api';
      const sibs = () => (Array.isArray(w.sdData) ? w.sdData : []).filter(x => String(x.report_id) === String(line.report_id));
      const reviewedPatch = () => { const rb = { reviewed: true }; if (rp && rp.direction !== 'interstore' && rp.direction !== 'wrong_receipt' && rp.direction !== 'between_stores' && !rp.email_sent_at) rb.email_pending = true; return rb; };
      const srRows = () => rzRowsOf('stock_returns').filter(x => String(x.diff_line_id) === id);
      const ctx = { nowIso, today: typeof w.today === 'function' ? w.today() : nowIso.slice(0, 10) };
      if (a === 'line_credit_note') {
        if (typeof b.value !== 'boolean') return deny(400, 'Невалидна стойност (value).');
        if (!R.rzCanCreditNote(uu, line, rp)) return forbid(line.type === 'missing' && !R.rzCanReviewDiff(uu) ? 'Липсите се изписват от Контролинга' : null);
        const patch = { credit_note_issued: b.value };
        const f = failureFor('PATCH', lu);
        if (f) return failed('PATCH', lu, f);
        calls.patch.push({ url: lu, table: 'stock_differences', body: patch, via: 'razliki-api', action: a, rowId: id });
        return reply(200, { ok: true, row: Object.assign({}, line, patch) });
      }
      if (a === 'line_return_add') {
        if (!R.rzCanAddReturn(uu, line, rp)) {
          if (line.type !== 'return' && R.rzCanAddReturn(uu, Object.assign({}, line, { type: 'return' }), rp)) return conflict('Редът вече е променен — списъкът е опреснен');
          return forbid();
        }
        if (srRows().length) return reply(200, { ok: true, created: false });
        const f = failureFor('POST', sru);
        if (f) return failed('POST', sru, f);
        calls.post.push({ url: sru, table: 'stock_returns', body: R.rzReturnRow(uu, line, rp, ctx), via: 'razliki-api', action: a });
        return reply(200, { ok: true, created: true });
      }
      if (a === 'route_close') {
        if (!R.rzCanCloseInterstore(uu, line, rp, swaps)) {
          if (line.status === 'received' && rp && rp.direction === 'interstore') return conflict('Редът вече е променен — списъкът е опреснен');
          return forbid();
        }
        const out = R.rzRouteClosePatch(uu, b.comment, { nowIso });
        if (out.error) return deny(out.error.status, out.error.msg);
        const s = sibs();
        const closes = !!line.report_id && s.length > 0 && s.every(x => String(x.id) === id || x.status === 'received');
        const f = failureFor('PATCH', lu) || (closes ? failureFor('PATCH', ru) : null);
        if (f) return failed('PATCH', lu, f);
        calls.patch.push({ url: lu, table: 'stock_differences', body: out.patch, via: 'razliki-api', action: a, rowId: id });
        if (closes) calls.patch.push({ url: ru, table: 'differences_reports', body: reviewedPatch(), via: 'razliki-api', action: a });
        return reply(200, { ok: true, row: Object.assign({}, line, out.patch), report_closed: closes });
      }
      /* line_resolve */
      const type = String(b.type || '');
      if (!R.rzCanResolve(uu, line, rp)) return forbid();
      if (R.rzResolveTypes(rp).indexOf(type) < 0) return forbid('Това решение не е за тази посока.');
      const out = R.rzResolvePatch(uu, line, type, { nowIso });
      if (out.error) return deny(out.error.status, out.error.msg);
      const rows = srRows();
      if (type !== 'return' && line.type === 'return' && rows.some(x => x.source === 'diff' && (x.status === 'taken' || x.status === 'completed'))) {
        return conflict('Връщането вече е изпълнено — решението не може да се смени');
      }
      const after = Object.assign({}, line, out.patch);
      const create = type === 'return' && !rows.length;
      const drop = type !== 'return' && rows.some(x => x.source === 'diff' && x.status !== 'taken' && x.status !== 'completed');
      const s = sibs();
      const closes = !!line.report_id && s.length > 0 && s.every(x => String(x.id) === id || !!x.type);
      const f = failureFor('PATCH', lu) || (create ? failureFor('POST', sru) : null) || (drop ? failureFor('DELETE', srdu) : null) || (closes ? failureFor('PATCH', ru) : null);
      if (f) return failed('PATCH', lu, f);
      calls.patch.push({ url: lu, table: 'stock_differences', body: out.patch, via: 'razliki-api', action: a, rowId: id });
      if (create) calls.post.push({ url: sru, table: 'stock_returns', body: R.rzReturnRow(uu, after, rp, ctx), via: 'razliki-api', action: a });
      if (drop) calls.del.push(srdu);
      if (closes) calls.patch.push({ url: ru, table: 'differences_reports', body: reviewedPatch(), via: 'razliki-api', action: a });
      return reply(200, { ok: true, row: after, report_closed: closes, return_created: create, returns_dropped: drop ? 1 : 0 });
    }
    /* ── Р3б (18.12.2026, razliki-r3b) — D15, D22, D24-admin, по rules.js като handler.ts ──
       Редовете / бланките — от w.sdData / w.diffReports (после opts.data);
       размените — w.sdSwaps и swap_id; „За връщане“ — opts.data.stock_returns.
       Всичко или нищо: opts.fail по който и да е URL от действието → нищо.
       · report_move → calls.patch на всеки ред ({difference_category,
         order_number}) и на бланката ({direction}); 409 при ред с тип / връщане;
       · line_delete → (чакащо връщане) calls.del …stock_returns?diff_line_id=…,
         calls.del на реда; 409 при размяна / взето връщане; files = адресите от
         attachments, които не стоят в други заредени редове / бланки;
       · report_delete → (свързани съобщения в w.sdNotes) calls.patch
         …storno_notes?report_id=eq.<id> (status 'open', report_id null),
         (чакащи връщания) calls.del, calls.del на
         редовете и на бланката; files — като горе. */
    const R3B = ['report_move', 'line_delete', 'report_delete'];
    if (R3B.indexOf(a) >= 0) {
      const R = rzRules();
      const conflict = m => { calls.notOk.push({ method: 'POST', url: 'functions/v1/razliki-api', status: 409 }); return reply(409, { ok: false, reason: 'conflict', message: m }); };
      const allLines = () => { const s = Array.isArray(w.sdData) && w.sdData.length ? w.sdData : rzRowsOf('stock_differences'); return JSON.parse(JSON.stringify(s)); };
      const allReps = () => { const s = Array.isArray(w.diffReports) && w.diffReports.length ? w.diffReports : rzRowsOf('differences_reports'); return JSON.parse(JSON.stringify(s)); };
      const swapsAll = Array.isArray(w.sdSwaps) ? w.sdSwaps : rzRowsOf('stock_diff_swaps');
      const srAll = rzRowsOf('stock_returns');
      const inSwap = l => !!l.swap_id || swapsAll.some(x => String(x.from_line_id) === String(l.id) || String(x.to_line_id) === String(l.id));
      const srOf = ids => srAll.filter(x => ids.indexOf(String(x.diff_line_id)) >= 0);
      const srDone = x => x.status === 'taken' || x.status === 'completed' || x.source !== 'diff';
      const arrOf = v => Array.isArray(v) ? v : [];
      const unused = (urls, goneLines, goneRep) => urls.filter(u2 => !allReps().some(r => (!goneRep || String(r.id) !== String(goneRep)) && arrOf(r.photos).some(p => p && p.url === u2)) &&
        !allLines().some(l => goneLines.indexOf(String(l.id)) < 0 && arrOf(l.attachments).some(p => p && p.url === u2)));
      if (a === 'report_move') {
        if (!R.rzCanReviewDiff(u)) return deny(403, 'Посоката на бланка се сменя само от Контролинга/admin');
        const rep = id ? rzFind('differences_reports', 'diffReports', id) : null;
        if (!rep) return deny(404, 'Бланката вече я няма — списъкът е опреснен');
        const target = R.rzMoveTarget(rep);
        if (!target) return deny(403, 'Посоката на тази бланка не се сменя');
        const lines = allLines().filter(l => String(l.report_id) === id);
        if (!R.rzCanMoveReport(u, rep, lines)) return conflict(R.RZ_MOVE_TYPED_MSG);
        const pk = b.picks || {};
        if (Object.keys(pk).length !== lines.length || lines.some(l => !(String(l.id) in pk))) return conflict('Посоката или редовете на бланката вече са сменени — списъкът е опреснен');
        const miss = []; lines.forEach((l, i) => { if (!R.rzMoveCatOk(target, pk[String(l.id)])) miss.push(i + 1); });
        if (miss.length) return deny(400, (miss.length === 1 ? 'Ред ' : 'Редове ') + miss.join(', ') + ': избери категория');
        const order = String(b.order || '').trim();
        if (!R.rzOrderNumValid(order)) return deny(400, R.RZ_MOVE_ORDER_MSG);
        if (srOf(lines.map(l => String(l.id))).length) return conflict(R.RZ_MOVE_RETURN_MSG);
        const ru = SB + '/rest/v1/differences_reports?id=eq.' + encodeURIComponent(id) + '&via=razliki-api';
        const lus = lines.map(l => SB + '/rest/v1/stock_differences?id=eq.' + encodeURIComponent(l.id) + '&via=razliki-api');
        const f = lus.map(x => failureFor('PATCH', x)).find(Boolean) || failureFor('PATCH', ru);
        if (f) return failed('PATCH', ru, f);
        lines.forEach((l, i) => calls.patch.push({ url: lus[i], table: 'stock_differences', body: { difference_category: pk[String(l.id)], order_number: order }, via: 'razliki-api', action: a, rowId: String(l.id) }));
        calls.patch.push({ url: ru, table: 'differences_reports', body: { direction: target }, via: 'razliki-api', action: a });
        return reply(200, { ok: true, report: Object.assign({}, rep, { direction: target }),
          lines: lines.map(l => Object.assign({}, l, { difference_category: pk[String(l.id)], order_number: order })) });
      }
      if (a === 'line_delete') {
        if (!R.rzCanReviewDiff(u)) return deny(403, 'Нямаш права за това действие');
        const line = id ? rzFind('stock_differences', 'sdData', id) : null;
        if (!line) return deny(404, 'Нямаше какво да се изтрие — списъкът е опреснен');
        if (inSwap(line)) return conflict('Редът участва в размяна — първо махни размяната');
        const sr = srOf([id]);
        if (sr.some(srDone)) return conflict('Връщането по реда вече е взето — редът не може да се изтрие');
        const lu = SB + '/rest/v1/stock_differences?id=eq.' + encodeURIComponent(id) + '&via=razliki-api';
        const srdu = SB + '/rest/v1/stock_returns?diff_line_id=eq.' + encodeURIComponent(id) + '&source=eq.diff&status=not.in.(taken,completed)&via=razliki-api';
        const f = failureFor('DELETE', lu) || (sr.length ? failureFor('DELETE', srdu) : null);
        if (f) return failed('DELETE', lu, f);
        if (sr.length) calls.del.push(srdu);
        calls.del.push(lu);
        /* Р3б2: затварянето на бланката — останалите (заредени) редове са всички 'received'. */
        const rp22 = line.report_id ? rzFind('differences_reports', 'diffReports', line.report_id) : null;
        const rest22 = allLines().filter(x => String(x.report_id) === String(line.report_id) && String(x.id) !== id);
        const closes22 = !!rp22 && rp22.reviewed !== true && rest22.length > 0 && rzReportDone(rp22, rest22);
        if (closes22) calls.patch.push({ url: SB + '/rest/v1/differences_reports?id=eq.' + encodeURIComponent(line.report_id) + '&via=razliki-api', table: 'differences_reports',
          body: Object.assign({ reviewed: true }, rp22.direction !== 'interstore' && rp22.direction !== 'wrong_receipt' && rp22.direction !== 'between_stores' && !rp22.email_sent_at ? { email_pending: true } : {}), via: 'razliki-api', action: a });
        const urls = []; arrOf(line.attachments).forEach(x => { if (x && x.url && urls.indexOf(x.url) < 0) urls.push(x.url); });
        return reply(200, { ok: true, deleted: 1, files: unused(urls, [id], null), returns_dropped: sr.length, report_closed: closes22 });
      }
      /* report_delete */
      if (!R.rzCanDeleteReport(u)) return deny(403, '⛔ Само администратор може да трие цяла бланка');
      const rep = id ? rzFind('differences_reports', 'diffReports', id) : null;
      if (!rep) return deny(404, 'Бланката вече я няма — списъкът е опреснен');
      const lines = allLines().filter(l => String(l.report_id) === id);
      const ids = lines.map(l => String(l.id));
      if (lines.some(inSwap)) return conflict('Бланката има ред в размяна — първо махни размяната');
      const sr = srOf(ids);
      if (sr.some(srDone)) return conflict('Бланката има взето връщане — не може да се изтрие');
      const nu = SB + '/rest/v1/storno_notes?report_id=eq.' + encodeURIComponent(id) + '&via=razliki-api';
      const srdu = SB + '/rest/v1/stock_returns?diff_line_id=in.(' + ids.join(',') + ')&source=eq.diff&status=not.in.(taken,completed)&via=razliki-api';
      const lu = SB + '/rest/v1/stock_differences?report_id=eq.' + encodeURIComponent(id) + '&via=razliki-api';
      const ru = SB + '/rest/v1/differences_reports?id=eq.' + encodeURIComponent(id) + '&via=razliki-api';
      const notes = (Array.isArray(w.sdNotes) ? w.sdNotes : rzRowsOf('storno_notes')).filter(n => String(n.report_id) === id);
      const f = failureFor('PATCH', nu) || (sr.length ? failureFor('DELETE', srdu) : null) || failureFor('DELETE', lu) || failureFor('DELETE', ru);
      if (f) return failed('DELETE', ru, f);
      if (notes.length) calls.patch.push({ url: nu, table: 'storno_notes', body: { status: 'open', report_id: null }, via: 'razliki-api', action: a });
      if (sr.length) calls.del.push(srdu);
      calls.del.push(lu); calls.del.push(ru);
      return reply(200, { ok: true, lines: lines.length, files: unused(R.rzReportFileUrls(rep, lines), ids, id), returns_dropped: sr.length, notes_reopened: notes.length });
    }
    /* ── Р4 (18.12.2026, razliki-r4) — размените D25–D29, по rules.js като handler.ts ──
       Редовете / бланките — от w.sdData / w.diffReports (после opts.data);
       размените — w.sdSwaps (после opts.data.stock_diff_swaps). Записите се
       виждат като някогашните заявки, с …&via=razliki-api в адреса:
       · swap_link → calls.post …stock_diff_swaps?via=… (тялото — rzSwapLinkRow),
         calls.patch …stock_differences?id=eq.<липсата>&via=… ({swap_id}); при
         повторния опит — само patch-ът на реда; отговорът — {swap, line, retry};
       · swap_unlink → calls.patch …stock_differences?swap_id=eq.<id>&via=…
         ({swap_id:null}), calls.del …stock_diff_swaps?id=eq.<id>&via=…;
       · swap_sent / swap_receive → calls.patch …stock_diff_swaps?id=eq.<id>&via=…;
       · swap_close → calls.patch на размяната ({status:'closed', closed_by,
         closed_at}), на всеки ред с patch (rzCloseSwapLinePatch) и на бланка,
         чиито редове стават всички 'received' (razliki_report_close_if_done).
       Всичко или нищо: opts.fail по който и да е адрес от действието → нищо. */
    const R4 = ['swap_link', 'swap_unlink', 'swap_sent', 'swap_receive', 'swap_close'];
    if (R4.indexOf(a) >= 0) {
      const R = rzRules();
      const conflict = m => { calls.notOk.push({ method: 'POST', url: 'functions/v1/razliki-api', status: 409 }); return reply(409, { ok: false, reason: 'conflict', message: m }); };
      const allLines = () => { const s = Array.isArray(w.sdData) && w.sdData.length ? w.sdData : rzRowsOf('stock_differences'); return JSON.parse(JSON.stringify(s)); };
      const swapsAll = JSON.parse(JSON.stringify(Array.isArray(w.sdSwaps) && w.sdSwaps.length ? w.sdSwaps : rzRowsOf('stock_diff_swaps')));
      const swapOf = sid => swapsAll.find(x => String(x.id) === String(sid)) || null;
      const STATE = 'Размяната вече е променена — списъкът е опреснен', GONE = 'Размяната вече я няма — списъкът е опреснен';
      const NO = 'Нямаш права за това действие';
      const swu = sid => SB + '/rest/v1/stock_diff_swaps?id=eq.' + encodeURIComponent(sid) + '&via=razliki-api';
      const lnu = lid => SB + '/rest/v1/stock_differences?id=eq.' + encodeURIComponent(lid) + '&via=razliki-api';
      const today4 = typeof w.today === 'function' ? w.today() : nowIso.slice(0, 10);
      const noon4 = d => { const t = new Date(d + 'T12:00:00'); return isNaN(t.getTime()) ? '' : t.toISOString(); };
      const fmt4 = v => typeof w.sdFmtDayMonth === 'function' ? w.sdFmtDayMonth(v) : '';
      if (a === 'swap_link') {
        const sh = id ? rzFind('stock_differences', 'sdData', id) : null;
        const ex = b.from ? rzFind('stock_differences', 'sdData', b.from) : null;
        if (!sh || !ex) return deny(404, 'Редът не е намерен — списъкът е опреснен');
        const repEx = ex.report_id ? rzFind('differences_reports', 'diffReports', ex.report_id) : null;
        const repSh = sh.report_id ? rzFind('differences_reports', 'diffReports', sh.report_id) : null;
        const chk = R.rzSwapLinkCheck(u, ex, sh, repEx, repSh, swapsAll);
        if (chk) return chk.status === 409 ? conflict(chk.msg) : deny(chk.status, chk.msg);
        const lu = lnu(sh.id), su = SB + '/rest/v1/stock_diff_swaps?via=razliki-api';
        if (R.rzSwapLinkState(ex, sh, swapsAll) === 'retry') {
          const pair = R.rzSwapLinkPair(ex, sh, swapsAll);
          const f = failureFor('PATCH', lu);
          if (f) return failed('PATCH', lu, f);
          calls.patch.push({ url: lu, table: 'stock_differences', body: { swap_id: pair.id }, via: 'razliki-api', action: a, rowId: String(sh.id) });
          return reply(200, { ok: true, swap: pair, line: Object.assign({}, sh, { swap_id: pair.id }), retry: true });
        }
        const out = R.rzSwapLinkRow(u, ex, sh, swapsAll, { qty: b.qty, kind: b.kind == null ? 'doc' : b.kind, note: b.note });
        if (out.error) return deny(out.error.status, out.error.msg);
        const f = failureFor('POST', su) || failureFor('PATCH', lu);
        if (f) return failed('POST', su, f);
        const made = Object.assign({ id: 'stock_diff_swaps-new-' + (++postSeq), created_at: nowIso }, out.row);
        calls.post.push({ url: su, table: 'stock_diff_swaps', body: out.row, via: 'razliki-api', action: a });
        calls.patch.push({ url: lu, table: 'stock_differences', body: { swap_id: made.id }, via: 'razliki-api', action: a, rowId: String(sh.id) });
        return reply(200, { ok: true, swap: made, line: Object.assign({}, sh, { swap_id: made.id }), retry: false });
      }
      const s = id ? swapOf(id) : null;
      if (!s) return deny(404, GONE);
      if (a === 'swap_unlink') {
        if (!R.rzIsSwapWarehouse(u, s)) return deny(403, NO);
        if (s.status !== 'linked') return conflict(STATE);
        const lu = SB + '/rest/v1/stock_differences?swap_id=eq.' + encodeURIComponent(s.id) + '&via=razliki-api';
        const f = failureFor('PATCH', lu) || failureFor('DELETE', swu(s.id));
        if (f) return failed('DELETE', swu(s.id), f);
        calls.patch.push({ url: lu, table: 'stock_differences', body: { swap_id: null }, via: 'razliki-api', action: a });
        calls.del.push(swu(s.id));
        return reply(200, { ok: true, swap: s });
      }
      if (a === 'swap_sent' || a === 'swap_receive') {
        const side = a === 'swap_sent' ? 'from' : 'to', need = a === 'swap_sent' ? 'linked' : 'sent';
        if (!R.rzIsSwapStoreSide(u, s, side)) return deny(403, NO);
        if (s.status !== need) return conflict(STATE);
        let patch;
        if (a === 'swap_sent') {
          const out = R.rzSwapSentPatch(u, s, { sap: b.sap, mode: b.mode, date: b.date, note: b.note }, { nowIso, today: today4, noonIso: noon4 });
          if (out.error) return deny(out.error.status, out.error.msg);
          patch = out.patch;
        } else patch = R.rzSwapReceivePatch(u, { nowIso });
        const f = failureFor('PATCH', swu(s.id));
        if (f) return failed('PATCH', swu(s.id), f);
        calls.patch.push({ url: swu(s.id), table: 'stock_diff_swaps', body: patch, via: 'razliki-api', action: a });
        return reply(200, { ok: true, swap: Object.assign({}, s, patch) });
      }
      /* swap_close */
      if (!R.rzIsSwapWarehouse(u, s)) return deny(403, NO);
      if (s.status !== 'received') return conflict(STATE);
      const fromL = rzFind('stock_differences', 'sdData', s.from_line_id), toL = rzFind('stock_differences', 'sdData', s.to_line_id);
      if (!fromL || !toL) return conflict(STATE);
      const by = R.rzActor(u);
      const plan = [[fromL, R.rzCloseSwapLineFate(s, fromL, s.from_line_id, swapsAll)], [toL, R.rzCloseSwapLineFate(s, toL, s.to_line_id, swapsAll)]]
        .map(x => ({ l: x[0], f: x[1], patch: R.rzCloseSwapLinePatch(u, x[0], x[0].report_id ? rzFind('differences_reports', 'diffReports', x[0].report_id) : null, x[1], nowIso, fmt4) }));
      const after = allLines().map(l => { const p = plan.find(x => String(x.l.id) === String(l.id)); return p && p.patch ? Object.assign({}, l, p.patch) : l; });
      const repIds = plan.map(x => x.l.report_id).filter((x, i, arr) => x && arr.indexOf(x) === i);
      const closing = repIds.map(rid => rzFind('differences_reports', 'diffReports', rid)).filter(rp => {
        const rest = after.filter(l => String(l.report_id) === String(rp && rp.id));
        return rp && rp.reviewed !== true && rest.length > 0 && rzReportDone(rp, rest);
      });
      const rpu = rid => SB + '/rest/v1/differences_reports?id=eq.' + encodeURIComponent(rid) + '&via=razliki-api';
      const f = failureFor('PATCH', swu(s.id)) || plan.map(x => x.patch ? failureFor('PATCH', lnu(x.l.id)) : null).find(Boolean) ||
        closing.map(rp => failureFor('PATCH', rpu(rp.id))).find(Boolean);
      if (f) return failed('PATCH', swu(s.id), f);
      const sp = { status: 'closed', closed_by: by, closed_at: nowIso };
      calls.patch.push({ url: swu(s.id), table: 'stock_diff_swaps', body: sp, via: 'razliki-api', action: a });
      plan.forEach(x => { if (x.patch) calls.patch.push({ url: lnu(x.l.id), table: 'stock_differences', body: x.patch, via: 'razliki-api', action: a, rowId: String(x.l.id) }); });
      closing.forEach(rp => calls.patch.push({ url: rpu(rp.id), table: 'differences_reports',
        body: Object.assign({ reviewed: true }, rp.direction !== 'interstore' && rp.direction !== 'wrong_receipt' && rp.direction !== 'between_stores' && !rp.email_sent_at ? { email_pending: true } : {}),
        via: 'razliki-api', action: a }));
      const fates = { from: { fate: plan[0].f.fate, left: plan[0].f.left == null ? null : plan[0].f.left }, to: { fate: plan[1].f.fate, left: plan[1].f.left == null ? null : plan[1].f.left } };
      return reply(200, { ok: true, swap: Object.assign({}, s, sp), lines: plan.filter(x => x.patch).map(x => Object.assign({}, x.l, x.patch)),
        reports_closed: closing.length, fates });
    }
    return deny(400, 'Непознато действие.');
  }

  /* Едж функцията kasa-api (етап 3г, 02.12.2026): касовите таблици вече не се
     четат през /rest/v1 — резервният път с публичния ключ е махнат. Тук
     функцията се ЕМУЛИРА като някогашните заявки, за да виждат тестовете
     същото, което виждаха по стария път:
       · всяко под-четене → calls.get (синтетичен URL
         <SB_URL>/rest/v1/<таблица>?<филтри като в старата заявка>&via=kasa-api)
         и отговор от opts.data[таблица] (масив или fn(url)) — без филтриране,
         точно както GET по стария път;
       · opts.fail.GET важи за тези URL-и → отговор {ok:false} със статуса;
       · doc_url → {url:'https://signed.test/<id>'}; запис (storno_*) → ok.
     Суровите тела — в calls.kasaApi. opts.kasaApi(body) → {status, body}
     подменя отговора изцяло. Тестовете, които подменят w.fetch след boot
     (kasa-api-reads*), минават пред тази емулация. */
  let docSeq = 0;           /* doc_upload_url — пореден път (3б-2) */
  const docMeta = {};       /* път → какво е поискано при doc_upload_url */
  function kasaApiReply(b) {
    const reply = (st, body) => ({
      ok: st < 400, status: st,
      json: () => Promise.resolve(body),
      text: () => Promise.resolve(JSON.stringify(body))
    });
    const custom = typeof opts.kasaApi === 'function' ? opts.kasaApi(b) : null;
    if (custom) {
      const st = custom.status || 200;
      if (st >= 400) calls.notOk.push({ method: 'POST', url: 'functions/v1/kasa-api', status: st });
      return reply(st, custom.body === undefined ? { ok: st < 400 } : custom.body);
    }
    b = b || {};
    const SB = w.SB_URL || '';
    const enc = v => encodeURIComponent(String(v));
    let failed = null;
    const read = (table, q) => {
      const url = SB + '/rest/v1/' + table + '?' + q + (q ? '&' : '') + 'via=kasa-api';
      calls.get.push(url);
      const f = failureFor('GET', url);
      if (f) { calls.notOk.push({ method: 'GET', url, status: f.status }); if (!failed) failed = f; return []; }
      let rows = data[table];
      if (typeof rows === 'function') rows = rows(url);
      rows = rows ? JSON.parse(JSON.stringify(rows)) : [];
      return Array.isArray(rows) ? rows : [];
    };
    const user = w.currentUser || {};
    const DAY = { reports: 'kasa_reports', glavna: 'kasa_glavna', zoborot: 'kasa_zoborot', documents: 'kasa_documents' };
    const RANGE = { reports: ['kasa_reports', 'date'], glavna: ['kasa_glavna', 'date'], zoborot: ['kasa_zoborot', 'date'],
      documents: ['kasa_documents', 'date'], storno: ['kasa_storno', 'storno_date'], oborot: ['daily_turnover', 'date'] };
    let out;
    switch (b.action) {
      case 'day': {
        const st = b.store === undefined ? user.store_name : b.store;
        out = { store: st, date: b.date };
        Object.keys(DAY).forEach(k => { out[k] = read(DAY[k], 'store_name=eq.' + enc(st) + '&date=eq.' + b.date); });
        break;
      }
      case 'range': {
        out = { from: b.from, to: b.to, kinds: {} };
        (b.kinds || []).forEach(k => {
          const d = RANGE[k]; if (!d) return;
          const q = d[1] + '=gte.' + b.from + '&' + d[1] + '=lte.' + b.to +
            (b.store ? '&store_name=eq.' + enc(b.store) : '') + (b.include_returned ? '&include_returned=1' : '') +
            (b.cols ? '&cols=' + b.cols : '');
          out.kinds[k] = { rows: read(d[0], q), partial: false };
        });
        break;
      }
      case 'storno_items':
        out = { storno_id: b.storno_id, items: read('kasa_storno_items', 'storno_id=eq.' + b.storno_id + '&order=kind.asc,line_no.asc') };
        break;
      case 'banner': {
        out = { returned_reports: user.store_name ? read('kasa_reports', 'store_name=eq.' + enc(user.store_name) + '&status=eq.returned') : [] };
        if (user.role === 'admin' || user.role === 'accounting') {
          const from = new Date(); from.setDate(from.getDate() - 30);
          const rows = read('kasa_storno', 'storno_date=gte.' + from.toISOString().slice(0, 10));
          const by = {}; let count = 0;
          rows.forEach(r => {
            if (typeof w.stornoIndicator === 'function' && w.stornoIndicator(r.returned_sum, r.new_sum, r.articles).flagged) {
              count++; by[r.store_name] = (by[r.store_name] || 0) + 1;
            }
          });
          out.storno_flagged = { count, by_store: by, read: rows.length, partial: false };
        }
        break;
      }
      case 'report_rows':
        if (b.kind === 'daily_kasa') {
          const retZ = read('kasa_zoborot', 'status=eq.returned&select=store_name,date,razlika,status,return_reason,returned_at');
          const dates = Array.from(new Set(retZ.map(r => r.date).filter(Boolean))).sort();
          out = { kind: 'daily_kasa', day: b.day,
            returned_reports: read('kasa_reports', 'status=eq.returned&select=store_name,date,pos_number,razlika,status,return_reason,returned_at'),
            returned_zoborot: retZ,
            fix_reports: dates.length ? read('kasa_reports', 'date=in.(' + dates.join(',') + ')&select=store_name,date,status') : [],
            day_reports: read('kasa_reports', 'date=eq.' + b.day + '&select=store_name,date,pos_number,razlika,status'),
            day_zoborot: read('kasa_zoborot', 'date=eq.' + b.day + '&select=store_name,date,razlika,status') };
        } else {
          const upS = b.to_stamp ? '&created_at=lt.' + b.to_stamp : '';
          const upD = b.to_iso ? '&date=lte.' + b.to_iso : '';
          out = { kind: 'cross_kasa',
            storno: read('kasa_storno', 'created_at=gte.' + b.from_stamp + upS + '&select=store_name,status&order=id.asc'),
            zoborot: read('kasa_zoborot', 'date=gte.' + b.from_iso + upD + '&select=store_name,status'),
            storno_week: b.to_iso ? read('kasa_storno', 'storno_date=gte.' + b.from_iso + '&storno_date=lte.' + b.to_iso) : [] };
        }
        break;
      case 'doc_url':
        out = { url: 'https://signed.test/' + b.document_id, expires_in: 300, file_name: null };
        break;
      /* Сторно (етап 3б-1а, 03.12.2026): storno_save / storno_return /
         storno_resubmit се отразяват в calls.post / calls.patch с таблица
         kasa_storno и синтетичен URL …&via=kasa-api — тялото е каквото сървърът
         би записал (при редакция store_name е на РЕДА от data, не на
         потребителя; артикулите — в body.items). opts.fail.POST / PATCH важат
         за тези URL-и. */
      case 'storno_save':
      case 'storno_return':
      case 'storno_resubmit': {
        const ins = b.action === 'storno_save' && b.mode === 'insert';
        const who = user.display_name || user.email || null;
        const cur = (data.kasa_storno && Array.isArray(data.kasa_storno) ? data.kasa_storno : []).find(r => r.id === b.id) || {};
        let body;
        if (b.action === 'storno_save') {
          body = Object.assign({}, b.fields || {}, { items: b.items || [], updated_by: who,
            store_name: ins ? user.store_name : cur.store_name });
          if (ins) { body.id = b.id; body.created_by = who; }
        } else if (b.action === 'storno_return') {
          body = { status: 'returned', return_reason: b.reason, returned_by: who, returned_at: new Date().toISOString(), store_comment: null };
        } else {
          body = { status: 'resubmitted', store_comment: b.comment, resubmitted_by: who, resubmitted_at: new Date().toISOString() };
        }
        const url = SB + '/rest/v1/kasa_storno?' + (ins ? '' : 'id=eq.' + enc(b.id) + '&') + 'via=kasa-api';
        (ins ? calls.post : calls.patch).push({ url, table: 'kasa_storno', body, via: 'kasa-api', action: b.action });
        const f = failureFor(ins ? 'POST' : 'PATCH', url);
        if (f) {
          calls.notOk.push({ method: 'POST', url: 'functions/v1/kasa-api', status: f.status });
          return reply(f.status, { ok: false, reason: f.status === 409 ? 'conflict' : 'internal',
            message: (f.body && f.body.message) || (f.status === 409 ? 'Тази сторно бележка вече е записана — презареди списъка.' : 'Вътрешна грешка.') });
        }
        out = b.action === 'storno_save' ? { id: b.id, store: body.store_name, mode: b.mode, items: (b.items || []).length }
          : { id: b.id, store: cur.store_name, status: body.status };
        break;
      }
      /* Остаряла (стария kasa.js) — маха се при 3д заедно с действието в kasa-api. */
      case 'storno_items_save':
        out = { storno_id: b.storno_id, removed: 0, added: (b.items || []).length };
        break;
      case 'storno_delete':
        out = { id: b.id, deleted: 1 };
        break;
      /* ПОС отчети (етап 3а-1, 09.12.2026): report_save / report_confirm /
         report_unlock се отразяват в calls.post / calls.patch с таблица
         kasa_reports и синтетичен URL …&via=kasa-api — тялото е каквото
         сървърът би записал (status draft; при нов — store_name на
         потребителя; confirmed_by/at — от „сървъра"). Нов отчет минава през
         проверката за повторен ПОС като сървъра: редовете от
         opts.data.kasa_reports (масив или fn(url) — URL-ът носи обект, дата и
         pos_number) със същия обект+дата+ПОС; върнат → 409 returned_exists,
         същият касиер без force → 409 same_cashier. Те НЕ влизат в calls.post.
         opts.fail.POST / PATCH важат за URL-ите на записа. */
      case 'report_save':
      case 'report_confirm':
      case 'report_unlock': {
        const ins = b.action === 'report_save' && b.mode === 'insert';
        const who = user.display_name || user.email || null;
        const f = b.fields || {};
        if (ins) {
          const q = 'store_name=eq.' + enc(user.store_name) + '&date=eq.' + f.date + '&pos_number=eq.' + f.pos_number;
          const same = read('kasa_reports', q).filter(r => (r.store_name === undefined || r.store_name === user.store_name) &&
            String(r.date) === String(f.date) && String(r.pos_number) === String(f.pos_number));
          if (failed) break;
          const norm = x => String(x == null ? '' : x).trim().toLowerCase();
          let rej = null;
          if (same.some(r => r.status === 'returned')) {
            rej = { reason: 'returned_exists', message: 'Има върнат отчет за ПОС ' + f.pos_number + ' — поправи него (✏️ Редактирай)' };
          } else if (b.force !== true && same.some(r => norm(r.cashier_name) === norm(f.cashier_name))) {
            rej = { reason: 'same_cashier', message: 'Вече има отчет на ' + String(f.cashier_name).trim() + ' за ПОС ' + f.pos_number + ' на тази дата.' };
          }
          if (rej) {
            calls.notOk.push({ method: 'POST', url: 'functions/v1/kasa-api', status: 409 });
            return reply(409, Object.assign({ ok: false }, rej));
          }
        }
        const rowsArr = Array.isArray(data.kasa_reports) ? data.kasa_reports : [];
        const cur = rowsArr.find(r => r.id === b.id) || {};
        const at = new Date().toISOString();
        let body;
        if (b.action === 'report_save') {
          body = Object.assign({}, f, { status: 'draft' });
          if (ins) body.store_name = user.store_name;
        } else if (b.action === 'report_confirm') {
          body = { status: 'confirmed', confirmed_at: at, confirmed_by: who };
        } else {
          body = { status: 'draft', confirmed_at: null, confirmed_by: null };
        }
        const url = SB + '/rest/v1/kasa_reports?' + (ins ? '' : 'id=eq.' + enc(b.id) + '&') + 'via=kasa-api';
        (ins ? calls.post : calls.patch).push({ url, table: 'kasa_reports', body, via: 'kasa-api', action: b.action });
        const fl = failureFor(ins ? 'POST' : 'PATCH', url);
        if (fl) {
          calls.notOk.push({ method: 'POST', url: 'functions/v1/kasa-api', status: fl.status });
          return reply(fl.status, { ok: false, reason: (fl.body && fl.body.reason) || 'internal', message: (fl.body && fl.body.message) || 'Вътрешна грешка.' });
        }
        const store = ins ? user.store_name : (cur.store_name || user.store_name);
        if (b.action === 'report_save') out = { id: b.id, store, date: f.date, mode: b.mode, status: 'draft' };
        else if (b.action === 'report_confirm') {
          out = { id: b.id, store, date: cur.date || null, status: 'confirmed', confirmed_at: at, confirmed_by: who, day_close: null };
          /* W3 (3а-2): сървърът затваря върнатия ден — правилото от
             closeReturnedDay() в kasa-api. Отчетите за деня — от
             opts.data.kasa_reports (fn(url) може да прилага calls.patch); на
             потвърдения ред тялото на потвърждението се слага и тук. Затварянето
             се отразява в calls.patch с таблица kasa_glavna / kasa_zoborot и URL
             …store_name=eq.<обект>&date=eq.<дата>&status=eq.returned&via=kasa-api;
             opts.fail.PATCH за тези URL-и → day_close.failed. */
          const me = read('kasa_reports', 'id=eq.' + enc(b.id)).find(r => r.id === b.id) || cur;
          const st = me.store_name || store, dt = me.date || cur.date;
          out.store = st; out.date = dt || null;
          if (st && dt) {
            const day = read('kasa_reports', 'store_name=eq.' + enc(st) + '&date=eq.' + dt)
              .filter(r => (r.store_name === undefined || r.store_name === st) && (r.date === undefined || String(r.date) === String(dt)))
              .map(r => r.id === b.id ? Object.assign({}, r, body) : r);
            let ever = false, allOk = day.length > 0;
            day.forEach(r => {
              if (r.returned_at) ever = true;
              if (r.status !== 'confirmed') { allOk = false; return; }
              if (r.returned_at && !(r.confirmed_at && new Date(r.confirmed_at) > new Date(r.returned_at))) allOk = false;
            });
            if (ever && allOk) {
              const dc = { closed: { glavna: 0, zoborot: 0 }, failed: [] };
              [['kasa_glavna', 'glavna', 'Главна каса', { status: 'confirmed', confirmed_by: who, confirmed_at: at }],
               ['kasa_zoborot', 'zoborot', 'Равнение', { status: 'confirmed', confirmed_by: who }]].forEach(j => {
                const u = SB + '/rest/v1/' + j[0] + '?store_name=eq.' + enc(st) + '&date=eq.' + dt + '&status=eq.returned&via=kasa-api';
                calls.patch.push({ url: u, table: j[0], body: j[3], via: 'kasa-api', action: 'report_confirm' });
                const ff = failureFor('PATCH', u);
                if (ff) dc.failed.push(j[2] + ' (' + ((ff.body && ff.body.message) || ('HTTP ' + ff.status)) + ')');
                else dc.closed[j[1]] = 1;
              });
              out.day_close = dc;
            }
          }
        }
        else out = { id: b.id, store, date: cur.date || null, status: 'draft' };
        break;
      }
      /* Денят (етап 3а-3, 09.12.2026). Отчетите — от opts.data.kasa_reports
         (масив или fn(url); URL …store_name=eq.<обект>&date=eq.<дата>&via=kasa-api).
         day_mark_ready: обектът на потребителя; всеки ПОТВЪРДЕН → calls.patch с
         URL …/kasa_reports?id=eq.<id>&via=kasa-api и тяло {ready_at, ready_by};
         opts.fail.PATCH за него → в failed (+ calls.notOk), другите минават.
         day_return: обектът от тялото; ВСИЧКИ отчети по id + Главна каса и
         Равнение по …store_name=eq.<обект>&date=eq.<дата>&via=kasa-api — една
         транзакция: падне ли един URL (opts.fail.PATCH), НИЩО не влиза в
         calls.patch и отговорът е 500 return_failed. */
      case 'day_mark_ready':
      case 'day_return': {
        const ready = b.action === 'day_mark_ready';
        const st = ready ? user.store_name : b.store;
        const dt = b.date;
        const reps = read('kasa_reports', 'store_name=eq.' + enc(st) + '&date=eq.' + dt)
          .filter(r => (r.store_name === undefined || r.store_name === st) && (r.date === undefined || String(r.date) === String(dt)));
        if (failed) break;
        const at = new Date().toISOString();
        const who = user.display_name || user.email || null;
        const no = (st0, reason, message) => {
          calls.notOk.push({ method: 'POST', url: 'functions/v1/kasa-api', status: st0 });
          return reply(st0, { ok: false, reason, message });
        };
        if (!reps.length) return no(404, 'no_reports', ready ? 'Няма касови отчети за ' + String(dt).slice(8, 10) + '.' + String(dt).slice(5, 7) : 'Няма отчети за тази дата');
        const lab = r => ({ id: r.id, pos_number: r.pos_number == null ? null : r.pos_number, cashier_name: r.cashier_name == null ? null : r.cashier_name, status: r.status });
        if (ready) {
          const conf = reps.filter(r => r.status === 'confirmed');
          if (!conf.length) return no(409, 'none_confirmed', 'Няма потвърдени отчети за изпращане. Потвърди ги първо!');
          const sent = [], fl = [];
          conf.forEach(r => {
            const url = SB + '/rest/v1/kasa_reports?id=eq.' + enc(r.id) + '&via=kasa-api';
            const f = failureFor('PATCH', url);
            calls.patch.push({ url, table: 'kasa_reports', body: { ready_at: at, ready_by: who }, via: 'kasa-api', action: b.action });
            if (f) {
              calls.notOk.push({ method: 'PATCH', url, status: f.status });
              fl.push(Object.assign(lab(r), { message: (f.body && f.body.message) || ('HTTP ' + f.status) }));
            } else sent.push(r.id);
          });
          out = { store: st, date: dt, ready_at: at, ready_by: who, sent, failed: fl,
            pending: reps.filter(r => r.status === 'draft' || r.status === 'returned').map(lab) };
          break;
        }
        const base = { status: 'returned', return_reason: String(b.reason == null ? '' : b.reason).trim(), returned_by: who, returned_at: at };
        const jobs = reps.map(r => ({ url: SB + '/rest/v1/kasa_reports?id=eq.' + enc(r.id) + '&via=kasa-api', table: 'kasa_reports',
          body: Object.assign({}, base, { ready_at: null, ready_by: null }) }));
        const q = '?store_name=eq.' + enc(st) + '&date=eq.' + dt + '&via=kasa-api';
        jobs.push({ url: SB + '/rest/v1/kasa_glavna' + q, table: 'kasa_glavna', body: Object.assign({}, base, { confirmed_at: null, confirmed_by: null }) });
        jobs.push({ url: SB + '/rest/v1/kasa_zoborot' + q, table: 'kasa_zoborot', body: Object.assign({}, base, { confirmed_by: null }) });
        const bad = jobs.find(j => failureFor('PATCH', j.url));
        if (bad) return no(500, 'return_failed', 'Нищо не е променено — опитай пак.');
        jobs.forEach(j => calls.patch.push({ url: j.url, table: j.table, body: j.body, via: 'kasa-api', action: b.action }));
        out = { store: st, date: dt, status: 'returned', returned_at: at, returned_by: who,
          returned: { reports: reps.length, glavna: 1, zoborot: 1 } };
        break;
      }
      /* Главна каса и Равнение (етап 3а-2, 09.12.2026): glavna_* / zoborot_*
         се отразяват в calls.post / calls.patch с таблица kasa_glavna /
         kasa_zoborot и синтетичен URL …&via=kasa-api — тялото е каквото
         сървърът би записал. *_save без id — upsert по обекта на потребителя
         + дата: има ред в opts.data[таблица] (масив или fn(url)) → PATCH по
         id, няма → POST (store_name на потребителя); с id — PATCH по id.
         opts.fail.POST / PATCH важат за URL-ите на записа. */
      case 'glavna_save': case 'glavna_confirm': case 'glavna_unlock':
      case 'zoborot_save': case 'zoborot_confirm': case 'zoborot_unlock': {
        const gl = b.action.indexOf('glavna') === 0;
        const table = gl ? 'kasa_glavna' : 'kasa_zoborot';
        const op = b.action.split('_')[1];
        const who = user.display_name || user.email || null;
        const f = b.fields || {};
        let id = b.id || null, body, ins = false;
        if (op === 'save') {
          if (!id) {
            const have = read(table, 'store_name=eq.' + enc(user.store_name) + '&date=eq.' + f.date)
              .filter(r => (r.store_name === undefined || r.store_name === user.store_name) && String(r.date) === String(f.date));
            if (failed) break;
            if (have.length) id = have[0].id; else ins = true;
          }
          body = Object.assign({}, f, { status: 'draft' });
          if (ins) body.store_name = user.store_name;
        } else if (op === 'confirm') {
          body = gl ? { status: 'confirmed', confirmed_at: new Date().toISOString(), confirmed_by: who } : { status: 'confirmed', confirmed_by: who };
        } else {
          body = gl ? { status: 'draft', confirmed_at: null, confirmed_by: null } : { status: 'draft', confirmed_by: null };
        }
        const url = SB + '/rest/v1/' + table + '?' + (ins ? '' : 'id=eq.' + enc(id) + '&') + 'via=kasa-api';
        (ins ? calls.post : calls.patch).push({ url, table, body, via: 'kasa-api', action: b.action });
        const fl = failureFor(ins ? 'POST' : 'PATCH', url);
        if (fl) {
          calls.notOk.push({ method: 'POST', url: 'functions/v1/kasa-api', status: fl.status });
          return reply(fl.status, { ok: false, reason: (fl.body && fl.body.reason) || 'internal', message: (fl.body && fl.body.message) || 'Вътрешна грешка.' });
        }
        const rowsT = Array.isArray(data[table]) ? data[table] : [];
        const curT = id ? (rowsT.find(r => r.id === id) || {}) : {};
        out = { id, store: curT.store_name || user.store_name, date: f.date || curT.date || null, status: body.status };
        if (op === 'save') out.mode = ins ? 'insert' : 'update';
        break;
      }
      /* Вечерен оборот (етап 3в, 02.12.2026): записът се отразява в calls.post /
         calls.patch с таблица daily_turnover и синтетичен URL …&via=kasa-api —
         тялото е каквото сървърът би записал (обект и дата: обект → своя и днес,
         ЦО → избраните; created_by от потребителя). opts.fail.POST / PATCH
         важат за тези URL-и (напр. {status:409} → 409 conflict от kasa-api). */
      case 'oborot_save':
      case 'oborot_edit': {
        const save = b.action === 'oborot_save';
        const co = typeof w.isCentralOfficeUser === 'function' && w.isCentralOfficeUser();
        const td = typeof w.dtToday === 'function' ? w.dtToday() : new Date().toISOString().slice(0, 10);
        const body = Object.assign({}, b.fields || {});
        if (save) {
          body.store_name = co ? b.store : user.store_name;
          body.date = co ? (b.date || td) : td;
          body.created_by = user.display_name || user.email || null;
        } else if (b.date) body.date = b.date;
        const url = SB + '/rest/v1/daily_turnover?' + (save ? '' : 'id=eq.' + enc(b.id) + '&') + 'via=kasa-api';
        (save ? calls.post : calls.patch).push({ url, table: 'daily_turnover', body, via: 'kasa-api' });
        const f = failureFor(save ? 'POST' : 'PATCH', url);
        if (f) {
          calls.notOk.push({ method: 'POST', url: 'functions/v1/kasa-api', status: f.status });
          const msg = f.status === 409 ? 'За тази дата вече има подаден оборот от този обект.'
            : ((f.body && f.body.message) || 'Вътрешна грешка.');
          return reply(f.status, { ok: false, reason: f.status === 409 ? 'conflict' : 'internal', message: msg });
        }
        out = save ? { store: body.store_name, date: body.date, saved: 1 } : { id: b.id, saved: 1 };
        break;
      }
      /* Документи (етап 3б-2, 03.12.2026): doc_upload_url дава път във формата
         на сървъра и подписан адрес <SB_URL>/storage/v1/object/upload/sign/
         kasa-docs/<път>?token=test (PUT към него → calls.storagePut,
         opts.fail.PUT важи); doc_register се отразява в calls.post с таблица
         kasa_documents и URL …/rest/v1/kasa_documents?via=kasa-api — тялото е
         каквото сървърът би записал. opts.fail.POST важи за този URL. */
      case 'doc_upload_url': {
        docSeq++;
        const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' }[b.mime] || 'bin';
        const path = 's/00000000-0000-4000-8000-000000000001/' + b.date + '/' + b.report_type + '_' + b.doc_type + '_' +
          String(1700000000000 + docSeq) + '_' + ('0000000' + docSeq.toString(16)).slice(-8) + '.' + ext;
        docMeta[path] = { size: b.size, mime: b.mime, store: b.store, date: b.date, report_type: b.report_type, doc_type: b.doc_type };
        out = { path, upload_url: SB + '/storage/v1/object/upload/sign/kasa-docs/' + path + '?token=test', store: b.store, date: b.date };
        break;
      }
      case 'doc_register': {
        const m = docMeta[b.path] || {};
        const body = { store_name: m.store || user.store_name, date: m.date, report_type: m.report_type, doc_type: m.doc_type,
          file_name: b.file_name, file_url: b.path, file_size: m.size, uploaded_by: user.display_name || user.email || null };
        const url = SB + '/rest/v1/kasa_documents?via=kasa-api';
        calls.post.push({ url, table: 'kasa_documents', body, via: 'kasa-api', action: 'doc_register' });
        const f = failureFor('POST', url);
        if (f) {
          calls.notOk.push({ method: 'POST', url: 'functions/v1/kasa-api', status: f.status });
          return reply(f.status, { ok: false, reason: (f.body && f.body.reason) || 'internal', message: (f.body && f.body.message) || 'Вътрешна грешка.' });
        }
        out = { path: b.path, store: body.store_name, date: body.date, file_name: b.file_name, file_size: m.size };
        break;
      }
      default:
        return reply(400, { ok: false, reason: 'bad_action', message: 'Непознато действие.' });
    }
    if (failed) {
      calls.notOk.push({ method: 'POST', url: 'functions/v1/kasa-api', status: failed.status });
      return reply(failed.status, { ok: false, reason: 'internal', message: (failed.body && failed.body.message) || 'Вътрешна грешка.' });
    }
    return reply(200, Object.assign({ ok: true }, out));
  }

  w.fetch = function (url, init) {
    init = init || {};
    const method = (init.method || 'GET').toUpperCase();

    if (String(url).indexOf('/functions/v1/notify-admin') >= 0) {
      let parsed = null;
      try { parsed = init.body ? JSON.parse(init.body) : null; } catch (e) { parsed = init.body; }
      calls.notifyAdmin.push(parsed);
      return Promise.resolve(notifyAdminReply(parsed));
    }

    if (String(url).indexOf('/functions/v1/razliki-api') >= 0) {
      let parsed = null;
      try { parsed = init.body ? JSON.parse(init.body) : null; } catch (e) { parsed = init.body; }
      calls.razliki.push(parsed);
      return Promise.resolve(razlikiReply(parsed));
    }
    if (String(url).indexOf('/functions/v1/spravochnici-api') >= 0) {
      let parsed = null;
      try { parsed = init.body ? JSON.parse(init.body) : null; } catch (e) { parsed = init.body; }
      calls.spravochnici.push(parsed);
      return Promise.resolve(spravochniciReply(parsed));
    }

    if (String(url).indexOf('/functions/v1/kasa-api') >= 0) {
      let parsed = null;
      try { parsed = init.body ? JSON.parse(init.body) : null; } catch (e) { parsed = init.body; }
      calls.kasaApi.push(parsed);
      return Promise.resolve(kasaApiReply(parsed));
    }

    if (String(url).indexOf('/storage/v1/object/upload/sign/') >= 0) {
      calls.storagePut.push({ url: String(url), method, headers: init.headers || {}, body: init.body });
      const f = failureFor(method, String(url));
      const st = f ? f.status : 200;
      const body = f ? (f.body || { message: 'boom' }) : { Key: 'kasa-docs/' };
      if (f) calls.notOk.push({ method, url: String(url), status: st });
      return Promise.resolve({ ok: st < 400, status: st, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
    }

    /* online-oborot-api (03.12.2026): тялото → calls.onlineOborot; отговор от
       opts.onlineOborot(body) → {status, body}; без него — 403 forbidden (табът
       скрит), за да не пълни calls.post на другите тестове. */
    if (String(url).indexOf('/functions/v1/online-oborot-api') >= 0) {
      let parsed = null;
      try { parsed = init.body ? JSON.parse(init.body) : null; } catch (e) { parsed = init.body; }
      calls.onlineOborot.push(parsed);
      const c = typeof opts.onlineOborot === 'function' ? opts.onlineOborot(parsed) : null;
      const st = c ? (c.status || 200) : 403;
      const body = c ? (c.body === undefined ? { ok: st < 400 } : c.body) : { ok: false, reason: 'forbidden' };
      return Promise.resolve({ ok: st < 400, status: st, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
    }

    /* orders-api (27.12.2026): тялото → calls.ordersApi; отговор от
       opts.ordersApi(body) → {status, body}; без него — 403 (ключът
       orders_api_transport в тестовете е изключен, освен ако не е подаден). */
    if (String(url).indexOf('/functions/v1/orders-api') >= 0) {
      let parsed = null;
      try { parsed = init.body ? JSON.parse(init.body) : null; } catch (e) { parsed = init.body; }
      calls.ordersApi.push(parsed);
      const c = typeof opts.ordersApi === 'function' ? opts.ordersApi(parsed) : null;
      const st = c ? (c.status || 200) : 403;
      const body = c ? c.body : { ok: false, reason: 'forbidden' };
      if (st >= 400) calls.notOk.push({ method: 'POST', url: 'functions/v1/orders-api', status: st });
      return Promise.resolve({ ok: st < 400, status: st, json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
    }

    if (String(url).indexOf('/functions/v1/admin-users') >= 0) {
      let parsed = null;
      try { parsed = init.body ? JSON.parse(init.body) : null; } catch (e) { parsed = init.body; }
      calls.adminUsers.push(parsed);
      return Promise.resolve(adminUsersReply(parsed));
    }
    const table = tableOf(url);
    const failThis = failureFor(method, url);

    if (method === 'GET') {
      calls.get.push(url);
      let body = data[table];
      if (typeof body === 'function') body = body(url);
      body = body ? JSON.parse(JSON.stringify(body)) : [];
      if (failThis) calls.notOk.push({ method, url, status: failThis.status });
      return Promise.resolve(mkRes(failThis, body));
    }

    let parsed = null;
    try { parsed = init.body ? JSON.parse(init.body) : null; } catch (e) { parsed = init.body; }
    const rec = { url, table, body: parsed };
    if (method === 'POST') calls.post.push(rec);
    else if (method === 'PATCH') calls.patch.push(rec);
    else if (method === 'DELETE') calls.del.push(url);
    if (failThis) calls.notOk.push({ method, url, status: failThis.status });

    /* Масов POST (sbPost / sbPostReturn с масив) — като PostgREST: всеки
       обект трябва да има ЕДНИ И СЪЩИ ключове, иначе 400 PGRST102 „All object
       keys must match“ и нищо не се записва (без ?columns=). Дотогава мокът
       приемаше всичко и бъгът в товарните листи с ред от Трансфери
       (18.12.2026, ll-trf-keys-fix) не хвана нито един тест. */
    if (method === 'POST' && !failThis && Array.isArray(parsed) && parsed.length > 1 &&
        String(url).indexOf('columns=') < 0) {
      const sig = o => (o && typeof o === 'object') ? Object.keys(o).sort().join(',') : '#';
      const first = sig(parsed[0]);
      if (parsed.some(o => sig(o) !== first)) {
        const bad = { status: 400, body: { code: 'PGRST102', details: null, hint: null, message: 'All object keys must match' } };
        calls.notOk.push({ method, url, status: 400, code: 'PGRST102' });
        return Promise.resolve(mkRes(bad, null));
      }
    }

    /* POST с Prefer: return=representation (sbPostReturn) — като PostgREST:
       масив със създадените редове, всеки с id (подаденото или
       '<таблица>-new-<n>'). Дотогава отговорът беше {} без id, а
       submitDiffReport го взима от отговора от 03.12.2026. */
    const hdrs = (init && init.headers) || {};
    const prefer = String(hdrs.Prefer || hdrs.prefer || '');
    if (method === 'POST' && /return=representation/.test(prefer) && parsed && typeof parsed === 'object') {
      const made = (Array.isArray(parsed) ? parsed : [parsed]).map(r => Object.assign({ id: table + '-new-' + (++postSeq) }, r));
      return Promise.resolve(mkRes(failThis, made));
    }
    return Promise.resolve(mkRes(failThis, {}));
  };

  /* ── Зареждане на файловете в реалния ред ── */
  /* print-blank.js е общ помощник (рамката на бланките) — винаги, като shared.js. */
  const wanted = ['shared.js', 'print-blank.js'].concat(opts.modules || []);
  const unknown = wanted.filter(f => MODULE_ORDER.indexOf(f) < 0);
  if (unknown.length) {
    throw new Error('Непознат файл (не е в реда от index.html): ' + unknown.join(', ') +
      '\nДобави го в MODULE_ORDER в harness.js на правилното място.');
  }
  const ordered = MODULE_ORDER.filter(f => wanted.indexOf(f) >= 0);

  ordered.forEach(f => {
    const src = fs.readFileSync(DIR + f, 'utf8');
    try { w.eval(src); }
    catch (e) { throw new Error('Грешка при зареждане на ' + f + ': ' + e.message); }
  });

  /* Липсващите load* функции се stub-ват, за да не гърми showModule(). */
  LOADERS.forEach(fn => { if (typeof w[fn] !== 'function') w[fn] = () => {}; });

  /* initApp() идва от DOMContentLoaded АСИНХРОННО — след като тестът вече е
     почнал. От 08.12.2026 (portal-version-refresh) той чете
     app_settings.portal_version и възстановява входа от sessionStorage, тоест
     пуска заявка посред „нула заявки“ проверките на тестовете. Тук остава
     no-op, както беше дотогава; tests/portal-version-refresh.test.js връща
     portalInitDone=false и го вика изрично. */
  if ('portalInitDone' in w) w.portalInitDone = true;

  /* ── currentUser и глобални ── */
  if (opts.user) w.currentUser = opts.user;
  Object.keys(opts.globals || {}).forEach(k => { w[k] = opts.globals[k]; });

  /* ── toast се записва, но и се изпълнява (пипа DOM-а) ── */
  const origToast = w.toast;
  w.toast = (m, c) => {
    calls.toast.push(m);
    try { if (typeof origToast === 'function') origToast(m, c); } catch (e) {}
  };

  return {
    w, doc: w.document, calls, dom,
    setData(table, rows) { data[table] = rows; },
    close() { try { w.close(); } catch (e) {} }
  };
}

/* ═══════════════════════════════════════════════════════════════════════════
   Истински кликове
   ═══════════════════════════════════════════════════════════════════════════ */

/* Обектът `event`, който браузърът подава на всеки inline handler.
   Без него onclick="event.stopPropagation();…" гърми само в теста
   („Cannot read properties of undefined") — порталът го ползва в реда на
   Транспорт, Клиентски заявки, картичките в Контакти и Документи. */
function mkEvent(type, target, currentTarget) {
  const ev = {
    type, target, currentTarget,
    defaultPrevented: false, propagationStopped: false,
    stopPropagation() { ev.propagationStopped = true; },
    stopImmediatePropagation() { ev.propagationStopped = true; },
    preventDefault() { ev.defaultPrevented = true; }
  };
  return ev;
}
/* Изпълнява code като inline handler: `this` = елементът, `event` = ev. */
function runInline(w, el, code, ev) {
  w.eval('(function(event){' + code + '})').call(el, ev);
}

/* Изпълнява inline onclick атрибута с правилен `this` и с `event`.
   Точно това хваща escaping бъговете, които изглеждат наред при четене на
   markup-а (напр. апостроф в име на клиент, който чупи onclick стринга).
   САМО onclick-а на самия елемент — без bubbling; за него виж bubbleClick().
   Връща event обекта (напр. за проверка на propagationStopped). */
function realClick(w, el, label) {
  if (!el) throw new Error('елементът не съществува' + (label ? ' (' + label + ')' : ''));
  const code = el.getAttribute('onclick');
  if (!code) throw new Error('няма onclick атрибут: ' + el.outerHTML.slice(0, 160));
  const ev = mkEvent('click', el, el);
  runInline(w, el, code, ev);
  return ev;
}

/* Клик с bubbling, както в браузъра: от el нагоре по родителите изпълнява
   всеки inline onclick (currentTarget = текущият родител) и спира, щом някой
   извика event.stopPropagation(). Нужен е, когато onclick стои на <tr> или
   на картичка, а се кликва клетка/текст вътре — realClick() би гръмнал с
   „няма onclick", а и не би проверил, че бутонът спира bubbling-а.
   Връща масив с изпълнените onclick кодове (по ред). */
function bubbleClick(w, el, label) {
  if (!el) throw new Error('елементът не съществува' + (label ? ' (' + label + ')' : ''));
  const ev = mkEvent('click', el, el);
  const ran = [];
  for (let n = el; n && n.getAttribute && !ev.propagationStopped; n = n.parentElement) {
    const code = n.getAttribute('onclick');
    if (!code) continue;
    ev.currentTarget = n;
    ran.push(code);
    runInline(w, n, code, ev);
  }
  return ran;
}

/* Клик, който НЕ гърми — за проверка "този бутон не хвърля".
   Връща null при успех или самата грешка. */
function tryClick(w, el, label) {
  try { realClick(w, el, label); return null; }
  catch (e) { return e; }
}

/* onchange / oninput / onsubmit и т.н. */
function fire(w, el, event) {
  const attr = 'on' + event;
  if (!el) throw new Error('елементът не съществува');
  const code = el.getAttribute(attr);
  if (!code) throw new Error('няма ' + attr + ': ' + el.outerHTML.slice(0, 160));
  const ev = mkEvent(event, el, el);
  runInline(w, el, code, ev);
  return ev;
}

/* ═══════════════════════════════════════════════════════════════════════════
   Търсене на елементи

   ВНИМАНИЕ: не търси по контейнер. Обвиващият <div> "съдържа" текста на всеки
   бутон в реда, така че querySelector('div').textContent.indexOf('X') винаги
   е истина и тестът лъже. Затова помощниците гледат само button/span.
   ═══════════════════════════════════════════════════════════════════════════ */

/* Само <button> — съдържа текста. Ползвай при "има ли такъв бутон". */
function btn(root, text) {
  if (!root) return null;
  return Array.from(root.querySelectorAll('button'))
    .find(b => (b.textContent || '').indexOf(text) >= 0) || null;
}

/* Само <button>, точно съвпадение след trim. */
function btnExact(root, text) {
  if (!root) return null;
  return Array.from(root.querySelectorAll('button'))
    .find(b => (b.textContent || '').trim() === text) || null;
}

/* Бутон ИЛИ кликаем span/бадж. */
function ctrl(root, text) {
  if (!root) return null;
  return Array.from(root.querySelectorAll('button, span, a'))
    .find(b => (b.textContent || '').indexOf(text) >= 0) || null;
}

/* Всички бутони с този текст (за проверка на брой). */
function allBtns(root, text) {
  if (!root) return [];
  return Array.from(root.querySelectorAll('button'))
    .filter(b => (b.textContent || '').indexOf(text) >= 0);
}

/* ═══════════════════════════════════════════════════════════════════════════
   Дати спрямо днес — за да не гният тестовете след месец.
   ВАЖНО: локални getter-и, не toISOString() (България е UTC+2/+3).
   ═══════════════════════════════════════════════════════════════════════════ */
function dayOffset(n) {
  const x = new Date();
  x.setHours(12, 0, 0, 0);
  x.setDate(x.getDate() + (n || 0));
  const p = v => (v < 10 ? '0' : '') + v;
  return x.getFullYear() + '-' + p(x.getMonth() + 1) + '-' + p(x.getDate());
}
function tsOffset(n) {
  const x = new Date();
  x.setDate(x.getDate() + (n || 0));
  return x.toISOString();
}

/* Изчаква микро/макро таска (промисите от sbGet и т.н.). */
const tick = () => new Promise(r => setTimeout(r, 0));
const ticks = async n => { for (let i = 0; i < (n || 3); i++) await tick(); };

module.exports = {
  boot, realClick, bubbleClick, tryClick, fire,
  btn, btnExact, ctrl, allBtns,
  ok, section, report, guard,
  dayOffset, tsOffset, tick, ticks,
  MODULE_ORDER, repoDir,
  counts: () => ({ pass, fail })
};
