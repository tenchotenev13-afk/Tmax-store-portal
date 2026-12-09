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
   Етап 2 (писмото с вечерния оборот, сравнение по месеци) — в send-oborot-report.

   1б (04.12.2026, решение на Тенчо след проверка на живо): в таба е САМО
   формата за деня — без списък, сборове, филтър и Excel; историята не се
   показва никъде тук (данните остават в базата за етап 2). Поправка: смяна на
   датата → list {from: ден, to: ден}; има запис → полетата се попълват,
   бутонът е „💾 Поправи“ и праща edit (валутата на реда се пази — edit не я
   пипа, 2025 е в лева); няма → празна форма и save.

   Етап 2 (08.12.2026): в събота и неделя формата предлага последния петък
   (oorWorkday). Писмото с вечерния оборот е в send-oborot-report (v16). */

var OOR_COUNTS = [['invoices','бр. фактури'],['ki_returns_cod','бр. КИ/върнати пратки НП'],['refused_cod','бр. отказани поръчки НП'],
  ['unconfirmed','бр. непотвърдени'],['complaints','бр. постъпили рекламации']];
var OOR_DOW = ['Нд','Пн','Вт','Ср','Чт','Пт','Сб'];
var oorOk = false, oorMe = null, oorMeSeq = 0;
/* oorDate — денят във формата; oorDay — записът за него (null = няма);
   oorDayState: 'loading' / 'ok' / 'err' (докато не е 'ok', бутонът е заключен —
   иначе save на вече записан ден би дал 409). */
var oorDate = '', oorDay = null, oorDayState = 'loading', oorDayErr = '', oorDaySeq = 0, oorBusy = false;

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
  oorOk = false; oorMe = null; oorDate = ''; oorDay = null; oorDayState = 'loading'; oorDaySeq++;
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
/* Денят, който формата предлага: в събота и неделя — последният петък
   (уикенд не се записва; online-oborot-2, 08.12.2026). */
function oorWorkday(iso){
  var d = new Date(String(iso) + 'T00:00:00Z');
  if(isNaN(d.getTime())) return iso;
  var back = d.getUTCDay() === 6 ? 1 : d.getUTCDay() === 0 ? 2 : 0;
  if(!back) return iso;
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}
function oorCur(c){ return c === 'BGN' ? 'лв.' : '€'; }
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
  if(!oorDate) oorDate = oorWorkday(oorToday());
  oorLoadDay();
}

function oorRender(){
  var el = document.getElementById('mod-online-oborot');
  if(!el) return;
  var css = '<style>' +
    '#mod-online-oborot .oor-card{background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:14px;margin-bottom:12px;}' +
    '#mod-online-oborot .oor-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px;}' +
    '#mod-online-oborot label{display:block;font-size:11.5px;color:#475569;font-weight:600;margin-bottom:3px;}' +
    '#mod-online-oborot input,#mod-online-oborot textarea{width:100%;box-sizing:border-box;border:1.5px solid #e2e8f0;border-radius:7px;padding:8px;font-size:14px;font-family:inherit;}' +
    '#mod-online-oborot .oor-btn{border:none;background:#2563eb;color:#fff;border-radius:8px;padding:9px 16px;font-size:13px;font-weight:600;cursor:pointer;}' +
    '#mod-online-oborot .oor-btn:disabled{background:#94a3b8;cursor:default;}' +
    '#mod-online-oborot .oor-btn2{border:1px solid #e2e8f0;background:#f8fafc;color:#334155;border-radius:8px;padding:4px 10px;font-size:12px;cursor:pointer;}' +
    '@media (max-width:700px){#mod-online-oborot .oor-grid{grid-template-columns:1fr 1fr;}#mod-online-oborot input{font-size:16px;}}' +
    '</style>';

  var day = oorDayState === 'ok' ? oorDay : null;
  var v = day || {};
  var cur = day ? day.currency : 'EUR';
  var title = (day ? '✏️ Поправка — ' : '➕ Оборот за ') + oorFmtDate(oorDate) + (oorDate ? ' (' + oorDow(oorDate) + ')' : '');
  var status = '';
  if(oorDayState === 'loading') status = '<span style="color:#64748b;">Проверка дали денят е записан…</span>';
  else if(oorDayState === 'err') status = '<span style="color:#dc2626;">' + esc(oorDayErr) + '</span>' +
    (oorDate ? ' <button class="oor-btn2" id="oor-retry" onclick="oorLoadDay()">🔁 Опитай пак</button>' : '');
  else if(day) status = 'Записано за ' + oorFmtDate(day.date) + ' · от ' + esc(day.updated_by || day.created_by || '—');

  var form = '<div class="oor-card" id="oor-form" data-dirty-track="1">' +
    '<div style="font-size:15px;font-weight:700;margin-bottom:10px;" id="oor-title">' + title + '</div>' +
    '<div class="oor-grid">' +
      '<div><label for="oor-date">Дата</label><input id="oor-date" type="date" max="' + escAttrVal(oorToday()) + '" value="' + escAttrVal(oorDate) + '" onchange="oorSetDate(this.value)"></div>' +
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
      '<button class="oor-btn" id="oor-save" onclick="oorSubmit()"' + (oorDayState !== 'ok' || oorBusy ? ' disabled' : '') + '>' + (day ? '💾 Поправи' : '💾 Запази') + '</button>' +
    '</div>' +
    '<div id="oor-saved" style="font-size:12px;color:#475569;margin-top:8px;' + (status ? '' : 'display:none;') + '">' + status + '</div>' +
    (day && day.currency === 'BGN' ? '<div style="font-size:11.5px;color:#92400e;margin-top:6px;">Денят е от 2025 г. — оборотът е в лева.</div>' : '') +
  '</div>';

  el.innerHTML = css +
    '<div class="pg-title">🛒 Онлайн магазин</div>' +
    '<div class="pg-sub">Вижда се само от администраторите и групата „Онлайн магазин“.</div>' +
    form;
}

