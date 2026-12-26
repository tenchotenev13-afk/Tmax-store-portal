/* client-orders.js — Клиентски заявки + бланка за клиента */

function calcElapsed(createdAt, orderDate){
  if(!createdAt) return 0;
  var created=new Date(createdAt); created.setHours(0,0,0,0);
  var start=created;
  /* Началната точка е ПО-РАННАТА от created_at и date. Заявка, въведена със
     задна дата, трябва да тръгне от датата на самата заявка, не от часа на
     въвеждането: на 09.09.2026 Петрич въведе заявка от 06.09 и „Изминало"
     показа 0 дни, тоест закъснялото въвеждане нулира ескалацията.
     Взима се по-ранната, не просто date — бъдеща дата на заявката не бива да
     прави брояча отрицателен. Липсваща или невалидна date → както досега. */
  if(orderDate){
    var od=new Date(orderDate);
    if(!isNaN(od.getTime())){
      od.setHours(0,0,0,0);
      if(od<start) start=od;
    }
  }
  /* РАБОТНИ дни от 18.10.2026 (вариант А, писмо на Теодор от 14.10) — същото
     правило като отчетите: workdaysBetween() в shared.js. Праговете 5 / 7 / 10
     в elapsedBadge / elapsedRowStyle са същите числа, вече в работни дни. */
  return workdaysBetween(start, TODAY);
}

function elapsedBadge(days, status, order){
  /* Не показваме за финални статуси */
  if(['done','refused','postponed'].indexOf(status)>=0) return '';
  /* Пристигнала в магазина — срокът е изпълнен, броячът е спокоен. */
  if(status==='arrived') return '<span style="font-size:11px;color:#94a3b8;">'+days+' раб. дни</span>';
  /* Обработена от ЦО и все още в срока на доставчика — броячът остава спокоен и
     показва какво чакаме. Иначе заявка с доставчик за 3 седмици светва червено
     на 10-ия ден без никой да е закъснял. */
  if(typeof coWaitingSupplier==='function'&&coWaitingSupplier(order)){
    return '<span style="font-size:11px;font-weight:600;color:#047857;background:#ecfdf5;padding:2px 7px;border-radius:20px;" title="Обработена от ЦО — чака доставчика">🏭 до '+fmtDate(order.co_eta)+'</span>';
  }
  if(days<5) return '<span style="font-size:11px;color:#94a3b8;">'+days+' раб. дни</span>';
  if(days<7)  return '<span style="font-size:11px;font-weight:600;color:#d97706;background:#fef3c7;padding:2px 7px;border-radius:20px;">⚠️ '+days+' раб. дни</span>';
  if(days<10) return '<span style="font-size:11px;font-weight:600;color:#ea580c;background:#fff7ed;padding:2px 7px;border-radius:20px;">🔶 '+days+' раб. дни</span>';
  return '<span style="font-size:11px;font-weight:600;color:#dc2626;background:#fee2e2;padding:2px 7px;border-radius:20px;animation:rowPulse 1.5s infinite;">🔴 '+days+' раб. дни!</span>';
}

function elapsedRowStyle(days, baseStatus, order){
  if(['done','refused','postponed','arrived'].indexOf(baseStatus)>=0) return '';
  if(typeof coWaitingSupplier==='function'&&coWaitingSupplier(order)) return '';
  if(days>=10) return 'background:rgba(220,38,38,.04);animation:rowPulse 1.8s infinite;';
  if(days>=7)  return 'background:rgba(234,88,12,.03);';
  if(days>=5)  return 'background:rgba(217,119,6,.03);';
  return '';
}

var CO_BG_MONTHS = ['Януари','Февруари','Март','Април','Май','Юни','Юли','Август','Септември','Октомври','Ноември','Декември'];
function coMonthLabel(ym){
  var p=ym.split('-'); var idx=parseInt(p[1],10)-1;
  return (CO_BG_MONTHS[idx]||ym)+' '+p[0];
}
function coBuildMonthOptions(){
  var sel=document.getElementById('co-month'); if(!sel) return;
  var cur=sel.value;
  var months={};
  clientOrders.forEach(function(o){ if(o.date) months[o.date.slice(0,7)]=1; });
  var sorted=Object.keys(months).sort().reverse();
  sel.innerHTML='<option value="">Всички месеци</option>'+sorted.map(function(ym){
    return '<option value="'+ym+'"'+(ym===cur?' selected':'')+'>'+coMonthLabel(ym)+'</option>';
  }).join('');
  if (sorted.indexOf(cur)>=0) sel.value=cur;
}

/* ═══════════════════════════════════════════════════════════
   ПЛАТЕН ТРАНСПОРТ — клиентска заявка ⇄ транспортна заявка
   Връзката е двупосочна и се пази в БАЗАТА, а не се извежда по име/телефон:
     client_orders.paid_transport (bool) + client_orders.transport_id (uuid)
     transport_orders.client_order_id (uuid) + client_order_num (текст, за търсене)
     transport_orders.awaiting_stock (bool) — докато стоката не е пристигнала
   Така транспортът не може да се "загуби" от свързаната клиентска заявка.
═══════════════════════════════════════════════════════════ */

/* Създава транспортна заявка, вързана за клиентска заявка.
   ВАЖНО: грешките НЕ се поглъщат тихо — ако POST-ът се провали, transport_id
   остава празен и на реда излиза червено предупреждение, за да не се стигне до
   ситуация "клиентът е платил транспорт, а заявка няма". */
function createLinkedTransport(co,addr,hour,deliveryDate,cb){
  if(!co||!co.id){toast('Липсва клиентската заявка','#dc2626');if(cb)cb(false);return;}
  if(!addr){toast('Адресът за доставка е задължителен','#dc2626');if(cb)cb(false);return;}
  var trId=uuid4();
  var items=resolveItems(co);
  var first=items[0]||{};
  var deliv=deliveryDate||co.delivery||null;
  var arrived=['arrived','done'].indexOf(co.status)>=0;
  var noteParts=['Платен транспорт по клиентска заявка №'+(co.in_num||'—')];
  if(co.fulfiller&&co.fulfiller!==co.store_name)noteParts.push('изпълнява: '+co.fulfiller);
  if(co.note)noteParts.push(co.note);
  sbPost('transport_orders',{
    id:trId,
    store_name:co.store_name,
    date:co.date||today(),
    hour:hour||co.hour||'10:00',
    bon:co.bon||null,
    customer_name:co.customer_name,
    phone:co.phone,
    address:addr,
    product:first.product,color:first.color,sap:first.sap,qty:first.qty,unit:first.unit,
    items:items,
    agent:co.agent||(currentUser&&currentUser.display_name)||null,
    notes:noteParts.join(' — '),
    delivery:deliv,
    status:'pending',
    client_order_id:co.id,
    client_order_num:co.in_num||null,
    awaiting_stock:!arrived
  }).then(function(res){
    if(!res.ok){
      console.error('createLinkedTransport: транспортът НЕ е създаден:',res.error);
      toast('⚠️ Транспортът НЕ е създаден! Натисни 🚚 на реда, за да опиташ пак.','#dc2626');
      if(cb)cb(false);
      return;
    }
    sbPatch('client_orders','id=eq.'+co.id,{paid_transport:true,transport_id:trId}).then(function(r2){
      if(!r2.ok){
        console.error('createLinkedTransport: транспортът е създаден, но връзката в клиентската заявка не се записа');
        toast('⚠️ Транспортът е създаден, но връзката не се записа — провери в таб Транспорт','#d97706');
      }
      if(cb)cb(!!r2.ok);
    });
  });
}

/* Синхронизира свързания транспорт при смяна на статуса на клиентската заявка.
   Извиква се от setClientStatus() тук, както и от setStatus()/revertStatus() в shared.js. */
/* row (по избор) — редът на заявката с paid_transport и transport_id, когато
   глобалният clientOrders не е зареден (Трансфери → „Тръгна", 05.11.2026).
   Връща Promise<bool> при запис към транспорта, иначе undefined. */
function syncLinkedTransport(id,status,row){
  var o=row||clientOrders.find(function(x){return String(x.id)===String(id);});
  if(!o||!o.paid_transport||!o.transport_id)return;
  var patch=null;
  if(status==='arrived'||status==='done')      patch={awaiting_stock:false};
  else if(status==='refused')                  patch={status:'refused',awaiting_stock:false};
  else if(status==='pending'||status==='sent') patch={awaiting_stock:true};
  if(!patch)return; /* postponed — транспортът остава както е */
  return sbPatch('transport_orders','id=eq.'+o.transport_id,patch).then(function(r){
    if(!r.ok){
      console.error('syncLinkedTransport: неуспешно обновяване на транспорт',o.transport_id);
      toast('⚠️ Свързаният транспорт не се обнови — провери в таб Транспорт','#d97706');
    }
    return !!r.ok;
  });
}

/* Отваря таб Транспорт и подсветва свързания ред */
function gotoLinkedTransport(trId){
  window._trHighlightId=trId;
  /* Нулираме филтъра — иначе редът може да е скрит и да изглежда, че бутонът не работи */
  var b=document.querySelector('#tr-filters .filter-btn[data-tr-f="all"]');
  if(b&&typeof filterTransport==='function')filterTransport('all',b);
  showModule('transport');
}

/* ── Модал "Платен транспорт" за вече съществуваща клиентска заявка ── */
function openPaidTransportModal(id){
  var o=clientOrders.find(function(x){return String(x.id)===String(id);});
  if(!o){toast('Заявката не е намерена','#dc2626');return;}
  if(o.transport_id){gotoLinkedTransport(o.transport_id);return;}
  var hours=['08:00','09:00','10:00','11:00','12:00','13:00','14:00','15:00','16:00','17:00','18:00','19:00'];
  var hourOpts=hours.map(function(h){return '<option'+(h===(o.hour||'10:00')?' selected':'')+'>'+h+'</option>';}).join('');
  var html='<div class="bov" id="pt-ov"><div class="bmod" style="width:460px;max-width:95vw;">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">'+
      '<div style="font-size:15px;font-weight:600;">🚚 Платен транспорт</div>'+
      '<button onclick="closePaidTransportModal()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>'+
    '<div style="font-size:12px;color:#64748b;margin-bottom:12px;">Клиентска заявка №'+esc(o.in_num||'—')+' · '+esc(o.customer_name||'')+' · '+esc(o.phone||'')+'</div>'+
    '<label class="fl">Адрес за доставка *</label>'+
    '<input class="fi" id="pt-addr" placeholder="гр. Варна, ул. Примерна 1, ет. 3, ап. 5" style="margin-bottom:10px;">'+
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px;">'+
      '<div><label class="fl">★ Дата на доставка</label><input type="date" class="fi" id="pt-delivery" value="'+escVal(o.delivery)+'"></div>'+
      '<div><label class="fl">Час</label><select class="fi" id="pt-hour">'+hourOpts+'</select></div>'+
    '</div>'+
    '<div style="font-size:11.5px;color:#854d0e;background:#fef9c3;border-radius:6px;padding:7px 10px;margin-bottom:14px;">'+
      '⏳ Транспортът излиза веднага в таб <b>Транспорт</b> със статус „Чака стока" и <b>не се брои за просрочен</b>, докато не маркираш заявката като „📦 Пристигнала".</div>'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;">'+
      '<button onclick="closePaidTransportModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
      '<button id="pt-submit" data-id="'+esc(o.id)+'" onclick="submitPaidTransport(this.dataset.id)" style="border:none;background:#16a34a;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">✓ Създай транспорт</button>'+
    '</div></div></div>';
  var ex=document.getElementById('pt-ov');if(ex)ex.remove();
  document.body.insertAdjacentHTML('beforeend',html);
  document.getElementById('pt-ov').classList.add('open');
}
function closePaidTransportModal(){var el=document.getElementById('pt-ov');if(el)el.remove();}
function submitPaidTransport(id){
  var o=clientOrders.find(function(x){return String(x.id)===String(id);});
  if(!o){toast('Заявката не е намерена','#dc2626');return;}
  var addr=v('pt-addr');
  if(!addr){toast('Адресът за доставка е задължителен','#dc2626');return;}
  var btn=document.getElementById('pt-submit');
  if(btn){btn.disabled=true;btn.textContent='Записване...';}
  createLinkedTransport(o,addr,v('pt-hour'),v('pt-delivery')||null,function(ok){
    if(!ok){if(btn){btn.disabled=false;btn.textContent='✓ Създай транспорт';}return;}
    closePaidTransportModal();
    toast('✓ Транспортната заявка е създадена и свързана');
    loadClientOrders();
  });
}

/* ═══════════════════════════════════════════════════════════
   СВЪРЗАНИ ЗАЯВКИ НА ЕДИН КЛИЕНТ
   Един клиент често иска няколко артикула, които идват от различни обекти —
   магазинът пуска отделна заявка към всеки изпълнител. Ако не са свързани,
   колегата вижда "готово" по едната и вика клиента за половината стока.

   Връзката е ИЗРИЧНА (client_orders.group_id), а не изведена по телефон:
   в базата има телефони с по няколко различни клиента (служебни/семейни),
   а имената на един и същ човек са изписвани различно. Телефонът се ползва
   само за ПРЕДЛОЖЕНИЕ, което човек потвърждава.
═══════════════════════════════════════════════════════════ */

/* Активна ли е заявката (още не е приключила по един или друг начин) */
function coIsOpen(o){ return ['done','refused'].indexOf(o.status)<0; }

/* Всички заявки от групата (включително подадената), подредени по номер */
function coGroupMembers(o){
  if(!o||!o.group_id)return [o].filter(Boolean);
  return clientOrders.filter(function(x){return x.group_id===o.group_id;})
    .sort(function(a,b){return String(a.in_num||'').localeCompare(String(b.in_num||''));});
}
/* Позиция на заявката в групата — "2 от 3" */
function coGroupPos(o){
  var m=coGroupMembers(o);
  for(var i=0;i<m.length;i++) if(String(m[i].id)===String(o.id)) return i+1;
  return 1;
}
/* Други АКТИВНИ заявки със същия телефон, които още не са в тази група.
   Само предложение — не се свързват автоматично. */
function coSameCustomerCandidates(o){
  var ph=normPhone(o&&o.phone);
  if(!ph||ph.length<6)return [];
  return clientOrders.filter(function(x){
    if(String(x.id)===String(o.id))return false;
    if(!coIsOpen(x))return false;
    if(o.group_id&&x.group_id===o.group_id)return false;
    return normPhone(x.phone)===ph;
  });
}

/* Бадж до името на клиента */
function coGroupBadge(o){
  if(o.group_id){
    var m=coGroupMembers(o);
    var openLeft=m.filter(function(x){return coIsOpen(x);}).length;
    var allDone=openLeft===0;
    return '<span data-id="'+o.id+'" onclick="openCustomerOrders(this.dataset.id)" title="Заявката е част от обща поръчка — виж всички" '+
      'style="display:inline-block;margin-left:5px;font-size:10px;font-weight:700;padding:2px 7px;border-radius:20px;cursor:pointer;'+
      (allDone?'background:#dcfce7;color:#15803d;':'background:#e0e7ff;color:#3730a3;')+'">👥 '+coGroupPos(o)+' от '+m.length+'</span>';
  }
  /* Намек за свързване има смисъл само докато заявката е жива — на приключена
     заявка той е чист шум. */
  if(!coIsOpen(o))return '';
  var cand=coSameCustomerCandidates(o);
  if(!cand.length)return '';
  return '<span data-id="'+o.id+'" onclick="openCustomerOrders(this.dataset.id)" title="Същият телефон има още активни заявки — провери дали са една поръчка" '+
    'style="display:inline-block;margin-left:5px;font-size:10px;font-weight:600;padding:2px 7px;border-radius:20px;cursor:pointer;background:#f1f5f9;color:#64748b;">👥 още '+cand.length+'?</span>';
}

