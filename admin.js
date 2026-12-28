/* admin.js — Администрация (само admin) */

function loadAdmin(){
  adminApplyRoleView();
  if(!roleCanSeeAdmin()) return;
  loadStoresAdmin();
  loadUsersAdmin();
  loadRestrictionsAdmin();
  loadCatalogAdmin();
  loadNotificationsAdmin();
  if(typeof grAdminLoad === 'function') grAdminLoad();   /* „📆 График“ (grafik.js) — без права от grafik-api картата го казва */
}

/* Табът е само за admin (roleCanSeeAdmin в shared.js, от 18.10.2026). Друга
   роля, стигнала дотук през конзолата, не вижда нищо, а loadAdmin не пуска
   нито една заявка. */
function adminApplyRoleView(){
  var mod = document.getElementById('mod-admin'); if(!mod) return;
  var show = roleCanSeeAdmin() ? '' : 'none';
  var root = document.getElementById('adm-root'); if(root) root.style.display = show;
  Array.prototype.forEach.call(mod.querySelectorAll('.card'), function(c){ c.style.display = show; });
  if(!show) setAdminSubtab(adminSubtabGet());
}

/* Подтабове (27.12.2026) — по модела на setHistSubtab (history.js): #adm-sub-<ключ>
   и бутон #adm-st-<ключ>. Всички карти се зареждат при отваряне (loadAdmin);
   тук само се показва една тема. Изборът се помни в localStorage; достъпът е в
   try/catch — блокиран localStorage не бива да чупи екрана. */
var ADMIN_SUBTAB_KEY = 'temax_admin_subtab';
var ADMIN_SUBTABS = ['people','notif','reports','stores','catalog','grafik'];
function adminSubtabGet(){
  try{ var v=localStorage.getItem(ADMIN_SUBTAB_KEY); if(ADMIN_SUBTABS.indexOf(v)>=0) return v; }catch(e){}
  return 'people';
}
function setAdminSubtab(t){
  if(ADMIN_SUBTABS.indexOf(t)<0) t='people';
  try{ localStorage.setItem(ADMIN_SUBTAB_KEY,t); }catch(e){}
  ADMIN_SUBTABS.forEach(function(k){
    var on=(k===t), d=document.getElementById('adm-sub-'+k), b=document.getElementById('adm-st-'+k);
    if(d) d.style.display=on?'':'none';
    if(b){ b.style.background=on?'#ede9fe':''; b.style.border=on?'2px solid #7c3aed':''; b.style.color=on?'#5b21b6':''; }
  });
}

/* ══════════════════════════════════════════
   МАГАЗИНИ
══════════════════════════════════════════ */

function loadStoresAdmin(){
  sbGet('stores','order=name').then(function(data){
    var body=document.getElementById('stores-body');if(!body)return;
    var list=Array.isArray(data)?data:[];
    if(!list.length){body.innerHTML='<tr><td colspan="3" style="text-align:center;padding:20px;color:#94a3b8;">Няма магазини.</td></tr>';return;}
    body.innerHTML=list.map(function(s){
      return '<tr>'+
        '<td style="font-weight:500;">'+esc(s.name)+'</td>'+
        '<td>'+esc(s.city||s.addr||'')+'</td>'+
        '<td><button onclick="deleteStore(\''+s.id+'\',\''+esc(s.name)+'\')" style="border:1px solid #e2e8f0;background:#fff;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">× Изтрий</button></td>'+
      '</tr>';
    }).join('');
  });
}

function addStore(){
  var name=v('new-store-name'),city=v('new-store-city');
  if(!name){toast('Въведи название','#dc2626');return;}
  sbPost('stores',{name:name,city:city,active:true}).then(function(res){
    if(!res.ok){toast('Грешка','#dc2626');return;}
    document.getElementById('new-store-name').value='';
    document.getElementById('new-store-city').value='';
    logAudit('store_added',{details:{name:name,city:city}});
    invalidateStoreCaches();
    toast('✓ Магазинът е добавен');loadStoresAdmin();
  });
}

function deleteStore(id,name){
  if(!confirm('Изтрий магазина?'))return;
  sbDelete('stores','id=eq.'+id).then(function(res){
    if(!res.ok){
      console.error('deleteStore: магазинът НЕ беше изтрит',id,res.error);
      toast('⚠️ Магазинът НЕ беше изтрит: '+sbErrMsg(res),'#dc2626');
      loadStoresAdmin(); return;
    }
    /* count===0 значи, че заявката е минала, но не е засегнала нито един ред
       (двойно кликване, вече изтрит от друг). Не е грешка. */
    if(res.count===0){
      toast('Нямаше какво да се изтрие — списъкът е опреснен','#64748b');
      loadStoresAdmin(); return;
    }
    /* Одитът се пише САМО след потвърдено изтриване — иначе логът твърди
       "магазинът е изтрит" за нещо, което не е станало. */
    logAudit('store_deleted',{details:{id:id,name:name}});
    invalidateStoreCaches();
    toast('✓ Изтрит');loadStoresAdmin();
  });
}

/* ══════════════════════════════════════════
   ПОТРЕБИТЕЛИ — СПИСЪК
══════════════════════════════════════════ */

function loadUsersAdmin(){
  sbGet('users','order=role,email&select=id,email,display_name,store_name,role,active,assigned_stores,oborot_report,is_regional,notify_groups').then(function(data){
    var body=document.getElementById('users-body');if(!body)return;
    var list=Array.isArray(data)?data:[];
    /* colspan = броят клетки в РЕДА, не в заглавието: последната колона
       (действията) е без <th>, затова 8, а не 7. Разминаване тук оставя
       празната таблица със стеснен ред, който изглежда счупен. */
    if(!list.length){body.innerHTML='<tr><td colspan="8" style="text-align:center;padding:20px;color:#94a3b8;">Няма потребители.</td></tr>';return;}
    var roleBg={manager:'#dbeafe',sklad:'#dcfce7',kasa:'#fef9c3',accounting:'#f3e8ff',admin:'#fee2e2',logistics:'#ffedd5',info:'#f1f5f9',supply:'#fce7f3',marketing:'#ecfdf5',user:'#f8fafc',trz:'#e0e7ff'};
    body.innerHTML=list.map(function(u){
      var stores=u.assigned_stores;
      var storesStr='—';
      if(Array.isArray(stores)&&stores.length)storesStr=stores.join(', ');
      else if(typeof stores==='string'&&stores.length>2)storesStr=stores.replace(/^{|}$/g,'');
      var isGlobalRole=['admin','accounting','logistics','supply','marketing','trz'].indexOf(u.role)>=0;
      /* ТРЗ без обекти ≠ „всички“: без имейл след одобрение от регионалния (grafik-api). */
      var noStores=u.role==='trz'?'Без обекти':'Всички магазини';
      return '<tr>'+
        '<td>'+esc(u.email)+'</td>'+
        '<td>'+esc(u.display_name||'')+'</td>'+
        '<td>'+esc(u.store_name||'')+'</td>'+
        /* Баджът „РЕГ." стои ДО ролята нарочно: is_regional не се извежда от
           нея (В. Филев е admin и регионален; счетоводството не е), а колоната
           „оборот имейл" отдясно е трето, независимо нещо. Трите се четат
           наведнъж, за да не се бъркат. */
        '<td style="white-space:nowrap;"><span style="background:'+(roleBg[u.role]||'#f3f4f6')+';padding:2px 8px;border-radius:20px;font-size:11px;font-weight:600;">'+esc(userRoleLabel(u.role))+'</span>'+
          (u.is_regional?'<span title="Регионален мениджър" style="background:#e0f2fe;color:#0369a1;padding:2px 7px;border-radius:20px;font-size:10px;font-weight:700;margin-left:4px;">РЕГ.</span>':'')+
        '</td>'+
        '<td style="font-size:11px;color:#64748b;">'+
          (isGlobalRole
            ? '<span style="color:'+(storesStr!=='—'?'#2563eb':u.role==='trz'?'#d97706':'#16a34a')+';">'+(storesStr==='—'?noStores:esc(storesStr))+'</span>'+
              ' <button onclick="editAssigned(\''+u.id+'\',\''+esc(u.display_name||u.email)+'\')" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:4px;padding:1px 7px;font-size:10px;cursor:pointer;margin-left:4px;">✏️</button>'
            : esc(u.store_name||'—'))+
        '</td>'+
        '<td style="font-size:11px;color:#64748b;white-space:nowrap;">'+
          '<span style="color:'+(u.oborot_report?'#2563eb':'#94a3b8')+';">'+oborotReportLabel(u.oborot_report)+'</span>'+
          ' <button onclick="editOborotReport(\''+u.id+'\',\''+esc(u.display_name||u.email)+'\')" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:4px;padding:1px 7px;font-size:10px;cursor:pointer;margin-left:4px;">✏️</button>'+
        '</td>'+
        '<td style="font-size:11px;white-space:nowrap;">'+
          notifyGroupsCell(u)+
          ' <button onclick="editNotifyGroups(\''+u.id+'\',\''+esc(u.display_name||u.email)+'\')" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:4px;padding:1px 7px;font-size:10px;cursor:pointer;margin-left:4px;">✏️</button>'+
        '</td>'+
        '<td style="white-space:nowrap;">'+
          '<button onclick="openUserModal(\''+u.id+'\')" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;margin-right:4px;">✏️</button>'+
          '<button onclick="deleteUser(\''+u.id+'\',\''+esc(u.email)+'\')" style="border:1px solid #fecaca;background:#fff5f5;color:#dc2626;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">✕</button>'+
        '</td>'+
      '</tr>';
    }).join('');
  });
}

/* Етикет на ролята на екрана; в базата и в одита остава ключът. */
function userRoleLabel(r){ return r==='trz' ? 'ТРЗ' : r; }

var _assignedEditUserId = null;
var _assignedEditUserName = null;
var _assignedEditRole = null;

function editAssigned(userId, userName){
  _assignedEditUserId = userId;
  _assignedEditUserName = userName;
  _assignedEditRole = null;
  sbGet('users','id=eq.'+userId+'&select=assigned_stores,role').then(function(data){
    var current = (Array.isArray(data) && data[0]) ? data[0].assigned_stores : null;
    _assignedEditRole = (Array.isArray(data) && data[0]) ? data[0].role : null;
    var currentList = [];
    if (Array.isArray(current)) currentList = current;
    else if (typeof current==='string' && current.length>2) {
      try { currentList = current.replace(/^{|}$/g,'').split(',').map(function(s){return s.trim().replace(/^"|"$/g,'');}); } catch(e){}
    }
    sbGet('stores','order=name&select=name').then(function(storesData){
      var allStores = (Array.isArray(storesData)?storesData:[]).map(function(s){return s.name;});
      _renderAssignedModal(userName, allStores, currentList);
    });
  });
}

function _renderAssignedModal(userName, allStores, currentList){
  var old = document.getElementById('assigned-modal-ov');
  if (old) old.remove();

  var noneChecked = currentList.length === 0;
  var html = '<div class="bov open" id="assigned-modal-ov" onclick="if(event.target===this)closeAssignedModal()">' +
    '<div class="bmod" style="width:420px;">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">' +
    '<div style="font-size:15px;font-weight:700;">🏪 Магазини за '+esc(userName)+'</div>' +
    '<button onclick="closeAssignedModal()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button>' +
    '</div>' +
    '<label style="display:flex;align-items:center;gap:8px;padding:8px 10px;background:'+(noneChecked?'#f0fdf4':'#f8fafc')+';border-radius:8px;margin-bottom:10px;cursor:pointer;font-weight:600;font-size:13px;">' +
    '<input type="checkbox" id="assigned-all" '+(noneChecked?'checked':'')+' onchange="_toggleAssignedAll()"> ' + (_assignedEditRole==='trz' ? 'Без обекти — не получава имейл за одобрен график' : '✅ Вижда ВСИЧКИ магазини (без ограничение)') +
    '</label>' +
    '<div style="font-size:11px;color:#94a3b8;text-transform:uppercase;font-weight:700;margin:10px 0 6px;">или избери конкретни:</div>' +
    '<div id="assigned-store-list" style="max-height:280px;overflow-y:auto;border:1px solid #e2e8f0;border-radius:8px;padding:8px;">' +
    allStores.map(function(name){
      var checked = currentList.indexOf(name) >= 0;
      return '<label style="display:flex;align-items:center;gap:8px;padding:5px 4px;font-size:13px;cursor:pointer;">' +
        '<input type="checkbox" class="assigned-store-cb" value="'+esc(name)+'" '+(checked?'checked':'')+' onchange="_uncheckAssignedAll()"> '+esc(name) +
        '</label>';
    }).join('') +
    '</div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">' +
    '<button onclick="closeAssignedModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button onclick="submitAssigned()" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">Запази</button>' +
    '</div></div></div>';
  document.body.insertAdjacentHTML('beforeend', html);
}

function _toggleAssignedAll(){
  var all = document.getElementById('assigned-all').checked;
  if (all) document.querySelectorAll('.assigned-store-cb').forEach(function(cb){ cb.checked = false; });
}
function _uncheckAssignedAll(){
  var anyChecked = Array.from(document.querySelectorAll('.assigned-store-cb')).some(function(cb){ return cb.checked; });
  if (anyChecked) document.getElementById('assigned-all').checked = false;
}

function closeAssignedModal(){
  var ov = document.getElementById('assigned-modal-ov');
  if (ov) ov.remove();
  _assignedEditUserId = null;
  _assignedEditUserName = null;
}

function submitAssigned(){
  var wantsAll = document.getElementById('assigned-all').checked;
  var selected = Array.from(document.querySelectorAll('.assigned-store-cb')).filter(function(cb){return cb.checked;}).map(function(cb){return cb.value;});
  var payload = wantsAll ? {assigned_stores: null} : {assigned_stores: selected.length ? selected : null};
  adminUsers('update', _assignedEditUserId, payload).then(function(res){
    if(!res.ok){toast('Грешка при запис','#dc2626');return;}
    logAudit('user_assigned_stores_changed',{details:{target_user_id:_assignedEditUserId,target_user_name:_assignedEditUserName,wants_all:wantsAll,stores:selected}});
    toast(wantsAll ? (_assignedEditRole==='trz' ? '✅ Без обекти' : '✅ Вижда всички магазини') : '✅ Назначени '+selected.length+' магазина');
    closeAssignedModal();
    loadUsersAdmin();
  });
}

/* ══════════════════════════════════════════
   ВЕЧЕРЕН ОБОРОТ — ПОЛУЧАТЕЛИ НА ИМЕЙЛА
   users.oborot_report: 'all' | 'assigned' | NULL
   Чете се от Edge Function-а send-oborot-report (pg_cron, 20:45 софийско).
══════════════════════════════════════════ */

var _oborotEditUserId = null;
var _oborotEditUserName = null;
var _oborotEditAssigned = [];

var OBOROT_REPORT_LABELS = {all:'Всички обекти', assigned:'Своите обекти'};
function oborotReportLabel(v){ return OBOROT_REPORT_LABELS[v] || '—'; }

/* assigned_stores идва ту като масив, ту като Postgres literal '{"А","Б"}' —
   същият разбор като в editAssigned(). */
function _oborotParseStores(raw){
  if(Array.isArray(raw)) return raw;
  if(typeof raw==='string' && raw.length>2){
    try{ return raw.replace(/^{|}$/g,'').split(',').map(function(s){return s.trim().replace(/^"|"$/g,'');}); }catch(e){}
  }
  return [];
}

function editOborotReport(userId, userName){
  _oborotEditUserId = userId;
  _oborotEditUserName = userName;
  /* Текущата стойност се чете наново, а не се взима от реда — таблицата може
     да е отпреди чужда промяна. Заедно с нея идват и зачисленията, защото
     от тях зависи предупреждението при 'assigned'. */
  sbGet('users','id=eq.'+userId+'&select=oborot_report,assigned_stores').then(function(data){
    var row = (Array.isArray(data)&&data[0]) ? data[0] : {};
    _oborotEditAssigned = _oborotParseStores(row.assigned_stores);
    _renderOborotModal(userName, row.oborot_report||'');
  });
}

function _renderOborotModal(userName, current){
  var old = document.getElementById('oborot-modal-ov');
  if (old) old.remove();

  var noAssigned = !_oborotEditAssigned.length;
  function opt(val, title, sub){
    return '<label style="display:flex;align-items:flex-start;gap:8px;padding:9px 10px;background:'+
      (current===val?'#eff6ff':'#f8fafc')+';border:1px solid '+(current===val?'#2563eb':'#e2e8f0')+
      ';border-radius:8px;margin-bottom:8px;cursor:pointer;font-size:13px;">'+
      '<input type="radio" name="oborot-report-opt" value="'+val+'" '+(current===val?'checked':'')+' style="margin-top:2px;">'+
      '<span><b>'+title+'</b><br><span style="font-size:11px;color:#64748b;">'+sub+'</span></span>'+
      '</label>';
  }

  var html = '<div class="bov open" id="oborot-modal-ov" onclick="if(event.target===this)closeOborotModal()">' +
    '<div class="bmod" style="width:420px;">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">' +
    '<div style="font-size:15px;font-weight:700;">💰 Вечерен оборот — '+esc(userName)+'</div>' +
    '<button onclick="closeOborotModal()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button>' +
    '</div>' +
    '<div style="font-size:12px;color:#64748b;margin-bottom:12px;">Имейлът тръгва всеки ден в 20:45.</div>' +
    opt('', 'Не получава', 'Не влиза в списъка с получатели.') +
    opt('all', 'Всички обекти', 'Един имейл с оборота на всичките 18 обекта.') +
    opt('assigned', 'Своите обекти', 'Един имейл само с обектите от „Назначени магазини".' +
      (noAssigned ? ' <b style="color:#d97706;">Този потребител няма зачислени обекти.</b>' : '')) +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">' +
    '<button onclick="closeOborotModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button onclick="submitOborotReport()" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">Запази</button>' +
    '</div></div></div>';
  document.body.insertAdjacentHTML('beforeend', html);
}

function closeOborotModal(){
  var ov = document.getElementById('oborot-modal-ov');
  if (ov) ov.remove();
  _oborotEditUserId = null;
  _oborotEditUserName = null;
  _oborotEditAssigned = [];
}

function submitOborotReport(){
  var el = document.querySelector('input[name="oborot-report-opt"]:checked');
  var val = el ? el.value : '';
  /* ПРАЗЕН НИЗ НЕ СТАВА: users_oborot_report_chk допуска само NULL, 'all' или
     'assigned' — '' би върнало 400 от базата. */
  var payload = {oborot_report: val ? val : null};
  var warn = (val==='assigned') && !_oborotEditAssigned.length;
  var uid = _oborotEditUserId, uname = _oborotEditUserName;

  adminUsers('update', uid, payload).then(function(res){
    if(!res.ok){ toast('Грешка при запис: '+sbErrMsg(res),'#dc2626'); return; }
    /* Кой получава финансов отчет е промяна, която трябва да оставя следа. */
    logAudit('user_oborot_report_changed',{details:{target_user_id:uid,target_user_name:uname,value:payload.oborot_report}});
    closeOborotModal();
    /* Предупреждението не блокира записа, но е ПОСЛЕДНОТО съобщение — иначе
       зеленият toast го припокрива и човекът не разбира, че няма да получи
       нищо (edge функцията го отчита като no_assigned_stores). */
    if(warn) toast('Този потребител няма зачислени обекти и няма да получи имейл.','#d97706');
    else toast('✅ '+(payload.oborot_report ? oborotReportLabel(payload.oborot_report) : 'Не получава оборота'));
    loadUsersAdmin();
  });
}

function deleteUser(id, email){
  if(!confirm('Изтрий потребител:\n'+email+'\n\nТова действие е необратимо!'))return;
  adminUsers('delete', id).then(function(res){
    if(!res.ok){
      console.error('deleteUser: потребителят НЕ беше изтрит',id,email,res.error);
      toast('⚠️ Потребителят НЕ беше изтрит: '+sbErrMsg(res),'#dc2626');
      loadUsersAdmin(); return;
    }
    /* Точно тук е капанът с RLS: ако някой включи RLS върху users без DELETE
       политика, PostgREST връща 204 с нула изтрити реда и старият код казваше
       "изтрит". Виж docs/PATTERNS.md, "Спящи RLS политики". */
    if(res.count===0){
      toast('Нямаше какво да се изтрие — списъкът е опреснен','#64748b');
      loadUsersAdmin(); return;
    }
    logAudit('user_deleted',{details:{target_user_id:id,target_email:email}});
    /* reportableStoresCache се строи от users — ако това е бил последният
       акаунт на даден обект, знаменателят на бройките в Бюлетина трябва да
       падне веднага, а не при следващото презареждане на страницата. */
    invalidateStoreCaches();
    toast('✓ Потребителят е изтрит');
    loadUsersAdmin();
  });
}

/* ══════════════════════════════════════════
   ПОТРЕБИТЕЛИ — МОДАЛ ДОБАВЯНЕ / РЕДАКТИРАНЕ
══════════════════════════════════════════ */

var _userEditId = null; /* null = нов, string = редактиране */

function openUserModal(id){
  _userEditId = id || null;
  /* Обектите идват от таблица stores (loadAllStores, общ кеш в shared.js) —
     същият източник като openRestrictionModal. Досега тук стоеше ръчен списък,
     който изостана: нямаше „Сервиз Троян" и „Пазарджик", а нов обект от
     Администрация → Магазини не се появяваше, докато някой не пипне кода. */
  var storesP=loadAllStores();
  /* Зареди данните ако е редактиране */
  if(_userEditId){
    Promise.all([
      sbGet('users','id=eq.'+_userEditId+'&select=id,email,display_name,store_name,role,active,is_regional'),
      storesP
    ]).then(function(r){
      var u=Array.isArray(r[0])&&r[0][0]?r[0][0]:{};
      _renderUserModal(u, r[1]);
    });
  } else {
    /* Нов колега: модалът се показва ВЕДНАГА (с кеша или резервата), а
       списъкът се допълва, когато stores дойде — без да губи избраното. */
    _renderUserModal({}, typeof allStoresCache!=='undefined'?allStoresCache:null);
    storesP.then(function(list){
      var sel=document.getElementById('um-store');
      if(!sel)return;
      var cur=sel.value;
      sel.innerHTML=userModalStoreOptionsHtml(userModalStoreOptions(list, cur), cur);
    });
  }
}

/* Резерва, ако таблица stores не се зареди — иначе в падащия списък би
   останал само текущият обект. */
var USER_MODAL_STORES_FALLBACK=['Централен офис','Кърджали','Раднево','Враца','Троян','Сервиз Троян','Дупница','Гоце Делчев','Петрич',
  'Силистра','Добрич','Шумен','Търговище','Сливен','Габрово','Севлиево','Пирдоп',
  'Карлово','Козлодуй','Монтана','Пазарджик','Логистичен склад Добрич','Логистичен склад Търговище'];

/* Обектите за падащия списък: „Централен офис" първи (досегашното
   подразбиране за нов колега), после останалите по азбучен ред.
   ТЕКУЩИЯТ store_name влиза ВИНАГИ. Липсваше ли в списъка, <select>
   показваше първата опция и „Запази" тихо местеше колегата в ЦО. */
function userModalStoreOptions(list, current){
  var base=(Array.isArray(list)&&list.length?list:USER_MODAL_STORES_FALLBACK).filter(function(s){return !!s;});
  var rest=base.filter(function(s){return s!==CENTRAL_OFFICE;})
    .filter(function(s,i,a){return a.indexOf(s)===i;})
    .sort(function(a,b){return a.localeCompare(b,'bg');});
  var out=[CENTRAL_OFFICE].concat(rest);
  if(current && out.indexOf(current)<0) out.push(current);
  return out;
}
function userModalStoreOptionsHtml(stores, current){
  return stores.map(function(s){
    return '<option value="'+escAttr(s)+'"'+(current===s?' selected':'')+'>'+esc(s)+'</option>';
  }).join('');
}