/* Записът за деня във формата — list {from: ден, to: ден}. Последният отговор
   печели (oorDaySeq): бърза смяна на датата не попълва формата със стар ден. */
function oorLoadDay(){
  var d = oorDate, seq = ++oorDaySeq;
  oorDay = null;
  if(!d){ oorDayState = 'err'; oorDayErr = 'Избери дата.'; oorRender(); return Promise.resolve(); }
  oorDayState = 'loading'; oorDayErr = '';
  oorRender();
  return oorApi('list', { from: d, to: d }).then(function(res){
    if(seq !== oorDaySeq) return;
    if(!res.ok){
      oorDayState = 'err';
      oorDayErr = 'Грешка при проверката на деня: ' + ((res.data && res.data.message) || ('HTTP ' + res.status));
      oorRender();
      return;
    }
    var rows = Array.isArray(res.data.rows) ? res.data.rows : [];
    oorDay = rows.filter(function(r){ return r && r.date === d; })[0] || null;
    oorDayState = 'ok';
    oorRender();
  });
}
function oorSetDate(v){ oorDate = v || ''; return oorLoadDay(); }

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

/* Записан ден → edit {id, fields} (date и currency не се пращат — сървърът ги
   пази); незаписан → save {date, fields}. */
function oorSubmit(){
  if(oorBusy || oorDayState !== 'ok') return;
  oorShowErr('');
  var f = oorReadForm();
  if(!f) return;
  var d = oorDate, editing = !!oorDay, payload;
  if(!d){ oorShowErr('Избери дата.'); return; }
  payload = editing ? { id: oorDay.id, fields: f } : { date: d, fields: f };
  oorBusy = true;
  var btn = document.getElementById('oor-save'); if(btn) btn.disabled = true;
  return oorApi(editing ? 'edit' : 'save', payload).then(function(res){
    oorBusy = false;
    var stale = oorDate !== d;   /* датата е сменена, докато заявката е вървяла */
    var b2 = document.getElementById('oor-save'); if(b2 && !stale && oorDayState === 'ok') b2.disabled = false;
    if(!res.ok){
      if(!stale && !editing && res.data && res.data.reason === 'conflict'){
        /* Някой друг е записал деня междувременно — показваме неговия запис. */
        var msg = 'За ' + oorFmtDate(d) + ' вече има запис — показан е; провери числата и натисни „Поправи“.';
        toast(msg, '#dc2626');
        return oorLoadDay().then(function(){ if(oorDate === d) oorShowErr(msg); });
      }
      var m = (res.data && res.data.message) || ('Грешка ' + res.status);
      if(!stale) oorShowErr(m);
      toast(m, '#dc2626');
      return;
    }
    var row = res.data.row || {};
    toast(editing ? '✅ Поправката за ' + oorFmtDate(d) + ' е записана' : '✅ Оборотът за ' + oorFmtDate(row.date || d) + ' е записан');
    if(stale) return;
    oorDaySeq++;               /* отговор на по-стар list за същия ден не бива да го презапише */
    oorDay = row.id ? row : null; oorDayState = row.id ? 'ok' : oorDayState;
    if(!row.id) return oorLoadDay();
    oorRender();
  });
}
