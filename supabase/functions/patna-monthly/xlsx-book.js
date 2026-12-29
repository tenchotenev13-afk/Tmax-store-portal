// supabase/functions/patna-monthly/xlsx-book.js
// КОПИЕ от patna/patna.js — Excel-ът на „Справка“ и сборовете му, текст в
// текст; заковано в tests/patna-monthly-sync.test.js. Променяш там → копираш
// тук в същия комит. Обикновен JS (ES5), за да няма превод (образецът е
// online-oborot-api/rule.js). X е SheetJS 0.18.5 — същата версия като на страницата.
var PATNA_MONTHS=['януари','февруари','март','април','май','юни','юли','август','септември','октомври','ноември','декември'];
var PATNA_OPEN='НЕПОДАДЕН — данните може да се променят';
function patnaSofia(d){
  var p={};
  new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Sofia',year:'numeric',month:'2-digit',day:'2-digit'})
    .formatToParts(d||new Date()).forEach(function(x){p[x.type]=x.value;});
  return p.year+'-'+p.month+'-'+p.day;
}
function patnaDM(iso){return iso.slice(8,10)+'.'+iso.slice(5,7);}
function patnaDMY(iso){return patnaDM(iso)+'.'+iso.slice(0,4);}
function patnaMonthName(m){return PATNA_MONTHS[Number(m.slice(5,7))-1]+' '+m.slice(0,4);}
function patnaSentText(day,auto){return (auto?'Заключен автоматично на ':'Подаден на ')+patnaDMY(day);}
function patnaPlate(c){return c.plate+(c.temporary?' (временна)':'');}
function patnaRepSum(v){
  var s={rows:v.rows||[],warn:v.warnings||[],km:0,gap:0,sent:v.submitted?patnaSofia(new Date(v.submitted_at)):'',auto:!!v.auto_closed};
  s.rows.forEach(function(r){s.km+=r.km_driven||0;});
  s.warn.forEach(function(w){s.gap+=w.km;});
  return s;
}
function patnaXlDay(iso){return {t:'n',v:Date.parse(iso+'T00:00:00Z')/864e5+25569,z:'dd\\.mm\\.yyyy'};}
function patnaXlSum(col,from,to,v){return to<from?{t:'n',v:0}:{t:'n',v:v,f:'SUM('+col+from+':'+col+to+')'};}
function patnaXlName(plate,used){
  var base=String(plate).replace(/[\\\/?*\[\]:]/g,'-').slice(0,27)||'Кола',n=base,i=2;
  while(used[n.toLowerCase()])n=base+' '+(i++);
  used[n.toLowerCase()]=1;
  return n;
}
function patnaXlBook(X,rep){
  var wb=X.utils.book_new(),used={'обобщение':1},sheets=[],km=0,days=0,gap=0;
  var sum=[['Кола','Марка','Шофьор','Км','Дни','Дупки (км)','Подаден']];
  var add=function(name,rows,cols){
    var ws=X.utils.aoa_to_sheet(rows);
    ws['!cols']=cols.map(function(w){return {wch:w};});
    X.utils.book_append_sheet(wb,ws,name);
  };
  rep.vehicles.forEach(function(v){
    var c=v.vehicle,s=patnaRepSum(v);
    km+=s.km;days+=s.rows.length;gap+=s.gap;
    sum.push([patnaPlate(c),c.make||'',v.driver_name||'',s.km,s.rows.length,s.gap,!s.sent?PATNA_OPEN:s.auto?patnaSentText(s.sent,true):patnaXlDay(s.sent)]);
    var a=[[[patnaPlate(c),c.make,v.driver_name].filter(Boolean).join(' · ')+' — '+patnaMonthName(rep.month)],
      [s.sent?patnaSentText(s.sent,s.auto):PATNA_OPEN],
      ['Дата','Начален км','Краен км','Изминати км','Маршрут','Бележка']];
    s.rows.forEach(function(r){a.push([patnaXlDay(r.day),r.start_km,r.end_km,r.km_driven,r.route||'',r.note||'']);});
    a.push(['ОБЩО',null,null,patnaXlSum('D',4,s.rows.length+3,s.km)]);
    sheets.push([patnaXlName(c.plate,used),a]);
  });
  var n=rep.vehicles.length+1;
  sum.push(['ОБЩО',null,null,patnaXlSum('D',2,n,km),patnaXlSum('E',2,n,days),patnaXlSum('F',2,n,gap)]);
  add('Обобщение',sum,[22,18,22,10,8,12,42]);
  sheets.forEach(function(x){add(x[0],x[1],[12,12,12,13,44,30]);});
  return wb;
}

export { patnaSofia, patnaDM, patnaDMY, patnaMonthName, patnaSentText, patnaPlate, patnaRepSum, patnaXlDay, patnaXlSum, patnaXlName, patnaXlBook };
