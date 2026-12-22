/* revisions.js — под-таб „📅 График ревизии“ в таба „Ревизии и преоценка“
   (14.10.2026). Таблица revision_schedule (revision-schedule-schema.sql):
   една седмица на ред — starts_on / ends_on, kind ('groups' | 'none' |
   'movements'), note, groups (jsonb [{code, name}]).

   Всички в таба виждат цялата година: текущата седмица (прозорецът включва
   днес) най-отгоре с бадж, после бъдещите, а миналите — свити под
   „Минали (N)“. Контролинг (admin/accounting) добавя, редактира и трие;
   обектите само четат — „пише само Контролинг“ е проверка тук, не в базата
   (общ anon ключ, виж хедъра на схемата).

   Табът „Ревизии и преоценка“ (id tab-revaluation, от преди) има под-лента
   #rev-subnav: „📅 График ревизии“ (по подразбиране, rs*) и „🏷️ Преоценка“
   (revaluation.js, по rvCanSee). Трети под-таб („Минуси (953)“) се добавя
   като нов бутон в лентата и нов mod-* — без пренареждане. */

var rsWeeks = [];
var rsShowPast = false;
var rsEditId = null;   /* null = няма форма, 'new' = нова седмица, иначе id */
var rsForm = null;     /* {starts_on, ends_on, kind, note, groups:[{code,name}]} */
var rsLoadSeq = 0;
var rsImp = null;      /* преглед на импорта: {file, weeks:[…], problems:[…]} — виж rsImpOpenSheets */
var rsSaving = false;  /* тече запис (форма или импорт) — виж rsOnce */
var RS_KIND_LABEL = { groups: 'Ревизия на групи', none: 'Няма ревизии', movements: 'Движения' };

function rsCanSee(){
  return !!currentUser && ['admin', 'accounting', 'supply', 'manager', 'sklad', 'controlling'].indexOf(currentUser.role) >= 0;
}
/* Самият график. От 18.10.2026 и за Контролинг (само гледане — rsCanEdit е
   admin / accounting); дотогава Контролинг го нямаше. Снабдяването (supply)
   вижда в таба САМО „🎨 Зареждане“ (решение на Тенчо, 16.11.2026) — затова
   графикът е rsCanSee() без supply. rsCanSee() остава с supply: от нея са
   табът, rvs-supply и linkedModuleAllowed('supply') в bulletin.js. */
function rsCanSeeSchedule(){ return rsCanSee() && currentUser.role !== 'supply'; }
function rsCanEdit(){ return !!currentUser && (currentUser.role === 'admin' || currentUser.role === 'accounting'); }

/* Един запис наведнъж (22.12.2026): двойният клик на „Запази“ пращаше две заявки.
   Докато тече — двата бутона са изключени и второ извикване не прави нищо. */
function rsOnce(run){
  if(rsSaving) return Promise.resolve(false);
  rsSaving = true;
  ['rs-f-save', 'rs-imp-save'].forEach(function(id){ var b = document.getElementById(id); if(b) b.disabled = true; });
  function done(){
    rsSaving = false;
    var b = document.getElementById('rs-f-save'); if(b) b.disabled = false;
    rsImpRefresh();
  }
  return run().then(function(r){ done(); return r; }, function(e){ done(); throw e; });
}

/* ─── Подредба ─────────────────────────────────────────── */
/* {current:[…], future:[…], past:[…]} спрямо днес (местна дата). */
function rsSplit(weeks, t){
  var out = { current: [], future: [], past: [] };
  weeks.slice().sort(function(a, b){ return String(a.starts_on).localeCompare(String(b.starts_on)); }).forEach(function(w){
    if(w.ends_on < t) out.past.push(w);
    else if(w.starts_on > t) out.future.push(w);
    else out.current.push(w);
  });
  out.past.reverse(); /* най-скорошната минала — първа */
  return out;
}
function rsGroupsOf(w){
  var g = w && w.groups;
  if(typeof g === 'string'){ try { g = JSON.parse(g); } catch(e){ g = []; } }
  return Array.isArray(g) ? g : [];
}
function rsRange(w){
  var a = fmtDate(w.starts_on), b = fmtDate(w.ends_on);
  return a.slice(0, 5) + ' – ' + b;
}

/* ─── Зареждане ────────────────────────────────────────── */
function loadRevSchedule(){
  var el = document.getElementById('mod-rev-schedule');
  if(!el) return Promise.resolve();
  if(!rsCanSeeSchedule()){ el.innerHTML = '<div class="pg-title">📅 График ревизии</div><div class="card">Нямаш достъп до този модул.</div>'; return Promise.resolve(); }
  var seq = ++rsLoadSeq;
  el.innerHTML = '<div class="pg-title">📅 График ревизии</div><div style="padding:20px;color:#94a3b8;">⏳ Зареждане...</div>';
  return sbGetOk('revision_schedule', 'select=*&order=starts_on.asc').then(function(res){
    if(seq !== rsLoadSeq) return;
    if(!res.ok){
      rsWeeks = [];
      el.innerHTML = '<div class="pg-title">📅 График ревизии</div><div id="rs-load-err" class="card" style="color:#b91c1c;">⚠ Графикът не се зареди: ' + esc(res.error) + '</div>';
      toast('Графикът не се зареди: ' + res.error, '#dc2626');
      return;
    }
    rsWeeks = res.rows;
    rsRender();
  });
}

