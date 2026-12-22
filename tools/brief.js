#!/usr/bin/env node
/**
 * npm run brief  ->  docs/BRIEF.md
 *
 * Слепва контекстните файлове на проекта в ЕДИН файл с печат за версия,
 * за да има какво да се качи в чата с едно действие вместо с четири.
 *
 * Защо печат за версия: копието, качено в чата, няма как само да разбере,
 * че е остаряло, и отговаря уверено от версия отпреди няколко комита.
 * С реда „Версия: <sha> · <дата>" най-отгоре разминаването се вижда още
 * в първото изречение.
 *
 * Изходът НЕ се комитва (виж .gitignore) — генерира се непосредствено
 * преди качване, за да сочи печатът точно текущия HEAD.
 */
'use strict';

var fs = require('fs');
var path = require('path');
var execFileSync = require('child_process').execFileSync;

var ROOT = path.resolve(__dirname, '..');
var OUT = path.join(ROOT, 'docs', 'BRIEF.md');
var LOG_COUNT = 20;

/* Изходните файлове стоят в репото и се теглят директно — това прави
   пакета проверим, вместо да се вярва на датата му. */
var RAW_ROOT = 'https://raw.githubusercontent.com/tenchotenev13-afk/Tmax-store-portal/';
var RAW = RAW_ROOT + 'main/';

/* Редът тук е редът в пакета: първо кой съм и с кого, после правилата,
   после капаните — най-дългият файл последен. */
var PARTS = [
  'CLAUDE.md',
  'docs/PEOPLE.md',
  'docs/DECISIONS.md',
  'docs/PATTERNS.md'
];

function git(args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).replace(/\s+$/, '');
  } catch (e) {
    return '';
  }
}