/* ── Панел "Заявки на клиента" ── */
function coOrderLine(x,isCurrent){
  var items=resolveItems(x).map(function(it){return esc(it.product||'');}).join(', ');
  return '<div style="display:flex;align-items:center;gap:8px;padding:7px 9px;border:1px solid '+(isCurrent?'#3730a3':'#e2e8f0')+';border-radius:7px;margin-bottom:6px;background:'+(isCurrent?'#eef2ff':'#fff')+';">'+
    '<div style="flex:1;min-width:0;">'+
      '<div style="font-size:12px;font-weight:600;">№'+esc(x.in_num||'—')+' · '+esc(x.store_name||'')+
        (x.fulfiller&&x.fulfiller!==x.store_name?' → <span style="color:#2563eb;">'+esc(x.fulfiller)+'</span>':'')+'</div>'+
      '<div style="font-size:11px;color:#64748b;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">'+items+'</div>'+
    '</div>'+
    '<div style="flex-shrink:0;">'+statusBadge(calcStatus(x.delivery,x.status))+'</div>'+
  '</div>';
}
function openCustomerOrders(id){
  var o=clientOrders.find(function(x){return String(x.id)===String(id);});
  if(!o){toast('Заявката не е намерена','#dc2626');return;}
  var members=o.group_id?coGroupMembers(o):[o];
  var cand=coSameCustomerCandidates(o);
  var openLeft=members.filter(function(x){return coIsOpen(x);}).length;
  var html='<div class="bov" id="cust-ov"><div class="bmod" style="width:520px;max-width:95vw;">'+
    '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:4px;">'+
      '<div><div style="font-size:15px;font-weight:600;">👥 Заявки на клиента</div>'+
      '<div style="font-size:12px;color:#64748b;margin-top:2px;">'+esc(o.customer_name||'')+' · '+esc(o.phone||'')+'</div></div>'+
      '<button onclick="closeCustomerOrders()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>'+
    (o.group_id
      ? '<div style="font-size:12px;font-weight:600;color:#3730a3;margin:12px 0 7px;">Обща поръчка — '+members.length+' заявки'+
        (openLeft?' · <span style="color:#b45309;">'+openLeft+' още не са готови</span>':' · <span style="color:#15803d;">всички са готови</span>')+'</div>'
      : '<div style="font-size:12px;font-weight:600;color:#334155;margin:12px 0 7px;">Тази заявка</div>')+
    members.map(function(x){return coOrderLine(x,String(x.id)===String(o.id));}).join('')+
    (cand.length
      ? '<div style="font-size:12px;font-weight:600;color:#64748b;margin:12px 0 7px;">Същият телефон, но НЕ са свързани ('+cand.length+')</div>'+
        cand.map(function(x){return coOrderLine(x,false);}).join('')+
        '<div style="font-size:11.5px;color:#64748b;margin-bottom:10px;">Провери имената — един телефон понякога се ползва от различни хора.</div>'+
        '<button data-id="'+o.id+'" onclick="coLinkCandidates(this.dataset.id)" style="border:1px solid #3730a3;background:#eef2ff;color:#3730a3;border-radius:8px;padding:7px 14px;font-size:13px;font-weight:600;cursor:pointer;margin-bottom:10px;">🔗 Свържи ги като една поръчка</button>'
      : '')+
    '<div style="display:flex;gap:8px;justify-content:space-between;align-items:center;margin-top:12px;">'+
      '<button data-id="'+o.id+'" onclick="coAddAnotherForCustomer(this.dataset.id)" style="border:1px dashed #94a3b8;background:#f8fafc;color:#475569;border-radius:8px;padding:7px 14px;font-size:13px;cursor:pointer;">➕ Още една заявка за същия клиент</button>'+
      '<button onclick="closeCustomerOrders()" style="border:1px solid #e2e8f0;background:#fff;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Затвори</button>'+
    '</div></div></div>';
  var ex=document.getElementById('cust-ov');if(ex)ex.remove();
  document.body.insertAdjacentHTML('beforeend',html);
  document.getElementById('cust-ov').classList.add('open');
}
function closeCustomerOrders(){var el=document.getElementById('cust-ov');if(el)el.remove();}

/* Свързва заявката с всички активни заявки на същия телефон.
   Приема id ИЛИ самия обект — при предложението веднага след запис новата
   заявка още не е в clientOrders (масивът се презарежда след това). */
function coLinkCandidates(idOrOrder){
  var o=(idOrOrder&&typeof idOrOrder==='object')
    ? idOrOrder
    : clientOrders.find(function(x){return String(x.id)===String(idOrOrder);});
  if(!o){toast('Заявката не е намерена','#dc2626');return;}
  var cand=coSameCustomerCandidates(o);
  if(!cand.length){toast('Няма какво да се свърже','#d97706');return;}
  var parts=[o].concat(cand);
  /* Ако някой от участниците вече е в група, ПОЛЗВАМЕ нея вместо да правим нова —
     иначе вече приключилите членове на старата група остават закачени за
     изоставен group_id и се откъсват от поръчката. При няколко различни групи
     ги сливаме в първата, като влачим и техните останали членове. */
  var gids=[];
  parts.forEach(function(x){ if(x.group_id&&gids.indexOf(x.group_id)<0)gids.push(x.group_id); });
  var gid=gids[0]||uuid4();
  var idMap={};
  parts.forEach(function(x){ idMap[x.id]=1; });
  if(gids.length){
    clientOrders.forEach(function(x){ if(x.group_id&&gids.indexOf(x.group_id)>=0) idMap[x.id]=1; });
  }
  var ids=Object.keys(idMap);
  var q='id=in.('+ids.map(encodeURIComponent).join(',')+')';
  sbPatch('client_orders',q,{group_id:gid}).then(function(res){
    if(!res.ok){
      console.error('coLinkCandidates: свързването се провали',ids);
      toast('Грешка при свързване','#dc2626');
      return;
    }
    closeCustomerOrders();
    toast('✓ '+ids.length+' заявки са свързани като една поръчка');
    loadClientOrders();
  });
}

/* Отваря модала за нова заявка с попълнени данни на клиента и обща група */
function coAddAnotherForCustomer(id){
  var o=clientOrders.find(function(x){return String(x.id)===String(id);});
  if(!o)return;
  closeCustomerOrders();
  closeSapReminder();
  var gid=o.group_id;
  if(!gid){
    /* Първата заявка още няма група — създаваме я сега и я записваме и на нея,
       за да не остане новата заявка сама в група от 1. */
    gid=uuid4();
    sbPatch('client_orders','id=eq.'+o.id,{group_id:gid}).then(function(res){
      if(!res.ok){console.error('coAddAnotherForCustomer: групата не се записа на изходната заявка',o.id);
        toast('⚠️ Групата не се записа — свържи ги ръчно след това','#d97706');}
    });
  }
  openClientModal({customer_name:o.customer_name,phone:o.phone,bon:o.bon,
    delivery:o.delivery,delivery_reason:o.delivery_reason,from_store:o.from_store,group_id:gid});
}

/* Предложение веднага след запис на нова заявка */
function coSuggestLink(newOrder,onDone){
  var cand=coSameCustomerCandidates(newOrder);
  if(!cand.length){if(onDone)onDone();return;}
  var rows=cand.map(function(x){return coOrderLine(x,false);}).join('');
  var html='<div class="bov" id="link-ov"><div class="bmod" style="width:520px;max-width:95vw;">'+
    '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:4px;">'+
      '<div><div style="font-size:15px;font-weight:600;">👥 Този клиент има още заявки</div>'+
      '<div style="font-size:12px;color:#64748b;margin-top:2px;">'+esc(newOrder.customer_name||'')+' · '+esc(newOrder.phone||'')+'</div></div>'+
      '<button onclick="coSkipLink()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>'+
    '<div style="font-size:12.5px;color:#334155;margin:12px 0 8px;">Със същия телефон има още '+cand.length+' активн'+(cand.length===1?'а заявка':'и заявки')+':</div>'+
    rows+
    '<div style="font-size:11.5px;color:#64748b;margin:8px 0 14px;">Ако това е една поръчка, свържи ги — така при „Изпълнена" системата ще предупреди, че останалата стока още не е дошла. <b>Провери имената</b>, ако телефонът е служебен.</div>'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;">'+
      '<button onclick="coSkipLink()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Не, отделни са</button>'+
      '<button id="link-yes" onclick="coConfirmLink()" style="border:none;background:#3730a3;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">🔗 Свържи ги</button>'+
    '</div></div></div>';
  var ex=document.getElementById('link-ov');if(ex)ex.remove();
  document.body.insertAdjacentHTML('beforeend',html);
  document.getElementById('link-ov').classList.add('open');
  window._coLinkDone=onDone||null;
  window._coLinkOrder=newOrder;
}
function coSkipLink(){
  var el=document.getElementById('link-ov');if(el)el.remove();
  window._coLinkOrder=null;
  var cb=window._coLinkDone;window._coLinkDone=null;if(cb)cb();
}
function coConfirmLink(){
  var el=document.getElementById('link-ov');if(el)el.remove();
  var o=window._coLinkOrder;window._coLinkOrder=null;
  var cb=window._coLinkDone;window._coLinkDone=null;
  if(o)coLinkCandidates(o);
  if(cb)cb();
}

/* Преди "Изпълнена": ако другите заявки от групата не са готови, спираме и питаме.
   Точно тук се къса процесът — клиентът бива извикан за половината стока. */
function coConfirmGroupDone(id,proceed){
  var o=clientOrders.find(function(x){return String(x.id)===String(id);});
  if(!o||!o.group_id){proceed();return;}
  var others=coGroupMembers(o).filter(function(x){
    return String(x.id)!==String(o.id)&&coIsOpen(x);
  });
  if(!others.length){proceed();return;}
  var rows=others.map(function(x){return coOrderLine(x,false);}).join('');
  var html='<div class="bov" id="gdone-ov"><div class="bmod" style="width:520px;max-width:95vw;">'+
    '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:4px;">'+
      '<div style="font-size:15px;font-weight:600;color:#b45309;">⚠️ Останалата стока още не е готова</div>'+
      '<button onclick="coCloseGroupDone()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>'+
    '<div style="font-size:12.5px;color:#334155;margin:10px 0 8px;">'+esc(o.customer_name||'')+' има още '+others.length+' незавършен'+(others.length===1?'а заявка':'и заявки')+' от същата поръчка:</div>'+
    rows+
    '<div style="font-size:11.5px;color:#64748b;margin:8px 0 14px;">Ако извикаш клиента сега, ще получи само част от поръчката.</div>'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;">'+
      '<button onclick="coCloseGroupDone()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Отказ, ще изчакам</button>'+
      '<button id="gdone-yes" data-id="'+o.id+'" onclick="coProceedGroupDone(this.dataset.id)" style="border:none;background:#16a34a;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">Въпреки това — Изпълнена</button>'+
    '</div></div></div>';
  var ex=document.getElementById('gdone-ov');if(ex)ex.remove();
  document.body.insertAdjacentHTML('beforeend',html);
  document.getElementById('gdone-ov').classList.add('open');
  window._coGroupDoneProceed=proceed;
}
function coCloseGroupDone(){
  var el=document.getElementById('gdone-ov');if(el)el.remove();
  window._coGroupDoneProceed=null;
}
function coProceedGroupDone(){
  var el=document.getElementById('gdone-ov');if(el)el.remove();
  var fn=window._coGroupDoneProceed;window._coGroupDoneProceed=null;
  if(fn)fn();
}

/* ═══ ОБРАБОТКА ОТ ЦЕНТРАЛЕН ОФИС ═══
   ЦО получава заявките, свързва се с доставчика и отбелязва, че е поръчал.
   Отделен статус, защото "Изпратена" значи друго — стоката вече пътува
   към магазина. Тук стоката още не съществува, само е поръчана. */
function openCoProcessedModal(id){
  var o=clientOrders.find(function(x){return String(x.id)===String(id);});
  if(!o){toast('Заявката не е намерена','#dc2626');return;}
  if(!isCentralOfficeUser()){toast('Само Централен офис може да маркира този статус','#dc2626');return;}
  if(!isCentralOffice(o.fulfiller)){toast('Тази заявка не е насочена към Централен офис','#dc2626');return;}
  var isEdit=o.status==='processed';
  var items=resolveItems(o).map(function(it){
    return (it.sap?esc(it.sap)+' — ':'')+esc(it.product||'')+' × '+esc(String(it.qty||1))+' '+esc(it.unit||'бр.');
  }).join('<br>');
  var html='<div class="bov" id="cop-ov"><div class="bmod" style="width:480px;max-width:95vw;">'+
    '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:4px;">'+
      '<div style="font-size:15px;font-weight:600;color:#047857;">'+(isEdit?'✏️ Данни от ЦО':'✅ Обработена от ЦО')+'</div>'+
      '<button onclick="closeCoProcessedModal()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>'+
    '<div style="font-size:12px;color:#64748b;margin-bottom:10px;">Заявка №'+esc(o.in_num||'—')+' · '+esc(o.store_name||'')+' · '+esc(o.customer_name||'')+'</div>'+
    '<div style="font-size:11.5px;color:#475569;background:#f8fafc;border-radius:6px;padding:7px 10px;margin-bottom:12px;">'+items+'</div>'+
    '<label class="fl">Ориентировъчна дата за получаване в обекта *</label>'+
    '<input type="date" class="fi" id="cop-eta" min="'+today()+'" data-delivery="'+escVal(o.delivery)+'" value="'+escVal(o.co_eta)+'" onchange="coCopNoteStar()" style="margin-bottom:2px;">'+
    '<div id="cop-eta-hint" style="font-size:11px;color:#64748b;margin-bottom:10px;"></div>'+
    '<label class="fl" id="cop-note-lbl">Коментар от ЦО (доставчик, № на поръчка...)</label>'+
    '<input class="fi" id="cop-note" value="'+escVal(o.co_note)+'" placeholder="напр. ТЕСИ, поръчка 4500123" style="margin-bottom:12px;">'+
    '<div style="font-size:11.5px;color:#047857;background:#ecfdf5;border-radius:6px;padding:7px 10px;margin-bottom:14px;">'+
      'Докато очакваната дата не мине, заявката <b>няма да се брои за закъсняла</b> — броячът „Изминало" изчаква доставчика. След тази дата пак започва да алармира.</div>'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;">'+
      '<button onclick="closeCoProcessedModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
      '<button id="cop-submit" data-id="'+esc(o.id)+'" onclick="submitCoProcessed(this.dataset.id)" style="border:none;background:#047857;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">'+(isEdit?'✓ Запази':'✅ Отбележи като обработена')+'</button>'+
    '</div></div></div>';
  var ex=document.getElementById('cop-ov');if(ex)ex.remove();
  document.body.insertAdjacentHTML('beforeend',html);
  document.getElementById('cop-ov').classList.add('open');
  coCopNoteStar();
}
/* Коментарът е задължителен, когато датата от ЦО се различава от срока на заявката */
function coCopNeedsNote(){
  var el=document.getElementById('cop-eta');
  if(!el)return false;
  return el.value!==(el.getAttribute('data-delivery')||'');
}
function coCopNoteStar(){
  var l=document.getElementById('cop-note-lbl');
  if(l)l.textContent='Коментар от ЦО (доставчик, № на поръчка...)'+(coCopNeedsNote()?' *':'');
  coCopEtaHint();
}
/* Под полето: „Само работни дни"; червено, ако избраната дата е почивен ден;
   ако срокът на заявката е почивен ден — само съобщение, НИЩО не се попълва. */