/* ─── Рендер ───────────────────────────────────────────── */
function rsWeekHtml(w, isCurrent){
  var edit = rsCanEdit();
  if(edit && rsEditId === w.id) return rsFormHtml();
  var g = rsGroupsOf(w);
  var h = '<div class="card rs-week" id="rs-week-' + escAttr(w.id) + '" style="' + (isCurrent ? 'border:2px solid #2563eb;background:#eff6ff;' : '') + '">';
  h += '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">';
  h += '<b style="font-size:15px;">' + esc(rsRange(w)) + '</b>';
  if(isCurrent) h += '<span class="rs-now" style="background:#2563eb;color:#fff;border-radius:20px;padding:2px 9px;font-size:11px;font-weight:700;">тази седмица</span>';
  h += '<span style="font-size:12px;color:#64748b;">' + esc(RS_KIND_LABEL[w.kind] || w.kind) + '</span>';
  if(edit){
    h += '<span style="flex:1;"></span>' +
      '<button class="btn-sm" data-id="' + escAttr(w.id) + '" onclick="rsOpenEdit(this.dataset.id)" title="Редактирай">✏️</button>' +
      '<button class="btn-sm" data-id="' + escAttr(w.id) + '" onclick="rsDelete(this.dataset.id)" title="Изтрий">🗑</button>';
  }
  h += '</div>';
  if(w.kind === 'none') h += '<div style="margin-top:6px;color:#92400e;">Няма ревизии' + (w.note ? ' — ' + esc(w.note) : '') + '</div>';
  else if(w.kind === 'movements') h += '<div style="margin-top:6px;font-weight:600;">Движения</div>';
  if(w.note && w.kind !== 'none') h += '<div class="rs-note" style="margin-top:6px;font-size:12px;color:#92400e;">📝 ' + esc(w.note) + '</div>';
  if(w.kind === 'groups'){
    var dup = edit ? rsDupCodes(g) : [];
    if(dup.length) h += '<div class="rs-dup" style="margin-top:6px;font-size:12px;color:#b45309;">⚠ Повторен код: ' + esc(dup.join(', ')) + '</div>';
    if(!g.length) h += '<div style="margin-top:6px;font-size:12px;color:#94a3b8;">Няма въведени групи.</div>';
    else {
      h += '<div class="tbl-wrap tbl-compact" style="margin-top:6px;"><table><thead><tr><th>Код</th><th>Група</th></tr></thead><tbody>';
      g.forEach(function(x){ h += '<tr><td style="font-family:DM Mono,monospace;">' + esc(x.code) + '</td><td>' + esc(x.name) + '</td></tr>'; });
      h += '</tbody></table></div>';
    }
  }
  return h + '</div>';
}
function rsRender(){
  var el = document.getElementById('mod-rev-schedule');
  if(!el) return;
  var parts = rsSplit(rsWeeks, today());
  var h = '<div class="pg-title">📅 График ревизии</div>';
  if(rsCanEdit()){
    h += '<div style="margin-bottom:10px;display:flex;gap:6px;flex-wrap:wrap;"><button class="btn-sm" onclick="rsOpenNew()" style="background:#2563eb;color:#fff;">＋ Седмица</button>' +
      '<button class="btn-sm" id="rs-imp-btn" onclick="document.getElementById(\'rs-imp-file\').click()">📥 Импорт от Excel</button>' +
      '<input type="file" id="rs-imp-file" accept=".xlsx,.xls" style="display:none;" onchange="rsImpFile(this)"></div>';
    if(rsImp) h += rsImpHtml();
    if(rsEditId === 'new') h += rsFormHtml();
  }
  if(!rsWeeks.length) h += '<div class="card" style="color:#94a3b8;">Графикът е празен.</div>';
  h += '<div id="rs-current">';
  parts.current.forEach(function(w){ h += rsWeekHtml(w, true); });
  h += '</div><div id="rs-future">';
  parts.future.forEach(function(w){ h += rsWeekHtml(w, false); });
  h += '</div>';
  if(parts.past.length){
    h += '<div style="margin-top:14px;"><button class="filter-btn" id="rs-past-toggle" onclick="rsTogglePast()">' + (rsShowPast ? '▾' : '▸') + ' Минали (' + parts.past.length + ')</button></div>';
    h += '<div id="rs-past" style="' + (rsShowPast ? '' : 'display:none;') + 'opacity:.75;">';
    parts.past.forEach(function(w){ h += rsWeekHtml(w, false); });
    h += '</div>';
  }
  el.innerHTML = h;
}
function rsTogglePast(){ rsShowPast = !rsShowPast; rsRender(); }