function _renderUserModal(u, storeList){
  /* Премахни стар модал ако има */
  var old=document.getElementById('user-modal-ov');
  if(old && typeof old.remove==='function')old.remove();

  var isEdit=!!_userEditId;
  var roles=['admin','accounting','logistics','manager','sklad','kasa','supply','marketing','info','user','controlling','trz'];
  var stores=userModalStoreOptions(storeList, u.store_name);

  var html=
    '<div class="bov open" id="user-modal-ov" onclick="if(event.target===this)closeUserModal()">'+
    '<div class="bmod" style="width:460px;">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:18px;">'+
    '<div style="font-size:15px;font-weight:700;color:#0f172a;">'+(isEdit?'✏️ Редактирай колега':'+ Добави колега')+'</div>'+
    '<button onclick="closeUserModal()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button>'+
    '</div>'+

    '<label class="fl">Имейл *</label>'+
    '<input class="fi" id="um-email" type="email" value="'+escAttrVal(u.email||'')+'" placeholder="name@temax.bg"'+(isEdit?' readonly style="background:#f8fafc;color:#64748b;"':'')+'>'+

    '<label class="fl">Имe (показвано)</label>'+
    '<input class="fi" id="um-name" value="'+escAttrVal(u.display_name||'')+'" placeholder="напр. А. Димитрова">'+

    '<label class="fl">Роля *</label>'+
    '<select class="fi" id="um-role">'+
      roles.map(function(r){
        return '<option value="'+r+'"'+(u.role===r?' selected':'')+'>'+esc(userRoleLabel(r))+'</option>';
      }).join('')+
    '</select>'+

    /* Признакът за длъжност стои ДО ролята, защото дълго време се
       подразбираше от нея — групата „Регионален (по магазин)" в Бюлетина се
       пълнеше от role=accounting и грешеше в двете посоки. Отметката е
       независима: регионален може да е с всяка роля.
       Показва се САМО при редакция. При създаване anon няма INSERT право
       върху колоната (виж users-is-regional-schema.sql), тоест отметка тук
       би се загубила мълчаливо — по-честно е да я няма и админът да отвори
       новия колега за редакция. */
    (isEdit
      ? '<div style="display:flex;align-items:center;gap:8px;margin-top:10px;">'+
        '<input type="checkbox" id="um-regional" '+(u.is_regional?'checked':'')+' style="width:16px;height:16px;cursor:pointer;">'+
        '<label for="um-regional" style="font-size:13px;color:#475569;cursor:pointer;">Регионален мениджър</label>'+
        '</div>'
      : '')+

    '<label class="fl">Магазин / Офис</label>'+
    '<select class="fi" id="um-store">'+
      userModalStoreOptionsHtml(stores, u.store_name)+
    '</select>'+

    '<label class="fl">'+(isEdit?'Нова парола (остави празно = без промяна)':'Парола *')+'</label>'+
    '<div style="position:relative;">'+
    '<input class="fi" id="um-pass" type="password" placeholder="'+(isEdit?'••••••••':'минимум 4 символа')+'" style="padding-right:40px;">'+
    '<button type="button" onclick="_togglePassVis()" style="position:absolute;right:10px;top:50%;transform:translateY(-50%);border:none;background:none;cursor:pointer;font-size:16px;color:#94a3b8;" id="um-eye">👁</button>'+
    '</div>'+

    '<div style="display:flex;align-items:center;gap:8px;margin-top:12px;">'+
    '<input type="checkbox" id="um-active" '+(u.active===false?'':'checked')+' style="width:16px;height:16px;cursor:pointer;">'+
    '<label for="um-active" style="font-size:13px;color:#475569;cursor:pointer;">Активен акаунт</label>'+
    '</div>'+

    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:20px;">'+
    '<button onclick="closeUserModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:8px 18px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button onclick="submitUserModal()" style="border:none;background:#0f172a;color:#fff;border-radius:8px;padding:8px 18px;font-size:13px;font-weight:600;cursor:pointer;">'+(isEdit?'💾 Запази':'➕ Добави')+'</button>'+
    '</div>'+
    '</div></div>';

  document.body.insertAdjacentHTML('beforeend', html);
}

function _togglePassVis(){
  var inp=document.getElementById('um-pass');
  var eye=document.getElementById('um-eye');
  if(!inp)return;
  inp.type=inp.type==='password'?'text':'password';
  if(eye)eye.textContent=inp.type==='password'?'👁':'🙈';
}

function closeUserModal(){
  var ov=document.getElementById('user-modal-ov');
  if(ov && typeof ov.remove==='function')ov.remove();
  _userEditId=null;
}

function submitUserModal(){
  var email=(document.getElementById('um-email').value||'').trim().toLowerCase();
  var name=(document.getElementById('um-name').value||'').trim();
  var role=document.getElementById('um-role').value;
  var store=document.getElementById('um-store').value;
  var pass=(document.getElementById('um-pass').value||'').trim();
  var active=document.getElementById('um-active').checked;

  if(!email){toast('Въведи имейл','#dc2626');return;}
  if(!role){toast('Избери роля','#dc2626');return;}
  if(!_userEditId&&!pass){toast('Въведи парола','#dc2626');return;}

  var data={
    display_name: name||email.split('@')[0],
    role: role,
    store_name: store,
    active: active
  };
  if(!_userEditId) data.email=email;
  /* Само при редакция: колоната е без INSERT грант за anon, а и полето го
     няма в модала за нов колега. Четем от DOM-а, за да не се подава при
     създаване дори ако някой добави чекбокса там. */
  if(_userEditId){
    var regEl=document.getElementById('um-regional');
    if(regEl) data.is_regional=!!regEl.checked;
  }

  var editingId=_userEditId; /* запазваме преди closeUserModal() да го нулира */

  function afterPassword(){
    /* И при създаване, и при редакция: reportableStoresCache се строи от
       users, тоест първият акаунт за обект без такъв (напр. Пазарджик) го
       добавя към знаменателя в Бюлетина, а смяна на store_name може да го
       извади. Без това числата остават стари до презареждане на страницата
       и изглежда, че „новият обект не се брои". */
    invalidateStoreCaches();
    toast('✅ '+(editingId?'Записано!':'Колегата е добавен!'));
    closeUserModal();
    loadUsersAdmin();
  }

  if(editingId){
    adminUsers('update', editingId, data).then(function(res){
      if(!res.ok){toast('Грешка при запис','#dc2626');return;}
      logAudit('user_edited',{details:{target_user_id:editingId,target_email:email,role:role,store_name:store,active:active,is_regional:data.is_regional}});
      if(pass){
        setUserPassword(editingId,pass,function(ok,msg){
          if(ok) logAudit('user_password_changed_by_admin',{details:{target_user_id:editingId,target_email:email}});
          else toast('⚠️ Записано, но паролата НЕ бе сменена: '+(msg||''),'#d97706');
          afterPassword();
        });
      } else afterPassword();
    });
  } else {
    /* admin-users връща само id-то на новия ред (за паролата). Функцията чете
       обратно единствено id — никога users.*, тоест скритите колони не
       участват и при затегнати права. */
    adminUsers('create', null, Object.assign({email:email},data)).then(function(res){
      if(!res.ok||!res.id){toast('Грешка при запис','#dc2626');return;}
      var newId=res.id;
      logAudit('user_added',{details:{target_user_id:newId,target_email:email,role:role,store_name:store,active:active}});
      setUserPassword(newId,pass,function(ok,msg){
        if(ok) logAudit('user_password_changed_by_admin',{details:{target_user_id:newId,target_email:email}});
        else toast('⚠️ Колегата е добавен, но паролата НЕ бе зададена: '+(msg||''),'#d97706');
        afterPassword();
      });
    });
  }
}

/* Записите в users минават през едж функцията admin-users с админския
   пропуск (етап 3), не директно през PostgREST с публичния ключ. Формата на
   резултата е като на sbPatch/sbDelete ({ok, status, error:{message}}), за да
   работят sbErrMsg и извикващите както досега; плюс id (create) и count.
   delete, засегнал 0 реда, функцията връща като 404 — тук той става
   {ok:true, count:0}, тоест deleteUser си пази неутралния изход. */
function adminUsers(action, id, fields, extra){
  var url=SB_URL+'/functions/v1/admin-users';
  var body={session:currentSession, action:action};
  if(id) body.id=id;
  if(fields) body.fields=fields;
  if(extra) for(var k in extra) if(Object.prototype.hasOwnProperty.call(extra,k)) body[k]=extra[k];
  return fetch(url,{
    method:'POST',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+SB_KEY,'apikey':SB_KEY},
    body:JSON.stringify(body)
  }).then(function(r){
    return r.json().catch(function(){return null;}).then(function(d){
      if(r.ok && d && d.ok) return {ok:true, status:r.status, data:d, id:d.id||null, count:(typeof d.count==='number'?d.count:null)};
      if(action==='delete' && r.status===404) return {ok:true, status:404, data:d, count:0};
      return sbWriteFail('adminUsers',url+' ('+action+')',r.status,d);
    });
  }).catch(sbNetFail('adminUsers',url));
}

/* „🔄 Обнови всички“ (08.12.2026, portal-version-refresh) — вдига
   app_settings.portal_version през admin-users (само admin, бял списък от един
   ключ; стойността я слага сървърът). Отворените портали я хващат при
   следващата проверка (portalVersionCheck в shared.js, до 5 мин или при връщане
   към таба). Този таб приема новата стойност веднага — не се презарежда сам. */
function adminPortalVersionBump(){
  if(!roleCanSeeAdmin()) return;
  if(!confirm('Всички отворени портали ще се презаредят до 5 минути. Който има незаписана работа, ще види лента „Презареди“. Продължи?')) return;
  var btn=document.getElementById('portal-version-bump-btn');
  if(btn) btn.disabled=true;
  return adminUsers('portal_version_bump',null,null,{key:'portal_version'}).then(function(res){
    if(btn) btn.disabled=false;
    if(res&&res.ok&&res.data&&res.data.value){
      portalVersionLoaded=String(res.data.value);
      portalVersionShowLoaded();
      logAudit('portal_version_bump',{details:{portal_version:portalVersionLoaded}});
      toast('✓ Версията е вдигната — порталите ще се обновят до 5 минути.');
    } else {
      toast('Грешка: '+sbErrMsg(res),'#dc2626');
    }
  });
}

/* Хеширане на парола през Edge Function — таблицата users никога не получава чист текст оттук насетне */
function setUserPassword(userId,newPass,onDone){
  fetch(SB_URL+'/functions/v1/auth-set-password',{
    method:'POST',
    headers:{'Content-Type':'application/json','Authorization':'Bearer '+SB_KEY,'apikey':SB_KEY},
    body:JSON.stringify({user_id:userId,new_password:newPass,session:currentSession})
  }).then(function(r){return r.json().catch(function(){return{};});}).then(function(d){
    onDone(!!d.ok, d.message);
  }).catch(function(){onDone(false,'мрежова грешка');});
}

/* ══════════════════════════════════════════
   ОГРАНИЧЕНИЕ НА КЛИЕНТСКИ ЗАЯВКИ (период + складове/ЦО)
══════════════════════════════════════════ */

var adminRestrictions = [];

function loadRestrictionsAdmin(){
  sbGet('order_restrictions','order=start_date.desc').then(function(data){
    adminRestrictions = Array.isArray(data)?data:[];
    renderRestrictionsAdmin();
  }).catch(function(){
    var body=document.getElementById('restrictions-body');
    if(body) body.innerHTML='<div style="text-align:center;padding:16px;color:#dc2626;font-size:12px;">Грешка при зареждане.</div>';
  });
}

function renderRestrictionsAdmin(){
  var body=document.getElementById('restrictions-body'); if(!body)return;
  if(!adminRestrictions.length){
    body.innerHTML='<div style="text-align:center;padding:16px;color:#94a3b8;font-size:12px;">Няма зададени ограничения.</div>';
    return;
  }
  var todayStr=today();
  body.innerHTML=adminRestrictions.map(function(r){
    var stores=Array.isArray(r.restricted_stores)?r.restricted_stores:[];
    var isNow = r.active && (!r.start_date||todayStr>=r.start_date) && (!r.end_date||todayStr<=r.end_date);
    var statusBadge = !r.active
      ? '<span style="background:#f1f5f9;color:#94a3b8;padding:2px 8px;border-radius:20px;font-size:10px;font-weight:700;">Изключено</span>'
      : (isNow
        ? '<span style="background:#fee2e2;color:#991b1b;padding:2px 8px;border-radius:20px;font-size:10px;font-weight:700;">🔴 Активно СЕГА</span>'
        : '<span style="background:#eff6ff;color:#1e40af;padding:2px 8px;border-radius:20px;font-size:10px;font-weight:700;">⏳ Планирано</span>');
    return '<div style="border:1px solid #e2e8f0;border-radius:8px;padding:10px 12px;margin-bottom:8px;">'+
      '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">'+
        '<div>'+
          '<div style="font-size:12.5px;font-weight:600;margin-bottom:3px;">'+stores.map(function(s){return esc(s);}).join(', ')+'</div>'+
          '<div style="font-size:11px;color:#64748b;">'+fmtDate(r.start_date)+' — '+fmtDate(r.end_date)+(r.note?' · '+esc(r.note):'')+'</div>'+
        '</div>'+
        '<div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">'+
          statusBadge+
          '<button onclick="toggleRestrictionActive(\''+r.id+'\','+(!r.active)+')" style="border:1px solid #e2e8f0;background:#fff;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">'+(r.active?'⏸ Спри':'▶ Активирай')+'</button>'+
          '<button onclick="deleteRestriction(\''+r.id+'\')" style="border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">✕</button>'+
        '</div>'+
      '</div></div>';
  }).join('');
}

function openRestrictionModal(){
  sbGet('stores','order=name&select=name').then(function(data){
    var allStores=(Array.isArray(data)?data:[]).map(function(s){return s.name;});
    if(allStores.indexOf('Централен офис')<0) allStores.unshift('Централен офис');
    _renderRestrictionModal(allStores);
  });
}
function _renderRestrictionModal(allStores){
  var old=document.getElementById('restriction-modal-ov'); if(old)old.remove();
  var html='<div class="bov open" id="restriction-modal-ov" onclick="if(event.target===this)closeRestrictionModal()">'+
    '<div class="bmod" style="width:440px;max-height:88vh;overflow-y:auto;">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">'+
    '<div style="font-size:15px;font-weight:700;">🚫 Нова забрана на заявки</div>'+
    '<button onclick="closeRestrictionModal()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button>'+
    '</div>'+
    '<div style="font-size:11px;color:#94a3b8;text-transform:uppercase;font-weight:700;margin-bottom:6px;">Складове / ЦО, които не приемат заявки:</div>'+
    '<div id="restriction-store-list" style="max-height:220px;overflow-y:auto;border:1px solid #e2e8f0;border-radius:8px;padding:8px;margin-bottom:12px;">'+
    allStores.map(function(name){
      return '<label style="display:flex;align-items:center;gap:8px;padding:5px 4px;font-size:13px;cursor:pointer;">'+
        '<input type="checkbox" class="restriction-store-cb" value="'+esc(name)+'"> '+esc(name)+
        '</label>';
    }).join('')+
    '</div>'+
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,140px),1fr));gap:8px;margin-bottom:10px;">'+
    '<div><label class="fl">Начална дата *</label><input type="date" class="fi" id="restr-start" value="'+today()+'"></div>'+
    '<div><label class="fl">Крайна дата *</label><input type="date" class="fi" id="restr-end"></div>'+
    '</div>'+
    '<label class="fl">Бележка (незадължително)</label>'+
    '<input class="fi" id="restr-note" placeholder="напр. Годишна инвентаризация" style="margin-bottom:14px;">'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;">'+
    '<button onclick="closeRestrictionModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>'+
    '<button onclick="submitRestriction()" style="border:none;background:#dc2626;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">Запази забраната</button>'+
    '</div></div></div>';
  document.body.insertAdjacentHTML('beforeend', html);
}
function closeRestrictionModal(){
  var ov=document.getElementById('restriction-modal-ov'); if(ov)ov.remove();
}
function submitRestriction(){
  var stores=[].map.call(document.querySelectorAll('.restriction-store-cb:checked'),function(cb){return cb.value;});
  var start=document.getElementById('restr-start').value;
  var end=document.getElementById('restr-end').value;
  if(!stores.length){toast('Избери поне един склад/ЦО','#dc2626');return;}
  if(!start||!end){toast('Задай начална и крайна дата','#dc2626');return;}
  if(end<start){toast('Крайната дата трябва да е след началната','#dc2626');return;}
  /* Запис само през spravochnici-api (С1, 09.12.2026); active и created_by — от сървъра. */
  spravochniciApi('restriction_save',{fields:{
    restricted_stores:stores,
    start_date:start,
    end_date:end,
    note:document.getElementById('restr-note').value.trim()
  }}).then(function(res){
    if(res.busy)return;
    if(!res.ok){toast(sprErrText('Грешка при запис',res),'#dc2626');return;}
    toast('✅ Забраната е зададена!');
    closeRestrictionModal();
    loadRestrictionsAdmin();
  });
}
function toggleRestrictionActive(id,active){
  spravochniciApi('restriction_toggle',{id:id,active:active}).then(function(res){
    if(res.busy)return;
    if(!res.ok){toast(sprErrText('Грешка',res),'#dc2626');return;}
    loadRestrictionsAdmin();
  });
}
function deleteRestriction(id){
  if(!confirm('Изтрий тази забрана?'))return;
  spravochniciApi('restriction_delete',{id:id}).then(function(res){
    if(res.busy)return;
    if(!res.ok){toast(sprErrText('Грешка при изтриване',res),'#dc2626');return;}
    toast('✅ Изтрито!');
    loadRestrictionsAdmin();
  });
}

/* ══════════════════════════════════════════
   КАТАЛОГ АРТИКУЛИ (от SAP export) - автоматично зареждане на име по SAP код
══════════════════════════════════════════ */

function loadCatalogAdmin(){
  sbGet('product_catalog','select=sap_code&limit=1').then(function(){
    /* само за да проверим, че таблицата съществува; реалният брой - отделна заявка с count */
    fetch(API+'/product_catalog?select=sap_code',{method:'HEAD',headers:Object.assign({},H,{'Prefer':'count=exact'})}).then(function(res){
      var count=res.headers.get('content-range');
      var total=count?count.split('/')[1]:'?';
      renderCatalogAdmin(total);
    }).catch(function(){renderCatalogAdmin('?');});
  }).catch(function(){renderCatalogAdmin('?');});
  vkpLoadStat();
}
function renderCatalogAdmin(total){
  var body=document.getElementById('catalog-admin-body'); if(!body)return;
  body.innerHTML=
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px;">'+
    '<div style="font-size:13px;color:#374151;">📦 Общо артикули в каталога: <b>'+esc(total)+'</b></div>'+
    '<div style="display:flex;gap:8px;">'+
    '<button onclick="openAddCatalogItemModal()" style="border:1px solid #2563eb;background:#eff6ff;color:#2563eb;border-radius:8px;padding:6px 14px;font-size:12.5px;font-weight:600;cursor:pointer;">+ Добави артикул</button>'+
    '<button onclick="openCatalogImportModal()" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:6px 14px;font-size:12.5px;font-weight:600;cursor:pointer;">📤 Импортирай CSV/TSV</button>'+
    '</div></div>'+
    '<div style="display:flex;gap:8px;margin-bottom:8px;">'+
    '<input class="fi" id="catalog-search-inp" placeholder="Търси по SAP код или наименование..." style="flex:1;" onkeydown="if(event.key===\'Enter\')searchCatalog()">'+
    '<button onclick="searchCatalog()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:6px 16px;font-size:12.5px;cursor:pointer;">Търси</button>'+
    '</div>'+
    '<div id="catalog-search-results" style="font-size:12px;color:#94a3b8;">Въведи SAP код или част от име за търсене.</div>';
  renderVkpAdmin();
}
/* „💶 Цени VKP2“ — отделна карта в същия подтаб (27.12.2026); рисува се заедно с каталога. */
function renderVkpAdmin(){
  var body=document.getElementById('vkp-admin-body'); if(!body)return;
  body.innerHTML=
    (vkpCanUpload()
      ? '<div style="margin-bottom:10px;"><button id="vkp-btn" onclick="document.getElementById(\'vkp-file\').click()" style="border:none;background:#0f766e;color:#fff;border-radius:8px;padding:6px 14px;font-size:12.5px;font-weight:600;cursor:pointer;">💶 Цени (VKP2)</button>'+
        '<input type="file" id="vkp-file" accept=".xlsx,.xls" style="display:none;" onchange="vkpImportFile(this)"></div>'
      : '')+
    '<div id="vkp-stat" style="font-size:12px;color:#475569;margin-bottom:6px;">'+vkpStatText()+'</div>'+
    '<div id="vkp-progress" style="font-size:12px;color:#475569;margin-bottom:4px;"></div>'+
    '<div id="vkp-report">'+(vkpLastReport?vkpReportHtml(vkpLastReport):'')+'</div>';
}
function searchCatalog(){
  var q=(document.getElementById('catalog-search-inp').value||'').trim();
  var resultsEl=document.getElementById('catalog-search-results');
  if(!q){resultsEl.innerHTML='Въведи SAP код или част от име за търсене.';return;}
  resultsEl.innerHTML='⏳ Търсене...';
  var filter='or=(sap_code.ilike.*'+encodeURIComponent(q)+'*,product_name.ilike.*'+encodeURIComponent(q)+'*)&limit=30';
  sbGet('product_catalog',filter).then(function(data){
    var rows=Array.isArray(data)?data:[];
    if(!rows.length){resultsEl.innerHTML='<div style="padding:8px;color:#94a3b8;">Няма намерени артикули.</div>';return;}
    resultsEl.innerHTML='<div class="tbl-wrap tbl-compact tbl-auto"><table style="width:100%;border-collapse:collapse;font-size:12px;">'+
      '<tr style="color:#94a3b8;text-align:left;"><th style="padding:4px 6px;">SAP</th><th style="padding:4px 6px;">Наименование</th><th style="padding:4px 6px;">Мярка</th><th style="padding:4px 6px;"></th></tr>'+
      rows.map(function(r){
        return '<tr style="border-top:1px solid #f1f5f9;"><td style="padding:4px 6px;font-family:DM Mono,monospace;">'+esc(r.sap_code)+'</td>'+
          '<td style="padding:4px 6px;">'+esc(r.product_name)+'</td>'+
          '<td style="padding:4px 6px;">'+esc(r.default_unit||'—')+'</td>'+
          '<td style="padding:4px 6px;"><button data-sap="'+esc(r.sap_code)+'" onclick="deleteCatalogItem(this.dataset.sap)" style="border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:5px;padding:2px 7px;font-size:10px;cursor:pointer;">✕</button></td></tr>';
      }).join('')+
    '</table></div>';
  });
}
function openAddCatalogItemModal(){
  var old=document.getElementById('catalog-item-ov'); if(old)old.remove();
  var html='<div class="bov open" id="catalog-item-ov"><div class="bmod" style="width:380px;">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">'+
    '<div style="font-size:15px;font-weight:700;">+ Артикул в каталога</div>'+
    '<button onclick="document.getElementById(\'catalog-item-ov\').remove()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>'+
    '<label class="fl">SAP код *</label><input class="fi" id="ci-sap" style="margin-bottom:8px;">'+
    '<label class="fl">Наименование *</label><input class="fi" id="ci-name" style="margin-bottom:8px;">'+
    '<label class="fl">Мярка</label><select class="fi" id="ci-unit" style="margin-bottom:14px;">'+unitOptionsHtml('бр.')+'</select>'+
    '<button onclick="submitCatalogItem()" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:8px 16px;font-size:13px;font-weight:600;cursor:pointer;width:100%;">Запази</button>'+
    '</div></div>';
  document.body.insertAdjacentHTML('beforeend',html);
}
function submitCatalogItem(){
  var sap=document.getElementById('ci-sap').value.trim();
  var name=document.getElementById('ci-name').value.trim();
  var unit=document.getElementById('ci-unit').value;
  if(!sap||!name){toast('Попълни SAP код и наименование','#dc2626');return;}
  /* С2 (09.12.2026): през spravochnici-api — upsert по sap_code, updated_at от
     сървъра; двоен клик → втората заявка не тръгва (spravochniciApi). */
  spravochniciApi('catalog_item_save',{fields:{sap_code:sap,product_name:name,default_unit:unit}}).then(function(res){
    if(res.busy)return;
    if(!res.ok){toast(sprErrText('Грешка при запис',res),'#dc2626');return;}
    toast('✅ Запазено!');
    var ov=document.getElementById('catalog-item-ov'); if(ov)ov.remove();
    loadCatalogAdmin();
  });
}
function deleteCatalogItem(sap){
  if(!confirm('Изтрий артикул '+sap+' от каталога?'))return;
  spravochniciApi('catalog_item_delete',{sap_code:sap}).then(function(res){   /* С2: + audit_log на сървъра */
    if(res.busy)return;
    if(!res.ok){toast(sprErrText('Грешка',res),'#dc2626');return;}
    toast('✅ Изтрито!');
    searchCatalog();
    loadCatalogAdmin();
  });
}

/* ── Импорт/обновяване през CSV или TSV (SAP export) ── */
var CATALOG_COL_MAP={sap:'Материал',name:'Описание на Материал',unit:'БМЕ',category:'Група материали',ean:'EAN/UPC код'};
/* Стойностите са тези, които вече стоят в product_catalog.default_unit, и
   rvSapUnit (revaluation.js, RV_SAP_UNITS) ги превежда обратно в SAP единица.
   ККТ … M3 — изрично от 06.11.2026 (дотогава минаваха през toLowerCase със
   същия резултат). M3 е с ЛАТИНСКО M. */
var CATALOG_UNIT_MAP={'БР':'бр.','КАШ':'кашон','M2':'кв.м','M²':'кв.м','ЛМ':'л.м','ПАК':'пакет','ЧФТ':'чифт','КОМПЛ':'компл.',
  'ККТ':'ккт','БЛИ':'бли','КГ':'кг','КУТ':'кут','ТОП':'топ','РОЛ':'рол','ТОН':'тон','M3':'m3'};
