/* reference.js — Гаранционен справочник (Марка × Под-категория) */

var refSubcats   = [];
var refBrands    = [];
var warrantyTemplates = [];
var refAllEntries = []; /* {brand_id, subcategory_id} чифтове — за филтриране на dropdown-ите */
var refSelSubcat = '';
var refSelBrand  = '';
var refEntry     = null;   /* текущо зареден запис от warranty_entries */
var refBrandSubcatChoices = []; /* subcategory_id-та, когато избраната марка има >1 запис — чака избор */
var refLocations = [];     /* сервизни точки за избраната марка */
var refEditId    = null;   /* за админ модала на entry */

var REF_STORES = ['Враца','Габрово','Гоце Делчев','Добрич','Дупница','Карлово','Козлодуй',
  'Кърджали','Монтана','Петрич','Пирдоп','Раднево','Севлиево','Силистра','Сливен',
  'Троян','Търговище','Шумен','Резервен 1','Резервен 2','Резервен 3','Резервен 4','Резервен 5'];

function canEditRef() {
  return currentUser && ['admin','accounting'].indexOf(currentUser.role) >= 0;
}
/* Записите в справочника минават само през spravochnici-api (С1, 09.12.2026);
   таблицата на марка / подкатегория се праща като вид. */
function refKind(table) {
  return table === 'warranty_brands' ? 'brand' : 'subcategory';
}

/* ── Болднат текст в свободните полета: **текст** -> <b>текст</b> (само след esc(), безопасно) ── */
function mdBold(text) {
  if (!text) return '';
  return esc(text).replace(/\*\*([^\n]+?)\*\*/g, '<b>$1</b>');
}
/* Бутон "B" над textarea - удебелява селектирания текст (обгражда го с **) */
function wrapBold(id) {
  var ta = document.getElementById(id); if (!ta) return;
  var start = ta.selectionStart, end = ta.selectionEnd;
  if (start === end) { toast('Първо селектирай текст за болдване', '#dc2626'); return; }
  var val = ta.value;
  ta.value = val.slice(0, start) + '**' + val.slice(start, end) + '**' + val.slice(end);
  ta.focus();
  ta.selectionStart = start + 2; ta.selectionEnd = end + 2;
}
/* Textarea с етикет + бутон "B" за болдване, за свободните текстови полета */
function taField(label, id, val, rows) {
  return '<div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;">' +
    '<label class="fl" style="margin:0;">' + label + '</label>' +
    '<button type="button" onclick="wrapBold(\'' + id + '\')" title="Селектирай текст и натисни, за да го удебелиш (или пиши ръчно **текст**)" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:4px;padding:0 8px;font-size:11px;font-weight:700;cursor:pointer;line-height:19px;">B</button>' +
    '</div>' +
    '<textarea class="fi" id="' + id + '" rows="' + rows + '">' + escAttrVal(val || '') + '</textarea>';
}

/* ── LOAD (dropdown списъци) ── */
function loadReference() {
  var wrap = document.getElementById('mod-reference');
  if (wrap) wrap.innerHTML = '<div style="display:flex;justify-content:center;align-items:center;height:200px;color:#94a3b8;">⏳ Зареждане...</div>';
  Promise.all([
    sbGet('warranty_subcategories','order=name.asc'),
    sbGet('warranty_brands','order=name.asc'),
    sbGet('warranty_entries','select=brand_id,subcategory_id'),
    sbGet('warranty_templates','order=sort_order.asc')
  ]).then(function(r) {
    refSubcats = Array.isArray(r[0]) ? r[0] : [];
    refBrands  = Array.isArray(r[1]) ? r[1] : [];
    refAllEntries = Array.isArray(r[2]) ? r[2] : [];
    warrantyTemplates = Array.isArray(r[3]) ? r[3] : [];
    renderReference();
  }).catch(function(err) {
    if (wrap) wrap.innerHTML = '<div style="color:#dc2626;padding:40px;text-align:center;">Грешка при зареждане.</div>';
    console.error(err);
  });
}

/* ── RENDER ── */
function renderReference() {
  var wrap = document.getElementById('mod-reference');
  if (!wrap) return;
  var isAdmin = canEditRef();

  var h = '<div style="max-width:1100px;margin:0 auto;padding:16px;">';

  h += '<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:6px;">';
  /* Общото меню „🖨 Гаранционна карта ▾“ до заглавието е махнато по искане на
     Теодор (27.11.2026) — бланките са само в реда по сектори отдолу. */
  h += '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">' +
    '<div style="font-size:20px;font-weight:600;">📘 Гаранционен справочник</div>' +
    '</div>';
  if (isAdmin) {
    h += '<div style="display:flex;gap:8px;">';
    h += '<button onclick="openRefAdminList()" style="border:1px solid #e2e8f0;background:#fff;border-radius:8px;padding:7px 14px;font-size:13px;cursor:pointer;">⚙️ Управление на записи</button>';
    h += '</div>';
  }
  h += '</div>';
  /* Бланките по сектори — под заглавието, за всички роли, без избрана марка
     (решение на Тенчо 24.11.2026). */
  h += '<div id="ref-sector-wrap">' + refSectorRowHtml() + '</div>';
  h += '<div style="font-size:12px;color:#94a3b8;margin-bottom:16px;">Изберете марка — картата се зарежда автоматично.</div>';

  /* Избор на марка */
  h += '<div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:16px;margin-bottom:16px;">';
  h += '<div style="font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;margin-bottom:10px;">Избор на марка</div>';
  var selBrandObj = refBrands.find(function(b){return String(b.id)===String(refSelBrand);});
  h += '<div style="position:relative;">' +
    '<label class="fl">Марка</label>' +
    '<input class="fi" id="ref-brand-search" autocomplete="off" placeholder="🔍 Пиши име на марка..." value="'+(selBrandObj?esc(selBrandObj.name):'')+'"' +
    ' oninput="refFilterBrandSuggestions(this.value)" onfocus="refFilterBrandSuggestions(this.value)">' +
    '<input type="hidden" id="ref-brand" value="'+esc(refSelBrand)+'">' +
    '<div id="ref-brand-suggestions" style="display:none;position:absolute;left:0;right:0;top:calc(100% + 2px);background:#fff;border:1px solid #e2e8f0;border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,.12);max-height:280px;overflow-y:auto;z-index:50;"></div>' +
    '</div>';
  h += '</div>';
  if (refSelBrand) {
    h += '<div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;padding:8px 12px;margin-bottom:16px;font-size:12px;color:#1e40af;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">' +
      '<span>🔍 Показва се картата за избраната марка.</span>' +
      '<button onclick="refClearFilter()" style="border:1px solid #93c5fd;background:#fff;color:#2563eb;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:600;cursor:pointer;">✕ Смени марката</button>' +
      '</div>';
  }


  /* Картата */
  h += '<div id="ref-card"></div>';
  h += '</div>';

  wrap.innerHTML = h;
  renderRefCard();
}

/* Филтрира opциите на select по въведен текст (за search полетата над dropdown-ите) */
function refFilterSelect(selectId, query) {
  var select = document.getElementById(selectId);
  if (!select) return;
  var q = (query || '').trim().toLowerCase();
  var options = select.querySelectorAll('option');
  options.forEach(function(opt) {
    if (!opt.value) { opt.style.display = ''; return; } /* "-- Избери --" винаги видима */
    opt.style.display = (!q || opt.textContent.toLowerCase().indexOf(q) >= 0) ? '' : 'none';
  });
}

/* Филтрира label-ите в checkbox списъка (за multi-select под-категория при нов запис) */
function refFilterCheckboxList(containerId, query) {
  var container = document.getElementById(containerId);
  if (!container) return;
  var q = (query || '').trim().toLowerCase();
  container.querySelectorAll('label').forEach(function(lbl) {
    lbl.style.display = (!q || lbl.textContent.toLowerCase().indexOf(q) >= 0) ? '' : 'none';
  });
}

/* Изчиства избора на марка — премахва картата и показва пълния списък отначало */
function refClearFilter() {
  refSelSubcat = '';
  refSelBrand  = '';
  refEntry     = null;
  refLocations = [];
  refBrandSubcatChoices = [];
  renderReference();
}

