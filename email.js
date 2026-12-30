/* email.js — Имейл нотификации през едж функцията resend-email (SMTP
   mail.temax.bg, от 19.10.2026 от portal@temax.bg). Името „resend" е
   историческо — Resend API не се ползва. */

var EMAIL_TEST = ''; /* попълва се автоматично от currentUser */

/* ─── BASE SEND ─────────────────────────────────────────── */
function sendEmail(to, subject, html, extra) {
  var toArr = Array.isArray(to) ? to : [to];
  extra = extra || {};
  var payload = { to: toArr, subject: subject, html: html };
  if (extra.attachments && extra.attachments.length) payload.attachments = extra.attachments;
  if (extra.cc) payload.cc = extra.cc;
  if (extra.reply_to) payload.reply_to = extra.reply_to;
  /* Показвано име в „От" — само Разлики до доставчик (sendDiffEmail).
     Без него едж функцията ползва SMTP_FROM_NAME („TeMAX"). */
  if (extra.from_name) payload.from_name = extra.from_name;
  /* Използваме Supabase Edge Function като proxy (решава CORS) */
  /* Пробваме send-email, после index ако неуспешно */
  var fnUrl='https://xiwkdiqqplgdcrkewgtv.supabase.co/functions/v1/resend-email';
  var key=JSON.stringify(payload);
  return edgeNotify(function() {
  payload.session = currentSession; /* resend-email иска пропуск (22.12.2026) */
  return fetch(fnUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inhpd2tkaXFxcGxnZGNya2V3Z3R2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1NTA5MjYsImV4cCI6MjA5NTEyNjkyNn0.aOlvvQI6x5wS60iH7rMDD7j_Go9FMP1YkWrLnfeL0CA',
      'apikey': 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inhpd2tkaXFxcGxnZGNya2V3Z3R2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1NTA5MjYsImV4cCI6MjA5NTEyNjkyNn0.aOlvvQI6x5wS60iH7rMDD7j_Go9FMP1YkWrLnfeL0CA'
    },
    body: JSON.stringify(payload)
  }).then(function(r) {
    return r.text().then(function(txt) {
      var d; try{d=JSON.parse(txt);}catch(e){d={message:txt};}
      return { ok: r.ok, status: r.status, data: d };
    });
  }).catch(function(err) {
    /* Network/CORS грешка */
    return { ok: false, status: 0, data: { message: 'Network error: ' + err.message } };
  });
  }, key);
}

/* ─── EMAIL TEMPLATES ────────────────────────────────────── */
/* Заглавката на писмото. До 27.10.2026 беше заковано „Т-Бюлетин ТеМАХ" за
   ВСИЧКИ писма от портала — и Товарни листи, Пикинг, „✍️ Счетоводител"
   излизаха като Бюлетин (claude/open/23-10-email-header). По подразбиране
   вече е общото заглавие; Бюлетинът подава EMAIL_HDR_BULLETIN изрично и
   неговата заглавка остава байт по байт същата. */