function normalizeCatalogUnit(u){
  u=(u||'').trim().toUpperCase();
  return CATALOG_UNIT_MAP[u]||(u?u.toLowerCase():'бр.');
}
function parseDelimitedCatalog(text){
  /* Excel-ският "CSV UTF-8" запис добавя невидим BOM символ в самото начало
     на файла - ако не се премахне, "поврежда" името на ПЪРВАТА колона
     (напр. "Материал" се чете като "\uFEFFМатериал"), чупейки разпознаването. */
  if(text.charCodeAt(0)===0xFEFF) text=text.slice(1);
  /* Разпознаване на разделителя: табулация > точка-запетая (стандарт за SAP/
     европейски CSV износ, тъй като запетаята вече се ползва за десетичен
     знак в числата, напр. "0,230") > обикновена запетая, като последен fallback. */
  /* От 15.11.2026 разделителят се гадае по ЗАГЛАВНИЯ ред, не по целия файл —
     „;“ в описание в кавички при CSV със запетаи вече не обръща избора. */
  var head=text.split(/\r\n|\n/)[0]||'';
  var delim = head.indexOf('\t')>=0 ? '\t' : (head.indexOf(';')>=0 ? ';' : ',');
  var recs=parseDelimitedRecords(text,delim).filter(function(r){return r.join('').trim().length;});
  if(!recs.length)return [];
  var headers=recs[0].map(function(h){return h.trim();});
  var rows=[];
  for(var i=1;i<recs.length;i++){
    var cols=recs[i];
    var row={};
    headers.forEach(function(h,idx){row[h]=(cols[idx]||'').trim();});
    rows.push(row);
  }
  rows._detectedHeaders=headers; /* за диагностика, ако нищо не съвпадне */
  return rows;
}
/* CSV по RFC 4180 (15.11.2026): поле, което ЗАПОЧВА с ", е в кавички — вътре
   разделителят и новият ред не цепят, а "" е една кавичка. Кавичка в средата
   на поле без кавички (25/80") е буквална. Дотогава редът се цепеше по
   разделителя без кавички и описание като "Резервоар, за ... резервоари"
   изместваше колоните — 111 реда в product_catalog.default_unit с текст
   (claude/open/06-11-catalog-unit-garbage.md). Връща масив от записи (масиви). */
function parseDelimitedRecords(text,delim){
  var recs=[],rec=[],f='',i=0,n=text.length,q=false,start=true;
  while(i<n){
    var c=text.charAt(i);
    if(q){
      if(c==='"'){
        if(text.charAt(i+1)==='"'){f+='"';i+=2;continue;}
        q=false;i++;continue;
      }
      f+=c;i++;continue;
    }
    if(start&&c==='"'){q=true;start=false;i++;continue;}
    if(c===delim){rec.push(f);f='';start=true;i++;continue;}
    if(c==='\r'&&text.charAt(i+1)==='\n'){i++;continue;}
    if(c==='\n'||c==='\r'){rec.push(f);recs.push(rec);rec=[];f='';start=true;i++;continue;}
    f+=c;start=false;i++;
  }
  if(f.length||rec.length){rec.push(f);recs.push(rec);}
  return recs;
}
function openCatalogImportModal(){
  var old=document.getElementById('catalog-import-ov'); if(old)old.remove();
  var html='<div class="bov open" id="catalog-import-ov"><div class="bmod" style="width:440px;">'+
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">'+
    '<div style="font-size:15px;font-weight:700;">📤 Импорт от SAP export (CSV/TSV)</div>'+
    '<button onclick="document.getElementById(\'catalog-import-ov\').remove()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>'+
    '<div style="font-size:12px;color:#64748b;margin-bottom:12px;">Артикул със съществуващ SAP код се обновява; нов SAP код се добавя. Нищо не се трие автоматично.</div>'+
    '<input type="file" id="catalog-file-inp" accept=".csv,.tsv,.txt" style="margin-bottom:14px;">'+
    '<div id="catalog-import-progress" style="font-size:12px;color:#94a3b8;"></div>'+
    '<button onclick="startCatalogImport()" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:8px 16px;font-size:13px;font-weight:600;cursor:pointer;width:100%;margin-top:8px;">Започни импорт</button>'+
    '</div></div>';
  document.body.insertAdjacentHTML('beforeend',html);
}
var catalogImportBusy=false;   /* двоен клик на „Започни импорт“ → един импорт */
function startCatalogImport(){
  if(catalogImportBusy)return;
  var fileInp=document.getElementById('catalog-file-inp');
  var file=fileInp.files[0];
  if(!file){toast('Избери файл','#dc2626');return;}
  catalogImportBusy=true;
  var progEl=document.getElementById('catalog-import-progress');
  progEl.textContent='⏳ Четене на файла...';
  var reader=new FileReader();
  reader.onload=function(e){
    var rows=parseDelimitedCatalog(e.target.result);
    var mapped=rows.map(function(r){
      return {
        sap_code:(r[CATALOG_COL_MAP.sap]||'').trim(),
        product_name:(r[CATALOG_COL_MAP.name]||'').trim(),
        default_unit:normalizeCatalogUnit(r[CATALOG_COL_MAP.unit]),
        category:(r[CATALOG_COL_MAP.category]||'').trim()||null,
        ean_code:(r[CATALOG_COL_MAP.ean]||'').trim()||null
      };
    }).filter(function(x){return x.sap_code && x.product_name;});
    /* Де-дупликация по SAP код - ако файлът съдържа един и същ SAP код повече
       от веднъж (реален случай, установен в SAP износи), PostgreSQL хвърля
       грешка "ON CONFLICT DO UPDATE command cannot affect row a second time",
       когато дубликатите попаднат в една и съща партида (500 реда). Пазим
       ПОСЛЕДНОТО срещане на всеки код (обикновено най-актуалната версия). */
    var seen={};
    var deduped=[];
    mapped.forEach(function(x){
      if(seen.hasOwnProperty(x.sap_code)){
        deduped[seen[x.sap_code]]=x; /* заменя по-старото срещане с по-новото */
      } else {
        seen[x.sap_code]=deduped.length;
        deduped.push(x);
      }
    });
    var dupCount=mapped.length-deduped.length;
    mapped=deduped;
    if(!mapped.length){
      var foundHeaders=rows._detectedHeaders?rows._detectedHeaders.join(' | '):'(няма редове)';
      progEl.innerHTML='<span style="color:#dc2626;">Не бяха разпознати редове. Очаквани колони: "Материал"/"Описание на Материал".<br>Намерени в твоя файл: <b>'+esc(foundHeaders)+'</b></span>';
      catalogImportBusy=false;
      return;
    }
    if(dupCount>0) progEl.textContent='ℹ️ Открити '+dupCount+' дублирани SAP кода (пазено последното срещане). ';
    progEl.textContent+='⏳ Качване на 0 / '+mapped.length+'...';
    batchUpsertCatalog(mapped,function(done,total,errCount){
      progEl.textContent='⏳ Качване на '+done+' / '+total+(errCount?' ('+errCount+' партиди с грешка)':'')+'...';
    },function(errorCount,firstError,failedRows,failedParts){
      catalogImportBusy=false;
      if(errorCount>0){
        progEl.innerHTML='<span id="catalog-import-error" style="color:#dc2626;">⚠️ '+failedRows+' от '+mapped.length+' реда не са записани (порция '+esc((failedParts||[]).join(', '))+') — пусни импорта пак; повторното пускане само обновява. Провери конзолата (F12) за детайли.<br>Първа грешка: '+esc(String(firstError).slice(0,200))+'</span>';
        toast('⚠️ Импортът приключи с грешки - виж детайли','#dc2626');
      } else {
        progEl.innerHTML='<span id="catalog-import-done" style="color:#16a34a;">✅ Готово! Обработени '+mapped.length+' артикула.</span>';
        toast('✅ Каталогът е обновен!');
      }
      loadCatalogAdmin();
    });
  };
  reader.onerror=function(){catalogImportBusy=false;progEl.textContent='';toast('Файлът не може да се прочете','#dc2626');};
  reader.readAsText(file,'UTF-8');
}
/* С2 (09.12.2026, сесия spravochnici-s2): порциите по 500 минават през
   spravochnici-api (catalog_upsert_batch) — сървърът проверява admin, белия
   списък на колоните и сам дели порцията на две половини при statement
   timeout (57014; service_role е с 8 s, anon беше с 3 s). Отговорът казва
   колко са минали: 500 partial → written / failed от сървъра; друг отказ
   (400 / 403 / 401) → цялата порция е незаписана. Мрежов срив или 502–504 /
   546 (едж функцията не отговори) → същата порция още ВЕДНЪЖ (upsert-ът е
   повторяем), после — грешка. import_id е един за целия импорт; одитът е на
   сървъра при порция 1. onDone(errorCount, firstError, failedRows,
   failedParts): failedRows = брой реално НЕзаписани редове, failedParts —
   номерата на порциите с грешка (от 1). */
var CATALOG_BATCH=500;
function batchUpsertCatalog(rows,onProgress,onDone){
  var BATCH=CATALOG_BATCH;
  var i=0;
  var errorCount=0;
  var failedRows=0;
  var firstError=null;
  var failedParts=[];
  var importId=uuid4();
  var parts=Math.ceil(rows.length/BATCH);
  function send(batch,part,cb,tryNo){
    spravochniciApi('catalog_upsert_batch',{rows:batch,import_id:importId,part:part,parts:parts,total:rows.length}).then(function(res){
      if(res.ok){cb(null,0);return;}
      var d=res.data||{};
      var gw=!res.status||res.status===502||res.status===503||res.status===504||res.status===546;
      if(gw&&d.reason!=='partial'&&(tryNo||1)<2){
        console.warn('Каталог: порция '+part+' — '+(res.status||'мрежов срив')+', нов опит');
        send(batch,part,cb,2);return;
      }
      var failed=d.reason==='partial'&&typeof d.failed==='number'?d.failed:batch.length;
      cb((res.status||'мрежа')+': '+(d.message||'грешка'),failed);
    });
  }
  function advance(){
    i+=BATCH;
    onProgress(Math.min(i,rows.length),rows.length,errorCount);
    next();
  }
  function next(){
    if(i>=rows.length){onDone(errorCount,firstError,failedRows,failedParts);return;}
    var start=i, part=Math.floor(start/BATCH)+1;
    var batch=rows.slice(start,start+BATCH);
    send(batch,part,function(err,failed){
      if(err){
        errorCount++; failedRows+=failed; failedParts.push(part);
        if(!firstError)firstError='порция '+part+' — '+err;
        console.error('Каталог: порция '+part+' (редове '+start+'-'+(start+batch.length)+'), незаписани '+failed+':',err);
      }
      advance();
    });
  }
  next();
}

/* ── 💶 Продажни цени от SAP (VKP2) → product_catalog (06.11.2026, сесия sap-prices-vkp2) ──
   Решения на Тенчо 06.11: качва admin (Миглена Павлова, Цветелина Тенева,
   Тенчо Тенев) от тази карта; цените са в product_catalog (sale_price,
   sale_price_unit, sale_price_valid_from, sale_price_uploaded_at); пише се с
   публичния ключ, както имената.
   · колоните — по ИМЕ (VKP_COLS); липсва задължителна → грешка, нищо не се пише;
   · само „Вид условие“ = VKP0 (VKA0 и др. — не);
   · по материал — редът, валиден днес (Валиден от ≤ днес ≤ Валидна до); при
     няколко — с най-късно „Валиден от“ (при равенство — по-долният в файла);
     без валиден днес → не се пипа (брои се „без валидна цена днес“);
   · цена = Сума / Ценова единица;
   · запис през rpc/catalog_set_sale_prices — САМО UPDATE на ценовите колони
     на съществуващ sap_code; непознат материал НЕ се създава, брои се;
     от С2 (09.12.2026) функцията се вика САМО от spravochnici-api
     (catalog_prices_batch, admin, service ключ) — не от браузъра;
   · порции по VKP_BATCH, последователно, с прогрес; паднала порция се праща
     пак — до VKP_TRIES опита общо, с пауза VKP_RETRY_MS (04.12.2026, сесия
     vkp2-porcii-timeout: statement timeout 3s на anon); едва тогава → червено
     и брой незаписани, не „готово“. Повторът е безопасен: функцията само
     обновява по sap_code със същия p_uploaded_at.
   Нищо в портала още не показва цените (Минуси — следваща сесия). */
var VKP_COLS = { mat: 'Материал', sum: 'Сума', per: 'Ценова единица', unit: 'Единица на условие',
  from: 'Валиден от', to: 'Валидна до', kind: 'Вид условие' };
var VKP_KIND = 'VKP0';
var VKP_BATCH = 500;
var VKP_TRIES = 3;
var VKP_RETRY_MS = 1500;
var vkpBusy = false;
var vkpStat = null;          /* { at: ISO, n: брой от последното качване } | null */
var vkpLastReport = null;
function vkpCanUpload(){ return !!(currentUser && currentUser.role === 'admin'); }
function vkpPad(n){ return String(n).padStart(2, '0'); }
/* Дата от клетка → 'yyyy-mm-dd' | null: Date, сериен номер на Excel (вкл.
   31.12.9999 = 2958465), dd.mm.yyyy, yyyy-mm-dd. */
function vkpDate(v){
  if(v == null || v === '') return null;
  if(v instanceof Date && !isNaN(v.getTime())) return v.getFullYear() + '-' + vkpPad(v.getMonth() + 1) + '-' + vkpPad(v.getDate());
  if(typeof v === 'number' && isFinite(v) && v >= 1 && v <= 2958466){
    var d = new Date(Math.round((v - 25569) * 86400000));
    return String(d.getUTCFullYear()).padStart(4, '0') + '-' + vkpPad(d.getUTCMonth() + 1) + '-' + vkpPad(d.getUTCDate());
  }
  var s = String(v).trim(), m;
  if((m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/))) return m[3] + '-' + vkpPad(m[2]) + '-' + vkpPad(m[1]);
  if((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return m[1] + '-' + m[2] + '-' + m[3];
  return null;
}
/* Число от клетка: число; низ „1 234,56“ / „1.234,56“ / „12,5“ / „12.5“. */
function vkpNum(v){
  if(typeof v === 'number') return isFinite(v) ? v : NaN;
  var s = String(v == null ? '' : v).replace(/[\s ]/g, '');
  if(!s) return NaN;
  if(s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(s) ? parseFloat(s) : NaN;
}
function vkpCode(v){ return String(v == null ? '' : v).trim().replace(/\.0+$/, ''); }
function vkpHead(v){ return String(v == null ? '' : v).replace(/[\s ]+/g, ' ').trim().toLowerCase(); }
/* aoa (масив от редове) → { error } | { read, vkp0, rows: [{sap_code, price, unit, valid_from}], noValid, bad }.
   Чисто — без DOM и заявки. */
function vkpParse(aoa, todayISO){
  if(!Array.isArray(aoa) || !aoa.length) return { error: 'Файлът е празен' };
  var hi = -1, idx = {}, keys = Object.keys(VKP_COLS);
  for(var r = 0; r < Math.min(aoa.length, 15) && hi < 0; r++){
    var hdr = (aoa[r] || []).map(vkpHead);
    if(hdr.indexOf(vkpHead(VKP_COLS.mat)) >= 0 && hdr.indexOf(vkpHead(VKP_COLS.kind)) >= 0){
      hi = r;
      keys.forEach(function(k){ idx[k] = hdr.indexOf(vkpHead(VKP_COLS[k])); });
    }
  }
  if(hi < 0) return { error: 'Не е намерен ред със заглавия „' + VKP_COLS.mat + '“ и „' + VKP_COLS.kind + '“' };
  var miss = keys.filter(function(k){ return idx[k] < 0; }).map(function(k){ return VKP_COLS[k]; });
  if(miss.length) return { error: 'Липсва колона: ' + miss.join(', ') };
  var out = { read: 0, vkp0: 0, rows: [], noValid: 0, bad: 0 };
  var best = {}, seen = {}, order = [];
  for(var i = hi + 1; i < aoa.length; i++){
    var row = aoa[i];
    if(!row || !row.some(function(c){ return c !== '' && c != null; })) continue;
    out.read++;
    if(String(row[idx.kind] == null ? '' : row[idx.kind]).trim().toUpperCase() !== VKP_KIND) continue;
    out.vkp0++;
    var mat = vkpCode(row[idx.mat]), from = vkpDate(row[idx.from]), to = vkpDate(row[idx.to]);
    var sum = vkpNum(row[idx.sum]), per = vkpNum(row[idx.per]);
    if(!mat || !from || !to || !isFinite(sum) || !(per > 0)){ out.bad++; continue; }
    if(!seen[mat]){ seen[mat] = 1; order.push(mat); }
    if(from > todayISO || to < todayISO) continue;
    var cur = best[mat];
    if(cur && cur.valid_from > from) continue;
    best[mat] = { sap_code: mat, price: Math.round(sum / per * 1e6) / 1e6,
      unit: String(row[idx.unit] == null ? '' : row[idx.unit]).trim() || null, valid_from: from };
  }
  order.forEach(function(m){ if(best[m]) out.rows.push(best[m]); else out.noValid++; });
  return out;
}
function vkpWithXlsx(cb){
  if(window.XLSX){ cb(); return; }
  var sc = document.createElement('script');
  sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
  sc.onload = cb;
  sc.onerror = function(){ toast('Грешка при зареждане на SheetJS', '#dc2626'); };
  document.head.appendChild(sc);
}
function vkpImportFile(input){
  var f = input && input.files && input.files[0];
  if(!f) return;
  input.value = '';
  if(!vkpCanUpload()){ toast('Цените качва само admin', '#dc2626'); return; }
  var prog = document.getElementById('vkp-progress');
  if(prog) prog.textContent = '⏳ Четене на файла...';
  vkpWithXlsx(function(){
    var rd = new FileReader();
    rd.onload = function(e){
      var aoa, t0 = Date.now();
      try {
        var wb = XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
        aoa = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: true });
      } catch(err){ vkpFail('Файлът не може да се прочете: ' + err.message); return; }
      vkpImportAoa(aoa, f.name, Date.now() - t0);
    };
    rd.readAsArrayBuffer(f);
  });
}
function vkpFail(msg){
  var prog = document.getElementById('vkp-progress');
  if(prog) prog.innerHTML = '<span id="vkp-error" style="color:#dc2626;font-weight:600;">⚠ ' + esc(msg) + ' — нищо не е записано.</span>';
  toast(msg + ' — нищо не е записано', '#dc2626');
}
/* Една порция → { ok, updated, unknown[] } | { ok:false, error }.
   meta = { import_id, part, parts, total } — за одита (сървърът го пише при part 1). */
function vkpPostBatch(rows, at, meta){
  meta = meta || {};
  return spravochniciApi('catalog_prices_batch', { rows: rows, uploaded_at: at, import_id: meta.import_id,
    part: meta.part, parts: meta.parts, total: meta.total }).then(function(res){
    var d = res.data || {};
    if(res.busy) return { ok: false, error: 'заявката вече тече' };
    if(!res.ok || typeof d.updated !== 'number') return { ok: false, error: (res.status || 'мрежа') + ': ' + (d.message || 'грешка') };
    return { ok: true, updated: d.updated, unknown: Array.isArray(d.unknown) ? d.unknown : [] };
  });
}
function vkpImportAoa(aoa, fileName, parseMs){
  if(!vkpCanUpload()){ toast('Цените качва само admin', '#dc2626'); return Promise.resolve(null); }
  if(vkpBusy) return Promise.resolve(null);
  var t0 = Date.now();
  var p = vkpParse(aoa, today());
  if(p.error){ vkpFail(p.error); return Promise.resolve({ error: p.error }); }
  var rep = { file: fileName || '', read: p.read, vkp0: p.vkp0, picked: p.rows.length, updated: 0, noValid: p.noValid,
    unknown: 0, unknownSample: [], bad: p.bad, failedRows: 0, failedBatches: 0, firstError: null,
    parseMs: (parseMs || 0) + (Date.now() - t0), writeMs: 0 };
  var prog = document.getElementById('vkp-progress');
  var at = new Date().toISOString(), i = 0, tw = Date.now();
  var meta = { import_id: uuid4(), parts: Math.ceil(p.rows.length / VKP_BATCH), total: p.rows.length };
  vkpBusy = true;
  var btn = document.getElementById('vkp-btn'); if(btn) btn.disabled = true;
  function paint(tryNo){
    if(prog) prog.textContent = '⏳ Цени: ' + Math.min(i, p.rows.length) + ' / ' + p.rows.length +
      (tryNo > 1 ? ' (повторен опит ' + tryNo + '/' + VKP_TRIES + ')' : '') +
      (rep.failedBatches ? ' (' + rep.failedBatches + ' порции с грешка)' : '') + '...';
  }
  function attempt(batch, tryNo){
    paint(tryNo);
    return vkpPostBatch(batch, at, { import_id: meta.import_id, part: Math.floor(i / VKP_BATCH) + 1, parts: meta.parts, total: meta.total }).then(function(res){
      if(res.ok || tryNo >= VKP_TRIES) return res;
      console.warn('VKP2: порция ' + i + '–' + (i + batch.length) + ', опит ' + tryNo + ' падна: ' + res.error);
      return new Promise(function(ok){ setTimeout(ok, VKP_RETRY_MS); }).then(function(){ return attempt(batch, tryNo + 1); });
    });
  }
  function step(){
    paint(1);
    if(i >= p.rows.length) return Promise.resolve();
    var batch = p.rows.slice(i, i + VKP_BATCH);
    return attempt(batch, 1).then(function(res){
      if(res.ok){
        rep.updated += res.updated;
        rep.unknown += res.unknown.length;
        res.unknown.forEach(function(c){ if(rep.unknownSample.length < 10) rep.unknownSample.push(c); });
      } else {
        rep.failedBatches++; rep.failedRows += batch.length;
        if(!rep.firstError) rep.firstError = 'порция ' + (Math.floor(i / VKP_BATCH) + 1) + ' — ' + res.error;
        console.error('VKP2: порция ' + i + '–' + (i + batch.length) + ' не е записана: ' + res.error);
      }
      i += VKP_BATCH;
      return step();
    });
  }
  return step().then(function(){
    rep.writeMs = Date.now() - tw;
    vkpBusy = false;
    var b = document.getElementById('vkp-btn'); if(b) b.disabled = false;
    vkpLastReport = rep;
    var pr = document.getElementById('vkp-progress');
    if(pr) pr.innerHTML = rep.failedRows
      ? '<span id="vkp-error" style="color:#dc2626;font-weight:600;">⚠ Незаписани ' + rep.failedRows + ' цени (' + rep.failedBatches + ' порции с грешка) — качи файла пак.</span>'
      : '<span id="vkp-done" style="color:#16a34a;font-weight:600;">✅ Готово — обновени ' + rep.updated + ' цени.</span>';
    var box = document.getElementById('vkp-report'); if(box) box.innerHTML = vkpReportHtml(rep);
    if(rep.failedRows) toast('⚠ Цените са записани частично — ' + rep.failedRows + ' незаписани', '#dc2626');
    else toast('✅ Цените са обновени: ' + rep.updated);
    vkpLoadStat();
    return rep;
  });
}
function vkpReportHtml(r){
  var line = function(id, label, val, red){ return '<div id="' + id + '"' + (red ? ' style="color:#dc2626;font-weight:600;"' : '') + '>' + label + ': <b>' + val + '</b></div>'; };
  return '<div class="vkp-report" style="font-size:12px;line-height:1.7;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:8px 12px;margin-bottom:10px;">' +
    '<div style="font-weight:700;">💶 ' + esc(r.file || 'VKP2') + '</div>' +
    line('vkp-r-read', 'Прочетени редове', r.read) +
    line('vkp-r-vkp0', 'VKP0', r.vkp0) +
    line('vkp-r-updated', 'Обновени цени', r.updated) +
    line('vkp-r-novalid', 'Без валидна цена днес', r.noValid) +
    line('vkp-r-unknown', 'Непознати материали (няма ги в каталога)', r.unknown + (r.unknownSample.length ? ' — ' + esc(r.unknownSample.join(', ')) + (r.unknown > r.unknownSample.length ? ', …' : '') : '')) +
    line('vkp-r-errors', 'Грешки', (r.bad ? r.bad + ' невалидни реда' : '0') + (r.failedRows ? ' · ' + r.failedRows + ' незаписани (' + esc(String(r.firstError || '').slice(0, 150)) + ')' : ''), !!(r.bad || r.failedRows)) +
    '<div style="color:#94a3b8;">Време: четене ' + (r.parseMs / 1000).toFixed(1) + ' сек · запис ' + (r.writeMs / 1000).toFixed(1) + ' сек</div>' +
    '</div>';
}
function vkpFmtAt(iso){
  var d = new Date(iso); if(isNaN(d.getTime())) return '';
  return vkpPad(d.getDate()) + '.' + vkpPad(d.getMonth() + 1) + '.' + d.getFullYear() + ' ' + vkpPad(d.getHours()) + ':' + vkpPad(d.getMinutes());
}
function vkpStatText(){
  if(!vkpStat) return '';
  return 'Цени: обновени ' + esc(vkpFmtAt(vkpStat.at)) + ', ' + vkpStat.n + ' артикула';
}
/* Последното качване: най-новото sale_price_uploaded_at и колко реда го носят. Тихо при грешка. */
function vkpLoadStat(){
  return sbGet('product_catalog', 'select=sale_price_uploaded_at&sale_price_uploaded_at=not.is.null&order=sale_price_uploaded_at.desc&limit=1', true).then(function(rows){
    var at = Array.isArray(rows) && rows[0] ? rows[0].sale_price_uploaded_at : null;
    if(!at){ vkpStat = null; vkpPaintStat(); return; }
    return fetch(API + '/product_catalog?select=sap_code&sale_price_uploaded_at=eq.' + encodeURIComponent(at),
      { method: 'HEAD', headers: Object.assign({}, H, { 'Prefer': 'count=exact' }) }).then(function(res){
      var cr = res.headers.get('content-range');
      vkpStat = { at: at, n: cr ? cr.split('/')[1] : '?' };
      vkpPaintStat();
    });
  }).catch(function(){ vkpStat = null; vkpPaintStat(); });
}
function vkpPaintStat(){ var el = document.getElementById('vkp-stat'); if(el) el.innerHTML = vkpStatText(); }

