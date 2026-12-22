// supabase/functions/resend-email/index.ts (реално име на файла в Supabase: send-email.ts)
//
// ВАЖНО: тази функция обработва И имейли, И push нотификации (OneSignal) чрез
// полето "type" в тялото на заявката ('email' по подразбиране, или 'push').
// PUSH ЧАСТТА Е НАПЪЛНО НЕПОКЪТНАТА — само имейл частта е пренаписана да
// изпраща през SMTP (mail.temax.bg), вместо през Resend API.
//
// FIX (23.08.2026): тялото на писмото вече НЕ минава през енкодера на
// denomailer. Кодира се тук, на ръка, в base64 и се подава през `mimeContent`,
// което библиотеката препредава дословно (config/mail/content.ts:18).
//
// Защо се наложи: поправката от 17.08.2026 беше без ефект. Опцията
// `content_encoding: 'base64'` НЕ СЪЩЕСТВУВА в denomailer@1.6.0 - нито един
// файл в библиотеката не я споменава, а resolveClientOptions()
// (config/client.ts:117) чете само познатите ключове и я изхвърля мълчаливо.
// `html` и `content` продължаваха да минават през quotedPrintableEncode(), с
// transferEncoding зашит на "quoted-printable" в config/mail/content.ts:31,39.
//
// Двата реални дефекта, репродуцирани върху истинския HTML на вечерния оборот
// (8588 символа / 9403 байта):
//
//  1. Липсва SMTP dot-stuffing (RFC 5321 §4.5.2). Енкодерът пренася на 74
//     символа; падне ли прекъсването точно преди точка, редът започва с '.'
//     и приемащият сървър я маха. Наблюдавано: "Оборот 19.08.2026 (сряда)"
//     -> "Оборот 1908.2026 (сряда)", отстъп 623 символа / 642 байта.
//  2. Цикълът за пренасяне отрязва 1-2 символа, когато границата падне вътре
//     в "=XX" escape, и ги връща през `offset` в началото на следващия ред -
//     но последното парче, `encodedData.slice(lines * 74)`, НЕ прилага offset
//     и тези 1-2 символа изчезват безвъзвратно. Наблюдавано: "ТеМАХ Портал"
//     -> "ТеМАХ Порта?b" в долния колонтитул, отстъп ~8555.
//
// 1.6.0 е последната публикувана версия; в main клона на библиотеката дефект 1
// е поправен, дефект 2 стои. Затова заобикаляме енкодера изцяло. base64 е
// имунизиран и срещу двете: азбуката му не съдържа точка, тоест никой ред не
// може да започне с '.', а пренасянето тук е на кратно на 4, така че никога не
// се цепи base64 група. Засяга ВСИЧКИ имейли от портала (не само репортите) -
// доставчик-имейли от Разлики също минават оттук.
//
// Изисква следните Supabase Edge Function Secrets (Project Settings → Edge Functions):
//   SMTP_HOST      - по подразбиране mail.temax.bg, ако не е зададен
//   SMTP_PORT      - по подразбиране 465
//   SMTP_USER      - пълният имейл адрес, от който се изпраща (от 19.10.2026 portal@temax.bg)
//   SMTP_PASSWORD  - РЕАЛНАТА парола на този имейл акаунт (НЕ паролата за портала!)
//   SMTP_FROM_NAME - показвано име (по избор), напр. "ТеМАХ - Разлики"
//
// ПОКАЗВАНО ИМЕ ОТ КЛИЕНТА (19.10.2026): незадължително поле body.from_name.
// Ползва го само писмото до доставчик от Разлики (sendDiffEmail), за да се
// вижда кой го праща: "Цветелина Тенева · ТеМАХ <portal@temax.bg>". Липсва ли
// или е празно след почистване - From е буквално същият като преди
// (SMTP_FROM_NAME + SMTP_USER). АДРЕСЪТ не се приема от клиента никога.

