// ЕГН на служител (т.5, 09.12.2026) — проверка, маска, шифроване. Решение на Тенчо 07.12 / 09.12.
//
// В базата (grafik_staff_egn.enc) стои само base64(iv[12] || AES-256-GCM шифър || таг[16]); AAD = staff_id,
// тоест шифърът не може да се премести към друг човек. Ключът е тайната GRAFIK_EGN_KEY (base64 от 32
// байта) в Supabase — НЕ в базата и НЕ в репото. Няма ли го (или е повреден) → 503 egn_key_missing:
// нищо не се записва и нищо не се показва, вместо да се пише нешифровано.
//
// Чистото ЕГН излиза от функцията САМО в report_people (отчетът по хора за admin и ТРЗ). Навсякъде
// другаде — маска „••••••1234“. Одитът пише „ЕГН сменено“ и staff_id, никога стойността.
import { HttpError } from "./handler.ts";

// 10 цифри; дата от първите 6 (месец +20 → 1800-те, +40 → 2000-те); контролна цифра с тегла
// 2,4,8,5,10,9,7,3,6 → сума mod 11, а 10 → 0.
export function egnValid(v: unknown): boolean {
  if (typeof v !== "string" || !/^[0-9]{10}$/.test(v)) return false;
  const d = v.split("").map(Number);
  let y = d[0] * 10 + d[1], m = d[2] * 10 + d[3];
  const day = d[4] * 10 + d[5];
  if (m > 40) { m -= 40; y += 2000; } else if (m > 20) { m -= 20; y += 1800; } else y += 1900;
  const dt = new Date(Date.UTC(y, m - 1, day));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== day) return false;
  const W = [2, 4, 8, 5, 10, 9, 7, 3, 6];
  let s = 0;
  for (let i = 0; i < 9; i++) s += d[i] * W[i];
  return (s % 11) % 10 === d[9];
}
export function egnMask(v: string): string { return "••••••" + v.slice(-4); }
// Входът: махат се интервали, тирета и точки (Excel / копиране); водеща нула, загубена в Excel като
// число (9 цифри) — връща се. Всичко друго — както е, и egnValid решава.
export function egnClean(v: unknown): string {
  let s = typeof v === "number" && Number.isInteger(v) && v >= 0 ? String(v) : typeof v === "string" ? v : "";
  s = s.replace(/[\s.\-]/g, "");
  if (/^[0-9]{9}$/.test(s)) s = "0" + s;
  return s;
}

const enc = new TextEncoder(), dec = new TextDecoder();
let cached: { raw: string; key: CryptoKey } | null = null;
export async function egnKey(): Promise<CryptoKey> {
  const raw = Deno.env.get("GRAFIK_EGN_KEY") || "";
  if (cached && cached.raw === raw) return cached.key;
  let bytes: Uint8Array<ArrayBuffer> | null = null;
  try { bytes = Uint8Array.from(atob(raw.trim()), (c) => c.charCodeAt(0)); } catch (_) { bytes = null; }
  if (!raw || !bytes || bytes.length !== 32) throw new HttpError(503, "egn_key_missing", "ЕГН не е настроено (липсва ключът) — обади се на администратора.");
  const key = await crypto.subtle.importKey("raw", bytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  cached = { raw, key };
  return key;
}
function b64(a: Uint8Array): string { let s = ""; a.forEach((x) => { s += String.fromCharCode(x); }); return btoa(s); }
export async function egnEncrypt(egn: string, staffId: string): Promise<string> {
  const key = await egnKey(), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(staffId) }, key, enc.encode(egn)));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv, 0); out.set(ct, 12);
  return b64(out);
}
// null — шифърът не се отваря (друг ключ, преместен ред, повреда). Не хвърля: един лош ред не спира списъка.
export async function egnDecrypt(blob: string, staffId: string): Promise<string | null> {
  const key = await egnKey();
  try {
    const all = Uint8Array.from(atob(blob), (c) => c.charCodeAt(0));
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(0, 12), additionalData: enc.encode(staffId) }, key, all.slice(12));
    return dec.decode(pt);
  } catch (_) { return null; }
}
