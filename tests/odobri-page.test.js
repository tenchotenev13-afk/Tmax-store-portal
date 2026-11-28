/* odobri.html — одобрение / връщане на бланка за преоценка от писмото, без вход
   (28.11.2026, етап 2, сесия preocenka-pismo-butoni). Самостоятелна страница:
   тук се зарежда САМО тя (jsdom, runScripts 'dangerously' — inline скриптът и
   inline onclick-ите тръгват като в браузъра), fetch към revaluation-action е
   подменен. Проверява се:
   · отварянето = само op 'view' (пощенските програми, които сами отварят
     връзки, не одобряват нищо);
   · реален клик „✅ Одобри" → един approve; двоен клик → пак един;
   · „↩ Върни" с празен коментар → нищо не тръгва + съобщение; с коментар →
     return с текста; &a=return → фокус на коментара;
   · 403 / 409 / 422 → верните текстове; escaping на описание и коментари;
   · без localStorage и без файловете на портала;
   · копието на мерните единици в едж функцията = това в revaluation.js.
   Мутационната проверка — в отчета на сесията и в claude/log/2026-11-28-preocenka-pismo-butoni.md. */
'use strict';

const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { ok, section, report } = H;

const DIR = path.resolve(process.argv[2] || path.join(__dirname, '..')) + path.sep;
const SRC = fs.readFileSync(DIR + 'odobri.html', 'utf8');
const EVIL = 'ЧАША <b>"\'& <img src=x onerror="window.__xss=1">';

const VIEW = (o) => Object.assign({
  ok: true, status: 'submitted', approver: 'Регионален К', can_return: true, return_no: null,
  sub: { store: 'Кърджали', store_no: '8', campaign: { title: 'Кампания 11', starts_on: '2026-11-27', ends_on: '2026-11-30' },
    submitted_by: 'Управител К', submitted_text: '28.11.2026, 10:55', default_pct: 40, store_note: 'бел. ' + EVIL, no_items: false },
  items: [
    { sap_code: '14557', product_name: EVIL, qty: 2, unit: 'БР', std_price: 120, discount_pct: 50, proposed_price: 60, store_comment: 'ком. ' + EVIL, photos: ['https://x/p.jpg'], repeat: false },
    { sap_code: '8014557', product_name: 'КОШ', qty: 1.5, unit: 'M2', std_price: null, discount_pct: null, proposed_price: 7, store_comment: null, photos: [], repeat: true }
  ],
  sums: { rows: 2, std: 240, proposed: 120, diff: 120, no_price: 1 }
}, o || {});

/* replies: op → {status, d} | 'network'; по подразбиране view → VIEW, approve/return → ok. */
async function open(hash, replies) {
  const calls = [];
  replies = replies || {};
  const dom = new JSDOM(SRC, {
    url: 'https://tenchotenev13-afk.github.io/Tmax-store-portal/odobri.html' + hash,
    runScripts: 'dangerously',
    beforeParse(w) {
      w.fetch = (url, init) => {
        const b = JSON.parse(init.body);
        calls.push({ url, headers: init.headers, body: b });
        let r = replies[b.op];
        if (!r) r = b.op === 'view' ? { status: 200, d: VIEW() } : { status: 200, d: { ok: true, result: b.op === 'approve' ? 'approved' : 'returned' } };
        if (r === 'network') return Promise.reject(new Error('Failed to fetch'));
        return Promise.resolve({ status: r.status, ok: r.status < 300, json: () => Promise.resolve(r.d) });
      };
      w.__ls = 0;
      try { Object.defineProperty(w, 'localStorage', { get() { w.__ls++; return null; } }); } catch (e) {}
    }
  });
  await tick();
  const w = dom.window;
  return { w, doc: w.document, calls, msg: () => w.document.getElementById('od-msg').textContent, hint: () => (w.document.getElementById('od-hint') || {}).textContent || '' };
}
const tick = () => new Promise(r => setTimeout(r, 20));
function click(p, id) { const el = p.doc.getElementById(id); el.dispatchEvent(new p.w.MouseEvent('click', { bubbles: true, cancelable: true })); return tick(); }
const ops = p => p.calls.map(c => c.body.op).join(',');
const TOK = 'eyJhYmMi.c2ln';

