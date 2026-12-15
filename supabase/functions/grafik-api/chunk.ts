// supabase/functions/grafik-api/chunk.ts
// .in() на части (15.12.2026, сесия grafik-egn-chunk). PostgREST носи списъка в URL-а:
// 553 staff_id (~20 KB) → „error sending request“ и „Вътрешна грешка.“ в „📥 Импорт от Excel (ТРЗ)“.
// Всеки списък, който расте с броя хора / месеци, минава оттук — по IN_CHUNK стойности, една след друга
// (не наведнъж — да не товари базата), резултатите се сливат в реда на частите. Празен списък → без заявка.
export const IN_CHUNK = 100;

export async function inChunks<T>(vals: string[], fetch: (part: string[]) => Promise<T[]>, size = IN_CHUNK): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < vals.length; i += size) {
    const got = await fetch(vals.slice(i, i + size));
    for (const x of got || []) out.push(x);
  }
  return out;
}
