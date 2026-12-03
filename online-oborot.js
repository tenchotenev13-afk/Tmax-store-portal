/* online-oborot.js — таб „🛒 Онлайн магазин“: оборотът на онлайн магазина по
   дни (сесия online-oborot-1, етап 1, 03.12.2026; Теодор — писмо 26.11,
   отговори 03.12 от Теодор и Милена Желязкова).

   Данните са САМО през едж функцията online-oborot-api (пропускът
   currentSession): таблицата online_turnover е без права за anon — не добавяй
   sbGet/sbPost към нея. Кой вижда таба решава функцията („me“): активен admin
   или група 'online_oborot' в users.notify_groups. Скритият бутон не е
   защитата — функцията проверява при всяка заявка.

   Онлайн магазинът не е обект: няма store_name. Събота / неделя и бъдещ ден
   се отказват от функцията. Оборотът е едно число (EUR; 2025 е в лева — от
   вноса), може да е празен; петте бройки — задължителни.

   Проверката на числата е oorValidate — копие ТЕКСТ В ТЕКСТ в
   supabase/functions/online-oborot-api/rule.js (tests/online-oborot-rule-sync.test.js).
   Етап 2 (писмото с вечерния оборот, сравнение по месеци) — не е тук. */

var OOR_COUNTS = [['invoices','бр. фактури'],['ki_returns_cod','бр. КИ/върнати пратки НП'],['refused_cod','бр. отказани поръчки НП'],
  ['unconfirmed','бр. непотвърдени'],['complaints','бр. постъпили рекламации']];
var OOR_MONTHS = ['Януари','Февруари','Март','Април','Май','Юни','Юли','Август','Септември','Октомври','Ноември','Декември'];
var OOR_DOW = ['Нд','Пн','Вт','Ср','Чт','Пт','Сб'];
var oorOk = false, oorMe = null, oorMeSeq = 0;
var oorRows = [], oorYear = 0, oorMonth = '', oorEditId = null, oorListSeq = 0, oorBusy = false;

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

/* ─── online-oborot-api ─────────────────────────────────────────────────
   {ok, status, data}. 401 session_expired → модалът за повторен вход
   (kasaReauth, shared.js) и още една заявка с новия пропуск. */
function oorApi(action, payload){
  var send = function(){
    var body = { action: action, session: (typeof currentSession !== 'undefined' ? currentSession : null) };
    for(var k in (payload || {})) if(Object.prototype.hasOwnProperty.call(payload, k)) body[k] = payload[k];
    return fetch(SB_URL + '/functions/v1/online-oborot-api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + SB_KEY, 'apikey': SB_KEY },
      body: JSON.stringify(body)
    }).then(function(r){
      return r.json().catch(function(){ return null; }).then(function(d){
        return { ok: r.ok && !!d && d.ok === true, status: r.status, data: d || {} };
      });
    }).catch(function(){
      return { ok: false, status: 0, data: { reason: 'network', message: 'Няма връзка със сървъра.' } };
    });
  };
  return send().then(function(res){
    if(action !== 'me' && res.status === 401 && res.data && res.data.reason === 'session_expired' && typeof kasaReauth === 'function'){
      return kasaReauth().then(send, function(e){
        return { ok: false, status: 401, data: { reason: 'reauth_cancelled', message: (e && e.message) || 'Сесията е изтекла.' } };
      });
    }
    return res;
  });
}

/* ─── Достъп (бутонът) ── вика го setupTabsForRole() при всеки вход. */
function oorSyncButton(){
  var b = document.getElementById('tab-online-oborot');
  if(b) b.style.display = oorOk ? '' : 'none';
}
function oorLoadAccess(){
  var seq = ++oorMeSeq;
  oorOk = false; oorMe = null; oorRows = []; oorEditId = null;
  oorSyncButton();
  return oorApi('me', {}).then(function(res){
    if(seq !== oorMeSeq) return oorOk;
    oorOk = !!res.ok; oorMe = res.ok ? res.data : null;
    oorSyncButton();
    return oorOk;
  });
}