function coCopEtaHint(){
  var h=document.getElementById('cop-eta-hint'),el=document.getElementById('cop-eta');
  if(!h||!el)return;
  var del=el.getAttribute('data-delivery')||'';
  var txt='Само работни дни';
  if(el.value&&!isBgWorkday(el.value)){
    h.style.color='#dc2626';
    h.textContent=fmtDate(el.value)+' е почивен ден — избери работен ден';
    return;
  }
  if(del&&!isBgWorkday(del))txt+=' · Срокът на заявката ('+fmtDate(del).slice(0,5)+') е почивен ден';
  h.style.color='#64748b';
  h.textContent=txt;
}
function closeCoProcessedModal(){var el=document.getElementById('cop-ov');if(el)el.remove();}
/* Извиква се от бутона в модала "Статус" — там id-то стои в statusTargetId. */
function openCoProcessedFromStatusModal(){
  var id=statusTargetId;
  closeModal('status-modal');
  if(id)openCoProcessedModal(id);
}
function submitCoProcessed(id){
  var o=clientOrders.find(function(x){return String(x.id)===String(id);});
  if(!o){toast('Заявката не е намерена','#dc2626');return;}
  var eta=v('cop-eta')||null;
  if(!eta){toast('Въведи ориентировъчна дата за получаване *','#dc2626');return;}
  if(eta<today()){toast('Датата не може да е преди днес','#dc2626');return;}
  if(!isBgWorkday(eta)){toast(fmtDate(eta)+' е почивен ден — избери работен ден','#dc2626');return;}
  if(coCopNeedsNote()&&!v('cop-note')){toast('Датата е различна от срока на заявката ('+fmtDate(o.delivery)+') — напиши коментар *','#dc2626');return;}
  var btn=document.getElementById('cop-submit');
  if(btn){btn.disabled=true;btn.textContent='Записване...';}
  var patch={
    status:'processed',
    co_eta:eta,
    co_note:v('cop-note')||null,
    co_processed_at:new Date().toISOString(),
    co_processed_by:(currentUser&&currentUser.display_name)||null
  };
  sbPatch('client_orders','id=eq.'+id,patch).then(function(res){
    if(!res.ok){
      console.error('submitCoProcessed: неуспешен запис',id);
      toast('Грешка при запис','#dc2626');
      if(btn){btn.disabled=false;btn.textContent='✅ Отбележи като обработена';}
      return;
    }
    closeCoProcessedModal();
    toast(eta?'✓ Обработена от ЦО — очаквана '+fmtDate(eta):'✓ Обработена от ЦО');
    loadClientOrders();
  });
}

/* ═══ „💬 КОМЕНТАР" от ЦО при „Изчаква" / „Отложена" (12.11.2026) ═══
   Снабдяване пише към обекта (объркан цвят, размер...) БЕЗ да сменя статуса и
   без дата. Пише САМО co_note — status, co_eta, co_processed_* не се пипат. */
function openCoCommentModal(id){
  var o=clientOrders.find(function(x){return String(x.id)===String(id);});
  if(!o){toast('Заявката не е намерена','#dc2626');return;}
  if(!isCentralOfficeUser()){toast('Само Централен офис може да пише коментар','#dc2626');return;}
  if(!isCentralOffice(o.fulfiller)){toast('Тази заявка не е насочена към Централен офис','#dc2626');return;}
  var html='<div class="bov" id="coc-ov"><div class="bmod" style="width:440px;max-width:95vw;">'+
    '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:4px;">'+
      '<div style="font-size:15px;font-weight:600;color:#475569;">💬 Коментар от ЦО</div>'+
      '<button onclick="closeCoCommentModal()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>'+
    '<div style="font-size:12px;color:#64748b;margin-bottom:10px;">Заявка №'+esc(o.in_num||'—')+' · '+esc(o.store_name||'')+' · '+esc(o.customer_name||'')+'</div>'+
    '<label class="fl">Коментар към обекта (статусът не се сменя)</label>'+
    '<textarea class="fi" id="coc-note" rows="4" placeholder="напр. Уточнете цвета — в SAP е бял, клиентът иска сив" style="margin-bottom:12px;resize:vertical;">'+escAttrVal(o.co_note)+'</textarea>'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;">'+
      '<button onclick="closeCoCommentModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
      '<button id="coc-submit" data-id="'+esc(o.id)+'" onclick="submitCoComment(this.dataset.id)" style="border:none;background:#475569;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">Запази</button>'+
    '</div></div></div>';
  var ex=document.getElementById('coc-ov');if(ex)ex.remove();
  document.body.insertAdjacentHTML('beforeend',html);
  document.getElementById('coc-ov').classList.add('open');
}
function closeCoCommentModal(){var el=document.getElementById('coc-ov');if(el)el.remove();}
function submitCoComment(id){
  var btn=document.getElementById('coc-submit');
  if(btn&&btn.disabled)return;
  var el=document.getElementById('coc-note');
  var note=el?String(el.value||'').trim():'';
  if(btn){btn.disabled=true;btn.textContent='Записване...';}
  sbPatch('client_orders','id=eq.'+id,{co_note:note||null}).then(function(res){
    if(!res||!res.ok){
      console.error('submitCoComment: неуспешен запис',id);
      toast('Грешка при запис на коментара','#dc2626');
      if(btn){btn.disabled=false;btn.textContent='Запази';}
      return;
    }
    closeCoCommentModal();
    toast(note?'✓ Коментарът е записан':'✓ Коментарът е изтрит');
    loadClientOrders();
  });
}

/* ═══ „📞 УВЕДОМЕН" — клиентът е уведомен за пристигналата стока ═══
   Не сменя статуса: заявката остава arrived, докато не бъде предадена.
   Името е display_name — същото поле като co_processed_by. */
function markClientNotified(id){
  sbPatch('client_orders','id=eq.'+id,{
    client_notified_at:new Date().toISOString(),
    client_notified_by:(currentUser&&currentUser.display_name)||null
  }).then(function(res){
    if(!res.ok){
      console.error('markClientNotified: неуспешен запис',id);
      toast('Грешка при запис','#dc2626');
      return;
    }
    toast('✓ Клиентът е отбелязан като уведомен');
    loadClientOrders();
  });
}
/* Бадж (span, не бутон): дд.мм чч:мм в реда, пълната дата в title. */
function coNotifiedBadge(o){
  var full=coFmtStamp(o.client_notified_at);
  var short=full.length>=16?full.slice(0,5)+' '+full.slice(11,16):full;
  return '<span title="Клиентът уведомен: '+escAttr(full)+'" style="border:1px solid #16a34a;background:#f0fdf4;color:#16a34a;border-radius:5px;padding:3px 8px;font-size:11px;white-space:nowrap;">📞 уведомен'+
    (o.client_notified_by?' · '+esc(o.client_notified_by):'')+' · '+short+'</span>';
}

/* ═══ МОДАЛ „ПЪЛНИ ДАННИ ЗА ЗАЯВКАТА" (само за четене) ═══
   Редът в таблицата показва само част от полетата — останалото се четеше
   единствено от печатната бланка или от базата. Този модал не записва нищо:
   бутоните за действие остават в реда, за да не се получат два пътя за една
   и съща промяна.

   Отваря се И от таб „Клиентски заявки", И от История. Затова търсенето на
   реда е в coFindOrder(), а не срещу clientOrders направо — двата таба държат
   данните в различни масиви (clientOrders срещу histData.client) и копие на
   модала в history.js би се разминало при първата промяна (CLAUDE.md т.7). */
var coDetailEscHandler=null;

/* Търси в двата масива. histData живее в history.js, който се зарежда СЛЕД
   този файл — затова проверката е typeof, а не просто истинност: при клик
   вече е дефиниран, при зареждане още не е. */
function coFindOrder(id){
  var hit=null;
  if(typeof clientOrders!=='undefined'&&clientOrders&&clientOrders.length){
    hit=clientOrders.find(function(x){return String(x.id)===String(id);});
  }
  if(!hit&&typeof histData!=='undefined'&&histData&&histData.client&&histData.client.length){
    hit=histData.client.find(function(x){return String(x.id)===String(id);});
  }
  /* Звънецът (checkNewOrders) тегли пълния ред на всяка нова заявка. Така
     кликът по известието отваря модала дори ако заявката още не е в
     заредения списък — кликът може да изпревари loadAll(), който звънецът
     пуска веднага след обявяването. */
  if(!hit&&typeof _coNotifyRows!=='undefined'&&_coNotifyRows&&_coNotifyRows[id]){
    hit=_coNotifyRows[id];
  }
  return hit||null;
}

/* created_at е timestamptz — fmtDate() го реже наслуки и дава безсмислица
   (същата бележка стои и в stock-differences.js). Тук трябват дата И час.
   Ръчен padding, не padStart — останалият код в портала е ES5. */
function coFmtStamp(ts){
  if(!ts)return '—';
  var d=new Date(ts);
  if(isNaN(d.getTime()))return esc(String(ts));
  var p=function(n){return (n<10?'0':'')+n;};
  return p(d.getDate())+'.'+p(d.getMonth()+1)+'.'+d.getFullYear()+' '+p(d.getHours())+':'+p(d.getMinutes());
}

/* val е ГОТОВ html — подателят решава дали минава през esc() или носи
   собствен markup (линк, бадж, бутон). Всяко извикване с потребителски текст
   подава esc(...), иначе note с <script> би влязъл суров.
   white-space:pre-wrap пази редовете на note и co_note — цялата идея е
   текстът да се вижда ЦЯЛ, без отрязване. */
function coDetailRow(label,val){
  return '<div style="display:flex;gap:10px;padding:4px 0;border-bottom:1px solid #f1f5f9;">'+
    '<div style="flex:0 0 134px;font-size:11.5px;color:#94a3b8;">'+esc(label)+'</div>'+
    '<div style="flex:1;min-width:0;font-size:12.5px;color:#1e293b;word-break:break-word;white-space:pre-wrap;">'+val+'</div></div>';
}
function coDetailSection(title,rows){
  if(!rows)return '';
  return '<div style="font-size:12px;font-weight:700;color:#334155;margin:13px 0 3px;">'+esc(title)+'</div>'+rows;
}

function openClientOrderDetail(id){
  var o=coFindOrder(id);
  if(!o){toast('Заявката не е намерена','#dc2626');return;}

  /* Артикулите: ПЪЛНИЯТ списък, не само първият. resolveItems() (shared.js)
     носи и fallback-а към product/color/sap/qty/unit — 22 записа в базата са
     с items NULL (последният от 14.07.2026), тоест не е теоретичен случай. */
  var its=resolveItems(o);
  var hasItems=!!(o.items&&o.items.length);
  var thS='text-align:left;padding:3px 6px;border-bottom:1px solid #e2e8f0;font-size:11px;color:#94a3b8;font-weight:600;';
  var tdS='padding:3px 6px;border-bottom:1px solid #f1f5f9;';
  var itemsHtml='<table style="width:100%;border-collapse:collapse;font-size:12px;">'+
    '<thead><tr><th style="'+thS+'">SAP</th><th style="'+thS+'">Продукт</th>'+
    '<th style="'+thS+'">Цвят</th><th style="'+thS+'text-align:right;">Кол.</th></tr></thead><tbody>'+
    its.map(function(it){
      return '<tr>'+
        '<td style="'+tdS+'font-family:monospace;font-size:11px;">'+esc(it.sap||'')+'</td>'+
        '<td style="'+tdS+'">'+esc(it.product||'')+'</td>'+
        '<td style="'+tdS+'color:#64748b;">'+esc(it.color||'')+'</td>'+
        '<td style="'+tdS+'text-align:right;white-space:nowrap;">'+esc(String(it.qty||1))+' '+esc(it.unit||'бр.')+'</td>'+
      '</tr>';
    }).join('')+'</tbody></table>'+
    (hasItems?'':'<div style="font-size:11px;color:#b45309;margin-top:4px;">Стар запис без списък с артикули — показани са полетата от самата заявка.</div>');

  /* Телефонът е кликаем — на телефон това е единственото, което човек иска
     от този модал. Само цифри и + в href, за да не влезе нищо друго в URL-а. */
  var telRaw=String(o.phone||'').replace(/[^\d+]/g,'');
  var phoneHtml=telRaw
    ? '<a href="tel:'+escAttr(telRaw)+'" style="color:#2563eb;text-decoration:none;font-family:monospace;">'+esc(o.phone||'')+'</a>'
    : '—';

  var btnS='border:1px solid #cbd5e1;background:#f8fafc;color:#334155;border-radius:6px;padding:3px 9px;font-size:11.5px;cursor:pointer;';

  var zayavka=coDetailRow('Номер',esc(o.in_num||''))+
    coDetailRow('Дата / Час',esc(o.date||'')+(o.hour?' · '+esc(o.hour):''))+
    coDetailRow('Бон',esc(o.bon||''))+
    coDetailRow('Обект',esc(o.store_name||''))+
    coDetailRow('Въвел',esc(o.agent||''))+
    coDetailRow('Създадена',coFmtStamp(o.created_at));

  var klient=coDetailRow('Клиент',esc(o.customer_name||''))+
    coDetailRow('Телефон',phoneHtml);

  var logistika=coDetailRow('Поръчан от',esc(o.from_store||''))+
    coDetailRow('Изпълнител',esc(o.fulfiller||''))+
    coDetailRow('Доставка',fmtDate(o.delivery)+(o.delivery_reason?' · причина: '+esc(o.delivery_reason):''))+
    coDetailRow('Платен транспорт',o.paid_transport
      ? 'Да'+(o.transport_id
          ? ' · <button data-tr="'+escAttr(o.transport_id)+'" onclick="closeClientOrderDetail();gotoLinkedTransport(this.dataset.tr)" style="'+btnS+'">🚚 Виж транспорта</button>'
          : '')
      : 'Не');
  if(o.group_id){
    logistika+=coDetailRow('Обща поръчка',
      '<button data-id="'+escAttr(o.id)+'" onclick="closeClientOrderDetail();openCustomerOrders(this.dataset.id)" style="'+btnS+'">👥 Заявките на клиента</button>');
  }

  /* Секцията на ЦО я има САМО ако ЦО наистина е пипал заявката — иначе четири
     празни реда отвличат от това, което има значение. */
  var co='';
  if(o.co_eta||o.co_note||o.co_processed_at||o.co_processed_by){
    co=coDetailRow('Очаквана дата',o.co_eta?fmtDate(o.co_eta):'—')+
      coDetailRow('Коментар от ЦО',esc(o.co_note||''))+
      coDetailRow('Обработена на',coFmtStamp(o.co_processed_at))+
      coDetailRow('Обработена от',esc(o.co_processed_by||''));
  }

  /* В История _status/_days не са сметнати (изчисляват се в loadClientOrders),
     затова тук се смятат на място вместо да се разчита на полето. */
  var st=o._status||calcStatus(o.delivery,o.status);
  var days=calcElapsed(o.created_at,o.date);
  var badge=elapsedBadge(days,o.status,o);
  var notified=o.client_notified_at
    ? esc(o.client_notified_by||'')+(o.client_notified_by?' · ':'')+coFmtStamp(o.client_notified_at)
    : '—';
  var statusHtml=coDetailRow('Статус',statusBadge(st)+lateBadge(o)+ptBadge(o))+
    coDetailRow('Изминало',esc(String(days))+' раб. дни'+(badge?' · '+badge:''))+
    coDetailRow('Клиентът уведомен',notified);

  var html='<div class="bov" id="cod-ov"><div class="bmod" style="width:560px;max-width:95vw;">'+
    '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:2px;">'+
      '<div><div style="font-size:15px;font-weight:600;">📋 Заявка №'+esc(o.in_num||'—')+'</div>'+
      '<div style="font-size:12px;color:#64748b;margin-top:2px;">'+esc(o.store_name||'')+' · '+esc(o.customer_name||'')+'</div></div>'+
      '<button onclick="closeClientOrderDetail()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>'+
    coDetailSection('Заявка',zayavka)+
    coDetailSection('Клиент',klient)+
    '<div style="font-size:12px;font-weight:700;color:#334155;margin:13px 0 3px;">Артикули ('+its.length+')</div>'+itemsHtml+
    coDetailSection('Логистика',logistika)+
    coDetailSection('От Централен офис',co)+
    coDetailSection('Забележка',o.note?coDetailRow('Текст',esc(o.note)):'')+
    coDetailSection('Статус',statusHtml)+
    '<div style="display:flex;justify-content:flex-end;margin-top:16px;">'+
      '<button onclick="closeClientOrderDetail()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Затвори</button>'+
    '</div></div></div>';

  var ex=document.getElementById('cod-ov');if(ex)ex.remove();
  document.body.insertAdjacentHTML('beforeend',html);
  document.getElementById('cod-ov').classList.add('open');
  /* Escape затваря. Слушателят се маха в closeClientOrderDetail() — иначе при
     всяко отваряне се трупа по един и Escape започва да затваря модали,
     които вече не съществуват. */
  if(coDetailEscHandler)document.removeEventListener('keydown',coDetailEscHandler);
  coDetailEscHandler=function(e){if(e.key==='Escape')closeClientOrderDetail();};
  document.addEventListener('keydown',coDetailEscHandler);
}