var EMAIL_HDR_BULLETIN = { title: 'Т-Бюлетин ТеМАХ', sub: 'Вътрешна платформа · temax.bg' };
function emailWrap(content, footer, opts) {
  opts = opts || {};
  var hdrTitle = opts.title || 'ТеМАХ · Вътрешна платформа';
  var hdrSub = opts.sub || 'temax.bg';
  return '<!DOCTYPE html><html lang="bg"><head><meta charset="UTF-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<style>' +
    'body{font-family:Arial,sans-serif;background:#f1f5f9;margin:0;padding:20px;}' +
    '.wrap{max-width:600px;margin:0 auto;background:#fff;border-radius:10px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,.1);}' +
    '.hdr{background:#0f172a;padding:20px 24px;text-align:center;}' +
    '.hdr-title{color:#fff;font-size:20px;font-weight:700;margin:0;}' +
    '.hdr-sub{color:#94a3b8;font-size:12px;margin-top:4px;}' +
    '.body{padding:20px 24px;}' +
    '.task{border-left:3px solid #2563eb;padding:8px 12px;margin-bottom:8px;background:#f8fafc;border-radius:0 6px 6px 0;}' +
    '.task-done{border-color:#16a34a;background:#f0fdf4;}' +
    '.task-over{border-color:#dc2626;background:#fff5f5;}' +
    '.task-title{font-size:14px;font-weight:600;color:#0f172a;margin-bottom:2px;}' +
    /* pre-line: от 28.09.2026 описанието е textarea и може да съдържа нови
       редове. Порталът ги показва (.bul-desc в index.html); без това правило
       писмото ги слепваше в един абзац, тоест същият текст изглеждаше различно
       на двете места. Останалите .task-meta редове („Срок: …") са едноредови и
       правилото не ги мени. */
    '.task-meta{font-size:11px;color:#64748b;white-space:pre-line;}' +
    '.day-hdr{background:#1e293b;color:#fff;padding:7px 12px;border-radius:6px;font-size:12px;font-weight:600;margin:14px 0 6px;}' +
    '.dept{display:inline-block;padding:2px 8px;border-radius:20px;font-size:11px;font-weight:600;margin-bottom:4px;}' +
    '.dept-trade{background:#f0fdf4;color:#14532d;}' +
    '.dept-warehouse{background:#eff6ff;color:#1e40af;}' +
    '.dept-admin{background:#f5f3ff;color:#4c1d95;}' +
    '.footer{background:#f8fafc;padding:14px 24px;text-align:center;font-size:11px;color:#94a3b8;border-top:1px solid #e2e8f0;}' +
    '.btn{display:inline-block;background:#2563eb;color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none;font-weight:600;font-size:13px;margin-top:14px;}' +
    '</style></head><body>' +
    '<div class="wrap">' +
    '<div class="hdr"><div class="hdr-title">' + esc(hdrTitle) + '</div><div class="hdr-sub">' + esc(hdrSub) + '</div></div>' +
    '<div class="body">' + content + '</div>' +
    '<div class="footer">' + (footer||'ТеМАХ Вътрешна платформа · Автоматично съобщение') + '</div>' +
    '</div></body></html>';
}