/* ─── Помощни ─────────────────────────────────────────────────────────── */
function oorToday(){ return (oorMe && oorMe.today) || today(); }
function oorFmtDate(iso){ var p = String(iso || '').split('-'); return p.length === 3 ? p[2] + '.' + p[1] + '.' + p[0] : '—'; }
function oorDow(iso){ var d = new Date(String(iso) + 'T00:00:00Z'); return isNaN(d.getTime()) ? '' : OOR_DOW[d.getUTCDay()]; }
function oorCur(c){ return c === 'BGN' ? 'лв.' : '€'; }
function oorMoney(n){
  if(n === null || n === undefined || n === '') return '—';
  var x = Number(n); if(!isFinite(x)) return '—';
  var s = x.toFixed(2).split('.'); s[0] = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return s[0] + ',' + s[1];
}
function oorNum(n){ return (n === null || n === undefined || n === '') ? '—' : String(n); }
/* Поле от формата → число / null / NaN (празно = null; запетая = десетична точка). */
function oorParse(v){
  var s = String(v === undefined || v === null ? '' : v).replace(/[\s ]/g, '').replace(',', '.');
  if(s === '') return null;
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

/* ─── Екранът ─────────────────────────────────────────────────────────── */
function loadOnlineOborot(){
  var el = document.getElementById('mod-online-oborot');
  if(!el) return;
  if(!oorMe){
    el.innerHTML = '<div style="padding:24px;color:#64748b;">Зареждане…</div>';
    oorLoadAccess().then(function(ok){
      if(ok) loadOnlineOborot();
      else el.innerHTML = '<div style="padding:24px;color:#64748b;">Нямате достъп до оборота на онлайн магазина.</div>';
    });
    return;
  }
  if(!oorYear) oorYear = Number(oorToday().slice(0, 4));
  oorRender();
  oorLoadList();
}

function oorRender(){
  var el = document.getElementById('mod-online-oborot');
  if(!el) return;
  var css = '<style>' +
    '#mod-online-oborot .oor-card{background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px;margin-bottom:12px;}' +
    '#mod-online-oborot .oor-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px;}' +
    '#mod-online-oborot label{display:block;font-size:11.5px;color:#475569;font-weight:600;margin-bottom:3px;}' +
    '#mod-online-oborot input,#mod-online-oborot select,#mod-online-oborot textarea{width:100%;box-sizing:border-box;border:1.5px solid #e2e8f0;border-radius:7px;padding:8px;font-size:14px;font-family:inherit;}' +
    '#mod-online-oborot .oor-btn{border:none;background:#2563eb;color:#fff;border-radius:8px;padding:9px 16px;font-size:13px;font-weight:600;cursor:pointer;}' +
    '#mod-online-oborot .oor-btn2{border:1px solid #e2e8f0;background:#f8fafc;color:#334155;border-radius:8px;padding:8px 14px;font-size:13px;cursor:pointer;}' +
    '#mod-online-oborot .oor-tbl{width:100%;border-collapse:collapse;font-size:12.5px;}' +
    '#mod-online-oborot .oor-tbl th{background:#f1f5f9;text-align:left;padding:6px;white-space:normal;font-size:11px;}' +
    '#mod-online-oborot .oor-tbl td{padding:6px;border-bottom:1px solid #f1f5f9;}' +
    '#mod-online-oborot .oor-tbl td.n{text-align:right;white-space:nowrap;}' +
    '#mod-online-oborot .oor-cards{display:none;}' +
    '#mod-online-oborot .oor-c{border:1px solid #e2e8f0;border-radius:8px;padding:10px;margin-bottom:8px;font-size:13px;}' +
    '@media (max-width:700px){#mod-online-oborot .oor-tblwrap{display:none;}#mod-online-oborot .oor-cards{display:block;}' +
    '#mod-online-oborot .oor-grid{grid-template-columns:1fr 1fr;}#mod-online-oborot input{font-size:16px;}}' +
    '</style>';

  var editing = oorEditId ? oorRows.filter(function(r){ return r.id === oorEditId; })[0] : null;
  if(oorEditId && !editing) oorEditId = null;
  var v = editing || {};
  var cur = editing ? editing.currency : 'EUR';
  var form = '<div class="oor-card" id="oor-form">' +
    '<div style="font-size:15px;font-weight:700;margin-bottom:10px;">' +
      (editing ? '✏️ Редакция — ' + oorFmtDate(editing.date) + ' (' + oorDow(editing.date) + ')' : '➕ Оборот за деня') + '</div>' +
    '<div class="oor-grid">' +
      '<div><label for="oor-date">Дата</label><input id="oor-date" type="date" max="' + escAttrVal(oorToday()) + '" value="' + escAttrVal(editing ? editing.date : oorToday()) + '"' + (editing ? ' disabled' : '') + '></div>' +
      '<div><label for="oor-turnover">Оборот (' + oorCur(cur) + ')</label><input id="oor-turnover" type="text" inputmode="decimal" autocomplete="off" placeholder="празно = без фактуриране" value="' +
        escAttrVal(v.turnover) + '"></div>' +
      OOR_COUNTS.map(function(c){
        return '<div><label for="oor-' + c[0] + '">' + c[1] + '</label><input id="oor-' + c[0] + '" type="text" inputmode="numeric" autocomplete="off" value="' +
          escAttrVal(v[c[0]]) + '"></div>';
      }).join('') +
    '</div>' +
    '<div style="margin-top:10px;"><label for="oor-note">Бележка</label><textarea id="oor-note" rows="2" maxlength="1000">' + (v.note ? esc(v.note) : '') + '</textarea></div>' +
    '<div id="oor-err" style="display:none;color:#dc2626;font-size:12.5px;margin-top:8px;"></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px;flex-wrap:wrap;">' +
      (editing ? '<button class="oor-btn2" onclick="oorCancelEdit()">Откажи</button>' : '') +
      '<button class="oor-btn" id="oor-save" onclick="oorSubmit()">' + (editing ? '💾 Запази промяната' : '💾 Запази') + '</button>' +
    '</div>' +
    (editing && editing.currency === 'BGN' ? '<div style="font-size:11.5px;color:#92400e;margin-top:6px;">Редът е от 2025 г. — оборотът е в лева.</div>' : '') +
  '</div>';

  var years = [], y0 = 2025, y1 = Number(oorToday().slice(0, 4));
  for(var y = y1; y >= y0; y--) years.push(y);
  var filt = '<div class="oor-card" style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap;">' +
    '<div style="min-width:110px;"><label for="oor-year">Година</label><select id="oor-year" onchange="oorSetYear(this.value)">' +
      years.map(function(y){ return '<option value="' + y + '"' + (y === oorYear ? ' selected' : '') + '>' + y + '</option>'; }).join('') + '</select></div>' +
    '<div style="min-width:140px;"><label for="oor-month">Месец</label><select id="oor-month" onchange="oorSetMonth(this.value)">' +
      '<option value="">Всички</option>' +
      OOR_MONTHS.map(function(m, i){ var k = (i < 9 ? '0' : '') + (i + 1); return '<option value="' + k + '"' + (k === oorMonth ? ' selected' : '') + '>' + m + '</option>'; }).join('') + '</select></div>' +
    '<button class="oor-btn2" id="oor-xlsx" onclick="oorExport()">📥 Excel</button>' +
  '</div>';

  el.innerHTML = css +
    '<div class="pg-title">🛒 Онлайн магазин</div>' +
    '<div class="pg-sub">Оборот и бройки по дни (без събота и неделя). Вижда се само от администраторите и групата „Онлайн магазин“.</div>' +
    form + filt + '<div id="oor-list" class="oor-card"><div style="color:#64748b;">Зареждане…</div></div>';
  oorRenderList();
}

function oorVisible(){
  return oorRows.filter(function(r){ return !oorMonth || String(r.date).slice(5, 7) === oorMonth; });
}

function oorRenderList(){
  var box = document.getElementById('oor-list');
  if(!box) return;
  var rows = oorVisible();
  if(!rows.length){ box.innerHTML = '<div style="color:#64748b;">Няма въведени дни за избрания период.</div>'; return; }
  var sum = { EUR: 0, BGN: 0 }, has = { EUR: false, BGN: false }, cnt = {};
  OOR_COUNTS.forEach(function(c){ cnt[c[0]] = 0; });
  rows.forEach(function(r){
    var c = r.currency === 'BGN' ? 'BGN' : 'EUR';
    if(r.turnover !== null && r.turnover !== undefined){ sum[c] += Number(r.turnover) || 0; has[c] = true; }
    OOR_COUNTS.forEach(function(k){ cnt[k[0]] += Number(r[k[0]]) || 0; });
  });
  var total = (has.EUR ? oorMoney(sum.EUR) + ' €' : '') + (has.EUR && has.BGN ? ' · ' : '') + (has.BGN ? oorMoney(sum.BGN) + ' лв.' : '') || '—';
  var head = '<div style="display:flex;gap:14px;flex-wrap:wrap;font-size:12.5px;margin-bottom:10px;" id="oor-sum">' +
    '<span><b>' + rows.length + '</b> дни</span><span>Оборот: <b>' + total + '</b></span>' +
    OOR_COUNTS.map(function(c){ return '<span>' + c[1] + ': <b>' + cnt[c[0]] + '</b></span>'; }).join('') + '</div>';
  var tbl = '<div class="oor-tblwrap" style="overflow-x:auto;"><table class="oor-tbl"><thead><tr><th>Дата</th><th>Оборот</th>' +
    OOR_COUNTS.map(function(c){ return '<th>' + c[1] + '</th>'; }).join('') + '<th>Бележка</th><th></th></tr></thead><tbody>' +
    rows.map(function(r){
      return '<tr data-date="' + escAttr(r.date) + '"><td style="white-space:nowrap;">' + oorFmtDate(r.date) + ' <span style="color:#94a3b8;">' + oorDow(r.date) + '</span></td>' +
        '<td class="n">' + oorMoney(r.turnover) + (r.turnover === null || r.turnover === undefined ? '' : ' ' + oorCur(r.currency)) + '</td>' +
        OOR_COUNTS.map(function(c){ return '<td class="n">' + oorNum(r[c[0]]) + '</td>'; }).join('') +
        '<td>' + (r.note ? esc(r.note) : '') + '</td>' +
        '<td><button class="oor-btn2 oor-edit" style="padding:3px 8px;" title="Редактирай" onclick="oorStartEdit(\'' + escAttr(r.id) + '\')">✏️</button></td></tr>';
    }).join('') + '</tbody></table></div>';
  var cards = '<div class="oor-cards">' + rows.map(function(r){
    return '<div class="oor-c" data-date="' + escAttr(r.date) + '"><div style="display:flex;justify-content:space-between;align-items:center;">' +
      '<b>' + oorFmtDate(r.date) + ' · ' + oorDow(r.date) + '</b>' +
      '<button class="oor-btn2 oor-edit" style="padding:3px 8px;" onclick="oorStartEdit(\'' + escAttr(r.id) + '\')">✏️</button></div>' +
      '<div style="font-size:15px;margin:4px 0;">' + oorMoney(r.turnover) + (r.turnover === null || r.turnover === undefined ? '' : ' ' + oorCur(r.currency)) + '</div>' +
      '<div style="color:#475569;font-size:12px;">' + OOR_COUNTS.map(function(c){ return c[1] + ': <b>' + oorNum(r[c[0]]) + '</b>'; }).join(' · ') + '</div>' +
      (r.note ? '<div style="color:#64748b;font-size:12px;margin-top:4px;">' + esc(r.note) + '</div>' : '') + '</div>';
  }).join('') + '</div>';
  box.innerHTML = head + tbl + cards;
}

function oorLoadList(){
  var seq = ++oorListSeq, y = oorYear;
  return oorApi('list', { from: y + '-01-01', to: y + '-12-31' }).then(function(res){
    if(seq !== oorListSeq) return;
    if(!res.ok){
      var box = document.getElementById('oor-list');
      if(box) box.innerHTML = '<div style="color:#dc2626;">Грешка при зареждане: ' + esc(res.data.message || ('HTTP ' + res.status)) + '</div>';
      return;
    }
    oorRows = Array.isArray(res.data.rows) ? res.data.rows : [];
    oorRenderList();
  });
}
function oorSetYear(v){ oorYear = Number(v) || oorYear; oorRows = []; oorRenderList(); oorLoadList(); }
function oorSetMonth(v){ oorMonth = v || ''; oorRenderList(); }

function oorStartEdit(id){
  oorEditId = id;
  oorRender();
  var f = document.getElementById('oor-form');
  if(f && f.scrollIntoView) try{ f.scrollIntoView({ behavior: 'smooth', block: 'start' }); }catch(e){}
}
function oorCancelEdit(){ oorEditId = null; oorRender(); }

function oorShowErr(msg){
  var e = document.getElementById('oor-err');
  if(e){ e.textContent = msg; e.style.display = msg ? 'block' : 'none'; }
}

/* Формата → {fields} (числа) или null + грешка на екрана. */
function oorReadForm(){
  var get = function(id){ var el = document.getElementById(id); return el ? el.value : ''; };
  var f = { turnover: oorParse(get('oor-turnover')), note: get('oor-note') };
  if(typeof f.turnover === 'number' && isNaN(f.turnover)){ oorShowErr('Оборотът трябва да е число (напр. 1234,56) или празен.'); return null; }
  for(var i = 0; i < OOR_COUNTS.length; i++){
    var x = oorParse(get('oor-' + OOR_COUNTS[i][0]));
    if(x === null || isNaN(x)){ oorShowErr('Попълни „' + OOR_COUNTS[i][1] + '“ (цяло число, 0 ако няма).'); return null; }
    f[OOR_COUNTS[i][0]] = x;
  }
  var chk = oorValidate(f);
  if(!chk.ok){ oorShowErr(chk.error); return null; }
  return f;
}

function oorSubmit(){
  if(oorBusy) return;
  oorShowErr('');
  var f = oorReadForm();
  if(!f) return;
  var editing = !!oorEditId, payload;
  if(editing) payload = { id: oorEditId, fields: f };
  else {
    var d = (document.getElementById('oor-date') || {}).value || '';
    if(!d){ oorShowErr('Избери дата.'); return; }
    payload = { date: d, fields: f };
  }
  oorBusy = true;
  var btn = document.getElementById('oor-save'); if(btn) btn.disabled = true;
  return oorApi(editing ? 'edit' : 'save', payload).then(function(res){
    oorBusy = false;
    var b2 = document.getElementById('oor-save'); if(b2) b2.disabled = false;
    if(!res.ok){
      var m = (res.data && res.data.message) || ('Грешка ' + res.status);
      oorShowErr(m); toast(m, '#dc2626');
      return;
    }
    var row = res.data.row || {};
    toast(editing ? '✅ Промяната е записана' : '✅ Оборотът за ' + oorFmtDate(row.date) + ' е записан');
    oorEditId = null;
    if(row.date) oorYear = Number(String(row.date).slice(0, 4)) || oorYear;
    oorRender();
    return oorLoadList();
  });
}

/* SheetJS — зарежда се само при бутона (като mnWithXlsx в minusi.js). */
function oorWithXlsx(cb){
  if(window.XLSX){ cb(); return; }
  var sc = document.createElement('script');
  sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
  sc.onload = cb;
  sc.onerror = function(){ toast('Грешка при зареждане на SheetJS', '#dc2626'); };
  document.head.appendChild(sc);
}
function oorExport(){ oorWithXlsx(oorExportNow); }
function oorExportNow(){
  var rows = oorVisible().slice().sort(function(a, b){ return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  if(!rows.length){ toast('Няма редове за износ', '#dc2626'); return; }
  var aoa = [['Дата', 'Ден', 'Валута', 'Оборот'].concat(OOR_COUNTS.map(function(c){ return c[1]; })).concat(['Бележка', 'Въвел', 'Редактирал', 'Редактирано'])];
  rows.forEach(function(r){
    aoa.push([oorFmtDate(r.date), oorDow(r.date), r.currency || 'EUR', r.turnover === null || r.turnover === undefined ? '' : Number(r.turnover)]
      .concat(OOR_COUNTS.map(function(c){ return r[c[0]] === null || r[c[0]] === undefined ? '' : Number(r[c[0]]); }))
      .concat([r.note || '', r.created_by || '', r.updated_by || '', r.updated_at ? String(r.updated_at).slice(0, 16).replace('T', ' ') : '']));
  });
  var wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Онлайн магазин');
  XLSX.writeFile(wb, 'online-oborot-' + oorYear + (oorMonth ? '-' + oorMonth : '') + '.xlsx');
}