// ПРИКАЧЕНИ ФАЙЛОВЕ БЕЗ „CPU Time exceeded" (20.10.2026): denomailer е
// ЛОКАЛНО КОПИЕ на 1.6.0 (vendor/denomailer@1.6.0/, README вътре) с една
// промяна. Оригиналът пращаше всеки 75-знаков ред base64 като отделен запис
// през опашка със splice(0,1) - квадратично. Бланка Раднево 180508904 с
// 4,7 MB прикачени: 4 000 ms CPU при лимит 2 000, пет неуспешни опита на
// Цветелина. Сега частта се сглобява тук (attachmentMimePart) и отива с
// ЕДИН запис. Името на файла - RFC 2231 (filename*) + encoded word (name=);
// дотогава вървеше суров UTF-8 без кавички.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { SMTPClient } from "./vendor/denomailer@1.6.0/mod.ts";
import { callerAllowed, DENIED, identifyCaller } from "../_shared/caller.ts";

const OS_KEY = Deno.env.get("ONESIGNAL_REST_KEY") || "";
const OS_APP = 'a326639e-4ace-46f5-baa7-3f6259431d18';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, authorization, x-client-info, apikey',
};

/* Прост HTML->текст конвертор за plain-text версията на писмото. Библиотеката
   изрично препоръчва да не се разчита на нейната вградена 'auto' генерация
   ("в повечето случаи трябва сам да го зададеш") - вероятен източник на
   поврежда, довела до изчезване на From заглавието при тестовете. */
