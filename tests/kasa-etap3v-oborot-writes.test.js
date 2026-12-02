/* Каса, етап 3в (02.12.2026): записите на Вечерния оборот (W21–W23) минават
   през kasa-api — oborot_save (обект, ЦО) и oborot_edit (ЦО). Без резервен
   път с публичния ключ.

   Какво заковава (с истински клик по бутоните):
     1. обект: „Запиши оборота“ → kasa-api oborot_save само с числата и
        забележката (обектът, датата и created_by ги слага сървърът);
        НУЛА POST/PATCH към /rest/v1/daily_turnover (шпионин на fetch);
     2. 409 → същото съобщение като преди („Оборотът за днес вече е записан“);
        друга грешка → червен toast с причината, въведеното остава;
     3. ЦО: въвеждане за избран обект → oborot_save {store, date, fields} със
        следата „Въведено от ЦО“; 409 → „За тази дата вече има …“;
     4. ЦО: корекция → oborot_edit {id, fields[, date]} — без store_name;
        409 / грешка → модалът остава с въведеното;
     5. и при трите пътя — нула REST записи към daily_turnover.

   Пускане:  node tests/kasa-etap3v-oborot-writes.test.js .
*/
'use strict';

const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, btn, ok, section, report, dayOffset, tsOffset, ticks } = H;

const STORE_USER = { email: 'troyan@temax.bg', display_name: 'Мария Иванова', role: 'manager', store_name: 'Троян' };
const CO_USER = { email: 'ivo@temax.bg', display_name: 'Иво Петров', role: 'accounting', store_name: 'Централен офис' };
const ROW_ID = '00000000-0000-4000-8000-000000000101';
const FIELD_KEYS = ['bank_turnover', 'card_turnover', 'cash_turnover', 'customers', 'note', 'total_turnover'];

function rec(over) {
  return Object.assign({
    id: ROW_ID, store_name: 'Троян', date: dayOffset(0),
    total_turnover: 1000, cash_turnover: 600, card_turnover: 400, bank_turnover: 0,
    customers: 50, note: 'бележка на обекта', created_by: 'Мария Иванова', created_at: tsOffset(0)
  }, over || {});
}

/* reply(body) → {status, body} за oborot_* или null (по подразбиране — успех). */
async function env(user, rows, reply) {
  const h = boot({
    modules: ['bulletin.js', 'kasa.js', 'daily-turnover.js'],
    user: Object.assign({}, user),
    data: {
      daily_turnover: rows || [],
      stores: [{ name: 'Троян' }, { name: 'Ловеч' }, { name: 'Централен офис' }],
      users: [{ store_name: 'Троян' }, { store_name: 'Ловеч' }, { store_name: 'Централен офис' }]
    },
    kasaApi: b => (b && /^oborot_/.test(b.action) && reply) ? reply(b) : null
  });
  h.w.currentSession = 'sess-ok';
  /* Шпионин на суровия fetch — всяка заявка, преди емулацията на harness-а. */
  h.raw = [];
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    h.raw.push({ url: String(url), method: String((init && init.method) || 'GET').toUpperCase() });
    return orig.apply(this, arguments);
  };
  h.w.loadOborot();
  await ticks(6);
  return h;
}
const restWrites = h => h.raw.filter(r => /\/rest\/v1\/daily_turnover/.test(r.url) && r.method !== 'GET');
const apiOf = (h, a) => h.calls.kasaApi.filter(b => b && b.action === a);
const keys = o => Object.keys(o || {}).sort().join(',');
function set(doc, id, val) { const el = doc.getElementById(id); if (el) el.value = String(val); }
function fillStore(doc) {
  set(doc, 'dt-total', '1500.50'); set(doc, 'dt-cash', '900.50'); set(doc, 'dt-card', '600');
  set(doc, 'dt-bank', ''); set(doc, 'dt-customers', '75'); set(doc, 'dt-note', 'тест');
}
async function clickSave(h, text) {
  const b = btn(h.doc, text);
  if (!b) throw new Error('няма бутон „' + text + '“');
  realClick(h.w, b, text);
  await ticks(8);
}