function closeClientOrderDetail(){
  var el=document.getElementById('cod-ov');if(el)el.remove();
  if(coDetailEscHandler){
    document.removeEventListener('keydown',coDetailEscHandler);
    coDetailEscHandler=null;
  }
}

/* ── Отметка в модала за НОВА клиентска заявка ── */
function toggleClientPT(){
  var cb=document.getElementById('c-paid-transport');
  var wrap=document.getElementById('c-pt-wrap');
  if(wrap)wrap.style.display=(cb&&cb.checked)?'':'none';
}

/* ═══ SAP НАПОМНЯНЕ ═══
   Текстът НЕ се дублира — чете се от Наръчника (handbook.js: HB_SAP/HB_PROC),
   за да има едно място за поддръжка. От 19.11.2026 записът е ЕДИН —
   'proc-kl-poruchki' (процесът с 955/956); 'kl-poruchki' („MIGO 951/952“) е
   махнат от Наръчника (Миглена 19.11 — дублираше се и описваше стария процес). */
function sapClientEntries(){
  var out=[];
  try{
    var pool=(typeof HB_SAP!=='undefined'?HB_SAP:[]).concat(typeof HB_PROC!=='undefined'?HB_PROC:[]);
    ['proc-kl-poruchki'].forEach(function(id){
      var it=pool.filter(function(x){return x.id===id;})[0];
      if(it)out.push(it);
    });
  }catch(e){console.warn('sapClientEntries:',e);}
  return out;
}
function sapEntryHtml(it){
  var steps=(it.steps||[]).map(function(s,i){
    return '<div style="display:flex;gap:8px;padding:4px 0;">'+
      '<div style="flex:0 0 18px;height:18px;border-radius:50%;background:#1e293b;color:#fff;font-size:10px;font-weight:700;display:flex;align-items:center;justify-content:center;">'+(i+1)+'</div>'+
      '<div style="font-size:12px;line-height:1.45;"><b>'+esc(s.t||'')+'</b><br><span style="color:#475569;">'+(s.d||'')+'</span></div></div>';
  }).join('');
  return '<div style="border:1px solid #e2e8f0;border-radius:8px;padding:10px 12px;margin-bottom:8px;">'+
    '<div style="font-size:12.5px;font-weight:700;margin-bottom:2px;">'+esc(it.code||'')+' — '+esc(it.name||'')+'</div>'+
    (it.desc?'<div style="font-size:11.5px;color:#64748b;margin-bottom:6px;">'+esc(it.desc)+'</div>':'')+
    steps+
    (it.warn?'<div style="margin-top:7px;font-size:11.5px;color:#991b1b;background:#fee2e2;border-radius:6px;padding:6px 9px;">⚠ '+esc(it.warn)+'</div>':'')+
  '</div>';
}
function showSapReminder(inNum){
  var entries=sapClientEntries();
  var body=entries.length
    ? entries.map(sapEntryHtml).join('')
    : '<div style="font-size:12.5px;color:#475569;">Виж <b>Наръчник → Клиентски</b>: MIGO 951 (заприхождаване) → ZSTOCK / ZSTR тип 1 → MIGO 952 при доставка → проверка в MB51.</div>';
  var html='<div class="bov" id="sap-ov"><div class="bmod" style="width:560px;max-width:95vw;">'+
    '<div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:8px;">'+
      '<div><div style="font-size:15.5px;font-weight:700;color:#92400e;">⚠️ Не забравяй заявката и в SAP!</div>'+
      '<div style="font-size:12px;color:#64748b;margin-top:2px;">След всяка клиентска заявка се пуска и заявка през SAP.'+(inNum?' (Заявка №'+esc(inNum)+')':'')+'</div></div>'+
      '<button onclick="closeSapReminder()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>'+
    body+
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;">'+
      '<button onclick="closeSapReminder();openHandbookClientOrders();" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 14px;font-size:13px;cursor:pointer;">📖 Отвори в Наръчника</button>'+
      '<button onclick="closeSapReminder()" style="border:none;background:#16a34a;color:#fff;border-radius:8px;padding:7px 18px;font-size:13px;font-weight:600;cursor:pointer;">Разбрах</button>'+
    '</div></div></div>';
  var ex=document.getElementById('sap-ov');if(ex)ex.remove();
  document.body.insertAdjacentHTML('beforeend',html);
  document.getElementById('sap-ov').classList.add('open');
}
function closeSapReminder(){var el=document.getElementById('sap-ov');if(el)el.remove();}
function openHandbookClientOrders(){
  if(typeof hbState!=='undefined'){
    hbState.search='';hbState.type='all';hbState.cat='Клиентски';
    hbState.openCards={'proc-kl-poruchki':true};
  }
  showModule('handbook');
}

/* Постоянен банер в таба (сгъваем; по подразбиране СГЪНАТ — заглавието с
   напомнянето за SAP остава видимо). Състоянието се помни в localStorage
   ('1' = отворен, '0' = сгънат); липсва или четенето гърми → сгънат. */
var CO_SAP_BANNER_KEY='temax_co_sap_banner_open';
function coReadSapBannerOpen(){
  try{return localStorage.getItem(CO_SAP_BANNER_KEY)==='1';}catch(e){return false;}
}
var coSapBannerOpen=coReadSapBannerOpen();
function toggleCoSapBanner(){
  coSapBannerOpen=!coSapBannerOpen;
  try{localStorage.setItem(CO_SAP_BANNER_KEY,coSapBannerOpen?'1':'0');}catch(e){}
  renderCoSapBanner();
}
function renderCoSapBanner(){
  var el=document.getElementById('co-sap-banner');if(!el)return;
  var entries=sapClientEntries();
  el.innerHTML='<div style="border:1px solid #fde68a;background:#fffbeb;border-radius:10px;padding:10px 13px;margin-bottom:12px;">'+
    '<div onclick="toggleCoSapBanner()" style="display:flex;align-items:center;gap:8px;cursor:pointer;">'+
      '<span style="font-size:15px;">⚠️</span>'+
      '<div style="flex:1;font-size:13px;font-weight:600;color:#92400e;">След всяка клиентска поръчка се пуска заявка в SAP</div>'+
      '<span style="font-size:12px;color:#a16207;">'+(coSapBannerOpen?'▲ скрий':'▼ покажи')+'</span>'+
    '</div>'+
    (coSapBannerOpen?'<div style="margin-top:10px;">'+
      (entries.length?entries.map(sapEntryHtml).join(''):'<div style="font-size:12.5px;color:#475569;">Виж Наръчник → Клиентски.</div>')+
      '<button onclick="openHandbookClientOrders()" style="border:1px solid #e2e8f0;background:#fff;border-radius:7px;padding:5px 12px;font-size:12px;cursor:pointer;">📖 Отвори в Наръчника</button>'+
    '</div>':'')+
  '</div>';
}

/* Колоната „Артикул" в компактния ред на Клиентски: ЕДНА клетка (coItemCells дава три и
   се ползва от Транспорт — не се пипа). До 3 артикула, всеки на ред „име — бройка мярка" и
   под него „SAP …" (сиво); режат се с … и носят title с пълното име; над 3 — „+N още". */
function coItemCellCompact(o){
  var c=itemsForCell(o,3);
  /* Името се реже с …, а бройката стои в края и се вижда винаги (flex). */
  var L1='display:flex;line-height:18px;';
  var L2='overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:14px;font-size:11px;color:#94a3b8;font-family:monospace;';
  var h='<td class="co-items">';
  c.list.forEach(function(it,i){
    var qty=esc(String(it.qty||1))+(it.unit?' '+esc(it.unit):'');
    var full=(it.product||'')+(it.color?' ('+it.color+')':'');
    h+='<div class="co-it"'+(i?' style="margin-top:3px;"':'')+'>'+
      '<div style="'+L1+'" title="'+escAttr(full)+'"><span style="flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">'+esc(it.product||'—')+'</span>'+
        '<span style="flex:none;white-space:nowrap;padding-left:4px;"> — '+qty+'</span></div>'+
      '<div style="'+L2+'" title="'+escAttr(it.sap||'')+'">SAP '+esc(it.sap||'—')+'</div></div>';
  });
  if(c.more)h+='<div class="co-it-more" style="margin-top:3px;font-size:11px;font-weight:600;color:#2563eb;">+'+c.more+' още</div>';
  return h+'</td>';
}

/* Падащо меню "Изпълнява" — за да може ЦО (и складовете) да види само своите заявки.

   В базата един и същ обект е изписан по няколко начина ("Троян" / "ТРОЯН",
   "Централен офис" / "ЦЕНТРАЛЕН ОФИС"). Ако ги сложим като отделни опции, филтърът
   ще крие част от заявките, без потребителят да разбере — затова групираме по
   нормализирано име, а показваме най-четливото изписване. */
function coNormName(n){ return String(n||'').trim().toLowerCase(); }
function coBuildFulfillerOptions(){
  var sel=document.getElementById('co-fulfiller-filter'); if(!sel) return;
  var cur=sel.value;
  var groups={};
  clientOrders.forEach(function(o){
    if(!o.fulfiller) return;
    var k=coNormName(o.fulfiller); if(!k) return;
    var label=String(o.fulfiller).trim();
    if(!groups[k]){ groups[k]={label:label,n:0}; }
    groups[k].n++;
    /* Предпочитаме варианта, който НЕ е изцяло с главни букви */
    var curAllCaps=groups[k].label===groups[k].label.toUpperCase();
    var newAllCaps=label===label.toUpperCase();
    if(curAllCaps&&!newAllCaps) groups[k].label=label;
  });
  var keys=Object.keys(groups).sort(function(a,b){
    if(isCentralOffice(a)&&!isCentralOffice(b))return -1;
    if(isCentralOffice(b)&&!isCentralOffice(a))return 1;
    return groups[a].label.localeCompare(groups[b].label,'bg');
  });
  sel.innerHTML='<option value="">Изпълнява: всички</option>'+keys.map(function(k){
    return '<option value="'+esc(k)+'"'+(k===cur?' selected':'')+'>'+esc(groups[k].label)+' ('+groups[k].n+')</option>';
  }).join('');
  if(keys.indexOf(cur)>=0)sel.value=cur;
}
/* Магазин-заявител (store_name) — същата логика като изпълнителя: групира
   нормализирано, брой в етикета, пази текущия избор. Показва се винаги,
   и при един-единствен магазин. */
function coBuildStoreOptions(){
  var sel=document.getElementById('co-store-filter'); if(!sel) return;
  var cur=sel.value;
  var groups={};
  clientOrders.forEach(function(o){
    var k=coNormName(o.store_name); if(!k) return;
    var label=String(o.store_name).trim();
    if(!groups[k]){ groups[k]={label:label,n:0}; }
    groups[k].n++;
    var curAllCaps=groups[k].label===groups[k].label.toUpperCase();
    var newAllCaps=label===label.toUpperCase();
    if(curAllCaps&&!newAllCaps) groups[k].label=label;
  });
  var keys=Object.keys(groups).sort(function(a,b){
    return groups[a].label.localeCompare(groups[b].label,'bg');
  });
  sel.innerHTML='<option value="">Магазин: всички</option>'+keys.map(function(k){
    return '<option value="'+esc(k)+'"'+(k===cur?' selected':'')+'>'+esc(groups[k].label)+' ('+groups[k].n+')</option>';
  }).join('');
  if(keys.indexOf(cur)>=0)sel.value=cur;
}

/* Падащо меню "моя роля" — разделя двата потока, които иначе се смесват в
   един списък: заявки, по които АЗ съм изпълнителят и трябва да изпратя
   стока навън, срещу заявки, които аз съм пуснал и чакам чужд обект да ми
   ги изпрати.

   Сравнението минава през coNormName() по същата причина като при
   "Изпълнява": в базата един и същ обект стои и като "Троян", и като
   "ТРОЯН". Със строго === филтърът би скрил част от заявките, без
   потребителят да разбере — тоест точно бъгът, който филтърът уж решава.

   Потребител с няколко обекта (регионален, склад) вижда всичките си обекти
   като "мои" — заявка между два МОИ обекта не е нито изходяща, нито
   входяща, защото и двете страни съм аз. */
function coMyStoreSet(){
  var stores=assignedStores()||[currentUser&&currentUser.store_name];
  var set={};
  (stores||[]).forEach(function(s){ var k=coNormName(s); if(k)set[k]=true; });
  return set;
}
/* За изпращане: аз съм изпълнителят, заявителят е ДРУГ обект и заявката още
   не е тръгнала (изпратената вече чака заявителя, не мен). */
function coIsOutgoing(o,mine){
  return mine[coNormName(o.fulfiller)]===true
    && mine[coNormName(o.store_name)]!==true
    && ['pending','postponed','processed'].indexOf(o.status||'pending')>=0;
}
/* За получаване: аз съм заявителят, изпълнява ДРУГ обект и заявката още е жива. */
function coIsIncoming(o,mine){
  return mine[coNormName(o.store_name)]===true
    && !!o.fulfiller && mine[coNormName(o.fulfiller)]!==true
    && o._status!=='done' && o._status!=='refused'
    && o.status!=='done' && o.status!=='refused';
}
function coBuildRoleOptions(){
  var sel=document.getElementById('co-role-filter'); if(!sel) return;
  var cur=sel.value;
  var mine=coMyStoreSet();
  var nOut=0,nIn=0;
  clientOrders.forEach(function(o){
    if(coIsOutgoing(o,mine))nOut++;
    if(coIsIncoming(o,mine))nIn++;
  });
  /* Опциите стоят и при брой 0. Скриването им би изглеждало като счупен
     филтър точно когато няма какво да се покаже. */
  sel.innerHTML='<option value="">Всички заявки</option>'+
    '<option value="out"'+(cur==='out'?' selected':'')+'>За изпращане ('+nOut+')</option>'+
    '<option value="in"'+(cur==='in'?' selected':'')+'>За получаване ('+nIn+')</option>';
  if(cur==='out'||cur==='in')sel.value=cur;
}

/* ═══ „ЗАЯВКИ, КОИТО АЗ ТРЯБВА ДА ИЗПЪЛНЯ" — ЕДИН предикат ═══
   Ползват го и _isFulfiller (банерът при вход, ≥7 и 5–7 дни), и звънецът за
   нови заявки, и баджът на таба. Преди беше изписан само в loadClientOrders()
   като !isGlobal() && fulfiller===store_name, тоест за глобалните профили
   НИКОГА не беше истина — а точно глобални са двата склада (роля logistics)
   и ЦО администраторите и счетоводството. Две дефиниции на едно понятие се
   разминават при първата промяна, затова е една.

   Изпълнителят се разпознава така, в този ред:
   · Централен офис — isCentralOfficeUser() И роля supply: fulfiller =
     'Централен офис'. Снабдяването обработва заявките към ЦО; обектът ЦО има
     ~61 души в пет роли (admin, accounting, marketing, user, supply), и
     останалите ~46 не изпълняват нищо. Същият обхват като push-а в
     pushNewClientOrder() — звънецът и известието стигат до едни и същи хора.
     Следствие и за банера при вход (≥7 и 5–7 дни): под старото правило
     marketing и user в ЦО (не-глобални) също го получаваха — вече не.
   · логистичен склад — isLogisticsWarehouseUser(): fulfiller = собственият
     склад. Нужен е отделен клон, защото складовете са с assigned_stores='{}'
     и assignedStores() за тях връща null (глобален профил).
   · магазин — fulfiller ∈ assignedStores().
   · всеки друг глобален профил не изпълнява нищо.
   Сравнението е ТОЧНО (===), както във filter-а на loadClientOrders() и в
   заявката на checkNewOrders() — иначе баджът и звънецът биха броили различно.
   В базата има стари ръчно въведени варианти („Лог.Добрич", „ТЪРГОВИЩЕ"…),
   които не съвпадат; новите заявки идват от <select> и са чисти. */