/* Показва живо филтрирани предложения под полето за търсене на марка (истински combobox,
   вместо отделен dropdown, който трябваше ръчно да се отваря след писане) */
function refFilterBrandSuggestions(query) {
  var box = document.getElementById('ref-brand-suggestions');
  if (!box) return;
  var q = (query || '').trim().toLowerCase();
  var matches = q ? refBrands.filter(function(b){ return (b.name||'').toLowerCase().indexOf(q) >= 0; }) : refBrands;
  if (!matches.length) {
    box.innerHTML = '<div style="padding:10px 12px;font-size:13px;color:#94a3b8;">Няма съвпадения</div>';
  } else {
    box.innerHTML = matches.slice(0, 50).map(function(b){
      return '<div onclick="refSelectBrandSuggestion(\''+b.id+'\')" style="padding:8px 12px;font-size:13px;cursor:pointer;border-bottom:1px solid #f1f5f9;" onmouseover="this.style.background=\'#f8fafc\'" onmouseout="this.style.background=\'#fff\'">'+esc(b.name)+'</div>';
    }).join('');
  }
  box.style.display = 'block';
}

/* Избор на конкретна марка от предложенията */
function refSelectBrandSuggestion(brandId) {
  var brandObj = refBrands.find(function(b){return String(b.id)===String(brandId);}) || {};
  document.getElementById('ref-brand-search').value = brandObj.name || '';
  document.getElementById('ref-brand').value = brandId;
  var box = document.getElementById('ref-brand-suggestions');
  if (box) box.style.display = 'none';
  refOnBrandChange();
}

/* Затваря предложенията при клик извън полето/списъка */
document.addEventListener('click', function(e){
  var box = document.getElementById('ref-brand-suggestions');
  var input = document.getElementById('ref-brand-search');
  if (!box || box.style.display !== 'block') return;
  if (box.contains(e.target) || e.target === input) return;
  box.style.display = 'none';
});

/* Марката е сменена в основния selector.
   0 записа → празно състояние. 1 запис → зарежда директно. >1 → показва picker (renderRefCard). */
function refOnBrandChange() {
  var newBrand = document.getElementById('ref-brand').value;
  refSelBrand  = newBrand;
  refSelSubcat = '';
  refEntry     = null;
  refLocations = [];
  refBrandSubcatChoices = [];
  renderReference();

  if (!newBrand) { renderRefCard(); return; }

  var cardEl = document.getElementById('ref-card');
  if (cardEl) cardEl.innerHTML = '<div style="text-align:center;padding:30px;color:#94a3b8;">⏳ Зареждане...</div>';

  sbGet('warranty_entries','brand_id=eq.'+newBrand+'&select=subcategory_id').then(function(rows){
    var ids = (Array.isArray(rows) ? rows : []).map(function(r){return r.subcategory_id;});
    if (!ids.length) { refEntry = null; refLocations = []; renderRefCard(); return; }
    if (ids.length === 1) { refLoadEntry(newBrand, ids[0]); return; }
    refBrandSubcatChoices = ids; /* повече от 1 запис за тази марка — колегата избира кой */
    renderRefCard();
  }).catch(function(err){
    console.error(err);
    var el = document.getElementById('ref-card');
    if (el) el.innerHTML = '<div style="color:#dc2626;padding:20px;text-align:center;">Грешка при зареждане.</div>';
  });
}

/* Реално зарежда конкретния запис (марка+под-категория вече еднозначно определени) и картата към него */
function refLoadEntry(brandId, subcatId) {
  refSelBrand  = brandId;
  refSelSubcat = subcatId;
  refBrandSubcatChoices = [];

  var cardEl = document.getElementById('ref-card');
  if (cardEl) cardEl.innerHTML = '<div style="text-align:center;padding:30px;color:#94a3b8;">⏳ Зареждане на картата...</div>';

  Promise.all([
    sbGet('warranty_entries', 'brand_id=eq.'+brandId+'&subcategory_id=eq.'+subcatId),
    sbGet('warranty_service_locations', 'brand_id=eq.'+brandId+'&order=store_name.asc')
  ]).then(function(r) {
    refEntry     = (Array.isArray(r[0]) && r[0].length) ? r[0][0] : null;
    refLocations = Array.isArray(r[1]) ? r[1] : [];
    renderRefCard();
  }).catch(function(err) {
    console.error(err);
    var el = document.getElementById('ref-card');
    if (el) el.innerHTML = '<div style="color:#dc2626;padding:20px;text-align:center;">Грешка при зареждане.</div>';
  });
}

function refField(label, val) {
  return '<div><div style="font-size:11px;color:#94a3b8;margin-bottom:2px;">'+label+'</div>' +
    '<div style="font-size:13px;color:#0f172a;white-space:pre-wrap;">'+ (val ? mdBold(val) : '—') +'</div></div>';
}

/* ── Гаранционни карти по сектори (24.11.2026; няколко сектора — 25.11.2026) ──
   Списъкът е константа; бланката се закача към един или няколко сектора с
   warranty_templates.sectors (text[]) от „⚙️ Управление на записи“ и излиза във
   всеки от тях. Сектор без бланка е сив бутон „няма бланка“ — не се скрива.
   Бланка без сектор (sectors = null) не се вижда никъде в справочника — общото
   меню „🖨 Гаранционна карта ▾“ е махнато (Теодор, 27.11.2026); в „Управление“
   под нея стои жълто предупреждение. Размерите на реда — 15px (27.11.2026). */
var REF_SECTORS = ['Машини','Градина','Осветление','Бои','Строителство','Баня',
  'Дом. потреби и текстил','Интериор и декорация'];
var refOpenSector = -1; /* индекс в REF_SECTORS на отворения сектор, -1 = нито един */

function refTplSectors(t) {
  return Array.isArray(t && t.sectors) ? t.sectors : [];
}

function refSectorTemplates(idx) {
  var name = REF_SECTORS[idx];
  return warrantyTemplates.filter(function(t){ return refTplSectors(t).indexOf(name) >= 0; });
}

function refSectorRowHtml() {
  var h = '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 0 10px;">' +
    '<span style="font-size:15px;font-weight:600;color:#475569;margin-right:2px;">Гаранционни карти по сектори:</span>';
  REF_SECTORS.forEach(function(name, i){
    var n = refSectorTemplates(i).length;
    if (!n) {
      h += '<button type="button" disabled data-sector="'+i+'" title="Към този сектор още няма закачена бланка" style="border:1px solid #e2e8f0;background:#f1f5f9;color:#94a3b8;border-radius:6px;padding:8px 14px;font-size:15px;cursor:default;">' +
        esc(name) + ' <span style="font-size:13px;">· няма бланка</span></button>';
    } else {
      var open = refOpenSector === i;
      h += '<button type="button" data-sector="'+i+'" onclick="refToggleSector('+i+')" style="border:1px solid '+(open?'#2563eb':'#bfdbfe')+';background:'+(open?'#2563eb':'#eff6ff')+';color:'+(open?'#fff':'#1e40af')+';border-radius:6px;padding:8px 14px;font-size:15px;font-weight:600;cursor:pointer;">' +
        esc(name) + ' ('+n+')</button>';
    }
  });
  h += '</div>';
  if (refOpenSector >= 0 && refSectorTemplates(refOpenSector).length) {
    h += '<div id="ref-sector-list" style="background:#fff;border:1px solid #bfdbfe;border-radius:8px;padding:6px 0;margin-bottom:10px;max-width:520px;">' +
      refSectorTemplates(refOpenSector).map(function(t){
        return '<a href="'+esc(refTplHref(t.filename))+'" target="_blank" style="display:block;padding:8px 14px;font-size:15px;color:#1a1a1a;text-decoration:none;" onmouseover="this.style.background=\'#f8fafc\'" onmouseout="this.style.background=\'#fff\'">🖨 '+esc(t.label)+'</a>';
      }).join('') +
      '</div>';
  }
  return h;
}

function refRenderSectorRow() {
  var el = document.getElementById('ref-sector-wrap');
  if (el) el.innerHTML = refSectorRowHtml();
}

