// Логото е файл temax-logo.png (не вграден base64), иконките са 192/512, sw.js го кешира.
// node tests/logo-assets.test.js <root>
// Мутации (26.12.2026) — всички събарят теста, оцелели няма:
//   a) base64 обратно в .nav-brand; b) без реда в sw.js; c) src="temax-logo.PNG" в .login-top.
'use strict';
var fs = require('fs');
var path = require('path');
var zlib = require('zlib');
var JSDOM = require('jsdom').JSDOM;

var ROOT = path.resolve(process.argv[2] || path.join(__dirname, '..'));
var ok = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { ok++; console.log('✅ ' + name); }
  else { fail++; console.log('❌ ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}
function text(f) { return fs.readFileSync(path.join(ROOT, f), 'utf8'); }

// IHDR: ширина, височина, цветен тип (6 = RGBA).
function png(f) {
  var b = fs.readFileSync(path.join(ROOT, f));
  if (b.toString('hex', 0, 8) !== '89504e470d0a1a0a' || b.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), type: b[25], buf: b };
}
// Алфата на горния ляв пиксел: първият пиксел няма съседи, затова стойността му е
// суровата при всеки филтър на реда. Само за 8-битово RGBA без interlace.
function cornerAlpha(p) {
  var parts = [], i = 8;
  while (i < p.buf.length) {
    var len = p.buf.readUInt32BE(i);
    if (p.buf.toString('latin1', i + 4, i + 8) === 'IDAT') parts.push(p.buf.subarray(i + 8, i + 8 + len));
    i += len + 12;
  }
  return zlib.inflateSync(Buffer.concat(parts))[4];
}

// ── index.html
var html = text('index.html');
var doc = new JSDOM(html).window.document;
function srcs(sel) {
  return Array.prototype.map.call(doc.querySelectorAll(sel), function (i) { return i.getAttribute('src') + '|' + i.getAttribute('alt'); }).join();
}
check('index.html: точно 2 img с temax-logo.png', doc.querySelectorAll('img[src="temax-logo.png"]').length === 2);
check('.login-top: едно лого, alt остава', srcs('.login-top img') === 'temax-logo.png|ТеМАХ', srcs('.login-top img').slice(0, 80));
check('.nav-brand: едно лого, alt остава', srcs('.nav-brand img') === 'temax-logo.png|ТеМАХ', srcs('.nav-brand img').slice(0, 80));
check('index.html: няма вграден base64 PNG', html.indexOf('data:image/png;base64') < 0);

// ── файловете; readdir, защото Windows не различава главни и малки букви, а Pages — да
var names = fs.readdirSync(ROOT);
['temax-logo.png', 'icon-192.png', 'icon-512.png'].forEach(function (f) {
  check(f + ' съществува с точно това име', names.indexOf(f) >= 0);
});
var logo = png('temax-logo.png');
check('temax-logo.png: PNG 498×240', !!logo && logo.w === 498 && logo.h === 240, logo && logo.w + '×' + logo.h);
check('temax-logo.png: алфа канал (RGBA)', !!logo && logo.type === 6);
check('temax-logo.png: ъгълът е прозрачен', !!logo && logo.type === 6 && cornerAlpha(logo) === 0);
[192, 512].forEach(function (n) {
  var p = png('icon-' + n + '.png');
  check('icon-' + n + '.png е ' + n + '×' + n, !!p && p.w === n && p.h === n);
});

// ── sw.js: масивът ASSETS, не просто низ някъде във файла (коментар не се брои)
var m = /var ASSETS = (\[[\s\S]*?\]);/.exec(text('sw.js'));
var assets = m ? new Function('return ' + m[1])() : [];
['temax-logo.png', 'icon-192.png', 'icon-512.png'].forEach(function (f) {
  check('sw.js ASSETS съдържа ' + f, assets.indexOf('/Tmax-store-portal/' + f) >= 0);
});

// ── manifest.json
var icons = JSON.parse(text('manifest.json')).icons.map(function (i) { return [i.src, i.sizes, i.type, i.purpose].join(' '); });
check('manifest.json сочи същите две иконки',
  icons.join() === 'icon-192.png 192x192 image/png any maskable,icon-512.png 512x512 image/png any maskable', icons.join());

console.log('\n' + ok + ' успешни, ' + fail + ' неуспешни');
process.exit(fail ? 1 : 0);
