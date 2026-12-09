/* Справочници, етап С1 (сесия spravochnici-s1, 09.12.2026) — записите в
   order_restrictions, bulletin_promotions и петте warranty_* минават САМО през
   едж функцията spravochnici-api. Проектът: claude/spravochnici-razliki-dizajn.md.

   Какво заковава:
   1. Реален клик за всяко действие (S1–S3, S8–S18) → точно една заявка към
      spravochnici-api с очакваното действие и тяло; шпионин на fetch —
      0 POST / PATCH / DELETE към /rest/v1/<7-те таблици>.
   2. Ключовете, които браузърът праща, ⊆ белите списъци в handler.ts.
   3. Грешка (403) → червен toast с причината, формата остава отворена.
   4. Двоен клик → една заявка.
   5. „Използва се“ (409 in_use) → тостът е текстът на сървъра, буква по буква.
   6. Статично (правило 7): никъде в браузърния код (корена) и в tools/ няма
      sbPost / sbPostReturn / sbPatch / sbDelete или fetch с метод за запис към
      7-те таблици.
   7. REF_STORES / REF_SECTORS в reference.js = копията в handler.ts.

   Мутационна проверка (09.12.2026), всеки мутант върнат след пуска; базата
   преди и след кръга — exit 0 (този тест и Deno тестовете на функцията):
   B1 submitRestriction пак пише с sbPost('order_restrictions')   — СЪБОРЕН
   B2 ref_entry_save — по заявка на подкатегория                   — СЪБОРЕН
   B3 без пазача за двоен клик в spravochniciApi                    — СЪБОРЕН
   B4 сервизни точки — модалът се затваря при грешка                — СЪБОРЕН
   B5 промоцията праща created_by във fields                        — СЪБОРЕН
   Сървърът (handler.test.ts):
   S1 ref_name_delete без проверката „използва се“                  — СЪБОРЕН
   S2 manager в правата на promo_save                               — СЪБОРЕН
   S3 ref_entry_save — insert по ред, не всичко или нищо            — СЪБОРЕН
   S4 без белия списък на ключовете в тялото                        — СЪБОРЕН
   Неубити: няма.

   Пускане: node tests/spravochnici-s1.test.js .
*/
'use strict';

const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, fire, ok, section, report, ticks, btn } = H;

const ROOT = path.resolve(process.argv[2] || '.');
const TABLES = ['order_restrictions', 'bulletin_promotions', 'warranty_templates', 'warranty_brands',
  'warranty_subcategories', 'warranty_entries', 'warranty_service_locations'];
const REST_WRITE = new RegExp('/rest/v1/(' + TABLES.join('|') + ')\\b');

const HANDLER = fs.readFileSync(path.join(ROOT, 'supabase/functions/spravochnici-api/handler.ts'), 'utf8');
function constList(name) {
  const m = HANDLER.match(new RegExp('export const ' + name + ' = (\\[[\\s\\S]*?\\]);'));
  if (!m) throw new Error('няма ' + name + ' в handler.ts');
  return JSON.parse(m[1].replace(/,\s*\]/, ']'));
}
const WL = {
  restriction_save: constList('RESTR_FIELDS'), promo_save: constList('PROMO_FIELDS'),
  ref_entry_save: constList('ENTRY_FIELDS'), ref_locations_save: constList('LOC_FIELDS'),
  ref_template_save: constList('TPL_FIELDS'),
};