/* Клик на сектор отваря бланките му; втори клик на същия го затваря. */
function refToggleSector(idx) {
  refOpenSector = (refOpenSector === idx) ? -1 : idx;
  refRenderSectorRow();
}

/* Линкът към бланката: пълен адрес (качена през „➕ Нова карта“) — както е;
   иначе старият вид — име на файл в папката warranty-templates/ в репото. */
function refTplHref(fn) {
  var s = String(fn || '');
  return /^https?:\/\//i.test(s) ? s : 'warranty-templates/' + encodeURIComponent(s);
}
/* Името за показване в „Управление“: последната част на адреса. */
function refTplShortName(fn) {
  var s = String(fn || '');
  return /^https?:\/\//i.test(s) ? s.split('/').pop() : s;
}

/* ── „➕ Нова карта“ (сесия ref-karti-kachvane, 13.12.2026, решение на Тенчо) ──
   PDF до 10 MB → Storage bulletin-files/warranty-templates/<timestamp>_<безопасно
   име>.pdf (както другите качвания в портала) → ред през spravochnici-api
   ref_template_create с ПЪЛНИЯ публичен адрес; sort_order — от сървъра.
   Провал на качването → нищо не се записва; провал на реда → червен toast и
   DELETE на качения файл. Смяна на PDF и триене на карта — не (решение 6). */
var REF_TPL_BKT = 'bulletin-files';
var REF_TPL_MAX = 10 * 1024 * 1024;
var REF_TPL_TR = {'а':'a','б':'b','в':'v','г':'g','д':'d','е':'e','ж':'zh','з':'z','и':'i','й':'y',
  'к':'k','л':'l','м':'m','н':'n','о':'o','п':'p','р':'r','с':'s','т':'t','у':'u','ф':'f','х':'h',
  'ц':'ts','ч':'ch','ш':'sh','щ':'sht','ъ':'a','ь':'y','ю':'yu','я':'ya'};
var refTplNewBusy = false;

/* Само латиница, цифри, _ и - (= TPL_URL_RE в spravochnici-api); до 60 знака. */
function refTplSafeName(name) {
  var base = String(name || '').replace(/\.pdf$/i, '').toLowerCase();
  var out = base.split('').map(function(c){ return REF_TPL_TR[c] !== undefined ? REF_TPL_TR[c] : c; }).join('');
  out = out.replace(/[^a-z0-9_-]+/g, '_').replace(/_+/g, '_').replace(/^[_-]+|[_-]+$/g, '').slice(0, 60);
  return out || 'karta';
}
function refTplUploadPath(name, nowMs) {
  return 'warranty-templates/' + nowMs + '_' + refTplSafeName(name) + '.pdf';
}
/* PDF = разширение .pdf и (ако браузърът го знае) тип application/pdf. */
function refTplFileError(file) {
  if (!file) return 'Избери PDF файл';
  var isPdf = /\.pdf$/i.test(file.name || '') && (!file.type || file.type === 'application/pdf');
  if (!isPdf) return 'Само PDF файл';
  if (file.size > REF_TPL_MAX) return 'Файлът е над 10 MB';
  return '';
}

function refTemplateNewModalHtml() {
  return '<div class="bov open" id="reftpl-new-ov"><div class="bmod" style="width:440px;">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">' +
    '<div style="font-size:15px;font-weight:600;">➕ Нова гаранционна карта</div>' +
    '<button onclick="document.getElementById(\'reftpl-new-ov\').remove()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>' +
    '<label class="fl">PDF файл (до 10 MB)</label><input class="fi" type="file" id="reftpl-new-file" accept=".pdf,application/pdf">' +
    '<label class="fl" style="margin-top:10px;">Име на картата</label><input class="fi" id="reftpl-new-label" placeholder="напр. Hobby">' +
    '<label class="fl" style="margin-top:10px;">Сектори (поне един)</label>' +
    '<div id="reftpl-new-sectors" style="display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12.5px;color:#475569;">' +
      REF_SECTORS.map(function(sec, i){
        return '<label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;white-space:nowrap;">' +
          '<input type="checkbox" data-sector="'+i+'">' + esc(sec) + '</label>';
      }).join('') +
    '</div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">' +
    '<button onclick="document.getElementById(\'reftpl-new-ov\').remove()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button id="reftpl-new-save" onclick="submitRefTemplateNew()" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">Качи и запиши</button>' +
    '</div></div></div>';
}
function refTemplateNewOpen() {
  if (!canEditRef()) return;
  var existing = document.getElementById('reftpl-new-ov'); if (existing) existing.remove();
  var div = document.createElement('div');
  div.innerHTML = refTemplateNewModalHtml();
  document.body.appendChild(div.firstChild);
}
function submitRefTemplateNew() {
  if (refTplNewBusy || !canEditRef()) return;
  var fileEl = document.getElementById('reftpl-new-file');
  var file = fileEl && fileEl.files ? fileEl.files[0] : null;
  var fErr = refTplFileError(file);
  if (fErr) { toast(fErr, '#dc2626'); return; }
  var label = (v('reftpl-new-label') || '').trim();
  if (!label) { toast('Въведи име', '#dc2626'); return; }
  var sectors = REF_SECTORS.filter(function(sec, i){
    var cb = document.querySelector('#reftpl-new-sectors input[data-sector="'+i+'"]');
    return !!(cb && cb.checked);
  });
  if (!sectors.length) { toast('Избери поне един сектор', '#dc2626'); return; }

  var path = refTplUploadPath(file.name, Date.now());
  var pub = SB_URL + '/storage/v1/object/public/' + REF_TPL_BKT + '/' + path;
  var btn = document.getElementById('reftpl-new-save');
  refTplNewBusy = true;
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Качване…'; }
  var done = function(){ refTplNewBusy = false; if (btn) { btn.disabled = false; btn.textContent = 'Качи и запиши'; } };

  fetch(SB_URL + '/storage/v1/object/' + REF_TPL_BKT + '/' + path, {
    method: 'POST',
    headers: {'Authorization':'Bearer '+SB_KEY, 'apikey':SB_KEY, 'Content-Type':'application/pdf'},
    body: file
  }).then(function(r){ return r.ok; }, function(){ return false; }).then(function(upOk){
    if (!upOk) { done(); toast('Грешка при качване на файла — нищо не е записано', '#dc2626'); return; }
    return spravochniciApi('ref_template_create', {fields:{label:label, sectors:sectors, filename:pub}}).then(function(res){
      if (res.ok) {
        done();
        var row = (res.data && res.data.row) || {filename:pub, label:label, sectors:sectors};
        warrantyTemplates.push(row);
        var ov = document.getElementById('reftpl-new-ov'); if (ov) ov.remove();
        toast('✅ Картата е качена');
        var adminOv = document.getElementById('ref-admin-ov'); if (adminOv) { adminOv.remove(); openRefAdminList(); }
        refRenderSectorRow();
        return;
      }
      /* Редът не е записан → качения файл не го оставяме сирак (правило 13). */
      return fetch(SB_URL + '/storage/v1/object/' + REF_TPL_BKT + '/' + path, {
        method: 'DELETE',
        headers: {'Authorization':'Bearer '+SB_KEY, 'apikey':SB_KEY}
      }).then(function(r){ return r.ok; }, function(){ return false; }).then(function(delOk){
        done();
        toast(sprErrText('Картата не е записана', res) + (delOk ? ' (каченият файл е изтрит)' : ' (каченият файл остана: ' + path + ')'), '#dc2626');
      });
    });
  });
}

/* „⚙️ Управление на записи“: 8 отметки на бланка → PATCH warranty_templates.sectors
   (масив в реда на REF_SECTORS; без нито една отметка → null, никога []). */
