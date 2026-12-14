/* zatvaryane-3d-14-12 — етап 3д за 4 групи таблици (14.12.2026, сесия
   zatvaryane-3d-14-12).

   А) kasa-3d-reports-schema.sql   — kasa_reports, kasa_glavna, kasa_zoborot,
                                      kasa_storno, kasa_storno_items: anon /
                                      authenticated — НИЩО (и колонният SELECT).
   Б) kasa-3d-docs-schema.sql      — kasa_documents: нищо; storage политиката
                                      kasa_docs_upload пада.
   В) spravochnici-3d-schema.sql   — 7-те справочника: остава само SELECT +
                                      portal_select (решение 2), записът и
                                      portal_insert / _update / _delete падат.
   Г) catalog-3d-schema.sql        — product_catalog: както В;
      catalog-prices-execute-schema.sql — EXECUTE на catalog_set_sale_prices
                                      само postgres / service_role.

   Без база: модел на правата (таблица, колонен SELECT, политики по таблица,
   storage.objects, ACL на функцията), стартиран от състоянието, СВЕРЕНО в
   базата на 14.12.2026. Всяка миграция поотделно: всяка команда разпозната и
   само в своята група; след нея — точно очакваното; mirror_reader /
   service_role / postgres — непокътнати; rollback-ът връща ТОЧНО началното.
   Браузърът: 0 записа в нито една от таблиците (sb* / URL с POST / PATCH /
   DELETE), 0 четения на касовите (затова колонният SELECT пада), 0 POST към
   /storage/v1/object/kasa-docs, 0 rpc/catalog_set_sale_prices. Накрая —
   мутации, всяка трябва да падне.

   ГРАНИЦИ: не вижда базата. Сверката на живо — в
   claude/log/2026-12-14-zatvaryane-3d-14-12.md.

   Пускане:  node tests/zatvaryane-3d-14-12.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const { ok, section, report } = require('../.claude/skills/tmax-jsdom-test/harness');

const ROOT = path.resolve(process.argv[2] || '.');
const read = f => { const p = path.join(ROOT, f); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : ''; };

const KASA = ['kasa_reports', 'kasa_glavna', 'kasa_zoborot', 'kasa_storno', 'kasa_storno_items'];
const SPR = ['order_restrictions', 'bulletin_promotions', 'warranty_brands', 'warranty_subcategories',
  'warranty_entries', 'warranty_service_locations', 'warranty_templates'];
const SPR_DEL = ['order_restrictions', 'warranty_brands', 'warranty_subcategories', 'warranty_entries', 'product_catalog'];
const TABLES = KASA.concat(['kasa_documents'], SPR, ['product_catalog']);
const ROLES = ['anon', 'authenticated', 'mirror_reader', 'service_role', 'postgres'];
const ALL = ['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger', 'maintain'];
const L = { r: 'select', a: 'insert', w: 'update', d: 'delete', D: 'truncate', x: 'references', t: 'trigger', m: 'maintain' };
const FN = 'public.catalog_set_sale_prices(jsonb, timestamptz)';

const pol = (cmd, roles, using, check) => cmd + '|' + roles.split(',').map(s => s.trim()).sort().join(',') + '|' + (using || '') + '|' + (check || '');
const SEL = pol('select', 'anon, authenticated', 'true', '');
const INS = pol('insert', 'anon, authenticated', '', 'true');
const UPD = pol('update', 'anon, authenticated', 'true', 'true');
const DEL = pol('delete', 'anon, authenticated', 'true', '');
const MIR = pol('select', 'mirror_reader', 'true', '');

/* Състоянието на живо, 14.12.2026 (relacl, attacl, pg_policy, proacl). */
function start() {
  const st = { tbl: {}, col: {}, pol: {}, storage: {}, fn: new Set(['public', 'postgres', 'anon', 'authenticated', 'service_role']) };
  const set = (t, anonAcl, cols) => {
    st.tbl[t] = {}; st.col[t] = {};
    ROLES.forEach(r => { st.tbl[t][r] = new Set(); st.col[t][r] = new Set(); });
    ['anon', 'authenticated'].forEach(r => {
      anonAcl.split('').forEach(c => st.tbl[t][r].add(L[c]));
      (cols || []).forEach(c => st.col[t][r].add(c));
    });
    st.tbl[t].mirror_reader.add('select');
    ['service_role', 'postgres'].forEach(r => 'arwdDxtm'.split('').forEach(c => st.tbl[t][r].add(L[c])));
  };
  set('kasa_reports', 'aw', ['id']);
  set('kasa_glavna', 'aw', ['date', 'id', 'status', 'store_name']);
  set('kasa_zoborot', 'aw', ['date', 'id', 'status', 'store_name']);
  set('kasa_storno', 'aw', ['id']);
  set('kasa_storno_items', '');
  set('kasa_documents', 'a');
  ['order_restrictions', 'warranty_brands', 'warranty_subcategories', 'warranty_entries', 'product_catalog'].forEach(t => set(t, 'arwd'));
  ['bulletin_promotions', 'warranty_service_locations', 'warranty_templates'].forEach(t => set(t, 'arw'));
  const ALLP = (roles) => pol('all', roles, 'true', 'true');
  st.pol.kasa_reports = { anon_all_kasa: ALLP('anon'), mirror_reader_select: MIR };
  st.pol.kasa_glavna = { anon_all_glavna: ALLP('anon'), mirror_reader_select: MIR };
  st.pol.kasa_zoborot = { anon_all_zoborot: ALLP('anon'), mirror_reader_select: MIR };
  st.pol.kasa_storno = { anon_all_storno: ALLP('public'), mirror_reader_select: MIR };
  st.pol.kasa_storno_items = { anon_all_storno_items: ALLP('public'), mirror_reader_select: MIR };
  st.pol.kasa_documents = { anon_all_docs: ALLP('anon'), mirror_reader_select: MIR };
  SPR.concat(['product_catalog']).forEach(t => {
    st.pol[t] = { portal_select: SEL, portal_insert: INS, portal_update: UPD, mirror_reader_select: MIR };
    if (SPR_DEL.indexOf(t) >= 0) st.pol[t].portal_delete = DEL;
  });
  st.storage = {
    kasa_docs_upload: pol('insert', 'anon', '', "bucket_id = 'kasa-docs'::text"),
    mirror_reader_kasa_docs_read: pol('select', 'mirror_reader', "bucket_id = 'kasa-docs'::text", ''),
  };
  return st;
}
function snap(st) {
  const o = [];
  TABLES.forEach(t => {
    ROLES.forEach(r => o.push(t + '.' + r + '=' + Array.from(st.tbl[t][r]).sort().join(',') + '|cols:' + Array.from(st.col[t][r]).sort().join(',')));
    Object.keys(st.pol[t]).sort().forEach(p => o.push(t + '.policy.' + p + '=' + st.pol[t][p]));
  });
  Object.keys(st.storage).sort().forEach(p => o.push('storage.' + p + '=' + st.storage[p]));
  o.push('fn=' + Array.from(st.fn).sort().join(','));
  return o.join('\n');
}
function statements(raw) {
  return raw.replace(/\r\n/g, '\n').split('\n').map(l => l.replace(/--.*$/, '').trim()).filter(Boolean)
    .join(' ').split(';').map(s => s.trim().toLowerCase().replace(/\s+/g, ' ')).filter(Boolean);
}
/* Изпълнява командите върху модела; връща неразпознатите. allowed — таблиците
   на групата (команда за друга таблица = неразпозната). Семантика на
   Postgres: revoke на таблица маха и колонните права от същия вид. */
