// supabase/functions/kasa-api/oborot-rule.js
// КОПИЕ от daily-turnover.js (dtMoney, dtValidate) — етап 3в, 02.12.2026.
// Проверката на числата на Вечерния оборот (праг 10%) е ЕДНА за браузъра и за
// сървъра: двата блока трябва да са ТЕКСТ В ТЕКСТ същите като в
// daily-turnover.js; заковано в tests/kasa-api-oborot-sync.test.js. Променяш
// правилото там → копираш го тук в същия комит. Обикновен JS, за да няма превод
// (образецът е storno-rule.js).
function dtMoney(n){return (parseFloat(n)||0).toFixed(2)+' EUR';}

function dtValidate(total,cash,card,bank,cust){
  /* Картата и банката МОГАТ да са отрицателни: сторно по карта/банков път,
     по-голямо от продажбите по канала за деня. Общият оборот и бройката
     остават >= 0. Същото е и в базата (daily-turnover-negative-schema.sql). */
  if(isNaN(total)||isNaN(cash)||isNaN(card)||isNaN(bank)||total<0||cash<0){
    return {ok:false,error:'Общият оборот и сумата в брой трябва да са числа, не по-малки от нула; картата и банката — числа'};
  }
  if(isNaN(cust)||cust<0||Math.floor(cust)!==cust){
    return {ok:false,error:'Броят клиенти трябва да е цяло число, не по-малко от нула'};
  }
  /* Закръглянето до стотинки е ПРЕДИ сравнението: в плаваща запетая
     100.05-50-50 дава 0.049999999999997 и границата иначе се решава от
     двоичния шум, а не от правилото. */
  var diff=Math.round((total-cash-card-bank)*100)/100;
  var hardLimit=Math.round(Math.max(1,total*0.1)*100)/100;
  if(Math.abs(diff)>hardLimit){
    return {ok:false,diff:diff,
      error:'Разминаването е '+dtMoney(Math.abs(diff))+', допустимо е до '+
            dtMoney(hardLimit)+' (10% от оборота) — провери числата'};
  }
  /* Между 1 EUR и прага: минава, но НЕ мълчаливо. Под 1 EUR е закръгляне
     на фискалното устройство и не заслужава съобщение. */
  return {ok:true,diff:diff,soft:Math.abs(diff)>1};
}

export { dtMoney, dtValidate };
