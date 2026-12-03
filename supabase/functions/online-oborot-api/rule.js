// supabase/functions/online-oborot-api/rule.js
// КОПИЕ от online-oborot.js (oorValidate) — сесия online-oborot-1, 03.12.2026.
// Проверката на числата на онлайн оборота е ЕДНА за браузъра и за сървъра:
// блокът трябва да е ТЕКСТ В ТЕКСТ същият като в online-oborot.js; заковано в
// tests/online-oborot-rule-sync.test.js. Променяш правилото там → копираш го
// тук в същия комит. Обикновен JS (ES5), за да няма превод (образецът е
// kasa-api/oborot-rule.js). Решава СЪРВЪРЪТ — браузърът само показва
// грешката по-рано.
function oorValidate(f){
  /* Оборотът — едно число (EUR), може да е празен (ден без фактуриране);
     петте бройки — задължителни цели числа >= 0; бележката — до 1000 знака.
     Връща {ok:true,row} с нормализираните стойности или {ok:false,error}. */
  var COUNTS=[['invoices','бр. фактури'],['ki_returns_cod','бр. КИ/върнати пратки НП'],['refused_cod','бр. отказани поръчки НП'],
    ['unconfirmed','бр. непотвърдени'],['complaints','бр. постъпили рекламации']];
  if(!f||typeof f!=='object'||Array.isArray(f)) return {ok:false,error:'Невалидни полета.'};
  var row={}, t=f.turnover;
  if(t===undefined||t===null){ row.turnover=null; }
  else if(typeof t!=='number'||!isFinite(t)||t<0||t>100000000){
    return {ok:false,error:'Оборотът трябва да е число, не по-малко от нула (или празен при ден без фактуриране).'};
  }
  else { row.turnover=Math.round(t*100)/100; }
  for(var i=0;i<COUNTS.length;i++){
    var k=COUNTS[i][0], x=f[k];
    if(typeof x!=='number'||!isFinite(x)||x<0||Math.floor(x)!==x||x>1000000){
      return {ok:false,error:'„'+COUNTS[i][1]+'“ трябва да е цяло число, не по-малко от нула.'};
    }
    row[k]=x;
  }
  var n=f.note;
  if(n!==undefined&&n!==null&&typeof n!=='string') return {ok:false,error:'Невалидна бележка.'};
  n=typeof n==='string'?n.replace(/^\s+|\s+$/g,''):'';
  if(n.length>1000) return {ok:false,error:'Бележката е над 1000 знака.'};
  row.note=n?n:null;
  return {ok:true,row:row};
}

export { oorValidate };
