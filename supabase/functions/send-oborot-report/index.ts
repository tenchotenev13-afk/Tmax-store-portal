import { type Caller, DENIED, identifyCaller } from '../_shared/caller.ts';

/* send-oborot-report — вечерният имейл с оборота.

   v17 (22.12.2026, сесия anon-dostap-opis) — функцията проверява кой я вика
      (oborotAllowed): service ключ и крон с x-cron-key — всичко; admin с пропуск —
      всичко; accounting — само recipients_only; с публичния ключ — нищо, освен
      празно тяло в часа на крон 14 (20:00–20:59 София), и то само докато
      секретът CRON_KEY не е зададен. Писмото и получателите не са пипани.

   v16 (08.12.2026, сесия online-oborot-2; Теодор, решение на Тенчо 06.12) —
      онлайн магазинът (online_turnover, чете се със service ключа):
      1) ред „🛒 Онлайн магазин“ под обектите — оборотът + % спрямо същия ден
         преди седмица, под него петте бройки; влиза в ОБЩО, в „общ оборот“ и
         в „От началото на месеца“ (и в сравнението с предния месец). Без запис
         за деня → като обект без оборот („не е подал оборот“, не 0); празен
         оборот с бройки → оборотът „—“, бройките се виждат. Средният чек е
         само по обектите (онлайн няма клиенти в сводката).
      2) блок „🛒 Онлайн магазин спрямо <година−1>“ по месеци с натрупване;
         лева (currency BGN) ÷ 1,95583; текущият месец — до датата на писмото
         срещу същите дни на миналата година.
      И двете — САМО в писмата с обхват „всички“ (scopeLabel 'all'); в личните
      копия по обекти онлайн магазинът не влиза. Браузърно копие на писмото няма.
      Грешка при четенето на online_turnover не спира писмото — вместо реда и
      блока стои „не се зареди“.

   v15 (12.11.2026) — ЕДНО нещо: CORS. OPTIONS → 200 и CORS заглавките на всеки
      отговор (таблицата „📋 Кой какво получава“ вика функцията от браузъра).
      Логиката не е пипана.

   v14 (12.11.2026) — ЕДНО нещо: {"recipients_only":true} (Теодор 11.11, етап 2б,
      таблицата „📋 Кой какво получава“). Изборът е изнесен в oborotStoresFromUsers
      и oborotRecipientPlan — същите правила като досега (users.oborot_report
      'all' / 'assigned', активни, с имейл; 'assigned' без нито един обект от
      списъка → не праща). Режимът чете само users, не събира оборот и не праща.
   Крон: 45 17 * * * (UTC) = 20:45 лятно / 19:45 зимно софийско време.

   Чете САМО daily_turnover (вечерната сводка), НЕ kasa_reports — истинската
   каса се попълва на следващия ден и не е налична вечерта.

   ТРИ НАЧИНА НА ПЛАЩАНЕ: в брой, с карта и по банка. Банковото плащане
   се отразява в деня, в който е ПОЛУЧЕНО, и влиза в общия оборот за деня.
   Колоната "Банка" се показва САМО ако поне един обект има ненулева
   стойност — при обичаен ден писмото изглежда както преди.

   РАЗМИНАВАНЕ (25.08.2026): общият оборот може да не се връзва със сбора
   от трите начина на плащане по законна причина — напр. клиент плаща по
   банка, а касиерът маркира продажбата като "в брой". Затова записът НЕ се
   блокира, а разминаването се ПОКАЗВА в "Изисква внимание" — прозрачност
   вместо предотвратяване. Базата блокира само над 50% от оборота, тоест
   изместената десетична точка (≈ 99%).

   ВАЛУТА: EUR. От 1 януари 2026 официалната валута в България е еврото.

   ОБЕКТИ: списъкът се вади от users (уникални store_name), а не от stores.
   Пазарджик и Сервиз Троян са ИЗРИЧНО в списъка с изключения, а не
   отпадат "защото нямат акаунт" — ако Сервиз Троян получи акаунт за
   гаранциите, не трябва да се появи тук.

   Получатели: users.oborot_report — 'all' | 'assigned' | NULL.

   Тяло на заявката (всичко по избор):
     { "date": "2026-08-19" }  — друга дата вместо днешната (за проба)
     { "dry_run": true }       — връща HTML-а, без да праща имейл
     { "to": ["a@b.bg"] }      — праща само на този адрес, игнорира базата
     { "recipients_only": true } — само кой би получил (general [] / personal),
                                   без данни за оборота, без писмо
*/

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const REST = SUPABASE_URL + '/rest/v1/';
const PORTAL_URL = 'https://tenchotenev13-afk.github.io/Tmax-store-portal/';
const CUR = 'EUR';

/* CORS (12.11.2026) — порталът вика функцията от браузъра (Администрация →
   Известия: „📋 Кой какво получава“, „📤 Изпрати сега“). Без тях preflight-ът
   пада и fetch дава „Failed to fetch“. Същият модел като в bulletin-notify. */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization, x-client-info, apikey',
};

/* Праг, над който разминаването се отчита в имейла. По-ниско от прага
   в базата (50%) — базата блокира само типографски грешки, а имейлът
   показва всяко разминаване над един евро, за да се вижда. */
