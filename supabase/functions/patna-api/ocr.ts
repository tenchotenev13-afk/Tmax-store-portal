// supabase/functions/patna-api/ocr.ts
// Разчитане на километража от снимка през Gemini (24.12.2026, patna-ikona-snimka).
// Снимката отива само към Gemini и не се записва никъде. Ползва се
// generateContent, не Interactions API: последният пази заявките по подразбиране.
//
// Ключът — само от тайната GEMINI_API_KEY, в хедър (не в адреса, за да не влезе
// в текста на мрежова грешка). В лога — само моделът, номерът на опита и статус
// или вид на грешката, никога отговорът на Gemini.
//
// Модел: gemini-3.8-flash (избран на 24.12.2026 по aistudio.google.com/docs/models:
// стабилен, приема снимки, без обявена дата за спиране). thinkingLevel „low“ е
// най-ниското, което приема; мисленето се брои в maxOutputTokens.
//
// Резервен: gemini-3.5-flash-lite (25.12.2026, пак по aistudio.google.com/docs/models:
// най-новият стабилен Flash-Lite, приема снимки и thinkingLevel „low“, без обявена
// дата за спиране). Вика се само когато основният е временно недостъпен.
export const OCR_MODEL = "gemini-3.8-flash";
export const OCR_BACKUP = "gemini-3.5-flash-lite";
export const ocrUrl = (model: string) => "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent";
const PROMPT = "This is a car odometer. Reply ONLY with the total km reading as digits.";
const TRANSIENT = [429, 500, 503, 504];
// total — за всички опити заедно; backup — толкова от него се пази за резервния
// модел; wait — преди повтора; retryMin — при по-малко оставащо време повторът се
// прескача и се отива на резервния (на 25.12.2026 един 503 дойде чак след ~12 сек).
export const TIMES = { total: 20_000, backup: 7_000, wait: 1_000, retryMin: 3_000 };

// Отговорът на модела → цяло число. Приема само едно число: „123456“,
// „123 456 km“, „123,456“, „123456.7“ (десетите се махат). Всичко друго → null.
export function parseKm(text: string): number | null {
  const s = text.trim().replace(/\s*(km|км)\.?$/i, "");
  const m = /^(\d{1,3}(?:[ \u00a0,.]\d{3})+|\d+)(?:[.,]\d)?$/.exec(s);
  if (!m) return null;
  const n = Number(m[1].replace(/\D/g, ""));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

// "busy" = временна грешка (429 / 500 / 503 / 504 или изтекло време) — струва си нов опит.
// null = отговор без число или окончателна грешка.
async function ask(model: string, attempt: number, ms: number, image: string, key: string): Promise<number | null | "busy"> {
  const tag = "patna-api ocr: " + model + ", опит " + attempt + ": ";
  try {
    const r = await fetch(ocrUrl(model), {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ parts: [{ inlineData: { mimeType: "image/jpeg", data: image } }, { text: PROMPT }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 2048, thinkingConfig: { thinkingLevel: "low" } },
      }),
      signal: AbortSignal.timeout(Math.max(0, ms)),
    });
    if (!r.ok) {
      await r.body?.cancel();
      console.error(tag + "Gemini HTTP " + r.status);
      return TRANSIENT.includes(r.status) ? "busy" : null;
    }
    const d = await r.json();
    const c = d?.candidates?.[0], parts = c?.content?.parts;
    // Отрязан отговор може да е половин число.
    if (c?.finishReason !== "STOP") { console.error(tag + "finishReason " + c?.finishReason); return null; }
    const km = Array.isArray(parts)
      ? parseKm(parts.filter((p) => !p?.thought && typeof p?.text === "string").map((p) => p.text).join(""))
      : null;
    console.log(tag + (km === null ? "отговор без число" : "разчетено"));
    return km;
  } catch (e) {
    const name = e instanceof Error ? e.name : "грешка";
    console.error(tag + name);
    return name === "TimeoutError" ? "busy" : null;
  }
}

// Най-много 3 заявки: основният модел, повтор след wait, резервният.
export async function readOdometer(image: string, key: string, t = TIMES): Promise<{ km: number; model: string } | "busy" | null> {
  const end = Date.now() + t.total, left = () => end - Date.now();
  let attempt = 1, model = OCR_MODEL;
  let km = await ask(model, attempt, left() - t.backup, image, key);
  if (km === "busy" && left() - t.backup - t.wait >= t.retryMin) {
    await new Promise((res) => setTimeout(res, t.wait));
    km = await ask(model, ++attempt, left() - t.backup, image, key);
  }
  if (km === "busy") {
    model = OCR_BACKUP;
    km = await ask(model, ++attempt, left(), image, key);
  }
  return typeof km === "number" ? { km, model } : km;
}
