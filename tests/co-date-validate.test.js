/* Клиентски заявки — „Дата на заявката" трябва да е истинска гггг-мм-дд,
   година 2020–2100 (03.12.2026, сесия co-date-validate).

   Повод: 0039 и 0046 на Търговище влязоха с година 72026. Двете проверки
   (бъдеща → отказ, минала → confirm) стояха зад /^\d{4}-\d{2}-\d{2}$/ и
   година с 5 цифри минаваше покрай тях; max на полето не спира ръчно
   въвеждане. Колоната client_orders.date е TEXT, базата не спира нищо.

     · Нова заявка (submitClientOrder): невалидна или ПРАЗНА → червен toast
       „Невалидна дата на заявката", без POST, бутонът активен (празното —
       решение на Тенчо 03.12.2026; дотогава се записваше '').
     · Корекция (submitCorrection, shared.js): същото правило за ПРОМЕНЕНА
       дата, вкл. сменена на празна; непроменена стара дата не се блокира (като правилото за
       „след датата на създаване").

   jsdom чисти стойността на <input type=date> при невалиден календарен ден
   („2026-02-30" → ""), затова за този случай полето се превръща в text —
   иначе тестът би минал покрай проверката, без да я пипне.

   Мутации (03.12.2026; чистият код — 61 успешни, exit 0; всеки мутант — exit 1):
     M1 махната новата проверка в submitClientOrder     → пада (72026, 2019, 2101, 2026-02-30 …)
     M2 граница 2020 → 2019 (y<2019)                    → пада (2019-12-31 минава)
     M3 без проверката за календарен ден (само регекс + година) → пада (2026-02-30)
     M4 махната проверката в submitCorrection (shared.js)       → пада (корекция 72026 / 2019 / 02-30)
     M5 върнато „cDateVal&&" пред проверката (празно минава)    → пада (празна дата, само интервали)
     M6 върнато „corDateVal&&" в корекцията (празно минава)     → пада (корекция, сменена на празна)

   Пускане:  node tests/co-date-validate.test.js .
*/
'use strict';

const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, fire, btnExact, btn, ok, section, report,
        dayOffset, ticks } = H;

const USER = {
  email: 'p.georgieva@temax.bg', display_name: 'П. Георгиева',
  role: 'accounting', store_name: 'Централен офис',
  assigned_stores: ['Карлово', 'Пирдоп']
};
const STORES = [{ name: 'Карлово' }, { name: 'Пирдоп' }, { name: 'Централен офис' }];
const BAD_MSG = 'Невалидна дата на заявката';
const FUTURE_MSG = 'не може да е в бъдещето';

const CREATED = dayOffset(-5);
function oldOrder(over) {
  return Object.assign({
    id: 'o-1', in_num: 'Централен офис-0001', store_name: 'Централен офис',
    from_store: 'Пирдоп', fulfiller: 'Централен офис', status: 'pending',
    date: CREATED, hour: '10:00', customer_name: 'Иван Петров', phone: '0888111222',
    product: 'ПАРКЕТ', sap: '111', qty: 5, unit: 'кв.м',
    items: [{ product: 'ПАРКЕТ', sap: '111', qty: 5, unit: 'кв.м' }],
    delivery: dayOffset(20), note: '', agent: 'П. Георгиева',
    created_at: CREATED + 'T12:00:00',
    co_eta: null, co_note: null, paid_transport: false, transport_id: null, group_id: null
  }, over);
}

function env(opts) {
  opts = opts || {};
  const h = boot({
    modules: ['transport.js', 'client-orders.js', 'notifications.js'],
    user: USER, confirm: opts.confirm === undefined ? true : opts.confirm,
    data: { client_orders: [], transport_orders: [], stores: STORES }
  });
  h.w.clientOrders = JSON.parse(JSON.stringify([opts.order || oldOrder()]));
  h.w.transportOrders = [];
  h.w.clientOrders.forEach(o => { o._status = h.w.calcStatus(o.delivery, o.status); });
  /* Цветът на toast-а — harness-ът пази само текста. */
  h.colors = [];
  const t0 = h.w.toast;
  h.w.toast = function (m, c) { h.colors.push([String(m), c]); return t0(m, c); };
  return h;
}
const posted = calls => calls.post.some(p => /client_orders/.test(p.url));
const toasted = (calls, s) => calls.toast.some(m => String(m).indexOf(s) >= 0);