/* ─── Форма (Контролинг) ───────────────────────────────── */
function rsOpenNew(){
  if(!rsCanEdit()) return;
  rsEditId = 'new';
  rsForm = { starts_on: '', ends_on: '', kind: 'groups', note: '', groups: [{ code: '', name: '' }] };
  rsRender();
}
function rsOpenEdit(id){
  if(!rsCanEdit()) return;
  var w = rsWeeks.filter(function(x){ return x.id === id; })[0];
  if(!w) return;
  rsEditId = id;
  rsForm = { starts_on: w.starts_on, ends_on: w.ends_on, kind: w.kind || 'groups', note: w.note || '',
    groups: rsGroupsOf(w).map(function(x){ return { code: x.code || '', name: x.name || '' }; }) };
  if(!rsForm.groups.length) rsForm.groups.push({ code: '', name: '' });
  rsRender();
}
function rsCancel(){ rsEditId = null; rsForm = null; rsRender(); }
function rsFormHtml(){
  var f = rsForm;
  var h = '<div class="card" id="rs-form" style="border:2px dashed #2563eb;">';
  h += '<div style="font-weight:700;margin-bottom:8px;">' + (rsEditId === 'new' ? '＋ Нова седмица' : '✏️ Редакция на седмица') + '</div>';
  h += '<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">' +
    '<label style="font-size:12px;">от</label><input id="rs-f-from" type="date" value="' + escAttrVal(f.starts_on) + '" onchange="rsFormSet(\'starts_on\',this.value)">' +
    '<label style="font-size:12px;">до</label><input id="rs-f-to" type="date" value="' + escAttrVal(f.ends_on) + '" onchange="rsFormSet(\'ends_on\',this.value)">' +
    '<select id="rs-f-kind" onchange="rsFormSet(\'kind\',this.value)">' +
    ['groups', 'none', 'movements'].map(function(k){ return '<option value="' + k + '"' + (f.kind === k ? ' selected' : '') + '>' + RS_KIND_LABEL[k] + '</option>'; }).join('') +
    '</select>' +
    '<input id="rs-f-note" type="text" placeholder="Бележка" value="' + escAttrVal(f.note) + '" onchange="rsFormSet(\'note\',this.value)" style="width:280px;">' +
    '</div>';
  if(f.kind === 'groups'){
    h += '<div style="margin-top:8px;">';
    var last = f.groups.length - 1;
    f.groups.forEach(function(g, i){
      h += '<div class="rs-g-row" style="display:flex;gap:6px;margin-bottom:4px;">' +
        '<input id="rs-g-code-' + i + '" type="text" placeholder="Код" value="' + escAttrVal(g.code) + '" data-i="' + i + '" oninput="rsGroupSet(+this.dataset.i,\'code\',this.value)" onchange="rsGroupSet(+this.dataset.i,\'code\',this.value)" style="width:110px;">' +
        '<input id="rs-g-name-' + i + '" type="text" placeholder="Група" value="' + escAttrVal(g.name) + '" data-i="' + i + '" onchange="rsGroupSet(+this.dataset.i,\'name\',this.value)" style="width:240px;">' +
        '<button class="btn-sm" id="rs-g-up-' + i + '" data-i="' + i + '" onclick="rsGroupMove(+this.dataset.i,-1)" title="Нагоре"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
        '<button class="btn-sm" id="rs-g-down-' + i + '" data-i="' + i + '" onclick="rsGroupMove(+this.dataset.i,1)" title="Надолу"' + (i === last ? ' disabled' : '') + '>↓</button>' +
        '<button class="btn-sm" data-i="' + i + '" onclick="rsGroupDel(+this.dataset.i)" title="Махни групата">–</button></div>';
    });
    h += '<div id="rs-dup-warn" style="font-size:12px;color:#b45309;margin:4px 0;">' + rsDupWarnText(f.groups) + '</div>';
    h += '<button class="btn-sm" onclick="rsGroupAdd()">＋ Група</button></div>';
  }
  h += '<div style="margin-top:10px;display:flex;gap:6px;">' +
    '<button class="btn-sm" id="rs-f-save" onclick="rsSave()" style="background:#2563eb;color:#fff;"' + (rsSaving ? ' disabled' : '') + '>Запази</button>' +
    '<button class="btn-sm" onclick="rsCancel()">Откажи</button></div>';
  return h + '</div>';
}
function rsFormSet(field, val){
  if(!rsForm) return;
  rsForm[field] = val;
  if(field === 'kind') rsRender();
}
/* Кодът на групата не се пипа при рендер (фокусът остава) — само лентата
   с предупреждението за повторен код се обновява. Още при писане (oninput):
   появи ли се чак при излизане от полето, тя избутва „Запази“ между натискането
   и пускането на мишката и кликът се губи. */
function rsGroupSet(i, field, val){
  if(!rsForm || !rsForm.groups[i]) return;
  rsForm.groups[i][field] = val;
  if(field === 'code'){ var el = document.getElementById('rs-dup-warn'); if(el) el.innerHTML = rsDupWarnText(rsForm.groups); }
}
function rsGroupAdd(){ if(!rsForm) return; rsForm.groups.push({ code: '', name: '' }); rsRender(); }
function rsGroupDel(i){ if(!rsForm) return; rsForm.groups.splice(i, 1); rsRender(); }
function rsGroupMove(i, d){
  if(!rsForm) return;
  var j = i + d, g = rsForm.groups;
  if(i < 0 || j < 0 || i >= g.length || j >= g.length) return;
  var t = g[i]; g[i] = g[j]; g[j] = t;
  rsRender();
}
/* Кодове, които са повече от веднъж в седмицата (след trim, без празните).
   Само предупреждение — записът не се спира (решение 22.12.2026: във файла
   на Контролинга 30122112 е два пъти на 01–03.02.2027 и така е в базата). */
function rsDupCodes(groups){
  var seen = {}, out = [];
  (groups || []).forEach(function(g){
    var c = String(g && g.code != null ? g.code : '').trim();
    if(!c) return;
    seen[c] = (seen[c] || 0) + 1;
    if(seen[c] === 2) out.push(c);
  });
  return out;
}
function rsDupWarnText(groups){
  var d = rsDupCodes(groups);
  return d.length ? '⚠ Повторен код в седмицата: ' + esc(d.join(', ')) + ' — записът е разрешен' : '';
}