function htmlToPlainText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/tr>/gi, '\n')
    .replace(/<\/td>/gi, '  ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/* Транслитерира кирилица към латиница за темата на писмото.
   НЕ СЕ ВИКА от 23.08.2026 - темата вече минава през encodeSubject() по-долу
   и излиза на кирилица. Функцията остава нарочно: ако новият подход се спъне
   в някой пощенски сървър, връщането е смяна на един ред (subject: ...) и
   нищо друго. Не я трий. */
function transliterate(str: string): string {
  var map: Record<string, string> = {
    а:"a",б:"b",в:"v",г:"g",д:"d",е:"e",ж:"zh",з:"z",и:"i",й:"y",к:"k",л:"l",
    м:"m",н:"n",о:"o",п:"p",р:"r",с:"s",т:"t",у:"u",ф:"f",х:"h",ц:"ts",ч:"ch",
    ш:"sh",щ:"sht",ъ:"a",ь:"", ю:"yu",я:"ya",
    А:"A",Б:"B",В:"V",Г:"G",Д:"D",Е:"E",Ж:"Zh",З:"Z",И:"I",Й:"Y",К:"K",Л:"L",
    М:"M",Н:"N",О:"O",П:"P",Р:"R",С:"S",Т:"T",У:"U",Ф:"F",Х:"H",Ц:"Ts",Ч:"Ch",
    Ш:"Sh",Щ:"Sht",Ъ:"A",Ь:"", Ю:"Yu",Я:"Ya"
  };
  return str.split('').map(function(ch){ return map[ch] !== undefined ? map[ch] : ch; }).join('');
}

/* Кодира една част от тялото в base64 и я връща готова за `mimeContent`.
   Пренасяне на 76 символа: кратно на 4, тоест никога не се разцепва base64
   група, и в границата, която RFC 2045 допуска на ред. */
function base64Part(mimeType: string, text: string) {
  var bytes = new TextEncoder().encode(text);
  var bin = '';
  for (var i = 0; i < bytes.length; i++) { bin += String.fromCharCode(bytes[i]); }
  var b64 = btoa(bin);
  var lines: string[] = [];
  for (var j = 0; j < b64.length; j += 76) { lines.push(b64.slice(j, j + 76)); }
  return { mimeType: mimeType, content: lines.join('\r\n'), transferEncoding: 'base64' };
}

/* Кодира темата по RFC 2047 в base64 encoded words: =?UTF-8?B?<base64>?=
   Заменя transliterate(), тоест темите вече излизат на кирилица.

   ЗАЩО СОБСТВЕНА ФУНКЦИЯ, А НЕ ВГРАДЕНАТА
   denomailer прекарва всяка тема през quotedPrintableEncodeInline()
   (config/mail/mod.ts:94) - за нея НЯМА поле като mimeContent, което да я
   препредава дословно. Резултатът от вградената е негоден по ТРИ независими
   причини наведнъж (проверено върху "ТеМАХ — Оборот" и "ТеМАХ — Седмичен
   репорт"):
     1. литерален интервал ВЪТРЕ в encoded word - quotedPrintableEncode
        пропуска код 32 непокътнат, а по RFC 2047 интервалът ПРЕКРАТЯВА
        encoded word-а. Това само по себе си чупи дори кратка тема;
     2. меко пренасяне "=\r\n" вътре в encoded word - също забранено;
     3. дължина 92 и 141 символа при допустими 75.
   Тоест записаното по-рано "неотстраним бъг" е било вярно като наблюдение,
   но не и като диагноза - вградената функция просто ползва енкодера за ТЯЛО
   на място, където правилата са други.

   ЗАЩО РАБОТИ ЗАОБИКАЛЯНЕТО
   quotedPrintableEncodeInline() връща низа НЕПОКЪТНАТ, ако той е чист ASCII
   и не започва с "=?" (config/mail/encoding.ts:77). Готовият encoded word е
   чист ASCII, но започва точно с "=?" - затова слагаме един интервал отпред.
   Интервалът е folding whitespace и се отхвърля при разбора на заглавието.

   РАЗМЕРИ
   RFC 2047 дава таван 75 символа на encoded word, което само по себе си би
   позволило 45 байта на дума. Ползваме 39, защото стягащото ограничение е
   друго - дължината на ПЪРВИЯ ред. Отгоре му седят 11 символа, не 10:
   writeCmd("Subject: ", subject) слепва аргументите с интервал
   (client/basic/connection.ts:114), тоест "Subject: " (9) + слепващият
   интервал (1) + нашият водещ интервал (1). За ред <= 78 остават 67 за
   думата; 67 - 12 за обвивката = 55 за base64; най-голямото кратно на 4 под
   55 е 52, тоест 39 байта. Резултат: дума от 64, първи ред 75.
   (78 е препоръка на RFC 5322, твърдият таван е 998 - тоест дори да се
   сбъркат няколко символа, писмото не се чупи.)
   Режем на границите на КОДОВИ ТОЧКИ, не на байтове - точно това изяждаше
   символи в тялото. Думите се съединяват с CRLF + интервал (сгъване на
   заглавие по RFC 5322); при разбора whitespace между съседни encoded words
   се изхвърля, тоест темата се сглобява обратно дословно. */
/* Нарочно с цикъл, а не с регекс за ASCII диапазона.

   ВНИМАНИЕ ЗА ДЕПЛОЯ: файлът съзнателно НЕ съдържа нито един u-escape
   (обратна наклонена черта, буква u и четири шестнайсетични цифри).
   Деплойът на Edge Function минава през JSON, където такъв запис Е escape
   и се превръща в самия символ — тоест низът за нулевия символ става СУРОВ
   NUL байт в изходния файл. Функцията пак работи, но файлът се разминава с
   репото и става нечетим за редактори. Случи се четири пъти подред на
   23.08.2026, защото при деплой кирилицата също се праща с такива записи и
   нулевият символ е неразличим от тях. Затова: ако тук потрябва проверка за
   диапазон от кодове, пиши я с charCodeAt, не с регекс с escape-и.
   tests/email-subject-rfc2047.test.js заковава, че файлът няма сурови
   контролни байтове. */
function hasNonAscii(str: string): boolean {
  for (var i = 0; i < str.length; i++) {
    if (str.charCodeAt(i) > 127) { return true; }
  }
  return false;
}

function encodeSubject(subject: string): string {
  /* Чист ASCII минава без пипане - така темите на латиница (напр. тези на
     send-oborot-report) остават точно каквито са подадени. Изключение е тема,
     започваща с "=?", която иначе би била увита втори път. */
  if (!hasNonAscii(subject) && subject.indexOf('=?') !== 0) {
    return subject;
  }
  var enc = new TextEncoder();
  var chars = Array.from(subject); /* пази сурогатните двойки цели */
  var words: string[] = [];
  var buf: number[] = [];
  var flush = function () {
    if (!buf.length) { return; }
    var bin = '';
    for (var k = 0; k < buf.length; k++) { bin += String.fromCharCode(buf[k]); }
    words.push('=?UTF-8?B?' + btoa(bin) + '?=');
    buf = [];
  };
  for (var i = 0; i < chars.length; i++) {
    var b = enc.encode(chars[i]);
    if (buf.length + b.length > 39) { flush(); }
    for (var j = 0; j < b.length; j++) { buf.push(b[j]); }
  }
  flush();
  return ' ' + words.join('\r\n ');
}

/* Почиства показваното име, подадено от клиента (body.from_name).
   Маха контролните символи (вкл. CR/LF - иначе би било инжекция на заглавие),
   < > " и обратната наклонена черта; trim; най-много 64 знака (по кодови
   точки, не по UTF-16 единици). Празен резултат значи "няма име".
   С charCodeAt, не с регекс - виж бележката за u-escape над hasNonAscii(). */
function cleanFromName(raw: unknown): string {
  var s = (raw === undefined || raw === null) ? '' : String(raw);
  var out = '';
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c < 32 || c === 127 || (c >= 128 && c <= 159)) { continue; }
    if (c === 60 || c === 62 || c === 34 || c === 92) { continue; } /* < > " и обратна черта */
    out += s.charAt(i);
  }
  out = out.trim();
  var cps = Array.from(out);
  if (cps.length > 64) { out = cps.slice(0, 64).join('').trim(); }
  return out;
}