function refTemplateSectorChecksHtml(t) {
  var cur = refTplSectors(t);
  return '<div data-tpl-sectors="'+esc(t.id)+'" style="display:flex;flex-wrap:wrap;gap:2px 10px;margin-top:4px;font-size:11px;color:#475569;">' +
    REF_SECTORS.map(function(s, i){
      return '<label style="display:inline-flex;align-items:center;gap:3px;cursor:pointer;white-space:nowrap;">' +
        '<input type="checkbox" data-sector="'+i+'"'+(cur.indexOf(s)>=0?' checked':'')+' onchange="refTemplateToggleSector(\''+t.id+'\','+i+',this)">' +
        esc(s) + '</label>';
    }).join('') +
    '</div>' +
    '<div data-tpl-nosector="'+esc(t.id)+'">' + refTplNoSectorHtml(cur.length > 0) + '</div>';
}

/* Бланка без нито един сектор не излиза никъде (общото меню е махнато, 27.11.2026). */
function refTplNoSectorHtml(hasSector) {
  return hasSector ? '' :
    '<div style="margin-top:4px;background:#fef9c3;border:1px solid #fde047;color:#854d0e;border-radius:5px;padding:3px 8px;font-size:11.5px;font-weight:600;">⚠️ Без сектор — тази бланка не се вижда никъде в справочника.</div>';
}

/* Предупреждението следва отметките веднага — и при смяна, и при връщане след грешка. */
function refTplNoSectorSync(id) {
  var box = document.querySelector('[data-tpl-sectors="'+id+'"]');
  var warn = document.querySelector('[data-tpl-nosector="'+id+'"]');
  if (!box || !warn) return;
  warn.innerHTML = refTplNoSectorHtml(!!box.querySelector('input[type="checkbox"]:checked'));
}

function refTemplateToggleSector(id, idx, cb) {
  var item = warrantyTemplates.find(function(x){return String(x.id)===String(id);});
  if (!item) return;
  refTplNoSectorSync(id);
  var name = REF_SECTORS[idx];
  var on = cb.checked;
  var cur = refTplSectors(item);
  var next = REF_SECTORS.filter(function(s){
    return s === name ? on : cur.indexOf(s) >= 0;
  });
  var val = next.length ? next : null;
  /* Запис само през spravochnici-api (С1, 09.12.2026). Докато предишната
     отметка на същата бланка се записва — новата се връща (busy). */
  spravochniciApi('ref_template_save',{id:id,fields:{sectors:val}}).then(function(res){
    if (res.busy || !res.ok) {
      cb.checked = !on;
      refTplNoSectorSync(id);
      if (!res.busy) toast('Грешка при запис на сектора: ' + ((res.data && res.data.message) || ('HTTP ' + (res.status || '—'))), '#dc2626');
      return;
    }
    item.sectors = val;
    toast('✅ Секторът е записан');
    refRenderSectorRow();
  });
}

function renderRefCard() {
  var cardEl = document.getElementById('ref-card');
  if (!cardEl) return;

  if (!refSelBrand) {
    cardEl.innerHTML = '<div style="text-align:center;padding:50px;color:#94a3b8;background:#fff;border:1px solid #e2e8f0;border-radius:10px;">' +
      '<div style="font-size:36px;">📘</div><div style="margin-top:8px;">Изберете марка, за да видите картата.</div></div>';
    return;
  }

  if (refBrandSubcatChoices.length > 1 && !refSelSubcat) {
    var brandNameForChoice = (refBrands.find(function(b){return String(b.id)===String(refSelBrand);})||{}).name || '';
    cardEl.innerHTML = '<div style="background:#fff;border:1px solid #e2e8f0;border-radius:10px;padding:20px;">' +
      '<div style="font-size:13px;color:#64748b;margin-bottom:10px;">'+esc(brandNameForChoice)+' покрива няколко категории с различни гаранционни условия — избери коя:</div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:8px;">' +
      refBrandSubcatChoices.map(function(scId){
        var s = refSubcats.find(function(x){return String(x.id)===String(scId);}) || {};
        return '<button onclick="refLoadEntry(\''+refSelBrand+'\',\''+scId+'\')" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:8px 14px;font-size:13px;cursor:pointer;">'+esc(s.name||'—')+'</button>';
      }).join('') +
      '</div></div>';
    return;
  }

  if (!refSelSubcat) {
    cardEl.innerHTML = '<div style="text-align:center;padding:50px;color:#94a3b8;background:#fff;border:1px solid #e2e8f0;border-radius:10px;">' +
      '<div style="font-size:36px;">⏳</div><div style="margin-top:8px;">Зареждане...</div></div>';
    return;
  }

  var brandObj  = refBrands.find(function(b){return String(b.id)===String(refSelBrand);}) || {};
  var brandName = brandObj.name || '';
  var subcatObj = refSubcats.find(function(s){return String(s.id)===String(refSelSubcat);}) || {};
  var subName   = subcatObj.name || '';

  var h = '<div style="background:#0f172a;color:#fff;border-radius:10px 10px 0 0;padding:12px 16px;font-size:14px;font-weight:600;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">' +
    '<span>' + esc(brandName) + ' &nbsp;|&nbsp; ' + esc(subName) + '</span>' +
    '</div>';

  if (!refEntry) {
    h += '<div style="background:#fffbeb;border:1px solid #fde68a;border-top:none;border-radius:0 0 10px 10px;padding:20px;text-align:center;color:#92400e;font-weight:600;">' +
      '⚠️ Няма въведени данни за тази комбинация в справочника.' +
      (canEditRef() ? '<div style="margin-top:10px;"><button onclick="openRefEntryModal(null)" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:6px 16px;font-size:12px;font-weight:600;cursor:pointer;">+ Добави запис</button></div>' : '') +
      '</div>';
    cardEl.innerHTML = h;
    return;
  }

  var r = refEntry;

  h += '<div style="background:#fff;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 10px 10px;padding:16px;">';

  if (canEditRef()) {
    h += '<div style="text-align:right;margin-bottom:10px;">' +
      '<button onclick="openRefEntryModal(\''+r.id+'\')" style="border:1px solid #bfdbfe;background:#eff6ff;color:#2563eb;border-radius:6px;padding:4px 12px;font-size:12px;cursor:pointer;">✏️ Редактирай</button> ' +
      '<button onclick="openRefLocationsModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:6px;padding:4px 12px;font-size:12px;cursor:pointer;">🏪 Сервизни точки</button>' +
      '</div>';
  }

  /* Гаранционни условия */
  h += '<div style="font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;margin:6px 0 10px;">🛡 Гаранционни условия</div>';
  h += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px;">';
  h += refField('Срок на гаранцията', r.warranty_period);
  h += refField('Срок за обслужване', r.claim_deadline);
  h += '<div style="grid-column:1/-1;">'+refField('За какво се отнася', r.covers)+'</div>';
  h += '<div style="grid-column:1/-1;">'+refField('Критерии за отказване', r.exclusions)+'</div>';
  h += '</div>';

  /* Данни за сервиза */
  h += '<div style="font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;margin:6px 0 10px;">🔧 Данни за сервиза</div>';
  h += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px;">';
  h += refField('Тип сервиз', r.service_type);
  h += refField('Национален / Регионален', r.service_scope_foreign);
  h += refField('Наименование', r.service_name);
  h += refField('Работно време', r.working_hours);
  h += refField('Адрес', r.service_address);
  h += refField('Телефон', r.service_phone);
  h += refField('Имейл', r.service_email);
  h += refField('Лице за контакт', r.service_contact_person);
  h += refField('Обхват', r.coverage_scope);
  h += refField('Региони на покритие', r.coverage_regions);
  h += '<div style="grid-column:1/-1;">'+refField('Инструкции за предаване', r.handover_instructions)+'</div>';
  h += '</div>';

  /* Регионални сервизи */
  h += '<div style="font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;margin:6px 0 10px;">📍 Регионални сервизи</div>';
  if (!refLocations.length) {
    h += '<div style="font-size:12px;color:#94a3b8;margin-bottom:16px;">Няма въведени специфични регионални сервизи (важи националният контакт по-горе за всички обекти).</div>';
  } else {
    h += '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;margin-bottom:16px;">';
    refLocations.forEach(function(l){
      h += '<div style="border:1px solid #e2e8f0;border-radius:8px;padding:10px;">' +
        '<div style="font-size:12px;font-weight:700;color:#0f172a;margin-bottom:4px;">🏪 '+esc(l.store_name)+'</div>' +
        (l.service_name?'<div style="font-size:11px;color:#374151;">'+esc(l.service_name)+'</div>':'') +
        (l.phone?'<div style="font-size:11px;color:#64748b;">📞 '+esc(l.phone)+'</div>':'') +
        (l.email?'<div style="font-size:11px;color:#64748b;">✉️ '+esc(l.email)+'</div>':'') +
        (l.contact_person?'<div style="font-size:11px;color:#64748b;">👤 '+esc(l.contact_person)+'</div>':'') +
        '</div>';
    });
    h += '</div>';
  }

  /* Логистика и процес */
  h += '<div style="font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;margin:6px 0 10px;">🚚 Логистика и процес</div>';
  h += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:16px;">';
  h += refField('Заместващ продукт', r.replacement_product);
  h += refField('Сервизиране', r.service_location);
  h += '<div style="grid-column:1/-1;">'+refField('Пояснение към заместващ', r.replacement_note)+'</div>';
  h += '<div style="grid-column:1/-1;">'+refField('Начин на предаване', r.handover_method)+'</div>';
  h += '<div style="grid-column:1/-1;">'+refField('Необходими документи', r.required_documents)+'</div>';
  h += '<div style="grid-column:1/-1;">'+refField('Начин на уведомяване', r.notification_method)+'</div>';
  h += '<div style="grid-column:1/-1;">'+refField('Обслужване на рекламацията', r.claim_handling)+'</div>';
  h += '</div>';

  /* Въпроси към клиента */
  var questions = [r.question_1,r.question_2,r.question_3,r.question_4,r.question_5,
    r.question_6,r.question_7,r.question_8,r.question_9,r.question_10].filter(Boolean);
  if (questions.length) {
    h += '<div style="font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;margin:6px 0 10px;">❓ Въпроси към клиента</div>';
    h += '<ol style="font-size:13px;color:#0f172a;margin:0 0 16px;padding-left:20px;">' +
      questions.map(function(q){return '<li style="margin-bottom:4px;">'+mdBold(q)+'</li>';}).join('') + '</ol>';
  }

  /* Бележки */
  if (r.internal_notes) {
    h += '<div style="font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;margin:6px 0 10px;">📝 Вътрешни инструкции / Бележки</div>';
    h += '<div style="font-size:12px;color:#d97706;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:10px 12px;white-space:pre-wrap;">'+mdBold(r.internal_notes)+'</div>';
  }

  h += '</div>';
  cardEl.innerHTML = h;
}