/* Проверка + тяло за запис; null = невалидно (toast вече е показан). */
function rsFormBody(){
  var f = rsForm;
  if(!f.starts_on || !f.ends_on){ toast('Въведи от–до', '#dc2626'); return null; }
  if(f.ends_on < f.starts_on){ toast('„До“ е преди „от“', '#dc2626'); return null; }
  if(!RS_KIND_LABEL[f.kind]){ toast('Невалиден вид', '#dc2626'); return null; }
  var groups = [];
  if(f.kind === 'groups'){
    for(var i = 0; i < f.groups.length; i++){
      var code = String(f.groups[i].code || '').trim(), name = String(f.groups[i].name || '').trim();
      if(!code && !name) continue;
      if(!code){ toast('Група „' + name + '“ е без код', '#dc2626'); return null; }
      groups.push({ code: code, name: name });
    }
  }
  return { starts_on: f.starts_on, ends_on: f.ends_on, kind: f.kind, note: String(f.note || '').trim() || null, groups: groups };
}
/* 23505 / 409 — уникалността по starts_on; казва се на човешки, не се поглъща. */
function rsSaveErr(res, starts){
  var e = res && res.error;
  if((res && res.status === 409) || (e && e.code === '23505')) return 'Вече има седмица, която започва на ' + fmtDate(starts);
  return sbErrMsg(res);
}
function rsSave(){
  if(!rsCanEdit() || !rsForm || rsSaving) return Promise.resolve(false);
  var body = rsFormBody();
  if(!body) return Promise.resolve(false);
  var who = currentUser.display_name || currentUser.email;
  var dup = rsDupCodes(body.groups);
  if(dup.length) toast('⚠ Повторен код в седмицата: ' + dup.join(', ') + ' — записвам', '#d97706');
  if(rsEditId === 'new'){
    body.created_by = who;
    return rsOnce(function(){ return sbPostReturn('revision_schedule', body).then(function(res){
      if(!res.ok || !res.row){ toast('Седмицата не е записана: ' + rsSaveErr(res, body.starts_on), '#dc2626'); return false; }
      rsWeeks.push(res.row);
      rsEditId = null; rsForm = null;
      toast('Седмицата е добавена');
      rsRender(); return true;
    }); });
  }
  var id = rsEditId;
  body.updated_by = who;
  body.updated_at = new Date().toISOString();
  return rsOnce(function(){ return sbPatch('revision_schedule', 'id=eq.' + id, body).then(function(res){
    if(!res.ok){ toast('Промяната не е записана: ' + rsSaveErr(res, body.starts_on), '#dc2626'); return false; }
    rsWeeks.forEach(function(w){ if(w.id === id) Object.keys(body).forEach(function(k){ w[k] = body[k]; }); });
    rsEditId = null; rsForm = null;
    toast('Седмицата е обновена');
    rsRender(); return true;
  }); });
}
function rsDelete(id){
  if(!rsCanEdit()) return Promise.resolve(false);
  var w = rsWeeks.filter(function(x){ return x.id === id; })[0];
  if(!w) return Promise.resolve(false);
  if(!confirm('Изтриване на седмицата ' + rsRange(w) + '?')) return Promise.resolve(false);
  return sbDelete('revision_schedule', 'id=eq.' + id).then(function(res){
    if(!res.ok || res.count === 0){
      toast(res.ok ? 'Седмицата не е изтрита (0 реда)' : 'Седмицата не е изтрита: ' + sbErrMsg(res), '#dc2626');
      return false;
    }
    rsWeeks = rsWeeks.filter(function(x){ return x.id !== id; });
    toast('Седмицата е изтрита');
    rsRender(); return true;
  });
}

/* ─── Импорт от Excel (admin / accounting, 22.12.2026) ──────────────────
   Файлът на Контролинга: лист с колони „Срок“, „групи“, „Име на групата“.
   Всичко се подрежда по КАЛЕНДАРНА седмица (понеделник–неделя):
   - срок („04-06.01.2027“, „31.05-02.06.2027“) → седмица, вид groups;
   - кодовете под него (и на реда със срока) → групите на седмицата; кодът е
     винаги текст с trim, числото 30121510 и низът „30121510“ са едно;
   - текст С ДАТА („въпреки, че е старт брошура 08.01.2027“,
     „03.03.2027-сряда почивен ден“) → седмицата на датата. Има ли тя срок
     или групи — бележка към нея; няма ли — седмица „Няма ревизии“
     понеделник–сряда. „старт брошура ДД.ММ.ГГГГ“ в празна седмица дава
     бележка „старт брошура ДД.ММ-няма ревизии“. Текст, който ЗАПОЧВА с
     датата, става „ДД.ММ остатък“ (частите след датата — с „ - “);
   - кодове на ред с текст с дата → седмицата на датата
     („24.05.2027-понеделник-празник“ + групата на 25–26.05);
   - текст БЕЗ дата („празници“) → празна календарна седмица между съседите
     става „Няма ревизии“ пон–сря с този текст; няма ли празна — бележка към
     следващата седмица.
   Решение на Тенчо 22.12.2026 (не „към следващата седмица“, както в
   tools/revision-schedule-2026.js). Еталон: tests/revision-schedule-import.test.js
   срещу 23-те реда „импорт: график_2027.xlsx“ в базата. */