/* ─── СЕДМИЧЕН ДАЙДЖЕСТ (Понеделник) ──────────────────── */
function buildWeeklyDigestHtml(storeName, tasks, wk, yr) {
  var DNAMES = ['Понеделник','Вторник','Сряда','Четвъртък','Петък'];
  var DKEYS  = ['mon','tue','wed','thu','fri'];
  var deptLabel = {trade:'🛒 Търговска', warehouse:'📦 Склад/Приемане', admin:'⚙️ Администрация'};
  var deptClass = {trade:'dept-trade', warehouse:'dept-warehouse', admin:'dept-admin'};

  var content = '<h2 style="color:#0f172a;margin:0 0 4px;">Добро утро! 👋</h2>' +
    '<p style="color:#64748b;font-size:13px;margin:0 0 16px;">Задачи за <b>' + esc(storeName) + '</b> — Седмица ' + wk + ' · ' + yr + '</p>';

  /* Многоседмичната задача (bulletin_tasks.spans_from) има срок в ПО-КЪСНА
     седмица, а групирането отдолу е само по ДЕН ОТ СЕДМИЦАТА. Без този
     филтър задача със срок четвъртък от следващата седмица излиза под
     „📅 Четвъртък" на ТАЗИ — писмото твърди срок, който не е нейният.
     Затова излиза отделно, с пълната дата. */
  var digestWeek = (wk && yr) ? weekDays(wk, yr).map(toLocalISO) : [];
  /* „В сила от": задача, която обектът още не вижда в портала, не влиза и в
     писмото до него. Гейтът е ТУК, в рендера, а не само в извикващите: те
     решават дали да се праща, това — какво пише вътре. */
  tasks = tasks.filter(function(t) { return taskInForce(t, localDateISO(new Date())); });
  var spanLater = tasks.filter(function(t) { return !taskCountsInWeek(t, digestWeek); });
  if (spanLater.length) tasks = tasks.filter(function(t) { return spanLater.indexOf(t) < 0; });

  /* Групирай по ден */
  var byDay = {};
  tasks.forEach(function(t) {
    if (!t.due_date) return;
    var d = new Date(t.due_date);
    var dow = (d.getDay() + 6) % 7; /* 0=Mon */
    if (dow >= 0 && dow <= 4) {
      if (!byDay[dow]) byDay[dow] = [];
      byDay[dow].push(t);
    }
  });

  /* Задачи без ден */
  var noDayTasks = tasks.filter(function(t) { return !t.due_date; });

  var hasTasks = false;
  [0,1,2,3,4].forEach(function(i) {
    if (!byDay[i] || !byDay[i].length) return;
    hasTasks = true;
    content += '<div class="day-hdr">📅 ' + DNAMES[i] + '</div>';
    byDay[i].forEach(function(t) {
      var dc = deptClass[t.department] || 'dept-admin';
      var dl = deptLabel[t.department] || t.department;
      content += '<div class="task">' +
        '<span class="dept ' + dc + '">' + dl + '</span>' +
        '<div class="task-title">' + esc(t.title || '') + '</div>' +
        /* linkify(), не esc(): описанието е свободен текст от управител и може
           да носи адрес или кратката форма [текст](адрес). През гол esc() тя
           излизаше СУРОВА в писмото — тоест точно там, където никой не може да
           щракне, за да си помогне. linkify живее в shared.js именно защото
           този файл се зарежда след bulletin.js. */
        /* Групите от „График ревизии" за седмицата на бюлетина — над описанието. */
        (t.linked_module === 'rev-schedule' && typeof rsTaskBlockHtml === 'function' && digestWeek.length ? rsTaskBlockHtml(digestWeek[0], {print:true}) : '') +
        (t.description ? '<div class="task-meta">' + linkify(t.description) + '</div>' : '') +
        '</div>';
    });
  });

  if (noDayTasks.length) {
    hasTasks = true;
    content += '<div class="day-hdr">📋 За цялата седмица</div>';
    noDayTasks.forEach(function(t) {
      var dc = deptClass[t.department] || 'dept-admin';
      var dl = deptLabel[t.department] || t.department;
      content += '<div class="task">' +
        '<span class="dept ' + dc + '">' + dl + '</span>' +
        '<div class="task-title">' + esc(t.title || '') + '</div>' +
        '</div>';
    });
  }

  if (spanLater.length) {
    hasTasks = true;
    content += '<div class="day-hdr">🗓 Със срок в следваща седмица</div>';
    spanLater.forEach(function(t) {
      var dc = deptClass[t.department] || 'dept-admin';
      var dl = deptLabel[t.department] || t.department;
      content += '<div class="task">' +
        '<span class="dept ' + dc + '">' + dl + '</span>' +
        '<div class="task-title">' + esc(t.title || '') + '</div>' +
        '<div class="task-meta">Срок: ' + esc(fmtDate(taskSpanDue(t) || t.due_date)) + ' — може да се отметне и по-рано</div>' +
        '</div>';
    });
  }

  if (!hasTasks) {
    content += '<div style="text-align:center;padding:20px;color:#94a3b8;">Няма специални задачи за тази седмица.</div>';
  }

  content += '<div style="text-align:center;"><a href="https://tenchotenev13-afk.github.io/Tmax-store-portal/" class="btn">Отвори портала →</a></div>';

  return emailWrap(content,
    'Изпратено от ТеМАХ Вътрешна платформа · Понеделник ' + new Date().toLocaleDateString('bg-BG'),
    EMAIL_HDR_BULLETIN
  );
}

/* ─── ПРОСРОЧЕНИ ЗАДАЧИ ─────────────────────────────────
   Тук стояха buildOverdueHtml(), overdueLastDate() и sendOverdueAlerts() —
   клиентското копие на цялата тема: кой е просрочен, кой го получава и как
   изглежда писмото. От 26.08.2026 това е работа на едж функцията
   `bulletin-notify` (тема overdue_tasks), която крон 15 вика на всеки 15
   минути; тя има собствен overdueHtmlFor() и чете получателите от
   notification_matrix / notification_overrides.

   Двете реализации трябваше да отговарят еднакво на един и същи въпрос — а
   разминат ли се, никой не забелязва: ръчното и автоматичното просто започват
   да казват различни неща. Ръчното пускане минава през същата функция,
   runNotifyTopic('overdue_tasks') в push.js. */

