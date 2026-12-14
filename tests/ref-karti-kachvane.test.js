/* Рекламации → „⚙️ Управление на записи“ → „➕ Нова карта“ (сесия
   ref-karti-kachvane, 13.12.2026, решение на Тенчо 1–6).

   PDF (до 10 MB) + име + поне един сектор → POST в Storage
   bulletin-files/warranty-templates/<timestamp>_<безопасно име>.pdf →
   spravochnici-api ref_template_create с ПЪЛНИЯ публичен адрес → картата
   излиза под сектора с линк към адреса. Старите карти (filename = само име)
   — линкът остава warranty-templates/<име>.

   Какво заковава (реален клик по inline onclick, reference.js в реда от
   index.html заедно с shared.js):
   а) PDF + име + сектор → качване в правилния път, ref_template_create с
      пълния адрес, картата излиза под сектора с линк към адреса; адресът,
      който строи браузърът, минава TPL_URL_RE от handler.ts (синхрон);
   б) не-PDF и над 10 MB → червен toast, нито качване, нито API;
      точно 10 MB → минава (граница);
   в) без име / без сектор → бутонът не записва (нито качване, нито API);
   г) провал на API след качването → червен toast + DELETE на същия файл;
      провал на качването → нито API, нито DELETE;
   д) старите карти — линкът е warranty-templates/<име>;
   е) потребител без права (обект, управител) → няма бутон;
   ж) едж функцията (Deno, ако има deno): ref_template_create отказва без
      права, чужд адрес, празно име, непознат сектор — тестовете са в
      supabase/functions/spravochnici-api/handler.test.ts; тук се пускат с
      --filter ref_template_create. Без deno (CI) — ⚠️ и прескачане.

   Мутационна проверка (13.12.2026), всеки мутант върнат след пуска; чистият
   код преди и след кръга — exit 0:
   M1 refTplFileError без проверка за PDF (isPdf = true)          — СЪБОРЕН
   M2 refTplHref — линкът винаги през warranty-templates/           — СЪБОРЕН
   M3 без DELETE на качения файл при провал на API                  — СЪБОРЕН
   M4 ref_template_create без проверка на правата (ACTION_ROLES с
      manager и logistics) — handler.test.ts през секция ж           — СЪБОРЕН
   M5 TPL_URL_RE пуска друг bucket (bulletin-files → [a-z-]+)       — СЪБОРЕН

   Пускане: node tests/ref-karti-kachvane.test.js .
*/
'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, section, report, ticks, btn } = H;

const ROOT = path.resolve(process.argv[2] || '.');
const SB = 'https://xiwkdiqqplgdcrkewgtv.supabase.co';
const PUB_PREFIX = SB + '/storage/v1/object/public/bulletin-files/warranty-templates/';
const UP_PREFIX = SB + '/storage/v1/object/bulletin-files/warranty-templates/';
const HANDLER = fs.readFileSync(path.join(ROOT, 'supabase/functions/spravochnici-api/handler.ts'), 'utf8');
const reM = HANDLER.match(/export const TPL_URL_RE = \/(.+)\/;/);
const TPL_URL_RE = reM ? new RegExp(reM[1]) : null;

const ADMIN = { id: 'u-a', email: 'a@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Централен офис' };
const ACC = { id: 'u-b', email: 'b@temax.bg', display_name: 'Счетоводство', role: 'accounting', store_name: 'Централен офис' };
const STORE = { id: 'u-s', email: 's@temax.bg', display_name: 'Троян', role: 'store', store_name: 'Троян' };
const MGR = { id: 'u-m', email: 'm@temax.bg', display_name: 'Управител', role: 'manager', store_name: 'Троян' };

function templates() {
  return [
    { id: 't1', filename: 'hobby.pdf', label: 'Hobby', sort_order: 1, sectors: ['Машини'] },
    { id: 't2', filename: 'smesiteli.pdf', label: 'Смесители', sort_order: 2, sectors: ['Баня'] },
  ];
}

/* opts: storage = {POST: status, DELETE: status}; api = (body) => {status, body} */
function env(user, o) {
  o = o || {};
  const h = boot({
    modules: ['reference.js'],
    user,
    data: { warranty_subcategories: [], warranty_brands: [], warranty_entries: [],
      warranty_templates: templates(), warranty_service_locations: [] },
    spravochnici: (b) => {
      if (b && b.action === 'ref_template_create') {
        if (o.api) return o.api(b);
        return { status: 200, body: { ok: true, row: Object.assign({ id: 'new-1', sort_order: 3 }, b.fields) } };
      }
      return null;
    },
  });
  h.storage = [];
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    init = init || {};
    if (String(url).indexOf('/storage/v1/object/') >= 0) {
      const m = String(init.method || 'GET').toUpperCase();
      h.storage.push({ url: String(url), method: m, body: init.body, headers: init.headers || {} });
      const st = (o.storage && o.storage[m]) || 200;
      return Promise.resolve({ ok: st < 400, status: st, json: () => Promise.resolve({}) });
    }
    return orig.apply(this, arguments);
  };
  h.colors = [];
  const t = h.w.toast;
  h.w.toast = (m, c) => { h.colors.push([m, c]); return t(m, c); };
  h.api = () => h.calls.spravochnici.filter(b => b && b.action === 'ref_template_create');
  return h;
}
function fakeFile(name, type, size) { return { name, type, size }; }