function coMyFulfillerNames(){
  if(!currentUser)return [];
  /* ЦО: supply БЕЗ Отдел внос (users.co_fulfiller=false, 02.12.2026); NULL =
     изпълнител. Докато rolesLoadRegional() чете колоната — никой. */
  if(isCentralOfficeUser())return (currentUser.role==='supply'&&currentUser.co_fulfiller_pending!==true&&currentUser.co_fulfiller!==false)?[CENTRAL_OFFICE]:[];
  if(typeof isLogisticsWarehouseUser==='function'&&isLogisticsWarehouseUser())return [currentUser.store_name];
  if(!isGlobal()){var s=assignedStores();return s?s.slice():[];}
  return [];
}
/* Вика се от rolesLoadRegional(), щом co_fulfiller е прочетен: заявките,
   заредени преди това, са с _isFulfiller=false — преизчисляват се, после
   баджът и банерът. Само за supply в ЦО; другите не зависят от колоната. */
function coFulfillerKnown(){
  if(!currentUser||currentUser.role!=='supply'||!isCentralOfficeUser())return;
  var mine=coMyFulfillerNames();
  (clientOrders||[]).forEach(function(o){o._isFulfiller=coIsMineToFulfill(o,mine);});
  if((clientOrders||[]).length){try{renderClientOrders();}catch(e){}}
  if(typeof updateBadges==='function')updateBadges();
  /* картите при вход — ако данните вече са дошли, а са чакали отговора */
  if(typeof notifLoginBannerIfReady==='function')notifLoginBannerIfReady();
}
/* Своите заявки не са „нови за мен": обект, който е и поръчващ, и изпълнител,
   сам е натиснал бутона. names може да се подаде отвън, за да не се смята
   наново за всеки ред в цикъл. */
function coIsMineToFulfill(o,names){
  names=names||coMyFulfillerNames();
  if(!o||!names.length)return false;
  return names.indexOf(o.fulfiller)>=0&&names.indexOf(o.store_name)<0;
}

/* ═══ БАДЖЪТ НА ТАБА И БАНЕРЪТ НАД ТАБЛИЦАТА — ЕДИН предикат (09.11.2026) ═══
   Броят се просрочените, днешните и чакащите (pending), на които съм
   изпълнител. ИЛИ, не сбор — заявка, която е и просрочена, и за мен, е веднъж.
   Ползват го updateBadges() (notifications.js) и coWaitBannerHtml() отдолу —
   да не се разминат. */
function coBadgeMatch(o){
  return !!o&&(o._status==='overdue'||o._status==='today'||(o.status==='pending'&&!!o._isFulfiller));
}
/* Етикетът на бутона „📤 Изпратена" — ЕДНО място: бутонът на реда и банерът. */
var CO_SENT_BTN_LABEL='📤 '+statusLabel('sent');
/* Банерът е САМО за обекта (по модела на Стока на път, Товарни листи и
   Трансфери). Глобалните профили — admin, accounting и логистичните складове
   (роля logistics) — НЕ го виждат: заявките им се зареждат за всички обекти
   и просрочените в баджа им са на цялата верига, тоест „чакат вас" би
   излъгало. ЦО-снабдяване (роля supply) НЕ е глобален профил и го вижда:
   _isFulfiller за него е истина за заявките към ЦО. */
function coShowsWaitBanner(){
  return !!currentUser&&!isGlobal();
}
/* Денят на подаване — същата начална точка като „Изминало" (calcElapsed):
   по-ранната от created_at и date, местно време. null при липса. */
function coSubmittedDay(o){
  var best=null;
  [o&&o.created_at,o&&o.date].forEach(function(v){
    if(!v)return;
    var d=new Date(v);if(isNaN(d.getTime()))return;
    d.setHours(0,0,0,0);
    if(!best||d<best)best=d;
  });
  return best;
}
function coWaitBannerHtml(){
  if(!coShowsWaitBanner()||typeof clientOrders==='undefined'||!clientOrders)return '';
  var all=clientOrders.filter(coBadgeMatch);
  if(!all.length)return '';
  /* Разбивката е по ИЗКЛЮЧВАНЕ, за да е сборът точно броят на баджа:
     първо „за мен" (pending + изпълнител — вкл. просрочените сред тях), после
     „Още" — просрочените и днешните, които НЕ са вече в първата част. */
  var mine=all.filter(function(o){return o.status==='pending'&&!!o._isFulfiller;});
  var rest=all.filter(function(o){return mine.indexOf(o)<0;});
  var late=rest.filter(function(o){return o._status==='overdue';}).length;
  var tod=rest.length-late;
  var p=function(x){return (x<10?'0':'')+x;};
  var parts=[];
  if(mine.length){
    var old=null;
    mine.forEach(function(o){var d=coSubmittedDay(o);if(d&&(!old||d<old))old=d;});
    var ds=old?p(old.getDate())+'.'+p(old.getMonth()+1):'';
    var n=mine.length;
    parts.push('📋 <b>'+n+'</b> '+(n===1
      ?'заявка от друг обект чака вие да я изпълните'+(ds?' (от '+ds+')':'')
      :'заявки от други обекти чакат вие да ги изпълните'+(ds?' (най-старата от '+ds+')':''))+
      '. Когато изпратите стоката, сменете статуса на '+esc(CO_SENT_BTN_LABEL)+'.');
  }
  if(rest.length){
    var cnt=function(k,one,many){return '<b>'+k+'</b> '+(k===1?one:many);};
    var s=[];
    if(late)s.push(cnt(late,'заявка е с изтекла дата на доставка','заявки са с изтекла дата на доставка'));
    if(tod)s.push(late?'<b>'+tod+'</b> — с доставка днес':cnt(tod,'заявка е с доставка днес','заявки са с доставка днес'));
    parts.push('⏰ '+(mine.length?'Още ':'')+s.join(', ')+'.');
  }
  return '<div id="co-wait-note" style="background:#fef3c7;border:1px solid #f59e0b;border-radius:8px;padding:9px 14px;margin-bottom:12px;font-size:12.5px;color:#92400e;line-height:1.5;">'+
    parts.map(function(x){return '<div>'+x+'</div>';}).join('')+'</div>';
}
/* Слага / обновява / маха банера най-горе в таба (преди „⚠️ … SAP").
   Вика се от updateBadges() — банерът и баджът се преизчисляват заедно. */
function coRenderWaitBanner(){
  var anchor=document.getElementById('co-sap-banner');if(!anchor)return;
  var html=coWaitBannerHtml();
  var box=document.getElementById('co-wait-box');
  if(!box){
    box=document.createElement('div');box.id='co-wait-box';
    anchor.parentNode.insertBefore(box,anchor);
  }
  box.innerHTML=html;
}

function loadClientOrders(){
  var coBody=document.getElementById('co-body');
  if(coBody)enableDragScroll(coBody.closest('.tbl-wrap'));
  loadOrderRestrictions();
  renderCoSapBanner();
  /* id като tiebreaker: sbGetAll чете на страници по offset, а без
     детерминиран ред страниците се припокриват и губят редове. */
  var q='order=created_at.desc,id.desc';
  var stores=assignedStores();
  if(!stores){
    /* admin без ограничение - вижда всичко */
  } else if(stores.length===1){
    var s=encodeURIComponent(stores[0]);
    q+='&or=(store_name.eq.'+s+',fulfiller.eq.'+s+')';
  } else {
    var orParts=stores.map(function(st){var s=encodeURIComponent(st);return 'store_name.eq.'+s+',fulfiller.eq.'+s;}).join(',');
    q+='&or=('+orParts+')';
  }
  /* sbGetAll: глобалният профил вижда всички 3060 реда (26.10.2026), а
     PostgREST реже на 1000 тихо — отворени заявки отпреди 20.09 не излизаха
     нито в таба, нито в банера при вход. При .partial — червен ред и тоаст,
     таблицата показва прочетеното. */
  sbGetAll('client_orders',q).then(function(data){
    clientOrders=Array.isArray(data)?data:[];
    coShowPartial(!!(data&&data.partial));
    var mine=coMyFulfillerNames();
    clientOrders.forEach(function(o){
      o._status=calcStatus(o.delivery,o.status);
      o._days=calcElapsed(o.created_at,o.date);
      /* Изпълнител съм ли — през ЕДИНИЯ предикат (виж coMyFulfillerNames) */
      o._isFulfiller=coIsMineToFulfill(o,mine);
    });
    coBuildMonthOptions();
    coBuildFulfillerOptions();
    coBuildStoreOptions();
    coBuildRoleOptions();
    renderClientOrders();renderMetrics();updateBadges();
  }).catch(function(e){console.warn('client_orders:',e);});
}

/* Червеният ред над таблицата при непълно четене (виж loadClientOrders).
   Стои, докато следващото зареждане не мине цяло. */
function coShowPartial(partial){
  var body=document.getElementById('co-body');
  var wrap=body&&body.closest('.tbl-wrap');if(!wrap)return;
  var el=document.getElementById('co-partial');
  if(!el){
    el=document.createElement('div');el.id='co-partial';
    el.style.cssText='color:#dc2626;font-weight:600;font-size:13px;margin-bottom:10px;';
    wrap.parentNode.insertBefore(el,wrap);
  }
  el.style.display=partial?'':'none';
  el.textContent=partial?'⚠️ Непълни данни — клиентски заявки: прочетени '+clientOrders.length+' реда, четенето прекъсна. Списъкът и броячите не са пълни.':'';
  if(partial)toast('Клиентски заявки: заредени са само '+clientOrders.length+' — непълни данни','#dc2626');
}

/* Чипът на лентата „Покажи:" като предикат. 'active' = всичко, което още не е
   приключило (нито изпълнена, нито отказана — по status И по _status). */
