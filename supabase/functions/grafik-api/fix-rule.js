// supabase/functions/grafik-api/fix-rule.js
// КОПИЕ от grafik.js (grFixCodes) — сесия grafik-trz-korekcii, 18.12.2026.
// Кои кодове може да сложи ТРЗ в клетка на официалния график — ЕДНО правило за браузъра и за сървъра:
// блокът трябва да е ТЕКСТ В ТЕКСТ същият като в grafik.js; заковано в tests/grafik-trz-fixes.test.js.
// Променяш правилото там → копираш го тук в същия комит. Обикновен JS (ES5), без превод (образецът е
// online-oborot-api/rule.js). Решава СЪРВЪРЪТ — браузърът само предлага списъка.
function grFixCodes(setup, hpd, sunday, date){
  /* Поправка на ТРЗ (18.12.2026): кодовете, които могат да се сложат в клетка на официалния график за договора
     (hpd) и деня — както в „Смени и букви“: редовете за договора и вида ден (неделя — „Н“; договор без ред за
     неделя — тези за сезона), празничният код на датата (само 8 ч.), командировката от общия ред за вида ден и
     отсъствията на ВТР за месеца. Първият елемент е '' (почивка). Само кодове, които ВТР-то има към месеца. */
  var s = setup || {}, h8 = !hpd || +hpd === 8, kinds = {}, out = [''], lm = s.letter_map || [];
  (s.codes || []).forEach(function(c){ if(c && c.code) kinds[c.code] = c.kind || 'work'; });
  var add = function(c){ if(c && kinds[c] && out.indexOf(c) < 0) out.push(c); };
  var mine = function(l){ return h8 ? (l.hours_per_day === null || l.hours_per_day === undefined) : +l.hours_per_day === +hpd; };
  if(h8 && date) (s.day_codes || []).forEach(function(d){ if(d && d.day === date) add(d.code); });
  var dk = sunday ? 'Н' : (s.season || '');
  if(sunday && !lm.some(function(l){ return mine(l) && l.day_kind === 'Н'; })) dk = s.season || '';
  lm.forEach(function(l){ if(mine(l) && l.day_kind === dk) add(l.code); });
  var tk = sunday ? 'Н' : (s.season || '');
  lm.forEach(function(l){ if((l.hours_per_day === null || l.hours_per_day === undefined) && l.day_kind === tk && kinds[l.code] === 'trip') add(l.code); });
  (s.codes || []).forEach(function(c){ if(c && kinds[c.code] === 'absence') add(c.code); });
  return out;
}

export { grFixCodes };