var RS_IMP_RANGE_RE = /^(\d{1,2})(?:\.(\d{1,2}))?\.?\s*-\s*(\d{1,2})\.(\d{1,2})\.?(?:(\d{4})\.?)?$/;
var RS_IMP_DATE_RE = /(^|[^\d])(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?(?!\d)/;
function rsImpPad(n){ return (n < 10 ? '0' : '') + n; }
function rsImpIso(y, m, d){ return y + '-' + rsImpPad(m) + '-' + rsImpPad(d); }
function rsImpValid(y, m, d){
  var t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
function rsImpAddDays(iso, n){
  var t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
function rsImpMonday(iso){
  var t = new Date(iso + 'T00:00:00Z');
  return rsImpAddDays(iso, -((t.getUTCDay() + 6) % 7));
}
function rsImpDM(iso){ return iso.slice(8, 10) + '.' + iso.slice(5, 7); }
/* Клетка → текст. Цяло число → без „.0“; дата от Excel (сериен номер в „Срок“) → ДД.ММ.ГГГГ. */
function rsImpCell(v, isDateCol){
  if(v == null) return '';
  if(typeof v === 'number'){
    if(isDateCol && v > 20000 && v < 80000){
      var t = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5);
      return rsImpPad(t.getUTCDate()) + '.' + rsImpPad(t.getUTCMonth() + 1) + '.' + t.getUTCFullYear();
    }
    return String(v);
  }
  if(v instanceof Date && !isNaN(v)) return rsImpPad(v.getDate()) + '.' + rsImpPad(v.getMonth() + 1) + '.' + v.getFullYear();
  return String(v).trim();
}
/* Заглавният ред: {row, a, b, c} или null. „Срок“ е задължителна. */
function rsImpHeader(aoa){
  for(var r = 0; r < Math.min(aoa.length, 10); r++){
    var row = aoa[r] || [], a = -1, b = -1, c = -1;
    for(var i = 0; i < row.length; i++){
      var t = String(row[i] == null ? '' : row[i]).trim().toLowerCase();
      if(t === 'срок') a = i;
      else if(t === 'групи' || t === 'група' || t === 'код') b = i;
      else if(t === 'име на групата') c = i;
    }
    if(a >= 0) return { row: r, a: a, b: b >= 0 ? b : a + 1, c: c >= 0 ? c : (b >= 0 ? b + 1 : a + 2) };
  }
  return null;
}
/* aoa → {weeks:[{starts_on, ends_on, kind, note, groups, rows, noteRows}], problems:[{level, text}], year} */
function rsImpParse(aoa){
  var problems = [];
  function err(t){ problems.push({ level: 'error', text: t }); }
  function warn(t){ problems.push({ level: 'warn', text: t }); }
  var hd = rsImpHeader(aoa || []);
  if(!hd){ err('Няма колона „Срок“ в първите 10 реда'); return { weeks: [], problems: problems, year: null }; }

  /* 1. Редове → елементи (срок / текст с дата / текст) и групи. */
  var items = [], curDated = null;
  for(var r = hd.row + 1; r < aoa.length; r++){
    var row = aoa[r] || [], n = r + 1;
    var a = rsImpCell(row[hd.a], true), b = rsImpCell(row[hd.b], false), c = rsImpCell(row[hd.c], false);
    if(!a && !b && !c) continue;
    if(a){
      var m = RS_IMP_RANGE_RE.exec(a), it;
      if(m) it = { type: 'range', row: n, text: a, d1: +m[1], m1: m[2] ? +m[2] : +m[4], d2: +m[3], m2: +m[4], y: m[5] ? +m[5] : null, groups: [], movements: !b && c.toLowerCase() === 'движения' };
      else {
        var dm = RS_IMP_DATE_RE.exec(a);
        if(dm) it = { type: 'dated', row: n, text: a, d: +dm[2], m: +dm[3], y: dm[4] ? +dm[4] : null, at: dm.index + dm[1].length, len: dm[0].length - dm[1].length, groups: [] };
        else it = { type: 'text', row: n, text: a };
      }
      items.push(it);
      if(it.type !== 'text') curDated = it;
      if(it.movements) continue;
    }
    if(b){
      if(!curDated){ err('Ред ' + n + ': група „' + b + '“ преди първия срок'); continue; }
      curDated.groups.push({ code: b, name: c, row: n });
    } else if(c && !a){
      warn('Ред ' + n + ': „' + c + '“ е без код — пропуснат');
    }
  }

  /* 2. Година: най-честата от сроковете с година; срок с друга — предлага се тя. */
  var cnt = {}, year = null;
  items.forEach(function(it){ if(it.type === 'range' && it.y) cnt[it.y] = (cnt[it.y] || 0) + 1; });
  if(!Object.keys(cnt).length) items.forEach(function(it){ if(it.type === 'dated' && it.y) cnt[it.y] = (cnt[it.y] || 0) + 1; });
  Object.keys(cnt).forEach(function(y){ if(year === null || cnt[y] > cnt[year]) year = y; });
  year = year === null ? new Date().getFullYear() : +year;
  items.forEach(function(it){
    if(it.type === 'text') return;
    if(it.y && it.y !== year) warn('Ред ' + it.row + ': „' + it.text + '“ — година ' + it.y + ', различна от останалите (' + year + '); предложено ' + year + ', провери датите');
    it.y = year;
  });

  /* 3. Дати и ключ (понеделник). */
  var good = [];
  items.forEach(function(it){
    if(it.type === 'range'){
      var y1 = it.m1 > it.m2 ? it.y - 1 : it.y;
      if(!rsImpValid(y1, it.m1, it.d1) || !rsImpValid(it.y, it.m2, it.d2)){ err('Ред ' + it.row + ': неразпознат срок „' + it.text + '“'); return; }
      it.from = rsImpIso(y1, it.m1, it.d1); it.to = rsImpIso(it.y, it.m2, it.d2);
      if(it.to < it.from){ err('Ред ' + it.row + ': „до“ е преди „от“ в „' + it.text + '“'); return; }
      it.key = rsImpMonday(it.from);
    } else if(it.type === 'dated'){
      if(!rsImpValid(it.y, it.m, it.d)){ err('Ред ' + it.row + ': неразпозната дата в „' + it.text + '“'); return; }
      it.date = rsImpIso(it.y, it.m, it.d);
      it.key = rsImpMonday(it.date);
    }
    good.push(it);
  });

  /* 4. Седмици от сроковете. */
  var weeks = {};
  function mkWeek(key, from, to, kind, row){
    weeks[key] = { starts_on: from, ends_on: to, kind: kind, notes: [], noteRows: [], groups: [], rows: [row] };
    return weeks[key];
  }
  good.forEach(function(it){
    if(it.type !== 'range') return;
    if(weeks[it.key]){ err('Ред ' + it.row + ': втори срок в календарната седмица на ' + fmtDate(weeks[it.key].starts_on) + ' („' + it.text + '“)'); return; }
    mkWeek(it.key, it.from, it.to, it.movements ? 'movements' : 'groups', it.row);
  });
  /* 5. Групи по седмица на елемента, в реда на файла. */
  good.forEach(function(it){
    if(it.type === 'text' || !it.groups.length) return;
    var w = weeks[it.key];
    if(!w){
      w = mkWeek(it.key, it.key, rsImpAddDays(it.key, 2), 'groups', it.row);
      warn('Ред ' + it.row + ': групи без срок — седмица ' + rsImpDM(w.starts_on) + '–' + rsImpDM(w.ends_on) + ' (пон–сря), провери датите');
    }
    if(w.kind !== 'groups'){ warn('Ред ' + it.row + ': групи в седмица „' + RS_KIND_LABEL[w.kind] + '“ — видът става „' + RS_KIND_LABEL.groups + '“'); w.kind = 'groups'; }
    it.groups.forEach(function(g){ w.groups.push({ code: g.code, name: g.name }); });
  });
  /* 6. Текст с дата. */
  function addNote(w, text, row){ w.notes.push(text); w.noteRows.push(row); }
  good.forEach(function(it){
    if(it.type !== 'dated') return;
    var brochure = /^старт брошура/i.test(it.text);
    var w = weeks[it.key];
    if(w){
      var t = it.text;
      if(it.at === 0){
        var rest = t.slice(it.len).split('-').map(function(s){ return s.trim(); }).filter(Boolean);
        t = rsImpDM(it.date) + (rest.length ? ' ' + rest.join(' - ') : '');
      }
      addNote(w, t, it.row);
      return;
    }
    w = mkWeek(it.key, it.key, rsImpAddDays(it.key, 2), 'none', it.row);
    addNote(w, brochure ? 'старт брошура ' + rsImpDM(it.date) + '-няма ревизии' : it.text, it.row);
  });
  /* 7. Текст без дата: празна седмица между съседите → „Няма ревизии“; иначе — към следващата. */
  items.forEach(function(it, idx){
    if(it.type !== 'text') return;
    var prev = null, next = null, k;
    for(k = idx - 1; k >= 0 && !prev; k--) if(items[k].key) prev = items[k].key;
    for(k = idx + 1; k < items.length && !next; k++) if(items[k].key) next = items[k].key;
    if(prev && next){
      for(var d = rsImpAddDays(prev, 7); d < next; d = rsImpAddDays(d, 7)){
        if(!weeks[d]){ addNote(mkWeek(d, d, rsImpAddDays(d, 2), 'none', it.row), it.text, it.row); return; }
      }
    }
    if(next && weeks[next]){ addNote(weeks[next], it.text, it.row); return; }
    if(prev && weeks[prev]){ addNote(weeks[prev], it.text, it.row); warn('Ред ' + it.row + ': „' + it.text + '“ след последната седмица — бележка към нея'); return; }
    err('Ред ' + it.row + ': „' + it.text + '“ — няма седмица, към която да отиде');
  });

  var out = Object.keys(weeks).sort().map(function(k){
    var w = weeks[k];
    return { starts_on: w.starts_on, ends_on: w.ends_on, kind: w.kind, note: w.notes.join('; ') || null,
      groups: w.kind === 'groups' ? w.groups : [], rows: w.rows, noteRows: w.noteRows };
  });
  if(!out.length && !problems.some(function(p){ return p.level === 'error'; })) err('Във файла няма нито една седмица');
  return { weeks: out, problems: problems, year: year };
}
/* Проблеми, които зависят от прегледа (датите може да са поправени) и от базата. */
function rsImpLiveProblems(imp, existing){
  var out = [], seen = {}, byStart = {}, byMon = {};
  (existing || []).forEach(function(w){ byStart[w.starts_on] = w; byMon[rsImpMonday(w.starts_on)] = w; });
  imp.weeks.forEach(function(w){
    var lbl = rsImpDM(w.starts_on || '0000-00-00') + '–' + rsImpDM(w.ends_on || '0000-00-00');
    if(!w.starts_on || !w.ends_on) out.push({ level: 'error', text: lbl + ': липсва дата' });
    else if(w.ends_on < w.starts_on) out.push({ level: 'error', text: lbl + ': „до“ е преди „от“' });
    if(w.starts_on && seen[w.starts_on]) out.push({ level: 'error', text: lbl + ': две седмици от ' + fmtDate(w.starts_on) + ' във файла' });
    seen[w.starts_on] = 1;
    var dup = w.kind === 'groups' ? rsDupCodes(w.groups) : [];
    if(dup.length) out.push({ level: 'warn', text: lbl + ': повторен код ' + dup.join(', ') });
    if(w.kind === 'groups' && !w.groups.length) out.push({ level: 'warn', text: lbl + ': „Ревизия на групи“ без групи' });
    if(byStart[w.starts_on]) out.push({ level: 'exists', text: lbl + ': седмицата вече съществува — ' + (w.action === 'replace' ? 'ЗАМЕНИ' : 'пропусни') });
    else if(w.starts_on && byMon[rsImpMonday(w.starts_on)]) out.push({ level: 'warn', text: lbl + ': в същата календарна седмица вече има седмица от ' + fmtDate(byMon[rsImpMonday(w.starts_on)].starts_on) });
  });
  return out;
}
function rsImpExisting(w){ return rsWeeks.filter(function(x){ return x.starts_on === w.starts_on; })[0] || null; }

function rsWithXlsx(cb){
  if(window.XLSX){ cb(); return; }
  var sc = document.createElement('script');
  sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
  sc.onload = cb;
  sc.onerror = function(){ toast('Грешка при зареждане на SheetJS', '#dc2626'); };
  document.head.appendChild(sc);
}
function rsImpFile(input){
  var f = input && input.files && input.files[0];
  if(!f) return;
  input.value = '';
  if(!rsCanEdit()){ toast('Импортът е само за admin / accounting', '#dc2626'); return; }
  rsWithXlsx(function(){
    var rd = new FileReader();
    rd.onload = function(e){
      var sheets;
      try {
        var wb = XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
        sheets = wb.SheetNames.map(function(n){ return { name: n, aoa: XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '', raw: true }) }; });
      } catch(err){ toast('Файлът не може да се прочете: ' + err.message + ' — нищо не е записано', '#dc2626'); return; }
      rsImpOpenSheets(sheets, f.name);
    };
    rd.readAsArrayBuffer(f);
  });
}
/* Първият лист с колона „Срок“ → преглед. Нищо не се пише. */
function rsImpOpenSheets(sheets, fileName){
  if(!rsCanEdit()) return null;
  var sh = (sheets || []).filter(function(s){ return !!rsImpHeader(s.aoa || []); })[0];
  var p = sh ? rsImpParse(sh.aoa) : { weeks: [], problems: [{ level: 'error', text: 'Нито един лист няма колона „Срок“' }], year: null };
  p.weeks.forEach(function(w){ w.action = 'skip'; });
  rsImp = { file: String(fileName || ''), sheet: sh ? sh.name : null, weeks: p.weeks, problems: p.problems, year: p.year };
  rsEditId = null; rsForm = null;
  rsRender();
  return rsImp;
}
function rsImpErrors(){
  if(!rsImp) return [];
  return rsImp.problems.concat(rsImpLiveProblems(rsImp, rsWeeks)).filter(function(p){ return p.level === 'error'; });
}
/* Парчетата от прегледа, които зависят от полетата — рисуват се от rsImpHtml и
   се обновяват на място от rsImpRefresh. */