function coChipMatch(f,o){
  if(f==='all')return true;
  if(f==='active')return o._status!=='done'&&o._status!=='refused'&&o.status!=='done'&&o.status!=='refused';
  /* "Просрочени" е признак, не статус — заявка в sent/arrived/processed
     никога не получава _status==='overdue'. Виж isLate() в shared.js. */
  if(f==='overdue')return isLate(o);
  return o._status===f||o.status===f;
}
function renderClientOrders(){
  var search=((document.getElementById('co-search')||{}).value||'').trim().toLowerCase();
  var month=(document.getElementById('co-month')||{}).value||'';
  var list=clientOrders.slice();
  if (month) list=list.filter(function(o){ return o.date && o.date.slice(0,7)===month; });
  var role=(document.getElementById('co-role-filter')||{}).value||'';
  if (role){
    var mine=coMyStoreSet();
    list=list.filter(function(o){ return role==='out'?coIsOutgoing(o,mine):coIsIncoming(o,mine); });
  }
  var fulf=(document.getElementById('co-fulfiller-filter')||{}).value||'';
  /* Сравнява се нормализирано, за да не изпадат старите записи с главни букви */
  if (fulf) list=list.filter(function(o){ return coNormName(o.fulfiller)===fulf; });
  var st=(document.getElementById('co-store-filter')||{}).value||'';
  if (st) list=list.filter(function(o){ return coNormName(o.store_name)===st; });
  if (search) {
    list=list.filter(function(o){
      if((o.customer_name||'').toLowerCase().indexOf(search)>=0)return true;
      if((o.phone||'').indexOf(search)>=0)return true;
      if((o.bon||'').toLowerCase().indexOf(search)>=0)return true;
      /* Номерът на заявката вече е уникален по обект — търси се и по него */
      if((o.in_num||'').toLowerCase().indexOf(search)>=0)return true;
      /* Проверяваме ВСИЧКИ артикули на заявката (не само първия) — resolveItems()
         връща o.items ако има, иначе fallback към старите единични полета */
      var items=resolveItems(o);
      for(var i=0;i<items.length;i++){
        if((items[i].sap||'').toLowerCase().indexOf(search)>=0)return true;
        if((items[i].product||'').toLowerCase().indexOf(search)>=0)return true;
      }
      return false;
    });
  }
  /* Бройките до чиповете: колко заявки биха се показали с този чип при
     текущите търсене/месец/магазин/изпълнява/роля (всички филтри без чипа). */
  document.querySelectorAll('#co-filters .filter-btn[data-co-f]').forEach(function(b){
    var n=b.querySelector('.chips-n');if(!n)return;
    var f=b.getAttribute('data-co-f');
    n.textContent=list.filter(function(o){return coChipMatch(f,o);}).length;
  });
  list=list.filter(function(o){return coChipMatch(orderFilter,o);});
  var body=document.getElementById('co-body');if(!body)return;
  if(!list.length){body.innerHTML='<tr><td colspan="6" style="text-align:center;padding:30px;color:#94a3b8;">Няма клиентски заявки.</td></tr>';return;}
  var isAdmin=currentUser&&['admin','accounting'].indexOf(currentUser.role)>=0;
  body.innerHTML=list.map(function(o){
    var urgent=o._status==='overdue'||o._status==='today';
    var bdrColor={overdue:'#dc2626',today:'#2563eb',tomorrow:'#d97706'}[o._status]||'transparent';
    /* Подсветеният ред (дошъл от бадж 📋 в Транспорт) не мига — анимацията
       бие инлайн фона и жълтото иначе не се вижда. Мигането се връща при
       следващия рендер, когато подсветката вече е изчистена. */
    var isHl=!!(window._coHighlightId&&String(window._coHighlightId)===String(o.id));
    var rowStyle='border-left:3px solid '+bdrColor+';'+(urgent&&!isHl?'animation:rowPulseOpaque 2s infinite;':'');
    /* „От → Изпълнява": магазинът се вижда веднъж, не три пъти. */
    var storeCell=o.fulfiller&&o.fulfiller!==o.store_name
      ?esc(o.store_name||'')+' → <b style="color:#2563eb;">'+esc(o.fulfiller)+'</b>'
      :esc(o.store_name||'');
    /* Изминалото време само от 5 дни нагоре и НЕ докато заявката чака доставчика — тогава срокът на ЦО
       вече се вижда от coEtaCell("🏭 очаквана …"). Цветните степени 5/7/10 и миганeто са в elapsedBadge(). */
    var elapsedHtml=(o._days>=5&&!(typeof coWaitingSupplier==='function'&&coWaitingSupplier(o)))?elapsedBadge(o._days,o.status,o):'';
    var myStore=currentUser&&currentUser.store_name;
    var rawStatus=o.status||'pending';
    var done=o._status==='done'||o._status==='refused'||o.status==='done'||o.status==='refused';
    /* Логистичен склад (глобална роля) е изпълнител на заявка към себе си —
       не заявител: праща/отказва, не потвърждава пристигане. */
    var isWhFulfiller=!isAdmin&&!!o.fulfiller&&o.fulfiller===myStore&&o.store_name!==myStore&&typeof isLogisticsWarehouseUser==='function'&&isLogisticsWarehouseUser();
    var isRequester=!isWhFulfiller&&(isAdmin||!o.fulfiller||o.store_name===myStore||isGlobal());
    var isFulfiller=o.fulfiller&&o.fulfiller===myStore&&!isRequester;
    /* Централен офис обработва заявките към доставчици. Бутонът се показва на
       всеки от ЦО (supply, accounting, admin...) и само за заявки, насочени към ЦО —
       независимо дали този човек иначе се води "заявител" или "изпълнител". */
    var isCoJob=isCentralOffice(o.fulfiller)&&isCentralOfficeUser();
    var btns='<div style="display:flex;gap:4px;flex-wrap:wrap;">';
    if(!done){
      if(isCoJob&&['pending','postponed'].indexOf(rawStatus)>=0){
        btns+='<button data-id="'+o.id+'" onclick="openCoProcessedModal(this.dataset.id)" title="ЦО е обработил заявката и я е пуснал към доставчик" style="border:1px solid #047857;background:#ecfdf5;color:#047857;border-radius:5px;padding:3px 8px;font-size:11px;font-weight:600;cursor:pointer;">✅ Обработена от ЦО</button>';
        /* Коментар към обекта БЕЗ смяна на статуса и без дата — при „Изчаква" и „Отложена" (12.11.2026) */
        btns+='<button data-id="'+o.id+'" onclick="openCoCommentModal(this.dataset.id)" title="Коментар към обекта, без смяна на статуса" style="border:1px solid #94a3b8;background:#f8fafc;color:#475569;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">💬 Коментар</button>';
      } else if(isCoJob&&rawStatus==='processed'){
        btns+='<button data-id="'+o.id+'" onclick="openCoProcessedModal(this.dataset.id)" title="Промени очакваната дата или коментара" style="border:1px solid #94a3b8;background:#f8fafc;color:#475569;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">✏️ Дата от ЦО</button>';
      }
      /* Изпълнителят маркира "Изпратена", когато физически изпрати стоката
         към заявителя. След това вече чака заявителя — няма повече действия. */
      if(isFulfiller||isCoJob){
        if(['pending','postponed','processed'].indexOf(rawStatus)>=0){
          btns+='<button data-id="'+o.id+'" onclick="setClientStatus(this.dataset.id,&apos;sent&apos;)" style="border:1px solid #5b21b6;background:#ede9fe;color:#5b21b6;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">'+CO_SENT_BTN_LABEL+'</button>';
          btns+='<button data-id="'+o.id+'" onclick="setClientStatus(this.dataset.id,&apos;refused&apos;)" style="border:1px solid #dc2626;background:#fff1f2;color:#dc2626;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">✕ Откаже</button>';
        } else if(isFulfiller){
          btns+='<span style="font-size:10px;color:#94a3b8;white-space:nowrap;">⏳ чака '+esc(o.store_name||'заявителя')+'</span>';
        }
      }
      /* Заявителят маркира "Пристигнала в магазина" при физическо пристигане,
         после отделно "Изпълнена" след предаване на клиента. "Статус" остава
         достъпен за ръчна корекция/отлагане на всеки етап. */
      if(isRequester){
        if(rawStatus==='sent'){
          btns+='<button data-id="'+o.id+'" onclick="setClientStatus(this.dataset.id,&apos;arrived&apos;)" style="border:1px solid #0369a1;background:#e0f2fe;color:#0369a1;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">📦 Пристигнала</button>';
        } else if(rawStatus==='arrived'){
          /* Магазинът отбелязва, че е звъннал на клиента — другата смяна вижда
             кой и кога, за да не звъни втори път. */
          btns+=o.client_notified_at?coNotifiedBadge(o)
            :'<button data-id="'+o.id+'" onclick="markClientNotified(this.dataset.id)" title="Отбележи, че клиентът е уведомен за пристигналата стока" style="border:1px solid #0369a1;background:#e0f2fe;color:#0369a1;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">📞 Уведомен</button>';
          btns+='<button data-id="'+o.id+'" onclick="setClientStatus(this.dataset.id,&apos;done&apos;)" style="border:1px solid #16a34a;background:#f0fdf4;color:#16a34a;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">✅ Изпълнена</button>';
        }
        btns+='<button data-id="'+o.id+'" onclick="openStatus(this.dataset.id,&apos;client_orders&apos;)" style="border:1px solid #e2e8f0;background:#fff;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">Статус</button>';
      }
      if(isWhFulfiller){
        btns+='<button data-id="'+o.id+'" onclick="openStatus(this.dataset.id,&apos;client_orders&apos;)" style="border:1px solid #e2e8f0;background:#fff;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">Статус</button>';
      }
    } else {
      /* Баджът остава и след предаване — за история; бутон вече няма. */
      if(isRequester&&o.client_notified_at)btns+=coNotifiedBadge(o);
      if(isRequester){
        btns+='<button data-id="'+o.id+'" onclick="revertStatus(this.dataset.id,&apos;client_orders&apos;)" style="border:1px solid #e2e8f0;background:#fff;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">↩ Върни</button>';
      }
    }
    if(done&&canCorrectRecord(o,'client_orders')){
      btns+='<button data-id="'+o.id+'" onclick="openCorrection(this.dataset.id,&apos;client_orders&apos;)" style="border:1px solid #d97706;background:#fffbeb;color:#d97706;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">✏️ Корекция</button>';
    }
    /* ПЛАТЕН ТРАНСПОРТ — бутонът стои винаги (не се крие според данните):
       без транспорт → създай; с транспорт → отвори свързания ред в таб Транспорт;
       отметнат, но без transport_id → червено предупреждение (POST-ът се е провалил). */
    var ptBroken=o.paid_transport&&!o.transport_id;
    if(o.transport_id){
      btns+='<button data-id="'+esc(o.transport_id)+'" onclick="gotoLinkedTransport(this.dataset.id)" title="Отвори свързаната транспортна заявка" style="border:1px solid #16a34a;background:#f0fdf4;color:#15803d;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">🚚 Транспорт →</button>';
    } else if(ptBroken){
      btns+='<button data-id="'+o.id+'" onclick="openPaidTransportModal(this.dataset.id)" title="Отметнат е платен транспорт, но заявка НЯМА" style="border:1px solid #dc2626;background:#fee2e2;color:#991b1b;border-radius:5px;padding:3px 8px;font-size:11px;font-weight:600;cursor:pointer;">⚠️ Липсва транспорт</button>';
    } else if(!done){
      btns+='<button data-id="'+o.id+'" onclick="openPaidTransportModal(this.dataset.id)" title="Създай транспортна заявка към тази клиентска заявка" style="border:1px solid #94a3b8;background:#f8fafc;color:#475569;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">🚚 Платен транспорт</button>';
    }
    btns+='<button data-id="'+o.id+'" onclick="loadPrint(this.dataset.id)" style="border:1px solid #2563eb;background:#eff6ff;color:#2563eb;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">🖨 Бланка</button>';
    if(isAdmin){
      btns+='<button data-id="'+o.id+'" onclick="deleteClientOrder(this.dataset.id)" style="border:1px solid #e2e8f0;background:#f8fafc;color:#94a3b8;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">✕</button>';
    }
    btns+='</div>';
    if(isHl)rowStyle+='background:#fef9c3;';
    /* Целият ред отваря пълните данни. Клетката с клиента (панел „заявките на
       клиента", бадж на групата) и клетката с бутоните спират bubbling-а. */
    rowStyle+='cursor:pointer;';
    return '<tr id="co-row-'+esc(o.id)+'" class="row-click" data-id="'+o.id+'" onclick="openClientOrderDetail(this.dataset.id)" title="Отвори заявката" style="'+rowStyle+'">'+
      /* 6 колони. Номерът вече съдържа и обекта ("Троян-0042"); под него — кога е пусната. */
      '<td style="font-size:11px;color:#94a3b8;font-family:monospace;word-break:break-word;line-height:1.3;">'+esc(o.in_num||'—')+
        '<div style="font-family:inherit;margin-top:2px;">'+esc(o.date||'')+' '+esc(o.hour||'')+'</div></td>'+
      /* Името на клиента отваря панела с всички негови заявки — там е и бутонът
         за още една заявка. Така не се налага още един бутон в реда. */
      '<td onclick="event.stopPropagation()" style="cursor:default;"><b data-id="'+o.id+'" onclick="openCustomerOrders(this.dataset.id)" title="Виж всички заявки на този клиент" style="cursor:pointer;border-bottom:1px dotted #94a3b8;">'+esc(o.customer_name||'')+'</b>'+coGroupBadge(o)+
        '<br><small style="color:#94a3b8;">'+esc(o.phone||'')+' · Бон: '+esc(o.bon||'—')+'</small></td>'+
      coItemCellCompact(o)+
      '<td style="font-size:12px;">'+storeCell+'</td>'+
      '<td>'+statusBadge(o._status)+lateBadge(o)+ptBadge(o)+
        '<div style="margin-top:3px;font-size:12px;"><b>'+fmtDate(o.delivery)+'</b></div>'+
          (o.delivery_reason?'<div style="font-size:11px;color:#64748b;">'+esc(o.delivery_reason)+'</div>':'')+coEtaCell(o)+
        (elapsedHtml?'<div style="margin-top:3px;">'+elapsedHtml+'</div>':'')+'</td>'+
      '<td onclick="event.stopPropagation()" style="cursor:default;">'+btns+'</td></tr>';
  }).join('');
  /* Подсветка + скрол към реда, отворен от бадж 📋 в таб Транспорт */
  if(window._coHighlightId){
    var row=document.getElementById('co-row-'+window._coHighlightId);
    if(row&&row.scrollIntoView)row.scrollIntoView({block:'center'});
    window._coHighlightId=null;
  }
}

/* Колоните SAP / Продукт / Бр. в реда — от resolveItems(), не от o.product:
   старите колони носят само items[0]. При 1 артикул разметката е точно
   предишната. При 2+ всеки артикул е блок от два реда с ФИКСИРАНА височина
   във всяка от трите клетки — така SAP, продукт и бройка стоят на една
   линия (td е vertical-align:top). Над 3 — „+N още" под продуктите. */
function coItemCells(o){
  var c=itemsForCell(o,3);
  if(c.total<2){
    var it=c.list[0]||{};
    return '<td style="font-family:monospace;font-size:11px;"><div style="max-width:70px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="'+escAttr(it.sap||'')+'">'+esc(it.sap||'—')+'</div></td>'+
      '<td>'+esc(it.product||'')+'<br><small style="color:#94a3b8;">'+esc(it.color||'')+'</small></td>'+
      '<td style="text-align:center;">'+esc(String(it.qty||1))+(it.unit&&it.unit!=='бр.'?'<br><small style="color:#94a3b8;">'+esc(it.unit)+'</small>':'')+'</td>';
  }
  var L1='height:18px;line-height:18px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
  var L2='height:14px;line-height:14px;font-size:11px;color:#94a3b8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
  var box=function(i,l1,l2){
    return '<div class="co-it" style="'+(i?'margin-top:3px;padding-top:3px;border-top:1px dashed #e2e8f0;':'')+'">'+
      '<div style="'+L1+'">'+l1+'</div><div style="'+L2+'">'+(l2||'&nbsp;')+'</div></div>';
  };
  var sap='',prod='',qty='';
  c.list.forEach(function(it,i){
    sap+=box(i,'<span title="'+escAttr(it.sap||'')+'">'+esc(it.sap||'—')+'</span>','');
    prod+=box(i,'<span title="'+escAttr(it.product||'')+'">'+esc(it.product||'')+'</span>',esc(it.color||''));
    qty+=box(i,esc(String(it.qty||1)),it.unit&&it.unit!=='бр.'?esc(it.unit):'');
  });
  if(c.more)prod+='<div class="co-it-more" style="margin-top:3px;font-size:11px;font-weight:600;color:#2563eb;">+'+c.more+' още</div>';
  return '<td style="font-family:monospace;font-size:11px;"><div style="max-width:70px;">'+sap+'</div></td>'+
    '<td><div style="max-width:220px;">'+prod+'</div></td>'+
    '<td style="text-align:center;">'+qty+'</td>';
}

/* Ориентировъчната дата от ЦО стои под датата за доставка — там я търси магазинът.
   Ако датата е минала, а заявката още е "Обработена", се оцветява червено:
   доставчикът е закъснял и някой трябва да се обади. */
function coEtaCell(o){
  /* Коментар от ЦО без дата (💬 Коментар при „Изчаква"/„Отложена") — иначе не се вижда на реда.
     В title — escAttr (кавички), и в двата клона (12.11.2026). */
  if(!o.co_eta)return o.co_note?'<div style="font-size:10px;color:#475569;margin-top:2px;max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="'+escAttr(o.co_note)+'">💬 ЦО: '+esc(o.co_note)+'</div>':'';
  var late=o.status==='processed'&&!coWaitingSupplier(o);
  var col=late?'#dc2626':'#047857';
  return '<div style="font-size:10px;color:'+col+';margin-top:2px;white-space:nowrap;" title="'+
    (o.co_note?escAttr(o.co_note):'Ориентировъчна дата за получаване в обекта')+'">'+
    (late?'🏭 просрочена от ':'🏭 очаквана ')+fmtDate(o.co_eta)+'</div>'+
    (o.co_note?'<div style="font-size:10px;color:#94a3b8;max-width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">'+esc(o.co_note)+'</div>':'');
}

/* Малък бадж под статуса — веднага се вижда, че заявката е с платен транспорт */
function ptBadge(o){
  if(!o.paid_transport)return '';
  if(!o.transport_id)return '<div style="margin-top:3px;"><span style="font-size:10px;font-weight:700;padding:2px 7px;border-radius:20px;background:#fee2e2;color:#991b1b;">⚠️ Транспорт липсва</span></div>';
  return '<div style="margin-top:3px;"><span style="font-size:10px;font-weight:600;padding:2px 7px;border-radius:20px;background:#dcfce7;color:#15803d;">🚚 Платен транспорт</span></div>';
}

function filterOrders(f,btn){
  orderFilter=f;
  /* Активният чип е по data-co-f, не по подадения btn — грешен btn от външен код не маркира грешен чип. */
  document.querySelectorAll('#co-filters .filter-btn').forEach(function(b){b.classList.toggle('active',b.getAttribute('data-co-f')===f);});
  renderClientOrders();
}

function setClientStatus(id,status){
  var apply=function(){
    sbPatch('client_orders','id=eq.'+id,{status:status}).then(function(res){
      if(!res.ok){toast('Грешка','#dc2626');return;}
      syncLinkedTransport(id,status);
      toast('✓ Статусът е обновен');loadClientOrders();
    });
  };
  /* "Изпълнена" при свързана поръчка минава през проверка на останалите заявки */
  if(status==='done'){coConfirmGroupDone(id,apply);return;}
  apply();
}

function deleteClientOrder(id){
  var o=clientOrders.find(function(x){return String(x.id)===String(id);});
  var trId=o&&o.transport_id;
  if(!confirm(trId?'Изтрий тази заявка ЗАЕДНО със свързаната транспортна заявка?':'Изтрий тази заявка?'))return;
  var step=trId
    ? sbDelete('transport_orders','id=eq.'+trId).then(function(r){
        if(!r.ok)console.error('deleteClientOrder: свързаният транспорт не беше изтрит',trId);
        return r;
      })
    : Promise.resolve({ok:true});
  step.then(function(){
    return sbDelete('client_orders','id=eq.'+id);
  }).then(function(res){
    if(!res.ok){
      console.error('deleteClientOrder: заявката НЕ беше изтрита',id,res.error);
      toast('⚠️ Заявката НЕ беше изтрита: '+sbErrMsg(res),'#dc2626');
      loadClientOrders(); return;
    }
    if(res.count===0){
      toast('Нямаше какво да се изтрие — списъкът е опреснен','#64748b');
      loadClientOrders(); return;
    }
    toast('✓ Заявката е изтрита');loadClientOrders();
    if(trId&&typeof loadTransport==='function')loadTransport();
  });
}

/* Група, към която ще се запише следващата нова заявка (задава се от
   "➕ Още една заявка за същия клиент"). Изчиства се при всяко отваряне. */