async function openNew(h) {
  h.w.loadReference(); await ticks(6);
  const g = btn(h.doc, '⚙️ Управление на записи');
  if (!g) return false;
  realClick(h.w, g, 'Управление');
  const nb = h.doc.getElementById('reftpl-new-btn');
  if (!nb) return false;
  realClick(h.w, nb, 'Нова карта');
  return !!h.doc.getElementById('reftpl-new-ov');
}
function fill(h, file, label, sectorIdx) {
  const inp = h.doc.getElementById('reftpl-new-file');
  Object.defineProperty(inp, 'files', { value: file ? [file] : [], configurable: true });
  h.doc.getElementById('reftpl-new-label').value = label;
  (sectorIdx || []).forEach(i => { h.doc.querySelector('#reftpl-new-sectors input[data-sector="' + i + '"]').checked = true; });
}
async function save(h) {
  realClick(h.w, h.doc.getElementById('reftpl-new-save'), 'Качи и запиши');
  await ticks(10);
}
function sectorHrefs(h, name) {
  const b = Array.from(h.doc.querySelectorAll('#ref-sector-wrap button')).find(x => x.textContent.trim().indexOf(name) === 0);
  if (!b || b.disabled) return [];
  if (h.w.refOpenSector < 0 || h.w.REF_SECTORS[h.w.refOpenSector] !== name) realClick(h.w, b, name);
  const l = h.doc.getElementById('ref-sector-list');
  return l ? Array.from(l.querySelectorAll('a')).map(a => a.getAttribute('href')) : [];
}
const red = (h, txt) => h.colors.some(([m, c]) => c === '#dc2626' && String(m).indexOf(txt) >= 0);