/* Сглобява полето `from` за client.send().

   Без име от клиента - низът е ТОЧНО същият като преди 19.10.2026, тоест
   всички останали писма (отчети, оборот, известия...) не се променят.

   С име - връща ОБЕКТ {mail, name}, не низ. Причината е в denomailer@1.6.0:
     - низ "Име <адрес>" минава през parseSingleEmail()
       (config/mail/email.ts), която прави name.trim() и после
       quotedPrintableEncodeInline(). Вградената дава Q-кодиране с ЛИТЕРАЛНИ
       интервали вътре в encoded word - същият дефект като при темата (виж
       encodeSubject), тоест "Цветелина Тенева · ТеМАХ" излиза счупено. А
       наше готово "=?UTF-8?B?...?=" губи водещия си интервал от trim() и
       бива увито втори път;
     - обект {mail, name} минава по другия клон на parseSingleEmail - БЕЗ
       trim. Готовите encoded words от encodeSubject() с водещия им интервал
       са чист ASCII и не започват с "=?", тоест минават дословно.
   Чисто ASCII име отива като quoted-string ("..."), защото @ , ; и подобни
   не са позволени в display-name без кавички; " и обратната черта вече са
   махнати от cleanFromName(). */
type FromObj = { mail: string; name: string };
function buildFrom(rawName: unknown, fallbackName: string, mail: string): string | FromObj {
  var name = cleanFromName(rawName);
  if (!name) { return fallbackName + ' <' + mail + '>'; }
  if (!hasNonAscii(name)) { return { mail: mail, name: '"' + name + '"' }; }
  return { mail: mail, name: encodeSubject(name) };
}

function guessContentType(filename: string): string {
  var ext = (filename.split(".").pop() || "").toLowerCase();
  var map: Record<string, string> = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif",
    webp: "image/webp", pdf: "application/pdf", txt: "text/plain",
  };
  return map[ext] || "application/octet-stream";
}

/* Чист base64, както го дава FileReader.readAsDataURL след запетаята:
   само A-Z a-z 0-9 + /, най-много два '=' накрая, дължина кратна на 4.
   Без интервали и нови редове - attachmentMimePart() реже сама. */
function isCleanBase64(s: unknown): boolean {
  return typeof s === 'string' && s.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(s);
}

/* Име на файл за заглавие: без контролни символи (вкл. CR/LF - иначе
   инжекция на заглавие), trim; празно -> "attachment". */
function cleanAttachmentName(raw: unknown): string {
  var s = (raw === undefined || raw === null) ? '' : String(raw);
  var out = '';
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c < 32 || c === 127 || (c >= 128 && c <= 159)) { continue; }
    out += s.charAt(i);
  }
  out = out.trim();
  return out || 'attachment';
}