/* ══════════════════════════════════════════
   ИЗВЕСТИЯ ОТ БЮЛЕТИНА — теми, матрица, изключения
   Три таблици: notification_topics / notification_matrix /
   notification_overrides. Кронът (на всеки 15 мин) ги чете и вика едж
   функцията bulletin-notify — тя решава кой е просрочен, кой получава и
   как изглежда писмото. Тук САМО се задава какво пише в тях.

   Браузърът не праща известия и не смята получатели (CLAUDE.md т.14).
   Затова тук няма бутон „изпрати" и няма бутон „нова тема": тема без
   строител в edge функцията не прави нищо и би стояла мъртва в списъка.
══════════════════════════════════════════ */

var adminNotifTopics = [];
var adminNotifMatrix = [];
var adminNotifOverrides = [];
var adminNotifUsers = [];

var NOTIF_GROUPS = [
  { key: 'co',          label: 'ЦО' },
  { key: 'controlling', label: 'Контролинг' },
  { key: 'regional',    label: 'Регионален' },
  { key: 'owner',       label: 'Собственик' },
  { key: 'store',       label: 'Магазин' }
];
var NOTIF_CHANNEL_LABELS = { none: '—', email: 'Имейл', push: 'Push', both: 'Имейл + Push' };
var NOTIF_SCOPE_LABELS   = { all: 'всичко', own_stores: 'своите обекти', own_tasks: 'своите задачи' };
var NOTIF_MODE_LABELS    = { include: 'включва', exclude: 'изключва' };
var NOTIF_WEEKDAY_SHORT  = ['', 'пон', 'вт', 'ср', 'чет', 'пет', 'съб', 'нед'];
var NOTIF_DOW_LABELS = { mon:'понеделник', tue:'вторник', wed:'сряда', thu:'четвъртък', fri:'петък', sat:'събота', sun:'неделя' };
var NOTIF_DOW_ORDER  = ['mon','tue','wed','thu','fri','sat','sun'];

/* КОИ ТЕМИ ИМАТ СТРОИТЕЛ — И В КОЯ ЕДЖ ФУНКЦИЯ.
   notification_topics държи единайсет реда, а строител има за шест. Останалите
   се събуждат и връщат „Темата още не е реализирана в кода", тоест известието
   просто не излиза. Екранът трябва да го КАЗВА: иначе „Дневен отчет · спряна"
   изглежда като тема, която чака да я включиш.

   Списъкът пази ДВОЙКИ тема→функция, а не голи ключове. До 28.09.2026 беше гол
   масив и приемаше наум, че всичко се обслужва от bulletin-notify — а
   weekly_routed живее в send-routed-report (TOPIC_KEY там). Следствието беше
   живо: работеща тема (active=true, пращала на 21.09) излизаше приглушена, с
   бадж „още не е свързана с код" и със ЗАКЛЮЧЕН превключвател, тоест не можеше
   да се спре оттук — само направо в базата. Точно обратното на предназначението
   на екрана. Добавянето само на ключа щеше да поправи симптома и да остави
   модела, който ще сбърка при следващата едж функция.

   Второто предназначение на двойките е диагностика: когато тема мълчи, първият
   въпрос е в ЧИИ логове да се гледа. Затова името на функцията стои и на
   екрана, под ключа.

   Това е копие на два факта от два файла (IMPLEMENTED_TOPICS в bulletin-notify,
   TOPIC_KEY в send-routed-report) и се знае. Порталът няма как да прочете едж
   функция по време на изпълнение, а колона в базата би се разминала със същия
   успех. Менят се ЗАЕДНО — tests/admin-notifications.test.js чете и трите файла
   и пада при разминаване, включително ако fn сочи папка, която я няма. */
var NOTIF_IMPLEMENTED_TOPICS = [
  { key: 'overdue_tasks',         fn: 'bulletin-notify' },
  { key: 'today_deadlines',       fn: 'bulletin-notify' },
  { key: 'promo_expiring',        fn: 'bulletin-notify' },
  { key: 'deadline_passed',       fn: 'bulletin-notify' },
  { key: 'loading_lists_pending', fn: 'bulletin-notify' },
  { key: 'minus_unfilled',        fn: 'bulletin-notify' },
  { key: 'store_open_items',      fn: 'bulletin-notify' },
  { key: 'store_open_items_regional', fn: 'bulletin-notify' },
  { key: 'store_today_left',      fn: 'bulletin-notify' },
  { key: 'weekly_routed',         fn: 'send-routed-report' },
  /* when — собствен месечен крон; полетата за разписание на темата не го описват. */
  { key: 'patna_monthly',         fn: 'patna-monthly', when: '10-о число 09:00' },
  { key: 'patna_remind',          fn: 'patna-monthly', when: '1-во и 5-о число 09:00' }
];
/* Кой обслужва темата — низ или null. */
function notifTopicBuilderFn(key){
  for (var i=0;i<NOTIF_IMPLEMENTED_TOPICS.length;i++){
    if (NOTIF_IMPLEMENTED_TOPICS[i].key === key) return NOTIF_IMPLEMENTED_TOPICS[i].fn;
  }
  return null;
}
/* Договорът остава boolean — двата викащи в рендера и в превключвателя не се
   пипат. */
function notifTopicHasBuilder(key){ return !!notifTopicBuilderFn(key); }

function notifIsAdmin(){ return !!(currentUser && currentUser.role === 'admin'); }
/* От 18.10.2026 само admin — табът Администрация е само негов (shared.js). */
function notifCanSee(){ return !!(currentUser && currentUser.role === 'admin'); }

/* weekdays е int[] в базата. PostgREST го връща като масив, но огледалото и
   стари редове могат да дадат текстовия литерал '{1,2,3,4,5}'. */
function notifWeekdays(t){
  var w = t && t.weekdays;
  if (Array.isArray(w)) return w.map(Number).filter(function(n){ return n>=1 && n<=7; });
  if (typeof w === 'string' && w.length > 2) {
    return w.replace(/^{|}$/g,'').split(',').map(function(s){ return parseInt(s,10); })
      .filter(function(n){ return n>=1 && n<=7; });
  }
  return [];
}

function notifTimeText(t){
  var s = t && t.scheduled_time;
  return s ? String(s).slice(0,5) : '';
}

/* Разписанието на човешки език. Суровият масив [1,2,3,4,5] не казва нищо на
   човека, който трябва да реши дали темата тръгва в събота. */
function notifScheduleText(t){
  if (!t) return '—';
  var hm = notifTimeText(t);
  var own = NOTIF_IMPLEMENTED_TOPICS.filter(function(x){ return x.key === t.key && x.when; })[0];
  if (own) return own.when;
  if (t.schedule_type === 'manual') return 'само ръчно';
  if (t.schedule_type === 'weekly') {
    var d = NOTIF_DOW_LABELS[t.day_of_week] || 'без зададен ден';
    return hm ? d + ' ' + hm : d;
  }
  var days = notifWeekdays(t).sort(function(a,b){ return a-b; });
  var part;
  if (!days.length) part = 'без зададени дни';
  else if (days.length === 7) part = 'всеки ден';
  else if (days.join(',') === '1,2,3,4,5') part = 'всеки делник';
  else part = days.map(function(n){ return NOTIF_WEEKDAY_SHORT[n]; }).join(', ');
  return hm ? part + ' ' + hm : part;
}

/* „последно тръгнало". NULL е ВАЖЕН случай, не празнота: спряна или счупена
   тема изглежда точно като работеща, докато не се види, че не е тръгвала. */
function notifLastRunText(ts){
  if (!ts) return 'никога';
  var s = String(ts).replace(' ', 'T');
  if (/[+-]\d{2}$/.test(s)) s += ':00';
  var d = new Date(s);
  if (isNaN(d.getTime())) return String(ts);
  var p2 = function(n){ return (n < 10 ? '0' : '') + n; };
  var hm = p2(d.getHours()) + ':' + p2(d.getMinutes());
  var then = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  var now = new Date();
  var t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  var diff = Math.round((t0 - then) / 86400000);
  if (diff === 0) return 'днес ' + hm;
  if (diff === 1) return 'вчера ' + hm;
  return p2(d.getDate()) + '.' + p2(d.getMonth()+1) + ' ' + hm;
}

function notifStatusIsError(s){ return !!s && String(s).indexOf('ГРЕШКА') === 0; }

function notifTopicLabel(key){
  var t = adminNotifTopics.filter(function(x){ return x.key === key; })[0];
  return t ? t.label : key;
}

function loadNotificationsAdmin(){
  var card = document.getElementById('notif-admin-card');
  var repCard = document.getElementById('notif-reports-card');
  /* „🔔 Известия" и „📧 Отчети" са само за admin. Друга роля — нищо, без заявки. */
  var show = notifCanSee() ? '' : 'none';
  if (card) card.style.display = show;
  if (repCard) repCard.style.display = show;
  if (show) return;
  loadReportsAdmin();
  renderWhoGetsShell();   /* „📋 Справка: кой какво получава" — само бутон; данните при „Зареди" */
  Promise.all([
    /* Петте таблици „кой какво получава“ — само през notify-admin (ред и
       филтри се решават там: темите по sort_order,key; матрицата по
       topic_key,group_key; изключенията по user_email,topic_key;
       насрочените — най-новите първи). */
    naList('notification_topics'),
    naList('notification_matrix'),
    naList('notification_overrides'),
    /* Изричен select= — users никога не се чете със select=* от клиента. */
    sbGet('users','active=eq.true&order=display_name,email&select=id,email,display_name,active'),
    naList('notification_schedules')
  ]).then(function(res){
    adminNotifTopics    = Array.isArray(res[0]) ? res[0] : [];
    adminNotifMatrix    = Array.isArray(res[1]) ? res[1] : [];
    adminNotifOverrides = Array.isArray(res[2]) ? res[2] : [];
    adminNotifUsers     = Array.isArray(res[3]) ? res[3] : [];
    adminNotifSchedules = Array.isArray(res[4]) ? res[4] : [];
    renderNotifTopics();
    renderNotifMatrix();
    renderNotifOverrides();
    /* Заглавията са втора вълна заявки — стават ясни едва след като се знае
       кои записи са насрочени. Рендерът се вика СЛЕД тях, защото без
       заглавие всеки ред би твърдял „(изтрит запис)". */
    loadNotifScheduleTitles(adminNotifSchedules).then(renderNotifSchedules);
  });
}

/* ── Общи отчети (report_recipients) ─────────────────────────────────────
   Преместено от таб „Днес" на 15.09.2026: там стояха лентата „✉️ Тест на
   автоматичния репорт" (поле за имейл + 4 бутона) и панелът „📧 Получатели
   на общия репорт". Днес е табло за преглед; кой какво получава се решава тук,
   до матрицата.

   „Тест до мен" праща на currentUser.email — без поле за адрес. Преди полето
   беше с фиксиран ten.tenev@temax.bg и всеки натиснал пращаше на Тенчо.
   „📤 Изпрати сега" е само за admin. От 12.11.2026 Дневен и Седмичен (както
   Минуси от 28.10) викат самата send-scheduled-report — същите получатели като
   крона: общото писмо, регионалните, обхватите и управителите при 'on'.
   Потвърждението носи броя писма от {"recipients_only":true} на СЪЩАТА
   функция (adminReportSendDailyWeekly). Функцията няма проверка за часа (тя е
   в SQL на крона) — бутонът праща ИСТИНСКИТЕ писма в момента на клика. За
   Палети и Склад бутон няма — там праща само кронът.

   Бутонът „📬 Маршрутизация (тест)" (sendWeeklyReportRouted) беше махнат на
   02.09.2026 и не се връща — send-routed-report го върши по крон 16. */
var adminReportRecipients = null;   /* report_recipients (active) */
var adminReportRegional = [];       /* users.is_regional — за броя при Палети и Минуси */
var adminReportMinusStores = [];    /* app_settings.minus_stores — автоматичните получатели на Минуси */
var adminReportLogistics = [];      /* users.role=logistics — за броя при Склад */
var adminReportBusy = {};           /* 'test:daily' / 'send:weekly' → true, докато заявката тече */
var adminReportCron = null;         /* kind → ред от rpc/report_cron_schedule; null = не е прочетено */

/* Флаговете на получател — по един на отчет (report_recipients, 18.09.2026:
   pallets и warehouse до daily и weekly). Иконата в списъка е бутон, който
   превключва флага с PATCH; при добавяне — отметки. */
var ADMIN_RCPT_FLAGS = [
  { flag: 'daily',     icon: '📋', label: 'дневен',   def: true },
  { flag: 'weekly',    icon: '📊', label: 'седмичен', def: true },
  { flag: 'pallets',   icon: '🟫', label: 'палети',   def: false },
  { flag: 'warehouse', icon: '📦', label: 'склад',    def: false },
  /* „Минуси — повтарящи се артикули" (28.10.2026) */
  { flag: 'minus_multi', icon: '🔁', label: 'минуси', def: false }
];

/* schedule е РЕЗЕРВА: колоната „Разписание" се чете от cron.job през
   rpc/report_cron_schedule (само четене, 18.09.2026). Текстът тук се
   показва, само ако заявката се провали — с пояснение в title. */
var ADMIN_REPORTS = [
  { kind: 'daily',     label: '📋 Дневен',   schedule: 'всеки ден 21:00', test: 'sendDailyReportTest',     send: 'sendDailyReportNow' },
  { kind: 'weekly',    label: '📊 Седмичен', schedule: 'неделя 21:00',    test: 'sendWeeklyReportTest',    send: 'sendWeeklyReportNow' },
  { kind: 'pallets',   label: '🟫 Палети',   schedule: 'петък 18:00',     test: 'sendPalletsReportTest',   send: null },
  { kind: 'warehouse', label: '📦 Склад',    schedule: 'неделя 21:00',    test: 'sendWarehouseReportTest', send: null },
  /* „Изпрати сега" вика самата едж функция (sendMinusMultiReportNow в report.js). */
  { kind: 'minus_multi', label: '🔁 Минуси — повтарящи се', schedule: 'понеделник 11:00', test: 'sendMinusMultiReportTest', send: 'sendMinusMultiReportNow' }
];

function adminReportsCanSee(){ return notifCanSee(); }

function adminReportDef(kind){
  return ADMIN_REPORTS.filter(function(r){ return r.kind === kind; })[0] || null;
}

function loadReportsAdmin(){
  var body = document.getElementById('notif-reports-body'); if (!body) return;
  if (!adminReportsCanSee() || typeof loadReportRecipients !== 'function') {
    body.innerHTML = ''; body.style.display = 'none'; return;
  }
  body.style.display = '';
  Promise.all([
    new Promise(function(resolve){ loadReportRecipients(resolve); }),
    /* Изричен select= — users никога не се чете със select=* от клиента.
       Колоните са тези, които ползват reportPalletsRecipients и
       reportWarehouseRecipients (и send-scheduled-report). */
    sbGet('users','is_regional=eq.true&select=email,display_name,assigned_stores,active,is_regional'),
    sbGet('users','role=eq.logistics&select=email,display_name,store_name,role,active'),
    /* silent: провал → резервният текст, не червен toast. */
    sbGet('rpc/report_cron_schedule','',true),
    /* Минуси — регионалните получават по assigned_stores ∩ minus_stores
       (reportMinusMultiPlan, 06.11.2026). Правилото за списъка — като в minusi.js. */
    sbGet('app_settings','key=eq.minus_stores&select=value',true)
  ]).then(function(res){
    adminReportRecipients = Array.isArray(res[0]) ? res[0] : [];
    adminReportRegional   = Array.isArray(res[1]) ? res[1] : [];
    adminReportLogistics  = Array.isArray(res[2]) ? res[2] : [];
    var ms = Array.isArray(res[4]) && res[4][0] ? res[4][0].value : '';
    adminReportMinusStores = String(ms || '').split(',').map(function(x){ return x.trim(); }).filter(Boolean);
    var cron = Array.isArray(res[3]) ? res[3] : [];
    adminReportCron = {};
    cron.forEach(function(c){ if (c && c.kind) adminReportCron[c.kind] = c; });
    renderReportsAdmin();
  });
}

/* Броят е на същите хора, до които праща съответният път:
   Дневен/Седмичен — редовете с daily/weekly (до тях праща „Изпрати сега");
   Палети — reportPalletsRecipients (флаг pallets + регионалните);
   Склад — reportWarehouseRecipients (роля logistics + флаг warehouse),
   броят е на ХОРАТА (различни имейли), не на писмата — получател с флага
   получава по едно писмо за всеки склад. */
function adminReportCount(kind){
  var rc = adminReportRecipients || [];
  if (kind === 'daily')  return rc.filter(function(r){ return r.daily; }).length;
  if (kind === 'weekly') return rc.filter(function(r){ return r.weekly; }).length;
  if (kind === 'pallets') {
    if (typeof reportPalletsRecipients !== 'function') return 0;
    var p = reportPalletsRecipients(rc, adminReportRegional);
    return p.all.length + p.personal.length;
  }
  if (kind === 'warehouse') {
    if (typeof reportWarehouseRecipients !== 'function') return 0;
    var seenW = {};
    reportWarehouseRecipients(adminReportLogistics, rc).forEach(function(x){ seenW[String(x.email).trim().toLowerCase()] = 1; });
    return Object.keys(seenW).length;
  }
  /* Минуси — ръчните 🔁 + регионалните по обектите си (reportMinusMultiPlan, като
     крона). Броят е на получателите в плана; дали писмото тръгва към обхват без
     минуси за седмицата, решава кронът (reportMinusMultiShouldSend). */
  if (kind === 'minus_multi') return typeof reportMinusMultiPlan === 'function' ? reportMinusMultiPlan(rc, adminReportMinusStores, adminReportRegional).length : 0;
  return 0;
}

/* Ред от report_cron_schedule → „петък 18:00". dow е петото поле на cron:
   '*' = всеки ден, '0'..'6' (0 = неделя); друго (диапазон, списък) се
   показва сурово, вместо да се гадае. Спряното задание го казва. */
var ADMIN_CRON_DOW = ['неделя','понеделник','вторник','сряда','четвъртък','петък','събота'];
function adminCronLabel(c){
  if (!c || c.hour_sofia === null || c.hour_sofia === undefined) return null;
  var d = String(c.dow);
  var day = d === '*' ? 'всеки ден' : (/^[0-6]$/.test(d) ? ADMIN_CRON_DOW[+d] : 'cron „' + d + '"');
  var mm = (c.minute === null || c.minute === undefined) ? '??' : String(c.minute).padStart(2, '0');
  return day + ' ' + String(c.hour_sofia).padStart(2, '0') + ':' + mm + (c.active === false ? ' (спряно)' : '');
}

/* Минуси — автоматичните получатели (06.11.2026): регионалните, които
   reportMinusMultiPlan добавя или чийто обхват разширява. Само за четене —
   управляват се от профила (assigned_stores) и от app_settings.minus_stores. */
function adminMinusMultiAutoHtml(){
  if (adminReportRecipients === null || typeof reportMinusMultiPlan !== 'function') return '';
  var auto = reportMinusMultiPlan(adminReportRecipients, adminReportMinusStores, adminReportRegional)
    .filter(function(p){ return p.regional; });
  var h = '<div id="report-minus-auto" style="margin:0 0 12px;">' +
    '<div style="font-size:12px;font-weight:700;color:#0f172a;margin-bottom:6px;">🔁 Минуси — автоматични получатели</div>';
  if (!auto.length) return h + '<div style="font-size:11.5px;color:#94a3b8;">Няма регионален с обект в Минуси.</div></div>';
  h += '<div style="display:flex;flex-direction:column;gap:4px;">';
  auto.forEach(function(p){
    h += '<div class="report-minus-auto" data-email="' + esc(String(p.email).toLowerCase()) + '" style="display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;font-size:12px;color:#334155;background:#f8fafc;border:1px dashed #e2e8f0;border-radius:7px;padding:5px 9px;">' +
      '<span style="flex:1 1 140px;min-width:140px;">' + esc(p.name || p.email) + ' <span style="color:#94a3b8;">(' + esc(p.email) + ')</span></span>' +
      '<span style="color:#475569;">обекти: ' + esc(p.scoped ? p.stores.join(', ') : 'всички') + '</span>' +
      '<span class="report-minus-auto-note" style="color:#94a3b8;font-size:11px;">регионален — по обектите в профила</span>' +
      '</div>';
  });
  return h + '</div></div>';
}

function renderReportsAdmin(){
  var body = document.getElementById('notif-reports-body'); if (!body) return;
  if (!adminReportsCanSee()) { body.innerHTML = ''; body.style.display = 'none'; return; }
  var h = '<div style="font-size:11px;color:#94a3b8;text-transform:uppercase;font-weight:700;margin:16px 0 6px;">📧 Общи отчети</div>';
  h += '<div id="notif-reports-note" style="font-size:12px;color:#94a3b8;margin-bottom:8px;">Кой получава известията за задачи — матрицата в подтаб „Известия“. Кой получава общите отчети — този списък.</div>';

  var admin = notifIsAdmin();
  h += '<div class="tbl-wrap tbl-compact tbl-auto"><table><thead><tr><th>Отчет</th><th>Разписание</th><th>Получатели</th><th></th></tr></thead><tbody>';
  ADMIN_REPORTS.forEach(function(r){
    var n = adminReportRecipients === null ? '…' : String(adminReportCount(r.kind));
    h += '<tr id="report-row-' + r.kind + '">' +
      '<td style="font-weight:500;font-size:12px;">' + r.label + '</td>' +
      (function(){
        var live = adminReportCron ? adminCronLabel(adminReportCron[r.kind]) : null;
        return live
          ? '<td style="font-size:12px;" class="report-schedule" data-src="cron" title="От сървъра (cron.job), час по София">' + esc(live) + '</td>'
          : '<td style="font-size:12px;color:#94a3b8;" class="report-schedule" data-src="static" title="Не е прочетено от сървъра — показан е очакваният час">' + r.schedule + '</td>';
      })() +
      '<td style="font-size:12px;" class="report-count">' + n + '</td>' +
      '<td style="white-space:nowrap;">' +
        '<button onclick="adminReportTestClick(this,\'' + r.kind + '\')" style="border:1px solid #cbd5e1;background:#fff;color:#1E2761;border-radius:6px;padding:4px 10px;font-size:11.5px;font-weight:600;cursor:pointer;">Тест до мен</button>' +
        (admin && r.send
          ? ' <button onclick="adminReportSendClick(this,\'' + r.kind + '\')" style="border:none;background:#16a34a;color:#fff;border-radius:6px;padding:4px 10px;font-size:11.5px;font-weight:600;cursor:pointer;">📤 Изпрати сега</button>'
          : '') +
      '</td></tr>';
  });
  h += '</tbody></table></div>';
  h += '<div style="font-size:11px;color:#64748b;margin:6px 0 12px;line-height:1.7;">' +
    '„Тест до мен" праща на твоя имейл с „(тест)" в темата — данните към момента, не редовния отчет.<br>' +
    'Палети: отметнатите 🟫 + регионалните (за своите обекти). Склад: отметнатите 📦 (по писмо за всеки склад) + всеки потребител с роля „logistics" (за своя склад). Тях ги праща само кронът.<br>' +
    'Минуси — повтарящи се: отметнатите 🔁 + регионалните (за своите обекти, които са в Минуси); „Изпрати сега" пуска самата едж функция (като крона).<br>' +
    'Разписанието е от сървъра (час по София). Смяна — само през Claude Code: от браузъра сървърът не може да провери, че викащият е admin.<br>' +
    'В списъка долу: 📋 дневен · 📊 седмичен · 🟫 палети · 📦 склад · 🔁 минуси — натисни иконата, за да включиш или спреш отчета за този човек.' +
    '</div>';
  h += adminMinusMultiAutoHtml();

  /* Списъкът получатели — кодът е преместен от today.js без промяна в
     поведението (добавяне и ✕ без потвърждение, както беше). */
  var list = adminReportRecipients;
  h += '<div style="font-size:12px;font-weight:700;color:#0f172a;margin-bottom:6px;">Получатели на общия отчет</div>';
  if (list === null) {
    h += '<div style="font-size:11.5px;color:#94a3b8;margin-bottom:8px;">⏳ Зареждане...</div>';
  } else if (!list.length) {
    h += '<div style="font-size:11.5px;color:#94a3b8;margin-bottom:8px;">Няма добавени получатели.</div>';
  } else {
    h += '<div id="report-recipients-list" style="display:flex;flex-direction:column;gap:4px;margin-bottom:10px;">';
    list.forEach(function(r){
      /* flex-wrap + min-width на името (29.10.2026): на тесен екран „обекти: …"
         минава на нов ред, вместо да свие името до 0 px (323 px — само икони). */
      h += '<div class="report-recipient" style="display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;font-size:12px;color:#334155;background:#fff;border:1px solid #eef1f6;border-radius:7px;padding:5px 9px;">';
      h += '<span style="flex:1 1 140px;min-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(r.name||r.email) + ' <span style="color:#94a3b8;">(' + esc(r.email) + ')</span></span>';
      h += '<span style="white-space:nowrap;">' + ADMIN_RCPT_FLAGS.map(function(f){
        var on = !!r[f.flag];
        return '<button class="rcpt-flag" data-id="' + esc(r.id) + '" data-flag="' + f.flag + '" data-on="' + (on ? '1' : '0') + '"' +
          ' aria-pressed="' + (on ? 'true' : 'false') + '"' +
          ' title="' + f.label + ': ' + (on ? 'получава — натисни, за да спреш' : 'не получава — натисни, за да включиш') + '"' +
          ' onclick="adminToggleReportRecipientFlag(this.dataset.id,this.dataset.flag,this.dataset.on!=1)"' +
          ' style="border:none;background:none;cursor:pointer;font-size:13px;padding:0 2px;line-height:1;' +
          (on ? '' : 'opacity:.25;filter:grayscale(1);') + '">' + f.icon + '</button>';
      }).join('') + '</span>';
      h += adminRecipientScopeHtml(r, admin);
      h += '<button onclick="adminDeleteReportRecipient(\'' + esc(r.id) + '\')" style="border:none;background:none;color:#dc2626;cursor:pointer;font-size:13px;line-height:1;">✕</button>';
      h += '</div>';
    });
    h += '</div>';
  }
  h += '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">';
  h += '<input id="admin-rcpt-name" placeholder="име" style="width:100px;font-size:11.5px;border:1px solid #e2e8f0;border-radius:6px;padding:5px 8px;">';
  h += '<input id="admin-rcpt-email" placeholder="имейл" style="flex:1;min-width:140px;font-size:11.5px;border:1px solid #e2e8f0;border-radius:6px;padding:5px 8px;">';
  ADMIN_RCPT_FLAGS.forEach(function(f){
    h += '<label style="font-size:11px;color:#64748b;display:flex;align-items:center;gap:3px;"><input id="admin-rcpt-' + f.flag + '" type="checkbox"' + (f.def ? ' checked' : '') + ' style="margin:0;">' + f.label + '</label>';
  });
  h += '<button onclick="adminAddReportRecipient()" style="border:none;background:#1E2761;color:#fff;border-radius:6px;padding:5px 12px;font-size:11.5px;font-weight:600;cursor:pointer;">+ Добави</button>';
  h += '</div>';
  body.innerHTML = h;
}