(async function run() {
  section('а) PDF + име + сектор → качване, ref_template_create с пълния адрес, картата под сектора');
  for (const user of [ADMIN, ACC]) {
    const h = env(user);
    ok(user.role + ': модалът се отваря от „➕ Нова карта“', await openNew(h));
    fill(h, fakeFile('Гаранционна карта Hobby.pdf', 'application/pdf', 123456), '  Нова карта  ', [0, 5]);
    await save(h);
    const up = h.storage.filter(s => s.method === 'POST');
    ok('точно едно качване', up.length === 1, JSON.stringify(h.storage.map(s => s.method)));
    const u = up[0] ? up[0].url : '';
    ok('пътят е bulletin-files/warranty-templates/<timestamp>_<безопасно име>.pdf',
      /^https:\/\/xiwkdiqqplgdcrkewgtv\.supabase\.co\/storage\/v1\/object\/bulletin-files\/warranty-templates\/\d{13}_garantsionna_karta_hobby\.pdf$/.test(u), u);
    ok('Content-Type application/pdf', up[0] && up[0].headers['Content-Type'] === 'application/pdf');
    ok('тялото е самият файл', up[0] && up[0].body && up[0].body.name === 'Гаранционна карта Hobby.pdf');
    const a = h.api();
    ok('една заявка ref_template_create', a.length === 1, a.length);
    const pub = u.replace(UP_PREFIX, PUB_PREFIX);
    const f = a[0] ? a[0].fields : {};
    ok('filename = пълният публичен адрес', f.filename === pub, f.filename);
    ok('label без интервалите', f.label === 'Нова карта', f.label);
    ok('sectors в реда на REF_SECTORS', JSON.stringify(f.sectors) === JSON.stringify(['Машини', 'Баня']), JSON.stringify(f.sectors));
    ok('браузърът не праща sort_order / id', Object.keys(f).sort().join(',') === 'filename,label,sectors', Object.keys(f).join(','));
    ok('адресът минава TPL_URL_RE от handler.ts', !!TPL_URL_RE && TPL_URL_RE.test(pub), pub);
    ok('модалът е затворен', !h.doc.getElementById('reftpl-new-ov'));
    ok('зелен toast', h.calls.toast.indexOf('✅ Картата е качена') >= 0, h.calls.toast.join(' | '));
    ok('няма DELETE', !h.storage.some(s => s.method === 'DELETE'));
    ok('„Управление“ показва 3 карти', (h.doc.getElementById('ref-admin-ov') || {}).textContent.indexOf('(3)') >= 0);
    const hb = sectorHrefs(h, 'Баня');
    ok('под „Баня“ — новата с линк към адреса', hb.indexOf(pub) >= 0, JSON.stringify(hb));
    const hm = sectorHrefs(h, 'Машини');
    ok('под „Машини“ — новата + старата', hm.indexOf(pub) >= 0 && hm.indexOf('warranty-templates/hobby.pdf') >= 0, JSON.stringify(hm));
    ok('целият адрес в href (target _blank)', !!h.doc.querySelector('#ref-sector-list a[href="' + pub + '"][target="_blank"]'));
  }

  section('а2) безопасно име: само латиница/цифри/_/-; празно → karta');
  {
    const h = env(ADMIN);
    const n = h.w.refTplSafeName;
    ok('кирилица → латиница', n('Щастие Юли.PDF') === 'shtastie_yuli', n('Щастие Юли.PDF'));
    ok('опасни знаци → _', n('../a b"<x>.pdf') === 'a_b_x', n('../a b"<x>.pdf'));
    ok('само знаци → karta', n('!!!.pdf') === 'karta', n('!!!.pdf'));
    ok('до 60 знака', n('a'.repeat(200) + '.pdf').length === 60);
    const p = h.w.refTplUploadPath('Карта №1 (нова).pdf', 1765620000000);
    ok('пътят', p === 'warranty-templates/1765620000000_karta_1_nova.pdf', p);
    ok('и той минава TPL_URL_RE', TPL_URL_RE.test(SB + '/storage/v1/object/public/bulletin-files/' + p));
  }

  section('б) не-PDF и над 10 MB → червен toast, без качване и без API; точно 10 MB минава');
  for (const [file, txt, what] of [
    [fakeFile('karta.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 1000), 'Само PDF', '.docx'],
    [fakeFile('karta.pdf', 'image/png', 1000), 'Само PDF', '.pdf с тип png'],
    [fakeFile('karta.png', 'application/pdf', 1000), 'Само PDF', 'тип pdf, разширение png'],
    [fakeFile('karta.pdf', 'application/pdf', 10 * 1024 * 1024 + 1), 'над 10 MB', '10 MB + 1 байт'],
    [null, 'Избери PDF', 'без файл'],
  ]) {
    const h = env(ADMIN);
    await openNew(h);
    fill(h, file, 'Име', [0]);
    await save(h);
    ok(what + ': червен toast „' + txt + '“', red(h, txt), JSON.stringify(h.colors));
    ok(what + ': нищо не е качено', h.storage.length === 0, h.storage.length);
    ok(what + ': няма API', h.api().length === 0);
    ok(what + ': модалът остава', !!h.doc.getElementById('reftpl-new-ov'));
  }
  {
    const h = env(ADMIN);
    await openNew(h);
    fill(h, fakeFile('karta.pdf', 'application/pdf', 10 * 1024 * 1024), 'Име', [0]);
    await save(h);
    ok('точно 10 MB → качено и записано', h.storage.length === 1 && h.api().length === 1);
    const h2 = env(ADMIN);
    await openNew(h2);
    fill(h2, fakeFile('karta.PDF', '', 500), 'Име', [0]);
    await save(h2);
    ok('.PDF без тип (браузърът не го знае) → минава', h2.storage.length === 1 && h2.api().length === 1);
  }

  section('в) без име / без сектор → бутонът не записва');
  for (const [label, secs, txt, what] of [['   ', [0], 'Въведи име', 'без име'], ['Име', [], 'Избери поне един сектор', 'без сектор']]) {
    const h = env(ADMIN);
    await openNew(h);
    fill(h, fakeFile('k.pdf', 'application/pdf', 100), label, secs);
    await save(h);
    ok(what + ': червен toast', red(h, txt), JSON.stringify(h.colors));
    ok(what + ': без качване и без API', h.storage.length === 0 && h.api().length === 0);
  }

  section('г) провал на API след качването → toast + DELETE на файла; провал на качването → нищо');
  {
    const h = env(ADMIN, { api: () => ({ status: 403, body: { ok: false, reason: 'forbidden', message: 'Нямате право за това действие.' } }) });
    await openNew(h);
    fill(h, fakeFile('k.pdf', 'application/pdf', 100), 'Име', [1]);
    await save(h);
    const up = h.storage.find(s => s.method === 'POST');
    const del = h.storage.filter(s => s.method === 'DELETE');
    ok('API е викано веднъж', h.api().length === 1);
    ok('DELETE на СЪЩИЯ файл', del.length === 1 && up && del[0].url === up.url, JSON.stringify(h.storage.map(s => s.method + ' ' + s.url)));
    ok('червен toast с причината', red(h, 'Картата не е записана') && red(h, 'Нямате право') && red(h, 'каченият файл е изтрит'), JSON.stringify(h.colors));
    ok('картите са пак 2', h.w.warrantyTemplates.length === 2);
    ok('модалът остава (може пак)', !!h.doc.getElementById('reftpl-new-ov'));
    ok('бутонът е отключен', h.doc.getElementById('reftpl-new-save').disabled === false);
  }
  {
    const h = env(ADMIN, { api: () => ({ status: 500, body: { ok: false, message: 'Вътрешна грешка.' } }), storage: { DELETE: 500 } });
    await openNew(h);
    fill(h, fakeFile('k.pdf', 'application/pdf', 100), 'Име', [1]);
    await save(h);
    ok('провален DELETE → toast казва, че файлът остана, с пътя', red(h, 'каченият файл остана: warranty-templates/'), JSON.stringify(h.colors));
  }
  {
    const h = env(ADMIN, { storage: { POST: 400 } });
    await openNew(h);
    fill(h, fakeFile('k.pdf', 'application/pdf', 100), 'Име', [1]);
    await save(h);
    ok('провал на качването → червен toast', red(h, 'Грешка при качване'), JSON.stringify(h.colors));
    ok('провал на качването → без API', h.api().length === 0);
    ok('провал на качването → без DELETE', !h.storage.some(s => s.method === 'DELETE'));
  }
  {
    const h = env(ADMIN);
    await openNew(h);
    fill(h, fakeFile('k.pdf', 'application/pdf', 100), 'Име', [1]);
    realClick(h.w, h.doc.getElementById('reftpl-new-save'));
    realClick(h.w, h.doc.getElementById('reftpl-new-save'));
    await ticks(10);
    ok('двоен клик → едно качване и една заявка', h.storage.length === 1 && h.api().length === 1, h.storage.length + '/' + h.api().length);
  }

  section('д) старите карти — линкът е warranty-templates/<име>');
  {
    const h = env(STORE);
    h.w.loadReference(); await ticks(6);
    const m = sectorHrefs(h, 'Машини');
    ok('Машини → warranty-templates/hobby.pdf', JSON.stringify(m) === JSON.stringify(['warranty-templates/hobby.pdf']), JSON.stringify(m));
    ok('refTplHref(име) — както досега (encodeURIComponent)', h.w.refTplHref('a b.pdf') === 'warranty-templates/a%20b.pdf');
    ok('refTplHref(https://…) — както е', h.w.refTplHref(PUB_PREFIX + '1_a.pdf') === PUB_PREFIX + '1_a.pdf');
  }

  section('е) без права → няма бутон');
  for (const user of [STORE, MGR]) {
    const h = env(user);
    h.w.loadReference(); await ticks(6);
    ok(user.role + ': няма „⚙️ Управление на записи“', !btn(h.doc, '⚙️ Управление на записи'));
    ok(user.role + ': няма „➕ Нова карта“', !h.doc.getElementById('reftpl-new-btn') && !btn(h.doc, 'Нова карта'));
    h.w.refTemplateNewOpen();
    ok(user.role + ': refTemplateNewOpen() не отваря модал', !h.doc.getElementById('reftpl-new-ov'));
  }

  section('ж) едж функцията (Deno): ref_template_create');
  let deno = null;
  try { deno = cp.spawnSync('deno', ['--version'], { encoding: 'utf8' }); } catch (e) { deno = null; }
  if (!deno || deno.status !== 0) {
    console.log('  ⚠️ няма deno — тестовете на функцията са прескочени (deno test supabase/functions/spravochnici-api/handler.test.ts --allow-env)');
  } else {
    const r = cp.spawnSync('deno', ['test', '--allow-env', '--no-lock', '--filter', 'ref_template_create', 'handler.test.ts'],
      { cwd: path.join(ROOT, 'supabase/functions/spravochnici-api'), encoding: 'utf8' });
    const out = (r.stdout || '') + (r.stderr || '');
    const m = out.replace(/\x1b\[[0-9;]*m/g, '').match(/ok \| (\d+) passed \| (\d+) failed/);
    ok('deno test --filter ref_template_create → exit 0', r.status === 0, out.slice(-1500));
    ok('минали са поне 5 (права ×2, ред, отказ без права, 400-ки)', !!m && Number(m[1]) >= 5 && m[2] === '0', m ? m[0] : 'няма ред с резултат');
  }

  report();
})().catch(e => { console.error(e); process.exit(1); });