/* ─── ИЗПРАТИ СЕДМИЧЕН ДАЙДЖЕСТ ────────────────────────── */
function sendWeeklyDigest(bulletin, tasks, onDone) {
  var wk = bulletin.week_number;
  var yr = bulletin.year;
  /* Задачите „Само за информация" отпадат на входа, не при рендера: дайджестът
     е списък с работа за седмицата, а notice не е работа. Филтърът е ТУК, а не
     в извикващия (bulletin.js), защото функцията се вика от две места — менюто
     „Имейл" и понеделнишкият банер. Виж taskIsNotice() в shared.js.
     Същото важи и за „В сила от" (starts_on, 27.09.2026): дайджестът отива до
     УПРАВИТЕЛЯ на обекта, а задача, която още не е в сила, той не вижда в
     портала. Извикващият подава bulTasks, който за admin/accounting съдържа и
     невлезлите в сила — затова гейтът е тук, на входа. */
  var digestToday = localDateISO(new Date());
  tasks = (Array.isArray(tasks) ? tasks : []).filter(function(t){ return !taskIsNotice(t) && taskInForce(t, digestToday); });

  /* Задача към „График ревизии": графикът е зареден ПРЕДИ писмата. */
  var ready = (typeof rsTsLoad === 'function' && tasks.some(function(t){ return t.linked_module === 'rev-schedule'; })) ? rsTsLoad() : null;
  if (ready) { ready.then(sendAll); return; }
  sendAll();
  function sendAll() {
  /* Вземи всички manager потребители */
  sbGet('users', 'role=eq.manager&active=eq.true&select=email,display_name,store_name').then(function(users) {
    if (!Array.isArray(users) || !users.length) {
      toast('Няма активни управители', '#dc2626'); return;
    }

    var sent = 0; var errors = 0;
    var pending = users.length;

    users.forEach(function(u) {
      if (!u.email) { pending--; return; }
      var storeTasks = tasks.filter(function(t) {
        return !t.target_stores || !t.target_stores.length ||
          t.target_stores.indexOf(u.store_name) >= 0;
      });
      var subject = 'Т-Бюлетин С' + wk + ' · ' + yr + ' — Задачи за седмицата';
      var html = buildWeeklyDigestHtml(u.store_name, storeTasks, wk, yr);
      sendEmail(u.email, subject, html).then(function(res) {
        if (res.ok) sent++; else errors++;
        pending--;
        if (pending <= 0) {
          /* Маркирай като изпратен */
          sbPatch('bulletins', 'id=eq.' + bulletin.id, {
            reminder_sent_at: new Date().toISOString()
          });
          toast('📧 Изпратени: ' + sent + ' имейла' + (errors ? ' | Грешки: ' + errors : ''));
          if (onDone) onDone();
        }
      }).catch(function() {
        errors++; pending--;
        if (pending <= 0) {
          toast('📧 Изпратени: ' + sent + ' | Грешки: ' + errors, errors ? '#d97706' : undefined);
          if (onDone) onDone();
        }
      });
    });
  });
  }
}

/* ─── ТЕСТ ИМЕЙЛ ─────────────────────────────────────────── */
function sendTestEmail(toEmail) {
  var html = emailWrap(
    '<h2 style="color:#0f172a;">✅ Тестов имейл от ТеМАХ Портал</h2>' +
    '<p style="color:#64748b;font-size:13px;">Имейл нотификациите работят правилно!</p>' +
    '<p style="font-size:13px;margin-top:12px;">Ще получавате:</p>' +
    '<ul style="font-size:13px;color:#374151;line-height:2;">' +
    '<li>📋 <b>Понеделник сутринта</b> — задачи за седмицата</li>' +
    '<li>⚠️ <b>Петък</b> — просрочени задачи (само ако има)</li>' +
    '</ul>' +
    '<div style="text-align:center;"><a href="https://tenchotenev13-afk.github.io/Tmax-store-portal/" class="btn">Отвори портала</a></div>',
    undefined, EMAIL_HDR_BULLETIN /* тестът на имейлите на Бюлетина (bulSendTest) */
  );
  sendEmail(toEmail, 'ТеМАХ Портал — Тест на имейл нотификации', html).then(function(res) {
    if (res.ok) {
      toast('✅ Тестов имейл изпратен на ' + toEmail);
    } else {
      var msg = (res.data && (res.data.message || res.data.error)) || JSON.stringify(res.data);
      toast('❌ ' + res.status + ': ' + msg, '#dc2626');
      console.error('Email error:', res);
    }
  });
}