const MISMATCH_MIN = 1;

function sbGet(t: string, q?: string) {
  return fetch(REST + t + (q ? '?' + q : ''), {
    headers: { 'apikey': SERVICE_KEY, 'Authorization': 'Bearer ' + SERVICE_KEY }
  }).then(function (r) { return r.json(); });
}

function sofiaToday(): string {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Sofia', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date());
  const g = (t: string) => (p.find(x => x.type === t) || { value: '' }).value;
  return g('year') + '-' + g('month') + '-' + g('day');
}
function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function firstOfMonth(iso: string): string { return iso.slice(0, 7) + '-01'; }
function prevMonthSameDay(iso: string) {
  const y = +iso.slice(0, 4), m = +iso.slice(5, 7), d = +iso.slice(8, 10);
  const pm = m === 1 ? 12 : m - 1;
  const py = m === 1 ? y - 1 : y;
  const last = new Date(Date.UTC(py, pm, 0)).getUTCDate();
  const dd = Math.min(d, last);
  const p = (n: number) => String(n).padStart(2, '0');
  return { from: py + '-' + p(pm) + '-01', to: py + '-' + p(pm) + '-' + p(dd) };
}

function esc(s: any) {
  return s === 0 ? '0' : (s ? String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : '—');
}
function money(n: number) {
  return (Math.round(n * 100) / 100).toLocaleString('bg-BG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function money0(n: number) {
  return Math.round(n).toLocaleString('bg-BG');
}
function pctDiff(cur: number, prev: number): number | null {
  if (!prev) return null;
  return Math.round((cur - prev) / prev * 1000) / 10;
}
function diffHtml(d: number | null) {
  if (d === null) return '<span style="color:#9CA3AF;">—</span>';
  const c = d > 0 ? '#2F9E5C' : d < 0 ? '#C0392B' : '#94a3b8';
  const s = d > 0 ? '+' : '';
  return '<span style="color:' + c + ';font-weight:700;">' + s + String(d).replace('.', ',') + '%</span>';
}

const REPORT_EXCLUDED_STORES = [
  'Централен офис',
  'Логистичен склад Добрич',
  'Логистичен склад Търговище',
  'Пазарджик',
  'Сервиз Троян'
];
function isReportableStore(name: string) {
  return !!name && REPORT_EXCLUDED_STORES.indexOf(name) < 0;
}

const STICKY = ['done', 'refused', 'postponed', 'approved', 'arrived', 'sent', 'processed'];
function isOverdue(o: any, todayISO: string) {
  if (STICKY.indexOf(o.status) >= 0) return false;
  if (!o.delivery) return false;
  return String(o.delivery).slice(0, 10) < todayISO;
}

const DAY_BG = ['неделя', 'понеделник', 'вторник', 'сряда', 'четвъртък', 'петък', 'събота'];
function weekdayBg(iso: string) { return DAY_BG[new Date(iso + 'T12:00:00Z').getUTCDay()]; }
function shortDate(iso: string) { return iso.slice(8, 10) + '.' + iso.slice(5, 7); }
function dateLabel(iso: string) {
  return shortDate(iso) + '.' + iso.slice(0, 4) + ' (' + weekdayBg(iso) + ')';
}

/* Обектите в писмото — уникалните store_name на активните акаунти, без
   изключените. Общо за collect и recipients_only. */
function oborotStoresFromUsers(users: any[]): string[] {
  const seen: Record<string, boolean> = {};
  const stores: string[] = [];
  users.forEach((u: any) => {
    if (u.active === false) return;
    if (!isReportableStore(u.store_name) || seen[u.store_name]) return;
    seen[u.store_name] = true; stores.push(u.store_name);
  });
  stores.sort();
  return stores;
}

/* КОЙ получава — един източник за пращането и за recipients_only.
   'all' → всички обекти; 'assigned' → assigned_stores ∩ обектите в писмото
   (празно → писмо няма: no_assigned_stores). */
function oborotRecipientPlan(users: any[], stores: string[]) {
  return users.filter((u: any) =>
    u.active !== false && u.email && (u.oborot_report === 'all' || u.oborot_report === 'assigned'))
    .map((u: any) => {
      const all = u.oborot_report === 'all';
      const mine: string[] = Array.isArray(u.assigned_stores) ? u.assigned_stores : [];
      return { user: u, email: u.email, name: u.display_name || u.email, all,
               stores: all ? stores.slice() : stores.filter((s) => mine.indexOf(s) >= 0) };
    });
}

/* ══════════════ СЪБИРАНЕ НА ДАННИТЕ ══════════════ */
async function collect(dateISO: string) {
  const prevISO = addDays(dateISO, -7);
  const mFrom = firstOfMonth(dateISO);
  const pm = prevMonthSameDay(dateISO);
  const sel = 'select=store_name,date,total_turnover,cash_turnover,card_turnover,bank_turnover,customers,note,created_by,created_at';
  const onFrom = (+dateISO.slice(0, 4) - 1) + '-01-01';

  const [todayRows, prevRows, monthRows, pmRows, usersRaw, ordersRaw, onlineRaw] = await Promise.all([
    sbGet('daily_turnover', sel + '&date=eq.' + dateISO),
    sbGet('daily_turnover', 'select=store_name,total_turnover&date=eq.' + prevISO),
    sbGet('daily_turnover', 'select=total_turnover&date=gte.' + mFrom + '&date=lte.' + dateISO),
    sbGet('daily_turnover', 'select=total_turnover&date=gte.' + pm.from + '&date=lte.' + pm.to),
    sbGet('users', 'select=store_name,display_name,email,role,active,assigned_stores,oborot_report'),
    sbGet('client_orders', 'select=store_name,status,delivery'),
    sbGet('online_turnover', 'select=' + ONLINE_SEL + '&date=gte.' + onFrom + '&date=lte.' + dateISO + '&order=date.asc')
      .catch(function () { return null; })
  ]);

  const users = Array.isArray(usersRaw) ? usersRaw : [];
  const stores = oborotStoresFromUsers(users);

  const today: Record<string, any> = {};
  (Array.isArray(todayRows) ? todayRows : []).forEach((r: any) => { today[r.store_name] = r; });
  const prev: Record<string, number> = {};
  (Array.isArray(prevRows) ? prevRows : []).forEach((r: any) => { prev[r.store_name] = +r.total_turnover; });

  const overdue: Record<string, number> = {};
  (Array.isArray(ordersRaw) ? ordersRaw : []).forEach((o: any) => {
    if (!isOverdue(o, dateISO)) return;
    overdue[o.store_name] = (overdue[o.store_name] || 0) + 1;
  });

  const rows = stores.map((s) => {
    const r = today[s];
    const total = r ? +r.total_turnover : 0;
    const cash = r ? +r.cash_turnover : 0;
    const card = r ? +r.card_turnover : 0;
    const bank = r ? (+r.bank_turnover || 0) : 0;
    const cust = r ? +r.customers : 0;
    return {
      store: s, has: !!r, total, cash, card, bank, customers: cust,
      /* Положително = общият е повече от сбора на трите начина. */
      mismatch: r ? Math.round((total - cash - card - bank) * 100) / 100 : 0,
      prevTotal: prev[s] || 0,
      avg: cust ? total / cust : 0,
      cardPct: total ? Math.round(card / total * 100) : 0,
      diff: r ? pctDiff(total, prev[s] || 0) : null,
      note: r ? (r.note || '') : '',
      overdue: overdue[s] || 0
    };
  });

  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const monthTotal = sum((Array.isArray(monthRows) ? monthRows : []).map((r: any) => +r.total_turnover));
  const pmTotal = sum((Array.isArray(pmRows) ? pmRows : []).map((r: any) => +r.total_turnover));

  const online = onlineCollect(onlineRaw, dateISO, prevISO, mFrom, pm);

  return { dateISO, prevISO, rows, users, monthTotal, pmTotal, pmLabel: shortDate(pm.from) + '–' + shortDate(pm.to), mFrom, online };
}

/* ══════════════ ОНЛАЙН МАГАЗИН (v16) ══════════════
   online_turnover: един ред на делничен ден, turnover може да е NULL (ден без
   фактуриране), 2025 е в лева (currency 'BGN') — превръща се по реда, не по
   годината. Не е обект: няма store_name, не влиза в „Подали N от M обекта“. */
const BGN_PER_EUR = 1.95583;
const ONLINE_LABEL = '🛒 Онлайн магазин';
const ONLINE_SEL = 'date,currency,turnover,invoices,ki_returns_cod,refused_cod,unconfirmed,complaints,note';
const ONLINE_COUNTS: [string, string][] = [['invoices', 'бр. фактури'], ['ki_returns_cod', 'КИ/върнати НП'],
  ['refused_cod', 'отказани НП'], ['unconfirmed', 'непотвърдени'], ['complaints', 'рекламации']];
const MONTH_BG = ['януари', 'февруари', 'март', 'април', 'май', 'юни', 'юли', 'август', 'септември', 'октомври', 'ноември', 'декември'];

/* Оборотът на реда в EUR; null = няма число (празен оборот). Без закръгляне —
   закръгля се само при показване. */
function onlineEur(r: any): number | null {
  if (!r || r.turnover === null || r.turnover === undefined || r.turnover === '') return null;
  const n = +r.turnover;
  if (!isFinite(n)) return null;
  return r.currency === 'BGN' ? n / BGN_PER_EUR : n;
}

/* Сбор в EUR за [from, to] (ISO, включително) и дали има поне едно число. */
function onlineSum(list: any[], from: string, to: string) {
  let sum = 0, has = false;
  list.forEach((r: any) => {
    const d = String(r.date).slice(0, 10);
    if (d < from || d > to) return;
    const e = onlineEur(r);
    if (e === null) return;
    sum += e; has = true;
  });
  return { sum, has };
}

/* Таблицата „спрямо миналата година“: януари … месеца на датата.
   Текущият месец — от 1-во до датата, срещу СЪЩИТЕ дни на миналата година;
   натрупаното — от 01.01 до края на реда (последният ред — до датата). */
function onlineYearTable(list: any[], dateISO: string) {
  const y = +dateISO.slice(0, 4), py = y - 1, mNow = +dateISO.slice(5, 7), mmdd = dateISO.slice(5);
  const p = (n: number) => String(n).padStart(2, '0');
  const out: any[] = [];
  let cumCur = 0, cumPrev = 0;
  for (let m = 1; m <= mNow; m++) {
    const last = m === mNow ? mmdd : p(m) + '-31';
    const cur = onlineSum(list, y + '-' + p(m) + '-01', y + '-' + last);
    const prv = onlineSum(list, py + '-' + p(m) + '-01', py + '-' + last);
    cumCur += cur.sum; cumPrev += prv.sum;
    out.push({
      month: m, partial: m === mNow,
      cur: cur.has ? cur.sum : null, prev: prv.has ? prv.sum : null,
      pct: cur.has && prv.has ? pctDiff(cur.sum, prv.sum) : null,
      cumCur, cumPrev, cumPct: cumPrev ? pctDiff(cumCur, cumPrev) : null
    });
  }
  return { year: y, prevYear: py, dateISO, months: out };
}

function onlineCollect(raw: any, dateISO: string, prevISO: string, mFrom: string, pm: { from: string; to: string }) {
  if (!Array.isArray(raw)) return { error: true };
  const byDate: Record<string, any> = {};
  raw.forEach((r: any) => { byDate[String(r.date).slice(0, 10)] = r; });
  const r = byDate[dateISO] || null;
  const total = onlineEur(r);
  const prevTotal = onlineEur(byDate[prevISO] || null);
  const counts: Record<string, number | null> = {};
  ONLINE_COUNTS.forEach((c) => { counts[c[0]] = r && r[c[0]] !== null && r[c[0]] !== undefined ? +r[c[0]] : null; });
  return {
    error: false,
    has: !!r,
    total,                     /* null при празен оборот или без запис */
    prevTotal: prevTotal || 0,
    diff: total !== null ? pctDiff(total, prevTotal || 0) : null,
    counts,
    note: r ? (r.note || '') : '',
    monthTotal: onlineSum(raw, mFrom, dateISO).sum,
    pmTotal: onlineSum(raw, pm.from, pm.to).sum,
    year: onlineYearTable(raw, dateISO)
  };
}

function onlineCountsText(o: any) {
  return ONLINE_COUNTS.map((c) => c[1] + ' ' + (o.counts[c[0]] === null ? '—' : o.counts[c[0]])).join(' · ');
}

/* Онлайн в това писмо ли е — само обхват „всички“. Връща online обекта (може
   с error:true) или null. */
function onlineIn(d: any, scopeLabel: string) {
  return scopeLabel === 'all' && d && d.online ? d.online : null;
}

/* Таблицата по месеци — 7 колони в картата: числата без десетични, клетките
   се пречупват (overflow-wrap/word-break — като minusi-mail-shir). */
function onlineYearHtml(on: any) {
  const t = on.year;
  const cell = 'padding:6px 4px;overflow-wrap:anywhere;word-break:break-word;';
  const num = (v: number | null) => v === null ? '<span style="color:#9CA3AF;">—</span>' : money0(v);
  const th = (x: string, al: string) => '<th align="' + al + '" style="' + cell + 'color:#6B7280;font-size:10px;text-transform:uppercase;font-weight:700;white-space:normal;">' + x + '</th>';
  let h = '<div style="margin-top:16px;padding:12px 10px;background:#F9FAFC;border:1px solid #eef1f6;border-radius:8px;">' +
    '<div style="font-size:11px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.4px;margin-bottom:6px;">' +
    ONLINE_LABEL + ' спрямо ' + t.prevYear + '</div>' +
    '<table role="presentation" style="width:100%;border-collapse:collapse;font-size:11.5px;">' +
    '<tr style="background:#F4F6FB;">' + th('Месец', 'left') + th(String(t.prevYear), 'right') + th(String(t.year), 'right') + th('%', 'right') +
    th('натрупано ' + t.prevYear, 'right') + th('натрупано ' + t.year, 'right') + th('%', 'right') + '</tr>';
  t.months.forEach((m: any) => {
    h += '<tr style="border-bottom:1px solid #eef1f6;">' +
      '<td style="' + cell + 'color:#1F2937;font-weight:600;">' + MONTH_BG[m.month - 1] +
        (m.partial ? ' <span style="color:#9CA3AF;font-size:10px;font-weight:400;">до ' + shortDate(t.dateISO) + '</span>' : '') + '</td>' +
      '<td align="right" style="' + cell + 'color:#4B5563;">' + num(m.prev) + '</td>' +
      '<td align="right" style="' + cell + 'color:#1F2937;font-weight:700;">' + num(m.cur) + '</td>' +
      '<td align="right" style="' + cell + '">' + diffHtml(m.pct) + '</td>' +
      '<td align="right" style="' + cell + 'color:#4B5563;">' + num(m.cumPrev || null) + '</td>' +
      '<td align="right" style="' + cell + 'color:#1F2937;">' + num(m.cumCur || null) + '</td>' +
      '<td align="right" style="' + cell + '">' + diffHtml(m.cumPct) + '</td></tr>';
  });
  h += '</table><div style="font-size:10.5px;color:#94a3b8;margin-top:6px;">Суми в ' + CUR + '; ' + t.prevYear +
    ' е превърната от лева по 1,95583. Текущият месец и натрупаното — до ' + shortDate(t.dateISO) +
    ' срещу същите дни на ' + t.prevYear + '.</div></div>';
  return h;
}

/* ══════════════ HTML ══════════════ */
function statCell(num: string, label: string) {
  return '<td style="width:50%;padding:4px;">' +
    '<div style="background:#F4F6FB;border-radius:8px;padding:16px 8px;text-align:center;">' +
    '<div style="font-size:23px;font-weight:800;color:#1E2761;line-height:1.1;">' + num + '</div>' +
    '<div style="font-size:10px;color:#6B7280;margin-top:5px;">' + label + '</div></div></td>';
}

function buildHtml(d: any, rows: any[], scopeLabel: string) {
  const filed = rows.filter((r) => r.has);
  const missing = rows.filter((r) => !r.has);
  const s = (f: (r: any) => number) => filed.reduce((a, r) => a + f(r), 0);
  const storeTotal = s((r) => r.total), cash = s((r) => r.cash), card = s((r) => r.card),
        bank = s((r) => r.bank), cust = s((r) => r.customers);

  /* v16 — онлайн магазинът: само при обхват „всички“. on.error → „не се
     зареди“; без запис → като обект без оборот; празен оборот → „—“. */
  const on = onlineIn(d, scopeLabel);
  const onOk = on && !on.error ? on : null;
  const onTotal = onOk && onOk.total !== null ? onOk.total : 0;
  const total = storeTotal + onTotal;

  const hasBank = filed.some((r) => r.bank !== 0);
  const nCols = hasBank ? 8 : 7;

  const both = filed.filter((r) => r.prevTotal > 0);
  const onBoth = onOk && onOk.total !== null && onOk.prevTotal > 0;
  const overallDiff = both.length || onBoth
    ? pctDiff(both.reduce((a, r) => a + r.total, 0) + (onBoth ? onOk.total : 0),
              both.reduce((a, r) => a + r.prevTotal, 0) + (onBoth ? onOk.prevTotal : 0))
    : null;

  let b = '<table role="presentation" style="width:100%;border-collapse:separate;border-spacing:6px;margin-bottom:2px;"><tr>' +
    statCell(money0(total) + ' ' + CUR, 'общ оборот') +
    statCell(cust ? money0(cust) : '—', 'клиенти' + (cust ? ' · среден чек ' + money(storeTotal / cust) + ' ' + CUR : '')) +
    '</tr></table>';

  if (total) {
    const part = (label: string, v: number) =>
      '<span style="white-space:nowrap;">' + label + ' <b style="color:#1F2937;">' + money0(v) + ' ' + CUR +
      '</b> <span style="color:#9CA3AF;">' + Math.round(v / total * 100) + '%</span></span>';
    b += '<div style="text-align:center;font-size:12px;color:#6B7280;margin:6px 0 8px;line-height:1.9;">' +
      part('в брой', cash) + ' &nbsp;·&nbsp; ' + part('с карта', card) +
      (bank !== 0 ? ' &nbsp;·&nbsp; ' + part('по банка', bank) : '') +
      (onTotal ? ' &nbsp;·&nbsp; ' + part('онлайн', onTotal) : '') +
      '</div>';
  }

  if (overallDiff !== null) {
    b += '<div style="text-align:center;font-size:12px;margin:2px 0 10px;">' + diffHtml(overallDiff) +
      ' <span style="color:#6B7280;">спрямо ' + weekdayBg(d.prevISO) + ' ' + shortDate(d.prevISO) + '</span></div>';
  }

  b += '<div style="font-size:12px;color:#6B7280;text-align:center;margin-bottom:12px;">Подали: <b style="color:#1F2937;">' +
    filed.length + ' от ' + rows.length + '</b> обекта</div>';

  /* Онлайн влиза в „Не са подали“, „Спад над 25%“ и бележките като обект. */
  const onRow = onOk ? { store: ONLINE_LABEL, diff: onOk.diff, note: onOk.note } : null;
  if (onOk && !onOk.has) missing.push(onRow);
  const drops = filed.concat(onOk && onOk.has ? [onRow] : []).filter((r) => r.diff !== null && r.diff <= -25);
  const withOverdue = rows.filter((r) => r.overdue > 0);
  const notes = filed.concat(onOk && onOk.has ? [onRow] : []).filter((r) => r.note);
  /* Разминаване между общия оборот и сбора от трите начина.
     Не е грешка по определение — най-честата причина е банково плащане,
     маркирано от касиера като "в брой". Показва се, за да се знае. */
  const mismatched = filed.filter((r) => Math.abs(r.mismatch) >= MISMATCH_MIN);

  if (missing.length || drops.length || withOverdue.length || notes.length || mismatched.length) {
    let a = '';
    if (missing.length) a += '<div style="font-size:13px;color:#B4442E;margin-bottom:5px;"><b>Не са подали оборот:</b> ' + missing.map((r) => esc(r.store)).join(', ') + '</div>';
    if (mismatched.length) {
      a += '<div style="font-size:13px;color:#8A5A12;margin-bottom:5px;"><b>Сумите не се връзват:</b> ' +
        mismatched.map((r) => esc(r.store) + ' (' + (r.mismatch > 0 ? '+' : '−') + money(Math.abs(r.mismatch)) + ' ' + CUR + ')').join(', ') +
        '<div style="font-size:11px;color:#9C7B3A;margin-top:2px;">Общият оборот се различава от сбора брой + карта + банка. Обичайна причина: плащане по банка, маркирано на касата като в брой.</div></div>';
    }
    if (drops.length) a += '<div style="font-size:13px;color:#B4442E;margin-bottom:5px;"><b>Спад над 25%:</b> ' + drops.map((r) => esc(r.store) + ' (' + String(r.diff).replace('.', ',') + '%)').join(', ') + '</div>';
    if (withOverdue.length) a += '<div style="font-size:13px;color:#B4442E;margin-bottom:5px;"><b>Неизпълнени заявки:</b> ' + withOverdue.map((r) => esc(r.store) + ' (' + r.overdue + ')').join(', ') + '</div>';
    notes.forEach((r) => { a += '<div style="font-size:12px;color:#8A5A12;margin-bottom:3px;">💬 <b>' + esc(r.store) + ':</b> ' + esc(r.note) + '</div>'; });
    b += '<div style="background:#FDEEEA;border:1px solid #F3C6BA;border-radius:8px;padding:12px 14px;margin-bottom:14px;">' +
      '<div style="font-size:11px;font-weight:800;color:#B4442E;text-transform:uppercase;letter-spacing:.4px;margin-bottom:8px;">Изисква внимание</div>' + a + '</div>';
  }

  const th = (t: string, al: string) => '<th align="' + al + '" style="padding:7px 8px;color:#6B7280;font-size:10px;text-transform:uppercase;">' + t + '</th>';

  b += '<div style="font-size:11px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.4px;margin:14px 0 8px;">По обекти · всички суми в ' + CUR + '</div>';
  b += '<table role="presentation" style="width:100%;border-collapse:collapse;font-size:12px;">' +
    '<tr style="background:#F4F6FB;">' + th('Обект', 'left') + th('Оборот', 'right') +
    th('В брой', 'right') + th('С карта', 'right') +
    (hasBank ? th('Банка', 'right') : '') +
    th('Кл.', 'right') + th('Ср. чек', 'right') + th('Разлика', 'right') + '</tr>';

  const sorted = rows.slice().sort((a, x) => (x.has ? x.total : -1) - (a.has ? a.total : -1));
  sorted.forEach((r) => {
    if (!r.has) {
      b += '<tr style="border-bottom:1px solid #eef1f6;background:#FFFBEB;">' +
        '<td style="padding:7px 8px;color:#92400e;font-weight:600;">' + esc(r.store) + '</td>' +
        '<td colspan="' + (nCols - 1) + '" style="padding:7px 8px;color:#92400e;font-size:11px;">не е подал оборот</td></tr>';
      return;
    }
    const flag = Math.abs(r.mismatch) >= MISMATCH_MIN
      ? ' <span title="Сумите не се връзват" style="color:#B4842E;font-weight:700;">⚠</span>' : '';
    b += '<tr style="border-bottom:1px solid #eef1f6;">' +
      '<td style="padding:7px 8px;color:#1F2937;font-weight:600;">' + esc(r.store) + flag + '</td>' +
      '<td align="right" style="padding:7px 8px;color:#1F2937;font-weight:700;">' + money(r.total) + '</td>' +
      '<td align="right" style="padding:7px 8px;color:#4B5563;">' + money(r.cash) + '</td>' +
      '<td align="right" style="padding:7px 8px;color:#4B5563;">' + money(r.card) + ' <span style="color:#9CA3AF;font-size:10px;">' + r.cardPct + '%</span></td>' +
      (hasBank ? '<td align="right" style="padding:7px 8px;color:' + (r.bank !== 0 ? '#1F2937;font-weight:700;' : '#C9CDD4;') + '">' + (r.bank !== 0 ? money(r.bank) : '—') + '</td>' : '') +
      '<td align="right" style="padding:7px 8px;color:#4B5563;">' + r.customers + '</td>' +
      '<td align="right" style="padding:7px 8px;color:#4B5563;">' + money(r.avg) + '</td>' +
      '<td align="right" style="padding:7px 8px;">' + diffHtml(r.diff) + '</td></tr>';
  });

  /* v16 — редът на онлайн магазина: под обектите, преди ОБЩО. */
  if (on) {
    if (on.error || !on.has) {
      b += '<tr id="online-row" style="border-bottom:1px solid #eef1f6;background:#FFFBEB;">' +
        '<td style="padding:7px 8px;color:#92400e;font-weight:600;">' + ONLINE_LABEL + '</td>' +
        '<td colspan="' + (nCols - 1) + '" style="padding:7px 8px;color:#92400e;font-size:11px;">' +
        (on.error ? 'данните не се заредиха' : 'не е подал оборот') + '</td></tr>';
    } else {
      b += '<tr id="online-row">' +
        '<td style="padding:7px 8px 2px;color:#1F2937;font-weight:600;">' + ONLINE_LABEL + '</td>' +
        '<td align="right" style="padding:7px 8px 2px;color:#1F2937;font-weight:700;">' +
          (on.total === null ? '<span style="color:#9CA3AF;">—</span>' : money(on.total)) + '</td>' +
        '<td colspan="' + (nCols - 3) + '" style="padding:7px 8px 2px;"></td>' +
        '<td align="right" style="padding:7px 8px 2px;">' + diffHtml(on.diff) + '</td></tr>' +
        '<tr id="online-counts" style="border-bottom:1px solid #eef1f6;">' +
        '<td colspan="' + nCols + '" style="padding:0 8px 7px;color:#6B7280;font-size:11px;overflow-wrap:anywhere;word-break:break-word;">' +
        onlineCountsText(on) + '</td></tr>';
    }
  }

  if (filed.length || onTotal) {
    b += '<tr style="background:#F4F6FB;">' +
      '<td style="padding:8px;font-weight:800;color:#1E2761;">ОБЩО</td>' +
      '<td align="right" style="padding:8px;font-weight:800;color:#1E2761;">' + money(total) + '</td>' +
      '<td align="right" style="padding:8px;font-weight:700;color:#1E2761;">' + money(cash) + '</td>' +
      '<td align="right" style="padding:8px;font-weight:700;color:#1E2761;">' + money(card) + '</td>' +
      (hasBank ? '<td align="right" style="padding:8px;font-weight:700;color:#1E2761;">' + money(bank) + '</td>' : '') +
      '<td align="right" style="padding:8px;font-weight:700;color:#1E2761;">' + cust + '</td>' +
      '<td align="right" style="padding:8px;font-weight:700;color:#1E2761;">' + (cust ? money(storeTotal / cust) : '—') + '</td>' +
      '<td align="right" style="padding:8px;">' + diffHtml(overallDiff) + '</td></tr>';
  }
  b += '</table>';

  /* От началото на месеца — обектите + онлайн (v16), и в сравнението с
     предния месец. */
  const monthAll = d.monthTotal + (onOk ? onOk.monthTotal : 0);
  const pmAll = d.pmTotal + (onOk ? onOk.pmTotal : 0);
  if (scopeLabel === 'all' && monthAll) {
    b += '<div style="margin-top:16px;padding:12px 14px;background:#F9FAFC;border:1px solid #eef1f6;border-radius:8px;">' +
      '<div style="font-size:11px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.4px;margin-bottom:6px;">От началото на месеца</div>' +
      '<div style="font-size:13px;color:#1F2937;">' + shortDate(d.mFrom) + '–' + shortDate(d.dateISO) + ': <b>' + money0(monthAll) + ' ' + CUR + '</b>' +
      (onOk && onOk.monthTotal ? ' <span style="color:#6B7280;font-size:11px;">(в т.ч. онлайн ' + money0(onOk.monthTotal) + ' ' + CUR + ')</span>' : '') + '</div>' +
      (pmAll
        ? '<div style="font-size:13px;color:#6B7280;margin-top:3px;">' + d.pmLabel + ': ' + money0(pmAll) + ' ' + CUR + ' &nbsp; ' + diffHtml(pctDiff(monthAll, pmAll)) + '</div>'
        : '') +
      '</div>';
  }

  /* v16 — онлайн магазинът спрямо миналата година (само обхват „всички“). */
  if (on) {
    b += on.error
      ? '<div style="margin-top:16px;font-size:12px;color:#92400e;">' + ONLINE_LABEL + ' спрямо миналата година — данните не се заредиха.</div>'
      : onlineYearHtml(on);
  }

  b += '<div style="margin-top:14px;font-size:11px;color:#94a3b8;font-style:italic;">Вечерната сводка е информативна. Счетоводните отчети се попълват на следващия ден и минават по своя ред.</div>';

  return '<!DOCTYPE html><html lang="bg"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    '<body style="margin:0;padding:20px;background:#e8ecf3;font-family:-apple-system,\'Segoe UI\',Arial,sans-serif;">' +
    '<div style="max-width:680px;margin:0 auto;background:#fff;border-radius:10px;overflow:hidden;box-shadow:0 2px 18px rgba(30,39,97,.12);">' +
    '<div style="background:#1E2761;padding:24px;">' +
    '<p style="color:#CADCFC;font-size:12px;letter-spacing:1px;text-transform:uppercase;margin:0 0 6px;">ТеМАХ Портал</p>' +
    '<h1 style="color:#fff;font-size:21px;margin:0 0 4px;font-weight:700;">💰 Оборот ' + dateLabel(d.dateISO) + '</h1>' +
    '<p style="color:#9DB3E8;font-size:13px;margin:0;">' + (scopeLabel === 'all' ? 'Всички обекти' : scopeLabel) + '</p>' +
    '</div><div style="padding:20px;">' + b + '</div>' +
    '<div style="padding:18px 24px 24px;text-align:center;">' +
    '<a href="' + PORTAL_URL + '" style="display:inline-block;background:#1E2761;color:#fff;text-decoration:none;font-size:13px;font-weight:700;padding:11px 26px;border-radius:7px;">Отвори в портала →</a>' +
    '<div style="font-size:11px;color:#9aa4b2;margin-top:14px;">Автоматичен отчет · ТеМАХ Портал</div>' +
    '</div></div></body></html>';
}

/* online — само в писмата с обхват „всички“ (иначе не се подава). */
function buildSubject(dateISO: string, rows: any[], online?: any) {
  const total = rows.filter((r) => r.has).reduce((a, r) => a + r.total, 0) +
    (online && !online.error && online.total !== null ? online.total : 0);
  return '💰 ТеМАХ — Оборот ' + shortDate(dateISO) + ' — ' + Math.round(total).toLocaleString('bg-BG') + ' ' + CUR;
}

async function sendMail(to: string[], subject: string, html: string) {
  const r = await fetch(SUPABASE_URL + '/functions/v1/resend-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + SERVICE_KEY, 'apikey': SERVICE_KEY },
    body: JSON.stringify({ to, subject, html })
  });
  return { ok: r.ok, status: r.status };
}

