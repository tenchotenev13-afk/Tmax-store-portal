// supabase/functions/patna-api/ocr.ts
// Разчитане на километража от снимка през Gemini (24.12.2026, patna-ikona-snimka).
// Снимката отива само към Gemini и не се записва никъде. Ползва се
// generateContent, не Interactions API: последният пази заявките по подразбиране.
//
// Ключът — само от тайната GEMINI_API_KEY, в хедър (не в адреса, за да не влезе
// в текста на мрежова грешка). В лога — само статус или вид на грешката, никога
// отговорът на Gemini.
//
// Модел: gemini-3.8-flash (избран на 24.12.2026 по aistudio.google.com/docs/models:
// стабилен, приема снимки, без обявена дата за спиране). thinkingLevel „low“ е
// най-ниското, което приема; мисленето се брои в maxOutputTokens.
export const OCR_MODEL = "gemini-3.8-flash";
export const OCR_URL = "https://generativelanguage.googleapis.com/v1beta/models/" + OCR_MODEL + ":generateContent";
const PROMPT = "This is a car odometer. Reply ONLY with the total km reading as digits.";
const TIMEOUT_MS = 30_000;

// Отговорът на модела → цяло число. Приема само едно число: „123456“,
// „123 456 km“, „123,456“, „123456.7“ (десетите се махат). Всичко друго → null.
export function parseKm(text: string): number | null {
  const s = text.trim().replace(/\s*(km|км)\.?$/i, "");
  const m = /^(\d{1,3}(?:[ \u00a0,.]\d{3})+|\d+)(?:[.,]\d)?$/.exec(s);
  if (!m) return null;
  const n = Number(m[1].replace(/\D/g, ""));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

// null = не е разчетено (отказ, прекъсване, невалидно число).
export async function readOdometer(image: string, key: string): Promise<number | null> {
  try {
    const r = await fetch(OCR_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ parts: [{ inlineData: { mimeType: "image/jpeg", data: image } }, { text: PROMPT }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 2048, thinkingConfig: { thinkingLevel: "low" } },
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!r.ok) {
      await r.body?.cancel();
      console.error("patna-api ocr: Gemini HTTP " + r.status);
      return null;
    }
    const d = await r.json();
    const c = d?.candidates?.[0], parts = c?.content?.parts;
    // Отрязан отговор може да е половин число.
    if (c?.finishReason !== "STOP") { console.error("patna-api ocr: finishReason " + c?.finishReason); return null; }
    if (!Array.isArray(parts)) return null;
    return parseKm(parts.filter((p) => !p?.thought && typeof p?.text === "string").map((p) => p.text).join(""));
  } catch (e) {
    console.error("patna-api ocr: " + (e instanceof Error ? e.name : "грешка"));
    return null;
  }
}