function stamp() {
  var d = new Date();
  function p(n) { return (n < 10 ? '0' : '') + n; }
  return p(d.getDate()) + '.' + p(d.getMonth() + 1) + '.' + d.getFullYear() +
         ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

/* Понижава заглавията с едно ниво, за да стане един свързан документ вместо
   четири конкуриращи се H1. Редовете вътре в код-блок се пропускат — иначе
   `# коментар` в bash пример би минал за заглавие. */
function demote(md) {
  var fence = false;
  return md.split('\n').map(function (line) {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; return line; }
    if (fence) return line;
    if (/^#{1,5}\s/.test(line)) return '#' + line;
    return line;
  }).join('\n');
}

var head = git(['rev-parse', '--short', 'HEAD']) || '(няма git)';
var subject = git(['log', '-1', '--format=%s']);
var present = PARTS.filter(function (f) { return fs.existsSync(path.join(ROOT, f)); });
var missing = PARTS.filter(function (f) { return present.indexOf(f) === -1; });
var dirty = git(['status', '--porcelain', '--'].concat(present));

var out = [];
out.push('# ТеМАХ — контекстен пакет');
out.push('');
out.push('**Версия:** `' + head + '` · генериран ' + stamp());
if (subject) out.push('**Последен комит:** ' + subject);
out.push('**Състояние:** ' + (dirty
  ? 'ВНИМАНИЕ — некомитнати промени в изходните файлове, пакетът ги включва:\n' +
    dirty.split('\n').map(function (l) { return '  - `' + l.trim() + '`'; }).join('\n')
  : 'чисто работно дърво'));
out.push('');
/* Комит за КОНКРЕТНИЯ файл, не само HEAD: HEAD се мести при всяка промяна по
   портала, тоест изглежда сменен и когато тези файлове не са пипани. По него
   сверката с живия файл би давала фалшива тревога. */
out.push('| Включен файл | Последен комит по него | Дата |');
out.push('| --- | --- | --- |');
var shaOf = {};
present.forEach(function (f) {
  var sha = git(['log', '-1', '--format=%h', '--', f]);
  shaOf[f] = sha;
  var when = git(['log', '-1', '--format=%cd', '--date=format:%d.%m.%Y', '--', f]);
  out.push('| `' + f + '` | `' + (sha || '—') + '` | ' + (when || 'некомитнат') + ' |');
});
if (missing.length) {
  out.push('');
  out.push('Не съществуват още: ' + missing.map(function (f) { return '`' + f + '`'; }).join(', ') + '.');
}

out.push('');
out.push('## Как се ползва този пакет');
out.push('');
out.push('1. **Първо жива сверка, после отговор по същество.** Пакетът е снимка,');
out.push('   не източник на истина. Изтегли живия файл:');
out.push('');
out.push('       ' + RAW + 'CLAUDE.md');
out.push('');
out.push('   и го сравни с копието по-долу. Различават ли се — кажи го в първото');
out.push('   изречение и работи с живия файл, не с пакета. Същото важи за');
out.push('   `' + RAW + 'docs/PATTERNS.md` и');
out.push('   `' + RAW + 'docs/PEOPLE.md`.');
out.push('2. **Изключение — CDN кешът.** `raw.githubusercontent.com` кешира по ПЪТ');
out.push('   за 5 минути. Покаже ли сверката разминаване, а печатът горе е отпреди');
out.push('   по-малко от 10 минути — това е кешът, не остарял пакет. Тогава изтегли');
out.push('   по SHA от таблицата и сравни с него:');
out.push('');
out.push('       ' + RAW_ROOT + (shaOf['CLAUDE.md'] || head) + '/CLAUDE.md');
out.push('');
out.push('   `?cb=` и `Cache-Control: no-cache` не помагат — кешът е по път, не по');
out.push('   URL с query. Пътят по `main` остава ОСНОВНИЯТ; по SHA е резервният.');
out.push('   Две уговорки: сверката по SHA доказва, че пакетът отговаря на своя');
out.push('   комит, не че комитът е още върхът на `main` — при съмнение повтори по');
out.push('   `main` след изтичане на кеша. И носи ли печатът „некомитнати промени",');
out.push('   разлика спрямо блоба е очаквана, не тревога.');
out.push('3. Сверявай по колоната **„последен комит по него"** в таблицата горе, а');
out.push('   не по `sha` на HEAD: HEAD се мести при всяка промяна по портала, дори');
out.push('   когато тези три файла не са пипани.');
out.push('4. Забравеният `npm run brief` е тих провал — пакетът изглежда наред и');
out.push('   отговорите излизат от стар контекст. Точка 1 го хваща сама.');
out.push('5. При въпрос по портала посочвай версията на копието:');
out.push('   „(копие `' + head + '` · ' + stamp().slice(0, 10) + ')".');
out.push('6. Живият код в репото има превес. Противоречи ли нещо тук на това, което');
out.push('   Claude Code чете от диска, вярно е прочетеното от диска.');
out.push('7. Пакетът се генерира с `npm run brief` и не се комитва — прегенерирай го');
out.push('   непосредствено преди качване.');
out.push('8. CLAUDE.md носи само правилата. История и подробности — в `claude/arhiv/`');
out.push('   (по пътя `' + RAW + 'claude/arhiv/claude-md-do-2026-12-22.md`), а решенията');
out.push('   и отворените задачи по модул — в `claude/handover-2026-10.md`.');

out.push('');
out.push('---');
out.push('');

present.forEach(function (f) {
  out.push('# ' + f);
  out.push('');
  out.push(demote(fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\s+$/, '')));
  out.push('');
  out.push('---');
  out.push('');
});

out.push('# Последни ' + LOG_COUNT + ' комита');
out.push('');
var log = git(['log', '-' + LOG_COUNT, '--format=%h · %cd · %s', '--date=format:%d.%m.%Y']);
log.split('\n').forEach(function (l) { if (l) out.push('- ' + l); });

out.push('');
out.push('## Файлове, пипани в тези комита');
out.push('');
var touched = git(['log', '-' + LOG_COUNT, '--name-only', '--format=']).split('\n')
  .map(function (l) { return l.trim(); })
  .filter(function (l) { return l; });
var seen = {};
var uniq = touched.filter(function (f) {
  if (seen[f]) return false;
  seen[f] = true;
  return true;
}).sort();
out.push(uniq.map(function (f) { return '`' + f + '`'; }).join(', ') || '(няма)');
out.push('');

fs.writeFileSync(OUT, out.join('\n'), 'utf8');
console.log('docs/BRIEF.md · версия ' + head + ' · ' + present.length + ' файла' +
            (dirty ? ' · ВНИМАНИЕ: некомитнати промени' : ''));
