/* ВЕЧЕРНИЯТ ОБОРОТ — ОНЛАЙН МАГАЗИНЪТ (send-oborot-report v16, сесия
   online-oborot-2, 08.12.2026; Теодор, решение на Тенчо 06.12).

   Зарежда РЕАЛНИЯ supabase/functions/send-oborot-report/index.ts (типовете
   махнати с node:module.stripTypeScriptTypes) във vm със стъбове за Deno и
   fetch и вика истинския Deno.serve handler. REST стъбът филтрира по
   date=eq / gte / lte от адреса — тоест проверява и какво функцията пита.
   Браузърно копие на писмото няма (търсено 08.12.2026: daily-turnover.js,
   report.js, admin.js — само извикване на функцията), затова тест за синхрон
   не е нужен.

     1. Обхват „всички“ (dry_run): ред „🛒 Онлайн магазин“ под обектите с
        % спрямо преди седмица и петте бройки; ОБЩО и „общ оборот“ с онлайн;
        средният чек — само по обектите; „От началото на месеца“ и предният
        месец с онлайн; темата с онлайн; заявката към online_turnover.
     2. Блокът „спрямо 2025“: BGN → EUR (÷ 1,95583), текущият месец до датата
        срещу същите дни на 2025, натрупване, месец без 2025 → „—“ без %.
     3. Ден без запис → „не е подал оборот“ и в „Не са подали“, не 0.
     4. Празен оборот с бройки → оборотът „—“, бройките се виждат, не е в
        „Не са подали“, ОБЩО без него.
     5. Писмата по обхват (истинско пращане към стъба): „всички“ — с онлайн;
        „assigned“ — без ред, без ОБЩО с онлайн, без блока, темата без онлайн.
     6. online_turnover не се чете → писмото тръгва, „данните не се заредиха“.
     7. Спад над 25% и бележката на онлайн — в „Изисква внимание“.

   МУТАЦИИ (ръчно, 08.12.2026 — всяка чупи поне една проверка, после върната):
     М1 onlineEur: без `/ BGN_PER_EUR` → пада „януари 2025 = 1 000“.
     М2 onlineIn: без `scopeLabel === 'all' &&` → пада „assigned — без онлайн“.
     М3 onlineYearTable: `last = p(m) + '-31'` и за текущия месец → пада
        „декември 2025 само до 08.12“.
     М4 buildHtml: `const total = storeTotal` → пада „ОБЩО = обекти + онлайн“.
     М5 buildHtml: махнат `missing.push(onRow)` → пада „в Не са подали“.

   Пускане:  node tests/oborot-online-mail.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const nodeModule = require('node:module');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { ok, section, report } = H;

const ROOT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..');
const SRC = fs.readFileSync(path.join(ROOT, 'supabase/functions/send-oborot-report/index.ts'), 'utf8');
/* _shared/session.ts + caller.ts — във vm импортите ги няма, слагаме ги отпред. */
const SHARED = ['session.ts', 'caller.ts'].map(f => fs.readFileSync(path.join(ROOT, 'supabase/functions/_shared', f), 'utf8')
  .replace(/^import\s.*$/mg, '').replace(/^export /mg, '')).join('\n');
const _w = process.emitWarning; process.emitWarning = function () {};
const JS = nodeModule.stripTypeScriptTypes(SHARED + SRC.replace(/^import\s.*$/mg, ''));
process.emitWarning = _w;
const clone = x => JSON.parse(JSON.stringify(x));
/* toLocaleString('bg-BG') дава интервал без пренасяне — сравняваме без интервали */
const flat = s => String(s).replace(/[\s  ]/g, '');
const text = html => String(html).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');

const DATE = '2026-12-08';            /* вторник; преди седмица — 01.12 */
const USERS = [
  { store_name: 'Троян', display_name: 'Обект Троян', email: 'tr@temax.bg', role: 'manager', active: true, assigned_stores: null, oborot_report: null },
  { store_name: 'Враца', display_name: 'Обект Враца', email: 'vr@temax.bg', role: 'manager', active: true, assigned_stores: null, oborot_report: null },
  { store_name: 'Централен офис', display_name: 'Теодор', email: 'all@temax.bg', role: 'accounting', active: true, assigned_stores: null, oborot_report: 'all' },
  { store_name: 'Централен офис', display_name: 'Регионален', email: 'reg@temax.bg', role: 'manager', active: true, assigned_stores: ['Троян'], oborot_report: 'assigned' }
];
const DT = (store, date, total, extra) => Object.assign({ store_name: store, date, total_turnover: total, cash_turnover: total * 0.6,
  card_turnover: total * 0.4, bank_turnover: 0, customers: 100, note: null, created_by: 'x', created_at: date + 'T18:00:00Z' }, extra || {});
