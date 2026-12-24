/* Работен график — „💡 Изравни“: предложение с „Приложи“ и група „работят заедно“ (решение на Тенчо 23.12.2026,
   сесия grafik-izravni-predlozhenie). Истински клик по 💡, отметките и бутоните; януари 2027 (01.01 — почивен, цел 160 ч.).
   Мутации — 20 от 20 падат: прилага и неотметнатите; „Приложи“ активен при спиращо (бутонът; функцията); групата по частично
   съвпадение; без 7 поредни; без предходния месец; майчинството не отмята; обърнат знак; „Приложи“ в подаден месец; група
   от празни редове; отметката не действа; без разгъване на сектора; без сверка на редовете; без жълтите; пробата остава;
   предупрежденията без деня; без 🔒 и конфликт; конфликтът извън подписа; ПИН не маха панела; фокусът не остава.
   „маха“ в реален ред почти не се среща (правило 2 само маха дните в официалния) — затова подсказката там е подменена.
   node tests/grafik-izravni.test.js . */
'use strict';
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, realClick, ok, guard, section, report, ticks } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const F = require(path.join(ROOT, 'tests', 'fixtures', 'grafik-vratsa-2026-12.json'));
const SETUP = Object.assign({}, F.setup, { extra_days: [{ day: '2027-01-01', store_name: null, note: '' }], missing: [],
  sectors: [{ id: 'sec', name: 'Склад', sort_order: 1 }, { id: 'kas', name: 'Каса', sort_order: 2 }] });
const USER = { id: 'u-adm', email: 'adm@temax.bg', display_name: 'Админ', role: 'admin', store_name: 'Враца' };
const JAN = '2027-01';
const person = (id, x) => Object.assign({ id, store_name: 'Враца', short_name: id, full_name: 'Служител ' + id, contract_title: 'Продавач', sector_id: 'sec', sort_order: 1, hours_per_day: 8,
  hired_on: null, left_on: null, maternity_from: null, maternity_to: null, pair_id: null, pair_part: null, official_store: null, not_in_store_hours: false }, x || {});
/* { П: [дни], ЛД: [дни] } → 31 букви */
const L = o => { const a = new Array(31).fill(''); Object.keys(o).forEach(k => o[k].forEach(d => { a[d - 1] = k; })); return a; };
const WD = [4, 5, 6, 7, 8, 11, 12, 13, 14, 15, 18, 19, 20, 21, 22, 25, 26, 27, 28, 29];
const BEZ = WD.filter(d => d !== 12 && d !== 14);              // 144 ч. — липсват 12 и 14