function sofiaHour(now: Date): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Sofia', hour: '2-digit', hourCycle: 'h23' }).format(now));
}

/* Крон 14 вика с публичния ключ и празно тяло. Докато CRON_KEY не е зададен,
   точно това извикване минава само в неговия час: праща обичайното писмо на
   обичайните хора — без to, date, dry_run и recipients_only. Мести ли се
   часът на крона преди CRON_KEY, мести се и CRON_HOUR. */
const CRON_HOUR = 20;
function oborotAllowed(caller: Caller, body: any, now: Date): boolean {
  if (caller.kind === 'service' || caller.kind === 'cron') return true;
  if (caller.kind === 'session') {
    if (caller.session.role === 'admin') return true;
    return caller.session.role === 'accounting' && !!body && body.recipients_only === true;
  }
  const empty = !!body && typeof body === 'object' && Object.keys(body).length === 0;
  return !Deno.env.get('CRON_KEY') && empty && sofiaHour(now) === CRON_HOUR;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { status: 200, headers: CORS });
  try {
    let body: any = {};
    try { body = await req.json(); } catch (_e) { /* празно тяло е допустимо */ }

    const caller = await identifyCaller(req, body);
    if (!oborotAllowed(caller, body, new Date())) {
      const known = caller.kind === 'session';
      return new Response(JSON.stringify(known ? { ok: false, reason: 'forbidden', error: 'Нямаш право на това действие.' } : DENIED),
        { status: known ? 403 : 401, headers: { ...CORS, 'Content-Type': 'application/json' } });
    }

    /* v14 — само получателите: чете users, нищо друго; не праща. */
    if (body && body.recipients_only === true) {
      const usersRaw = await sbGet('users', 'select=store_name,display_name,email,role,active,assigned_stores,oborot_report');
      const users = Array.isArray(usersRaw) ? usersRaw : [];
      const plan = oborotRecipientPlan(users, oborotStoresFromUsers(users));
      return new Response(JSON.stringify({ ok: true, recipients_only: true, type: 'oborot', general: [],
        personal: plan.map((p) => ({ email: p.email, name: p.name, stores: p.stores, all: p.all,
          source: p.all ? 'all' : 'assigned', send: p.all || p.stores.length > 0 })) }),
        { headers: { ...CORS, 'Content-Type': 'application/json' } });
    }

    const dateISO = (body && body.date) ? String(body.date).slice(0, 10) : sofiaToday();
    const d = await collect(dateISO);

    if (body && Array.isArray(body.to) && body.to.length) {
      const html = buildHtml(d, d.rows, 'all');
      const subj = buildSubject(dateISO, d.rows, d.online);
      if (body.dry_run) return new Response(JSON.stringify({ ok: true, dry_run: true, subject: subj, html }), { headers: { ...CORS, 'Content-Type': 'application/json' } });
      const res = await sendMail(body.to, subj, html);
      return new Response(JSON.stringify({ ok: true, sent: res.ok, status: res.status, to: body.to, subject: subj }), { headers: { ...CORS, 'Content-Type': 'application/json' } });
    }

    if (body && body.dry_run) {
      return new Response(JSON.stringify({ ok: true, dry_run: true, date: dateISO, stores: d.rows.length, subject: buildSubject(dateISO, d.rows, d.online), html: buildHtml(d, d.rows, 'all') }), { headers: { ...CORS, 'Content-Type': 'application/json' } });
    }

    const recips = oborotRecipientPlan(d.users, d.rows.map((r: any) => r.store));

    if (!recips.length) {
      return new Response(JSON.stringify({ ok: true, sent: false, reason: 'no_recipients', date: dateISO }), { headers: { ...CORS, 'Content-Type': 'application/json' } });
    }

    const out: any[] = [];
    for (const p of recips) {
      const u = p.user;
      let rows = d.rows, scope = 'all';
      if (!p.all) {
        rows = d.rows.filter((r: any) => p.stores.indexOf(r.store) >= 0);
        scope = rows.length + ' обекта';
        if (!rows.length) { out.push({ email: u.email, sent: false, reason: 'no_assigned_stores' }); continue; }
      }
      const res = await sendMail([u.email], buildSubject(dateISO, rows, scope === 'all' ? d.online : null), buildHtml(d, rows, scope));
      out.push({ email: u.email, scope: u.oborot_report, stores: rows.length, sent: res.ok, status: res.status });
    }

    return new Response(JSON.stringify({ ok: true, date: dateISO, results: out }), { headers: { ...CORS, 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String(e) }), { status: 500, headers: { ...CORS, 'Content-Type': 'application/json' } });
  }
});