(async function run() {
  section('1. Отваряне = само четене (view); данните на бланката');
  {
    const p = await open('#t=' + TOK);
    ok('точно една заявка — view', ops(p) === 'view', ops(p));
    ok('токенът от хеша отива в тялото', p.calls[0].body.t === TOK);
    ok('към revaluation-action с публичния ключ', /\/functions\/v1\/revaluation-action$/.test(p.calls[0].url) && /^Bearer ey/.test(p.calls[0].headers.Authorization));
    const t = p.doc.getElementById('od-body').textContent;
    ok('обект + № + кампания с периода', t.indexOf('Кърджали') >= 0 && t.indexOf('№ 8') >= 0 && t.indexOf('Кампания 11 · 27.11.2026 – 30.11.2026') >= 0, t.slice(0, 200));
    ok('подал / кога, % за бланката', t.indexOf('Управител К · 28.11.2026, 10:55') >= 0 && t.indexOf('40 %') >= 0);
    ok('кодове, „вече преоценен" само при 8014557', t.indexOf('14557') >= 0 && (t.match(/вече преоценен/g) || []).length === 1);
    ok('кол. + МЕ, цени, %', t.indexOf('2 БР') >= 0 && t.indexOf('1,5 M2') >= 0 && t.indexOf('120,00') >= 0 && t.indexOf('60,00') >= 0 && t.indexOf('50 %') >= 0);
    ok('сборове и „1 ред без цена"', /Сбор по стара цена\s*240,00/.test(t) && /Разлика\s*120,00/.test(t) && t.indexOf('1 ред без цена не е в сбора') >= 0);
    ok('снимка + „без снимка"', !!p.doc.querySelector('img[src="https://x/p.jpg"]') && t.indexOf('без снимка') >= 0);
    ok('одобряваш като', t.indexOf('Одобряваш като: Регионален К') >= 0);
    ok('escaping: описание, коментар на реда и на бланката са текст', t.indexOf(EVIL) >= 0 && t.indexOf('ком. ' + EVIL) >= 0 && t.indexOf('бел. ' + EVIL) >= 0);
    ok('escaping: без инжектиран <img onerror> и без изпълнение', !p.doc.querySelector('[onerror]') && !p.w.__xss && p.doc.querySelectorAll('img').length === 1);
    ok('без фокус на коментара без &a=return', p.doc.activeElement && p.doc.activeElement.id !== 'od-note');
    ok('без localStorage', p.w.__ls === 0, p.w.__ls);
  }

  section('2. Реален клик „✅ Одобри" → един approve; двоен клик → пак един');
  {
    const p = await open('#t=' + TOK);
    let release;
    const slow = new Promise(r => { release = r; });
    const f = p.w.fetch;
    p.w.fetch = (u, i) => { const b = JSON.parse(i.body); if (b.op !== 'approve') return f(u, i); p.calls.push({ url: u, body: b }); return slow.then(() => ({ status: 200, ok: true, json: () => Promise.resolve({ ok: true }) })); };
    await click(p, 'od-approve'); await click(p, 'od-approve');
    release(); await tick(); await tick();
    ok('един approve с токена', ops(p) === 'view,approve' && p.calls[1].body.t === TOK, ops(p));
    ok('„Одобрена"', /^Одобрена/.test(p.msg()), p.msg());
    ok('формата изчезва', !p.doc.getElementById('od-approve'));
  }

  section('3. „↩ Върни": празен коментар → нищо; с коментар → return с текста');
  {
    const p = await open('#t=' + TOK + '&a=return');
    ok('&a=return → фокус на коментара', p.doc.activeElement && p.doc.activeElement.id === 'od-note');
    p.doc.getElementById('od-note').value = '   ';
    await click(p, 'od-return');
    ok('празен → нищо не тръгва', ops(p) === 'view', ops(p));
    ok('съобщение за задължителния коментар', p.hint().indexOf('коментарът е задължителен') >= 0, p.hint());
    p.doc.getElementById('od-note').value = '  Липсва снимка <b>x</b>  ';
    await click(p, 'od-return'); await tick();
    ok('return с текста (подрязан)', ops(p) === 'view,return' && p.calls[1].body.note === 'Липсва снимка <b>x</b>', JSON.stringify(p.calls[1] && p.calls[1].body));
    ok('„Върната на обекта"', /^Върната на обекта/.test(p.msg()), p.msg());
  }

  section('4. Отказите → верните текстове');
  {
    const p = await open('#t=' + TOK, { view: { status: 403, d: { ok: false, reason: 'expired', message: 'x' } } });
    ok('403 expired при отваряне → „Връзката е изтекла — отвори портала"', p.msg() === 'Връзката е изтекла — отвори портала', p.msg());
    ok('връзката към портала е на страницата', !!p.doc.querySelector('a[href="https://tenchotenev13-afk.github.io/Tmax-store-portal/"]'));
    const p2 = await open('#t=' + TOK, { view: { status: 403, d: { ok: false, reason: 'bad_token' } } });
    ok('403 bad_token → „Невалидна връзка — отвори портала"', p2.msg() === 'Невалидна връзка — отвори портала', p2.msg());
    const p3 = await open('#t=' + TOK, { approve: { status: 409, d: { ok: false, reason: 'approved', by: 'Регионален Х', at_text: '28.11.2026, 11:02' } } });
    await click(p3, 'od-approve'); await tick();
    ok('409 approved → „Вече е одобрена от X на дата"', p3.msg() === 'Вече е одобрена от Регионален Х на 28.11.2026, 11:02', p3.msg());
    const p4 = await open('#t=' + TOK, { view: { status: 409, d: { ok: false, reason: 'returned', by: 'Регионален Х', at_text: '28.11.2026, 11:05' } } });
    ok('409 returned при отваряне → „Вече е върната …"', p4.msg() === 'Вече е върната на обекта от Регионален Х на 28.11.2026, 11:05', p4.msg());
    ok('при отказ — без бутони', !p4.doc.getElementById('od-approve'));
    const p5 = await open('#t=' + TOK, { return: { status: 422, d: { ok: false, reason: 'return_not_allowed', message: 'Връщане — само в дните на кампанията (и при включен обект)' } } });
    p5.doc.getElementById('od-note').value = 'x';
    await click(p5, 'od-return'); await tick();
    ok('422 → съобщението, формата остава', p5.hint().indexOf('само в дните на кампанията') >= 0 && !!p5.doc.getElementById('od-approve'), p5.hint());
    const p6 = await open('#t=' + TOK, { approve: 'network' });
    await click(p6, 'od-approve'); await tick();
    ok('няма връзка → „опитай пак", бутонът пак е активен', p6.hint().indexOf('Няма връзка') >= 0 && !p6.doc.getElementById('od-approve').disabled, p6.hint());
  }

  section('5. Без токен / връщането забранено');
  {
    const p = await open('');
    ok('без хеш → нито една заявка, „Невалидна връзка"', p.calls.length === 0 && p.msg() === 'Невалидна връзка — отвори портала', p.msg());
    const p2 = await open('#t=' + TOK, { view: { status: 200, d: VIEW({ can_return: false, return_no: 'Връщане — само в дните на кампанията (и при включен обект)' }) } });
    ok('can_return false → „Върни" и коментарът са изключени, причината се вижда', p2.doc.getElementById('od-return').disabled && p2.doc.getElementById('od-note').disabled &&
      p2.doc.getElementById('od-body').textContent.indexOf('само в дните на кампанията') >= 0);
    await click(p2, 'od-return');
    ok('клик по изключения бутон → нищо', ops(p2) === 'view');
  }

  section('6. Страницата е самостоятелна; мерните единици = revaluation.js');
  {
    ok('без <script src> (не зарежда файловете на портала)', !/<script[^>]+src=/i.test(SRC));
    ok('без localStorage / sessionStorage в изходния код', !/localStorage|sessionStorage/.test(SRC.replace(/<!--[\s\S]*?-->/g, '')));
    ok('токенът — само от location.hash, не от query', /location\.hash/.test(SRC) && !/location\.search/.test(SRC));
    const pick = (src, name) => { const m = new RegExp('(?:var|export const) ' + name + '(?::[^=]+)? = (\\{[\\s\\S]*?\\}|\\[[\\s\\S]*?\\]);').exec(src); return m && JSON.parse(m[1].replace(/'/g, '"')); };
    const rv = fs.readFileSync(DIR + 'revaluation.js', 'utf8'), ts = fs.readFileSync(DIR + 'supabase/functions/revaluation-action/handler.ts', 'utf8');
    const a = pick(rv, 'RV_SAP_UNITS'), b = pick(ts, 'RV_SAP_UNITS'), c = pick(rv, 'RV_SAP_VALUES'), d = pick(ts, 'RV_SAP_VALUES');
    ok('RV_SAP_UNITS: копието в handler.ts = revaluation.js', !!a && JSON.stringify(a) === JSON.stringify(b));
    ok('RV_SAP_VALUES: копието в handler.ts = revaluation.js', !!c && JSON.stringify(c) === JSON.stringify(d));
  }

  report();
})().catch(e => {
  console.log('  ❌ тестът гръмна: ' + ((e && e.stack) || e));
  process.exit(1);
});