/* ═══════ АДМИН: Списък и управление на марки / под-категории / записи ═══════ */

function refAdminListHtml(items, table) {
  if (!items.length) return '<div style="font-size:12px;color:#94a3b8;padding:8px;">Няма записи.</div>';
  return items.map(function(it){
    return '<div style="display:flex;justify-content:space-between;align-items:center;padding:5px 8px;border-bottom:1px solid #f1f5f9;font-size:12.5px;">' +
      '<span>'+esc(it.name)+'</span>' +
      '<span style="display:flex;gap:4px;flex-shrink:0;">' +
      '<button onclick="refRenamePrompt(\''+table+'\',\''+it.id+'\')" title="Преименувай" style="border:1px solid #e2e8f0;background:#fff;border-radius:5px;padding:2px 8px;font-size:11px;cursor:pointer;">✏️</button>' +
      '<button onclick="refDeletePrompt(\''+table+'\',\''+it.id+'\')" title="Изтрий" style="border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:5px;padding:2px 8px;font-size:11px;cursor:pointer;">🗑</button>' +
      '</span></div>';
  }).join('');
}

function openRefAdminList() {
  var div = document.createElement('div');
  div.id = 'ref-admin-ov';
  div.className = 'bov';
  div.style.cssText = 'display:flex;';
  div.innerHTML = '<div class="bmod" style="width:680px;max-width:95vw;max-height:85vh;overflow-y:auto;">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">' +
    '<div style="font-size:15px;font-weight:600;">⚙️ Управление на справочника</div>' +
    '<button onclick="document.getElementById(\'ref-admin-ov\').remove()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>' +
    '<button onclick="openRefEntryModal(null)" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 14px;font-size:13px;font-weight:600;cursor:pointer;margin-bottom:16px;">+ Нов запис (Марка × Под-категория)</button>' +

    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:14px;">' +
      '<div>' +
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">' +
        '<div style="font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;">Марки ('+refBrands.length+')</div>' +
        '<button onclick="refQuickAdd(\'warranty_brands\',\'Нова марка\')" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:6px;padding:3px 10px;font-size:11px;cursor:pointer;">+ Добави</button>' +
        '</div>' +
        '<div style="border:1px solid #e2e8f0;border-radius:8px;max-height:280px;overflow-y:auto;">'+refAdminListHtml(refBrands,'warranty_brands')+'</div>' +
      '</div>' +
      '<div>' +
        '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">' +
        '<div style="font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;">Под-категории ('+refSubcats.length+')</div>' +
        '<button onclick="refQuickAdd(\'warranty_subcategories\',\'Нова под-категория\')" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:6px;padding:3px 10px;font-size:11px;cursor:pointer;">+ Добави</button>' +
        '</div>' +
        '<div style="border:1px solid #e2e8f0;border-radius:8px;max-height:280px;overflow-y:auto;">'+refAdminListHtml(refSubcats,'warranty_subcategories')+'</div>' +
      '</div>' +
    '</div>' +
    '<div style="font-size:12px;color:#64748b;margin-top:14px;">Изтриването е блокирано, ако марката/категорията вече се използва в гаранционен запис или сервизна точка — изтрий тях първо.</div>' +

    '<div style="margin-top:18px;padding-top:14px;border-top:1px solid #e2e8f0;">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">' +
      '<div style="font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;">Имена на гаранционни шаблони (карти) ('+warrantyTemplates.length+')</div>' +
      '<button id="reftpl-new-btn" onclick="refTemplateNewOpen()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:6px;padding:3px 10px;font-size:11px;cursor:pointer;">➕ Нова карта</button>' +
      '</div>' +
      '<div style="font-size:11px;color:#94a3b8;margin-bottom:6px;">Тук се редактират показваното име на бланката и секторите ѝ — бланката излиза в реда „Гаранционни карти по сектори“ под всеки отметнат сектор. Нова карта (PDF) се качва с „➕ Нова карта“; по-старите PDF файлове са в папката warranty-templates в репото.</div>' +
      '<div style="border:1px solid #e2e8f0;border-radius:8px;max-height:280px;overflow-y:auto;">' +
        warrantyTemplates.map(function(t){
          return '<div style="padding:5px 8px;border-bottom:1px solid #f1f5f9;font-size:12.5px;">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;">' +
            '<span>'+esc(t.label)+' <span style="color:#cbd5e1;font-size:10.5px;">('+esc(refTplShortName(t.filename))+')</span></span>' +
            '<span style="display:flex;gap:6px;align-items:center;flex-shrink:0;">' +
              '<button onclick="refTemplateRenamePrompt(\''+t.id+'\')" title="Преименувай" style="border:1px solid #e2e8f0;background:#fff;border-radius:5px;padding:2px 8px;font-size:11px;cursor:pointer;flex-shrink:0;">✏️</button>' +
            '</span>' +
            '</div>' +
            refTemplateSectorChecksHtml(t) +
            '</div>';
        }).join('') +
      '</div>' +
    '</div>' +
    '</div>';
  document.body.appendChild(div);
}

