// supabase/functions/patna-monthly/repo.ts
// Базата и пращането на patna-monthly: четенията и заключването са тези на
// patna-api/repo.ts; тук са темата, получателите, маркерът и писмото (през
// resend-email със service ключа — подателят и кодирането на кирилицата са там).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { makeRepo } from "../patna-api/repo.ts";
import type { MonthlyRepo, Override, Topic } from "./handler.ts";

export function makeMonthlyRepo(): MonthlyRepo {
  const url = Deno.env.get("SUPABASE_URL")!, key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  return { ...makeRepo(), ...mailRepo(createClient(url, key), url, key, fetch) };
}
// deno-lint-ignore no-explicit-any
function ok<T>(r: { data: any; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}
// Клиентът и fetch се подават отвън — за repo.test.ts.
// deno-lint-ignore no-explicit-any
export function mailRepo(db: any, url: string, key: string, doFetch: typeof fetch) {
  return {
    async topic(k: string) {
      return ok<Topic | null>(await db.from("notification_topics").select("key,active,test_email").eq("key", k).maybeSingle());
    },
    async overrides(k: string) {
      return ok<Override[]>(await db.from("notification_overrides").select("user_email,mode,channel").eq("topic_key", k).limit(1000));
    },
    async activeEmails(emails: string[]) {
      return ok<{ email: string }[]>(await db.from("users").select("email").eq("active", true).in("email", emails).limit(1000)).map((u) => u.email.toLowerCase());
    },
    async logged(topic: string, refs: string[]) {
      return ok<{ ref_key: string }[]>(await db.from("notification_log").select("ref_key").eq("topic_key", topic).in("ref_key", refs)).map((x) => x.ref_key);
    },
    // Нищо друго от реда не се пипа; попълнен междувременно краен км остава.
    async closeDay(id: number, endKm: number) {
      return ok<unknown[]>(await db.from("patna_entries").update({ end_km: endKm, updated_at: new Date().toISOString() })
        .eq("id", id).is("end_km", null).select("id")).length > 0;
    },
    // Уникалният ключ (topic_key, ref_key) е защитата от второ писмо; само 23505
    // значи „вече е пратено“ — друга грешка е провал.
    async reserve(topic: string, ref: string, detail: string) {
      const r = await db.from("notification_log").insert({ topic_key: topic, ref_key: ref, detail });
      if (r.error && r.error.code === "23505") return false;
      ok(r);
      return true;
    },
    async release(topic: string, ref: string) {
      ok(await db.from("notification_log").delete().eq("topic_key", topic).eq("ref_key", ref));
    },
    async status(topic: string, text: string, recipients: number, ran: boolean) {
      const upd: Record<string, unknown> = { last_status: text, last_recipients: recipients };
      if (ran) upd.last_run_at = new Date().toISOString();
      const r = await db.from("notification_topics").update(upd).eq("key", topic);
      if (r.error) console.error("patna-monthly: статусът на " + topic + " не се записа: " + r.error.message);
    },
    async send(m: Parameters<MonthlyRepo["send"]>[0]) {
      const res = await doFetch(url + "/functions/v1/resend-email", { method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key, "apikey": key },
        body: JSON.stringify({ type: "email", ...m }) });
      if (!res.ok) console.error("resend-email HTTP " + res.status + ": " + (await res.text().catch(() => "")).slice(0, 300));
      return res.ok;
    },
  };
}
