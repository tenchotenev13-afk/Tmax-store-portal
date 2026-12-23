// Копира grafik-engine.js в grafik-api като ES модул (23.12.2026, сесия grafik-korekcia-bez-vrashtane).
//   node tools/grafik-engine-copy.js          — пише копието
//   node tools/grafik-engine-copy.js --check  — само сверява (exit 1 при разлика)
// Променяш grafik-engine.js → пускаш това в същия комит и деплойваш grafik-api ПРЕДИ push-а. Тест: tests/grafik-engine-copy.test.js.
'use strict';
var fs = require('fs');
var path = require('path');
var ROOT = path.join(__dirname, '..');
var OUT = path.join(ROOT, 'supabase', 'functions', 'grafik-api', 'grafik-engine.js');
var HEAD = '// КОПИЕ на grafik-engine.js от корена — не се редактира тук; пише го tools/grafik-engine-copy.js.\n' +
  'var module = { exports: {} };\n';
var TAIL = '\nexport default module.exports;\n';
function lf(s) { return s.replace(/\r\n/g, '\n'); }
function build(root) { return HEAD + lf(fs.readFileSync(path.join(root || ROOT, 'grafik-engine.js'), 'utf8')) + TAIL; }
module.exports = { build: build, HEAD: HEAD, TAIL: TAIL };
if (require.main === module) {
  if (process.argv[2] === '--check') {
    var same = fs.existsSync(OUT) && lf(fs.readFileSync(OUT, 'utf8')) === build();
    console.log(same ? 'същото' : 'РАЗЛИЧНО — node tools/grafik-engine-copy.js');
    process.exit(same ? 0 : 1);
  }
  fs.writeFileSync(OUT, build());
  console.log('записано: supabase/functions/grafik-api/grafik-engine.js');
}