async function open(people, o) {
  o = o || {};
  const ids = Object.keys(people), saved = [];
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: USER, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  h.w.localStorage.setItem('gr-grid-group', o.group || 'flat'); h.w.localStorage.setItem('gr-official', '0');
  if (o.collapsed) h.w.localStorage.setItem('gr-grp-collapsed', JSON.stringify(o.collapsed));
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') < 0) return orig.apply(this, arguments);
    const b = JSON.parse(init.body);
    let r = { ok: true, rows: [], names: {}, trip_stores: [] };
    if (b.action === 'me') r = { ok: true, kind: 'admin', can_admin: true, name: 'Админ', email: USER.email, unlocked: true, stores: [{ name: 'Враца', can_edit: true, in_scope: true }] };
    if (b.action === 'save_rows') { saved.push(...b.rows); r = { ok: true, derived: [] }; }
    if (b.action === 'load_month') r = { ok: true, store: 'Враца', month: JAN + '-01', can_edit: !o.status, can_work_fix: !!o.status, status: o.status || 'draft',
      month_row: { id: 'm', status: o.status || 'draft', snapshot: o.status ? { rows: [], header: {} } : null }, setup: SETUP, prev_month: null,
      staff: ids.map((id, i) => person(id, Object.assign({ sort_order: i }, people[id].staff))),
      rows: ids.map(id => ({ staff_id: id, letters: people[id].cur, locked: people[id].locked || {} })),
      prev_rows: ids.filter(id => people[id].prev).map(id => ({ staff_id: id, letters: people[id].prev })) };
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(JSON.stringify(r))) });
  };
  h.w.grMonth = JAN;
  await guard('loadGrafik()', () => h.w.loadGrafik()); await ticks(8);
  if (h.w.grMonth !== JAN || !h.w.grData) { h.w.grMonth = JAN; await h.w.grLoadMonth(); await ticks(8); }
  h.saved = saved;
  h.q = s => h.doc.querySelector(s);
  h.t = s => { const e = h.q(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
  h.hint = async id => { const e = h.q('#gr-row-' + id + ' .gr-hint'); if (e) { realClick(h.w, e); await ticks(1); } return !!e; };
  h.click = async s => { const e = h.q(s); if (!e) return false; realClick(h.w, e); await ticks(1); return true; };
  h.days = () => Array.from(h.doc.querySelectorAll('.gr-even-day')).map(e => e.textContent).join(' | ');
  h.row = id => { const a = (h.w.grRows[id].letters || []).slice(); while (a.length < 31) a.push(''); return JSON.stringify(a.map(x => x || '')); };
  h.mate = id => h.q('.gr-even-mate[data-id="' + id + '"]');
  h.box = id => h.mate(id) && h.mate(id).querySelector('input');
  h.key = async o2 => { inline(h, h.q('#gr-grid'), 'onkeydown', o2); await ticks(1); };
  return h;
}
/* Атрибутът на самия елемент (onkeydown / onchange) — както го изпълнява браузърът. */
function inline(h, el, attr, x) {
  const ev = Object.assign({ target: el, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, preventDefault() {}, stopPropagation() {} }, x || {});
  h.w.eval('(function(event){' + el.getAttribute(attr) + '})').call(el, ev);
}
const js = a => JSON.stringify(a), full = js(L({ П: WD })), bez = js(L({ П: BEZ }));

(async () => {
  section('1. Панелът: дни, сбор, „Откажи“, „Приложи“, едно Ctrl+Z');
  {
    const h = await open({ a: { cur: L({ П: BEZ }) }, drug: { cur: L({ П: WD }) } });
    ok('💡 има и отваря панела', await h.hint('a') && !!h.q('#gr-even'));
    ok('дните: сега → ново', h.days() === '12.01 Вт: празно → П | 14.01 Чт: празно → П', h.days());
    ok('„добавя 16 ч. → 160 от 160“, зелено', /добавя 16 ч\. → 160 от 160/.test(h.t('#gr-even-me')) && /166534/.test(h.q('.gr-even-sum').getAttribute('style')), h.t('#gr-even-me'));
    ok('без група', !h.q('#gr-even-mates'));
    await h.click('#gr-even-no');
    ok('„Откажи“ — нищо', !h.q('#gr-even') && h.row('a') === bez && !Object.keys(h.w.grDirty).length);
    await h.hint('a'); await h.click('#gr-even-yes');
    ok('„Приложи“ пише точно предложените', !h.q('#gr-even') && h.row('a') === full, h.row('a'));
    ok('другият ред не е пипнат', h.row('drug') === full && !h.w.grDirty.drug);
    ok('мрежата е обновена, без 💡', h.t('#gr-row-a .gr-int') === '160' && !h.q('#gr-row-a .gr-hint'));
    ok('чака автозапис', !!h.w.grSaveTimer && !!h.w.grDirty.a);
    await h.key({ key: 'z', code: 'KeyZ', ctrlKey: true });
    ok('едно Ctrl+Z връща всичко', h.row('a') === bez, h.row('a'));
    await h.w.grSaveNow(); await ticks(4);
    ok('записва се само този ред', h.saved.length > 0 && h.saved.every(r => r.staff_id === 'a'));
  }

  section('2. „маха“ — знак и цвят');
  {
    const h = await open({ a: { cur: L({ П: BEZ }) } });
    h.w.GrafikEngine.normHint = () => ({ kind: 'remove', count: 1, from: 'П', days: [29] }); h.w.grHintCache = {};
    await h.hint('a');
    ok('29.01 П → празно', h.days() === '29.01 Пт: П → празно', h.days());
    ok('„маха 8 ч. → 136 от 160“, червено', /маха 8 ч\. → 136 от 160/.test(h.t('#gr-even-me')) && /b91c1c/.test(h.q('.gr-even-sum').getAttribute('style')), h.t('#gr-even-me'));
    await h.click('#gr-even-yes');
    ok('прилага махането', h.row('a') === js(L({ П: BEZ.filter(d => d !== 29) })));
  }

  section('3. Предупрежденията преди прилагане');
  {
    const h = await open({
      sedem: { cur: L({ П: [5, 6, 7, 8, 9, 10, 13, 14, 15, 18, 19, 20, 21, 22, 25, 26, 27, 28, 29] }) },          // 04.01 → 4–10.01
      granica: { cur: L({ П: WD.filter(d => d !== 4).concat(2, 3).filter(d => d !== 29 && d !== 28) }), prev: new Array(31).fill('').map((x, i) => i >= 28 ? 'П' : '') },
      gran7: { cur: L({ П: [2, 3, 6, 7, 8] }), prev: new Array(31).fill('').map((x, i) => i >= 27 ? 'П' : '') },
      sed56: { cur: L({ ЛД: [5, 6, 7, 8, 9], П: [13, 14, 15, 18, 19, 20, 21, 22, 25, 26, 27, 28, 29] }) },
    });
    await h.hint('sedem');
    ok('24.12: първият свободен делник (04.01) би дал 7 поредни → предлага 12.01, „Приложи“ е активен', h.days() === '12.01 Вт: празно → П' && !h.q('.gr-even-stop') && !h.q('#gr-even-yes').disabled, h.t('#gr-even'));
    h.w.grEvenClose();
    const nh = h.w.GrafikEngine.normHint;                        // пазачът на панела остава — подменена подсказка с 04.01
    h.w.GrafikEngine.normHint = () => ({ kind: 'add', count: 1, letter: 'П', days: [4], range: [8, 8] }); h.w.grHintCache = {};
    await h.hint('sedem');
    ok('предлага 04.01', /^04\.01/.test(h.days()), h.days());
    ok('7 поредни → 🚫 с деня', /7 или повече поредни работни дни \(04\.01/.test(h.t('.gr-even-stop')), h.t('#gr-even-me'));
    ok('„Приложи“ неактивен, с обяснение', h.q('#gr-even-yes').disabled && !!h.q('#gr-even-blocked'));
    h.w.grEvenApply();
    ok('и извиканото направо не пише', !h.w.grDirty.sedem);
    h.w.grEvenClose(); h.w.GrafikEngine.normHint = nh; h.w.grHintCache = {};
    await h.hint('sed56');
    ok('над 56 ч. → жълто, „Приложи“ остава', /над 56 ч\./.test(h.t('.gr-even-warn')) && !h.q('.gr-even-stop') && !h.q('#gr-even-yes').disabled, h.t('#gr-even-me'));
    h.w.grEvenClose();
    const dn1 = [{ day: 1, from: '', to: 'П' }], sv = id => h.w.grEvenTrial([id], dn1)[id].seven.length;
    ok('поредните от предходния месец се броят: 29–31.12 + 1–3.01 = 6 → не; 28–31.12 + 1–3.01 = 7 → да', sv('granica') === 0 && sv('gran7') === 1, sv('granica') + ' / ' + sv('gran7'));
    ok('пробата не пипа редовете', !Object.keys(h.w.grDirty).length && !h.w.grRows.granica.letters[0]);
  }

  section('4. Група с еднакви букви');
  {
    const near = L({ П: BEZ }); near[28] = 'В';
    const h = await open({ v: { cur: L({ П: BEZ }) }, a: { cur: L({ П: BEZ }) }, near: { cur: near }, maika: { cur: L({ П: BEZ }), staff: { maternity_from: '2027-01-12', maternity_to: '2027-01-14' } },
      chetiri: { cur: L({ П: BEZ }), staff: { hours_per_day: 4 } } });
    await h.hint('v');
    ok('„Еднакъв график имат и:“ — a, maika, chetiri; без near', !!h.mate('a') && !!h.mate('maika') && !!h.mate('chetiri') && !h.mate('near') && !h.mate('v'), h.t('#gr-even-mates'));
    ok('по подразбиране — отметнат', h.box('a').checked && h.box('chetiri').checked);
    ok('неговите часове, по неговия договор', /160 от 160/.test(h.mate('a').textContent) && /добавя 8 ч\. → 80 от 80/.test(h.mate('chetiri').textContent), h.mate('chetiri').textContent);
    ok('майчинство → отметнат сам, заключен, с причина', !h.box('maika').checked && h.box('maika').disabled && /12\.01 е в майчинство/.test(h.mate('maika').textContent), h.mate('maika').textContent);
    ok('„Приложи“ остава активен', !h.q('#gr-even-yes').disabled);
    h.box('chetiri').checked = false; inline(h, h.box('chetiri'), 'onchange'); await ticks(1);
    ok('отметката се маха', !h.box('chetiri').checked && h.box('a').checked);
    await h.click('#gr-even-yes');
    ok('двамата — еднакво', h.row('v') === full && h.row('a') === full);
    ok('неотметнатите не са пипнати', h.row('chetiri') === bez && h.row('maika') === bez && h.row('near') === js(near));
    await h.key({ key: 'z', code: 'KeyZ', ctrlKey: true });
    ok('едно Ctrl+Z връща и двамата', h.row('v') === bez && h.row('a') === bez);
  }

  section('5. Човек от групата в сгънат сектор');
  {
    const h = await open({ v: { cur: L({ П: BEZ }) }, a: { cur: L({ П: BEZ }), staff: { sector_id: 'kas' } } }, { group: 'sector', collapsed: ['Каса'] });
    ok('редът му го няма на екрана', !h.q('#gr-row-a') && !!h.q('#gr-row-v'));
    await h.hint('v'); await h.click('#gr-even-yes');
    ok('и той е сменен, секторът е разгънат', h.row('a') === full && !!h.q('#gr-row-a'));
  }

  section('6. Без „Приложи“: подаден месец, няма предложение; празните редове не са група');
  {
    const p = { a: { cur: L({ П: BEZ }) }, malko: { cur: L({ П: [4, 5, 6, 7, 8] }) }, tri: { cur: L({ П: [4, 5, 6] }) }, pr1: { cur: L({}) }, pr2: { cur: L({}) } };
    let h = await open(p, { status: 'submitted' });
    ok('подаден: 💡 се вижда и отваря', await h.hint('a') && !!h.q('#gr-even'));
    ok('…без „Приложи“, с текста', !h.q('#gr-even-yes') && h.t('#gr-even-why') === 'в подаден месец — корекция без връщане или ✎ Промени', h.t('#gr-even'));
    h = await open(p);
    await h.hint('malko');
    ok('няма предложение → защо, без „Приложи“', !!h.q('#gr-even') && !h.q('#gr-even-yes') && h.t('#gr-even-text') === h.w.grHintText(h.w.grNormHint(h.w.grCalcById('malko'))) && h.t('#gr-even-text').length > 10, h.t('#gr-even'));
    h.w.grEvenClose(); await h.hint('tri');
    ok('3 смени в реда → „попълни още дни“, а не „махни“ всичко', !h.q('#gr-even-yes') && !h.q('.gr-even-day') && /попълни още дни/.test(h.t('#gr-even-text')), h.t('#gr-even'));
    ok('празните не са група', h.w.grEvenMates('pr1').length === 0);
  }

  section('7. Графикът се сменя, докато панелът е отворен');
  {
    const h = await open({ a: { cur: L({ П: BEZ }) } });
    await h.hint('a');
    h.w.grRows.a.letters[11] = 'О';
    await h.click('#gr-even-yes');
    ok('не пише върху новото', h.w.grRows.a.letters[11] === 'О' && !h.w.grRows.a.letters[13]);
  }

  section('8. Напуснал, 🔒, ред, сменен от колега; ПИН; официалният изглед на чернова');
  {
    const p = { v: { cur: L({ П: BEZ }) }, nap: { cur: L({ П: BEZ }), staff: { left_on: '2027-01-11' } }, zak: { cur: L({ П: BEZ }), locked: { 12: 'О' } }, konf: { cur: L({ П: BEZ }) } };
    const h = await open(p);
    h.w.grConf = { konf: { by: 'Колега', at: null } };
    await h.hint('v');
    const nt = h.mate('nap').textContent;
    ok('след напускане — предупреждение за всеки ден, и при вече сложени смени след него', /12\.01 — смяна след напускане/.test(nt) && /14\.01 — смяна след напускане/.test(nt), nt);
    ok('🔒 в деня → отмята се сам, с причина', !h.box('zak').checked && h.box('zak').disabled && /заключен код \(🔒\) на 12\.01/.test(h.mate('zak').textContent), h.mate('zak').textContent);
    ok('редът, сменен от колега → отмята се сам', !h.box('konf').checked && /сменен от колега/.test(h.mate('konf').textContent));
    h.box('nap').checked = false; inline(h, h.box('nap'), 'onchange'); await ticks(1);
    ok('фокусът остава на отметката', h.doc.activeElement === h.box('nap'));
    h.w.grConf = { konf: { by: 'Колега', at: null }, v: { by: 'Колега', at: null } };
    await h.click('#gr-even-yes');
    ok('409 по реда, докато панелът е отворен → нищо не се пише', h.row('v') === bez && !h.q('#gr-even'));
    await h.hint('v');
    ok('…и отворен пак: „Приложи“ е спряно с причината', h.q('#gr-even-yes').disabled && /първо „Обнови“/.test(h.t('#gr-even-me')));
    h.w.grPinLock();
    ok('заключване с ПИН маха панела', !h.q('#gr-even') && h.w.grEven === null);
  }
  {
    const cur = L({ П: WD.slice(0, 12) }), h = await open({ a: { cur } });
    h.w.grToggleOfficial(); await ticks(1);
    ok('официалният на чернова: 💡 отваря, часовете са законовите', h.w.grOfficialOn() && await h.hint('a') && /от 160/.test(h.t('#gr-even-me')) && !h.q('#gr-even-yes').disabled, h.t('#gr-even'));
    const n = h.q('#gr-even') ? h.doc.querySelectorAll('.gr-even-day').length : 0;
    await h.click('#gr-even-yes');
    ok('…прилага', n > 0 && JSON.parse(h.row('a')).filter(Boolean).length === 12 + n, h.row('a'));
    h.w.grToggleOfficial(); await ticks(1);
    await h.key({ key: 'z', code: 'KeyZ', ctrlKey: true });
    ok('…в „✎ Буквите“ едно Ctrl+Z връща', h.row('a') === js(cur));
  }
  report();
})();