function adminAddReportRecipient(){
  var nameEl = document.getElementById('admin-rcpt-name');
  var emailEl = document.getElementById('admin-rcpt-email');
  if (!emailEl) return;
  var email = emailEl.value.trim();
  if (!email) { toast('Въведи имейл','#dc2626'); return; }
  var flags = {};
  ADMIN_RCPT_FLAGS.forEach(function(f){ var el = document.getElementById('admin-rcpt-' + f.flag); flags[f.flag] = !!(el && el.checked); });
  addReportRecipient(nameEl.value.trim(), email, flags, function(ok){
    if (ok) { toast('✅ Добавен получател'); loadReportsAdmin(); }
    else toast('❌ Грешка при добавяне','#dc2626');
  });
}
/* Клик върху иконата на флаг — един PATCH само с този флаг. Докато тече,
   второ натискане на същата икона не праща втора заявка. */
function adminToggleReportRecipientFlag(id, flag, value){
  var key = 'flag:' + id + ':' + flag;
  if (adminReportBusy[key] || typeof setReportRecipientFlag !== 'function') return;
  var def = ADMIN_RCPT_FLAGS.filter(function(f){ return f.flag === flag; })[0];
  if (!def) return;
  adminReportBusy[key] = true;
  setReportRecipientFlag(id, flag, value, function(ok){
    adminReportBusy[key] = false;
    if (ok) { toast(def.icon + ' ' + def.label + ': ' + (value ? 'включен' : 'спрян')); loadReportsAdmin(); }
    else toast('❌ Грешка при запис','#dc2626');
  });
}
/* ═══ ОБХВАТ НА ПОЛУЧАТЕЛЯ (report_recipients.scope_stores, 29.10.2026) ═══
   На реда, след иконите: „обекти: всички" (NULL) или имената. За admin
   текстът е бутон → модал „Всички обекти" + отметки по обект (stores);
   за всеки друг е само текст. Записът — setReportRecipientScope (report.js):
   „Всички" → null, иначе непразен масив; 0 отметнати не се записва (за
   „Минуси — повтарящи се" {} значи „никакви обекти", за дневния — „пълен");
   същото → само затваряне. Смисълът по отчет е в бележката на модала. */
var ADMIN_SCOPE_SHOW = 3;          /* имена в реда; останалите — „…" и title */
var adminScopeStores = null;       /* имената от stores — веднъж на сесия */
var adminScopeEditId = null;