var coPendingGroupId=null;
/* Заявка в ход. От 13.08 в базата има десетки дублирани клиентски заявки
   (Петрич-0170/0171/0172, Враца-0131/0132, Добрич-0053 два пъти) — записите
   са на микросекунди до 150 ms един от друг, тоест второ натискане на
   „Запази“, докато първият POST още пътува. Всяко натискане правеше нов
   uuid4() и нов ред, затова базата няма как да ги отсее.
   Моделът е същият като при submitPaidTransport/submitCoProcessed по-горе. */
var coSubmitting=false;

/* ═══ СРОК ПО ПОДРАЗБИРАНЕ: CO_DEFAULT_WORKDAYS работни дни от „Дата" ═══ */
var coDeliveryPrev=null;
function coAutoDelivery(){
  var d=v('c-date');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(d))d=today();
  return addBgWorkdays(d,CO_DEFAULT_WORKDAYS);
}
/* Показва причината само при срок по-дълъг от автоматичния; иначе я чисти,
   за да не се запише остатък от предишен избор. */
function coDeliveryChanged(){
  var el=document.getElementById('c-delivery');
  var wrap=document.getElementById('c-delivery-reason-wrap');
  if(!el||!wrap)return;
  var long=!!el.value&&el.value>coAutoDelivery();
  wrap.style.display=long?'':'none';
  if(!long){var r=document.getElementById('c-delivery-reason');if(r)r.value='';}
}
function coDeliveryRecalc(){
  var el=document.getElementById('c-delivery');
  if(!el)return;
  var auto=coAutoDelivery();
  el.min=auto;
  var hint=document.getElementById('c-delivery-hint');
  if(hint)hint.textContent='Автоматично: '+CO_DEFAULT_WORKDAYS+' работни дни (до '+fmtDate(auto)+')';
  if(!el.value||el.value===coDeliveryPrev||el.value<auto)el.value=auto;
  coDeliveryPrev=auto;
  coDeliveryChanged();
}

function openClientModal(prefill){
  prefill=prefill||{};
  coPendingGroupId=prefill.group_id||null;
  ['c-bon','c-name','c-phone','c-agent','c-note','c-pt-addr'].forEach(function(id){
    var el=document.getElementById(id);if(el)el.value='';
  });
  /* Платен транспорт — винаги стартира изчистен */
  var ptCb=document.getElementById('c-paid-transport');if(ptCb)ptCb.checked=false;
  var ptHour=document.getElementById('c-pt-hour');if(ptHour)ptHour.value='10:00';
  toggleClientPT();
  document.getElementById('c-date').value=today();
  document.getElementById('c-date').max=today();
  document.getElementById('c-hour').value='10:00';
  document.getElementById('c-delivery').value='';
  var rsn0=document.getElementById('c-delivery-reason');if(rsn0)rsn0.value='';
  coDeliveryPrev=null;
  coDeliveryRecalc();
  /* Обикновените служители (точно 1 назначен магазин) не бива да могат да
     заявяват "от чуждо име" - заключваме "Поръчан от магазин" на техния
     собствен магазин. Само admin/multi-store потребители виждат истински
     dropdown с всички магазини. (Огледален модел на o-store в transport.js) */
  var myStores=assignedStores();
  var fromEl=document.getElementById('c-from-store');
  if(fromEl){
    if(myStores && myStores.length===1){
      fromEl.outerHTML='<div class="fi" style="background:#f8fafc;font-weight:500;border:1px solid #e2e8f0;">🏪 '+esc(myStores[0])+'</div><input type="hidden" id="c-from-store" value="'+esc(myStores[0])+'">';
    } else if(fromEl.tagName!=='SELECT'){
      fromEl.outerHTML='<select class="fi" id="c-from-store"></select>';
    }
  }
  loadAllStores().then(function(){
    var el=document.getElementById('c-from-store');
    if(el && el.tagName==='SELECT'){
      fillStoreSelect(el,currentUser.store_name);
      /* „➕ Още една заявка за същия клиент" подава from_store на първата
         заявка. Досега prefill.from_store се игнорираше тихо и менюто
         оставаше преизбрано на магазина на ВЪВЕЖДАЩИЯ: човек от ЦО, който
         добавя втора заявка към поръчка на Пирдоп, я пускаше на ЦО, ако не
         забележи — тоест втората половина от поръчката се откъсваше от
         първата. Задаваме го само ако опцията реално съществува, за да не
         изпразним менюто заради изтрит или преименуван обект. */
      if(prefill.from_store){
        var hasOpt=Array.prototype.some.call(el.options,function(op){return op.value===prefill.from_store;});
        if(hasOpt)el.value=prefill.from_store;
      }
    }
    fillStoreSelect(document.getElementById('c-fulfiller'),currentUser.store_name);
  });
  renderItemRows('c-items',[{}]);
  /* Данни на клиента, пренесени от предишната заявка — само те, артикулите
     са различни (затова е отделна заявка). */
  if(prefill.customer_name){var n1=document.getElementById('c-name');if(n1)n1.value=prefill.customer_name;}
  if(prefill.phone){var p1=document.getElementById('c-phone');if(p1)p1.value=prefill.phone;}
  if(prefill.bon){var b1=document.getElementById('c-bon');if(b1)b1.value=prefill.bon;}
  /* Срокът се пренася, освен ако е по-ранен от новия минимум (тогава остава
     автоматичният). Причината върви със срока. */
  if(prefill.delivery&&prefill.delivery>=coAutoDelivery()){
    var d1=document.getElementById('c-delivery');if(d1)d1.value=prefill.delivery;
    var r1=document.getElementById('c-delivery-reason');if(r1)r1.value=prefill.delivery_reason||'';
    coDeliveryChanged();
  }
  /* Видимо е, че заявката ще влезе в обща поръчка — иначе изглежда като обикновена нова */
  var gh=document.getElementById('c-group-hint');
  if(gh){
    gh.style.display=coPendingGroupId?'':'none';
    gh.innerHTML=coPendingGroupId
      ? '👥 Тази заявка ще се свърже с останалите заявки на <b>'+esc(prefill.customer_name||'клиента')+'</b> като една обща поръчка.'
      : '';
  }
  document.getElementById('client-modal').classList.add('open');
}

/* Точно гггг-мм-дд, година 2020–2100, истински календарен ден (2026-02-30 → не).
   Денят се сверява през Date.UTC, за да не зависи от часовата зона. */
function coIsValidDate(s){
  var m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s||''));
  if(!m)return false;
  var y=+m[1],mo=+m[2],d=+m[3];
  if(y<2020||y>2100)return false;
  var dt=new Date(Date.UTC(y,mo-1,d));
  return dt.getUTCFullYear()===y&&dt.getUTCMonth()===mo-1&&dt.getUTCDate()===d;
}

function submitClientOrder(){
  var name=v('c-name'),phone=v('c-phone');
  var items=collectItems('c-items');
  if(!name||!phone){toast('Попълни задължителните полета *','#dc2626');return;}
  var fulfillerVal=v('c-fulfiller');
  var restriction=checkFulfillerRestriction(fulfillerVal);
  if(restriction){
    toast('🚫 '+fulfillerVal+' не приема нови заявки от '+fmtDate(restriction.start_date)+' до '+fmtDate(restriction.end_date)+(restriction.note?' — '+restriction.note:''),'#dc2626');
    return;
  }
  if(!items.length){toast('Добави поне един артикул с продукт','#dc2626');return;}
  var paidTransport=!!(document.getElementById('c-paid-transport')||{}).checked;
  var ptAddr=v('c-pt-addr');
  if(paidTransport&&!ptAddr){toast('При платен транспорт адресът за доставка е задължителен','#dc2626');return;}
  /* Задна дата НЕ се забранява — отложеното въвеждане е законно. Но откакто
     calcElapsed() тръгва от по-ранната от created_at и date, заявка с дата
     отпреди днес се ражда с ненулев брояч, евентуално вече оцветен. Човекът
     трябва да го види ПРЕДИ записа, не след това. Проверката стои преди
     ключалката coSubmitting — при отказ бутонът трябва да остане активен.

     Сравнението е с today() и е по НИЗ: openClientModal() попълва c-date именно
     с today(), значи се сверява с часовника, от който идва стойността. До
     13.09.2026 today() беше toISOString() (UTC) и между 00:00 и 03:00 (UTC+3)
     се разминаваше с TODAY (локална полунощ) с един ден — всяка заявка,
     въведена нощем, получаваше предупреждението, без никой да е въвеждал задна
     дата. Вече today() е местна (localDateISO) и двата часовника съвпадат.
     И двете страни са 'YYYY-MM-DD', значи низовото сравнение е коректно и
     не минава през още един Date() с още една часова зона. */
  /* Датата трябва да е истинска гггг-мм-дд с година 2020–2100 (03.12.2026).
     Иначе двете проверки по-долу (бъдеща / минала) мълчаливо се прескачат —
     така влязоха 0039 и 0046 на Търговище с година 72026. Стои ПРЕДИ срока,
     защото coAutoDelivery() смята от тази дата. Празно поле — също отказ
     (решение на Тенчо 03.12.2026): колоната е TEXT и иначе записва ''. */
  var cDateVal=v('c-date');
  if(!coIsValidDate(cDateVal)){toast('Невалидна дата на заявката','#dc2626');return;}
  /* Срокът: празен → автоматичният; по-ранен → отказ; по-дълъг → причина.
     Проверява се тук, защото min на полето не спира ръчно въвеждане. */
  var autoDel=coAutoDelivery();
  var delivery=v('c-delivery')||autoDel;
  if(delivery<autoDel){toast('Срокът не може да е по-кратък от '+CO_DEFAULT_WORKDAYS+' работни дни ('+fmtDate(autoDel)+')','#dc2626');return;}
  var deliveryReason=delivery>autoDel?v('c-delivery-reason'):'';
  if(delivery>autoDel&&!deliveryReason){toast('Въведи причина за по-дълъг срок *','#dc2626');return;}
  /* Бъдеща дата скрито удължава автоматичния срок (10 работни дни се броят от нея).
     max на полето не спира ръчно въвеждане, затова и тук. Низово сравнение като по-долу. */
  if(/^\d{4}-\d{2}-\d{2}$/.test(cDateVal)&&cDateVal>today()){toast('Датата на заявката не може да е в бъдещето','#dc2626');return;}
  if(/^\d{4}-\d{2}-\d{2}$/.test(cDateVal)&&cDateVal<today()){
    if(!confirm('Датата на заявката е преди днес. Броячът „Изминало" ще се смята от тази дата. Продължаваш ли?')) return;
  }
  /* Чак ТУК, след всички валидации: при непопълнено поле бутонът трябва да
     остане активен, за да може човек да поправи и да натисне пак. */
  if(coSubmitting)return;
  coSubmitting=true;
  var coBtn=document.getElementById('co-submit');
  if(coBtn){coBtn.disabled=true;coBtn.textContent='Записване...';}
  var coRelease=function(){
    coSubmitting=false;
    if(coBtn){coBtn.disabled=false;coBtn.textContent='✓ Запази заявката';}
  };
  var first=items[0];
  /* Заявката принадлежи на ОБЕКТА от „Поръчан от магазин", не на този, който
     я въвежда. Досега беше currentUser.store_name и когато регионален или
     админ пуснеше заявка за друг обект, тя излизаше като „Централен офис-0133":
     тригерът assign_client_order_num() номерира по new.store_name, а
     loadClientOrders() филтрира по store_name/fulfiller — from_store не
     участва никъде освен като колона в реда. Резултат: магазинът не вижда
     своята заявка, coSameCustomerCandidates() не я брои за дубликат и на
     24.08 Пирдоп въведе Пирдоп-0141 три минути след Централен офис-0133 за
     същия клиент. Щом store_name е магазинът, номерът, видимостта и
     статистиките стават негови без промяна в базата.
     agent остава въвелия — така се вижда кой от ЦО е пуснал заявката. */
  var fromStore=v('c-from-store');
  /* Номерът НЕ се смята тук. Досега беше clientOrders.length+1 — бройката
     заявки, които ТОЗИ потребител вижда — затова всеки обект броеше от 1 и
     883 от 908 заявки излязоха с дублиран номер. Сега го раздава тригер в
     базата, пореден по обект ("Троян-0042"), и го четем от отговора. */
  var coId=uuid4();
  var rec={
    id:coId,
    store_name:fromStore||currentUser.store_name,
    date:v('c-date'),hour:v('c-hour'),bon:v('c-bon'),
    customer_name:name,phone:phone,
    product:first.product,color:first.color,sap:first.sap,qty:first.qty,unit:first.unit,
    items:items,
    from_store:v('c-from-store'),fulfiller:v('c-fulfiller'),
    agent:v('c-agent')||currentUser.display_name,
    delivery:delivery,delivery_reason:deliveryReason||null,status:'pending',note:v('c-note'),
    paid_transport:paidTransport,
    group_id:coPendingGroupId||null
  };
  var wasGrouped=!!coPendingGroupId;
  sbPostReturn('client_orders',rec).then(function(res){
    if(!res.ok){
      console.error('submitClientOrder: неуспешен запис',res.error);
      toast('Грешка при запис','#dc2626');coRelease();return;
    }
    coPendingGroupId=null;
    /* Номерът идва от базата. Ако по някаква причина отговорът е празен,
       не измисляме номер — работим без него, вместо да покажем грешен. */
    var num=(res.row&&res.row.in_num)||null;
    if(res.row&&res.row.in_num)rec.in_num=res.row.in_num;
    /* Push към изпълнителя — след номера, за да го носи. Пуска се и забравя:
       неуспешен push не бива да спира записа, който вече е минал. */
    if(typeof pushNewClientOrder==='function'){
      try{pushNewClientOrder(rec).catch(function(){});}catch(e){}
    }
    var finish=function(){
      closeModal('client-modal');
      coRelease();
      loadClientOrders();
      if(typeof loadTransport==='function'&&paidTransport)loadTransport();
      /* Ако заявката вече е част от обща поръчка, няма какво да предлагаме.
         Иначе първо питаме за свързване, и чак после SAP напомнянето — за да
         не се отворят два прозореца един върху друг. */
      if(wasGrouped){showSapReminder(num);return;}
      var probe=rec;
      /* clientOrders още не е презаредена, затова търсим по вече заредените */
      coSuggestLink(probe,function(){showSapReminder(num);});
    };
    if(!paidTransport){toast('✓ Заявката е записана!');finish();return;}
    createLinkedTransport(rec,ptAddr,v('c-pt-hour'),delivery,function(ok){
      if(ok)toast('✓ Заявката е записана + транспортна заявка е създадена!');
      finish();
    });
  });
}

/* БЛАНКА ЗА КЛИЕНТА */
function loadPrint(id){
  var o=clientOrders.find(function(x){return String(x.id)===String(id);});
  if(!o)return;renderPrint(o);showModule('print');
}

