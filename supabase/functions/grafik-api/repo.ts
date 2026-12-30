// supabase/functions/grafik-api/repo.ts
// Repo на grafik-api върху supabase-js със service ключа. Отделно от index.ts,
// за да се пуска и от repo.live-test.ts (без Deno.serve при импорт).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { hashSync, genSaltSync, compareSync } from "https://deno.land/x/bcrypt@v0.4.1/mod.ts";
import { HttpError, HOURS_RE, parseHoursCodes, type AccessRow, type AdminTable, type BonusRow, type ChangeRow, type DailyRow, type DocRow, type FixRow, type MarkRow, type NotifyExtra, type PinState, type Position, type PositionStore, type RegimeRow, type Repo, type RowRec, type SDocRow, type SalaryRow, type Sector, type SectorStore, type SetupRaw, type Staff, type Vtr } from "./handler.ts";
import { inChunks } from "./chunk.ts";

// Само безопасни колони — никога password_hash / history_pin_hash.
const USER_COLS = "id,email,display_name,store_name,role,is_regional,assigned_stores,active";
// can_reset_pin — миграция grafik_zashtita (27.11.2026); прилага се ПРЕДИ деплоя.
const ACCESS_COLS = "id,list,email,note,can_reset_pin,as_manager,skip_stores,created_at,created_by";
// grafik_pin без хеша (той — само в pinReserve, през функцията grafik_pin_reserve).
const SALARY_COLS = "id,staff_id,amount,valid_from,min_wage,status,set_by,set_at,note";   // grafik_staff_salary (27.12.2026)
const BONUS_COLS = "id,staff_id,month,amount,reason,status,proposed_by,proposed_at,decided_by,decided_at,decide_note";   // grafik_staff_bonus (27.12.2026)
const PIN_COLS = "fails,locked_until,blocked,set_at,last_ok_at";
const MONTH_COLS ="id,store_name,month,status,submitted_at,submitted_by,submitted_by_name,snapshot,updated_at,approved_at,approved_by,approved_by_name,return_comment,returned_at,returned_by_name,regional_approved_at,regional_approved_by,regional_approved_by_name,correction_state,correction";   // correction* — миграция grafik_korekcia (29.12.2026); approved_* / return* — етап Б (миграция grafik_approve); regional_approved_* — две одобрения (16.12.2026)
// За month_stamp (23.12.2026) — без snapshot: пита се на всеки 60 сек.
const STATE_COLS = "id,store_name,status,submitted_at,submitted_by_name,regional_approved_at,regional_approved_by_name,approved_at,approved_by_name,returned_at,returned_by_name,updated_at,correction_state,corr_opened_by:correction->>opened_by_name";
const EXTRA_COLS = "id,email,store_name,created_at,created_by";   // grafik_notify_extra (23.12.2026)
const REGIME_COLS = "store_name,month,regime,basis,set_by,set_by_name,set_at";   // grafik_store_regime (22.12.2026)

// Документи към отсъствия (25.12.2026, миграция grafik_dokumenti) — частен bucket, без storage политики.
const DOC_BUCKET = "grafik-docs";
const DOC_COLS = "id,store_name,month,staff_id,date_from,date_to,doc_type,file_path,file_name,file_size,mime,uploaded_by,uploaded_at,apply_state,applied_days,reviewed_by,reviewed_at,reject_reason,mismatch_note,processed_by,processed_at";   // от apply_state — етап 2 (миграция grafik_dokumenti_2); processed_* — етап 3 (grafik_dokumenti_3)

// Документи на персонала (30.12.2026, миграция grafik_staff_documents) — файловете са в същия bucket.
const SDOC_COLS = "id,store_name,staff_id,doc_type,doc_date,note,file_path,file_name,file_size,mime,uploaded_by,uploaded_by_email,uploaded_at,processed_by,processed_at";
const SDOC_PAGE = 1000;   // „Изчисти“ трие файл без ред — отрязан списък би обявил записан файл за такъв

const FIX_PAGE = 1000;   // редове на страница в listFixes

// deno-lint-ignore no-explicit-any
type R = { data: any; error: { message: string; code?: string } | null };
// Нарушено ограничение (CHECK, FK, unique, NOT NULL) → 400 с текста от базата;
// всичко друго → 500 без подробности към клиента.
function ok<T = unknown>(r: R): T {
  if (r.error) {
    if (r.error.code && /^23/.test(r.error.code)) throw new HttpError(400, "db_constraint", r.error.message);
    throw new Error(r.error.message);
  }
  return r.data as T;
}

// Т.7 (03.12.2026): grafik_sector_store идва с миграцията grafik_sectors_common. Функцията се деплойва ПРЕДИ
// нея — до тогава таблицата я няма (PostgREST: PGRST205; Postgres: 42P01) и изключенията са празни.
function okOrMissing<T>(r: R, empty: T): T {
  if (r.error && (r.error.code === "PGRST205" || r.error.code === "42P01")) return empty;
  return ok<T>(r);
}