function adminRecipientScopeOf(r){
  return (r && Array.isArray(r.scope_stores)) ? r.scope_stores.filter(Boolean) : null;
}
function adminRecipientScopeText(r){
  var sc = adminRecipientScopeOf(r);
  if (!sc) return { text: 'обекти: всички', title: 'Без ограничение по обект' };
  if (!sc.length) return { text: 'обекти: няма', title: 'Празен обхват' };
  var shown = sc.slice(0, ADMIN_SCOPE_SHOW).join(', ') + (sc.length > ADMIN_SCOPE_SHOW ? ', …' : '');
  return { text: 'обекти: ' + shown, title: sc.join(', ') };
}
function adminRecipientScopeHtml(r, admin){
  var t = adminRecipientScopeText(r);
  var css = 'font-size:11px;color:#475569;white-space:nowrap;max-width:220px;overflow:hidden;text-overflow:ellipsis;';
  if (!admin) return '<span class="rcpt-scope" data-id="' + esc(r.id) + '" title="' + esc(t.title) + '" style="' + css + '">' + esc(t.text) + '</span>';
  return '<button type="button" class="rcpt-scope" data-id="' + esc(r.id) + '" title="' + esc(t.title) + ' — натисни, за да смениш"' +
    ' onclick="adminOpenRecipientScope(this.dataset.id)"' +
    ' style="' + css + 'border:none;background:none;cursor:pointer;padding:0 2px;text-decoration:underline dotted;">' + esc(t.text) + '</button>';
}
function adminScopeOverlay(){
  var ov = document.getElementById('rcpt-scope-ov');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'rcpt-scope-ov';
    ov.className = 'modal-bg';
    ov.onclick = function(ev){ if (ev.target === ov) closeModal('rcpt-scope-ov'); };
    document.body.appendChild(ov);
  }
  return ov;
}
function adminRecipientById(id){
  return (adminReportRecipients || []).filter(function(r){ return String(r.id) === String(id); })[0] || null;
}
function adminOpenRecipientScope(id){
  if (!notifIsAdmin()) return;
  var r = adminRecipientById(id);
  if (!r) return;
  adminScopeEditId = r.id;
  var ov = adminScopeOverlay();
  var draw = function(names){
    var sc = adminRecipientScopeOf(r);
    var all = !sc;
    /* Обект от обхвата, който го няма в stores (преименуван), пак е в списъка — да не се изгуби. */
    var list = names.slice();
    (sc || []).forEach(function(s){ if (list.indexOf(s) < 0) list.push(s); });
    ov.innerHTML = '<div class="modal" style="width:440px;">' +
      '<h3>Обхват — ' + esc(r.name || r.email) + '</h3>' +
      '<div class="modal-sub" id="rcpt-scope-note">Обхватът важи за дневния отчет, „Палети“ и „Минуси — повтарящи се“; седмичният го пренебрегва.</div>' +
      '<label style="display:flex;align-items:center;gap:6px;font-size:13px;font-weight:600;margin-bottom:8px;">' +
        '<input type="checkbox" id="rcpt-scope-all"' + (all ? ' checked' : '') + ' onchange="adminScopeSync()"> Всички обекти (без ограничение)</label>' +
      '<div id="rcpt-scope-list" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,150px),1fr));gap:2px 10px;max-height:46vh;overflow-y:auto;padding:4px 0 4px 4px;border-top:1px solid #eef1f6;">' +
        list.map(function(s){
          var on = !all && sc.indexOf(s) >= 0;
          return '<label style="display:flex;align-items:center;gap:5px;font-size:12px;"><input type="checkbox" class="rcpt-scope-store" value="' + esc(s) + '"' +
            (on ? ' checked' : '') + ' onchange="adminScopeSync()"> ' + esc(s) + '</label>';
        }).join('') +
      '</div>' +
      '<div class="modal-actions" style="margin-top:12px;">' +
        '<button type="button" class="btn" style="background:#f1f5f9;" onclick="closeModal(\'rcpt-scope-ov\')">Отказ</button> ' +
        '<button type="button" class="btn btn-green" id="rcpt-scope-save" onclick="adminSaveRecipientScope()">Запази</button>' +
      '</div></div>';
    adminScopeSync();
  };
  ov.innerHTML = '<div class="modal"><div style="text-align:center;padding:18px;color:#94a3b8;">⏳ Зареждане...</div></div>';
  ov.classList.add('open');
  if (adminScopeStores) { draw(adminScopeStores); return; }
  sbGet('stores', 'order=name&select=name').then(function(data){
    adminScopeStores = (Array.isArray(data) ? data : []).map(function(s){ return s && s.name; }).filter(Boolean);
    if (adminScopeEditId === r.id) draw(adminScopeStores);
  });
}
/* Избраното в модала: null („Всички") или масив имена в реда на списъка. */
function adminScopePicked(){
  var all = document.getElementById('rcpt-scope-all');
  if (all && all.checked) return null;
  return Array.prototype.slice.call(document.querySelectorAll('#rcpt-scope-list .rcpt-scope-store'))
    .filter(function(x){ return x.checked; }).map(function(x){ return x.value; });
}
function adminScopeSync(){
  var all = document.getElementById('rcpt-scope-all');
  var boxes = document.querySelectorAll('#rcpt-scope-list .rcpt-scope-store');
  Array.prototype.forEach.call(boxes, function(b){ b.disabled = !!(all && all.checked); });
  var btn = document.getElementById('rcpt-scope-save');
  if (!btn) return;
  var p = adminScopePicked();
  var empty = p !== null && !p.length;
  btn.disabled = empty;
  btn.title = empty ? 'Избери поне един обект или „Всички обекти“' : '';
}
function adminScopeSame(a, b){
  if (a === null || b === null) return a === b;
  if (a.length !== b.length) return false;
  var x = a.slice().sort(), y = b.slice().sort();
  return x.every(function(v, i){ return v === y[i]; });
}
function adminSaveRecipientScope(){
  if (!notifIsAdmin()) return;
  var r = adminRecipientById(adminScopeEditId);
  if (!r) return;
  var val = adminScopePicked();
  if (val !== null && !val.length) { toast('Избери поне един обект или „Всички обекти“', '#dc2626'); return; }
  if (adminScopeSame(val, adminRecipientScopeOf(r))) { closeModal('rcpt-scope-ov'); return; }
  var key = 'scope:' + r.id;
  if (adminReportBusy[key] || typeof setReportRecipientScope !== 'function') return;
  adminReportBusy[key] = true;
  var btn = document.getElementById('rcpt-scope-save');
  if (btn) btn.disabled = true;
  setReportRecipientScope(r.id, val, function(ok){
    adminReportBusy[key] = false;
    if (!ok) { toast('❌ Обхватът не е записан', '#dc2626'); adminScopeSync(); return; }
    r.scope_stores = val;
    /* Само редът — без презареждане на картата. */
    var el = document.querySelector('.rcpt-scope[data-id="' + String(r.id).replace(/"/g, '') + '"]');
    if (el) { var t = adminRecipientScopeText(r); el.textContent = t.text; el.title = t.title + ' — натисни, за да смениш'; }
    closeModal('rcpt-scope-ov');
    toast('✅ Обхват: ' + (val ? val.join(', ') : 'всички обекти'));
  });
}

function adminDeleteReportRecipient(id){
  deleteReportRecipient(id, function(ok){
    if (ok) { toast('Изтрит получател'); loadReportsAdmin(); }
    else toast('❌ Грешка при триене','#dc2626');
  });
}

/* Един клик = една заявка. Флагът е по бутон и вид отчет и живее ИЗВЪН
   DOM-а — пренарисувана секция по време на заявката дава нов, отключен бутон,
   но флагът пак спира втората. Отключва се от done(), който report.js вика
   на всеки изход. */
function adminReportLock(key, btn){
  adminReportBusy[key] = true;
  if (btn) btn.disabled = true;
  var released = false;
  return function(){
    if (released) return;
    released = true;
    adminReportBusy[key] = false;
    if (btn) btn.disabled = false;
  };
}

function adminReportTestClick(btn, kind){
  var r = adminReportDef(kind);
  var fn = r && window[r.test];
  var key = 'test:' + kind;
  if (typeof fn !== 'function' || adminReportBusy[key]) return;
  var me = (currentUser && currentUser.email) ? String(currentUser.email).trim() : '';
  if (!me) { toast('Профилът ти няма имейл','#dc2626'); return; }
  var done = adminReportLock(key, btn);
  try { fn(me, done); } catch (e) { done(); throw e; }
}

function adminReportSendClick(btn, kind){
  if (!notifIsAdmin()) return;
  var r = adminReportDef(kind);
  var fn = r && r.send && window[r.send];
  var key = 'send:' + kind;
  if (typeof fn !== 'function' || adminReportBusy[key]) return;
  /* Дневен / седмичен (12.11.2026): пращането е в едж функцията — до общия
     списък, регионалните, обхватите и управителите при 'on'. Броят в
     потвърждението е от recipients_only на СЪЩАТА функция, не от списъка тук. */
  if (kind === 'daily' || kind === 'weekly') { adminReportSendDailyWeekly(btn, kind, fn, key); return; }
  var n = adminReportCount(kind);
  if (!n) { toast('Няма получатели за този отчет','#dc2626'); return; }
  /* Минуси: n е броят в плана — регионален без минуси за седмицата се пропуска. */
  if (!confirm((kind === 'minus_multi' ? 'Ще се изпрати до най-много ' + n + ' получатели (без минуси в обектите — пропуска се)' : 'Ще се изпрати до ' + n + ' получатели') + ' — сигурен ли си?')) return;
  var done = adminReportLock(key, btn);
  try { fn(done); } catch (e) { done(); throw e; }
}

function adminReportSendDailyWeekly(btn, kind, fn, key){
  var done = adminReportLock(key, btn);
  toast('⏳ Проверявам получателите...');
  reportFetchRecipientsOnly(kind, function(ro, err){
    if (!ro) { toast('❌ Получателите не се прочетоха: ' + (err || 'грешка'), '#dc2626'); done(); return; }
    var c = reportRecipientsLetters(ro);
    if (!c.letters) { toast('Няма получатели за този отчет','#dc2626'); done(); return; }
    var parts = [];
    if (c.by.regional) parts.push('регионални ' + c.by.regional);
    if (c.by.recipient) parts.push('с обхват ' + c.by.recipient);
    if (c.by.manager) parts.push('управители ' + c.by.manager);
    var msg = 'Ще тръгнат до ' + c.letters + ' писма: ' +
      (c.general ? '1 общо до ' + c.general + ' адреса' : 'без общо писмо') +
      (c.personal ? ' + ' + c.personal + ' лични (' + parts.join(', ') + ')' : '') +
      '. Лично писмо без данни за обектите се пропуска. Писмата са ИСТИНСКИ — сигурен ли си?';
    if (!confirm(msg)) { done(); return; }
    try { fn(done); } catch (e) { done(); throw e; }
  });
}

/* ── Теми ──────────────────────────────────────────────────────────────── */

function renderNotifTopics(){
  var body = document.getElementById('notif-topics-body'); if(!body) return;
  var head = '<div style="font-size:11px;color:#94a3b8;text-transform:uppercase;font-weight:700;margin:2px 0 6px;">Теми</div>';
  if (!adminNotifTopics.length) {
    body.innerHTML = head + '<div style="text-align:center;padding:16px;color:#94a3b8;font-size:12px;">Няма теми.</div>';
    return;
  }
  var rows = adminNotifTopics.map(function(t){
    var err = notifStatusIsError(t.last_status);
    /* Тема без строител не е „още изключена" — тя няма какво да свърши. Редът
       е приглушен, превключвателят е ЗАКЛЮЧЕН (не просто сив), а бутонът за
       редакция остава активен: часът и дните може да се подготвят отсега. */
    var fnName = notifTopicBuilderFn(t.key);
    var impl = !!fnName;
    /* Тема без строител, която стои active=true в базата — състояние, което не
       бива да съществува. Показва се, не се крие: кронът я събужда всеки ден и
       тя всеки ден не праща нищо.
       Текстът казва „в никоя едж функция", не „в bulletin-notify": строителят
       може да е в друга (weekly_routed е в send-routed-report), тоест старото
       изречение сочеше в грешна посока при търсене. */
    var warn = (!impl && t.active)
      ? '<span title="Включена е, но няма строител в никоя едж функция — известие няма да излезе" style="margin-right:5px;">⚠️</span>'
      : '';
    var noBuilder = impl ? ''
      : '<span class="ntf-no-builder" title="notification_topics има реда, но нито една едж функция няма строител за него" style="margin-left:6px;font-size:10px;font-weight:600;color:#94a3b8;border:1px solid #e2e8f0;border-radius:20px;padding:2px 7px;white-space:nowrap;">още не е свързана с код</span>';
    var trStyle = (err ? 'background:#fef2f2;' : (impl ? '' : 'background:#fcfcfd;')) + (impl ? '' : 'color:#94a3b8;');
    var badge = t.test_email
      ? '<span title="Праща САМО на този адрес — хората не получават нищо" style="background:#fef3c7;color:#92400e;padding:2px 7px;border-radius:20px;font-size:10px;font-weight:700;margin-left:6px;white-space:nowrap;">ТЕСТОВ РЕЖИМ: ' + esc(t.test_email) + '</span>'
      : '';
    return '<tr' + (trStyle ? ' style="' + trStyle + '"' : '') + '>' +
      '<td><div style="font-weight:500;font-size:12.5px;">' + warn + esc(t.label) + noBuilder + badge + '</div>' +
        /* Под ключа — КОЯ функция обслужва темата. Не е разкрасяване: когато
           тема мълчи, първият въпрос е в чии логове да се гледа, а дотук
           отговорът не беше никъде на екрана. */
        '<div style="font-size:10.5px;color:#94a3b8;">' + esc(t.key) +
          (fnName ? '<span title="Строителят е в тази едж функция — там се гледат логовете" style="margin-left:6px;color:#cbd5e1;">· ' + esc(fnName) + '</span>' : '') +
        '</div></td>' +
      '<td style="font-size:12px;white-space:nowrap;">' + esc(notifScheduleText(t)) + '</td>' +
      '<td><label' + (impl ? '' : ' title="Няма строител в нито една едж функция — няма какво да се включва"') +
        ' style="display:inline-flex;align-items:center;gap:6px;font-size:11px;cursor:' + (impl ? 'pointer' : 'not-allowed') + ';">' +
        '<input type="checkbox" class="ntf-active-cb" data-key="' + escAttr(t.key) + '" ' + (t.active ? 'checked' : '') +
        (impl ? '' : ' disabled') +
        ' onchange="toggleNotifTopicActive(\'' + esc(t.key) + '\',this.checked)">' +
        '<span style="color:' + (!impl ? '#cbd5e1' : (t.active ? '#16a34a' : '#94a3b8')) + ';font-weight:600;">' + (t.active ? 'вкл.' : 'спряна') + '</span>' +
      '</label></td>' +
      '<td style="font-size:12px;white-space:nowrap;' + (t.last_run_at ? '' : 'color:#94a3b8;') + '">' +
        esc(notifLastRunText(t.last_run_at)) + '</td>' +
      '<td style="font-size:12px;text-align:center;">' +
        (t.last_recipients === null || t.last_recipients === undefined ? '<span style="color:#94a3b8;">—</span>' : String(t.last_recipients)) + '</td>' +
      '<td style="font-size:11px;' + (err ? 'color:#991b1b;font-weight:600;' : 'color:#64748b;') + '">' +
        (t.last_status ? esc(t.last_status) : '<span style="color:#cbd5e1;">—</span>') + '</td>' +
      '<td><button onclick="openNotifTopicModal(\'' + esc(t.key) + '\')" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">✏️</button></td>' +
    '</tr>';
  }).join('');
  body.innerHTML = head + '<div class="tbl-wrap tbl-compact tbl-auto"><table>' +
    '<thead><tr><th>Тема</th><th>Разписание</th><th>Включена</th><th>Последно тръгнало</th><th>Души</th><th>Статус</th><th></th></tr></thead>' +
    '<tbody>' + rows + '</tbody></table></div>';
}

/* Връща отметката на реда в положението, което базата още държи. Без това
   екранът показва спряно, докато темата е включена — точно обратното на
   това, което колоната „последно тръгнало" се опитва да направи видимо. */
function _notifResetActiveCheckbox(key, value){
  var cbs = document.querySelectorAll('.ntf-active-cb');
  for (var i=0;i<cbs.length;i++){
    if (cbs[i].getAttribute('data-key') === key) { cbs[i].checked = !!value; return; }
  }
}

function toggleNotifTopicActive(key, active){
  var topic = adminNotifTopics.filter(function(x){ return x.key === key; })[0];
  /* Превключвателят на тема без строител е disabled, но функцията е глобална и
     се вика по име от inline onchange — заключването не бива да е само в HTML-а. */
  if (!notifTopicHasBuilder(key)) {
    _notifResetActiveCheckbox(key, !!(topic && topic.active));
    toast('„' + (topic ? topic.label : key) + '" още не е свързана с код — включването ѝ нищо не прави.', '#dc2626');
    return;
  }
  /* Пита се САМО при спиране. Спряна тема не изглежда различно от работеща
     отвън: известията просто спират и това се забелязва чак когато нещо не
     е дошло (dynamic-responder мълча месеци). Включването връща нормалното
     състояние и не крие нищо — то минава без въпрос. */
  if (!active) {
    var name = topic ? topic.label : key;
    if (!confirm('Спираш „' + name + '". Известията по нея няма да тръгват, докато не я включиш пак. Продължаваш ли?')) {
      _notifResetActiveCheckbox(key, true);
      return;
    }
  }
  naUpdate('notification_topics', { key: key }, { active: !!active }).then(function(res){
    if(!res.ok){ toast('Грешка при запис: ' + sbErrMsg(res), '#dc2626'); loadNotificationsAdmin(); return; }
    var t = adminNotifTopics.filter(function(x){ return x.key === key; })[0];
    if (t) t.active = !!active;
    logAudit('notif_topic_active_changed', { details: { topic_key: key, active: !!active } });
    toast(active ? '✅ Темата е включена' : '⏸ Темата е спряна');
    renderNotifTopics();
  });
}

var _notifTopicEditKey = null;

function openNotifTopicModal(key){
  var t = adminNotifTopics.filter(function(x){ return x.key === key; })[0];
  if (!t) { toast('Темата не е намерена','#dc2626'); return; }
  _notifTopicEditKey = key;
  _renderNotifTopicModal(t);
}

function _renderNotifTopicModal(t){
  var old = document.getElementById('notif-topic-modal-ov'); if(old) old.remove();
  var type = t.schedule_type || 'manual';
  var days = notifWeekdays(t);
  var typeOpt = function(val,label){ return '<option value="' + val + '"' + (val===type?' selected':'') + '>' + label + '</option>'; };
  var html = '<div class="bov open" id="notif-topic-modal-ov" onclick="if(event.target===this)closeNotifTopicModal()">' +
    '<div class="bmod" style="width:460px;max-height:88vh;overflow-y:auto;">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">' +
    '<div style="font-size:15px;font-weight:700;">🔔 ' + esc(t.label) + '</div>' +
    '<button onclick="closeNotifTopicModal()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button>' +
    '</div>' +
    '<div style="background:#f8fafc;border-radius:8px;padding:8px 10px;margin-bottom:12px;font-size:11.5px;color:#64748b;">' +
      '<div><b>' + esc(t.key) + '</b></div>' +
      (t.description ? '<div style="margin-top:3px;">' + esc(t.description) + '</div>' : '') +
      '<div style="margin-top:4px;color:#94a3b8;">Името, ключът и описанието не се редактират — ключът е връзката със строителя в bulletin-notify.</div>' +
    '</div>' +
    '<label class="fl">Вид разписание</label>' +
    '<select class="fi" id="ntf-type" onchange="notifTopicTypeChange()" style="margin-bottom:10px;">' +
      typeOpt('daily','Дневно — по дни от седмицата') +
      typeOpt('weekly','Седмично — един ден') +
      typeOpt('manual','Само ръчно') +
    '</select>' +
    '<div id="ntf-daily-box" style="display:' + (type==='daily'?'block':'none') + ';margin-bottom:10px;">' +
      '<label class="fl">Дни</label>' +
      '<div style="display:flex;flex-wrap:wrap;gap:10px;">' +
        [1,2,3,4,5,6,7].map(function(n){
          return '<label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;cursor:pointer;">' +
            '<input type="checkbox" class="ntf-wd" value="' + n + '" ' + (days.indexOf(n)>=0?'checked':'') + '> ' +
            NOTIF_WEEKDAY_SHORT[n] + '</label>';
        }).join('') +
      '</div>' +
      '<div style="margin-top:6px;display:flex;gap:6px;">' +
        '<button type="button" onclick="notifPickWeekdays(0)" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:5px;padding:2px 8px;font-size:11px;cursor:pointer;">делници</button>' +
        '<button type="button" onclick="notifPickWeekdays(1)" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:5px;padding:2px 8px;font-size:11px;cursor:pointer;">всеки ден</button>' +
      '</div>' +
    '</div>' +
    '<div id="ntf-weekly-box" style="display:' + (type==='weekly'?'block':'none') + ';margin-bottom:10px;">' +
      '<label class="fl">Ден от седмицата</label>' +
      '<select class="fi" id="ntf-dow">' +
        NOTIF_DOW_ORDER.map(function(d){
          return '<option value="' + d + '"' + (d===t.day_of_week?' selected':'') + '>' + NOTIF_DOW_LABELS[d] + '</option>';
        }).join('') +
      '</select>' +
    '</div>' +
    '<div id="ntf-time-box" style="display:' + (type==='manual'?'none':'block') + ';margin-bottom:10px;">' +
      '<label class="fl">Час</label>' +
      '<input type="time" class="fi" id="ntf-time" value="' + notifTimeText(t) + '">' +
      '<div style="font-size:10.5px;color:#94a3b8;margin-top:3px;">Кронът се буди на всеки 15 минути — темата тръгва при първото събуждане след този час.</div>' +
    '</div>' +
    '<label class="fl">Тестов адрес</label>' +
    '<input class="fi" id="ntf-test-email" placeholder="празно = праща на реалните получатели" value="' + (t.test_email ? escAttr(t.test_email) : '') + '">' +
    '<div style="font-size:10.5px;color:#b45309;margin:3px 0 12px;">При попълнен адрес темата отива САМО там — хората не получават нищо.</div>' +
    '<label style="display:flex;align-items:center;gap:8px;padding:8px 10px;background:#f8fafc;border-radius:8px;margin-bottom:14px;cursor:pointer;font-size:13px;font-weight:600;">' +
      '<input type="checkbox" id="ntf-active" ' + (t.active?'checked':'') + '> Темата е включена' +
    '</label>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;">' +
    '<button onclick="closeNotifTopicModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button onclick="submitNotifTopic()" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">Запази</button>' +
    '</div></div></div>';
  document.body.insertAdjacentHTML('beforeend', html);
}

function notifTopicTypeChange(){
  var type = v('ntf-type');
  var d = document.getElementById('ntf-daily-box');
  var w = document.getElementById('ntf-weekly-box');
  var tm = document.getElementById('ntf-time-box');
  if (d)  d.style.display  = (type==='daily')  ? 'block' : 'none';
  if (w)  w.style.display  = (type==='weekly') ? 'block' : 'none';
  if (tm) tm.style.display = (type==='manual') ? 'none'  : 'block';
}

function notifPickWeekdays(all){
  var cbs = document.querySelectorAll('.ntf-wd');
  for (var i=0;i<cbs.length;i++){
    var n = parseInt(cbs[i].value,10);
    cbs[i].checked = all ? true : (n <= 5);
  }
}

function closeNotifTopicModal(){
  var ov = document.getElementById('notif-topic-modal-ov'); if(ov) ov.remove();
  _notifTopicEditKey = null;
}

function submitNotifTopic(){
  if (!_notifTopicEditKey) return;
  var key = _notifTopicEditKey;
  var type = v('ntf-type');
  var time = v('ntf-time');
  var testMail = v('ntf-test-email');
  var activeEl = document.getElementById('ntf-active');
  if (testMail && testMail.indexOf('@') < 0) { toast('Тестовият адрес не прилича на имейл','#dc2626'); return; }
  var payload = { schedule_type: type, active: !!(activeEl && activeEl.checked), test_email: testMail || null };
  if (type === 'daily') {
    var days = [].map.call(document.querySelectorAll('.ntf-wd:checked'), function(cb){ return parseInt(cb.value,10); });
    if (!days.length) { toast('Избери поне един ден','#dc2626'); return; }
    if (!time) { toast('Задай час','#dc2626'); return; }
    days.sort(function(a,b){ return a-b; });
    payload.weekdays = days; payload.day_of_week = null; payload.scheduled_time = time;
  } else if (type === 'weekly') {
    var dow = v('ntf-dow');
    if (!dow) { toast('Избери ден','#dc2626'); return; }
    if (!time) { toast('Задай час','#dc2626'); return; }
    payload.weekdays = null; payload.day_of_week = dow; payload.scheduled_time = time;
  } else {
    payload.weekdays = null; payload.day_of_week = null; payload.scheduled_time = null;
  }
  naUpdate('notification_topics', { key: key }, payload).then(function(res){
    if(!res.ok){ toast('Грешка при запис: ' + sbErrMsg(res), '#dc2626'); return; }
    logAudit('notif_topic_changed', { details: { topic_key: key, payload: payload } });
    toast('✅ Записано');
    closeNotifTopicModal();
    loadNotificationsAdmin();
  });
}

/* ── Матрица тема × група ──────────────────────────────────────────────── */

function notifMatrixCell(topicKey, groupKey){
  for (var i=0;i<adminNotifMatrix.length;i++){
    var m = adminNotifMatrix[i];
    if (m.topic_key === topicKey && m.group_key === groupKey) return m;
  }
  return null;
}

/* own_tasks няма смисъл за група „Магазин": там задачите са на обекта, не на
   отделния човек — затова обхватът изобщо не се предлага. */
function notifScopeKeys(groupKey){
  return (groupKey === 'store') ? ['all','own_stores'] : ['all','own_stores','own_tasks'];
}

function renderNotifMatrix(){
  var body = document.getElementById('notif-matrix-body'); if(!body) return;
  var head = '<div style="font-size:11px;color:#94a3b8;text-transform:uppercase;font-weight:700;margin:16px 0 6px;">Кой какво получава</div>';
  if (!adminNotifTopics.length) {
    body.innerHTML = head + '<div style="text-align:center;padding:16px;color:#94a3b8;font-size:12px;">Няма теми.</div>';
    return;
  }
  var sel = 'style="padding:2px 4px;font-size:11px;border:1px solid #e2e8f0;border-radius:5px;background:#fff;"';
  var thead = '<thead><tr><th>Тема</th>' +
    NOTIF_GROUPS.map(function(g){ return '<th>' + g.label + '</th>'; }).join('') + '</tr></thead>';
  var rows = adminNotifTopics.map(function(t){
    return '<tr><td style="font-weight:500;font-size:12px;">' + esc(t.label) + '</td>' +
      NOTIF_GROUPS.map(function(g){
        var m = notifMatrixCell(t.key, g.key);
        var ch = (m && m.channel) || 'none';
        var chSel = '<select ' + sel + ' onchange="notifMatrixChannel(this,\'' + esc(t.key) + '\',\'' + esc(g.key) + '\')">' +
          ['none','email','push','both'].map(function(c){
            return '<option value="' + c + '"' + (c===ch?' selected':'') + '>' + NOTIF_CHANNEL_LABELS[c] + '</option>';
          }).join('') + '</select>';
        /* Няма ред в базата (или каналът е none) → обхватът е безсмислен и
           клетката показва „—". Редът се създава при първия избор на канал. */
        var scopeHtml = (m && ch !== 'none')
          ? '<div class="ntf-scope-txt" title="Смени обхвата" onclick="openNotifScopeModal(\'' + esc(t.key) + '\',\'' + esc(g.key) + '\')"' +
              ' style="margin-top:3px;font-size:10.5px;color:#2563eb;cursor:pointer;border-bottom:1px dotted #93c5fd;display:inline-block;">' +
              esc(NOTIF_SCOPE_LABELS[m.scope] || m.scope || 'всичко') + '</div>'
          : '<div class="ntf-empty-cell" style="margin-top:3px;color:#cbd5e1;font-size:10.5px;">—</div>';
        return '<td style="white-space:nowrap;vertical-align:top;">' + chSel + scopeHtml + '</td>';
      }).join('') + '</tr>';
  }).join('');
  var legend = '<div style="font-size:11px;color:#64748b;margin-top:8px;line-height:1.7;">' +
    'Обхватът е синият текст под канала — клик върху него го сменя.<br>' +
    '<b>всичко</b> — човекът получава по темата за всички обекти.<br>' +
    '<b>своите обекти</b> — само за обектите, които са му назначени (за група „Магазин" — неговият обект).<br>' +
    '<b>своите задачи</b> — само редовете, на които той е отговорник.' +
    '</div>';
  body.innerHTML = head + '<div class="tbl-wrap tbl-compact tbl-auto"><table>' + thead + '<tbody>' + rows + '</tbody></table></div>' + legend;
}

function notifMatrixChannel(sel, topicKey, groupKey){
  var ch = sel.value;
  var m = notifMatrixCell(topicKey, groupKey);
  var flt = { topic_key: topicKey, group_key: groupKey };
  /* „none" е равносилно на празна клетка — редът се ТРИЕ, не се записва със
     стойност 'none'. Иначе матрицата се пълни с редове, които не значат нищо,
     а edge функцията ги чете при всяко събуждане. */
  if (ch === 'none') {
    if (!m) { renderNotifMatrix(); return; }
    naDelete('notification_matrix', flt).then(function(res){
      if(!res.ok){ toast('Грешка при изтриване: ' + sbErrMsg(res), '#dc2626'); loadNotificationsAdmin(); return; }
      adminNotifMatrix = adminNotifMatrix.filter(function(x){
        return !(x.topic_key === topicKey && x.group_key === groupKey);
      });
      logAudit('notif_matrix_cleared', { details: { topic_key: topicKey, group_key: groupKey } });
      toast('✅ Клетката е изчистена');
      renderNotifMatrix();
    });
    return;
  }
  if (m) {
    naUpdate('notification_matrix', flt, { channel: ch }).then(function(res){
      if(!res.ok){ toast('Грешка при запис: ' + sbErrMsg(res), '#dc2626'); loadNotificationsAdmin(); return; }
      m.channel = ch;
      logAudit('notif_matrix_changed', { details: { topic_key: topicKey, group_key: groupKey, channel: ch } });
      toast('✅ Записано');
      renderNotifMatrix();
    });
    return;
  }
  naInsert('notification_matrix', { topic_key: topicKey, group_key: groupKey, channel: ch, scope: 'all' }).then(function(res){
    if(!res.ok){ toast('Грешка при запис: ' + sbErrMsg(res), '#dc2626'); loadNotificationsAdmin(); return; }
    adminNotifMatrix.push({ topic_key: topicKey, group_key: groupKey, channel: ch, scope: 'all' });
    logAudit('notif_matrix_added', { details: { topic_key: topicKey, group_key: groupKey, channel: ch } });
    toast('✅ Записано');
    renderNotifMatrix();
  });
}

/* Обхватът вече НЕ е второ падащо меню в клетката. Пет групи по два списъка
   не се побират: таблицата тръгваше на хоризонтален плъзгач и последната
   колона („Магазин") излизаше отрязана. В клетката остава само каналът, а
   обхватът е кратък текст под него, който се кликва и отваря този модал. */
var _notifScopeCell = null;

function openNotifScopeModal(topicKey, groupKey){
  var m = notifMatrixCell(topicKey, groupKey);
  /* Клетка без ред няма обхват — текстът дори не се рендира, но екранът може
     да е остарял спрямо базата. */
  if (!m) { renderNotifMatrix(); return; }
  _notifScopeCell = { topic: topicKey, group: groupKey };
  var g = NOTIF_GROUPS.filter(function(x){ return x.key === groupKey; })[0];
  var old = document.getElementById('notif-scope-modal-ov'); if(old) old.remove();
  var html = '<div class="bov open" id="notif-scope-modal-ov" onclick="if(event.target===this)closeNotifScopeModal()">' +
    '<div class="bmod" style="width:340px;">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">' +
      '<div style="font-size:15px;font-weight:700;">Обхват</div>' +
      '<button onclick="closeNotifScopeModal()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button>' +
    '</div>' +
    '<div style="font-size:11.5px;color:#64748b;margin-bottom:12px;">' +
      esc(notifTopicLabel(topicKey)) + ' · група „' + esc(g ? g.label : groupKey) + '"</div>' +
    notifScopeKeys(groupKey).map(function(k){
      var cur = (m.scope === k);
      return '<button class="ntf-scope-opt" data-scope="' + escAttr(k) + '" onclick="pickNotifScope(\'' + esc(k) + '\')"' +
        ' style="display:block;width:100%;text-align:left;margin-bottom:6px;border:1px solid ' + (cur ? '#2563eb' : '#e2e8f0') +
        ';background:' + (cur ? '#eff6ff' : '#fff') + ';border-radius:8px;padding:9px 11px;font-size:12.5px;cursor:pointer;">' +
        (cur ? '● ' : '○ ') + esc(NOTIF_SCOPE_LABELS[k]) + '</button>';
    }).join('') +
    '</div></div>';
  document.body.insertAdjacentHTML('beforeend', html);
}

function closeNotifScopeModal(){
  var ov = document.getElementById('notif-scope-modal-ov'); if(ov) ov.remove();
  _notifScopeCell = null;
}

function pickNotifScope(scope){
  if (!_notifScopeCell) return;
  var topicKey = _notifScopeCell.topic, groupKey = _notifScopeCell.group;
  var m = notifMatrixCell(topicKey, groupKey);
  if (!m) { closeNotifScopeModal(); renderNotifMatrix(); return; }
  /* Същият обхват — няма какво да се записва, само се затваря. Иначе всяко
     отваряне-затваряне би оставяло ред в одита. */
  if (m.scope === scope) { closeNotifScopeModal(); return; }
  naUpdate('notification_matrix', { topic_key: topicKey, group_key: groupKey }, { scope: scope }).then(function(res){
    if(!res.ok){ toast('Грешка при запис: ' + sbErrMsg(res), '#dc2626'); closeNotifScopeModal(); loadNotificationsAdmin(); return; }
    m.scope = scope;
    logAudit('notif_matrix_changed', { details: { topic_key: topicKey, group_key: groupKey, scope: scope } });
    toast('✅ Записано');
    closeNotifScopeModal();
    renderNotifMatrix();
  });
}

/* ── Изключения по човек ───────────────────────────────────────────────── */

function renderNotifOverrides(){
  var body = document.getElementById('notif-overrides-body'); if(!body) return;
  /* Стои непосредствено под матрицата нарочно: в матрицата не личи, че някой
     има изключение за темата — двете се четат само едно до друго. */
  var head = '<div style="display:flex;justify-content:space-between;align-items:center;margin:16px 0 6px;">' +
    '<div style="font-size:11px;color:#94a3b8;text-transform:uppercase;font-weight:700;">Изключения по човек</div>' +
    '<button onclick="openNotifOverrideModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:6px;padding:4px 10px;font-size:11.5px;cursor:pointer;">+ Ново изключение</button>' +
    '</div>' +
    '<div style="font-size:11px;color:#94a3b8;margin-bottom:8px;">Изключението бие матрицата за конкретния човек: „включва" го добавя извън групите му, „изключва" го маха.</div>';
  if (!adminNotifOverrides.length) {
    body.innerHTML = head + '<div style="text-align:center;padding:16px;color:#94a3b8;font-size:12px;">Няма изключения.</div>';
    return;
  }
  var rows = adminNotifOverrides.map(function(o){
    var inc = o.mode === 'include';
    return '<tr>' +
      '<td style="font-size:12px;">' + esc(o.user_email) + '</td>' +
      '<td style="font-size:12px;">' + esc(notifTopicLabel(o.topic_key)) + '</td>' +
      '<td><span style="background:' + (inc?'#dcfce7':'#fee2e2') + ';color:' + (inc?'#166534':'#991b1b') + ';padding:2px 8px;border-radius:20px;font-size:10px;font-weight:700;">' +
        (NOTIF_MODE_LABELS[o.mode] || esc(o.mode)) + '</span></td>' +
      '<td style="font-size:12px;">' + (o.channel ? (NOTIF_CHANNEL_LABELS[o.channel] || esc(o.channel)) : '<span style="color:#cbd5e1;">—</span>') + '</td>' +
      '<td style="font-size:12px;">' + (o.scope ? (NOTIF_SCOPE_LABELS[o.scope] || esc(o.scope)) : '<span style="color:#cbd5e1;">—</span>') + '</td>' +
      '<td style="font-size:11px;color:#64748b;">' + (o.note ? esc(o.note) : '') + '</td>' +
      '<td><button onclick="deleteNotifOverride(\'' + esc(o.id) + '\')" style="border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">✕</button></td>' +
    '</tr>';
  }).join('');
  body.innerHTML = head + '<div class="tbl-wrap tbl-compact tbl-auto"><table>' +
    '<thead><tr><th>Човек</th><th>Тема</th><th>Режим</th><th>Канал</th><th>Обхват</th><th>Бележка</th><th></th></tr></thead>' +
    '<tbody>' + rows + '</tbody></table></div>';
}

function openNotifOverrideModal(){
  if (!adminNotifTopics.length) { toast('Темите не са заредени','#dc2626'); return; }
  if (!adminNotifUsers.length) { toast('Списъкът с потребители не е зареден','#dc2626'); return; }
  _renderNotifOverrideModal();
}

function _renderNotifOverrideModal(){
  var old = document.getElementById('notif-ovr-modal-ov'); if(old) old.remove();
  var html = '<div class="bov open" id="notif-ovr-modal-ov" onclick="if(event.target===this)closeNotifOverrideModal()">' +
    '<div class="bmod" style="width:440px;max-height:88vh;overflow-y:auto;">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">' +
    '<div style="font-size:15px;font-weight:700;">👤 Ново изключение</div>' +
    '<button onclick="closeNotifOverrideModal()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button>' +
    '</div>' +
    '<label class="fl">Човек *</label>' +
    '<select class="fi" id="ntf-ovr-user" style="margin-bottom:10px;">' +
      adminNotifUsers.map(function(u){
        return '<option value="' + escAttr(u.email) + '">' + esc((u.display_name || u.email) + ' · ' + u.email) + '</option>';
      }).join('') +
    '</select>' +
    '<label class="fl">Тема *</label>' +
    '<select class="fi" id="ntf-ovr-topic" style="margin-bottom:10px;">' +
      adminNotifTopics.map(function(t){
        return '<option value="' + escAttr(t.key) + '">' + esc(t.label) + '</option>';
      }).join('') +
    '</select>' +
    '<label class="fl">Режим *</label>' +
    '<select class="fi" id="ntf-ovr-mode" onchange="notifOverrideModeChange()" style="margin-bottom:10px;">' +
      '<option value="include">включва — получава, макар групите му да не го дават</option>' +
      '<option value="exclude">изключва — не получава, макар групите му да го дават</option>' +
    '</select>' +
    '<div id="ntf-ovr-chan-box">' +
      '<label class="fl">Канал</label>' +
      '<select class="fi" id="ntf-ovr-channel" style="margin-bottom:10px;">' +
        ['email','push','both'].map(function(c){
          return '<option value="' + c + '">' + NOTIF_CHANNEL_LABELS[c] + '</option>';
        }).join('') +
      '</select>' +
      '<label class="fl">Обхват</label>' +
      '<select class="fi" id="ntf-ovr-scope" style="margin-bottom:10px;">' +
        ['all','own_stores','own_tasks'].map(function(s){
          return '<option value="' + s + '">' + NOTIF_SCOPE_LABELS[s] + '</option>';
        }).join('') +
      '</select>' +
    '</div>' +
    '<label class="fl">Бележка</label>' +
    '<input class="fi" id="ntf-ovr-note" placeholder="защо е направено изключението" style="margin-bottom:14px;">' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;">' +
    '<button onclick="closeNotifOverrideModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button onclick="submitNotifOverride()" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">Запази</button>' +
    '</div></div></div>';
  document.body.insertAdjacentHTML('beforeend', html);
}

/* При „изключва" канал и обхват не значат нищо — скриват се и се пишат NULL. */
function notifOverrideModeChange(){
  var box = document.getElementById('ntf-ovr-chan-box');
  if (box) box.style.display = (v('ntf-ovr-mode') === 'exclude') ? 'none' : 'block';
}

function closeNotifOverrideModal(){
  var ov = document.getElementById('notif-ovr-modal-ov'); if(ov) ov.remove();
}

function submitNotifOverride(){
  var email = v('ntf-ovr-user');
  var topic = v('ntf-ovr-topic');
  var mode  = v('ntf-ovr-mode');
  if (!email || !topic) { toast('Избери човек и тема','#dc2626'); return; }
  /* Уникалността е (user_email, topic_key) в базата — 409 оттам е верният
     отговор, но безполезен за човека. Затова се казва ПРЕДИ заявката. */
  var dup = adminNotifOverrides.filter(function(o){
    return o.user_email === email && o.topic_key === topic;
  })[0];
  if (dup) {
    toast('⚠️ ' + email + ' вече има изключение за „' + notifTopicLabel(topic) + '" — изтрий старото първо.', '#dc2626');
    return;
  }
  var isExclude = mode === 'exclude';
  var payload = {
    user_email: email,
    topic_key: topic,
    mode: mode,
    channel: isExclude ? null : v('ntf-ovr-channel'),
    scope:   isExclude ? null : v('ntf-ovr-scope'),
    note: v('ntf-ovr-note') || null
  };
  naInsert('notification_overrides', payload).then(function(res){
    if(!res.ok){ toast('Грешка при запис: ' + sbErrMsg(res), '#dc2626'); return; }
    logAudit('notif_override_added', { details: payload });
    toast('✅ Изключението е записано');
    closeNotifOverrideModal();
    loadNotificationsAdmin();
  });
}

function deleteNotifOverride(id){
  var o = adminNotifOverrides.filter(function(x){ return x.id === id; })[0];
  if (!confirm('Изтрий изключението' + (o ? ' на ' + o.user_email : '') + '?')) return;
  naDelete('notification_overrides', { id: id }).then(function(res){
    if(!res.ok){ toast('Грешка при изтриване: ' + sbErrMsg(res), '#dc2626'); return; }
    if (res.count === 0) { toast('Нямаше какво да се изтрие — списъкът е опреснен','#64748b'); loadNotificationsAdmin(); return; }
    logAudit('notif_override_deleted', { details: { id: id, user_email: o ? o.user_email : null, topic_key: o ? o.topic_key : null } });
    toast('✅ Изтрито');
    loadNotificationsAdmin();
  });
}

/* ── Насрочени напомняния (notification_schedules) ─────────────────────────
   Насрочват се от камбанката 🔔 на конкретен ред в Бюлетина, не оттук —
   затова тук няма „ново". Тук са, защото ДОТУК насроченото се виждаше само
   през камбанката на самия ред: шест реда от 10.08.2026 стояха месеци, без
   никой да знае, че съществуват. Списък, който се вижда наведнъж, е цялата
   разлика между „забравено" и „решено да остане". */

var adminNotifSchedules = [];
/* Заглавията на записите, по които са насрочени. Ключ: 'тип|id'. */
var adminNotifEntityTitles = {};

var NOTIF_ENTITY_TABLES = {
  promotion:      'bulletin_promotions',
  task:           'bulletin_tasks',
  recurring_task: 'recurring_tasks',
  subtask:        'task_subtasks',
  task_report:    'bulletin_tasks'
};
var NOTIF_ENTITY_LABELS = {
  promotion:      'Промоция',
  task:           'Задача',
  recurring_task: 'Постоянна задача',
  subtask:        'Под-задача',
  task_report:    '📨 Отчет по задача'
};
var NOTIF_SCHED_TYPE_LABELS = { once: 'Еднократно', daily: 'Всеки ден', weekly: 'Всяка седмица' };

/* target_stores е text[]. PostgREST го връща като масив, но огледалото и стари
   редове могат да дадат текстовия литерал '{Троян,Ловеч}' — същата засада като
   при weekdays по-горе. Празно → връща се старата единична колона. */
function notifSchedStores(s){
  var a = s && s.target_stores;
  var arr = [];
  if (Array.isArray(a)) arr = a;
  else if (typeof a === 'string' && a.length > 2) {
    arr = a.replace(/^\{|\}$/g,'').split(',').map(function(x){ return x.replace(/^"|"$/g,''); });
  }
  arr = arr.filter(function(x){ return !!x; });
  if (arr.length) return arr;
  return (s && s.target_store) ? [s.target_store] : [];
}

/* Дата на човешки. Собствена, не fmtDate2 от bulletin.js: този екран трябва
   да работи и когато admin.js е зареден сам (така го зареждат тестовете). */
function notifSchedDateText(d){
  if (!d) return '';
  var p = String(d).slice(0,10).split('-');
  return p.length === 3 ? p[2] + '.' + p[1] + '.' + p[0] : String(d);
}

/* Колоната „дата или ден" — според вида на разписанието. */
function notifSchedWhenText(s){
  if (!s) return '—';
  if (s.schedule_type === 'once')   return notifSchedDateText(s.scheduled_date) || 'без дата';
  if (s.schedule_type === 'weekly') return NOTIF_DOW_LABELS[s.day_of_week] || 'без ден';
  return '—';
}

/* Заглавията се дърпат по entity_type/entity_id. sbGet НЕ отхвърля при грешка —
   връща [], тоест разминат тип на id оставя заглавието празно и редът излиза
   като „(изтрит запис)". Редът се ВИЖДА при всички случаи: точно такъв ред е
   най-важно да не се скрие. */
function loadNotifScheduleTitles(list){
  adminNotifEntityTitles = {};
  var byType = {};
  (list || []).forEach(function(s){
    if (!NOTIF_ENTITY_TABLES[s.entity_type] || !s.entity_id) return;
    var ids = byType[s.entity_type] || (byType[s.entity_type] = []);
    if (ids.indexOf(String(s.entity_id)) < 0) ids.push(String(s.entity_id));
  });
  var types = Object.keys(byType);
  if (!types.length) return Promise.resolve();
  return Promise.all(types.map(function(t){
    var q = 'id=in.(' + byType[t].map(encodeURIComponent).join(',') + ')&select=id,title';
    /* Заглавието на ПОСТОЯННА задача е съдържание по седмици
       (recurring_task_versions, 24.09.2026) — тук се показва това за
       ДНЕШНАТА седмица, същото, което dynamic-responder слага в напомнянето.
       Иначе екранът и push-ът казват различни неща за един и същи ред. */
    var needVer = NOTIF_ENTITY_TABLES[t] === 'recurring_tasks';
    return Promise.all([
      sbGet(NOTIF_ENTITY_TABLES[t], q, true),
      needVer ? loadRecurringVersions().catch(function(){ return []; }) : Promise.resolve([])
    ]).then(function(res){
      var rows = Array.isArray(res[0]) ? res[0] : [];
      if (needVer) rows = recurringApplyVersions(rows, res[1], recurringMondayOf(new Date()));
      rows.forEach(function(r){
        adminNotifEntityTitles[t + '|' + String(r.id)] = r.title;
      });
    });
  }));
}

function renderNotifSchedules(){
  var body = document.getElementById('notif-schedules-body'); if(!body) return;
  var head = '<div style="font-size:11px;color:#94a3b8;text-transform:uppercase;font-weight:700;margin:16px 0 6px;">Насрочени напомняния</div>' +
    '<div style="font-size:11px;color:#94a3b8;margin-bottom:8px;">Задават се от камбанката 🔔 на конкретната задача или промоция в Бюлетина — тук само се виждат, спират и трият. Ред без избрани обекти отива до ВСИЧКИ, включително ЦО.</div>';
  if (!adminNotifSchedules.length) {
    body.innerHTML = head + '<div style="text-align:center;padding:16px;color:#94a3b8;font-size:12px;">Няма насрочени напомняния.</div>';
    return;
  }
  var rows = adminNotifSchedules.map(function(s){
    var title = adminNotifEntityTitles[s.entity_type + '|' + String(s.entity_id)];
    var gone  = !title;
    var what  = '<div style="font-weight:500;font-size:12.5px;">' +
      (gone ? '<span class="ntf-sched-gone" style="color:#991b1b;">(изтрит запис)</span>' : esc(title)) + '</div>' +
      '<div style="font-size:10.5px;color:#94a3b8;">' + esc(NOTIF_ENTITY_LABELS[s.entity_type] || s.entity_type || '—') + '</div>';
    var st = notifSchedStores(s);
    var stores = st.length
      ? esc(st.join(', '))
      : '<span style="color:#b45309;font-weight:600;">до всички</span>';
    return '<tr' + (gone ? ' style="background:#fef2f2;"' : '') + '>' +
      '<td>' + what + '</td>' +
      '<td style="font-size:12px;white-space:nowrap;">' + esc(NOTIF_SCHED_TYPE_LABELS[s.schedule_type] || s.schedule_type || '—') + '</td>' +
      '<td style="font-size:12px;white-space:nowrap;">' + esc(notifSchedWhenText(s)) + '</td>' +
      '<td style="font-size:12px;white-space:nowrap;">' + esc(String(s.scheduled_time || '').slice(0,5)) + '</td>' +
      '<td style="font-size:12px;">' + stores + '</td>' +
      '<td style="font-size:12px;">' + esc(s.created_by || '—') + '</td>' +
      '<td style="font-size:12px;white-space:nowrap;">' + esc(s.last_sent_at ? notifLastRunText(s.last_sent_at) : 'никога') + '</td>' +
      '<td><label style="display:inline-flex;align-items:center;gap:6px;font-size:11px;cursor:pointer;">' +
        '<input type="checkbox" class="ntf-sched-cb" data-id="' + escAttr(s.id) + '" ' + (s.active ? 'checked' : '') +
        ' onchange="toggleAdminNotifSchedule(\'' + esc(s.id) + '\',this.checked)">' +
        (s.active ? 'вкл.' : 'спряно') + '</label></td>' +
      '<td><button onclick="deleteAdminNotifSchedule(\'' + esc(s.id) + '\')" style="border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:5px;padding:3px 8px;font-size:11px;cursor:pointer;">✕</button></td>' +
    '</tr>';
  }).join('');
  body.innerHTML = head + '<div class="tbl-wrap tbl-compact tbl-auto"><table>' +
    '<thead><tr><th>За какво</th><th>Вид</th><th>Кога</th><th>Час</th><th>Обекти</th><th>Създал</th><th>Последно изпратено</th><th>Включено</th><th></th></tr></thead>' +
    '<tbody>' + rows + '</tbody></table></div>';
}

function toggleAdminNotifSchedule(id, active){
  naUpdate('notification_schedules', { id: String(id) }, { active: !!active }).then(function(res){
    if(!res.ok){ toast('Грешка при запис: ' + sbErrMsg(res), '#dc2626'); loadNotificationsAdmin(); return; }
    logAudit('notif_schedule_toggled', { details: { id: id, active: !!active } });
    toast(active ? '✅ Пуснато' : '⏸ Спряно');
    loadNotificationsAdmin();
  });
}

function deleteAdminNotifSchedule(id){
  var s = adminNotifSchedules.filter(function(x){ return String(x.id) === String(id); })[0];
  var title = s ? adminNotifEntityTitles[s.entity_type + '|' + String(s.entity_id)] : null;
  if (!confirm('Изтрий насроченото напомняне' + (title ? ' за „' + title + '"' : '') + '? Действието е окончателно.')) return;
  naDelete('notification_schedules', { id: String(id) }).then(function(res){
    if(!res.ok){ toast('Грешка при изтриване: ' + sbErrMsg(res), '#dc2626'); return; }
    if (res.count === 0) { toast('Нямаше какво да се изтрие — списъкът е опреснен','#64748b'); loadNotificationsAdmin(); return; }
    logAudit('notif_schedule_deleted', { details: { id: id, entity_type: s ? s.entity_type : null, entity_id: s ? s.entity_id : null } });
    toast('✅ Изтрито');
    loadNotificationsAdmin();
  });
}

/* ── users.notify_groups — колоната „Групи" в списъка с потребители ─────── */

/* 'revaluation' (18.10.2026) — кой получава „Преоценка · <обект>: подадена"
   (rvRecipients в revaluation.js; от 13.11.2026 — само при обект без
   регионален) и „… одобрена от регионалния" (rvNotifyApproved). Само група на ПОТРЕБИТЕЛЯ:
   - в матрицата (NOTIF_GROUPS) я няма — notification_matrix_group_key_check
     в базата допуска само co / controlling / regional / owner / store;
   - в NOTIFY_GROUP_ORDER я няма — той е = REPORT_GROUP_KEYS (bulletin.js),
     групите на отчетите по задача, които решава send-routed-report.
   Затова е в отделен списък, показван само в редактора на групите.
   'razliki' (17.11.2026, Разлики етап 4) — същият вид група: кой получава
   „Разлики · <обект> · <доставчик>: стока или доставка без документ / няма
   входяща доставка в системата" (sdRazlikiNotify в stock-differences.js).
   От 25.11.2026 в групата е Снабдяването, не Цвети (данни, не код).
   'razliki_co' и 'razliki_barcode' (17.11.2026, Разлики етап 5а) — кой
   получава насочените междускладови редове (pack_mismatch / similar_item и
   wrong_barcode) и може да ги приключи от свое име (sdRouteNotify,
   sdCanCloseRouted в stock-differences.js). От 02.12.2026 'razliki_barcode'
   получава известие и за грешен баркод в бланка към доставчик — без
   насочване, редът остава при Контролинга.
   'online_oborot' (03.12.2026, сесия online-oborot-1) — не е група за
   известия, а ПРАВО: таб „🛒 Онлайн магазин“ (online-oborot-api го проверява
   при всяка заявка; admin го вижда и без групата). */
var NOTIFY_GROUP_LABELS = { co: 'ЦО', controlling: 'Контролинг', regional: 'Регионален', owner: 'Собственик', revaluation: 'Преоценка', razliki: 'Разлики',
  razliki_co: 'Разлики — към ЦО', razliki_barcode: 'Разлики — грешен баркод', online_oborot: '🛒 Онлайн оборот' };
var NOTIFY_GROUP_ORDER  = ['co','controlling','regional','owner'];
var NOTIFY_GROUP_USER_ONLY = ['revaluation','razliki','razliki_co','razliki_barcode','online_oborot'];
/* Групите, за които модалът няма отметка (записани от друг код или ръчно) —
   „Запази“ ги пази, не ги трие (03.12.2026). */
function notifyGroupsUnknown(list){
  var known = NOTIFY_GROUP_ORDER.concat(NOTIFY_GROUP_USER_ONLY);
  return (list || []).filter(function(k){ return known.indexOf(k) < 0; });
}

function notifyGroupsOf(u){
  var g = u && u.notify_groups;
  if (Array.isArray(g)) return g;
  if (typeof g === 'string' && g.length > 2) {
    return g.replace(/^{|}$/g,'').split(',')
      .map(function(s){ return s.trim().replace(/^"|"$/g,''); })
      .filter(Boolean);
  }
  return [];
}

/* is_regional и notify_groups са ДВЕ независими полета. Личният отчет по
   задачи (report.js / send-routed-report) чете групата „Регионален" от
   is_regional, а ЦО / Контролинг / Собственик — от notify_groups (от
   18.09.2026). Затова is_regional не се пипа тук — обединяването е отделна задача.
   Разминаването само се показва: ⚠️ на реда, без автоматична поправка. */
function notifyGroupsMismatch(u){
  return (!!(u && u.is_regional)) !== (notifyGroupsOf(u).indexOf('regional') >= 0);
}

function notifyGroupsCell(u){
  var g = notifyGroupsOf(u);
  var badges = g.length
    ? g.map(function(k){
        return '<span style="background:#eef2ff;color:#3730a3;padding:2px 7px;border-radius:20px;font-size:10px;font-weight:700;margin-right:3px;">' +
          esc(NOTIFY_GROUP_LABELS[k] || k) + '</span>';
      }).join('')
    : '<span style="color:#94a3b8;">—</span>';
  var warn = notifyGroupsMismatch(u)
    ? '<span title="is_regional и notify_groups не съвпадат — проверѝ ръчно" style="color:#b45309;font-weight:700;margin-right:4px;">⚠️</span>'
    : '';
  return warn + badges;
}

var _notifyGroupsUserId = null;
var _notifyGroupsUserName = null;
var _notifyGroupsKeep = [];

function editNotifyGroups(userId, userName){
  _notifyGroupsUserId = userId;
  _notifyGroupsUserName = userName;
  sbGet('users','id=eq.' + userId + '&select=notify_groups,is_regional').then(function(data){
    var u = (Array.isArray(data) && data[0]) ? data[0] : {};
    _notifyGroupsKeep = notifyGroupsUnknown(notifyGroupsOf(u));
    _renderNotifyGroupsModal(userName, notifyGroupsOf(u), !!u.is_regional);
  });
}

function _renderNotifyGroupsModal(userName, currentList, isRegional){
  var old = document.getElementById('notify-groups-modal-ov'); if(old) old.remove();
  var mismatch = isRegional !== (currentList.indexOf('regional') >= 0);
  var html = '<div class="bov open" id="notify-groups-modal-ov" onclick="if(event.target===this)closeNotifyGroupsModal()">' +
    '<div class="bmod" style="width:400px;">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">' +
    '<div style="font-size:15px;font-weight:700;">🔔 Групи за известия — ' + esc(userName) + '</div>' +
    '<button onclick="closeNotifyGroupsModal()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button>' +
    '</div>' +
    '<div style="font-size:11.5px;color:#64748b;margin-bottom:10px;">Групата решава кои теми стигат до човека — според матрицата в „🔔 Известия" — и кой получава личния отчет за задачите, отметнали групата в бюлетина. Група „Магазин" не се задава тук: тя следва обекта на човека.</div>' +
    (mismatch
      ? '<div style="background:#fffbeb;border:1px solid #fde68a;color:#92400e;border-radius:8px;padding:8px 10px;font-size:11.5px;margin-bottom:10px;">⚠️ is_regional = ' + (isRegional?'да':'не') + ', а групата „Регионален" ' + (isRegional?'липсва':'е сложена') + '. Двете полета се четат от различен код (личният отчет по задачи чете is_regional за „Регионален") — изравни ги съзнателно.</div>'
      : '') +
    '<div style="border:1px solid #e2e8f0;border-radius:8px;padding:8px;">' +
    NOTIFY_GROUP_ORDER.concat(NOTIFY_GROUP_USER_ONLY).map(function(k){
      return '<label style="display:flex;align-items:center;gap:8px;padding:5px 4px;font-size:13px;cursor:pointer;">' +
        '<input type="checkbox" class="ntf-grp-cb" value="' + k + '" ' + (currentList.indexOf(k)>=0?'checked':'') + '> ' +
        esc(NOTIFY_GROUP_LABELS[k]) + '</label>';
    }).join('') +
    '</div>' +
    (_notifyGroupsKeep.length
      ? '<div id="ntf-grp-keep" style="font-size:11.5px;color:#64748b;margin-top:8px;">Остават и групи без отметка тук: ' + esc(_notifyGroupsKeep.join(', ')) + '</div>'
      : '') +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">' +
    '<button onclick="closeNotifyGroupsModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button onclick="submitNotifyGroups()" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">Запази</button>' +
    '</div></div></div>';
  document.body.insertAdjacentHTML('beforeend', html);
}

function closeNotifyGroupsModal(){
  var ov = document.getElementById('notify-groups-modal-ov'); if(ov) ov.remove();
  _notifyGroupsUserId = null;
  _notifyGroupsUserName = null;
  _notifyGroupsKeep = [];
}

function submitNotifyGroups(){
  /* Колоната е NOT NULL — при нула отметки се пише празен масив, не null. */
  var sel = [].map.call(document.querySelectorAll('.ntf-grp-cb:checked'), function(cb){ return cb.value; });
  /* Непознатите групи (без отметка в модала) остават — иначе „Запази“ би ги изтрил. */
  _notifyGroupsKeep.forEach(function(k){ if(sel.indexOf(k) < 0) sel.push(k); });
  adminUsers('update', _notifyGroupsUserId, { notify_groups: sel }).then(function(res){
    if(!res.ok){ toast('Грешка при запис: ' + sbErrMsg(res), '#dc2626'); return; }
    logAudit('user_notify_groups_changed', {
      details: { target_user_id: _notifyGroupsUserId, target_user_name: _notifyGroupsUserName, groups: sel }
    });
    toast('✅ Групите са записани');
    closeNotifyGroupsModal();
    loadUsersAdmin();
  });
}

/* ══════════════════════════════════════════
   📋 КОЙ КАКВО ПОЛУЧАВА (Теодор 11.11, етап 2б, 12.11.2026)
   Таблица човек × писмо в подтаб „📧 Отчети" (същото право като картата —
   notifCanSee). Правилата НЕ се смятат тук: всяка колона е отговорът на
   функцията, която праща писмото, в режим {"recipients_only":true} — нищо не
   се праща. Едно извикване на функция при бутона „Зареди", не при всяко
   отваряне на Администрация. Провал на източник → колоните му са „—" с
   червено „не се зареди", останалите се показват.
   Тук остават само: имената на колоните и резервният им час (истинският е от
   rpc/report_cron_schedule и notification_topics), етикетът на ролята (от
   users) и описанието на писмата от браузъра (WHO_BROWSER_MAILS — сверено с
   извикванията на sendEmail / llMailTo в tests/admin-who-gets.test.js).
   ══════════════════════════════════════════ */
var WHO_SOURCES = {
  ssr:      'send-scheduled-report',
  oborot:   'send-oborot-report',
  routed:   'send-routed-report',
  bulletin: 'bulletin-notify'
};
/* Колоните = писмата по крон. Списъкът се сверява в теста с типовете в
   send-scheduled-report (REPORT_RO_TYPES), темите с имейл в bulletin-notify
   (RO_TOPIC_KEYS без само-push) и cron.job (14, 16, 11 → task_report). */
var WHO_COLS = [
  { key: 'daily',       src: 'ssr', label: 'Дневен',              when: '21:00',        cron: 'daily' },
  { key: 'weekly',      src: 'ssr', label: 'Седмичен',            when: 'нд 21:00',     cron: 'weekly' },
  { key: 'pallets',     src: 'ssr', label: 'Палети',              when: 'пт 18:00',     cron: 'pallets' },
  { key: 'warehouse',   src: 'ssr', label: 'Склад',               when: 'нд 21:00',     cron: 'warehouse' },
  { key: 'co_overdue',  src: 'ssr', label: 'Просрочени КЗ',       when: 'пн–пт 08:00',  cron: 'co_overdue' },
  { key: 'minus_multi', src: 'ssr', label: 'Минуси повтарящи се', when: 'пн 11:00',     cron: 'minus_multi' },
  { key: 'oborot',      src: 'oborot', label: 'Оборот',           when: '20:45' },
  { key: 'weekly_routed', src: 'routed', label: 'Задачи седмично', when: 'пн 08:10' },
  { key: 'task_report', src: 'routed', label: 'Отчети по задача', when: 'по графика на реда' },
  { key: 'overdue_tasks',   src: 'bulletin', label: 'Просрочени задачи', when: 'пн–пт 08:15' },
  { key: 'deadline_passed', src: 'bulletin', label: 'Изтекъл срок',      when: '15 мин след часа' },
  { key: 'promo_expiring',  src: 'bulletin', label: 'Промоции',          when: '08:30' },
  { key: 'loading_lists_pending', src: 'bulletin', label: 'Товарни листи 2 работни дни', when: 'пн–пт 09:00' },
  { key: 'store_open_items', src: 'bulletin', label: 'Незавършено за обекта', when: 'пн–пт 07:45' },
  { key: 'store_open_items_regional', src: 'bulletin', label: 'Незавършено — регионални', when: 'пн–пт 08:00' },
  { key: 'store_today_left', src: 'bulletin', label: 'Какво остава за днес', when: 'пн–пт 16:50, сб–нд 16:00' }
];
/* Теми само с push — не са колона, а ред под таблицата. */
var WHO_PUSH_ONLY = ['today_deadlines', 'minus_unfilled'];
/* Писмата от браузъра — правило, не имена (получателите зависят от обекта
   на действието). sites = файл:функция с извикването на sendEmail / llMailTo. */
var WHO_BROWSER_MAILS = [
  { mail: 'Товарен лист — изпратен', on: '„Изпрати" лист от склада', who: 'акаунтите на всеки обект в листа (+ push, PDF)', sites: ['loading.js:llNotifySent'] },
  { mail: 'Товарен лист — извънреден ред', on: 'обектът добавя ред', who: 'акаунтите на склада + регионалните на обекта', sites: ['loading.js:llNotifyRowAdded'] },
  { mail: 'Товарен лист — одобрен / отхвърлен ред', on: 'складът решава', who: 'акаунтите на обекта', sites: ['loading.js:llNotifyRowDecided'] },
  { mail: 'Товарен лист — приключен / с липси', on: 'обектът приключва листа', who: 'акаунтите на склада', sites: ['loading.js:llNotifyClosed'] },
  { mail: 'Товарен лист — товар за друг обект', on: 'обектът маркира „🔀 За друг обект"', who: 'акаунтите на склада + регионалните на обекта + акаунтите на обекта, за който е стоката (+ push до склада и до него)', sites: ['loading.js:llNotifyWrongStore'] },
  { mail: 'Товарен лист — уреден товар за друг обект', on: 'складът „✅ Уредено"', who: 'акаунтите на обекта, който е маркирал (+ push)', sites: ['loading.js:llNotifyWrongSettled'] },
  { mail: 'Пикинг — „🚚 Тръгна"', on: 'складът пуска транспорта', who: 'акаунтите на обекта, които са в app_settings.picking_users', sites: ['picking.js:pkNotifyShipment'] },
  { mail: 'Палети — теглене (предстои / промяна / отменено)', on: 'Снабдяване / admin създава, променя или отменя теглене', who: 'активните акаунти на всеки обект в тегленето (+ push)', sites: ['pallets.js:ppkNotify'] },
  { mail: 'Разлики — до доставчик', on: '„✉️ Изпрати" (Контролинг, admin)', who: 'ръчно въведени адреси (до / копие / отговор)', sites: ['stock-differences.js:sendDiffEmail'] },
  { mail: 'Разлики — стока или доставка без документ / няма входяща', on: 'обектът подава бланка към доставчик с една от двете отметки', who: 'група „Разлики" — Снабдяването (+ push)', sites: ['stock-differences.js:sdRazlikiNotify'] },
  { mail: 'Разлики — насочен междускладов ред / грешен баркод от доставчик', on: 'обектът подава междускладова бланка с грешен баркод / опаковка / сходен артикул / увредена стока, или бланка към доставчик с грешен баркод (редът остава при Контролинга)', who: 'грешен баркод → група „Разлики — грешен баркод"; опаковка, сходен → група „Разлики — към ЦО"; увредена → регионалните на обекта (+ push)', sites: ['stock-differences.js:sdRouteNotify'] },
  { mail: 'Разлики — ред, предаден от склада на Контролинг', on: 'логистичният склад натиска „➡️ Към Контролинг“ по междускладов ред (с коментар)', who: 'група „Разлики — към ЦО" (+ push)', sites: ['stock-differences.js:sdToCONotify'] },
  { mail: 'Разлики между обекти — нова бланка / „Не съм съгласен“', on: 'обектът-получател подава бланка „Между обекти“; изпращачът отговаря „Не съм съгласен“', who: 'подаване → управителят и складът на обекта изпращач; „Не съм съгласен“ → регионалните на двата обекта + група „Контролинг“ (+ push; отговор, потвърждение и приключване — само push)', sites: ['stock-differences.js:sdBsNotify'] },
  { mail: 'Разлики — сторно бележка / отговор', on: 'бележка или отговор по разлика', who: 'бележка → управител и склад на обекта; отговор → авторът', sites: ['stock-differences.js:sdNoteNotify'] },
  { mail: 'Преоценка — подадено', on: 'обектът подава', who: 'регионалните на обекта + одобряващите от app_settings.revaluation_approvers; без тях — група „преоценка"', sites: ['revaluation.js:rvNotify'] },
  { mail: 'Преоценка — одобрено', on: 'регионалният одобрява бланката', who: 'група „преоценка"', sites: ['revaluation.js:rvNotifyApproved'] },
  { mail: 'Преоценка — върната', on: 'регионалният връща бланката с коментар', who: 'управителят и складът на обекта', sites: ['revaluation.js:rvNotifyReturned'] },
  { mail: 'Преоценка — обработено', on: 'ЦО отбелязва обработено', who: 'акаунтите на обекта + копие app_settings.revaluation_done_cc', sites: ['revaluation.js:rvCoNotifyDone'] },
  { mail: 'Чек лист', on: '„✉️ Изпрати"', who: 'по един адрес на отметнат обект (управител, първо фирменият адрес)', sites: ['checklist.js:submitChecklistSend'] },
  { mail: 'Бюлетин — седмичен дайджест', on: 'меню „Имейл" / понеделнишкият банер', who: 'всички активни управители', sites: ['email.js:sendWeeklyDigest'] },
  { mail: 'Тест на имейл нотификации', on: 'бутон в Бюлетина', who: 'въведеният адрес', sites: ['email.js:sendTestEmail'] },
  { mail: 'Общи отчети — „Тест до мен"', on: 'бутон в „📧 Общи отчети"', who: 'натиснилият (тема с „(тест)")', sites: ['report.js:sendDailyReportTest', 'report.js:sendWeeklyReportTest', 'report.js:sendPalletsReportTest', 'report.js:sendWarehouseReportTest', 'report.js:sendMinusMultiReportTest'] },
  { mail: 'Седмичен по задачи — тест', on: 'функцията стои, бутонът е махнат (02.09.2026)', who: 'въведеният тестов адрес', sites: ['report.js:sendWeeklyReportRouted'] }
];
var WHO_ROLE_CATS = ['регионален', 'управител', 'склад', 'контролинг', 'ЦО', 'owner', 'преоценка', 'разлики', 'друг', 'външен адрес'];
var WHO_DAY_SHORT = ['нд', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
var WHO_ISO_SHORT = { 1: 'пн', 2: 'вт', 3: 'ср', 4: 'чт', 5: 'пт', 6: 'сб', 7: 'нд' };
var WHO_DOW_KEY = { mon: 'пн', tue: 'вт', wed: 'ср', thu: 'чт', fri: 'пт', sat: 'сб', sun: 'нд' };
var whoState = null;
var whoFilter = { role: '', store: '', q: '' };
var whoBusy = false;

function whoCanSee(){ return notifCanSee(); }

function whoShellHtml(){
  return '<div style="font-size:11px;color:#94a3b8;text-transform:uppercase;font-weight:700;margin:16px 0 6px;">📋 Справка: кой какво получава</div>' +
    '<div style="font-size:11.5px;color:#64748b;margin-bottom:8px;">Кой човек какви автоматични писма получава — по правилата на самите функции, без да се праща нищо.</div>' +
    '<button type="button" class="btn btn-sm" id="who-load-btn" onclick="whoLoad(this)">📋 Зареди</button>' +
    '<div id="who-out" style="margin-top:10px;"></div>';
}
function renderWhoGetsShell(){
  var body = document.getElementById('notif-whogets-body'); if (!body) return;
  if (!whoCanSee()) { body.innerHTML = ''; body.style.display = 'none'; return; }
  body.style.display = '';
  body.innerHTML = whoShellHtml();
  if (whoState) whoRender();
}

/* POST към функция; {ok, data, err}. Тялото се чете като текст — 401 от
   gateway-я не е JSON. */
function whoEdgeCall(fn, payload){
  return edgeWithReauth(function(){
  var body = { session: currentSession };
  for (var k in payload) if (Object.prototype.hasOwnProperty.call(payload, k)) body[k] = payload[k];
  return fetch(SB_URL + '/functions/v1/' + fn, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + SB_KEY, 'apikey': SB_KEY },
    body: JSON.stringify(body)
  }).then(function(r){
    return r.text().then(function(txt){
      var d; try { d = JSON.parse(txt); } catch (e) { d = { message: txt }; }
      if (!r.ok || !d || d.ok === false) return { ok: false, status: r.status, data: d, err: String((d && (d.error || d.message)) || ('HTTP ' + r.status)).slice(0, 150) };
      return { ok: true, data: d };
    });
  }).catch(function(e){ return { ok: false, err: String((e && e.message) || e).slice(0, 150) }; });
  });
}
/* Отговорът трябва да има формата на recipients_only, иначе е грешка, не празнота. */
function whoCheckShape(src, r){
  if (!r || !r.ok) return r || { ok: false, err: 'няма отговор' };
  var d = r.data || {};
  var good = src === 'ssr' ? (!!d.types && typeof d.types === 'object')
    : src === 'oborot' ? Array.isArray(d.personal)
    : src === 'routed' ? (d.recipients_only === true && !!d.weekly)
    : (!!d.topics && typeof d.topics === 'object');
  return good ? r : { ok: false, err: 'неочакван отговор (няма recipients_only)' };
}

