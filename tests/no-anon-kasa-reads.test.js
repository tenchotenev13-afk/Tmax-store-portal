/* Каса: нито едно четене на седемте касови таблици и на файловете в kasa-docs
   с публичния ключ (claude/kasa-api-dizajn.md, т.5.4 и т.8; етап 2 — 26.11,
   етап 3г — 02.12.2026, сесия kasa-etap3g).

   До етап 3г старата заявка стоеше като резервен път зад гейта kasaApiOn()
   (ключът app_settings.kasa_api_stores) — 46 места и 4 подписвания на файл с
   anon ключа. След миграцията kasa-etap2-schema.sql те можеха само да върнат
   401; в 3г са махнати, гейтът и ключът — също. Всяко касово четене в браузъра
   е САМО през kasa-api (kasaApi / kasaApiDay / kasaApiRange / kasaBanner).

   Тестът сканира всеки .js в корена (браузърния код; supabase/, tests/,
   tools/ са извън него) и пада, ако:
     1. sbGet / sbGetAll / sbGetOk / reportGetAll('<касова таблица>' се появи
        някъде (резервен път няма — очаквано 0);
     2. kq(sbGet|reportGetAll, '<таблица>' в report.js се промени по брой ИЛИ
        reportKasaReader започне да вика първия си аргумент — там oldFn е
        само етикет (заковано в report-edge-sync), не заявка;
     3. суров fetch към /rest/v1/<касова таблица> не е PATCH (от 3а-2,
        09.12.2026, сурови fetch-ове към касови таблици няма изобщо);
     4. има /object/sign/ (подписване с anon ключа) — очаквано 0;
     5. гейтът се върне: kasaApiOn( / kasaApiReady( / kasaApiLoadStores( или
        низът 'kasa_api_stores' в код;
     6. anon JWT-ът е написан на ръка в касов файл (до 3б-2 — само в
        uploadKasaDoc; от 03.12.2026 — нито едно място).
   ГРАНИЦА: проверява КОДА, не базата — правата са в kasa-etap2-schema.test.js;
   поведението (шпионин на fetch) — в kasa-etap3g-no-anon.test.js.

   Пускане:  node tests/no-anon-kasa-reads.test.js .
*/
'use strict';
const fs = require('fs');
const path = require('path');
const { ok, section, report } = require('../.claude/skills/tmax-jsdom-test/harness');

const ROOT = path.resolve(process.argv[2] || '.');
const TABLES = ['kasa_reports', 'kasa_glavna', 'kasa_zoborot', 'kasa_documents', 'kasa_storno', 'kasa_storno_items', 'daily_turnover'];
const TRE = TABLES.join('|');
/* kq(…) в report.js — етикетите на касовите заявки в отчета (02.12.2026). */
const EXPECTED_KQ = 8;
/* Касовите файлове на браузъра — там anon ключ е позволен само в uploadKasaDoc. */
const KASA_FILES = ['kasa.js', 'kasa-docs.js', 'history.js', 'daily-turnover.js', 'notifications.js', 'report.js', 'today.js'];

const files = fs.readdirSync(ROOT).filter(f => /\.js$/.test(f)).sort();
const lineAt = (src, i) => src.slice(0, i).split('\n').length;
/* Махни коментарите /* … *\/ и // … (груба, но достатъчна за низовете тук). */
const noComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');

const direct = [], kqSites = [], rawBad = [], signSites = [], gateSites = [], jwtSites = [];
const JWT = /eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
for (const f of files) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  const code = noComments(src);
  let m;
  const re = new RegExp("\\b(sbGet|sbGetAll|sbGetOk|reportGetAll)\\(\\s*'(" + TRE + ")'", 'g');
  while ((m = re.exec(code))) direct.push(f + ' ' + m[1] + "('" + m[2] + "')");
  const reK = new RegExp("\\bkq\\(\\s*(sbGet|reportGetAll)\\s*,\\s*'(" + TRE + ")'", 'g');
  while ((m = reK.exec(code))) kqSites.push(f + ' kq(' + m[1] + ", '" + m[2] + "')");
  const reRaw = new RegExp("fetch\\([^)]*?(\\/rest\\/v1\\/|API\\s*\\+\\s*'\\/)(" + TRE + ")\\b", 'g');
  while ((m = reRaw.exec(code))) {
    if (!/method\s*:\s*'PATCH'/.test(code.slice(m.index, m.index + 300))) rawBad.push(f + ' ' + m[2]);
  }
  const reSign = /object\/sign\//g;
  while ((m = reSign.exec(code))) signSites.push(f + ':' + lineAt(code, m.index));
  const reGate = /\b(kasaApiOn|kasaApiReady|kasaApiLoadStores|kasaApiParseStores|reportKasaApiOn)\s*\(|'kasa_api_stores'/g;
  while ((m = reGate.exec(code))) gateSites.push(f + ' ' + m[0]);
  if (KASA_FILES.indexOf(f) >= 0) {
    JWT.lastIndex = 0;
    while ((m = JWT.exec(src))) {
      const before = src.slice(0, m.index);
      const fm = before.match(/\nfunction\s+([A-Za-z0-9_$]+)[^\n]*$/m) && before.match(/\nfunction\s+([A-Za-z0-9_$]+)/g);
      const fn = fm ? fm[fm.length - 1].replace(/\nfunction\s+/, '') : '(горно ниво)';
      jwtSites.push(f + ' ' + fn);
    }
  }
}

section('1. Нула преки четения на касова таблица (резервен път няма)');
ok('sbGet* / reportGetAll към касова таблица = 0', direct.length === 0, '\n      ' + direct.join('\n      '));

section('2. kq(…) в report.js — само етикет, не заявка');
ok('kq(…) = ' + EXPECTED_KQ, kqSites.length === EXPECTED_KQ, 'реално ' + kqSites.length);
const rep = fs.readFileSync(path.join(ROOT, 'report.js'), 'utf8');
const rkr = (rep.match(/function reportKasaReader\([\s\S]*?\n\}/) || [''])[0];
ok('reportKasaReader намерен', rkr.length > 0);
ok('…и не вика oldFn(…) — само сравнява с reportGetAll за .partial', rkr.length > 0 && !/\boldFn\s*\(/.test(rkr) && /kasaApi\('report_rows'/.test(rkr));

section('3. Суров fetch към касова таблица — само PATCH (от 3а-2 — нито един)');
ok('нула сурови четения / POST / DELETE', rawBad.length === 0, rawBad.join(' ; '));

section('4. Подписване на файл с anon ключа — няма');
ok('/object/sign/ = 0', signSites.length === 0, signSites.join(', '));

section('5. Гейтът kasaApiOn и ключът kasa_api_stores — махнати');
ok('нула извиквания / четения на ключа', gateSites.length === 0, gateSites.join(', '));

/* 3б-2 (03.12.2026): качването е през kasa-api (doc_upload_url → подписан
   адрес → doc_register) — вграден anon ключ в касовите файлове вече няма. */
section('6. Вграденият anon ключ в касовите файлове — нито едно място (от 3б-2)');
ok('нула места', jwtSites.length === 0, jwtSites.join(', '));

report();