const ADMIN = { id: 'u-a', email: 'a@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };
const ACC = { id: 'u-b', email: 'b@temax.bg', display_name: 'Счетоводство', role: 'accounting', store_name: 'Централен офис' };
const RID = '11111111-1111-4111-8111-111111111111';

function data() {
  return {
    order_restrictions: [{ id: RID, restricted_stores: ['Централен офис'], start_date: '2026-12-01', end_date: '2026-12-31', active: true, note: '' }],
    stores: [{ name: 'Троян' }, { name: 'Логистичен склад Добрич' }],
    warranty_subcategories: [{ id: 10, name: 'Бормашини' }, { id: 11, name: 'Свободна' }],
    warranty_brands: [{ id: 1, name: 'Bosch' }, { id: 2, name: 'Празна' }],
    warranty_entries: [{ id: 100, brand_id: 1, subcategory_id: 10 }],
    warranty_templates: [{ id: 't1', filename: 'hobby.pdf', label: 'Hobby', sort_order: 1, sectors: ['Машини'] }],
    /* GET с brand_id=eq.N — филтрира като PostgREST (refDeletePrompt брои по марка) */
    warranty_service_locations: url => [{ id: 200, brand_id: 1, store_name: 'Троян', service_name: 'Стар' }]
      .filter(r => { const m = String(url).match(/brand_id=eq\.(\d+)/); return !m || String(r.brand_id) === m[1]; }),
    bulletin_promotions: [],
  };
}

function env(user, extra) {
  const h = boot(Object.assign({ modules: ['bulletin.js', 'admin.js', 'reference.js'], user, data: data() }, extra || {}));
  h.w.currentSession = 'test-session';
  h.toasts = [];
  const t = h.w.toast;
  h.w.toast = (m, c) => { h.toasts.push([String(m), c]); return t(m, c); };
  /* шпионинът — всяка заявка, както я вижда мрежата */
  h.raw = [];
  const orig = h.w.fetch;
  h.w.fetch = function (u, i) {
    h.raw.push({ url: String(u), method: String((i && i.method) || 'GET').toUpperCase() });
    return orig.apply(this, arguments);
  };
  return h;
}
const restWrites = h => h.raw.filter(r => r.method !== 'GET' && REST_WRITE.test(r.url));
const spr = h => h.calls.spravochnici;
const last = h => spr(h)[spr(h).length - 1] || {};
const red = h => h.toasts.filter(t => t[1] === '#dc2626').map(t => t[0]);
const green = h => h.toasts.filter(t => t[1] !== '#dc2626').map(t => t[0]);
function keysOk(body) {
  const wl = WL[body.action];
  if (!wl) return true;
  const src = body.action === 'ref_locations_save' ? (body.rows || []) : [body.fields || {}];
  return src.every(o => Object.keys(o).every(k => wl.indexOf(k) >= 0));
}

(async function run() {
  const all = [];   /* всички тела към функцията — за белия списък */

  section('1. Забрани (S1–S3) — admin');
  {
    const h = env(ADMIN);
    const { w, doc } = h;
    w.loadRestrictionsAdmin();
    await ticks();
    realClick(w, btn(doc.getElementById('restrictions-body'), '⏸ Спри'), '⏸ Спри');
    await ticks();
    ok('S2 ⏸ Спри → restriction_toggle {id, active:false}', last(h).action === 'restriction_toggle' && last(h).id === RID && last(h).active === false, JSON.stringify(last(h)));
    realClick(w, btn(doc.getElementById('restrictions-body'), '✕'), '✕');
    await ticks();
    ok('S3 ✕ → confirm и restriction_delete {id}', h.calls.confirm.length === 1 && last(h).action === 'restriction_delete' && last(h).id === RID, JSON.stringify(last(h)));
    ok('S3 зелен „Изтрито“', green(h).indexOf('✅ Изтрито!') >= 0, JSON.stringify(h.toasts));
    w.openRestrictionModal();
    await ticks();
    const cb = doc.querySelector('.restriction-store-cb[value="Троян"]');
    cb.checked = true;
    doc.getElementById('restr-end').value = '2026-12-31';
    doc.getElementById('restr-note').value = '  инвентаризация ';
    const save = btn(doc.getElementById('restriction-modal-ov'), 'Запази забраната');
    realClick(w, save, 'Запази забраната');
    realClick(w, save, 'Запази забраната (втори път)');
    await ticks();
    const saves = spr(h).filter(b => b.action === 'restriction_save');
    ok('двоен клик → една заявка restriction_save', saves.length === 1, 'заявки: ' + saves.length);
    const f = saves[0] && saves[0].fields;
    ok('S1 тяло: обектите, датите, бележката (trim) — без active / created_by',
      f && JSON.stringify(f.restricted_stores) === '["Троян"]' && f.end_date === '2026-12-31' && f.note === 'инвентаризация' &&
      !('active' in f) && !('created_by' in f), JSON.stringify(f));
    ok('пропускът е в тялото', saves[0] && saves[0].session === 'test-session');
    ok('S1 модалът е затворен, зелен тост', !doc.getElementById('restriction-modal-ov') && green(h).indexOf('✅ Забраната е зададена!') >= 0);
    ok('0 записа към /rest/v1 за 7-те таблици', restWrites(h).length === 0, JSON.stringify(restWrites(h)));
    all.push(...spr(h));
  }

  section('2. Грешка от сървъра (403) — червен тост, формата остава');
  {
    const h = env(ADMIN, { spravochnici: b => ({ status: 403, body: { ok: false, reason: 'forbidden', message: 'Нямате право за това действие.' } }) });
    const { w, doc } = h;
    w.openRestrictionModal();
    await ticks();
    doc.querySelector('.restriction-store-cb').checked = true;
    doc.getElementById('restr-end').value = '2026-12-31';
    realClick(w, btn(doc.getElementById('restriction-modal-ov'), 'Запази забраната'), 'Запази');
    await ticks();
    ok('червен тост с причината', red(h).indexOf('Грешка при запис: Нямате право за това действие.') >= 0, JSON.stringify(h.toasts));
    ok('модалът остава отворен', !!doc.getElementById('restriction-modal-ov'));
    ok('няма зелен тост', green(h).length === 0, JSON.stringify(green(h)));
    realClick(w, btn(doc.getElementById('restriction-modal-ov'), 'Запази забраната'), 'Запази отново');
    await ticks();
    ok('след грешка може пак (ключът за двоен клик е освободен)', spr(h).length === 2, 'заявки: ' + spr(h).length);
  }

  section('3. Промоции (S8–S10) — accounting');
  {
    const h = env(ACC);
    const { w, doc } = h;
    w.renderBulletin = function () {};      /* целият Бюлетин не е нужен — само секцията */
    w.reloadPromotions = function () { return Promise.resolve(); };
    w.bulPromotions = [{ id: 5, title: 'Есен', description: '', department: 'all', start_date: '2026-12-01', end_date: '2026-12-10', active: true }];
    const box = doc.createElement('div'); box.id = 'promo-test'; doc.body.appendChild(box);
    box.innerHTML = w.renderPromotionsSection();
    realClick(w, btn(box, '+ Добави промоция'), '+ Добави промоция');
    doc.getElementById('pm-title').value = ' Зима ';
    doc.getElementById('pm-end').value = '2027-01-31';
    realClick(w, btn(doc.getElementById('promo-modal-ov'), 'Добави'), 'Добави');
    await ticks();
    let b = last(h);
    ok('S8 нова → promo_save без id; без active / created_by', b.action === 'promo_save' && !('id' in b) && b.fields.title === 'Зима' &&
      !('active' in b.fields) && !('created_by' in b.fields), JSON.stringify(b));
    ok('S8 зелен тост', green(h).indexOf('✅ Промоцията е добавена!') >= 0);
    realClick(w, box.querySelector('button[onclick^="openPromoModal(this.dataset.id)"]'), '✏️');
    realClick(w, btn(doc.getElementById('promo-modal-ov'), '💾 Запази'), '💾 Запази');
    await ticks();
    b = last(h);
    ok('S8 редакция → promo_save {id:"5"}', b.action === 'promo_save' && String(b.id) === '5', JSON.stringify(b));
    realClick(w, box.querySelector('button[onclick^="deletePromo"]'), '✕');
    await ticks();
    b = last(h);
    ok('S9 ✕ → promo_deactivate {id}', b.action === 'promo_deactivate' && String(b.id) === '5', JSON.stringify(b));
    ok('S9 махната от списъка, „✓ Изтрита“', w.bulPromotions.length === 0 && green(h).indexOf('✓ Изтрита') >= 0);
    w.bulPromotions = [{ id: 6, title: 'Стара', start_date: '2026-11-01', end_date: '2026-11-05', active: true, department: 'all' }];
    box.innerHTML = w.renderPromotionsSection();
    realClick(w, btn(box, '↻ Продължи'), '↻ Продължи');
    doc.getElementById('pmx-end').value = '2026-12-20';
    realClick(w, btn(doc.getElementById('promo-ext-ov'), '✓ Продължи'), '✓ Продължи');
    await ticks();
    b = last(h);
    ok('S10 → promo_extend {id, end_date}', b.action === 'promo_extend' && String(b.id) === '6' && b.end_date === '2026-12-20', JSON.stringify(b));
    ok('S10 локално обновено, зелен тост', w.bulPromotions[0].end_date === '2026-12-20' && green(h).indexOf('✅ Промоцията е удължена!') >= 0);
    ok('0 записа към /rest/v1 за 7-те таблици', restWrites(h).length === 0, JSON.stringify(restWrites(h)));
    all.push(...spr(h));
  }

  section('4. Справочник: бланки, марки, подкатегории (S11–S15) — accounting');
  {
    const h = env(ACC);
    const { w, doc } = h;
    w.loadReference();
    await ticks();
    w.openRefAdminList();
    const ov = () => doc.getElementById('ref-admin-ov');
    const cb = ov().querySelector('[data-tpl-sectors="t1"] input[data-sector="5"]');   /* Баня */
    cb.checked = true; fire(w, cb, 'change');
    await ticks();
    let b = last(h);
    ok('S11 отметка → ref_template_save {sectors}', b.action === 'ref_template_save' && b.id === 't1' &&
      JSON.stringify(b.fields) === '{"sectors":["Машини","Баня"]}', JSON.stringify(b));
    realClick(w, ov().querySelector('button[onclick^="refTemplateRenamePrompt"]'), '✏️ бланка');
    doc.getElementById('reftpl-label').value = ' Хоби ';
    realClick(w, btn(doc.getElementById('reftpl-ov'), 'Запази'), 'Запази бланка');
    await ticks();
    b = last(h);
    ok('S12 → ref_template_save {label}', b.action === 'ref_template_save' && JSON.stringify(b.fields) === '{"label":"Хоби"}', JSON.stringify(b));

    w.openRefAdminList();
    realClick(w, ov().querySelector('button[onclick="refRenamePrompt(\'warranty_brands\',\'1\')"]'), '✏️ Bosch');
    doc.getElementById('refrn-name').value = 'Bosch PRO';
    realClick(w, btn(doc.getElementById('refrn-ov'), 'Запази'), 'Запази марка');
    await ticks();
    b = last(h);
    ok('S13 → ref_name_save {kind:brand, id, name}', b.action === 'ref_name_save' && b.kind === 'brand' && String(b.id) === '1' && b.name === 'Bosch PRO', JSON.stringify(b));

    w.openRefAdminList();
    realClick(w, ov().querySelectorAll('button[onclick^="refQuickAdd"]')[1], '+ Добави подкатегория');
    doc.getElementById('refqa-name').value = 'Адаптери';
    realClick(w, btn(doc.getElementById('refqa-ov'), 'Добави'), 'Добави');
    await ticks();
    b = last(h);
    ok('S15 → ref_name_save {kind:subcategory, name} без id', b.action === 'ref_name_save' && b.kind === 'subcategory' && b.name === 'Адаптери' && !('id' in b), JSON.stringify(b));

    w.openRefAdminList();
    const n0 = spr(h).length;
    realClick(w, ov().querySelector('button[onclick="refDeletePrompt(\'warranty_brands\',\'1\')"]'), '🗑 Bosch');
    await ticks();
    ok('S14 Bosch (използва се) — локалният отказ, без заявка', spr(h).length === n0 && red(h).some(t => t.indexOf('⚠️ Не може да се изтрие — използва се в 1 гаранционен запис() и 1 сервизна точка/и.') === 0), JSON.stringify(red(h)));
    realClick(w, ov().querySelector('button[onclick="refDeletePrompt(\'warranty_subcategories\',\'11\')"]'), '🗑 Свободна');
    await ticks();
    b = last(h);
    ok('S14 свободна → confirm и ref_name_delete {kind:subcategory, id}', b.action === 'ref_name_delete' && b.kind === 'subcategory' && String(b.id) === '11', JSON.stringify(b));
    ok('0 записа към /rest/v1 за 7-те таблици', restWrites(h).length === 0, JSON.stringify(restWrites(h)));
    all.push(...spr(h));
  }

  section('5. „Използва се“ на сървъра (409) — тостът е текстът на сървъра');
  {
    const MSG = '⚠️ Не може да се изтрие — използва се в 3 гаранционен запис(а). Изтрий ги първо.';
    const h = env(ADMIN, { spravochnici: b => b.action === 'ref_name_delete' ? { status: 409, body: { ok: false, reason: 'in_use', message: MSG } } : null });
    const { w, doc } = h;
    w.loadReference();
    await ticks();
    w.openRefAdminList();
    realClick(w, doc.querySelector('#ref-admin-ov button[onclick="refDeletePrompt(\'warranty_brands\',\'2\')"]'), '🗑 Празна');
    await ticks();
    ok('червен тост = текстът на сървъра, буква по буква', red(h).indexOf(MSG) >= 0, JSON.stringify(red(h)));
    ok('няма „Изтрито“', green(h).indexOf('✅ Изтрито!') < 0);
  }

  section('6. Гаранционен запис и сервизни точки (S16–S18) — admin');
  {
    const h = env(ADMIN);
    const { w, doc } = h;
    w.loadReference();
    await ticks();
    w.openRefEntryModal(null);
    doc.querySelectorAll('.re-subcat-cb').forEach(c => { c.checked = true; });
    doc.getElementById('re-brand').value = '2';
    doc.getElementById('re-covers').value = 'всичко';
    doc.getElementById('re-questions').value = 'Кога?\n\nБон?';
    const add = btn(doc.getElementById('refe-ov'), 'Добави');
    realClick(w, add, 'Добави запис');
    realClick(w, add, 'Добави запис (втори път)');
    await ticks();
    const saves = spr(h).filter(b => b.action === 'ref_entry_save');
    ok('S17 две подкатегории → ЕДНА заявка (и при двоен клик)', saves.length === 1, 'заявки: ' + saves.length);
    let b = saves[0] || {};
    ok('S17 тяло: brand_id, subcategory_ids, fields — без brand_id / updated_at в fields',
      String(b.brand_id) === '2' && JSON.stringify(b.subcategory_ids) === '["10","11"]' && b.fields && b.fields.covers === 'всичко' &&
      b.fields.question_1 === 'Кога?' && b.fields.question_2 === 'Бон?' && !('brand_id' in b.fields) && !('updated_at' in b.fields), JSON.stringify(b));
    ok('S17 зелен „Добавени 2 записа“', green(h).indexOf('✅ Добавени 2 записа!') >= 0, JSON.stringify(h.toasts));

    w.refSelBrand = '1'; w.refSelSubcat = '10';
    w.refEntry = { id: 100, brand_id: 1, subcategory_id: 10, covers: 'x' };
    w.openRefEntryModal(100);
    realClick(w, btn(doc.getElementById('refe-ov'), 'Запази'), 'Запази запис');
    await ticks();
    b = last(h);
    ok('S17 редакция → ref_entry_save {id, subcategory_ids:[една]}', b.action === 'ref_entry_save' && String(b.id) === '100' && JSON.stringify(b.subcategory_ids) === '["10"]', JSON.stringify(b));
    w.openRefEntryModal(100);
    realClick(w, btn(doc.getElementById('refe-ov'), '🗑 Изтрий запис'), '🗑 Изтрий запис');
    await ticks();
    b = last(h);
    ok('S16 → confirm и ref_entry_delete {id}', b.action === 'ref_entry_delete' && String(b.id) === '100', JSON.stringify(b));

    w.refSelBrand = '1';
    w.refLocations = [{ id: 200, brand_id: 1, store_name: 'Троян', service_name: 'Стар' }];
    w.openRefLocationsModal();
    const tr = doc.querySelector('#refl-table tr[data-store="Шумен"]');
    tr.querySelector('.rl-name').value = ' Сервиз Шумен ';
    realClick(w, btn(doc.getElementById('refl-ov'), 'Запази всички'), 'Запази всички');
    await ticks();
    b = last(h);
    ok('S18 → ЕДНА заявка ref_locations_save {brand_id, rows} — празните редове пропуснати, без id',
      b.action === 'ref_locations_save' && String(b.brand_id) === '1' && b.rows.length === 2 &&
      b.rows.map(r => r.store_name).join('|') === 'Троян|Шумен' && b.rows[1].service_name === 'Сервиз Шумен' &&
      b.rows.every(r => !('id' in r) && !('brand_id' in r)), JSON.stringify(b));
    ok('S18 модалът е затворен, зелен тост', !doc.getElementById('refl-ov') && green(h).indexOf('✅ Сервизните точки са записани!') >= 0);
    ok('0 записа към /rest/v1 за 7-те таблици', restWrites(h).length === 0, JSON.stringify(restWrites(h)));
    all.push(...spr(h));
  }

  section('7. Сервизни точки при грешка — формата остава (беше: затваряше се)');
  {
    const h = env(ADMIN, { spravochnici: b => ({ status: 500, body: { ok: false, reason: 'partial', message: 'Част от записите не бяха запазени' } }) });
    const { w, doc } = h;
    w.refSelBrand = '1'; w.refLocations = [];
    w.openRefLocationsModal();
    doc.querySelector('#refl-table tr[data-store="Шумен"] .rl-name').value = 'С';
    realClick(w, btn(doc.getElementById('refl-ov'), 'Запази всички'), 'Запази всички');
    await ticks();
    ok('червен тост „Част от записите не бяха запазени“', red(h).indexOf('Част от записите не бяха запазени') >= 0, JSON.stringify(h.toasts));
    ok('модалът остава отворен с въведеното', !!doc.getElementById('refl-ov') &&
      doc.querySelector('#refl-table tr[data-store="Шумен"] .rl-name').value === 'С');
  }

  section('8. Ключовете, които браузърът праща ⊆ белите списъци в handler.ts');
  {
    const actions = Array.from(new Set(all.map(b => b.action))).sort();
    ok('всичките 12 действия са минати с клик', actions.length === 12, actions.join(', '));
    const badOnes = all.filter(b => !keysOk(b));
    ok('нито едно поле извън белия списък', badOnes.length === 0, JSON.stringify(badOnes));
  }

  section('9. Правило 7 — никакъв REST запис към 7-те таблици в браузърния код и tools/');
  {
    const files = fs.readdirSync(ROOT).filter(f => /\.js$/.test(f)).map(f => path.join(ROOT, f));
    (function walk(d) {
      fs.readdirSync(d, { withFileTypes: true }).forEach(e => {
        const p = path.join(d, e.name);
        if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); } else if (/\.js$/.test(e.name)) files.push(p);
      });
    })(path.join(ROOT, 'tools'));
    /* Запис с таблица в ПРОМЕНЛИВА — проследени на ръка (09.12.2026); никоя не е от 7-те.
       Ново място с променлива → пада, докато не се проследи и впише тук. */
    const KNOWN_VARIABLE = {
      'bulletin.js|attSetWidth': 'bulletin_tasks / recurring_tasks',
      'shared.js|setStatus': 'statusTargetTable — transport_orders / client_orders',
      'shared.js|revertStatus': 'transport_orders / client_orders',
      'shared.js|submitCorrection': 'correctionTargetTable — transport_orders / client_orders',
      'stock-differences.js|submitSDFileRemove': 'stock_differences / differences_reports',
      'stock-differences.js|sdNoteNotify': 'storno_notes / storno_note_replies',
    };
    const fnAt = (src, idx) => { const re = /function\s+([A-Za-z0-9_$]+)\s*\(/g; let mm, n = '(горно ниво)'; while ((mm = re.exec(src)) && mm.index < idx) n = mm[1]; return n; };
    const hits = [], seenVar = {};
    const reHelper = /\b(sbPost|sbPostReturn|sbPatch|sbDelete)\(\s*([^,)]*)/g;
    files.forEach(f => {
      const src = fs.readFileSync(f, 'utf8');
      const rel = path.relative(ROOT, f).replace(/\\/g, '/');
      let m;
      while ((m = reHelper.exec(src))) {
        const arg = m[2].trim();
        if (rel === 'shared.js' && arg === 't') continue;                  // самите дефиниции
        if (!arg) continue;                                                // „sbPatch()“ в коментар
        const where = rel + ':' + src.slice(0, m.index).split('\n').length + ' ' + fnAt(src, m.index) + ' ' + m[1] + '(' + arg + ')';
        const lit = arg.match(/^['"]([a-z_0-9]+)['"]$/);
        if (lit) { if (TABLES.indexOf(lit[1]) >= 0) hits.push(where); continue; }
        const key = rel + '|' + fnAt(src, m.index);
        if (KNOWN_VARIABLE[key]) { seenVar[key] = true; continue; }
        hits.push(where + '  ← таблица в променлива на непознато място: проследи и впиши в KNOWN_VARIABLE');
      }
      const reRaw = /method\s*:\s*['"](POST|PATCH|DELETE|PUT)['"]/g;
      while ((m = reRaw.exec(src))) {
        const ctx = src.slice(Math.max(0, m.index - 400), m.index + 200);
        if (REST_WRITE.test(ctx)) hits.push(path.relative(ROOT, f) + ':' + src.slice(0, m.index).split('\n').length + ' fetch ' + m[1]);
      }
    });
    ok('0 места (' + files.length + ' файла)', hits.length === 0, '\n      ' + hits.join('\n      '));
    const stale = Object.keys(KNOWN_VARIABLE).filter(k => !seenVar[k]);
    ok('KNOWN_VARIABLE без остарели записи', stale.length === 0, stale.join(', '));
  }

  section('10. Копията в handler.ts = reference.js');
  {
    const h = env(ADMIN);
    ok('REF_STORES', JSON.stringify(constList('REF_STORES')) === JSON.stringify(Array.from(h.w.REF_STORES)));
    ok('REF_SECTORS', JSON.stringify(constList('REF_SECTORS')) === JSON.stringify(Array.from(h.w.REF_SECTORS)));
  }

  report();
})();
