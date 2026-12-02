/* Синхронът на проверката на Вечерния оборот между daily-turnover.js и едж
   функцията kasa-api (етап 3в, 02.12.2026). kasa-api проверява числата на
   oborot_save / oborot_edit с копие на dtMoney / dtValidate в
   supabase/functions/kasa-api/oborot-rule.js (образецът е storno-rule.js и
   tests/kasa-api-storno-sync.test.js).

   Какво заковава:
     1. двата блока ги има и в двата файла;
     2. ТЕКСТЪТ им е един и същ (до интервалите в края на реда);
     3. копието наистина се изпълнява като същото правило — зарежда се като
        модул и се сверява с daily-turnover.js на гранични случаи (точно на
        10%, стотинка над, под 1 EUR, отрицателна карта, дробни клиенти, NaN);
     4. handler.ts ползва копието, а не собствен праг.

   Пускане:  node tests/kasa-api-oborot-sync.test.js .
*/
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { section, report } = H;
function check(cond, name) { H.ok(name, !!cond); }

const ROOT = process.argv[2] || path.join(__dirname, '..');
const DT = fs.readFileSync(path.join(ROOT, 'daily-turnover.js'), 'utf8');
const RULE = fs.readFileSync(path.join(ROOT, 'supabase/functions/kasa-api/oborot-rule.js'), 'utf8');
const HANDLER = fs.readFileSync(path.join(ROOT, 'supabase/functions/kasa-api/handler.ts'), 'utf8');

/* Блокът на функция: от „function ИМЕ(“ до първия ред, който е само „}“;
   едноредова функция (завършва на „}“ на същия ред) — само този ред. */
function fnBlock(src, name) {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const i = lines.findIndex((l) => l.indexOf('function ' + name + '(') === 0);
  if (i < 0) return null;
  if (/\}\s*$/.test(lines[i]) && (lines[i].match(/\{/g) || []).length === (lines[i].match(/\}/g) || []).length) return lines[i].replace(/\s+$/, '');
  const j = lines.findIndex((l, k) => k > i && l === '}');
  if (j < 0) return null;
  return lines.slice(i, j + 1).map((l) => l.replace(/\s+$/, '')).join('\n');
}

section('1–2. dtMoney и dtValidate — текст в текст');
['dtMoney', 'dtValidate'].forEach(function (fn) {
  const a = fnBlock(DT, fn), b = fnBlock(RULE, fn);
  check(!!a, 'daily-turnover.js има ' + fn);
  check(!!b, 'oborot-rule.js има ' + fn);
  check(a === b, fn + ' — еднакъв текст' + (a !== b ? '\n--- daily-turnover.js\n' + a + '\n--- oborot-rule.js\n' + b : ''));
});
check(/10% от оборота/.test(fnBlock(RULE, 'dtValidate') || ''), 'копието носи прага 10%');

section('3. Копието се изпълнява като daily-turnover.js');
function load(src) {
  const sb = {};
  vm.runInNewContext(src.replace(/^export\s*\{[^}]*\};?\s*$/m, '') + '\nthis.f=dtValidate;', sb);
  return sb.f;
}
const fromDt = load(fnBlock(DT, 'dtMoney') + '\n' + fnBlock(DT, 'dtValidate'));
const fromRule = load(RULE);
check(/^export\s*\{\s*dtMoney,\s*dtValidate\s*\};?\s*$/m.test(RULE), 'oborot-rule.js изнася двете');
const CASES = [
  [1000, 600, 400, 0, 50], [1000, 500, 400, 0, 50], [1000, 499.99, 400, 0, 50], [1000, 400, 400, 0, 50],
  [100.05, 50, 50, 0, 1], [5, 3, 0, 0, 1], [5, 2, 1, 0, 1], [1000, 900, -50, 150, 10], [1000, 600, 400, 0, 1.5],
  [-1, 0, 0, 0, 0], [NaN, 1, 1, 0, 1], [0, 0, 0, 0, 0], [7681.25, 768125, 0, 0, 3],
];
CASES.forEach(function (c) {
  const a = fromDt.apply(null, c), b = fromRule.apply(null, c);
  check(JSON.stringify(a) === JSON.stringify(b), 'dtValidate(' + c.join(', ') + ') → ' + JSON.stringify(b));
});
check(fromRule(1000, 500, 400, 0, 50).ok === true, 'точно на прага (100) — минава');
check(fromRule(1000, 499.99, 400, 0, 50).ok === false, 'стотинка над прага — отказ');

section('4. handler.ts ползва копието');
check(/import\s*\{\s*dtValidate\s*\}\s*from\s*"\.\/oborot-rule\.js"/.test(HANDLER), 'import { dtValidate } from "./oborot-rule.js"');
check(/dtValidate\(total,\s*cash,\s*card,\s*bank,\s*cust\)/.test(HANDLER), 'needOborotFields вика dtValidate(total, cash, card, bank, cust)');
check(!/\*\s*0\.1\b|0\.5\s*\*/.test(HANDLER.replace(/\/\/.*$/mg, '')), 'без собствен праг в handler.ts');

report();