function run(st, stmts, allowed, allowStorage, allowFn) {
  const bad = [];
  const roleList = s => s.split(',').map(x => x.trim());
  stmts.forEach(s => {
    let m;
    if ((m = /^(grant|revoke) execute on function (public\.catalog_set_sale_prices\(jsonb, timestamptz\)) (to|from) (.+)$/.exec(s))) {
      if (!allowFn || (m[1] === 'grant') !== (m[3] === 'to')) { bad.push(s); return; }
      roleList(m[4]).forEach(r => m[1] === 'grant' ? st.fn.add(r) : st.fn.delete(r));
      return;
    }
    if ((m = /^drop policy ([a-z_]+) on storage\.objects$/.exec(s))) {
      if (!allowStorage || !st.storage[m[1]]) { bad.push(s); return; }
      delete st.storage[m[1]]; return;
    }
    if ((m = /^create policy ([a-z_]+) on storage\.objects (?:as permissive )?for ([a-z]+) to ([a-z_, ]+?)(?: using \((.+?)\))?(?: with check \((.+)\))?$/.exec(s))) {
      if (!allowStorage || st.storage[m[1]]) { bad.push(s); return; }
      st.storage[m[1]] = pol(m[2], m[3], m[4], m[5]); return;
    }
    if ((m = /^drop policy ([a-z_]+) on public\.([a-z_]+)$/.exec(s))) {
      if (allowed.indexOf(m[2]) < 0 || !st.pol[m[2]][m[1]]) { bad.push(s); return; }
      delete st.pol[m[2]][m[1]]; return;
    }
    if ((m = /^create policy ([a-z_]+) on public\.([a-z_]+) (?:as permissive )?for ([a-z]+) to ([a-z_, ]+?)(?: using \((.+?)\))?(?: with check \((.+)\))?$/.exec(s))) {
      if (allowed.indexOf(m[2]) < 0 || st.pol[m[2]][m[1]]) { bad.push(s); return; }
      st.pol[m[2]][m[1]] = pol(m[3], m[4], m[5], m[6]); return;
    }
    if ((m = /^(grant|revoke) (.+?) on (?:table )?public\.([a-z_]+) (to|from) (.+)$/.exec(s))) {
      const t = m[3];
      if (allowed.indexOf(t) < 0 || (m[1] === 'grant') !== (m[4] === 'to')) { bad.push(s); return; }
      const roles = roleList(m[5]);
      if (roles.some(r => ROLES.indexOf(r) < 0)) { bad.push(s); return; }
      const cm = /^select \(([a-z_, ]+)\)$/.exec(m[2]);
      if (cm) {
        const cols = cm[1].split(',').map(x => x.trim());
        roles.forEach(r => cols.forEach(c => m[1] === 'grant' ? st.col[t][r].add(c) : st.col[t][r].delete(c)));
        return;
      }
      const privs = /^all( privileges)?$/.test(m[2]) ? ALL.slice() : m[2].split(',').map(x => x.trim());
      if (privs.some(p => ALL.indexOf(p) < 0)) { bad.push(s); return; }
      roles.forEach(r => privs.forEach(p => {
        if (m[1] === 'grant') st.tbl[t][r].add(p);
        else { st.tbl[t][r].delete(p); if (p === 'select') st.col[t][r].clear(); }
      }));
      return;
    }
    bad.push(s);
  });
  return bad;
}