// client — само за repo.chunk.test.ts (фалшив клиент, броене на заявките); index.ts вика makeRepo() без него.
// deno-lint-ignore no-explicit-any
export function makeRepo(client?: any): Repo {
  const db = client || createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  return {
    async getUser(id) {
      return ok(await db.from("users").select(USER_COLS).eq("id", id).maybeSingle());
    },
    async changeStats(ids) {
      if (!ids.length) return {};
      const rows = await inChunks(ids, async (p) => ok<{ month_id: string; trz_done: boolean; actual: string }[]>(await db.from("grafik_changes").select("month_id,trz_done,actual").in("month_id", p)));
      const out: Record<string, { n: number; open: number }> = {};
      // 22.12.2026: реалните часове (число) — само в работния; в ТРЗ няма какво да се отразява → не са „неотразени“.
      rows.forEach((r) => { const o = out[r.month_id] || (out[r.month_id] = { n: 0, open: 0 }); o.n++; if (!r.trz_done && !HOURS_RE.test(r.actual || "")) o.open++; });
      return out;
    },
    async listChanges(monthId) {
      return ok<ChangeRow[]>(await db.from("grafik_changes").select("*").eq("month_id", monthId).order("day").order("created_at"));
    },
    async insertChange(fields) {
      return ok<ChangeRow>(await db.from("grafik_changes").insert(fields).select("*").single());
    },
    async updateChange(id, fields) {
      return ok<ChangeRow | null>(await db.from("grafik_changes").update(fields).eq("id", id).select("*").maybeSingle());
    },
    async deleteChange(id) {
      const rows = ok<unknown[]>(await db.from("grafik_changes").delete().eq("id", id).select("id"));
      return rows.length > 0;
    },
    // Поправки на ТРЗ в официалния (18.12.2026, миграция grafik_official_fixes). Без таблицата — [] (деплой преди миграцията).
    async listFixes(monthIds) {
      if (!monthIds.length) return [];
      // На страници (24.12.2026): масовите поправки могат да минат 1000 реда — PostgREST реже там без грешка.
      return await inChunks(monthIds, async (p) => {
        const out: FixRow[] = [];
        for (let from = 0; ; from += FIX_PAGE) {
          const got = okOrMissing<FixRow[]>(await db.from("grafik_official_fixes").select("*").in("month_id", p).order("day").order("id").range(from, from + FIX_PAGE - 1), []);
          for (const x of got) out.push(x);
          if (got.length < FIX_PAGE) return out;
        }
      });
    },
    async insertFix(fields) {
      return ok<FixRow>(await db.from("grafik_official_fixes").insert(fields).select("*").single());
    },
    async updateFix(id, fields) {
      return ok<FixRow | null>(await db.from("grafik_official_fixes").update(fields).eq("id", id).select("*").maybeSingle());
    },
    async deleteFix(id) {
      const rows = ok<unknown[]>(await db.from("grafik_official_fixes").delete().eq("id", id).select("id"));
      return rows.length > 0;
    },
    async upsertFixes(rows) {
      if (!rows.length) return [];
      return ok<FixRow[]>(await db.from("grafik_official_fixes").upsert(rows, { onConflict: "month_id,staff_id,day" }).select("*"));
    },
    async deleteFixes(ids) {
      if (!ids.length) return 0;
      const rows = await inChunks(ids, async (p) => ok<{ id: string }[]>(await db.from("grafik_official_fixes").delete().in("id", p).select("id")));
      return rows.length;
    },
    // ── Пакет 2А: „✅ Днес“ (миграция grafik_daily). Записът — само през функцията (една транзакция).
    async getDaily(store, day) {
      return ok<DailyRow | null>(await db.from("grafik_daily").select("*").eq("store_name", store).eq("day", day).maybeSingle());
    },
    async listMarks(dailyId) {
      return ok<MarkRow[]>(await db.from("grafik_daily_marks").select("staff_id,planned_letter,state,actual,trip_store,note,change_id,marked_by,marked_at").eq("daily_id", dailyId));
    },
    async listUnknownMarks(store, from, to) {
      const days = ok<{ id: string; day: string }[]>(await db.from("grafik_daily").select("id,day").eq("store_name", store).gte("day", from).lte("day", to));
      if (!days.length) return [];
      const dayOf: Record<string, string> = {}; days.forEach((d) => { dayOf[d.id] = d.day; });
      const marks = ok<{ daily_id: string; staff_id: string }[]>(await db.from("grafik_daily_marks").select("daily_id,staff_id").eq("state", "unknown").in("daily_id", days.map((d) => d.id)));
      return marks.map((x) => ({ day: dayOf[x.daily_id], staff_id: x.staff_id }));
    },
    async dailySave(p) {
      const r = await db.rpc("grafik_daily_save", { p });
      // Месецът е върнат / одобрен междувременно (функцията проверява под заключване) → 409, не 500.
      if (r.error && /месецът не е подаден/.test(r.error.message)) throw new HttpError(409, "not_submitted", "Графикът вече не е подаден — презареди.");
      return ok<string>(r);
    },
    // 17.12.2026: период на отсъствие — изтриване + вмъкване в ЕДНА транзакция (grafik_changes_period_save).
    async periodSave(p) {
      const r = await db.rpc("grafik_changes_period_save", { p });
      if (r.error && /не е подаден/.test(r.error.message)) throw new HttpError(409, "not_submitted", "Графикът вече не е подаден — презареди.");
      if (r.error && /междувременно/.test(r.error.message)) throw new HttpError(409, "stale", "Промените са сменени междувременно — презареди и опитай пак.");
      return ok<number>(r);
    },
    async listAccess() {
      return ok<AccessRow[]>(await db.from("grafik_access").select(ACCESS_COLS).order("list").order("email"));
    },
    async insertAccess(fields) {
      return ok<AccessRow>(await db.from("grafik_access").insert(fields).select(ACCESS_COLS).single());
    },
    async updateAccess(id, fields) {
      return ok<AccessRow | null>(await db.from("grafik_access").update(fields).eq("id", id).select(ACCESS_COLS).maybeSingle());
    },
    async deleteAccess(id) {
      const rows = ok<unknown[]>(await db.from("grafik_access").delete().eq("id", id).select("id"));
      return rows.length > 0;
    },
    // Допълнителни получатели (23.12.2026, миграция grafik_notify_extra). Без таблицата — [].
    async listNotifyExtra() {
      return okOrMissing<NotifyExtra[]>(await db.from("grafik_notify_extra").select(EXTRA_COLS).order("email").order("store_name"), []);
    },
    async insertNotifyExtra(rows) {
      return ok<NotifyExtra[]>(await db.from("grafik_notify_extra").upsert(rows, { onConflict: "email,store_name", ignoreDuplicates: true }).select(EXTRA_COLS));
    },
    async deleteNotifyExtra(ids) {
      return ok<NotifyExtra[]>(await db.from("grafik_notify_extra").delete().in("id", ids).select(EXTRA_COLS));
    },
    async vtrList() {
      return ok<Vtr[]>(await db.from("grafik_vtr").select("id,name").order("name"));
    },
    async storeNames() {
      const rows = ok<{ name: string; active: boolean | null }[]>(await db.from("stores").select("name,active").order("name"));
      return rows.filter((r) => r.active !== false).map((r) => r.name);
    },
    async getMonth(store, month) {
      return ok(await db.from("grafik_months").select(MONTH_COLS).eq("store_name", store).eq("month", month).maybeSingle());
    },
    async ensureMonth(store, month) {
      ok(await db.from("grafik_months").upsert({ store_name: store, month }, { onConflict: "store_name,month", ignoreDuplicates: true }));
      return ok(await db.from("grafik_months").select(MONTH_COLS).eq("store_name", store).eq("month", month).single());
    },
    async updateMonth(id, fields, expectStatus, expectCorr) {
      const q = db.from("grafik_months").update(fields).eq("id", id).eq("status", expectStatus);
      const rows = ok<unknown[]>(await (expectCorr ? q.eq("correction_state", expectCorr) : q.is("correction_state", null)).select("id"));
      return rows.length > 0;
    },
    async correctionFinish(p) {
      return ok<boolean>(await db.rpc("grafik_correction_finish", { p })) === true;
    },
    async listMonths(month, stores) {
      // snapshot — за „извън нормата“ на подадените в обзора. Черновата е с null, освен върнатата с
      // пазено подаване (reopened / letters / staff — само за ТРЗ, handler.ts reopenedOf).
      let q = db.from("grafik_months").select(MONTH_COLS).eq("month", month);
      if (stores) q = q.in("store_name", stores.length ? stores : ["—"]);
      return ok(await q);
    },
    async rowStats(ids) {
      if (!ids.length) return {};
      const rows = await inChunks(ids, async (p) => ok<{ month_id: string; updated_at: string | null; updated_by: string | null }[]>(
        await db.from("grafik_rows").select("month_id,updated_at,updated_by").in("month_id", p)));
      const out: Record<string, { rows: number; last_at: string | null; last_by: string | null }> = {};
      rows.forEach((r) => {
        const o = out[r.month_id] || (out[r.month_id] = { rows: 0, last_at: null, last_by: null });
        o.rows++;
        if (r.updated_at && (!o.last_at || r.updated_at > o.last_at)) { o.last_at = r.updated_at; o.last_by = r.updated_by; }
      });
      return out;
    },
    async userNames(emails) {
      if (!emails.length) return {};
      const rows = await inChunks(emails, async (p) => ok<{ email: string; display_name: string | null }[]>(await db.from("users").select("email,display_name").in("email", p)));
      const out: Record<string, string> = {};
      rows.forEach((r) => { if (r.display_name) out[r.email.toLowerCase()] = r.display_name; });
      return out;
    },
    async listRows(monthId) {
      return ok<RowRec[]>(await db.from("grafik_rows").select("id,month_id,staff_id,letters,locked,sort_order,updated_at,updated_by").eq("month_id", monthId));
    },
    async rowVersions(monthId) {
      return ok(await db.from("grafik_rows").select("staff_id,updated_at,updated_by").eq("month_id", monthId));
    },
    async monthStates(month, stores) {
      return ok(await db.from("grafik_months").select(STATE_COLS).eq("month", month).in("store_name", stores.length ? stores : ["—"]));
    },
    async upsertRows(rows) {
      ok(await db.from("grafik_rows").upsert(rows, { onConflict: "month_id,staff_id" }));
    },
    async listStaff(store) {
      return ok<Staff[]>(await db.from("grafik_staff").select("*").eq("store_name", store).order("sort_order").order("short_name"));
    },
    async listOfficialGuests(store) {
      const r = await db.from("grafik_staff").select("*").eq("official_store", store);
      if (r.error && r.error.code === "42703") return null;          // колоната я няма — преди миграцията
      return ok<Staff[]>(r);
    },
    async filedMonths(stores, month) {
      return ok<{ id: string; store_name: string; status: string; submitted_by_name: string | null; rows: unknown }[]>(await db.from("grafik_months")
        .select("id,store_name,status,submitted_by_name,rows:snapshot->rows").eq("month", month).in("store_name", stores).in("status", ["submitted", "approved_regional", "approved"]));
    },
    async staffDates(stores) {
      let q = db.from("grafik_staff").select("id,store_name,hired_on,left_on,maternity_from,maternity_to,not_in_store_hours");
      if (stores) q = q.in("store_name", stores.length ? stores : ["—"]);
      return ok<{ id: string; store_name: string; hired_on: string | null; left_on: string | null }[]>(await q);
    },
    async monthLetters(ids) {
      if (!ids.length) return [];
      return await inChunks(ids, async (p) => ok(await db.from("grafik_rows").select("month_id,staff_id,letters").in("month_id", p)));
    },
    async monthChanges(ids) {
      if (!ids.length) return [];
      return await inChunks(ids, async (p) => ok(await db.from("grafik_changes").select("month_id,staff_id,day,actual").in("month_id", p)));
    },
    // Пакет 1, т.7 — активните потребители на обекта (само имейл и име) и писмото през resend-email.
    async storeUsers(store) {
      return ok(await db.from("users").select("email,display_name,active,role").eq("store_name", store));
    },
    async regionalUsers(store) {
      return ok(await db.from("users").select("email,display_name,active").eq("is_regional", true).contains("assigned_stores", [store]));
    },
    async sendMail(to, subject, html) {
      try {
        const res = await fetch(Deno.env.get("SUPABASE_URL") + "/functions/v1/resend-email", {
          method: "POST",
          // resend-email е с verify_jwt: true — без този заглавен ред връща 401 (както в bulletin-notify).
          headers: { "Content-Type": "application/json", "Authorization": "Bearer " + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") },
          body: JSON.stringify({ type: "email", to, subject, html }),
        });
        if (!res.ok) console.error("resend-email HTTP " + res.status + ": " + (await res.text().catch(() => "")));
        return res.ok;
      } catch (e) { console.error("resend-email: " + ((e as Error).message || String(e))); return false; }
    },
    // 18.12.2026 — известие в портала при подаване / одобрение от регионалния (както revaluation-action).
    async sendPush(names, title, message) {
      const filters: unknown[] = [];
      names.forEach((n, i) => {
        if (i > 0) filters.push({ operator: "OR" });
        filters.push({ field: "tag", key: "display_name", relation: "=", value: n });
      });
      try {
        const res = await fetch(Deno.env.get("SUPABASE_URL") + "/functions/v1/resend-email", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": "Bearer " + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") },
          body: JSON.stringify({ type: "push", title, message, filters }),
        });
        if (!res.ok) console.error("push HTTP " + res.status + ": " + (await res.text().catch(() => "")));
        return res.ok;
      } catch (e) { console.error("push: " + ((e as Error).message || String(e))); return false; }
    },
    async usersByEmails(emails) {
      if (!emails.length) return [];
      return await inChunks(emails, async (p) => ok(await db.from("users").select("email,display_name,active,assigned_stores").in("email", p)));
    },
    async getStaff(ids) {
      if (!ids.length) return [];
      return await inChunks(ids, async (p) => ok<Staff[]>(await db.from("grafik_staff").select("*").in("id", p)));
    },
    async insertStaff(fields) {
      return ok<Staff>(await db.from("grafik_staff").insert(fields).select("*").single());
    },
    async updateStaff(id, fields) {
      return ok<Staff | null>(await db.from("grafik_staff").update(fields).eq("id", id).select("*").maybeSingle());
    },
    async setupRaw(store) {
      const [sc, co, te, cd, se, lm, ex, secs, dcs, csecs, sst, pos, pst, hcs, reg] = await Promise.all([
        db.from("grafik_store_company").select("*").eq("store_name", store),
        db.from("companies").select("id,name,eik,mol,addr"),
        db.from("grafik_company_terms").select("*"),
        db.from("grafik_vtr_codes").select("*"),
        db.from("grafik_vtr_seasons").select("*"),
        db.from("grafik_letter_map").select("*"),
        db.from("grafik_extra_days").select("day,store_name,note"),
        db.from("grafik_sectors").select("id,store_name,name,sort_order,active,track_coverage").eq("store_name", store),
        db.from("app_settings").select("value").eq("key", "grafik_day_codes").maybeSingle(),
        // Т.7: общите сектори (store_name NULL) — отделна заявка, не .or(), заради имената с интервал
        db.from("grafik_sectors").select("id,store_name,name,sort_order,active,track_coverage").is("store_name", null),
        db.from("grafik_sector_store").select("sector_id,store_name,hidden,track_coverage").eq("store_name", store),
        // Длъжности (03.12.2026): без таблиците (преди миграцията grafik_positions) — null / [].
        db.from("grafik_positions").select("id,name,sort_order,daily_group_id,active"),
        db.from("grafik_position_store").select("position_id,store_name,hidden").eq("store_name", store),
        db.from("app_settings").select("value").eq("key", "grafik_hours_codes").maybeSingle(),
        // Режим по заповед (22.12.2026): без таблицата (преди миграцията grafik_store_regime) — [] → подразбирането.
        db.from("grafik_store_regime").select(REGIME_COLS).eq("store_name", store),
      ]);
      // Празничните смени (01.12.2026): JSON [{day, code}]; липсва / повреден → без тях (буквите — по сезона).
      let dayCodes: { day: string; code: string }[] = [];
      try {
        const v = ok<{ value: string } | null>(dcs);
        const arr = v ? JSON.parse(v.value) : [];
        if (Array.isArray(arr)) dayCodes = arr.filter((x) => x && typeof x.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x.day) && typeof x.code === "string" && x.code)
          .map((x) => ({ day: x.day, code: x.code }));
      } catch (e) { console.error("grafik_day_codes: " + ((e as Error).message || String(e))); }
      // Число → код (10.12.2026): JSON [{hours, code, days?}] по реда; липсва / повреден → без него (числото спира „Подай“).
      let hoursCodes: { hours: number; code: string; days: string[] | null }[] = [];
      try {
        const v = ok<{ value: string } | null>(hcs);
        hoursCodes = parseHoursCodes(v ? JSON.parse(v.value) : []);
      } catch (e) { console.error("grafik_hours_codes: " + ((e as Error).message || String(e))); }
      return {
        storeCompany: ok(sc), companies: ok(co), terms: ok(te), codes: ok(cd),
        seasons: ok(se),
        // Т.4: общите редове (store_name NULL) + тези на магазина; чуждите магазини — не.
        letterMap: ok<SetupRaw["letterMap"]>(lm).filter((l) => !l.store_name || l.store_name === store),
        // всички обекти (NULL) + този; филтърът е тук, не в .or(), заради имената с интервал
        extraDays: ok<{ day: string; store_name: string | null; note: string | null }[]>(ex).filter((e) => !e.store_name || e.store_name === store),
        sectors: ok<Sector[]>(csecs).concat(ok<Sector[]>(secs)),
        sectorStore: okOrMissing<SectorStore[]>(sst, []),
        positions: okOrMissing<Position[] | null>(pos, null),
        positionStore: okOrMissing<PositionStore[]>(pst, []),
        dayCodes,
        hoursCodes,
        regimes: okOrMissing<RegimeRow[]>(reg, []),
      };
    },
    // Режим по заповед (22.12.2026, grafik_store_regime).
    async listRegimes(from, to) {
      return okOrMissing<RegimeRow[]>(await db.from("grafik_store_regime").select(REGIME_COLS).gte("month", from).lte("month", to), []);
    },
    async upsertRegimes(rows) {
      return ok<RegimeRow[]>(await db.from("grafik_store_regime").upsert(rows, { onConflict: "store_name,month" }).select(REGIME_COLS));
    },
    async deleteRegimes(stores, month) {
      if (!stores.length) return [];
      return ok<RegimeRow[]>(await db.from("grafik_store_regime").delete().in("store_name", stores).eq("month", month).select(REGIME_COLS));
    },
    async listSeasons() {
      return ok<SetupRaw["seasons"]>(await db.from("grafik_vtr_seasons").select("*"));
    },
    async getSector(id) {
      return ok<Sector | null>(await db.from("grafik_sectors").select("id,store_name,name,sort_order,active,track_coverage").eq("id", id).maybeSingle());
    },
    async insertSector(fields) {
      return ok<Sector>(await db.from("grafik_sectors").insert(fields).select("id,store_name,name,sort_order,active,track_coverage").single());
    },
    async updateSector(id, fields) {
      return ok<Sector | null>(await db.from("grafik_sectors").update(fields).eq("id", id).select("id,store_name,name,sort_order,active,track_coverage").maybeSingle());
    },
    async listCommonSectors() {
      return ok<Sector[]>(await db.from("grafik_sectors").select("id,store_name,name,sort_order,active,track_coverage").is("store_name", null));
    },
    async listOwnSectors() {
      return ok<Sector[]>(await db.from("grafik_sectors").select("id,store_name,name,sort_order,active,track_coverage").not("store_name", "is", null).eq("active", true));
    },
    async listSectorStore(store) {
      let q = db.from("grafik_sector_store").select("sector_id,store_name,hidden,track_coverage");
      if (store !== undefined) q = q.eq("store_name", store);
      return okOrMissing<SectorStore[]>(await q, []);
    },
    async upsertSectorStore(fields) {
      return ok<SectorStore>(await db.from("grafik_sector_store").upsert(fields, { onConflict: "sector_id,store_name" })
        .select("sector_id,store_name,hidden,track_coverage").single());
    },
    async sectorStaffCounts(today) {
      // ~300 реда за цялата верига — броим тук, не с group by през PostgREST.
      const rows = ok<{ sector_id: string; store_name: string; left_on: string | null }[]>(
        await db.from("grafik_staff").select("sector_id,store_name,left_on").not("sector_id", "is", null));
      const out: Record<string, Record<string, number>> = {};
      rows.forEach((x) => {
        if (x.left_on && x.left_on < today) return;
        const m = out[x.sector_id] || (out[x.sector_id] = {});
        m[x.store_name] = (m[x.store_name] || 0) + 1;
      });
      return out;
    },
    async listPositions() {
      const r = await db.from("grafik_positions").select("id,name,sort_order,daily_group_id,active");
      return okOrMissing<Position[] | null>(r, null);
    },
    async insertPosition(fields) {
      return ok<Position>(await db.from("grafik_positions").insert(fields).select("id,name,sort_order,daily_group_id,active").single());
    },
    async updatePosition(id, fields) {
      return ok<Position | null>(await db.from("grafik_positions").update(fields).eq("id", id).select("id,name,sort_order,daily_group_id,active").maybeSingle());
    },
    async listPositionStore(store) {
      let q = db.from("grafik_position_store").select("position_id,store_name,hidden");
      if (store !== undefined) q = q.eq("store_name", store);
      return okOrMissing<PositionStore[]>(await q, []);
    },
    async upsertPositionStore(fields) {
      return ok<PositionStore>(await db.from("grafik_position_store").upsert(fields, { onConflict: "position_id,store_name" })
        .select("position_id,store_name,hidden").single());
    },
    async positionStaffCounts(today) {
      const rows = ok<{ position: string; store_name: string; left_on: string | null }[]>(
        await db.from("grafik_staff").select("position,store_name,left_on").not("position", "is", null));
      const out: Record<string, Record<string, number>> = {};
      rows.forEach((x) => {
        if (x.left_on && x.left_on < today) return;
        const m = out[x.position] || (out[x.position] = {});
        m[x.store_name] = (m[x.store_name] || 0) + 1;
      });
      return out;
    },
    async letterSet(store) {
      const rows = ok<{ letter: string; store_name: string | null }[]>(await db.from("grafik_letter_map").select("letter,store_name"));
      return Array.from(new Set(rows.filter((r) => !r.store_name || r.store_name === store).map((r) => r.letter)));
    },
    async adminList(table: AdminTable) {
      return ok(await db.from(table).select("*"));
    },
    async adminInsert(table, fields) {
      return ok(await db.from(table).insert(fields).select("*").single());
    },
    async adminUpdate(table, id, fields) {
      return ok(await db.from(table).update(fields).eq("id", id).select("*").maybeSingle());
    },
    async adminDelete(table, id) {
      const rows = ok<unknown[]>(await db.from(table).delete().eq("id", id).select("id"));
      return rows.length > 0;
    },
    async setStoreCompanyRef(store, companyId) {
      ok(await db.from("stores").update({ company_id: companyId }).eq("name", store));
    },
    async audit(e) {
      await db.from("audit_log").insert({ ...e, success: true });
    },
    // ── Т.5 (09.12.2026): grafik_staff_egn — само шифърът (egn.ts); без права за anon / mirror_reader.
    async egnGet(ids) {
      if (!ids.length) return [];
      // На части (15.12.2026): импортът от ТРЗ праща всички хора (553) — един GET беше ~20 KB URL и не тръгваше.
      return await inChunks(ids, async (p) => ok<{ staff_id: string; enc: string }[]>(await db.from("grafik_staff_egn").select("staff_id,enc").in("staff_id", p)));
    },
    async egnPut(staffId, enc, by) {
      ok(await db.from("grafik_staff_egn").upsert({ staff_id: staffId, enc, key_ver: 1, updated_at: new Date().toISOString(), updated_by: by }, { onConflict: "staff_id" }));
    },
    async egnDel(staffId) {
      ok(await db.from("grafik_staff_egn").delete().eq("staff_id", staffId));
    },
    // ── 27.12.2026: grafik_staff_salary — само четене и добавяне (историята не се трие и не се сменя).
    async salaryGet(ids) {
      if (!ids.length) return [];
      // На страници: PostgREST реже на 1000 реда без грешка, а историята само расте.
      return await inChunks(ids, async (p) => {
        const out: SalaryRow[] = [];
        for (let from = 0; ; from += FIX_PAGE) {
          const got = ok<SalaryRow[]>(await db.from("grafik_staff_salary").select(SALARY_COLS).in("staff_id", p)
            .order("valid_from", { ascending: true }).order("set_at", { ascending: true }).order("id", { ascending: true }).range(from, from + FIX_PAGE - 1));
          for (const x of got) out.push(x);
          if (got.length < FIX_PAGE) return out;
        }
      });
    },
    async salaryAdd(rows) {
      if (!rows.length) return [];
      return ok<SalaryRow[]>(await db.from("grafik_staff_salary").insert(rows).select(SALARY_COLS));
    },
    // ── 27.12.2026: grafik_staff_bonus — без триене; смяна само от очаквания статус (две едновременни решения → второто е null).
    async bonusMonth(month) {
      const out: BonusRow[] = [];
      for (let from = 0; ; from += FIX_PAGE) {
        const got = ok<BonusRow[]>(await db.from("grafik_staff_bonus").select(BONUS_COLS).eq("month", month)
          .order("staff_id", { ascending: true }).order("id", { ascending: true }).range(from, from + FIX_PAGE - 1));
        for (const x of got) out.push(x);
        if (got.length < FIX_PAGE) break;
      }
      const at = (r: BonusRow) => Date.parse(String(r.proposed_at || r.decided_at || ""));
      return out.sort((a, b) => at(a) - at(b));
    },
    async bonusById(id) {
      return ok<BonusRow | null>(await db.from("grafik_staff_bonus").select(BONUS_COLS).eq("id", id).maybeSingle());
    },
    async bonusAdd(row) {
      return ok<BonusRow>(await db.from("grafik_staff_bonus").insert(row).select(BONUS_COLS).single());
    },
    async bonusUpdate(id, expect, fields) {
      return ok<BonusRow | null>(await db.from("grafik_staff_bonus").update(fields).eq("id", id).eq("status", expect).select(BONUS_COLS).maybeSingle());
    },
    async bonusDay() {
      const r = ok<{ value: string } | null>(await db.from("app_settings").select("value").eq("key", "grafik_bonus_deadline_day").maybeSingle());
      return r ? r.value : null;
    },
    // ── Етап В: grafik_audit (повторното четене в същите 10 мин — dedup_key, on conflict do nothing).
    async gAudit(e) {
      if (e.dedup_key) ok(await db.from("grafik_audit").upsert(e, { onConflict: "dedup_key", ignoreDuplicates: true }));
      else ok(await db.from("grafik_audit").insert(e));
    },
    async auditList(q) {
      let x = db.from("grafik_audit").select("id,at,event,user_email,user_role,grafik_kind,store_name,month,success,details").gte("at", q.since);
      if (q.email) x = x.eq("user_email", q.email);
      if (q.store) x = x.eq("store_name", q.store);
      return ok(await x.order("at", { ascending: false }).limit(q.limit));
    },
    async workFixLog(store, ym, since) {
      return ok(await db.from("grafik_audit").select("at,user_email,details").eq("event", "grafik_work_fix").eq("store_name", store).eq("month", ym)
        .gte("at", since).order("at", { ascending: true }).order("id", { ascending: true }));
    },
    async fixAutoLast(store, ym) {
      return ok(await db.from("grafik_audit").select("details").eq("event", "grafik_official_fixes_auto_removed").eq("store_name", store).eq("month", ym)
        .order("at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle());
    },
    // ── Етап Б: grafik_pin. Хешът се чете само в pinReserve (за сравнението).
    async pinGet(userId) {
      return ok(await db.from("grafik_pin").select(PIN_COLS).eq("user_id", userId).maybeSingle());
    },
    async pinStates() {
      const rows = ok<(PinState & { user_id: string })[]>(await db.from("grafik_pin").select("user_id," + PIN_COLS));
      if (!rows.length) return [];
      const us = await inChunks(rows.map((r) => r.user_id), async (p) => ok<{ id: string; email: string | null }[]>(await db.from("users").select("id,email").in("id", p)));
      const em: Record<string, string | null> = {};
      us.forEach((u) => { em[u.id] = u.email; });
      return rows.map((r) => ({ ...r, email: em[r.user_id] || null }));
    },
    async pinCreate(userId, hash) {
      ok(await db.from("grafik_pin").insert({ user_id: userId, pin_hash: hash }));
    },
    async pinReserve(userId) {
      const rows = ok<{ granted: boolean; pin_hash: string | null; fails: number; locked_until: string | null; blocked: boolean }[]>(
        await db.rpc("grafik_pin_reserve", { p_user: userId }));
      return rows && rows.length ? rows[0] : null;
    },
    async pinOk(userId) {
      ok(await db.from("grafik_pin").update({ fails: 0, locked_until: null, blocked: false, last_ok_at: new Date().toISOString() }).eq("user_id", userId));
    },
    async pinUpdateHash(userId, hash) {
      ok(await db.from("grafik_pin").update({ pin_hash: hash, set_at: new Date().toISOString() }).eq("user_id", userId));
    },
    async pinDelete(userId) {
      const rows = ok<unknown[]>(await db.from("grafik_pin").delete().eq("user_id", userId).select("user_id"));
      return rows.length > 0;
    },
    // bcrypt — същата библиотека като set-history-pin / auth-set-password; цена 10 (~100 ms).
    async hashPin(pin) { return hashSync(pin, genSaltSync(10)); },
    async checkPin(pin, hash) { try { return !!hash && compareSync(pin, hash); } catch { return false; } },
    // ── Документи към отсъствия (grafik_documents, bucket grafik-docs).
    async storeId(name) {
      const r = ok<{ id: string } | null>(await db.from("stores").select("id").eq("name", name).maybeSingle());
      return r ? r.id : null;
    },
    async listDocs(store, month) {
      return ok<DocRow[]>(await db.from("grafik_documents").select(DOC_COLS).eq("store_name", store).eq("month", month).order("date_from").order("uploaded_at"));
    },
    async getDoc(id) {
      return ok<DocRow | null>(await db.from("grafik_documents").select(DOC_COLS).eq("id", id).maybeSingle());
    },
    async insertDoc(fields) {
      return ok<DocRow>(await db.from("grafik_documents").insert(fields).select(DOC_COLS).single());
    },
    // was — очакваният apply_state (null — без статус); сменен междувременно → null, нищо не се пише.
    async updateDoc(id, fields, was, open) {
      let q = db.from("grafik_documents").update(fields).eq("id", id);
      if (open !== undefined) q = open ? q.is("processed_at", null) : q.not("processed_at", "is", null);
      return ok<DocRow | null>(await (was === null ? q.is("apply_state", null) : q.eq("apply_state", was)).select(DOC_COLS).maybeSingle());
    },
    async deleteDoc(id, onlyOpen) {
      const q = db.from("grafik_documents").delete().eq("id", id);
      return ok<unknown[]>(await (onlyOpen ? q.is("processed_at", null) : q).select("id")).length > 0;
    },
    async docSignUpload(path) {
      const r = await db.storage.from(DOC_BUCKET).createSignedUploadUrl(path);
      if (r.error || !r.data) { console.error("docSignUpload:", r.error && r.error.message); return null; }
      return r.data.signedUrl;
    },
    async docSignUrl(path, seconds) {
      const r = await db.storage.from(DOC_BUCKET).createSignedUrl(path, seconds);
      if (r.error || !r.data) { console.error("docSignUrl:", r.error && r.error.message); return null; }
      return r.data.signedUrl;
    },
    async docInfo(path) {
      // list по папката + търсене по името (както kasa-api objectInfo); съвпадение САМО по точното име.
      const i = path.lastIndexOf("/"), name = path.slice(i + 1);
      const r = await db.storage.from(DOC_BUCKET).list(path.slice(0, i), { search: name, limit: 10 });
      if (r.error) throw new Error(r.error.message);
      // deno-lint-ignore no-explicit-any
      const o = (r.data || []).find((x: any) => x && x.name === name);
      return o && o.metadata ? { size: Number(o.metadata.size), mime: String(o.metadata.mimetype || "") } : null;
    },
    // Файловете в папката на обекта и месеца — за „файлове без запис“.
    async docFiles(folder) {
      const r = await db.storage.from(DOC_BUCKET).list(folder, { limit: 1000 });
      if (r.error) throw new Error(r.error.message);
      // deno-lint-ignore no-explicit-any
      return (r.data || []).map((x: any) => ({ path: folder + "/" + String(x.name), created_at: x.created_at || null }));
    },
    async docRemove(path) {
      const r = await db.storage.from(DOC_BUCKET).remove([path]);
      if (r.error) throw new Error(r.error.message);
    },
    // ── Документи на персонала (grafik_staff_documents).
    async sdocList(store) {
      const out: SDocRow[] = [];
      for (let from = 0; ; from += SDOC_PAGE) {
        const got = ok<SDocRow[]>(await db.from("grafik_staff_documents").select(SDOC_COLS).eq("store_name", store).order("uploaded_at", { ascending: false }).order("id").range(from, from + SDOC_PAGE - 1));
        for (const x of got) out.push(x);
        if (got.length < SDOC_PAGE) return out;
      }
    },
    async sdocInbox(done, limit) {
      const q = db.from("grafik_staff_documents").select(SDOC_COLS, { count: "exact" });
      const r = await (done ? q.not("processed_at", "is", null).order("processed_at", { ascending: false }) : q.is("processed_at", null).order("uploaded_at", { ascending: false })).order("id").limit(limit);
      const rows = ok<SDocRow[]>(r);
      return { rows, count: typeof r.count === "number" ? r.count : rows.length };
    },
    async sdocCount() {
      const r = await db.from("grafik_staff_documents").select("id", { count: "exact" }).is("processed_at", null).limit(1);
      ok<unknown[]>(r);
      return r.count || 0;
    },
    async sdocGet(id) {
      return ok<SDocRow | null>(await db.from("grafik_staff_documents").select(SDOC_COLS).eq("id", id).maybeSingle());
    },
    async sdocInsert(fields) {
      return ok<SDocRow>(await db.from("grafik_staff_documents").insert(fields).select(SDOC_COLS).single());
    },
    async sdocUpdate(id, fields, open) {
      const q = db.from("grafik_staff_documents").update(fields).eq("id", id);
      return ok<SDocRow | null>(await (open ? q.is("processed_at", null) : q.not("processed_at", "is", null)).select(SDOC_COLS).maybeSingle());
    },
    async sdocDelete(id, onlyOpen) {
      const q = db.from("grafik_staff_documents").delete().eq("id", id);
      return ok<unknown[]>(await (onlyOpen ? q.is("processed_at", null) : q).select("id")).length > 0;
    },
  };
}
