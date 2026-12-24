/* SELECT политиките върху bulletin-files, contacts и docs са стеснени до
   операциите, които порталът ползва (Д4а-2, 24.12.2026).

   Чете storage-buckets-no-list-schema.sql и кода на портала:
     а) активният SQL е точно три alter policy — bulletin_read, contacts_read,
        docs_read — всеки с правилния bucket_id и точно трите операции;
     б) в масивите няма list / list_v2 / sign / move / copy;
     в) няма create / drop policy и нищо за insert / update / delete политиките;
     г) rollback-ът (коментиран) връща трите на using (bucket_id = '<bucket>');
     д) пазач: в *.js и *.html в корена няма операция на Storage извън
        позволените. Падне ли — новата операция ще върне празно или 4xx, докато
        не влезе в трите политики; първо се променя SQL-ът, после кодът.
        Само kasa-docs е извън правилото (минава през kasa-api).

   ГРАНИЦИ: не вижда политиките в базата (проверките са в SQL файла); адрес,
   сглобен от части („/object/“ + променлива + …), не се хваща.

   Мутационна проверка (24.12.2026), всеки мутант — промяна във файла и пуск
   на този тест; базата преди и след кръга: exit 0.
     - добавен storage.object.list в масива на bulletin_read   — СЪБОРЕН
     - bucket_id на contacts_read сменен с 'docs'              — СЪБОРЕН
     - добавен fetch към /object/list/bulletin-files в docs.js — СЪБОРЕН
     - махнат storage.object.delete от docs_read               — СЪБОРЕН
     - rollback-ът на docs_read с друг bucket                  — СЪБОРЕН
     - адрес към bucket без път (масово триене) в docs.js      — СЪБОРЕН

   Пускане:  node tests/storage-buckets-no-list.test.js .
*/
const fs = require('fs');
const path = require('path');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { section, report } = H;
const ok = (cond, name) => H.ok(name, cond);  // harness: ok(name, cond)

const ROOT = path.resolve(process.argv[2] || '.');
const POL = { bulletin_read: 'bulletin-files', contacts_read: 'contacts', docs_read: 'docs' };
const NAMES = Object.keys(POL).sort().join(', ');
const OPS = ['object.get_authenticated_info', 'storage.object.delete', 'storage.object.upload'].join(', ');

const raw = fs.readFileSync(path.join(ROOT, 'storage-buckets-no-list-schema.sql'), 'utf8').replace(/\r\n/g, '\n');
const lines = raw.split('\n');
const active = lines.map(l => l.replace(/--.*$/, '')).join('\n');
const comments = lines.filter(l => /^\s*--/.test(l)).map(l => l.replace(/^\s*--\s?/, '')).join('\n');

const act = active.split(';').map(s => s.replace(/\s+/g, ' ').trim().toLowerCase()).filter(Boolean);
const RE = /^alter policy (\w+) on storage\.objects using \(bucket_id = '([^']+)' and storage\.allow_any_operation\( ?array\[([^\]]*)\] ?\)\)$/;
const parsed = act.map(s => s.match(RE));

section('а) трите alter policy');
ok(act.length === 3, 'точно три активни оператора (' + act.length + ')');
ok(parsed.every(Boolean), 'всеки е alter policy … using (bucket_id = … and allow_any_operation(…))');
const good = parsed.filter(Boolean);
ok(good.map(m => m[1]).sort().join(', ') === NAMES, 'политиките са ' + NAMES);
Object.keys(POL).forEach(p => {
  const m = good.filter(x => x[1] === p)[0] || [];
  const ops = (m[3] || '').split(',').map(x => x.trim().replace(/^'|'$/g, '')).sort().join(', ');
  ok(m[2] === POL[p], p + ' е за bucket ' + POL[p] + ' (' + m[2] + ')');
  ok(ops === OPS, p + ' — точно трите операции (' + ops + ')');
});

section('б) без други операции');
const literals = (active.match(/'[^']*'/g) || []).map(x => x.slice(1, -1));
const banned = literals.filter(x => /(^|[._])(list|list_v2|sign|move|copy)([._]|$)/i.test(x));
ok(literals.length === 12, 'дванайсет низа — 3 bucket-а и 3 × 3 операции (' + literals.length + ')');
ok(banned.length === 0, 'няма list / list_v2 / sign / move / copy' + (banned.length ? ' — ' + banned.join(', ') : ''));

section('в) другите политики не се пипат');
ok(!/\b(create|drop)\s+policy\b/i.test(active), 'без create / drop policy');
ok(!/\b\w+_(upload|insert|update|delete)\b/i.test(active), 'без политиките за insert / update / delete');
ok(!/\bwith\s+check\b|\bfor\s+(insert|update|delete|all)\b|\brename\b|\bto\s+\w+/i.test(active),
  'без with check, for …, rename и смяна на роля');

section('г) rollback');
const rb = Array.from(comments.replace(/\s+/g, ' ').toLowerCase()
  .matchAll(/alter policy (\w+) on storage\.objects using \(bucket_id = '([^']+)'\);/g));
ok(rb.length === 3, 'три коментирани alter policy (' + rb.length + ')');
Object.keys(POL).forEach(p => {
  const m = rb.filter(x => x[1] === p);
  ok(m.length === 1 && m[0][2] === POL[p], p + ' се връща на using (bucket_id = \'' + POL[p] + '\')');
});

section('д) порталът не ползва други операции върху тези bucket-и');
const files = fs.readdirSync(ROOT).filter(f => /\.(js|html)$/.test(f));
ok(files.filter(f => /\.js$/.test(f)).length >= 30 && files.includes('index.html'),
  'намерени са файловете в корена (' + files.length + ')');
const WHY = ' → SELECT политиките (storage-buckets-no-list-schema.sql) не пускат тази операция; първо разшири тях';
const OTHER = /\/object\/(?:upload\/sign|list(?:-v2)?|move|copy|sign|authenticated)\b(.{0,40})|\/render\/image\b(.{0,40})|\bstorage\s*\.\s*from\s*\((.{0,40})/g;
/* DELETE без път след bucket-а е масово триене — друга операция. */
const NO_PATH = /\/storage\/v1\/object\/['"]\s*\+\s*[A-Z_]*BKT\b(?!\s*\+\s*['"]\/)/g;
const hits = [], bulk = [];
files.forEach(f => {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const at = i => f + ':' + src.slice(0, i).split('\n').length;
  Array.from(src.matchAll(OTHER)).forEach(m => {
    if (!/kasa-docs/.test(m[1] || m[2] || m[3] || '')) hits.push(at(m.index) + ' ' + m[0].slice(0, 60));
  });
  Array.from(src.matchAll(NO_PATH)).forEach(m => bulk.push(at(m.index)));
});
ok(hits.length === 0, 'няма list / move / copy / sign / authenticated / render/image' +
  (hits.length ? ' — ' + hits.join('; ') + WHY : ''));
ok(bulk.length === 0, 'всеки адрес към bucket има път след него' +
  (bulk.length ? ' — ' + bulk.join('; ') + WHY : ''));

report();