function renderPrint(o){
  var wrap=document.getElementById('mod-print');
  var st=calcStatus(o.delivery,o.status);
  var stInfo={
    overdue:{l:'🔴 ПРОСРОЧЕНА',bg:'#fee2e2',c:'#991b1b'},
    today:{l:'🔵 ДОСТАВКА ДНЕС',bg:'#dbeafe',c:'#1e3a5f'},
    tomorrow:{l:'🟡 ДОСТАВКА УТРЕ',bg:'#fef3c7',c:'#92400e'},
    pending:{l:'⏳ ИЗЧАКВА',bg:'#f3f4f6',c:'#374151'},
    approved:{l:'✓ ОДОБРЕНА',bg:'#dbeafe',c:'#1e3a5f'},
    arrived:{l:'📦 ПРИСТИГНАЛА В МАГАЗИНА',bg:'#e0f2fe',c:'#0369a1'},
    done:{l:'✅ ИЗПЪЛНЕНА',bg:'#dcfce7',c:'#14532d'},
    refused:{l:'✕ ОТКАЗАНА',bg:'#fee2e2',c:'#991b1b'},
    postponed:{l:'⏱ ОТЛОЖЕНА',bg:'#f3e8ff',c:'#4c1d95'}
  };
  var si=stInfo[st]||stInfo.pending;

  /* Печатен CSS — 1 лист А4, 2 компактни копия едно под друго (по модел на transport.js) */
  var PRINT_CSS=
    '@media print{'+
      '@page{size:A4 portrait;margin:8mm;}'+
      '.no-print{display:none!important;}'+
      'body{margin:0;padding:0;}'+
      '.cp-wrap{max-width:none!important;padding:0!important;}'+
      '.cp-card{page-break-inside:avoid;}'+
      '.cp-cut{page-break-after:avoid;page-break-before:avoid;}'+
    '}';

  /* Срок за доставка (решение 11.11.2026): „до дд.мм.гггг г.“; без дата —
     празно място за ръчно попълване (без „до“), не „—“ / „undefined“. */
  var dlvLine=o.delivery?'до '+fmtDate(o.delivery)+' г.':'__________';
  /* col=true — колона в signRow: височината на съседа, а редът „Подпис / Дата"
     слиза най-долу, за да са линиите на двата подписа на една височина. */
  var signBox=function(title,text,col){
    return '<div style="padding:7px 10px 8px;border-top:1px solid #eee;'+(col?'flex:1;display:flex;flex-direction:column;':'')+'">'+
        '<div style="font-size:8.5px;font-weight:700;color:#aaa;text-transform:uppercase;letter-spacing:.8px;margin-bottom:3px;">'+title+'</div>'+
        '<div style="font-size:10px;font-style:italic;color:#555;margin-bottom:8px;padding:3px 8px;background:#f9f8f6;border-left:3px solid #dc2626;border-radius:0 4px 4px 0;">'+text+'</div>'+
        '<div style="display:flex;gap:16px;'+(col?'margin-top:auto;':'')+'">'+
          '<div style="flex:1;"><div style="border-top:1px solid #999;padding-top:3px;font-size:8.5px;color:#bbb;margin-top:16px;">Подпис: _______________________</div></div>'+
          '<div style="width:110px;"><div style="border-top:1px solid #999;padding-top:3px;font-size:8.5px;color:#bbb;margin-top:16px;">Дата: __________ г.</div></div>'+
        '</div></div>';
  };
  /* Двата подписа на магазина — един до друг в една редица (решение
     11.11.2026): един под друг бутаха бланка с 3+ артикула на втори лист. */
  var signRow=function(boxes){
    return '<div class="cp-sign-row" style="display:flex;">'+boxes.map(function(b,i){
      return '<div style="flex:1;min-width:0;display:flex;flex-direction:column;'+(i?'border-left:1px solid #eee;':'')+'">'+b+'</div>';
    }).join('')+'</div>';
  };
  var blank=function(copy,signs){
    return '<div class="cp-card" style="background:#fff;border:1px solid #ccc;border-radius:8px;overflow:hidden;margin-bottom:10px;font-family:Arial,sans-serif;font-size:11.5px;color:#1a1a1a;">'+
      '<div style="background:#2b2b2b;display:flex;align-items:stretch;min-height:48px;">'+
        '<div style="padding:6px 10px;display:flex;align-items:center;border-right:1px solid rgba(255,255,255,.1);">'+
          '<img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMcAAABgCAMAAACewpaiAAAAYFBMVEUAAADYISjZIijZISnZIinYIinZISnYIinaJCf/AADUHCu/QEDMMzPjHBzYHyfmGjMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABZ7mXMAAAAIHRSTlMA/i6vz2+PTxEBEwQFCSEKAAAAAAAAAAAAAAAAAAAAAK2APd0AAAZsSURBVHja7VvrlusqCE5AQNPLvP/b7rTTaaICamefM81ew6+uprF+yB2cpv+BaJ6DTIenFcZKCAeHEecH0eXQOGR+Ep0PjIM3HKuapMPiwHnOkBwVR5hzOqrClzhWJPHfwDHPHP8NHKvpOhySWafDma55NpH8GziOZbpk9uggCp8kzA06QNQVqYniRm+u8JHmTgpvrCYLzwP0rgoPQyjeVeEB5xfozZKTDhN1AL+4+CYqIIbw/gq/OCYqsMCngT0Dm1jeIaR3lDsQ9KoQf7yrcgeGod//pJqIzV8YRs7pPWoJO3H3Yw4LyY9pCeog2tuB8FaiBZk+BGQS6HU3ilH4OaMlJAIAyzIu2pFdy3Yg2oSLj13MToLhZp7T9Eu/9Eu/1KBThDt90wGl7zqweFU2sSw9fw2UZQM3X/wSnCi8Riev23+4v3/fQlz2Gzj7IU48O9XwNemJL0VY8je6bzeHWPVJyUjd1ifJrb7iSISwzO6/DePYHeyHu/QtA0W/ijwQsSWu+Ti90GTfVU+mqtAdzaZ2C8eKJI2VSBQcy/X0Ag6uG0FkvhabODoUN6t/osqxeyAfhxIqrpMbNMUZLD1Xz9eAka2AnuBbNUMtKUZlhWgtLnZGam/MFYhgTmXcn350J7eo/INY6RvVdqKiOGZofJjSVowaB1jKl3aaI83uxBiOQqfPobEYtOXg9PwyGSzg4txVixWHSgzgcluafkOT56Avfs2MQrOqHKaR9rh4x1HjiD16yapgpZDhaHeNppF2LLlNzgrH9oOiAoTaj4Jx1Lxz+38Jh8UyAwdu76GJYzu0q65Y5DWGw50QuW/aTbPT0jIacWcW2V4n1Kcd62VVyaL0QgWuOL1TaOGg3QbJxkH1t9npXe3iJE0v4oieaxDDSNyMotjyCdXq+dJpS2JWAhrx423Ric1oDfZcA0fPytXBjTlIxTiIgz3XALrzCCcfxyZFn1tegis71Ap0F7yp/pr4Jlt20PPU+aKnbCOLg2Pj1m2KI6EfOnFDQURp3NdMf1QFEjaDNdkfRyGGbNg1qXmHbohRPU2k/Q9bukxtV8QZyzwcez9THTS5IUYZjhT8FbODg3upYifEicUpeZvbRCHGZkQeHN6VYnKxpw9hg0EeDilY7+E4bw+CF0HUCwWjkMD5ywqONVuCr+weHUnGXKEm19Nwf+Z9cnDw9hJmL+tTC89fB5t1sQTn7u7an7A6iiYblyB/2Z3hKR+TtiZ04TATcGiEGKI84YcL2nKri58SRycsweLcYzmJQj2JI7Zc8644/BGe330K/LWqIxqlFrB5d8qxRaBGAke9dSlq5WP8+Ajt9PpRwpPZ4s3zEREzhg5Wp9BZlrLcOWzYqWSB6iY2TpHpBqE9pUVtTcfUqhiA8v19W/mM1ANHNHaBmqAI9k2aSTOT12sgqMvmJjpYv/qQjtqaoOJd2Lc8RqA2aSGuV7QNfnn1E9+i2YZQ6ckDrioonTiCXX31a89++0EfxJEv5qtlLN3sSh8OfhFG1Hkh7mDUEwd07Bgcw+PG+CMwMntAqhVTmiGk1sFIN/kXv6RrjlxecKShATov2H2XnvvecZn04C40i4i6QT0NwciyvQ5rXOLYDp+MRIBbNfYd5Esr1KWeRoaYSYlegJKda9tNEydrWG8ZaVbQYKOM9WWw6uIuywJfXTLarxnXEEPORtCCyqK4VitvRDcKOrOlJ+8QdcPckcCIgsMLPHP/qR2uzseq7io1kAvPKg7ouBeU4VjaLTeoTXxh/kiLw0obvVp+Kte8dYs1RQhqh9/DEZstHq2dQBZqtLh4rzbteirrGCDc5RE1dy4dmfGXRySvs7D7/YeyZLRwGEHR1/Ai+D7TqqPE4OiYOB2raFrJ4FdlRRGS/fAieyofzToKOKbCwyFWPBMbFZFY4ijGsssalKi7bSXudfQVGmquO51k4ShbnPUwbETbp4lzfzd/r8oVg6vmdbKDqkNm7Roe6o3vD/Q7xHzpGADZSwnYvZKHN8ezrv86uvJaJFu+iaxZD7bS3ee8293rSj4svNg4wLoDYWAP2q4AvPk7pkUNS8an8pKNg6yrHKRPBHxnCi3HgdNrt5nRjNfYqmfUqUycvzPduB+jeukqYrCG4JIpp7pRlM6htem/usES9Bb1qgV4skYZtbkflJ+8CAlystLLcLHcfDjSxYJoiWmEZfolnf4AoBYvF53HcuYAAAAASUVORK5CYII=" style="height:32px;width:auto;" alt="TeMAX"></div>'+
        '<div style="flex:1;padding:6px 10px;display:flex;flex-direction:column;justify-content:center;">'+
          '<div style="font-size:10px;color:rgba(255,255,255,.55);">TeMAX — Клиентска заявка за доставка</div>'+
          '<div style="font-size:9px;color:rgba(255,255,255,.38);margin-top:1px;">'+esc(o.store_name||'')+'</div></div>'+
        '<div style="padding:6px 10px;text-align:right;display:flex;flex-direction:column;justify-content:center;border-left:1px solid rgba(255,255,255,.1);">'+
          '<div style="font-size:8px;color:rgba(255,255,255,.4);text-transform:uppercase;letter-spacing:1px;">Заявка №</div>'+
          '<div style="font-size:13px;font-weight:700;color:#fff;margin:1px 0;">'+esc(o.in_num||'—')+'</div>'+
          /* дд.мм.гггг (12.11.2026); без дата — празно, както досега. */
          '<div style="font-size:9px;color:rgba(255,255,255,.45);">'+(o.date?esc(fmtDate(o.date)):'')+'</div></div>'+
      '</div>'+
      '<div style="display:flex;align-items:center;justify-content:space-between;padding:4px 10px;border-bottom:1px solid #eee;">'+
        '<span style="font-size:9px;font-weight:700;color:#666;text-transform:uppercase;letter-spacing:1px;">'+copy+'</span>'+
        '<span style="font-size:10px;font-weight:600;padding:1px 9px;border-radius:20px;background:'+si.bg+';color:'+si.c+';">'+si.l+'</span></div>'+
      '<div style="padding:8px 10px;">'+
        '<div style="font-size:7.5px;font-weight:700;color:#bbb;text-transform:uppercase;letter-spacing:1px;margin-bottom:4px;padding-bottom:2px;border-bottom:1px solid #f0ede8;">Данни за поръчката</div>'+
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-bottom:6px;">'+
          itemsPrintBlock(o)+
          '<div style="background:#fff8e1;border:1px solid #f0c940;border-radius:5px;padding:4px 8px;grid-column:1/-1;">'+
            '<div style="font-size:7.5px;font-weight:700;color:#bbb;text-transform:uppercase;letter-spacing:.5px;margin-bottom:1px;">★ Срок за доставка</div>'+
            '<div style="font-size:12px;font-weight:700;color:#dc2626;">'+dlvLine+'</div>'+
            (o.delivery_reason?'<div style="font-size:9px;color:#666;">'+esc(o.delivery_reason)+'</div>':'')+'</div>'+
          /* Клиентът трябва да знае, че поръчката му е разделена на няколко заявки —
             иначе идва с една бланка и очаква цялата стока. */
          (o.group_id&&coGroupMembers(o).length>1
            ? '<div style="background:#eef2ff;border:1px solid #c7d2fe;border-radius:5px;padding:4px 8px;grid-column:1/-1;"><div style="font-size:7.5px;font-weight:700;color:#bbb;text-transform:uppercase;letter-spacing:.5px;margin-bottom:1px;">Обща поръчка</div><div style="font-size:11px;font-weight:700;">Заявка '+coGroupPos(o)+' от '+coGroupMembers(o).length+' — стоката пристига на части</div></div>'
            : '')+
          (o.note?'<div style="background:#f9f8f6;border-radius:5px;padding:4px 8px;grid-column:1/-1;"><div style="font-size:7.5px;font-weight:700;color:#bbb;text-transform:uppercase;letter-spacing:.5px;margin-bottom:1px;">Забележка</div><div style="font-size:10.5px;">'+esc(o.note)+'</div></div>':'')+
        '</div>'+
        '<div style="font-size:7.5px;font-weight:700;color:#bbb;text-transform:uppercase;letter-spacing:1px;margin-bottom:4px;padding-bottom:2px;border-bottom:1px solid #f0ede8;">Данни за клиента</div>'+
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;">'+
          '<div style="grid-column:1/-1;background:#f9f8f6;border-radius:5px;padding:4px 8px;">'+
            '<div style="font-size:7.5px;font-weight:700;color:#bbb;text-transform:uppercase;letter-spacing:.5px;margin-bottom:1px;">Три имена</div>'+
            '<div style="font-size:12px;font-weight:700;">'+esc(o.customer_name||'')+'</div></div>'+
          '<div style="background:#f9f8f6;border-radius:5px;padding:4px 8px;">'+
            '<div style="font-size:7.5px;font-weight:700;color:#bbb;text-transform:uppercase;letter-spacing:.5px;margin-bottom:1px;">Телефон</div>'+
            '<div style="font-size:11px;font-family:monospace;">'+esc(o.phone||'')+'</div></div>'+
          '<div style="background:#f9f8f6;border-radius:5px;padding:4px 8px;">'+
            '<div style="font-size:7.5px;font-weight:700;color:#bbb;text-transform:uppercase;letter-spacing:.5px;margin-bottom:1px;">Изготвил</div>'+
            '<div style="font-size:11px;">'+esc(o.agent||'')+'</div></div>'+
        '</div></div>'+
      '<div style="background:#f9f8f6;border-top:1px solid #eee;padding:4px 10px;font-size:8.5px;color:#999;line-height:1.4;"><b style="color:#777;">ОБЩИ УСЛОВИЯ:</b> Поръчката е валидна само след цялостно заплащане или капариране. Срокът за доставка е посочен по-горе.</div>'+
      signs.join('')+
    '</div>';
  };
  var dot='<div class="cp-cut" style="text-align:center;color:#94a3b8;font-size:10px;margin:2px 0;letter-spacing:.15em;">— — — — — — — — — — ОТКЪСВАТЕ ТУК — — — — — — — — — —</div>';
  wrap.innerHTML=
    '<style>'+PRINT_CSS+'</style>'+
    '<div class="cp-wrap" style="max-width:600px;margin:0 auto;padding:20px 16px 24px;">'+
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:14px;" class="no-print">'+
        '<div style="font-size:18px;font-weight:600;">🖨 Бланка за печат</div>'+
        '<div style="display:flex;gap:8px;">'+
          '<button onclick="window.print()" style="border:none;border-radius:8px;padding:8px 16px;background:#2563eb;color:#fff;font-size:13px;font-weight:600;cursor:pointer;">🖨 Принтирай / PDF</button>'+
          '<button onclick="showModule(\'client\')" style="border:1px solid #e2e8f0;border-radius:8px;padding:8px 14px;background:#fff;font-size:13px;cursor:pointer;">← Обратно</button>'+
        '</div></div>'+
      '<div style="font-size:12px;color:#64748b;background:#f8fafc;border-radius:8px;padding:9px 13px;margin-bottom:14px;" class="no-print">'+
        '📄 И двете копия се събират на 1 лист А4. Горна половина — остава при магазина с подпис на клиента. Долна — за клиента. '+
        'За PDF: при печат избери "Запази като PDF" вместо принтер.</div>'+
      blank('КОПИЕ НА МАГАЗИНА',[signRow([
        signBox('Подпис на клиента при поръчката','Запознат/а съм, че срокът за доставка е '+dlvLine+(o.delivery?'':'.')+' Ако стоката пристигне по-рано, ще бъда уведомен/а по телефона.',true),
        signBox('Подпис на клиента при получаването','Получих стоката без забележка.',true)])])+
      dot+
      blank('КОПИЕ НА КЛИЕНТА',[signBox('Подпис на клиента','Получих стоката без забележка.')])+
    '</div>';
}