function whoLoad(btn){
  if (whoBusy || !whoCanSee()) return;
  whoBusy = true;
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Зареждане...'; }
  var keys = Object.keys(WHO_SOURCES);
  /* dry_run:true — ПРЕДПАЗИТЕЛ: стара версия на функция (преди деплоя или след
     връщане назад) не познава recipients_only и би минала по пътя на пращането;
     с dry_run тя само симулира. Новите проверяват recipients_only ПРЕДИ dry_run. */
  Promise.all(keys.map(function(k){ return whoEdgeCall(WHO_SOURCES[k], { recipients_only: true, dry_run: true }); }).concat([
    /* Изричен select= — users никога не се чете със select=* от клиента. */
    sbGet('users', 'active=eq.true&select=email,display_name,role,store_name,is_regional,notify_groups,assigned_stores', true),
    sbGet('rpc/report_cron_schedule', '', true)
  ])).then(function(res){
    var by = {};
    keys.forEach(function(k, i){ by[k] = whoCheckShape(k, res[i]); });
    var cron = {};
    (Array.isArray(res[keys.length + 1]) ? res[keys.length + 1] : []).forEach(function(c){ if (c && c.kind) cron[c.kind] = c; });
    whoState = whoBuild(by, Array.isArray(res[keys.length]) ? res[keys.length] : [], cron);
    whoState.at = new Date();
    whoBusy = false;
    renderWhoGetsShell();
  }).catch(function(e){
    whoBusy = false;
    if (btn) { btn.disabled = false; btn.textContent = '📋 Зареди'; }
    toast('❌ Таблицата не се зареди: ' + String((e && e.message) || e).slice(0, 150), '#dc2626');
  });
}