function rsImpSumText(){
  var nG = 0, plan = rsImpPlan();
  rsImp.weeks.forEach(function(w){ nG += w.groups.length; });
  return rsImp.weeks.length + ' седмици, ' + nG + ' групи · ще се запишат ' + plan.insert.length + ' нови, ' + plan.replace.length + ' замени, ' + plan.skip.length + ' пропуснати';
}
function rsImpProbsHtml(){
  var probs = rsImp.problems.concat(rsImpLiveProblems(rsImp, rsWeeks));
  if(!probs.length) return '<div id="rs-imp-problems" style="font-size:12px;color:#15803d;margin-bottom:8px;">✓ Няма проблеми</div>';
  var col = { error: '#b91c1c', warn: '#b45309', exists: '#1d4ed8' }, ic = { error: '⛔', warn: '⚠', exists: 'ℹ' };
  var h = '<ul id="rs-imp-problems" style="margin:0 0 8px 18px;padding:0;font-size:12px;">';
  probs.forEach(function(p){ h += '<li class="rs-imp-' + p.level + '" style="color:' + col[p.level] + ';">' + ic[p.level] + ' ' + esc(p.text) + '</li>'; });
  return h + '</ul>';
}
function rsImpGroupsHtml(w){
  if(w.kind !== 'groups') return '<span style="color:#94a3b8;">—</span>';
  var dup = rsDupCodes(w.groups);
  return w.groups.map(function(g){ return '<div' + (dup.indexOf(g.code) >= 0 ? ' class="rs-imp-dup" style="color:#b45309;font-weight:700;"' : '') + '><span style="font-family:DM Mono,monospace;">' + esc(g.code) + '</span> ' + esc(g.name) + '</div>'; }).join('');
}
function rsImpBaseHtml(w, i){
  return rsImpExisting(w)
    ? '<select id="rs-imp-act-' + i + '" data-i="' + i + '" onchange="rsImpSet(+this.dataset.i,\'action\',this.value)"><option value="skip"' + (w.action !== 'replace' ? ' selected' : '') + '>Пропусни</option><option value="replace"' + (w.action === 'replace' ? ' selected' : '') + '>Замени</option></select>'
    : '<span style="font-size:12px;color:#15803d;">нова</span>';
}
function rsImpNothing(){ var p = rsImpPlan(); return !(p.insert.length + p.replace.length); }
function rsImpWhyHtml(){
  if(rsImpErrors().length) return '<span id="rs-imp-why" style="font-size:12px;color:#b91c1c;">Записът е спрян: има ⛔ проблем (виж списъка горе) — поправи го в прегледа или във файла.</span>';
  return rsImpNothing() ? '<span id="rs-imp-why" style="font-size:12px;color:#b45309;">Няма нови седмици за запис — избери „Замени“, ако искаш да презапишеш съществуваща.</span>' : '';
}
function rsImpSaveOff(){ return rsSaving || rsImpErrors().length > 0 || rsImpNothing(); }
/* След промяна на поле в прегледа — на място, БЕЗ rsRender(): пълният рендер
   сменяше бутона „✅ Запиши“ между mousedown и mouseup (change на бележката идва
   при blur) и първият клик се губеше; при останалите полета се губеше фокусът. */