/* RFC 2231 attr-char минава както е; всичко друго - %XX от UTF-8. */
function rfc2231Token(ch: string): string {
  var c = ch.charCodeAt(0);
  var plain = ch.length === 1 && ((c >= 48 && c <= 57) || (c >= 65 && c <= 90) ||
    (c >= 97 && c <= 122) || '!#$&+-.^_`|~'.indexOf(ch) >= 0);
  if (plain) { return ch; }
  var b = new TextEncoder().encode(ch);
  var t = '';
  for (var i = 0; i < b.length; i++) { t += '%' + (b[i] < 16 ? '0' : '') + b[i].toString(16).toUpperCase(); }
  return t;
}

/* Параметър filename* по RFC 2231 за Content-Disposition. Реже на кодови
   точки (никога в средата на %XX или на UTF-8 последователност) на парчета
   filename*0*=, filename*1*=..., така че никой ред да не е над 78 знака.
   Връща редовете без разделителя ';' - attachmentMimePart() го слага. */
function rfc2231Filename(name: string): string[] {
  var tokens = Array.from(name).map(rfc2231Token);
  var whole = "UTF-8''" + tokens.join('');
  if ((' filename*=' + whole).length <= 78) { return [' filename*=' + whole]; }
  var lines: string[] = [];
  var cur = "UTF-8''";
  for (var i = 0; i < tokens.length; i++) {
    var head = ' filename*' + lines.length + '*=';
    if ((head + cur + tokens[i] + ';').length > 78) {
      lines.push(head + cur);
      cur = '';
    }
    cur += tokens[i];
  }
  lines.push(' filename*' + lines.length + '*=' + cur);
  return lines;
}

/* Сглобява ЦЯЛАТА MIME част за прикачен файл - заглавия, празен ред и тяло
   на редове по 76 знака (кратно на 4: base64 група не се цепи; азбуката няма
   точка, тоест няма ред, започващ с '.'). Клиентският base64 НЕ се
   разкодира - режат се готовите знаци. Резултатът отива дословно във
   vendor/denomailer@1.6.0 (поле mimePart) с ЕДИН запис.

   Име: ASCII -> name="..." и filename="..." (обратната черта и кавичката
   екранирани); иначе -> name="<encoded words>" (encodeSubject, за по-старите
   пощи) и filename* по RFC 2231. */