/* ── Браузърът ── */
const stripComments = src => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');
function browserOffenders(files) {
  const out = [];
  Object.keys(files).forEach(f => {
    const src = stripComments(files[f]);
    TABLES.forEach(t => {
      if (new RegExp("\\b(sbPost|sbPostReturn|sbPatch|sbDelete|sbUpsert|kasaUpsert)\\(\\s*['\"]" + t + "['\"]").test(src)) out.push(f + ': запис ' + t);
      const ur = new RegExp("(/rest/v1/|API\\s*\\+\\s*['\"]/)" + t + '\\b', 'g'); let m;
      while ((m = ur.exec(src))) {
        const near = src.slice(m.index, m.index + 300);
        if (/method\s*:\s*['"](POST|PATCH|DELETE|PUT)/.test(near)) out.push(f + ': URL-запис ' + t);
      }
    });
    /* Касовите — и четене: колонният SELECT пада. */
    KASA.concat(['kasa_documents']).forEach(t => {
      if (new RegExp("\\b(sbGet|sbGetOk|reportGetAll)\\(\\s*['\"]" + t + "['\"]").test(src)) out.push(f + ': четене ' + t);
      if (new RegExp("(/rest/v1/|API\\s*\\+\\s*['\"]/)" + t + '\\b').test(src)) out.push(f + ': URL ' + t);
    });
    if (/\/storage\/v1\/object\/kasa-docs/.test(src)) out.push(f + ': URL /storage/v1/object/kasa-docs');
    if (/rpc\/catalog_set_sale_prices/.test(src)) out.push(f + ': rpc/catalog_set_sale_prices');
  });
  return out;
}

const GROUPS = [
  { key: 'А', up: 'kasa-3d-reports-schema.sql', down: 'kasa-3d-reports-schema-down.sql', tables: KASA },
  { key: 'Б', up: 'kasa-3d-docs-schema.sql', down: 'kasa-3d-docs-schema-down.sql', tables: ['kasa_documents'], storage: true },
  { key: 'В', up: 'spravochnici-3d-schema.sql', down: 'spravochnici-3d-schema-down.sql', tables: SPR },
  { key: 'Г', up: 'catalog-3d-schema.sql', down: 'catalog-3d-schema-down.sql', tables: ['product_catalog'] },
  { key: 'Г2', up: 'catalog-prices-execute-schema.sql', down: 'catalog-prices-execute-schema-down.sql', tables: [], fn: true },
];
/* Очакваното след миграцията на групата. */
function expect(g, st, fails) {
  const s0 = start();
  g.tables.forEach(t => {
    const wantTbl = KASA.indexOf(t) >= 0 || t === 'kasa_documents' ? '' : 'select';
    ['anon', 'authenticated'].forEach(r => {
      const got = Array.from(st.tbl[t][r]).sort().join(',');
      if (got !== wantTbl) fails.push(t + '/' + r + ': права ' + (got || 'нищо') + ' ≠ ' + (wantTbl || 'нищо'));
      if (st.col[t][r].size) fails.push(t + '/' + r + ': остава колонен SELECT ' + Array.from(st.col[t][r]).join(','));
    });
    const wantPol = wantTbl ? 'mirror_reader_select,portal_select' : Object.keys(s0.pol[t]).sort().join(',');
    if (Object.keys(st.pol[t]).sort().join(',') !== wantPol) fails.push(t + ': политики ' + Object.keys(st.pol[t]).sort().join(',') + ' ≠ ' + wantPol);
    Object.keys(st.pol[t]).forEach(p => { if (st.pol[t][p] !== s0.pol[t][p]) fails.push(t + '.' + p + ': дефиницията е пипната'); });
  });
  if (g.storage && Object.keys(st.storage).sort().join(',') !== 'mirror_reader_kasa_docs_read') fails.push('storage: ' + Object.keys(st.storage).join(','));
  if (g.fn && Array.from(st.fn).sort().join(',') !== 'postgres,service_role') fails.push('fn: ' + Array.from(st.fn).sort().join(','));
  TABLES.forEach(t => ['mirror_reader', 'service_role', 'postgres'].forEach(r => {
    if (Array.from(st.tbl[t][r]).sort().join(',') !== Array.from(s0.tbl[t][r]).sort().join(',')) fails.push(t + '/' + r + ': пипнат');
  }));
  if (!st.storage.mirror_reader_kasa_docs_read) fails.push('mirror_reader_kasa_docs_read изчезна');
  if (!st.fn.has('service_role')) fails.push('service_role изгуби EXECUTE');
}
function checkGroup(g, upRaw, downRaw) {
  const fails = [];
  const up = statements(upRaw), down = statements(downRaw);
  if (!up.length) fails.push('миграцията е празна');
  if (!down.length) fails.push('rollback-ът е празен');
  if (up.some(s => /^(alter|disable|delete|truncate|update|insert)\b/.test(s))) fails.push('структурна/разрушителна команда');
  if (up.concat(down).some(s => /mirror_reader/.test(s))) fails.push('mirror_reader е споменат');
  if (up.some(s => /^grant\b/.test(s) && !(g.fn && /to service_role$/.test(s)))) fails.push('grant в миграцията');
  const st = start();
  const badUp = run(st, up, g.tables, !!g.storage, !!g.fn);
  if (badUp.length) fails.push('неразпознати / извън групата: ' + badUp.join(' || '));
  expect(g, st, fails);
  const badDown = run(st, down, g.tables, !!g.storage, !!g.fn);
  if (badDown.length) fails.push('неразпознати в rollback-а: ' + badDown.join(' || '));
  const a = snap(st), b = snap(start());
  if (a !== b) {
    const al = a.split('\n'), bl = b.split('\n');
    fails.push('rollback ≠ отпреди: ' + al.filter((x, i) => x !== bl[i]).slice(0, 4).join(' ; '));
  }
  return fails;
}

const SRC = {};
GROUPS.forEach(g => { SRC[g.up] = read(g.up); SRC[g.down] = read(g.down); });
const FILES = {};
fs.readdirSync(ROOT).filter(f => /\.js$/.test(f)).forEach(f => { FILES[f] = read(f); });

section('1. Миграциите и rollback-ите — поотделно');
GROUPS.forEach(g => {
  ok(g.key + ': ' + g.up + ' съществува', !!SRC[g.up]);
  ok(g.key + ': ' + g.down + ' съществува', !!SRC[g.down]);
  const f = checkGroup(g, SRC[g.up], SRC[g.down]);
  ok(g.key + ': чисто — очакваното след миграцията, останалите непокътнати, rollback = отпреди', f.length === 0, f.join(' | '));
});

section('2. Последователно А → Б → В → Г → Г2 и обратно');
{
  const st = start(), all = TABLES;
  let bad = [];
  GROUPS.forEach(g => { bad = bad.concat(run(st, statements(SRC[g.up]), all, true, true)); });
  ok('всички команди разпознати', bad.length === 0, bad.join(' || '));
  ['anon', 'authenticated'].forEach(r => {
    ok(r + ': касовите шест — нищо', KASA.concat(['kasa_documents']).every(t => !st.tbl[t][r].size && !st.col[t][r].size));
    ok(r + ': справочниците и каталогът — само SELECT', SPR.concat(['product_catalog']).every(t => Array.from(st.tbl[t][r]).join(',') === 'select'));
  });
  ok('нито една таблица с a / w / d за anon / authenticated', TABLES.every(t => ['anon', 'authenticated'].every(r => ['insert', 'update', 'delete'].every(p => !st.tbl[t][r].has(p)))));
  GROUPS.slice().reverse().forEach(g => { bad = bad.concat(run(st, statements(SRC[g.down]), all, true, true)); });
  ok('обратният ред връща точно началното', snap(st) === snap(start()));
}

section('3. Браузърът');
ok('прегледани са .js файловете на портала (поне 30)', Object.keys(FILES).length >= 30, Object.keys(FILES).length);
const offenders = browserOffenders(FILES);
ok('0 записа в 14-те таблици, 0 четения на касовите с публичния ключ, 0 kasa-docs POST, 0 rpc', offenders.length === 0, offenders.join(' ; '));
/* Четенето на справочниците и каталога ОСТАВА — затова SELECT не пада. */
['order_restrictions', 'bulletin_promotions', 'warranty_entries', 'product_catalog'].forEach(t => {
  ok(t + ': браузърът още чете (SELECT трябва да остане)', Object.keys(FILES).some(f => new RegExp("\\b(sbGet|sbGetOk)\\(\\s*'" + t + "'").test(FILES[f])));
});
ok('kasa-docs.js качва през подписан адрес (PUT)', /method:\s*'PUT'/.test(FILES['kasa-docs.js'] || ''));

section('4. Огледалото чете с mirror_reader');
const mirror = read('tools/mirror-key/mirror-tables.txt').replace(/\r/g, '').split('\n').map(s => s.trim());
TABLES.forEach(t => ok(t + ' е в mirror-tables.txt', mirror.indexOf(t) >= 0));

section('5. Мутации — всяка трябва да падне');
const swap = (s, a, b) => { if (s.indexOf(a) < 0) throw new Error('мутацията не намира: ' + a); return s.replace(a, b); };
const G = k => GROUPS.find(g => g.key === k);
const withFile = (f, src) => Object.assign({}, FILES, { [f]: (FILES[f] || '') + '\n' + src });
const MUT = [
  /* „revoke all“ маха и колонните права (семантика на Postgres), затова
     колонният ред е подсигуровка — дефект е само ако и таблицата е без select. */
  ['А: kasa_glavna — revoke insert, update и без колонния revoke', () => checkGroup(G('А'), swap(swap(SRC[G('А').up], 'revoke select (date, id, status, store_name) on public.kasa_glavna from anon, authenticated;', ''), 'revoke all on public.kasa_glavna', 'revoke insert, update on public.kasa_glavna'), SRC[G('А').down])],
  ['А: kasa_reports — revoke само от anon', () => checkGroup(G('А'), swap(SRC[G('А').up], 'revoke all on public.kasa_reports from anon, authenticated;', 'revoke all on public.kasa_reports from anon;'), SRC[G('А').down])],
  ['А: rollback без select (id) на kasa_storno', () => checkGroup(G('А'), SRC[G('А').up], swap(SRC[G('А').down], 'grant select (id) on public.kasa_storno to anon, authenticated;', ''))],
  ['А: revoke и от mirror_reader', () => checkGroup(G('А'), swap(SRC[G('А').up], 'on public.kasa_zoborot from anon, authenticated;', 'on public.kasa_zoborot from anon, authenticated, mirror_reader;'), SRC[G('А').down])],
  ['Б: без drop на kasa_docs_upload', () => checkGroup(G('Б'), swap(SRC[G('Б').up], 'drop policy kasa_docs_upload on storage.objects;', ''), SRC[G('Б').down])],
  ['Б: rollback с политика за authenticated', () => checkGroup(G('Б'), SRC[G('Б').up], swap(SRC[G('Б').down], 'for insert to anon with', 'for insert to anon, authenticated with'))],
  ['В: revoke и на select (четенето пада)', () => checkGroup(G('В'), swap(SRC[G('В').up], 'revoke insert, update, delete, truncate, references, trigger on public.warranty_entries', 'revoke select, insert, update, delete, truncate, references, trigger on public.warranty_entries'), SRC[G('В').down])],
  ['В: drop и на portal_select', () => checkGroup(G('В'), SRC[G('В').up] + '\ndrop policy portal_select on public.order_restrictions;', SRC[G('В').down])],
  ['В: забравен drop portal_update на warranty_templates', () => checkGroup(G('В'), swap(SRC[G('В').up], 'drop policy portal_update on public.warranty_templates;', ''), SRC[G('В').down])],
  ['В: rollback без portal_delete на warranty_entries', () => checkGroup(G('В'), SRC[G('В').up], swap(SRC[G('В').down], 'create policy portal_delete on public.warranty_entries for delete to anon, authenticated using (true);', ''))],
  ['В: rollback връща delete и на bulletin_promotions', () => checkGroup(G('В'), SRC[G('В').up], swap(SRC[G('В').down], 'grant insert, update on public.bulletin_promotions', 'grant insert, update, delete on public.bulletin_promotions'))],
  ['В: команда за таблица извън групата', () => checkGroup(G('В'), SRC[G('В').up] + '\nrevoke insert on public.kasa_reports from anon;', SRC[G('В').down])],
  ['Г: без revoke на delete', () => checkGroup(G('Г'), swap(SRC[G('Г').up], 'revoke insert, update, delete,', 'revoke insert, update,'), SRC[G('Г').down])],
  ['Г2: EXECUTE не е отнет от public', () => checkGroup(G('Г2'), swap(SRC[G('Г2').up], 'from public, anon, authenticated;', 'from anon, authenticated;'), SRC[G('Г2').down])],
  ['браузър: sbPatch(warranty_entries)', () => browserOffenders(withFile('reference.js', "sbPatch('warranty_entries','id=eq.1',{});"))],
  ['браузър: sbGet(kasa_reports)', () => browserOffenders(withFile('today.js', "sbGet('kasa_reports','select=id');"))],
  ['браузър: fetch POST към product_catalog', () => browserOffenders(withFile('admin.js', "fetch(API+'/product_catalog',{method:'POST',headers:H,body:'[]'});"))],
  ['браузър: POST в /storage/v1/object/kasa-docs', () => browserOffenders(withFile('kasa-docs.js', "fetch(SB_URL+'/storage/v1/object/kasa-docs/x.pdf',{method:'POST'});"))],
  ['браузър: rpc/catalog_set_sale_prices', () => browserOffenders(withFile('admin.js', "fetch(API+'/rpc/catalog_set_sale_prices',{method:'POST'});"))],
];
MUT.forEach(([name, fn]) => {
  let r; try { r = fn(); } catch (e) { ok('мутация „' + name + '“ се прилага', false, e.message); return; }
  ok('мутация „' + name + '“ пада', r.length > 0);
});

report();