const DAILY = [
  DT('Троян', DATE, 10000),            /* Враца не е подала */
  DT('Троян', '2026-12-01', 8000),
  DT('Троян', '2026-12-02', 5000),
  DT('Троян', '2026-11-03', 20000),
  DT('Троян', '2026-12-07', 9000)
];
const ON = (date, cur, t, extra) => Object.assign({ date, currency: cur, turnover: t, invoices: 131, ki_returns_cod: 19,
  refused_cod: 1, unconfirmed: 0, complaints: 0, note: null }, extra || {});
const ONLINE = () => [
  ON('2025-01-10', 'BGN', 1955.83),     /* 1 000 € */
  ON('2025-11-10', 'BGN', 9779.15),     /* 5 000 € */
  ON('2025-12-05', 'BGN', 3911.66),     /* 2 000 € — в същите дни */
  ON('2025-12-20', 'BGN', 19558.3),     /* 10 000 € — СЛЕД 08.12, не влиза */
  ON('2026-01-15', 'EUR', 1500),
  ON('2026-03-03', 'EUR', 800),         /* март 2025 — няма */
  ON('2026-11-05', 'EUR', 3000),        /* в предния месец до 08.11 */
  ON('2026-11-20', 'EUR', 7000),
  ON('2026-12-01', 'EUR', 5000),        /* преди седмица */
  ON('2026-12-02', 'EUR', 1000),
  ON(DATE, 'EUR', 6000)
];

function q(url, key) {
  const out = []; const re = new RegExp('[?&]' + key + '=([a-z]+)\\.([^&]+)', 'g'); let m;
  while ((m = re.exec(url))) out.push([m[1], decodeURIComponent(m[2])]);
  return out;
}
function load(tables, opts) {
  opts = opts || {};
  const posts = [], gets = [];
  let handler = null;
  const ctx = {
    Response, console: { log() {}, warn() {}, error() {} }, Intl, JSON, Math, Object, Array, String, Number, Promise, Date,
    encodeURIComponent, setTimeout, RegExp, isFinite, crypto, TextEncoder, TextDecoder, Uint8Array, btoa, atob,
    Deno: { env: { get: k => (k === 'SUPABASE_URL' ? 'https://x.supabase.co' : 'KEY') }, serve: fn => { handler = fn; } },
    fetch: (url, init) => {
      init = init || {};
      if ((init.method || 'GET') === 'POST') {
        posts.push({ url, body: JSON.parse(init.body) });
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}) });
      }
      gets.push(url);
      const t = (/\/rest\/v1\/([a-z_]+)/.exec(url) || [])[1];
      if (t === 'online_turnover' && opts.onlineFail) {
        return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ message: 'boom' }) });
      }
      let rows = clone(tables[t] || []);
      q(url, 'date').forEach(([op, v]) => {
        rows = rows.filter(r => op === 'eq' ? r.date === v : op === 'gte' ? r.date >= v : op === 'lte' ? r.date <= v : true);
      });
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(rows) });
    }
  };
  vm.createContext(ctx);
  vm.runInContext(JS, ctx, { filename: 'send-oborot-report.js' });
  const call = async body => (await handler({ method: 'POST', headers: new Headers({ Authorization: 'Bearer KEY' }), json: () => Promise.resolve(body) })).json();
  return { ctx, call, posts, gets };
}
const T = (online) => ({ daily_turnover: DAILY, users: USERS, client_orders: [], online_turnover: online || ONLINE() });

/* Редовете на таблицата по месеци → { 'декември': ['2 000', '12 000', ...] } */
function yearRows(html) {
  const i = html.indexOf('спрямо 2025');
  if (i < 0) return {};
  const part = html.slice(i, html.indexOf('</table>', i));
  const out = {};
  part.split('<tr').slice(2).forEach(tr => {
    const cells = tr.split('<td').slice(1).map(c => text('<td' + c).replace(/\s+/g, ' ').trim());
    if (cells.length) out[cells[0].split(' ')[0]] = cells.slice(1).map(flat).concat([cells[0]]);
  });
  return out;
}