function whoLow(e){ return String(e || '').trim().toLowerCase(); }

/* Роля / отдел — от users, само за надпис и филтър (не решава кой получава). */
function whoGroupsOf(u){
  var g = u && u.notify_groups;
  if (Array.isArray(g)) return g;
  if (typeof g === 'string' && g.length > 2) return g.replace(/^{|}$/g, '').split(',').map(function(s){ return s.trim().replace(/^"|"$/g, ''); });
  return [];
}
function whoRoleOf(u){
  if (!u) return { label: 'външен адрес', cats: ['външен адрес'] };
  var g = whoGroupsOf(u), parts = [], cats = [];
  var put = function(cat, label){ if (cats.indexOf(cat) < 0) cats.push(cat); parts.push(label); };
  if (u.is_regional === true) put('регионален', 'регионален');
  if (u.role === 'manager') put('управител', 'управител · ' + (u.store_name || '—'));
  if (u.role === 'logistics') put('склад', 'склад · ' + (u.store_name || '—'));
  if (u.role === 'trz') put('ТРЗ', 'ТРЗ');
  if (g.indexOf('controlling') >= 0) put('контролинг', 'контролинг');
  if (g.indexOf('co') >= 0) put('ЦО', 'ЦО');
  if (g.indexOf('owner') >= 0) put('owner', 'owner');
  if (g.indexOf('revaluation') >= 0) put('преоценка', 'преоценка');
  if (g.indexOf('razliki') >= 0 || g.indexOf('razliki_co') >= 0 || g.indexOf('razliki_barcode') >= 0) put('разлики', 'разлики');
  if (!cats.length) put('друг', (u.role || '—') + (u.store_name ? ' · ' + u.store_name : ''));
  return { label: parts.join(' · '), cats: cats };
}

/* Къс час от реда на report_cron_schedule: „пт 18:00", „пн–пт 08:00". */
function whoCronShort(c){
  if (!c || c.hour_sofia === null || c.hour_sofia === undefined) return null;
  var d = String(c.dow), day;
  if (d === '*') day = '';
  else if (/^[0-6]$/.test(d)) day = WHO_DAY_SHORT[+d];
  else if (/^[0-6]-[0-6]$/.test(d)) day = WHO_DAY_SHORT[+d.charAt(0)] + '–' + WHO_DAY_SHORT[+d.charAt(2)];
  else day = 'cron „' + d + '"';
  var mm = (c.minute === null || c.minute === undefined) ? '??' : String(c.minute).padStart(2, '0');
  return (day ? day + ' ' : '') + String(c.hour_sofia).padStart(2, '0') + ':' + mm + (c.active === false ? ' (спряно)' : '');
}
/* Къс час на тема от notification_topics (отговорът я носи). */
function whoTopicShort(t){
  if (!t || !t.scheduled_time) return null;
  var hm = String(t.scheduled_time).slice(0, 5), day = '';
  if (t.schedule_type === 'weekly') day = WHO_DOW_KEY[t.day_of_week] || String(t.day_of_week || '');
  else {
    var w = notifWeekdays(t).slice().sort(function(a, b){ return a - b; });
    if (w.join(',') === '1,2,3,4,5') day = 'пн–пт';
    else if (w.length && w.length < 7) day = w.map(function(n){ return WHO_ISO_SHORT[n]; }).join(', ');
  }
  return (day ? day + ' ' : '') + hm;
}

function whoBuild(by, users, cron){
  var people = {}, err = {}, meta = {}, extra = { push: [] };
  var uBy = {};
  users.forEach(function(u){ if (u && u.email) uBy[whoLow(u.email)] = u; });
  var add = function(email, name, col, cell){
    var k = whoLow(email); if (!k) return;
    var p = people[k];
    if (!p) {
      var u = uBy[k];
      p = people[k] = { email: (u && u.email) || String(email).trim(), name: (u && u.display_name) || name || String(email).trim(),
        store: u ? (u.store_name || '') : '', own: whoOwnStores(u), role: whoRoleOf(u), cells: {} };
    }
    var c = p.cells[col];
    if (!c) { p.cells[col] = { all: !!cell.all, stores: (cell.stores || []).slice(), cond: !!cell.cond, text: cell.text || '', title: cell.title || '' }; return; }
    c.all = c.all || !!cell.all;
    (cell.stores || []).forEach(function(s){ if (c.stores.indexOf(s) < 0) c.stores.push(s); });
    c.cond = c.cond && !!cell.cond;
    if (c.all || c.stores.length) c.text = '';
  };
  var scopeCell = function(r){
    if (r.channel === 'push') return { text: 'само push' };
    if (r.scope === 'all') return { all: true };
    if (r.scope === 'own_tasks') return { text: 'своите задачи' };
    return { stores: r.stores || [], text: (r.stores && r.stores.length) ? '' : 'без обекти' };
  };
  WHO_COLS.forEach(function(col){
    var s = by[col.src];
    meta[col.key] = { when: col.when, notes: [] };
    if (col.cron && cron[col.cron]) meta[col.key].when = whoCronShort(cron[col.cron]) || col.when;
    if (!s || !s.ok) { err[col.key] = (s && s.err) || 'не се зареди'; return; }
    var d = s.data;
    if (col.src === 'ssr') {
      var t = d.types[col.key];
      if (!t || t.error) { err[col.key] = (t && t.error) || 'липсва в отговора'; return; }
      (t.general || []).forEach(function(e){ add(e, null, col.key, { all: true }); });
      (t.personal || []).forEach(function(p){
        var st = p.stores || [];
        add(p.email, p.name, col.key, { stores: st, cond: !!p.conditional, text: st.length ? '' : 'без обекти' });
      });
      if (col.key === 'minus_multi') meta[col.key].notes.push('условно = само при минуси в обектите му');
    } else if (col.src === 'oborot') {
      d.personal.forEach(function(p){
        add(p.email, p.name, col.key, p.all ? { all: true } : { stores: p.stores || [], text: (p.stores && p.stores.length) ? '' : 'без обекти' });
      });
    } else if (col.src === 'routed') {
      if (d.active === false) meta[col.key].notes.push('темата е изключена — не тръгва');
      if (d.test_email) meta[col.key].notes.push('⚠ тестов режим: всичко до ' + d.test_email);
      if (col.key === 'weekly_routed') {
        meta[col.key].when = whoTopicShort({ schedule_type: 'weekly', day_of_week: d.day_of_week, scheduled_time: d.scheduled_time }) || col.when;
        if (d.weekly.error) { err[col.key] = d.weekly.error; return; }
        if (d.weekly.week) meta[col.key].notes.push('по задачите от ' + d.weekly.week);
        (d.weekly.personal || []).forEach(function(p){
          add(p.email, p.name, col.key, { text: p.zadachi + (p.zadachi === 1 ? ' задача' : ' задачи'), title: (p.titles || []).join('\n') });
        });
      } else {
        var agg = {}, order = [];
        (d.task_reports || []).forEach(function(tr){
          (tr.personal || []).forEach(function(p){
            var k = whoLow(p.email); if (!k) return;
            if (!agg[k]) { agg[k] = { email: p.email, name: p.name, titles: [] }; order.push(k); }
            agg[k].titles.push((tr.title || '') + (tr.scheduled_time ? ' · ' + String(tr.scheduled_time).slice(0, 5) : ''));
          });
        });
        order.forEach(function(k){
          var a = agg[k];
          add(a.email, a.name, col.key, { text: a.titles.length + (a.titles.length === 1 ? ' отчет' : ' отчета'), title: a.titles.join('\n') });
        });
        meta[col.key].notes.push((d.task_reports || []).length + ' активни реда');
      }
    } else {
      var tp = d.topics[col.key];
      if (!tp || tp.error) { err[col.key] = (tp && tp.error) || 'липсва в отговора'; return; }
      meta[col.key].when = whoTopicShort(tp) || col.when;
      if (tp.active === false) meta[col.key].notes.push('темата е изключена — не тръгва');
      if (tp.test_email) meta[col.key].notes.push('⚠ тестов режим: всичко до ' + tp.test_email);
      if (col.key === 'deadline_passed') {
        (tp.personal || []).forEach(function(p){
          var ts = p.tasks || [];
          add(p.email, p.name, col.key, { text: ts.length + (ts.length === 1 ? ' задача' : ' задачи'),
            title: ts.map(function(x){ return x.title + ' · ' + x.slot; }).join('\n') });
        });
      } else {
        (tp.personal || []).forEach(function(p){ add(p.email, p.name, col.key, scopeCell(p)); });
      }
      if (tp.conditional === 'creators') meta[col.key].notes.push('+ авторът на задача с неотметнат ред');
      if (col.key === 'loading_lists_pending') {
        (tp.store_accounts || []).forEach(function(a){ add(a.email, a.name, col.key, { stores: [a.store], cond: true }); });
        meta[col.key].notes.push('акаунтите на обекта — само при неприет лист');
      }
    }
  });
  /* Само push — ред под таблицата. */
  var bt = by.bulletin;
  WHO_PUSH_ONLY.forEach(function(k){
    if (!bt || !bt.ok) { extra.push.push({ key: k, err: (bt && bt.err) || 'не се зареди' }); return; }
    var tp = bt.data.topics[k];
    if (!tp || tp.error) { extra.push.push({ key: k, err: (tp && tp.error) || 'липсва в отговора' }); return; }
    extra.push.push({ key: k, label: tp.label || k, when: whoTopicShort(tp) || '', active: tp.active !== false,
      stores: tp.push_stores || [] });
  });
  var list = Object.keys(people).map(function(k){ return people[k]; })
    .sort(function(a, b){ return String(a.name).localeCompare(String(b.name), 'bg'); });
  return { people: list, err: err, meta: meta, extra: extra };
}

/* „Обекти" на човека (12.11.2026): регионален и ТРЗ → assigned_stores; иначе обектът
   на акаунта (управител / склад / инфо / каса); ЦО и външен адрес → празно.
   Само за показване — кой какво получава решават функциите. */
function whoOwnStores(u){
  if (!u) return [];
  if (u.is_regional === true || u.role === 'trz') return (Array.isArray(u.assigned_stores) ? u.assigned_stores : []).filter(Boolean);
  return u.store_name && u.store_name !== 'Централен офис' ? [u.store_name] : [];
}
/* Едни и същи обекти — като МНОЖЕСТВО, не по ред (функциите връщат и сортирани). */
function whoSameSet(a, b){
  if (!a.length || a.length !== b.length) return false;
  return a.every(function(s){ return b.indexOf(s) >= 0; }) && b.every(function(s){ return a.indexOf(s) >= 0; });
}
/* Клетката В ТАБЛИЦАТА: списъкът, равен на „Обекти" → „✓ своите" (пълният — в
   title). Подмножество / различен — пълният списък. Excel ползва whoCellText. */
function whoCellShown(c, own){
  if (!c) return { text: '', title: '' };
  if (!c.text && !c.all && whoSameSet(c.stores, own || [])) {
    return { text: c.cond ? 'условно · своите' : '✓ своите', title: c.stores.join(', ') + (c.title ? '\n' + c.title : '') };
  }
  return { text: whoCellText(c), title: c.title || '' };
}

/* Текстът на клетка — пълният; така е и в Excel. */
function whoCellText(c){
  if (!c) return '';
  var t = c.text ? c.text : c.all ? '✓ всички' : (c.stores.length ? c.stores.join(', ') : '✓');
  return c.cond ? 'условно · ' + t : t;
}
function whoStores(){
  var seen = {}, out = [];
  (whoState ? whoState.people : []).forEach(function(p){
    var put = function(s){ if (s && !seen[s]) { seen[s] = 1; out.push(s); } };
    put(p.store);
    Object.keys(p.cells).forEach(function(k){ p.cells[k].stores.forEach(put); });
  });
  return out.sort(function(a, b){ return a.localeCompare(b, 'bg'); });
}
function whoVisible(){
  if (!whoState) return [];
  var f = whoFilter, q = whoLow(f.q);
  return whoState.people.filter(function(p){
    if (f.role && p.role.cats.indexOf(f.role) < 0) return false;
    if (q && whoLow(p.name).indexOf(q) < 0 && whoLow(p.email).indexOf(q) < 0) return false;
    if (f.store) {
      var hit = p.store === f.store || Object.keys(p.cells).some(function(k){
        var c = p.cells[k]; return c.all || c.stores.indexOf(f.store) >= 0;
      });
      if (!hit) return false;
    }
    return true;
  });
}
function whoAtText(d){
  var p2 = function(n){ return (n < 10 ? '0' : '') + n; };
  return p2(d.getDate()) + '.' + p2(d.getMonth() + 1) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
}
function whoSetFilter(k, v){ whoFilter[k] = v; whoRenderTable(); }

function whoRender(){
  var out = document.getElementById('who-out'); if (!out || !whoState) return;
  var st = whoState, errs = Object.keys(st.err);
  var roles = WHO_ROLE_CATS.filter(function(c){ return st.people.some(function(p){ return p.role.cats.indexOf(c) >= 0; }); });
  var h = '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px;">' +
    '<span id="who-at" style="font-size:12px;color:#334155;font-weight:600;">Данни към ' + whoAtText(st.at) + '</span>' +
    '<button type="button" class="btn btn-sm" id="who-xlsx-btn" onclick="whoExportXlsx()">⬇ Excel</button>' +
    '<select id="who-f-role" onchange="whoSetFilter(\'role\', this.value)" style="font-size:12px;"><option value="">Всички роли</option>' +
    roles.map(function(r){ return '<option value="' + escAttr(r) + '"' + (whoFilter.role === r ? ' selected' : '') + '>' + esc(r) + '</option>'; }).join('') + '</select>' +
    '<select id="who-f-store" onchange="whoSetFilter(\'store\', this.value)" style="font-size:12px;"><option value="">Всички обекти</option>' +
    whoStores().map(function(s){ return '<option value="' + escAttr(s) + '"' + (whoFilter.store === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select>' +
    '<input id="who-f-q" type="search" placeholder="Търси по име" value="' + escVal(whoFilter.q) + '" oninput="whoSetFilter(\'q\', this.value)" style="font-size:12px;min-width:140px;">' +
    '</div>';
  if (errs.length) {
    var srcs = {};
    errs.forEach(function(k){ var c = WHO_COLS.filter(function(x){ return x.key === k; })[0]; srcs[WHO_SOURCES[c.src]] = st.err[k]; });
    h += '<div id="who-errors" style="font-size:12px;color:#dc2626;margin-bottom:8px;">❌ Не се зареди: ' +
      Object.keys(srcs).map(function(s){ return esc(s) + ' (' + esc(srcs[s]) + ')'; }).join('; ') + '</div>';
  }
  h += '<div id="who-table-wrap"></div>';
  /* Само push */
  h += '<div id="who-push" style="margin-top:10px;font-size:12px;color:#334155;"><b>Само push, по обект (без имейл):</b><ul style="margin:4px 0 0 18px;padding:0;">' +
    st.extra.push.map(function(p){
      if (p.err) return '<li class="who-push-row" data-key="' + escAttr(p.key) + '" style="color:#dc2626;">' + esc(p.key) + ' — не се зареди (' + esc(p.err) + ')</li>';
      return '<li class="who-push-row" data-key="' + escAttr(p.key) + '">' + esc(p.label) + (p.when ? ' · ' + esc(p.when) : '') +
        (p.active ? '' : ' · изключена') + ' — ' + (p.stores.length ? p.stores.length + ' обекта' : 'няма обекти') + '</li>';
    }).join('') + '</ul></div>';
  /* При действие в портала */
  h += '<div id="who-browser" style="margin-top:12px;"><div style="font-size:12px;font-weight:700;color:#0f172a;margin-bottom:4px;">При действие в портала</div>' +
    '<div class="tbl-wrap tbl-compact tbl-auto"><table><thead><tr><th>Писмо</th><th>При какво</th><th>Кой го получава</th></tr></thead><tbody>' +
    WHO_BROWSER_MAILS.map(function(m){
      return '<tr class="who-browser-row"><td>' + esc(m.mail) + '</td><td>' + esc(m.on) + '</td><td>' + esc(m.who) + '</td></tr>';
    }).join('') + '</tbody></table></div></div>';
  out.innerHTML = h;
  whoRenderTable();
}

function whoRenderTable(){
  var wrap = document.getElementById('who-table-wrap'); if (!wrap || !whoState) return;
  var st = whoState, rows = whoVisible();
  var h = '<div style="font-size:11.5px;color:#64748b;margin-bottom:4px;" id="who-count">' + rows.length + ' души</div>' +
    /* tbl-compact БЕЗ tbl-auto (table-layout:fixed) свиваше 17 колони в картата и
       имейлът излизаше в съседната клетка. tbl-auto = лейаут по съдържанието;
       overflow-x:auto inline — на ≥1200px tbl-compact е overflow:visible и
       широката таблица иначе би избутала страницата. position:static на
       заглавките — закаченият thead на tbl-compact (top: височината на
       навигацията) вътре в кутия с overflow-x се измества и покрива първия ред. */
    '<div class="tbl-wrap tbl-compact tbl-auto" style="overflow-x:auto;"><table id="who-table"><thead><tr><th style="position:static;">Име</th><th style="position:static;">Имейл</th>' +
    '<th style="position:static;min-width:120px;">Роля / отдел</th><th data-col="own" style="position:static;white-space:normal;min-width:110px;">Обекти</th>';
  WHO_COLS.forEach(function(c){
    var m = st.meta[c.key] || { when: c.when, notes: [] };
    h += '<th data-col="' + c.key + '" style="position:static;white-space:normal;min-width:90px;" title="' + escAttrVal(m.notes.join('\n')) + '">' + esc(c.label) +
      '<div style="font-weight:400;font-size:10.5px;color:#64748b;">' + esc(m.when) + '</div>' +
      (st.err[c.key] ? '<div class="who-col-err" style="font-weight:600;font-size:10.5px;color:#dc2626;">не се зареди</div>' : '') +
      (m.notes.length ? '<div style="font-weight:400;font-size:10px;color:#94a3b8;">' + esc(m.notes.join(' · ')) + '</div>' : '') + '</th>';
  });
  h += '</tr></thead><tbody>';
  if (!rows.length) h += '<tr><td colspan="' + (4 + WHO_COLS.length) + '" style="text-align:center;color:#94a3b8;">Няма хора по този филтър</td></tr>';
  rows.forEach(function(p){
    /* Имейлът се ПРЕНАСЯ (overflow-wrap:anywhere), не се реже — цял е видим и се копира. */
    h += '<tr class="who-row" data-email="' + escAttr(whoLow(p.email)) + '"><td style="min-width:110px;">' + esc(p.name) + '</td>' +
      '<td class="who-email" style="font-size:11px;min-width:140px;max-width:200px;white-space:normal;overflow-wrap:anywhere;">' + esc(p.email) + '</td>' +
      '<td style="font-size:11px;min-width:120px;white-space:normal;">' + esc(p.role.label) + '</td>' +
      '<td data-col="own" style="font-size:11px;min-width:110px;white-space:normal;">' + escVal((p.own || []).join(', ')) + '</td>';
    WHO_COLS.forEach(function(c){
      if (st.err[c.key]) { h += '<td data-col="' + c.key + '" style="color:#dc2626;text-align:center;">—</td>'; return; }
      var cell = p.cells[c.key], sh = whoCellShown(cell, p.own);
      h += '<td data-col="' + c.key + '" style="font-size:11px;min-width:80px;white-space:normal;' + (cell && cell.cond ? 'color:#92400e;' : '') + '"' +
        (sh.title ? ' title="' + escAttr(sh.title) + '"' : '') + '>' + escVal(sh.text) + '</td>';
    });
    h += '</tr>';
  });
  wrap.innerHTML = h + '</tbody></table></div>';
}

function whoExportXlsx(){
  if (!whoState) return;
  if (typeof XLSX === 'undefined') { toast('Excel библиотеката не е заредена', '#dc2626'); return; }
  var st = whoState;
  var head = ['Име', 'Имейл', 'Роля / отдел'].concat(WHO_COLS.map(function(c){ return c.label + ' (' + ((st.meta[c.key] || {}).when || c.when) + ')'; }));
  var aoa = [['Кой какво получава — данни към ' + whoAtText(st.at)], head];
  whoVisible().forEach(function(p){
    aoa.push([p.name, p.email, p.role.label].concat(WHO_COLS.map(function(c){
      return st.err[c.key] ? '— не се зареди' : whoCellText(p.cells[c.key]);
    })));
  });
  var wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Кой какво получава');
  var d = st.at, p2 = function(n){ return (n < 10 ? '0' : '') + n; };
  XLSX.writeFile(wb, 'koy-kakvo-poluchava-' + d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + '.xlsx');
}