function rsImpRefresh(i, field){
  var btn = document.getElementById('rs-imp-save'), w = rsImp && rsImp.weeks[i], el;
  if(!rsImp || !btn) return;
  document.getElementById('rs-imp-sum').textContent = rsImpSumText();
  document.getElementById('rs-imp-probs').innerHTML = rsImpProbsHtml();
  document.getElementById('rs-imp-why-box').innerHTML = rsImpWhyHtml();
  btn.disabled = rsImpSaveOff();
  if(w && field === 'kind' && (el = document.getElementById('rs-imp-g-' + i))) el.innerHTML = rsImpGroupsHtml(w);
  if(w && field === 'starts_on' && (el = document.getElementById('rs-imp-b-' + i))) el.innerHTML = rsImpBaseHtml(w, i);
}
function rsImpHtml(){
  var imp = rsImp;
  var h = '<div class="card" id="rs-imp" style="border:2px solid #7c3aed;">';
  h += '<div style="font-weight:700;margin-bottom:4px;">📥 Импорт: ' + esc(imp.file) + (imp.sheet ? ' · лист „' + esc(imp.sheet) + '“' : '') + '</div>';
  h += '<div id="rs-imp-sum" style="font-size:13px;color:#475569;margin-bottom:8px;">' + rsImpSumText() + '</div>';
  h += '<div id="rs-imp-probs">' + rsImpProbsHtml() + '</div>';
  h += '<div class="tbl-wrap tbl-compact tbl-rs-imp"><table><thead><tr><th>От</th><th>До</th><th>Вид</th><th>Бележка</th><th>Групи</th><th>В базата</th></tr></thead><tbody>';
  imp.weeks.forEach(function(w, i){
    h += '<tr class="rs-imp-row" id="rs-imp-w-' + i + '">' +
      '<td><input id="rs-imp-from-' + i + '" type="date" value="' + escAttrVal(w.starts_on) + '" data-i="' + i + '" onchange="rsImpSet(+this.dataset.i,\'starts_on\',this.value)"></td>' +
      '<td><input id="rs-imp-to-' + i + '" type="date" value="' + escAttrVal(w.ends_on) + '" data-i="' + i + '" onchange="rsImpSet(+this.dataset.i,\'ends_on\',this.value)"></td>' +
      '<td><select id="rs-imp-kind-' + i + '" data-i="' + i + '" onchange="rsImpSet(+this.dataset.i,\'kind\',this.value)">' +
      ['groups', 'none', 'movements'].map(function(k){ return '<option value="' + k + '"' + (w.kind === k ? ' selected' : '') + '>' + RS_KIND_LABEL[k] + '</option>'; }).join('') + '</select></td>' +
      '<td><div class="rs-imp-grow" data-text="' + escAttrVal(w.note) + '"><textarea id="rs-imp-note-' + i + '" rows="1" placeholder="—" data-i="' + i + '" oninput="rsImpNoteInput(this)" onchange="rsImpSet(+this.dataset.i,\'note\',this.value)">' + (w.note ? esc(w.note) : '') + '</textarea></div>' +
      (w.noteRows && w.noteRows.length ? '<div style="font-size:11px;color:#7c3aed;">📝 от ред ' + w.noteRows.join(', ') + '</div>' : '') + '</td>' +
      '<td id="rs-imp-g-' + i + '" style="font-size:12px;">' + rsImpGroupsHtml(w) + '</td>' +
      '<td id="rs-imp-b-' + i + '">' + rsImpBaseHtml(w, i) + '</td></tr>';
  });
  h += '</tbody></table></div>';
  h += '<div style="margin-top:10px;display:flex;gap:6px;align-items:center;flex-wrap:wrap;">' +
    '<button class="btn-sm" id="rs-imp-save" onclick="rsImpSave()" style="background:#7c3aed;color:#fff;"' + (rsImpSaveOff() ? ' disabled' : '') + '>✅ Запиши</button>' +
    '<button class="btn-sm" id="rs-imp-cancel" onclick="rsImpCancel()">Откажи</button>' +
    '<span id="rs-imp-why-box">' + rsImpWhyHtml() + '</span></div>';
  return h + '</div>';
}
function rsImpSet(i, field, val){
  if(!rsImp || !rsImp.weeks[i]) return;
  var w = rsImp.weeks[i];
  if(field === 'note') w.note = String(val || '').replace(/\s*[\r\n]+\s*/g, ' ').trim() || null; /* textarea: бележката остава на един ред */
  else w[field] = val;
  if(field !== 'note') rsImpRefresh(i, field); /* от бележката не зависи нищо друго */
}
/* Бележката е textarea, но на един ред: нов ред → интервал още при писане, за да
   не се свие полето при излизане. Текстът влиза в rsImp веднага. */
