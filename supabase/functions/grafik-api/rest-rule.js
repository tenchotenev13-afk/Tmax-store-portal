// supabase/functions/grafik-api/rest-rule.js
// КОПИЕ от grafik.js (grRestAbs, grRestNo, grRestDate) — сесия grafik-trz-pravila-norma, 23.12.2026.
// Отпуск / отсъствие по молба в почивен или празничен ден — ЕДНО правило за браузъра и за сървъра: блоковете са
// ТЕКСТ В ТЕКСТ същите като в grafik.js; заковано в tests/grafik-otsastvie-pochiven.test.js. Променяш там → копираш тук в
// същия комит. Обикновен JS (ES5), без превод (образецът е fix-rule.js). Решава СЪРВЪРЪТ.
function grRestAbs(date, a){
  /* Отпуск / отсъствие по молба (О, НО / Н, С, Д, А) в събота, неделя или официален празник (решение на Тенчо 23.12.2026):
     не се въвежда — денят остава почивка. Б и Майч (по документ) — може. Празниците — като GrafikEngine.holidays: датата
     и „ползваният ден“ (празник в събота / неделя → следващият работен ден). Ръчните почивни дни не са тук. */
  if(['О', 'НО', 'Н', 'С', 'Д', 'А'].indexOf(a) < 0) return false;
  return grRestDate(date);
}
function grRestNo(date, a, codes, list){
  /* Отказва се само почивен / празничен ден БЕЗ смяна в официалния (решение на Тенчо 23.12.2026): codes — официалните
     кодове на човека за деня (подаден месец, с поправката на ТРЗ; при 2 договора — и на двата), list — кодовете от ВТР. */
  return grRestAbs(date, a) && !(codes || []).some(function(c){
    return !!c && (list || []).some(function(k){ return !!k && k.code === c && k.kind !== 'absence'; });
  });
}
function grRestDate(date){
  var y = +String(date).slice(0, 4), DAY = 86400000, t = Date.parse(date + 'T00:00:00Z');
  var wend = function(x){ var w = new Date(x).getUTCDay(); return w === 0 || w === 6; };
  if(wend(t)) return true;
  var k = (19 * (y % 19) + 15) % 30, n = k + (2 * (y % 4) + 4 * (y % 7) - k + 34) % 7 + 114;
  var easter = Date.UTC(y, Math.floor(n / 31) - 1, n % 31 + 1) + 13 * DAY, prev = 0;
  return [Date.UTC(y, 0, 1), Date.UTC(y, 2, 3), easter - 2 * DAY, easter + DAY, Date.UTC(y, 4, 1), Date.UTC(y, 4, 6), Date.UTC(y, 4, 24),
    Date.UTC(y, 8, 6), Date.UTC(y, 8, 22), Date.UTC(y, 11, 24), Date.UTC(y, 11, 25), Date.UTC(y, 11, 26)].some(function(d){
    var used = d;
    if(wend(d) || d <= prev){ used = Math.max(d, prev); do { used += DAY; } while(wend(used)); }
    prev = used;
    return t === d || t === used;
  });
}

export { grRestAbs, grRestDate, grRestNo };
