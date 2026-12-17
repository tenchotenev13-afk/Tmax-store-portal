/* „🕐 Смени и букви“ с редове при договор под 8 ч. (бъг на живо 17.12.2026, сесия grafik-smeni-crash):
   от 1d4adc1a GrafikEngine.internalHours чете E.lettersFor(P, hpd), а grShDefHours подаваше P само със
   season → ред от letter_map с hours_per_day = 4 → „Cannot read properties of undefined (reading '4')“ и
   табът стоеше на „⏳ Зареждане...“. Тук: grafik-engine.js + grafik.js в реда от index.html, setup с редове
   при hours_per_day 4 и null за всички видове ден; таблицата излиза без грешка, сивото (подразбирането)
   е същото като преди регресията (константите: ЛД 11 · ЗД 10 / неделя 9 · П/В/М договорът · К 11 · иначе 0).
   node tests/grafik-shifts-hpd.test.js . */
'use strict';
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { boot, ok, guard, section, report, ticks } = H;

const ADM = { id: 'u-adm', email: 'ten.tenev@temax.bg', display_name: 'Тенчо', role: 'admin', store_name: 'Централен офис' };
const VTR = 'vtr1';
const C = (id, code, hours, kind, seasons) => ({ id, vtr_id: VTR, code, hours, kind: kind || 'work', seasons: seasons || null, start_time: null, end_time: null, legend: null, sort_order: 0, valid_from: null, valid_to: null });
let seq = 0;
const L = (letter, dk, code, hpd) => ({ id: 'l' + (++seq), vtr_id: VTR, store_name: null, letter, day_kind: dk, code, hours_per_day: hpd, valid_from: null, valid_to: null,
  internal_hours: null, internal_start: null, internal_end: null, flex: null, in_hint: null });

const DKS = ['Л', 'З1', 'З2', 'Н'];
// [буква, код, очаквано при 8 ч. (null), очаквано при 4 ч.] — w = 7 само за 'Н'
const SPEC = [
  ['ЛД', 'Д5/1', () => '11', () => '11'],
  ['ЗД', 'Д5/1', dk => dk === 'Н' ? '9' : '10', dk => dk === 'Н' ? '9' : '10'],
  ['ЗД/1', 'Д5/1', dk => dk === 'Н' ? '9' : '10', dk => dk === 'Н' ? '9' : '10'],
  ['П', 'Д5/1', () => '8', () => '4'],
  ['В', 'Д5/1', () => '8', () => '4'],
  ['М', 'Д5/1', () => '8', () => '4'],
  ['К', 'Д5/1', () => '11', () => '11'],
  ['О4', 'Д5/1', () => '4', () => '4'],
  ['Х', 'Д5/1', () => '0', () => '0']
];
const letters = [];
SPEC.forEach(s => DKS.forEach(dk => { letters.push(L(s[0], dk, s[1], null)); letters.push(L(s[0], dk, s[1], 4)); letters.push(L(s[0], dk, s[1], '4')); }));
letters.push(L('Б', 'З1', 'Б', 4), L('Б', 'Н', 'Б', null), L('ЛД', 'З1', 'Д5/1', 6), L('ЛД', 'Н', 'Д5/1', '7.5'));