(async function run() {
  section('1. Обхват „всички“ — редът, ОБЩО, месецът, темата');
  {
    const L = load(T());
    const r = await L.call({ dry_run: true, date: DATE });
    const h = r.html || '';
    ok('dry_run ok', r.ok === true && r.dry_run === true, JSON.stringify(r).slice(0, 200));
    ok('заявката към online_turnover: от 01.01.2025 до датата',
      L.gets.some(u => /online_turnover\?select=date,currency,turnover,invoices,ki_returns_cod,refused_cod,unconfirmed,complaints,note&date=gte\.2025-01-01&date=lte\.2026-12-08/.test(u)),
      L.gets.filter(u => /online/.test(u)).join(' | '));
    const row = (h.match(/<tr id="online-row">[\s\S]*?<\/tr>/) || [''])[0];
    ok('ред „🛒 Онлайн магазин“ с 6 000,00', /🛒 Онлайн магазин/.test(row) && flat(text(row)).indexOf('6000,00') >= 0, text(row));
    ok('% спрямо преди седмица (01.12: 5 000) → +20%', /\+20%/.test(text(row)), text(row));
    const counts = (h.match(/<tr id="online-counts"[\s\S]*?<\/tr>/) || [''])[0];
    ok('петте бройки под реда',
      text(counts).trim() === 'бр. фактури 131 · КИ/върнати НП 19 · отказани НП 1 · непотвърдени 0 · рекламации 0', text(counts).trim());
    const iStore = h.indexOf('>Троян'), iOn = h.indexOf('id="online-row"'), iTot = h.indexOf('>ОБЩО<');
    ok('редът е под обектите и над ОБЩО', iStore > 0 && iOn > iStore && iTot > iOn, [iStore, iOn, iTot].join(','));
    const tot = h.slice(iTot, h.indexOf('</tr>', iTot));
    ok('ОБЩО = обекти + онлайн = 16 000,00', flat(text(tot)).indexOf('16000,00') >= 0, text(tot));
    ok('ОБЩО: среден чек само по обектите (10 000 / 100 = 100,00)', flat(text(tot)).indexOf('100100,00') >= 0, text(tot));
    ok('ОБЩО: % спрямо преди седмица с онлайн ((10000+6000)/(8000+5000) → +23,1%)', /\+23,1%/.test(tot), text(tot));
    ok('„общ оборот“ — 16 000 EUR', flat(text(h)).indexOf('16000EURобщоборот') >= 0);
    ok('частта „онлайн“ в разбивката (6 000 EUR, 38%)', flat(text(h)).indexOf('онлайн6000EUR38%') >= 0, flat(text(h)).slice(flat(text(h)).indexOf('вброй'), flat(text(h)).indexOf('вброй') + 80));
    ok('„Подали“ брои само обектите (1 от 2)', /Подали: <b[^>]*>1 от 2<\/b> обекта/.test(h));
    const m = text(h.slice(h.indexOf('От началото на месеца'), h.indexOf('спрямо 2025')));
    ok('месецът: 32 000 обекти + 12 000 онлайн = 44 000', flat(m).indexOf('01.12–08.12:44000EUR') >= 0, m);
    ok('месецът: „в т.ч. онлайн 12 000“', flat(m).indexOf('вт.ч.онлайн12000EUR') >= 0, m);
    ok('предният месец: 20 000 + 3 000 (до 08.11) = 23 000 → +91,3%', flat(m).indexOf('01.11–08.11:23000EUR') >= 0 && /\+91,3%/.test(m), m);
    ok('темата — с онлайн (16 000)', flat(r.subject).indexOf('16000EUR') >= 0, r.subject);
  }

  section('2. Блокът „🛒 Онлайн магазин спрямо 2025“');
  {
    const L = load(T());
    const h = (await L.call({ dry_run: true, date: DATE })).html;
    const y = yearRows(h);
    ok('заглавие „🛒 Онлайн магазин спрямо 2025“', /🛒 Онлайн магазин спрямо 2025/.test(h));
    ok('блокът е под „От началото на месеца“', h.indexOf('спрямо 2025') > h.indexOf('От началото на месеца'));
    ok('колоните: Месец | 2025 | 2026 | % | натрупано 2025 | натрупано 2026 | %',
      /Месец<\/th>.*2025<\/th>.*2026<\/th>.*%<\/th>.*натрупано 2025<\/th>.*натрупано 2026<\/th>.*%<\/th>/.test(h));
    ok('месеци януари … декември (12 реда)', Object.keys(y).length === 12 && y['януари'] && y['декември'], Object.keys(y).join(','));
    ok('януари 2025 = 1 000 (1 955,83 лв ÷ 1,95583)', y['януари'][0] === '1000', JSON.stringify(y['януари']));
    ok('януари 2026 = 1 500, % = +50%', y['януари'][1] === '1500' && y['януари'][2] === '+50%', JSON.stringify(y['януари']));
    ok('февруари — без данни и в двете → „—“, без %', y['февруари'][0] === '—' && y['февруари'][1] === '—' && y['февруари'][2] === '—', JSON.stringify(y['февруари']));
    ok('март — няма 2025 → „—“ и без %, 2026 = 800', y['март'][0] === '—' && y['март'][1] === '800' && y['март'][2] === '—', JSON.stringify(y['март']));
    ok('ноември 2025 = 5 000, 2026 = 10 000 (целият месец), +100%', y['ноември'][0] === '5000' && y['ноември'][1] === '10000' && y['ноември'][2] === '+100%', JSON.stringify(y['ноември']));
    ok('декември 2025 само до 08.12 (2 000, не 12 000)', y['декември'][0] === '2000', JSON.stringify(y['декември']));
    ok('декември 2026 до 08.12 = 12 000, +500%', y['декември'][1] === '12000' && y['декември'][2] === '+500%', JSON.stringify(y['декември']));
    ok('редът на декември е отбелязан „до 08.12“', /до 08\.12/.test(y['декември'][6]), y['декември'][6]);
    ok('натрупано 2025 до 08.12 = 1 000 + 5 000 + 2 000 = 8 000', y['декември'][3] === '8000', JSON.stringify(y['декември']));
    ok('натрупано 2026 до 08.12 = 24 300, +203,8%', y['декември'][4] === '24300' && y['декември'][5] === '+203,8%', JSON.stringify(y['декември']));
    ok('натрупано след март: 2025 = 1 000, 2026 = 2 300, +130%', y['март'][3] === '1000' && y['март'][4] === '2300' && y['март'][5] === '+130%', JSON.stringify(y['март']));
    ok('закръгляне само при показване (2 × 977,915 лв → 1 000, не 999,99)',
      yearRows((await load(T([ON('2025-01-10', 'BGN', 977.915), ON('2025-01-13', 'BGN', 977.915), ON(DATE, 'EUR', 1)])).call({ dry_run: true, date: DATE })).html)['януари'][0] === '1000');
    ok('клетките се пречупват (overflow-wrap) — като minusi-mail-shir',
      (h.slice(h.indexOf('спрямо 2025')).match(/<td[^>]*overflow-wrap:anywhere;word-break:break-word;/g) || []).length >= 7 * 12);
    ok('в таблицата няма nowrap', h.slice(h.indexOf('спрямо 2025'), h.indexOf('</table>', h.indexOf('спрямо 2025'))).indexOf('nowrap') < 0);
    const jan = yearRows((await load(T()).call({ dry_run: true, date: '2026-01-13' })).html);
    ok('писмо през януари: само един ред, „до 13.01“, 2025 до 13.01 (1 000), 2026 = —',
      Object.keys(jan).length === 1 && jan['януари'][0] === '1000' && jan['януари'][1] === '—' && /до 13\.01/.test(jan['януари'][6]), JSON.stringify(jan));
  }

  section('3. Ден без запис — „не е подал оборот“, не 0');
  {
    const L = load(T());
    const r = await L.call({ dry_run: true, date: '2026-12-07' });
    const h = r.html;
    const row = (h.match(/<tr id="online-row"[\s\S]*?<\/tr>/) || [''])[0];
    ok('редът: „не е подал оборот“ (жълт, като обект)', /не е подал оборот/.test(row) && /#FFFBEB/.test(row), text(row));
    ok('без бройки', h.indexOf('id="online-counts"') < 0);
    ok('в „Не са подали оборот“', /Не са подали оборот:<\/b> [^<]*🛒 Онлайн магазин/.test(h), (h.match(/Не са подали оборот:<\/b>[^<]*/) || [''])[0]);
    const tot = h.slice(h.indexOf('>ОБЩО<'), h.indexOf('</tr>', h.indexOf('>ОБЩО<')));
    ok('ОБЩО — само обектите (9 000,00)', flat(text(tot)).indexOf('9000,00') >= 0 && flat(text(tot)).indexOf('15000') < 0, text(tot));
    ok('темата — 9 000', flat(r.subject).indexOf('9000EUR') >= 0, r.subject);
  }

  section('4. Празен оборот с бройки');
  {
    const data = ONLINE().map(x => x.date === DATE ? Object.assign(x, { turnover: null, invoices: 7 }) : x);
    const h = (await load(T(data)).call({ dry_run: true, date: DATE })).html;
    const row = (h.match(/<tr id="online-row">[\s\S]*?<\/tr>/) || [''])[0];
    ok('редът е показан (не „не е подал“)', row && !/не е подал/.test(row), text(row));
    ok('оборотът „—“, % „—“', (text(row).match(/—/g) || []).length === 2, text(row));
    ok('бройките се виждат (бр. фактури 7)', /бр\. фактури 7 ·/.test(h));
    ok('не е в „Не са подали оборот“', !/Не са подали оборот:<\/b>[^<]*Онлайн/.test(h));
    const tot = h.slice(h.indexOf('>ОБЩО<'), h.indexOf('</tr>', h.indexOf('>ОБЩО<')));
    ok('ОБЩО = само обектите (10 000,00)', flat(text(tot)).indexOf('10000,00') >= 0, text(tot));
    ok('без „онлайн“ в разбивката', !/>онлайн </.test(h) && h.indexOf('онлайн <b') < 0);
  }

  section('5. Писмата по обхват — истинско пращане към стъба');
  {
    const L = load(T());
    const r = await L.call({ date: DATE });
    const mails = L.posts.filter(p => /resend-email/.test(p.url));
    const all = mails.find(p => p.body.to[0] === 'all@temax.bg');
    const reg = mails.find(p => p.body.to[0] === 'reg@temax.bg');
    ok('две писма (all + assigned)', mails.length === 2 && all && reg, JSON.stringify(r));
    ok('„всички“ — с реда, блока и темата с онлайн', all && /id="online-row"/.test(all.body.html) && /спрямо 2025/.test(all.body.html) && flat(all.body.subject).indexOf('16000EUR') >= 0);
    ok('assigned — без ред „Онлайн магазин“ и без блока', reg && reg.body.html.indexOf('Онлайн магазин') < 0 && reg.body.html.indexOf('спрямо 2025') < 0);
    const tot = reg ? reg.body.html.slice(reg.body.html.indexOf('>ОБЩО<'), reg.body.html.indexOf('</tr>', reg.body.html.indexOf('>ОБЩО<'))) : '';
    ok('assigned — ОБЩО само Троян (10 000,00)', flat(text(tot)).indexOf('10000,00') >= 0, text(tot));
    ok('assigned — темата без онлайн (10 000)', reg && flat(reg.body.subject).indexOf('10000EUR') >= 0, reg && reg.body.subject);
    ok('assigned — без „онлайн“ в разбивката', reg && reg.body.html.indexOf('онлайн <b') < 0);
    const L2 = load(T());
    await L2.call({ date: DATE, to: ['x@temax.bg'] });
    const one = L2.posts.find(p => /resend-email/.test(p.url));
    ok('{"to":[...]} — писмото е „всички“, с онлайн', one && /id="online-row"/.test(one.body.html) && flat(one.body.subject).indexOf('16000EUR') >= 0);
  }

  section('6. online_turnover не се зарежда');
  {
    const L = load(T(), { onlineFail: true });
    const r = await L.call({ dry_run: true, date: DATE });
    ok('писмото се сглобява', r.ok === true && /ОБЩО/.test(r.html));
    ok('редът: „данните не се заредиха“', /<tr id="online-row"[^>]*>[\s\S]*?данните не се заредиха/.test(r.html));
    ok('блокът: „данните не се заредиха“', /спрямо миналата година — данните не се заредиха/.test(r.html));
    ok('не е в „Не са подали“', !/Не са подали оборот:<\/b>[^<]*Онлайн/.test(r.html));
    ok('темата — само обектите', flat(r.subject).indexOf('10000EUR') >= 0, r.subject);
  }

  section('7. Спад над 25% и бележката на онлайн');
  {
    const data = ONLINE().map(x => x.date === '2026-12-01' ? Object.assign(x, { turnover: 10000 })
      : x.date === DATE ? Object.assign(x, { note: 'Куриерът <не> дойде' }) : x);
    const h = (await load(T(data)).call({ dry_run: true, date: DATE })).html;
    ok('„Спад над 25%“ — 🛒 Онлайн магазин (−40%)', /Спад над 25%:<\/b>[^<]*🛒 Онлайн магазин \(-40%\)/.test(h), (h.match(/Спад над 25%:<\/b>[^<]*/) || [''])[0]);
    ok('бележката — 💬 и екранирана', /💬 <b>🛒 Онлайн магазин:<\/b> Куриерът &lt;не&gt; дойде/.test(h));
  }

  section('8. Бележката v16 в началото на функцията');
  ok('v16 е над v15', SRC.indexOf('v16 (08.12.2026') > 0 && SRC.indexOf('v16 (08.12.2026') < SRC.indexOf('v15 (12.11.2026'));

  report();
})().catch(e => { console.error(e); process.exit(1); });
