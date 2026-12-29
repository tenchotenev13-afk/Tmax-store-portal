// supabase/functions/patna-api/repo.ts
// Repo на patna-api върху supabase-js със service ключа. Отделно от index.ts,
// за да се тества handler.ts без мрежа.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import type { Entry, FillResult, Month, Repo, SaveResult, User, Vehicle } from "./handler.ts";

const VEHICLE = "id,plate,make,user_email,active,home_city,temporary";
const ENTRY = "id,vehicle_id,user_email,day,start_km,end_km,route,note,created_at,updated_at";
const MONTH = "vehicle_id,month,submitted_at,submitted_by";
const PAGE = 1000;   // PostgREST реже на 1000 реда без грешка

// deno-lint-ignore no-explicit-any
function ok<T>(r: { data: any; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

export function makeRepo(): Repo {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  return {
    // Само безопасни колони — никога хешовете.
    async getUser(id) {
      return ok<User | null>(await db.from("users").select("id,email,role,active").eq("id", id).maybeSingle());
    },
    async isViewer(email) {
      return !!ok(await db.from("patna_viewers").select("email").eq("email", email.toLowerCase()).maybeSingle());
    },
    // Имената на шофьорите — само тези две колони.
    async names(emails) {
      return emails.length ? ok(await db.from("users").select("email,display_name").in("email", emails).limit(PAGE)) : [];
    },
    async vehicles(email) {
      let q = db.from("patna_vehicles").select(VEHICLE).order("id").limit(PAGE);
      if (email !== null) q = q.eq("user_email", email.toLowerCase());
      return ok<Vehicle[]>(await q);
    },
    async vehicle(id) {
      return ok<Vehicle | null>(await db.from("patna_vehicles").select(VEHICLE).eq("id", id).maybeSingle());
    },
    async entries(vehicleId, from, to) {
      const out: Entry[] = [];
      for (;;) {
        let q = db.from("patna_entries").select(ENTRY).gte("day", from).lt("day", to);
        if (vehicleId !== null) q = q.eq("vehicle_id", vehicleId);
        const page = ok<Entry[]>(await q.order("day").order("id").range(out.length, out.length + PAGE - 1));
        out.push(...page);
        if (page.length < PAGE) return out;
      }
    },
    async lastBefore(vehicleId, day) {
      let q = db.from("patna_entries").select(ENTRY).eq("vehicle_id", vehicleId);
      if (day !== null) q = q.lt("day", day);
      return ok<Entry | null>(await q.order("day", { ascending: false }).limit(1).maybeSingle());
    },
    async firstAfter(vehicleId, day) {
      return ok<Entry | null>(await db.from("patna_entries").select(ENTRY).eq("vehicle_id", vehicleId)
        .gt("day", day).order("day").limit(1).maybeSingle());
    },
    async entry(id) {
      return ok<Entry | null>(await db.from("patna_entries").select(ENTRY).eq("id", id).maybeSingle());
    },
    async months(month) {
      return ok<Month[]>(await db.from("patna_months").select(MONTH).eq("month", month).limit(PAGE));
    },
    async isSubmitted(vehicleId, month) {
      return !!ok(await db.from("patna_months").select("month").eq("vehicle_id", vehicleId).eq("month", month).maybeSingle());
    },
    async saveDay(d) {
      return ok<SaveResult>(await db.rpc("patna_save_day", {
        p_vehicle_id: d.vehicle_id, p_day: d.day, p_start_km: d.start_km, p_route: d.route, p_user_email: d.user_email,
      }));
    },
    async fillGap(d) {
      return ok<FillResult>(await db.rpc("patna_fill_gap", {
        p_vehicle_id: d.vehicle_id, p_day: d.day, p_start_km: d.start_km, p_end_km: d.end_km, p_route: d.route, p_user_email: d.user_email,
      }));
    },
    async setHomeCity(vehicleId, city) {
      return ok<unknown[]>(await db.from("patna_vehicles").update({ home_city: city }).eq("id", vehicleId).select("id")).length > 0;
    },
    // Уникалният индекс (lower(user_email), plate) пази от втори ред при двойно натискане.
    async addVehicle(email, plate, make) {
      const r = await db.from("patna_vehicles").insert({ user_email: email.toLowerCase(), plate, make, active: true, temporary: true }).select(VEHICLE).maybeSingle();
      if (r.error && r.error.code === "23505") return null;
      return ok<Vehicle>(r);
    },
    async setVehicle(id, patch) {
      return ok<Vehicle | null>(await db.from("patna_vehicles").update(patch).eq("id", id).select(VEHICLE).maybeSingle());
    },
    async updateEntry(id, patch) {
      return ok<Entry | null>(await db.from("patna_entries")
        .update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id).select(ENTRY).maybeSingle());
    },
    async deleteEntry(id) {
      return ok<unknown[]>(await db.from("patna_entries").delete().eq("id", id).select("id")).length > 0;
    },
    async submitMonth(vehicleId, month, by) {
      const r = await db.from("patna_months")
        .insert({ vehicle_id: vehicleId, month, submitted_at: new Date().toISOString(), submitted_by: by }).select(MONTH).maybeSingle();
      if (r.error && r.error.code === "23505") return null;
      return ok<Month>(r);
    },
    async reopenMonth(vehicleId, month) {
      return ok<unknown[]>(await db.from("patna_months").delete()
        .eq("vehicle_id", vehicleId).eq("month", month).select("month")).length > 0;
    },
  };
}