function rsImpNoteInput(el){
  if(el.value.indexOf('\n') >= 0){
    var at = el.selectionStart;
    el.value = el.value.replace(/\n/g, ' ');
    el.setSelectionRange(at, at);
  }
  el.parentNode.dataset.text = el.value;
  rsImpSet(+el.dataset.i, 'note', el.value);
}
function rsImpCancel(){ rsImp = null; rsRender(); }
function rsImpPlan(){
  var plan = { insert: [], replace: [], skip: [] };
  if(!rsImp) return plan;
  rsImp.weeks.forEach(function(w){
    var ex = rsImpExisting(w);
    if(!ex) plan.insert.push(w);
    else if(w.action === 'replace') plan.replace.push({ w: w, id: ex.id });
    else plan.skip.push(w);
  });
  return plan;
}
function rsImpBody(w){
  return { starts_on: w.starts_on, ends_on: w.ends_on, kind: w.kind, note: w.note ? String(w.note).trim() || null : null,
    groups: w.kind === 'groups' ? w.groups.map(function(g){ return { code: String(g.code).trim(), name: String(g.name || '').trim() }; }) : [] };
}
/* Нови → една POST заявка (всичко или нищо); замени → PATCH по id. */
function rsImpSave(){
  if(!rsCanEdit() || !rsImp || rsSaving) return Promise.resolve(false);
  var errs = rsImpErrors();
  if(errs.length){ toast('Има проблеми, които спират записа: ' + errs[0].text, '#dc2626'); return Promise.resolve(false); }
  var plan = rsImpPlan(), by = 'импорт: ' + rsImp.file;
  var who = currentUser.display_name || currentUser.email;
  if(!plan.insert.length && !plan.replace.length){ toast('Няма какво да се запише', '#d97706'); return Promise.resolve(false); }
  var ins = plan.insert.map(function(w){ var b = rsImpBody(w); b.created_by = by; return b; });
  return rsOnce(function(){
  var first = ins.length ? sbPostReturn('revision_schedule', ins) : Promise.resolve({ ok: true });
  return first.then(function(res){
    if(!res.ok){
      toast('Импортът не е записан: ' + rsSaveErr(res, ins[0] && ins[0].starts_on) + ' — нищо не е записано', '#dc2626');
      return false;
    }
    var failed = [], chain = Promise.resolve();
    plan.replace.forEach(function(x){
      chain = chain.then(function(){
        var b = rsImpBody(x.w);
        b.updated_by = who + ' (' + by + ')';
        b.updated_at = new Date().toISOString();
        return sbPatch('revision_schedule', 'id=eq.' + x.id, b).then(function(r){ if(!r.ok) failed.push(rsImpDM(x.w.starts_on)); });
      });
    });
    return chain.then(function(){
      rsImp = null;
      if(failed.length) toast('Записани ' + ins.length + ' нови; НЕ са заменени: ' + failed.join(', '), '#dc2626');
      else toast('Импорт: ' + ins.length + ' нови, ' + plan.replace.length + ' заменени, ' + plan.skip.length + ' пропуснати');
      return loadRevSchedule().then(function(){ return !failed.length; });
    });
  });
  });
}