function attachmentMimePart(rawName: unknown, contentType: string, b64: string): string {
  var name = cleanAttachmentName(rawName);
  var head: string[] = ['Content-Type: ' + contentType + ';'];
  if (!hasNonAscii(name)) {
    var q = '"' + name.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
    head.push(' name=' + q);
    head.push('Content-Disposition: attachment;');
    head.push(' filename=' + q);
  } else {
    head.push(' name="' + encodeSubject(name).trim() + '"');
    head.push('Content-Disposition: attachment;');
    var fl = rfc2231Filename(name);
    for (var k = 0; k < fl.length; k++) { head.push(fl[k] + (k < fl.length - 1 ? ';' : '')); }
  }
  head.push('Content-Transfer-Encoding: base64');
  var lines: string[] = [];
  for (var j = 0; j < b64.length; j += 76) { lines.push(b64.slice(j, j + 76)); }
  return head.join('\r\n') + '\r\n\r\n' + lines.join('\r\n');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: CORS });
  }
  try {
    const body = await req.json();
    const type = body.type || 'email';

    // Само друга едж функция (service ключ) или човек с пропуск от портала.
    if (!callerAllowed('resend-email', await identifyCaller(req, body))) {
      return Response.json(DENIED, { headers: CORS, status: 401 });
    }

    if (type === 'push') {
      // ── PUSH НОТИФИКАЦИИ (OneSignal) — НЕПРОМЕНЕНО ──
      const payload: Record<string, unknown> = {
        app_id: OS_APP,
        headings: { bg: body.title, en: body.title },
        contents: { bg: body.message, en: body.message },
        url: body.url || 'https://tenchotenev13-afk.github.io/Tmax-store-portal/',
      };
      if (body.filters) { payload.filters = body.filters; }
      else { payload.included_segments = ['All']; }

      const res = await fetch('https://api.onesignal.com/notifications', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Key ${OS_KEY}`
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      return Response.json({ ok: res.ok, data }, { headers: CORS, status: res.ok ? 200 : 400 });

    } else {
      // ── ИЗПРАЩАНЕ НА ИМЕЙЛ — вече през SMTP (mail.temax.bg), не Resend ──
      const to = body.to;
      const subject = (body.subject || '').toString();
      const html = (body.html || '').toString();
      const cc = body.cc;
      const replyTo = body.reply_to;
      const attachments = Array.isArray(body.attachments) ? body.attachments : [];

      if (!to || (Array.isArray(to) && !to.length) || !subject || !html) {
        return Response.json({ ok: false, data: { message: 'Липсват задължителни полета (to/subject/html).' } }, { headers: CORS, status: 400 });
      }

      const SMTP_HOST = Deno.env.get('SMTP_HOST') || 'mail.temax.bg';
      const SMTP_PORT = Number(Deno.env.get('SMTP_PORT') || '465');
      const SMTP_USER = Deno.env.get('SMTP_USER');
      const SMTP_PASSWORD = Deno.env.get('SMTP_PASSWORD');
      const SMTP_FROM_NAME = Deno.env.get('SMTP_FROM_NAME') || 'TeMAX';

      for (var ai = 0; ai < attachments.length; ai++) {
        var att = attachments[ai] || {};
        if (!isCleanBase64(att.content)) {
          return Response.json({ ok: false, data: { message: 'Прикаченият файл „' + cleanAttachmentName(att.filename) + '“ не е чист base64 (без префикс data:, интервали и нови редове).' } }, { headers: CORS, status: 400 });
        }
      }

      if (!SMTP_USER || !SMTP_PASSWORD) {
        return Response.json({ ok: false, data: { message: 'SMTP не е конфигуриран. Липсват SMTP_USER/SMTP_PASSWORD в Edge Function Secrets.' } }, { headers: CORS, status: 500 });
      }

      const client = new SMTPClient({
        /* Тук нарочно НЯМА content_encoding - denomailer не познава такава
           опция и я изхвърля. Кодирането на тялото е в base64Part(). */
        connection: {
          hostname: SMTP_HOST,
          port: SMTP_PORT,
          tls: true,
          auth: { username: SMTP_USER, password: SMTP_PASSWORD },
        },
      });

      try {
        await client.send({
          /* Низ или обект - виж buildFrom(). SendConfig.from е типизиран
             като string, но parseSingleEmail() приема и {mail, name}. */
          from: buildFrom(body.from_name, SMTP_FROM_NAME, SMTP_USER) as unknown as string,
          to: Array.isArray(to) ? to : [to],
          cc: cc ? (Array.isArray(cc) ? cc : [cc]) : undefined,
          replyTo: replyTo || undefined,
          subject: encodeSubject(subject),
          /* НЕ подаваме `content`/`html` - те минават през счупения
             quoted-printable енкодер. `mimeContent` се препредава дословно.
             Редът е важен: при multipart/alternative пощата показва
             ПОСЛЕДНАТА част, която може да рендира, тоест HTML-ът е втори. */
          mimeContent: [
            base64Part('text/plain; charset="utf-8"', htmlToPlainText(html)),
            base64Part('text/html; charset="utf-8"', html),
          ],
          /* mimePart - готовата част, пратена с един запис (виж
             attachmentMimePart и vendor/denomailer@1.6.0/README.md).
             filename/content остават, защото denomailer сканира content
             за граници; base64 няма '-', тоест не влияе. */
          attachments: attachments.map(function (a: { filename: string; content: string }) {
            var ct = guessContentType(a.filename || '');
            return {
              filename: cleanAttachmentName(a.filename),
              content: a.content,
              encoding: 'base64' as const,
              contentType: ct,
              mimePart: attachmentMimePart(a.filename, ct, a.content),
            };
          }),
        });
        await client.close();
        return Response.json({ ok: true, data: { message: 'Изпратено успешно.' } }, { headers: CORS, status: 200 });
      } catch (sendErr) {
        console.error('SMTP send error:', sendErr);
        try { await client.close(); } catch (_e2) { /* без значение */ }
        const em = sendErr as Error;
        return Response.json({ ok: false, data: { message: 'Грешка при изпращане: ' + (em?.message || String(em)) } }, { headers: CORS, status: 500 });
      }
    }
  } catch (e) {
    const err = e as Error;
    return Response.json({ ok: false, error: err.message }, { headers: CORS, status: 500 });
  }
});