/* ── Преименуване на етикет на гаранционен шаблон (само label, не и filename) ── */
function refTemplateRenameModalHtml(currentLabel) {
  return '<div class="bov" id="reftpl-ov"><div class="bmod" style="width:380px;">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">' +
    '<div style="font-size:15px;font-weight:600;">✏️ Преименувай шаблон</div>' +
    '<button onclick="document.getElementById(\'reftpl-ov\').remove()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>' +
    '<label class="fl">Ново име</label><input class="fi" id="reftpl-label" value="'+esc(currentLabel)+'">' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">' +
    '<button onclick="document.getElementById(\'reftpl-ov\').remove()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button onclick="submitRefTemplateRename()" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">Запази</button>' +
    '</div></div></div>';
}
var refTplRenameId = null;
function refTemplateRenamePrompt(id) {
  var item = warrantyTemplates.find(function(x){return String(x.id)===String(id);});
  if (!item) return;
  refTplRenameId = id;
  var existing = document.getElementById('reftpl-ov'); if (existing) existing.remove();
  var div = document.createElement('div');
  div.innerHTML = refTemplateRenameModalHtml(item.label);
  document.body.appendChild(div.firstChild);
  document.getElementById('reftpl-ov').classList.add('open');
}
function submitRefTemplateRename() {
  var newLabel = (document.getElementById('reftpl-label').value||'').trim();
  if (!newLabel) { toast('Въведи име','#dc2626'); return; }
  spravochniciApi('ref_template_save',{id:refTplRenameId,fields:{label:newLabel}}).then(function(res){
    if (res.busy) return;
    if (!res.ok) { toast(sprErrText('Грешка при запис',res),'#dc2626'); return; }
    var item = warrantyTemplates.find(function(x){return String(x.id)===String(refTplRenameId);});
    if (item) item.label = newLabel;
    var el = document.getElementById('reftpl-ov'); if (el) el.remove();
    toast('✅ Преименувано!');
    var adminOv = document.getElementById('ref-admin-ov'); if (adminOv) adminOv.remove();
    openRefAdminList();
    renderReference();
  });
}

/* ── Преименуване на марка/под-категория ── */
function refRenameModalHtml(table, currentName) {
  var label = table === 'warranty_brands' ? 'Преименувай марка' : 'Преименувай под-категория';
  return '<div class="bov" id="refrn-ov"><div class="bmod" style="width:380px;">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">' +
    '<div style="font-size:15px;font-weight:600;">✏️ '+label+'</div>' +
    '<button onclick="document.getElementById(\'refrn-ov\').remove()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>' +
    '<label class="fl">Ново име</label><input class="fi" id="refrn-name" value="'+esc(currentName)+'">' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">' +
    '<button onclick="document.getElementById(\'refrn-ov\').remove()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button onclick="submitRefRename(\''+table+'\')" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">Запази</button>' +
    '</div></div></div>';
}
function refRenamePrompt(table, id) {
  var list = table === 'warranty_brands' ? refBrands : refSubcats;
  var item = list.find(function(x){return String(x.id)===String(id);});
  if (!item) return;
  var existing = document.getElementById('refrn-ov'); if (existing) existing.remove();
  var div = document.createElement('div');
  div.innerHTML = refRenameModalHtml(table, item.name);
  document.body.appendChild(div.firstChild);
  div = document.getElementById('refrn-ov');
  div.dataset.id = id;
  div.classList.add('open');
  setTimeout(function(){ var el=document.getElementById('refrn-name'); if(el){el.focus();el.select();} }, 50);
}
function submitRefRename(table) {
  var ov = document.getElementById('refrn-ov');
  var id = ov ? ov.dataset.id : null;
  var el = document.getElementById('refrn-name');
  var name = el ? el.value.trim() : '';
  if (!name || !id) { toast('Въведи име','#dc2626'); return; }
  spravochniciApi('ref_name_save',{kind:refKind(table),id:id,name:name}).then(function(res){
    if (res.busy) return;
    if (!res.ok) { toast(sprErrText('Грешка при запис (възможно е името вече да съществува)',res),'#dc2626'); return; }
    toast('✅ Преименувано!');
    if (ov) ov.remove();
    loadReference();
    var adminOv = document.getElementById('ref-admin-ov'); if (adminOv) adminOv.remove();
  });
}

/* ── Изтриване на марка/под-категория (блокирано, ако вече се използва) ── */
function refDeletePrompt(table, id) {
  var list = table === 'warranty_brands' ? refBrands : refSubcats;
  var item = list.find(function(x){return String(x.id)===String(id);});
  if (!item) return;
  var field = table === 'warranty_brands' ? 'brand_id' : 'subcategory_id';
  var entryCount = refAllEntries.filter(function(e){return String(e[field])===String(id);}).length;

  var proceed = function(locCount) {
    var total = entryCount + locCount;
    if (total > 0) {
      var parts = [];
      if (entryCount) parts.push(entryCount+' гаранционен запис('+(entryCount===1?'':'а')+')');
      if (locCount) parts.push(locCount+' сервизна точка/и');
      toast('⚠️ Не може да се изтрие — използва се в '+parts.join(' и ')+'. Изтрий ги първо.', '#dc2626');
      return;
    }
    if (!confirm('Сигурен ли си, че искаш да изтриеш "'+item.name+'"? Действието е необратимо.')) return;
    /* Сървърът брои пак (записи + сервизни точки) и отказва с 409 и същия текст. */
    spravochniciApi('ref_name_delete',{kind:refKind(table),id:id}).then(function(res){
      if (res.busy) return;
      if (!res.ok) {
        toast(res.data && res.data.reason === 'in_use' ? res.data.message : sprErrText('Грешка при изтриване',res),'#dc2626');
        return;
      }
      toast('✅ Изтрито!');
      loadReference();
      var adminOv = document.getElementById('ref-admin-ov'); if (adminOv) adminOv.remove();
    });
  };

  if (table === 'warranty_brands') {
    sbGet('warranty_service_locations','select=id&brand_id=eq.'+id).then(function(rows){
      proceed(Array.isArray(rows) ? rows.length : 0);
    });
  } else {
    proceed(0);
  }
}

function refQuickAdd(table, promptLabel) {
  var existing = document.getElementById('refqa-ov'); if (existing) existing.remove();
  var div = document.createElement('div');
  div.id = 'refqa-ov';
  div.className = 'bov';
  div.style.cssText = 'display:flex;';
  div.innerHTML = '<div class="bmod" style="width:380px;">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">' +
    '<div style="font-size:15px;font-weight:600;">'+esc(promptLabel)+'</div>' +
    '<button onclick="document.getElementById(\'refqa-ov\').remove()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>' +
    '<label class="fl">Име</label><input class="fi" id="refqa-name" placeholder="напр. Адаптери">' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">' +
    '<button onclick="document.getElementById(\'refqa-ov\').remove()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button onclick="submitRefQuickAdd(\''+table+'\')" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">Добави</button>' +
    '</div></div>';
  document.body.appendChild(div);
  div.classList.add('open');
  setTimeout(function(){ var el=document.getElementById('refqa-name'); if(el) el.focus(); }, 50);
}

function submitRefQuickAdd(table) {
  var el = document.getElementById('refqa-name');
  var name = el ? el.value.trim() : '';
  if (!name) { toast('Въведи име','#dc2626'); return; }
  spravochniciApi('ref_name_save',{kind:refKind(table),name:name}).then(function(res){
    if (res.busy) return;
    if (!res.ok) { toast(sprErrText('Грешка (възможно е да съществува вече)',res),'#dc2626'); return; }
    toast('✅ Добавено!');
    var ov = document.getElementById('refqa-ov'); if (ov) ov.remove();
    loadReference();
    var adminOv = document.getElementById('ref-admin-ov'); if (adminOv) adminOv.remove();
  });
}

