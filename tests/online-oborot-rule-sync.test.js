/* Синхронът на проверката на числата между online-oborot.js и едж функцията
   online-oborot-api (сесия online-oborot-1, 03.12.2026; образецът е
   kasa-api-oborot-sync.test.js).

   Заковава:
     1. oorValidate го има и в двата файла и ТЕКСТЪТ е един и същ;
     2. копието се изпълнява като браузърното на гранични случаи (празен
        оборот, 0, точно 1000 знака бележка, 1001, дробна / отрицателна /
        празна бройка, низ вместо число, NaN);
     3. handler.ts ползва копието и бял списък FIELDS = 7-те полета.

   Пускане:  node tests/online-oborot-rule-sync.test.js .
*/
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { section, report } = H;
function check(cond, name) { H.ok(name, !!cond); }

const ROOT = process.argv[2] || path.join(__dirname, '..');
const UI = fs.readFileSync(path.join(ROOT, 'online-oborot.js'), 'utf8');
const RULE = fs.readFileSync(path.join(ROOT, 'supabase/functions/online-oborot-api/rule.js'), 'utf8');
const HANDLER = fs.readFileSync(path.join(ROOT, 'supabase/functions/online-oborot-api/handler.ts'), 'utf8');

function fnBlock(src, name) {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const i = lines.findIndex((l) => l.indexOf('function ' + name + '(') === 0);
  if (i < 0) return null;
  const j = lines.findIndex((l, k) => k > i && l === '}');
  if (j < 0) return null;
  return lines.slice(i, j + 1).map((l) => l.replace(/\s+$/, '')).join('\n');
}

section('1. oorValidate — текст в текст');
const a = fnBlock(UI, 'oorValidate'), b = fnBlock(RULE, 'oorValidate');
check(!!a, 'online-oborot.js има oorValidate');
check(!!b, 'rule.js има oorValidate');
check(a === b, 'еднакъв текст' + (a !== b ? '\n--- online-oborot.js\n' + a + '\n--- rule.js\n' + b : ''));
check(/^export\s*\{\s*oorValidate\s*\};?\s*$/m.test(RULE), 'rule.js изнася oorValidate');

section('2. Копието се изпълнява като браузъра');
function load(src) { const sb = {}; vm.runInNewContext(src.replace(/^export\s*\{[^}]*\};?\s*$/m, '') + '\nthis.f=oorValidate;', sb); return sb.f; }
const fUi = load(a), fRule = load(RULE);
const base = { turnover: 100, invoices: 1, ki_returns_cod: 0, refused_cod: 0, unconfirmed: 0, complaints: 0, note: '' };
const CASES = [
  {}, { turnover: null }, { turnover: undefined }, { turnover: 0 }, { turnover: -0.01 }, { turnover: 100000000 }, { turnover: 100000000.01 },
  { turnover: '5' }, { turnover: NaN }, { turnover: Infinity }, { turnover: 10.005 }, { invoices: null }, { invoices: 1.5 },
  { invoices: -1 }, { complaints: '0' }, { unconfirmed: 1000000 }, { unconfirmed: 1000001 }, { note: 'x'.repeat(1000) },
  { note: 'x'.repeat(1001) }, { note: '   ' }, { note: 7 }, { note: null },
];
let same = 0;
CASES.forEach((c) => { const f = Object.assign({}, base, c); if (JSON.stringify(fUi(f)) === JSON.stringify(fRule(f))) same++; });
check(same === CASES.length, 'еднакъв резултат на ' + CASES.length + ' случая (' + same + ')');
check(fRule(Object.assign({}, base, { turnover: null })).ok === true, 'празен оборот с бройки — да');
check(fRule(Object.assign({}, base, { invoices: null })).ok === false, 'празна бройка — не');
check(fRule(Object.assign({}, base, { note: 'x'.repeat(1000) })).ok === true && fRule(Object.assign({}, base, { note: 'x'.repeat(1001) })).ok === false, 'бележка: 1000 да, 1001 не');
check(fRule([]).ok === false && fRule(null).ok === false, 'масив / null — не');

section('3. handler.ts ползва копието');
check(/import \{ oorValidate \} from "\.\/rule\.js";/.test(HANDLER), 'импорт от ./rule.js');
check(/oorValidate\(v\)/.test(HANDLER), 'needFields вика oorValidate');
const m = HANDLER.match(/export const FIELDS = \[([^\]]*)\]/);
const fields = m ? m[1].split(',').map((s) => s.trim().replace(/"/g, '')).sort() : [];
check(JSON.stringify(fields) === JSON.stringify(['complaints', 'invoices', 'ki_returns_cod', 'note', 'refused_cod', 'turnover', 'unconfirmed']), 'FIELDS = 7-те полета (' + fields.join(',') + ')');

report();
