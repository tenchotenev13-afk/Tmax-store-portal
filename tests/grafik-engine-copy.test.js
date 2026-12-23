/* Работен график — двигателят в grafik-api е копие на grafik-engine.js (23.12.2026, сесия grafik-korekcia-bez-vrashtane).
   Текстът е същият и двете смятат еднакво. Падне ли: node tools/grafik-engine-copy.js и деплой на grafik-api преди push-а.
   node tests/grafik-engine-copy.test.js . */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { ok, section, report } = H;
const ROOT = path.resolve(process.argv[2] || '.');
const copy = require(path.join(ROOT, 'tools', 'grafik-engine-copy.js'));
const FILE = path.join(ROOT, 'supabase', 'functions', 'grafik-api', 'grafik-engine.js');
const VR = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/grafik-kardzhali-2026-12.json'), 'utf8'));
const A = require(path.join(ROOT, 'grafik-engine.js'));

(async () => {
  section('Текстът');
  const text = fs.readFileSync(FILE, 'utf8').replace(/\r\n/g, '\n');
  ok('копието = grafik-engine.js (node tools/grafik-engine-copy.js)', text === copy.build(ROOT));
  ok('handler.ts внася копието', fs.readFileSync(path.join(ROOT, 'supabase/functions/grafik-api/handler.ts'), 'utf8').indexOf('from "./grafik-engine.js"') > 0);

  section('Двете смятат еднакво');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmax-grafik-engine-copy-'));
  const mjs = path.join(dir, 'engine.mjs');
  fs.writeFileSync(mjs, text);
  let B;
  try { B = (await import(pathToFileURL(mjs).href)).default; } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  ok('същите функции', Object.keys(A).join() === Object.keys(B).join() && typeof B.workFixDiff === 'function');
  const setup = Object.assign({ extra_days: [], missing: [], sectors: [] }, VR.setup);
  const staff = VR.staff.map(s => Object.assign({}, s, { store_name: 'Кърджали' }));
  const rows = staff.map(s => ({ staff: s, letters: s.letters || [], locked: s.locked || {} }));
  const run = (E, o) => JSON.stringify(E.computeMonth(o.old ? E.oldDaySetup(setup) : setup, '2026-12', rows, null, o.opts));
  const a = run(A, { opts: {} });
  ok('има какво да се сверява (' + staff.length + ' души, с кодове)', staff.length > 10 && /Д5\/З/.test(a));
  ok('Кърджали 12.2026, новите правила', a === run(B, { opts: {} }));
  const old = { old: true, opts: { noHoursFill: true, oldTrz: true, oldDays: true } };
  ok('Кърджали 12.2026, старите правила', run(A, old) === run(B, old));
  ok('старите ≠ новите (сверяват се два различни случая)', run(A, old) !== a);
  const snap = { rows: JSON.parse(a).rows.map(r => ({ staff_id: r.staff.id, codes: r.codes, trz_rules: true, trz_days: true, regime_shifts: true })), hours_fill: true };
  const before = {}, after = {};
  staff.forEach(s => { before[s.id] = { letters: s.letters || [], locked: {} }; after[s.id] = { letters: (s.letters || []).slice(), locked: {} }; });
  after[staff[1].id].letters[1] = 'О';
  const q = { setup, ym: '2026-12', staff, before, after, snapshot: snap, fixes: [] };
  const da = A.workFixDiff(q);
  ok('workFixDiff: същият отговор, непразен', da.length > 0 && JSON.stringify(da) === JSON.stringify(B.workFixDiff(q)));
  ok('workFixDiff без промяна → празно', A.workFixDiff(Object.assign({}, q, { after: before })).length === 0);
  report();
})().catch(e => { console.error(e); process.exit(1); });