(async () => {
  section('1. Обект — „Запиши оборота“ през kasa-api');
  {
    const h = await env(STORE_USER, []);
    fillStore(h.doc);
    await clickSave(h, 'Запиши оборота');
    const s = apiOf(h, 'oborot_save');
    ok('едно oborot_save', s.length === 1, JSON.stringify(h.calls.kasaApi));
    ok('само числата и забележката — без store / date / store_name / created_by',
      s.length === 1 && keys(s[0].fields) === FIELD_KEYS.join(',') && s[0].store === undefined && s[0].date === undefined,
      JSON.stringify(s[0]));
    ok('числата са числа (1500.5 / 900.5 / 600 / банка 0 / 75), бележката е текст',
      s.length === 1 && s[0].fields.total_turnover === 1500.5 && s[0].fields.cash_turnover === 900.5 &&
      s[0].fields.card_turnover === 600 && s[0].fields.bank_turnover === 0 && s[0].fields.customers === 75 && s[0].fields.note === 'тест',
      JSON.stringify(s[0] && s[0].fields));
    ok('зелен toast „Оборотът е записан“', h.calls.toast.some(m => m === 'Оборотът е записан'), h.calls.toast.join(' | '));
    ok('НУЛА POST/PATCH към /rest/v1/daily_turnover', restWrites(h).length === 0, JSON.stringify(restWrites(h)));
    ok('пропускът отива в тялото', s.length === 1 && s[0].session === 'sess-ok');
  }
  {
    const h = await env(STORE_USER, [], () => ({ status: 409, body: { ok: false, reason: 'conflict', message: 'За тази дата вече има подаден оборот от този обект.' } }));
    fillStore(h.doc);
    const g0 = h.calls.kasaApi.filter(b => b.action === 'range').length;
    await clickSave(h, 'Запиши оборота');
    ok('409 → „Оборотът за днес вече е записан“ (както преди)', h.calls.toast.some(m => m === 'Оборотът за днес вече е записан'), h.calls.toast.join(' | '));
    ok('…и справката се презарежда', h.calls.kasaApi.filter(b => b.action === 'range').length > g0);
    ok('…бутонът се отключва', h.w.oborotSubmitting === false);
    ok('…НУЛА REST записи', restWrites(h).length === 0, JSON.stringify(restWrites(h)));
  }
  {
    const h = await env(STORE_USER, [], () => ({ status: 500, body: { ok: false, reason: 'internal', message: 'Вътрешна грешка.' } }));
    fillStore(h.doc);
    await clickSave(h, 'Запиши оборота');
    ok('грешка → червен toast с причината', h.calls.toast.some(m => m === 'Грешка при запис: Вътрешна грешка.'), h.calls.toast.join(' | '));
    ok('…въведеното остава във формата', h.doc.getElementById('dt-total') && h.doc.getElementById('dt-total').value === '1500.50' &&
      h.doc.getElementById('dt-note').value === 'тест');
    ok('…бутонът се отключва', h.w.oborotSubmitting === false);
    ok('…без резервен път: НУЛА REST записи', restWrites(h).length === 0, JSON.stringify(restWrites(h)));
    ok('…и без „Оборотът е записан“', !h.calls.toast.some(m => /Оборотът е записан/.test(m)));
  }

  section('2. ЦО — въвеждане за избран обект');
  async function coEntry(reply) {
    const h = await env(CO_USER, [rec()], reply);
    h.w.oborotSetCOStore('Ловеч');
    await ticks(6);
    set(h.doc, 'dtco-total', '2000'); set(h.doc, 'dtco-cash', '1200'); set(h.doc, 'dtco-card', '800');
    set(h.doc, 'dtco-customers', '40'); set(h.doc, 'dtco-note', 'по телефон');
    const form = h.doc.getElementById('dtco-form');
    const b = btn(form, 'Запиши оборота');
    if (!b) throw new Error('няма бутон във формата на ЦО');
    realClick(h.w, b, 'ЦО запис');
    await ticks(8);
    return h;
  }
  {
    const h = await coEntry();
    const s = apiOf(h, 'oborot_save');
    ok('едно oborot_save за Ловеч, днес', s.length === 1 && s[0].store === 'Ловеч' && s[0].date === dayOffset(0), JSON.stringify(s));
    ok('полетата — бял списък, без store_name / created_by', s.length === 1 && keys(s[0].fields) === FIELD_KEYS.join(','), JSON.stringify(s[0]));
    ok('бележката носи следата „Въведено от ЦО на … от Иво Петров“ и текста',
      s.length === 1 && /^по телефон\nВъведено от ЦО на \d{2}\.\d{2}\.\d{4} от Иво Петров$/.test(s[0].fields.note), s[0] && s[0].fields.note);
    ok('toast „Оборотът за Ловеч е записан“', h.calls.toast.some(m => m === 'Оборотът за Ловеч е записан'), h.calls.toast.join(' | '));
    ok('НУЛА POST/PATCH към /rest/v1/daily_turnover', restWrites(h).length === 0, JSON.stringify(restWrites(h)));
  }
  {
    const h = await coEntry(() => ({ status: 409, body: { ok: false, reason: 'conflict', message: 'x' } }));
    ok('409 → „За тази дата вече има подаден оборот от този обект.“',
      h.calls.toast.some(m => m === 'За тази дата вече има подаден оборот от този обект.'), h.calls.toast.join(' | '));
    ok('…НУЛА REST записи', restWrites(h).length === 0);
  }
  {
    const h = await coEntry(() => ({ status: 403, body: { ok: false, reason: 'forbidden_store', message: 'Нямате достъп до касата на този обект.' } }));
    ok('403 → червен toast с причината', h.calls.toast.some(m => m === 'Грешка при запис: Нямате достъп до касата на този обект.'), h.calls.toast.join(' | '));
    ok('…въведеното остава', h.doc.getElementById('dtco-total') && h.doc.getElementById('dtco-total').value === '2000');
    ok('…НУЛА REST записи', restWrites(h).length === 0);
  }

  section('3. ЦО — корекция (модал)');
  async function coEdit(reply, newDate) {
    const h = await env(CO_USER, [rec()], reply);
    const e = h.doc.querySelector('button.dt-edit');
    if (!e) throw new Error('няма бутон за корекция в справката');
    realClick(h.w, e, '✏️');
    await ticks(2);
    set(h.doc, 'dt-ed-total', '1100'); set(h.doc, 'dt-ed-cash', '700');
    if (newDate) set(h.doc, 'dt-ed-date', newDate);
    const ov = h.doc.getElementById('dt-edit-ov');
    realClick(h.w, btn(ov, 'Запиши корекцията'), 'Запиши корекцията');
    await ticks(10);
    return h;
  }
  {
    const h = await coEdit();
    const s = apiOf(h, 'oborot_edit');
    ok('едно oborot_edit по id', s.length === 1 && s[0].id === ROW_ID, JSON.stringify(s));
    ok('без дата, когато не е сменена; полетата — бял списък (без store_name)',
      s.length === 1 && s[0].date === undefined && keys(s[0].fields) === FIELD_KEYS.join(','), JSON.stringify(s[0]));
    ok('числата и следата „Коригирано … : общ …, в брой …“',
      s.length === 1 && s[0].fields.total_turnover === 1100 && s[0].fields.cash_turnover === 700 &&
      /^бележка на обекта\nКоригирано \d{2}\.\d{2}\.\d{4} от Иво Петров: общ 1000\.00 EUR → 1100\.00 EUR, в брой 600\.00 EUR → 700\.00 EUR$/.test(s[0].fields.note),
      s[0] && s[0].fields.note);
    ok('модалът се затваря, toast „Корекцията е записана“', !h.doc.getElementById('dt-edit-ov') && h.calls.toast.some(m => m === 'Корекцията е записана'),
      h.calls.toast.join(' | '));
    ok('НУЛА POST/PATCH към /rest/v1/daily_turnover', restWrites(h).length === 0, JSON.stringify(restWrites(h)));
  }
  {
    const h = await coEdit(null, dayOffset(-3));
    const s = apiOf(h, 'oborot_edit');
    ok('сменена дата → date в тялото на oborot_edit, не в полетата',
      s.length === 1 && s[0].date === dayOffset(-3) && s[0].fields.date === undefined, JSON.stringify(s[0]));
    ok('…НУЛА REST записи', restWrites(h).length === 0);
  }
  {
    const h = await coEdit(() => ({ status: 409, body: { ok: false, reason: 'conflict', message: 'x' } }), dayOffset(-3));
    ok('409 → „За тази дата вече има подаден оборот от този обект.“',
      h.calls.toast.some(m => m === 'За тази дата вече има подаден оборот от този обект.'), h.calls.toast.join(' | '));
    ok('…модалът остава с въведеното', !!h.doc.getElementById('dt-edit-ov') && h.doc.getElementById('dt-ed-total').value === '1100');
    ok('…бутонът се отключва; НУЛА REST записи', h.w.oborotSubmitting === false && restWrites(h).length === 0);
  }
  {
    const h = await coEdit(() => ({ status: 500, body: { ok: false, reason: 'internal', message: 'Вътрешна грешка.' } }));
    ok('грешка → червен toast „Грешка при корекция: …“', h.calls.toast.some(m => m === 'Грешка при корекция: Вътрешна грешка.'), h.calls.toast.join(' | '));
    ok('…модалът остава с въведеното; НУЛА REST записи',
      !!h.doc.getElementById('dt-edit-ov') && h.doc.getElementById('dt-ed-total').value === '1100' && restWrites(h).length === 0);
  }

  section('4. Кодът — без REST запис в daily_turnover');
  {
    const fs = require('fs'), path = require('path');
    const src = fs.readFileSync(path.join(process.argv[2] || path.join(__dirname, '..'), 'daily-turnover.js'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    ok('няма sbPost / sbPatch към daily_turnover', !/sb(Post|Patch|PostReturn)\('daily_turnover'/.test(src));
    ok('трите записа — kasaApi(\'oborot_save\') ×2 и kasaApi(\'oborot_edit\') ×1',
      (src.match(/kasaApi\('oborot_save'/g) || []).length === 2 && (src.match(/kasaApi\('oborot_edit'/g) || []).length === 1);
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