/* ─── AUTO CHECK (при зареждане на бюлетин) ─────────────── */
function checkBulletinEmailTriggers(bulletin, tasks, completions) {
  /* Същият филтър като в sendWeeklyDigest: банерът предлага изпращане на
     дайджеста и не бива да изскача заради задачи, които няма да влязат в него.
     Включително невлезлите в сила: те не влизат в писмото, значи не бива и да
     го предлагат. */
  var trigToday = localDateISO(new Date());
  tasks = (Array.isArray(tasks) ? tasks : []).filter(function(t){ return !taskIsNotice(t) && taskInForce(t, trigToday); });
  if (!canEdit() || !bulletin) return;

  var now = new Date();
  var dow = now.getDay(); /* 0=Sun, 1=Mon, ..., 5=Fri */
  var todayStr = now.toISOString().slice(0, 10);

  /* Понеделник — покажи бутон ако не е изпратен днес */
  if (dow === 1 && bulletin.status === 'published') {
    var lastSent = bulletin.reminder_sent_at ? bulletin.reminder_sent_at.slice(0,10) : null;
    if (lastSent !== todayStr) {
      showEmailPrompt('monday', bulletin, tasks, completions);
    }
  }

  /* Петъчният клон отпадна на 27.08.2026 — две независими причини:

     1) Банерът се пазеше от повторение чрез bulletin.overdue_sent_at, а
        редът, който пишеше това поле, си отиде заедно със sendOverdueAlerts().
        Полето щеше да остане вечно старо, тоест банерът щеше да излиза ВСЕКИ
        петък, дори секунди след като е бил натиснат — контрол, който не
        помни, че е бил използван.
     2) Питаше за нещо, което вече е свършено: темата overdue_tasks в
        bulletin-notify тръгва сама всеки делник в 08:15.

     Колоната bulletins.overdue_sent_at остава в базата — вече никой JS не я
     чете и не я пише; какво става с нея е отделно решение. */
}

/* Единственият останал банер е понеделнишкият — седмичният дайджест до
   магазините още е ръчен и sendWeeklyDigest() записва reminder_sent_at,
   тоест повторението наистина се пази. Петъчният клон отпадна заедно с
   клиентските просрочени (виж бележката в checkBulletinEmailTriggers).
   Непознат type НЕ рисува нищо: преди тук стоеше `else`, което би направило
   всяко друго повикване петъчен банер. */
function showEmailPrompt(type, bulletin, tasks, completions) {
  if (type !== 'monday') return;

  var existing = document.getElementById('email-prompt-banner');
  if (existing) return; /* вече показан */

  var bul_body = document.getElementById('bul-body');
  if (!bul_body) return;

  var banner = document.createElement('div');
  banner.id = 'email-prompt-banner';
  banner.style.cssText = 'background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:12px 16px;margin-bottom:14px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;';

  banner.innerHTML = '<div style="font-size:13px;color:#92400e;">📧 <b>Понеделник</b> — Изпрати седмичен дайджест до всички магазини?</div>' +
    '<div style="display:flex;gap:8px;">' +
    '<button onclick="sendWeeklyDigest(curBul,bulTasks,function(){document.getElementById(\'email-prompt-banner\').remove();})" style="border:none;background:#f59e0b;color:#fff;border-radius:6px;padding:6px 14px;font-size:12px;font-weight:600;cursor:pointer;">📤 Изпрати</button>' +
    '<button onclick="document.getElementById(\'email-prompt-banner\').remove()" style="border:1px solid #e2e8f0;background:#fff;border-radius:6px;padding:6px 10px;font-size:12px;cursor:pointer;">Пропусни</button>' +
    '</div>';

  bul_body.insertBefore(banner, bul_body.firstChild);
}
