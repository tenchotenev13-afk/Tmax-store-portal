/* Горната лента: бутоните .nav-tab НЕ се свиват (flex-shrink:0), решение на
   Тенчо 09.12.2026. Без това flex редът ги свива до min-width (70px; ≤420px —
   56px), а .tl е white-space:nowrap и надписът прелива върху съседа
   („Ревизии и преоценка", „Онлайн магазин", „Администрация" при 1280px; при
   375px — и „Стока на път", „Рекламации", „Инструкции"). .nav-tabs вече е
   overflow-x:auto — лентата просто става по-дълга за превъртане.

   jsdom не смята лейаут, затова тестът заковава правилото в CSS-а. Реалната
   ширина (0 преливащи надписа при 1280 и при 375 px с flex-shrink:0) е
   проверена от чата в браузъра на живо (f30bb95, admin, 09.12.2026).

   Пускане: node tests/nav-bez-zastapvane.test.js . */
'use strict';
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const H = require('../.claude/skills/tmax-jsdom-test/harness');
const { ok, section, report } = H;

const root = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = (html.match(/<style[^>]*>([\s\S]*?)<\/style>/g) || []).join('\n');

/* Тялото на @media(max-width:Npx){...} — до първия ред, който е само „}". */
const media = px => {
  const m = new RegExp('@media\\s*\\(max-width:' + px + 'px\\)\\s*\\{([\\s\\S]*?)\\n\\}', 'm').exec(css);
  return m ? m[1] : null;
};
/* Всички правила за самия .nav-tab (не .nav-tab .tl, не :hover) в даден текст. */
const navTabRules = txt => {
  const out = [];
  const re = /(^|[\s,}])\.nav-tab\{([^}]*)\}/g;
  let m;
  while ((m = re.exec(txt))) out.push(m[2]);
  return out;
};

section('основното правило .nav-tab');
{
  const m = /^\.nav-tab\{([^}]*)\}/m.exec(css);
  ok('правилото съществува (извън @media)', !!m);
  ok('flex-shrink:0', !!m && /(^|;)flex-shrink:0(;|$)/.test(m[1]), m && m[1]);
  ok('min-width:70px остава', !!m && /min-width:70px/.test(m[1]), m && m[1]);
  ok('.tl остава white-space:nowrap', /^\.nav-tab \.tl\{[^}]*white-space:nowrap/m.test(css));
  ok('.nav-tabs остава overflow-x:auto', /^\.nav-tabs\{[^}]*overflow-x:auto/m.test(css));
}

section('медийните заявки не го отменят');
for (const px of [640, 420]) {
  const body = media(px);
  ok('@media(max-width:' + px + 'px) съществува', !!body);
  const rules = body ? navTabRules(body) : [];
  ok('в ≤' + px + ' има правило .nav-tab', rules.length > 0, rules);
  const bad = rules.filter(r => /flex-shrink\s*:\s*(?!0\s*(;|$))/.test(r) || /(^|;)\s*flex\s*:/.test(r));
  ok('в ≤' + px + ' няма flex-shrink ≠ 0 / flex: за .nav-tab', bad.length === 0, bad);
}
{
  /* Никъде другаде в CSS-а — flex-shrink ≠ 0 или flex: за .nav-tab. */
  const all = navTabRules(css);
  const bad = all.filter(r => /flex-shrink\s*:\s*(?!0\s*(;|$))/.test(r) || /(^|;)\s*flex\s*:/.test(r));
  ok('в целия <style> няма .nav-tab с flex-shrink ≠ 0', bad.length === 0, bad);
}

section('бутоните в лентата');
{
  const doc = new JSDOM(html).window.document;
  const tabs = Array.from(doc.querySelectorAll('.nav-tab'));
  ok('17 статични .nav-tab', tabs.length === 17, tabs.length);
  ok('всички са <button>', tabs.every(t => t.tagName === 'BUTTON'), tabs.map(t => t.tagName));
  const cont = doc.getElementById('nav-tabs-container');
  ok('всички са в #nav-tabs-container', !!cont && tabs.every(t => cont.contains(t)));
  ok('всеки има .tl надпис', tabs.every(t => t.querySelector('.tl')));
}

report();