function env() {
  const calls = [];
  const h = boot({ modules: ['grafik-engine.js', 'grafik.js'], user: ADM, data: {}, confirm: true, globals: { currentSession: 'sess.sig' } });
  const orig = h.w.fetch;
  h.w.fetch = function (url, init) {
    if (String(url).indexOf('/functions/v1/grafik-api') >= 0) {
      const b = JSON.parse(init.body); calls.push(b);
      let body = { ok: false, message: 'Непознато действие' };
      if (b.action === 'me') body = { ok: true, kind: 'admin', email: ADM.email, name: ADM.display_name, can_admin: true, unlocked: true, stores: [{ name: 'Враца', can_edit: true, in_scope: true }] };
      if (b.action === 'overview') body = { ok: true, month: '2026-12-01', stores: [], no_company: [] };
      if (b.action === 'shifts_get') body = { ok: true, vtrs: [{ id: VTR, name: 'ВТР' }], codes: [C('c1', 'Д5/1', 4, 'work'), C('c2', 'Б', null, 'absence')], letters, stores: ['Враца'], can_edit: true };
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
    }
    return orig.apply(this, arguments);
  };
  h.w.grMonth = '2026-12';
  h.w.today = () => '2026-12-17';
  h.calls = calls;
  return h;
}
const rows = h => Array.from(h.doc.querySelectorAll('#gr-sh-letters tbody tr.gr-sh-row'));

(async () => {
  section('1. Таблицата излиза с редове при hours_per_day 4 и null');
  const h = env();
  const errs = [];
  h.w.addEventListener('error', e => errs.push(String(e.message || e.error)));
  const origErr = h.w.console.error;
  h.w.console.error = function () { errs.push(Array.from(arguments).join(' ')); return origErr.apply(this, arguments); };
  h.w.grView = 'shifts';
  await guard('loadGrafik()', () => h.w.loadGrafik()); await ticks(8);
  ok('shifts_get е повикан', h.calls.some(c => c.action === 'shifts_get'));
  ok('таблицата на буквите е на екрана (не „⏳ Зареждане...“)', !!h.doc.getElementById('gr-sh-letters'), h.doc.getElementById('mod-grafik') && h.doc.getElementById('mod-grafik').textContent.slice(0, 200));
  ok('всички ' + letters.length + ' реда са в таблицата', rows(h).length === letters.length, rows(h).length);
  ok('без грешка в конзолата / window.onerror', errs.length === 0, errs.join(' | '));

  section('2. Сивото — същото като преди регресията (1d4adc1a)');
  const got = {};
  rows(h).forEach(tr => {
    const hpd = tr.children[1].textContent;
    got[tr.dataset.letter + '|' + tr.dataset.dk + '|' + hpd] = tr.querySelector('.gr-sh-ih').textContent;
  });
  SPEC.forEach(s => DKS.forEach(dk => {
    ok(s[0] + ' ' + dk + ' 8 ч. → ' + s[2](dk), got[s[0] + '|' + dk + '|8 ч.'] === s[2](dk), got[s[0] + '|' + dk + '|8 ч.']);
    ok(s[0] + ' ' + dk + ' 4 ч. → ' + s[3](dk), got[s[0] + '|' + dk + '|4 ч.'] === s[3](dk), got[s[0] + '|' + dk + '|4 ч.']);
  }));
  ok('Б (отсъствие) при 4 ч. — „по договора“', /по договора/.test(got['Б|З1|4 ч.'] || ''), got['Б|З1|4 ч.']);
  ok('ЛД при 6 ч. и 7,5 ч. — 11', got['ЛД|З1|6 ч.'] === '11' && got['ЛД|Н|7,5 ч.'] === '11', got['ЛД|З1|6 ч.'] + ' / ' + got['ЛД|Н|7,5 ч.']);

  section('3. grShDefHours пряко — без хвърляне за всяка буква / вид ден / договор');
  let thrown = '';
  ['ЛД', 'ЗД', 'ЗД/1', 'П', 'В', 'М', 'К', 'О', 'О4', 'Б', 'НО', 'Х', '9'].forEach(lt => DKS.concat([null, '']).forEach(dk => [null, '', 4, '4', 6, '7.5', 8, '8', 12].forEach(hpd => {
    try { h.w.grShDefHours({ letter: lt, day_kind: dk, hours_per_day: hpd }); } catch (e) { thrown += lt + '|' + dk + '|' + hpd + ': ' + e.message + '; '; }
  })));
  ok('нито едно хвърляне', !thrown, thrown.slice(0, 300));

  report();
})();