/* ── Модал за запис (warranty_entries) ── */
function refEntryModalHtml() {
  var r = refEntry || {};
  var isEdit = !!refEditId;

  if (!refSubcats.length || !refBrands.length) {
    return '<div class="bov" id="refe-ov"><div class="bmod" style="width:420px;">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">' +
      '<div style="font-size:15px;font-weight:600;">⚠️ Няма марки/под-категории</div>' +
      '<button onclick="closeRefEntryModal()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>' +
      '<div style="font-size:13px;color:#64748b;">Преди да добавиш гаранционен запис, трябва първо да имаш поне 1 под-категория и 1 марка. Затвори това и използвай "+ Под-категория" / "+ Марка" от менюто за управление.</div>' +
      '<div style="text-align:right;margin-top:16px;"><button onclick="closeRefEntryModal()" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">Разбрах</button></div>' +
      '</div></div>';
  }

  return '<div class="bov" id="refe-ov"><div class="bmod" style="width:640px;max-width:95vw;max-height:85vh;overflow-y:auto;">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;">' +
    '<div style="font-size:15px;font-weight:600;">'+(isEdit?'✏️ Редактирай запис':'+ Нов гаранционен запис')+'</div>' +
    '<button onclick="closeRefEntryModal()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>' +
    '<div style="font-size:11px;color:#94a3b8;margin:-8px 0 12px;">💡 За удебелен текст: селектирай и натисни бутона <b>B</b>, или пиши ръчно <b>**текст**</b>.</div>' +

    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
    (isEdit
      ? '<div><label class="fl">Под-категория *</label>' +
        '<input class="fi" id="re-subcat-search" placeholder="🔍 Търси сред '+refSubcats.length+'..." oninput="refFilterSelect(\'re-subcat\',this.value)" style="margin-bottom:4px;">' +
        '<select class="fi" id="re-subcat"><option value="">-- Избери --</option>' + refSubcats.map(function(s){return '<option value="'+s.id+'"'+(String(refSelSubcat)===String(s.id)?' selected':'')+'>'+esc(s.name)+'</option>';}).join('') + '</select></div>'
      : '<div><label class="fl">Под-категории * <span style="font-weight:400;text-transform:none;color:#94a3b8;">(избери 1 или повече — записът ще се приложи към всичките)</span></label>' +
        '<input class="fi" id="re-subcat-search" placeholder="🔍 Търси сред '+refSubcats.length+'..." oninput="refFilterCheckboxList(\'re-subcat-cb-list\',this.value)" style="margin-bottom:4px;">' +
        '<div id="re-subcat-cb-list" style="max-height:180px;overflow-y:auto;border:1px solid #e2e8f0;border-radius:8px;padding:6px 8px;">' +
        refSubcats.map(function(s){return '<label style="display:flex;align-items:center;gap:6px;padding:3px 2px;font-size:12.5px;cursor:pointer;"><input type="checkbox" class="re-subcat-cb" value="'+s.id+'"> '+esc(s.name)+'</label>';}).join('') +
        '</div></div>') +
    '<div><label class="fl">Марка *</label><select class="fi" id="re-brand"><option value="">-- Избери --</option>' + refBrands.map(function(b){return '<option value="'+b.id+'"'+(String(refSelBrand)===String(b.id)?' selected':'')+'>'+esc(b.name)+'</option>';}).join('') + '</select></div>' +
    '</div>' +

    '<label class="fl">Срок на гаранцията</label><input class="fi" id="re-period" value="'+escAttrVal(r.warranty_period||'')+'">' +
    taField('За какво се отнася','re-covers',r.covers,2) +
    taField('Критерии за отказване','re-excl',r.exclusions,2) +
    '<label class="fl">Срок за обслужване на претенция</label><input class="fi" id="re-deadline" value="'+escAttrVal(r.claim_deadline||'')+'">' +

    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
    '<div><label class="fl">Тип сервиз</label><select class="fi" id="re-svctype"><option value=""'+(!r.service_type?' selected':'')+'>— Няма данни —</option><option'+(r.service_type==='Чужд'?' selected':'')+'>Чужд</option><option'+(r.service_type==='Вътрешен'?' selected':'')+'>Вътрешен</option></select></div>' +
    '<div><label class="fl">Национален/Регионален</label><input class="fi" id="re-svcscope" value="'+escAttrVal(r.service_scope_foreign||'')+'"></div>' +
    '</div>' +

    '<label class="fl">Сервиз: Наименование</label><input class="fi" id="re-svcname" value="'+escAttrVal(r.service_name||'')+'">' +
    '<label class="fl">Сервиз: Адрес</label><input class="fi" id="re-svcaddr" value="'+escAttrVal(r.service_address||'')+'">' +
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
    '<div><label class="fl">Телефон</label><input class="fi" id="re-svcphone" value="'+escAttrVal(r.service_phone||'')+'"></div>' +
    '<div><label class="fl">Имейл</label><input class="fi" id="re-svcemail" value="'+escAttrVal(r.service_email||'')+'"></div>' +
    '</div>' +
    '<label class="fl">Лице за контакт</label><input class="fi" id="re-svcperson" value="'+escAttrVal(r.service_contact_person||'')+'">' +
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
    '<div><label class="fl">Обхват</label><input class="fi" id="re-covscope" value="'+escAttrVal(r.coverage_scope||'')+'"></div>' +
    '<div><label class="fl">Региони на покритие</label><input class="fi" id="re-covregions" value="'+escAttrVal(r.coverage_regions||'')+'"></div>' +
    '</div>' +
    '<label class="fl">Работно време</label><input class="fi" id="re-hours" value="'+escAttrVal(r.working_hours||'')+'">' +
    taField('Инструкции за предаване','re-handover-instr',r.handover_instructions,2) +

    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
    '<div><label class="fl">Заместващ продукт</label><select class="fi" id="re-replace"><option value=""'+(!r.replacement_product?' selected':'')+'>— Няма данни —</option><option'+(r.replacement_product==='Да'?' selected':'')+'>Да</option><option'+(r.replacement_product==='Не'?' selected':'')+'>Не</option></select></div>' +
    '<div><label class="fl">Сервизиране</label><input class="fi" id="re-svcloc" value="'+escAttrVal(r.service_location||'')+'" placeholder="В сервиз / На място / И двете"></div>' +
    '</div>' +
    '<label class="fl">Пояснение към заместващ продукт</label><input class="fi" id="re-replacenote" value="'+escAttrVal(r.replacement_note||'')+'">' +
    '<label class="fl">Начин на предаване</label><input class="fi" id="re-handovermethod" value="'+escAttrVal(r.handover_method||'')+'">' +
    taField('Необходими документи','re-docs',r.required_documents,2) +
    '<label class="fl">Начин на уведомяване</label><input class="fi" id="re-notify" value="'+escAttrVal(r.notification_method||'')+'">' +
    '<label class="fl">Обслужване на рекламацията</label><input class="fi" id="re-claimhandling" value="'+escAttrVal(r.claim_handling||'')+'">' +

    '<div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px;">' +
    '<label class="fl" style="margin:0;">Въпроси към клиента (по 1 на ред, до 10)</label>' +
    '<button type="button" onclick="wrapBold(\'re-questions\')" title="Селектирай текст и натисни, за да го удебелиш" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:4px;padding:0 8px;font-size:11px;font-weight:700;cursor:pointer;line-height:19px;">B</button>' +
    '</div>' +
    '<textarea class="fi" id="re-questions" rows="4" placeholder="Кога е закупен продуктът?&#10;Имате ли касов бон?">'+
      [r.question_1,r.question_2,r.question_3,r.question_4,r.question_5,r.question_6,r.question_7,r.question_8,r.question_9,r.question_10].filter(Boolean).join('\n') +
    '</textarea>' +

    taField('Вътрешни инструкции / Бележки','re-notes',r.internal_notes,3) +

    '<div style="display:flex;gap:8px;justify-content:flex-end;align-items:center;margin-top:16px;">' +
    (isEdit ? '<button onclick="refDeleteEntryPrompt()" style="border:1px solid #fecaca;background:#fef2f2;color:#991b1b;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;margin-right:auto;">🗑 Изтрий запис</button>' : '') +
    '<button onclick="closeRefEntryModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button onclick="submitRefEntry()" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">'+(isEdit?'Запази':'Добави')+'</button>' +
    '</div></div></div>';
}

/* Изтрива текущо редактирания гаранционен запис (не самата марка/под-категория) */
function refDeleteEntryPrompt() {
  if (!refEditId) return;
  if (!confirm('Сигурен ли си, че искаш да изтриеш този гаранционен запис? Действието е необратимо.')) return;
  spravochniciApi('ref_entry_delete',{id:refEditId}).then(function(res){
    if (res.busy) return;
    if (!res.ok) { toast(sprErrText('Грешка при изтриване',res),'#dc2626'); return; }
    toast('✅ Записът е изтрит!');
    closeRefEntryModal();
    refSelBrand = ''; refSelSubcat = ''; refEntry = null; refBrandSubcatChoices = [];
    loadReference();
  });
}