function newForm(confirmVal, dateVal, asText) {
  const h = env({ confirm: confirmVal });
  h.w.openClientModal();
  const el = h.doc.getElementById('c-date');
  if (asText) el.type = 'text';
  if (dateVal !== undefined) {
    el.value = dateVal;
    fire(h.w, el, 'change');
  }
  h.doc.getElementById('c-name').value = 'Нов Клиент';
  h.doc.getElementById('c-phone').value = '0899123456';
  h.doc.querySelector('#c-items .item-product').value = 'ТЕСТ ПРОДУКТ';
  h.doc.querySelector('#c-items .item-qty').value = '1';
  return h;
}
function saveBtn(h) { return btnExact(h.doc.getElementById('client-modal'), '✓ Запази заявката'); }
async function submitNew(h) { realClick(h.w, saveBtn(h)); await ticks(); }

function rejected(h, label) {
  ok(label + ' → червен toast „' + BAD_MSG + '"',
    h.colors.some(x => x[0] === BAD_MSG && x[1] === '#dc2626'), JSON.stringify(h.colors));
  ok(label + ' → няма POST', !posted(h.calls));
  ok(label + ' → без confirm', h.calls.confirm.length === 0);
  ok(label + ' → бутонът остава активен', !saveBtn(h).disabled && h.w.coSubmitting === false);
  ok(label + ' → модалът остава отворен', h.doc.getElementById('client-modal').classList.contains('open'));
}

function stubPatch(w) {
  const s = { n: 0, bodies: [] };
  w.sbPatch = function (t, f, b) { s.n++; s.bodies.push(JSON.parse(JSON.stringify(b))); return Promise.resolve({ ok: true }); };
  return s;
}
async function correct(h, dateVal, asText) {
  const patch = stubPatch(h.w);
  h.w.openCorrection('o-1', 'client_orders');
  await ticks(4);
  const el = h.doc.getElementById('edt-date');
  if (asText) el.type = 'text';
  el.value = dateVal;
  realClick(h.w, btn(h.doc.getElementById('correction-modal'), 'Запази корекцията'), 'Запази корекцията');
  await ticks(6);
  return patch;
}

(async function run() {

  section('1. Нова заявка — година с 5 цифри (случаят 0039 / 0046)');
  {
    const h = newForm(true, '72026-02-05');
    ok('предпоставка: полето държи 72026-02-05', h.doc.getElementById('c-date').value === '72026-02-05');
    await submitNew(h);
    rejected(h, '72026-02-05');
  }

  section('2. Нова заявка — граници на годината');
  {
    const h = newForm(true, '2019-12-31');
    await submitNew(h);
    rejected(h, '2019-12-31');
  }
  {
    const h = newForm(true, '2101-01-01');
    await submitNew(h);
    rejected(h, '2101-01-01');
    ok('2101-01-01 → НЕ е стария toast за бъдеще', !toasted(h.calls, FUTURE_MSG));
  }
  {
    const h = newForm(false, '2020-01-01');
    await submitNew(h);
    ok('2020-01-01 → без toast за невалидна дата', !toasted(h.calls, BAD_MSG), JSON.stringify(h.calls.toast));
    ok('2020-01-01 → стига до confirm (минала дата)',
      h.calls.confirm.some(m => String(m).indexOf('преди днес') >= 0), JSON.stringify(h.calls.confirm));
    ok('2020-01-01 + отказ на confirm → няма POST', !posted(h.calls));
  }
  {
    const h = newForm(true, '2020-01-01');
    await submitNew(h);
    ok('2020-01-01 + потвърждение → POST тръгва', posted(h.calls));
  }

  section('3. Нова заявка — несъществуващ календарен ден');
  {
    const h = newForm(true, '2026-02-30', true);
    ok('предпоставка: полето (text) държи 2026-02-30', h.doc.getElementById('c-date').value === '2026-02-30');
    await submitNew(h);
    rejected(h, '2026-02-30');
  }
  {
    const h = newForm(true, '2028-02-29', true);
    await submitNew(h);
    ok('2028-02-29 (високосна) → не се отхвърля като невалидна', !toasted(h.calls, BAD_MSG), JSON.stringify(h.calls.toast));
  }
  {
    const h = newForm(true, '2026-2-05', true);
    await submitNew(h);
    rejected(h, '2026-2-05 (не гггг-мм-дд)');
  }

  section('4. Нова заявка — днес и бъдеща валидна дата');
  {
    const h = newForm(true, dayOffset(0));
    await submitNew(h);
    ok('днес → POST тръгва', posted(h.calls), JSON.stringify(h.calls.toast));
    ok('днес → без confirm', h.calls.confirm.length === 0);
    ok('днес → без toast за невалидна дата', !toasted(h.calls, BAD_MSG));
    const p = h.calls.post.find(x => /client_orders/.test(x.url));
    const body = p && (typeof p.body === 'string' ? JSON.parse(p.body) : p.body);
    ok('днес → записаната date е today()', body && body.date === h.w.today(), body && body.date);
  }
  {
    const h = newForm(true, dayOffset(3));
    await submitNew(h);
    ok('бъдеща валидна → старият toast „' + FUTURE_MSG + '"', toasted(h.calls, FUTURE_MSG), JSON.stringify(h.calls.toast));
    ok('бъдеща валидна → не „' + BAD_MSG + '"', !toasted(h.calls, BAD_MSG));
    ok('бъдеща валидна → няма POST', !posted(h.calls));
  }

  section('5. Нова заявка — празно поле: отказ (решение 03.12.2026)');
  {
    const h = newForm(true, '');
    ok('предпоставка: полето е празно', h.doc.getElementById('c-date').value === '');
    await submitNew(h);
    rejected(h, 'празна дата');
  }
  {
    const h = newForm(true, '   ', true);
    await submitNew(h);
    rejected(h, 'само интервали');
  }

  section('6. Функцията coIsValidDate');
  {
    const h = env();
    const f = h.w.coIsValidDate;
    const cases = [
      ['2020-01-01', true], ['2100-12-31', true], ['2028-02-29', true],
      ['2019-12-31', false], ['2101-01-01', false], ['72026-02-05', false],
      ['2026-02-30', false], ['2027-02-29', false], ['2026-13-01', false], ['2026-00-10', false],
      ['2026-04-31', false], ['', false], [null, false], [' 2026-01-01', false]
    ];
    cases.forEach(c => ok('coIsValidDate(' + JSON.stringify(c[0]) + ') = ' + c[1], f(c[0]) === c[1]));
  }

  section('7. Корекция — същото правило за променена дата');
  {
    const h = env();
    const p = await correct(h, '72026-02-05');
    ok('корекция 72026-02-05 → отказ', p.n === 0 && toasted(h.calls, BAD_MSG), 'n=' + p.n + ' ' + JSON.stringify(h.calls.toast));
  }
  {
    const h = env();
    const p = await correct(h, '2019-12-31');
    ok('корекция 2019-12-31 → отказ', p.n === 0 && toasted(h.calls, BAD_MSG));
  }
  {
    const h = env();
    const p = await correct(h, '2026-02-30', true);
    ok('корекция 2026-02-30 → отказ', p.n === 0 && toasted(h.calls, BAD_MSG));
  }
  {
    const h = env();
    const p = await correct(h, '');
    ok('корекция: дата сменена на празна → отказ', p.n === 0 && toasted(h.calls, BAD_MSG),
      'n=' + p.n + ' ' + JSON.stringify(h.calls.toast));
    ok('корекция: празна → червен toast', h.colors.some(x => x[0] === BAD_MSG && x[1] === '#dc2626'));
    ok('корекция: празна → модалът остава отворен', h.doc.getElementById('correction-modal').classList.contains('open'));
  }
  {
    const h = env();
    const p = await correct(h, dayOffset(-8));
    ok('корекция с валидна по-стара дата → минава', p.n === 1 && !toasted(h.calls, BAD_MSG), 'n=' + p.n);
  }
  {
    /* Стар запис с дата извън правилото, която НЕ се пипа — корекцията на друго
       не се блокира. Нарочно 2019, не 72026: при rec.date '72026-…' корекцията
       увисва още в openCorrection (addBgWorkdays върху Invalid Date — безкраен
       цикъл), което е отделна, заварена точка: claude/open/03-12-co-addbgworkdays-invalid-loop.md. */
    const h = env({ order: oldOrder({ date: '2019-06-10', created_at: '2019-06-10T12:00:00' }) });
    const p = await correct(h, '2019-06-10');
    ok('непроменена невалидна стара дата → не се блокира', p.n === 1 && !toasted(h.calls, BAD_MSG), 'n=' + p.n);
  }

  report();
})();