function openRefEntryModal(id) {
  refEditId = id;
  var existing = document.getElementById('refe-ov'); if (existing) existing.remove();
  var div = document.createElement('div');
  div.innerHTML = refEntryModalHtml();
  document.body.appendChild(div.firstChild);
  document.getElementById('refe-ov').classList.add('open');
}
function closeRefEntryModal() {
  var ov = document.getElementById('refe-ov'); if (ov) ov.remove();
  refEditId = null;
}

function submitRefEntry() {
  var isEdit = !!refEditId;
  var brand  = document.getElementById('re-brand').value;
  var subcatList; /* масив от subcategory_id — 1 при редакция, N при нов запис */

  if (isEdit) {
    var subcatSingle = document.getElementById('re-subcat').value;
    if (!subcatSingle || !brand) { toast('Избери марка и под-категория','#dc2626'); return; }
    subcatList = [subcatSingle];
  } else {
    subcatList = Array.from(document.querySelectorAll('.re-subcat-cb')).filter(function(cb){return cb.checked;}).map(function(cb){return cb.value;});
    if (!subcatList.length || !brand) { toast('Избери марка и поне 1 под-категория','#dc2626'); return; }
  }

  var qLines = (document.getElementById('re-questions').value||'').split('\n').map(function(s){return s.trim();}).filter(Boolean).slice(0,10);
  var baseData = {
    warranty_period: v('re-period'), covers: v('re-covers'), exclusions: v('re-excl'), claim_deadline: v('re-deadline'),
    service_type: v('re-svctype'), service_scope_foreign: v('re-svcscope'),
    service_name: v('re-svcname'), service_address: v('re-svcaddr'), service_phone: v('re-svcphone'),
    service_email: v('re-svcemail'), service_contact_person: v('re-svcperson'),
    coverage_scope: v('re-covscope'), coverage_regions: v('re-covregions'), working_hours: v('re-hours'),
    handover_instructions: v('re-handover-instr'),
    replacement_product: v('re-replace'), replacement_note: v('re-replacenote'),
    handover_method: v('re-handovermethod'), required_documents: v('re-docs'),
    notification_method: v('re-notify'), claim_handling: v('re-claimhandling'), service_location: v('re-svcloc'),
    internal_notes: v('re-notes')
  };
  /* Всичките 10 — празните като null, за да се изчистят махнатите въпроси при
     редакция (от 5 на 3 → question_4/5 = null). Решение А, 09.12.2026 (С2). */
  for (var qi = 1; qi <= 10; qi++) baseData['question_'+qi] = qLines[qi-1] || null;

  /* Една заявка към spravochnici-api (С1, 09.12.2026): няколко подкатегории —
     всичко или нищо (заета комбинация → нито един ред); updated_at — от сървъра. */
  var params = {brand_id: brand, subcategory_ids: subcatList, fields: baseData};
  if (isEdit) params.id = refEditId;
  spravochniciApi('ref_entry_save', params).then(function(res){
    if (res.busy) return;
    if (!res.ok) {
      toast(sprErrText('Грешка при запис (възможно е комбинациите вече да съществуват)',res), '#dc2626');
      return;
    }
    toast(isEdit ? '✅ Записано!' : '✅ Добавени '+subcatList.length+' записа!');
    closeRefEntryModal();
    refSelBrand = brand;
    renderReference(); /* презарежда селектора на марки, за да отрази нов брой/имена + показва избраната марка в полето */
    refLoadEntry(brand, subcatList[0]);
  });
}

/* ── Модал за сервизни точки по магазини (warranty_service_locations) ── */
function refLocationsModalHtml() {
  var rows = REF_STORES.map(function(storeName){
    var l = refLocations.find(function(x){return x.store_name===storeName;}) || {};
    return '<tr data-store="'+esc(storeName)+'" style="border-bottom:1px solid #f1f5f9;">' +
      '<td style="padding:5px 8px;font-weight:600;font-size:12px;white-space:nowrap;">'+esc(storeName)+'</td>' +
      '<td style="padding:5px;"><input class="fi rl-name" value="'+escAttrVal(l.service_name||'')+'" placeholder="Наименование" style="font-size:12px;"></td>' +
      '<td style="padding:5px;"><input class="fi rl-phone" value="'+escAttrVal(l.phone||'')+'" placeholder="Тел." style="font-size:12px;width:90px;"></td>' +
      '<td style="padding:5px;"><input class="fi rl-email" value="'+escAttrVal(l.email||'')+'" placeholder="Имейл" style="font-size:12px;"></td>' +
      '<td style="padding:5px;"><input class="fi rl-person" value="'+escAttrVal(l.contact_person||'')+'" placeholder="Лице" style="font-size:12px;"></td>' +
      '</tr>';
  }).join('');

  return '<div class="bov" id="refl-ov"><div class="bmod" style="width:820px;max-width:95vw;max-height:85vh;overflow-y:auto;">' +
    '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">' +
    '<div style="font-size:15px;font-weight:600;">🏪 Регионални сервизи — '+esc((refBrands.find(function(b){return String(b.id)===String(refSelBrand);})||{}).name||'')+'</div>' +
    '<button onclick="closeRefLocationsModal()" style="border:none;background:none;font-size:20px;color:#94a3b8;cursor:pointer;">✕</button></div>' +
    '<div style="font-size:12px;color:#64748b;margin-bottom:10px;">Оставете празно ако важи националният контакт. Попълвайте само където има реална разлика.</div>' +
    '<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:12px;" id="refl-table">' +
    '<thead><tr style="background:#f8fafc;"><th style="text-align:left;padding:5px 8px;">Магазин</th><th style="text-align:left;padding:5px;">Наименование</th><th style="text-align:left;padding:5px;">Тел.</th><th style="text-align:left;padding:5px;">Имейл</th><th style="text-align:left;padding:5px;">Лице</th></tr></thead>' +
    '<tbody>'+rows+'</tbody></table></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px;">' +
    '<button onclick="closeRefLocationsModal()" style="border:1px solid #e2e8f0;background:#f8fafc;border-radius:8px;padding:7px 16px;font-size:13px;cursor:pointer;">Откажи</button>' +
    '<button onclick="submitRefLocations()" style="border:none;background:#2563eb;color:#fff;border-radius:8px;padding:7px 16px;font-size:13px;font-weight:600;cursor:pointer;">Запази всички</button>' +
    '</div></div></div>';
}

function openRefLocationsModal() {
  var existing = document.getElementById('refl-ov'); if (existing) existing.remove();
  var div = document.createElement('div');
  div.innerHTML = refLocationsModalHtml();
  document.body.appendChild(div.firstChild);
  document.getElementById('refl-ov').classList.add('open');
}
function closeRefLocationsModal() {
  var ov = document.getElementById('refl-ov'); if (ov) ov.remove();
}

function submitRefLocations() {
  var rows = document.querySelectorAll('#refl-table tbody tr');
  var updates = [];
  rows.forEach(function(tr){
    var storeName = tr.getAttribute('data-store');
    var name   = tr.querySelector('.rl-name').value.trim();
    var phone  = tr.querySelector('.rl-phone').value.trim();
    var email  = tr.querySelector('.rl-email').value.trim();
    var person = tr.querySelector('.rl-person').value.trim();
    if (!name && !phone && !email && !person) return; /* празен ред — пропускаме */
    updates.push({ store_name: storeName, service_name: name, phone: phone, email: email, contact_person: person });
  });

  /* Една заявка към spravochnici-api (С1, 09.12.2026): сървърът намира
     съществуващия ред по марка + обект. При грешка формата остава. */
  spravochniciApi('ref_locations_save', {brand_id: refSelBrand, rows: updates}).then(function(res){
    if (res.busy) return;
    if (!res.ok) { toast(sprErrText('Част от записите не бяха запазени',res),'#dc2626'); return; }
    toast('✅ Сервизните точки са записани!');
    closeRefLocationsModal();
    refLoadEntry(refSelBrand, refSelSubcat);
  });
}
