// supabase/functions/orders-api/repo.ts
// Repo на orders-api върху supabase-js със service ключа. Само ЧЕТЕНЕ, само
// users, transport_orders и (за звънеца) id от client_orders — друга таблица тук няма.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { PAGE, type Query, type Repo, type Row, type User } from "./handler.ts";

// Само безопасни колони — никога password_hash / history_pin_hash.
const USER_COLS = "email,role,store_name,assigned_stores,active,co_fulfiller";

// Защита от грешка в handler-а: „всички“ е изрично ("all"), не липса на обхват.
export function guardQuery(q: Query): void {
  if (q.stores !== "all" && (!Array.isArray(q.stores) || !q.stores.length)) throw new Error("orders-api: заявка без обхват");
}

// Стойностите са в кавички: имената съдържат интервали. Като inList в checkNewOrders().
const inList = (names: string[]) => "(" + names.map((n) => '"' + n.replace(/["\\]/g, "") + '"').join(",") + ")";

export function makeRepo(): Repo {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  return {
    async getUserByEmail(email) {
      const r = await db.from("users").select(USER_COLS).eq("email", email).maybeSingle();
      if (r.error) throw new Error(r.error.message);
      return r.data as User | null;
    },
    async page(q, offset) {
      guardQuery(q);
      let x = db.from("transport_orders").select(q.cols || "*");
      if (q.stores !== "all") x = x.in("store_name", q.stores);
      // Дните са проверени в handler-а (само ГГГГ-ММ-ДД), затова влизат в or() буквално.
      if (q.day && q.day.by === "delivery") x = x.or(`delivery.eq.${q.day.day},and(delivery.is.null,date.eq.${q.day.day})`);
      if (q.day && q.day.by === "date") x = x.eq("date", q.day.day);
      if (q.week) {
        const { from, to } = q.week;
        x = x.or(`and(delivery.gte.${from},delivery.lte.${to}),and(delivery.is.null,date.gte.${from},date.lte.${to})`);
      }
      if (q.dates) x = x.gte("date", q.dates.from).lte("date", q.dates.to);
      if (q.skipRefused) x = x.neq("status", "refused");
      const o = q.order === "date"
        ? x.order("date", { ascending: true }).order("id", { ascending: true })
        : x.order("created_at", { ascending: false }).order("id", { ascending: false });
      const r = await o.range(offset, offset + Math.min(q.limit || PAGE, PAGE) - 1);
      if (r.error) throw new Error(r.error.message);
      return (r.data || []) as unknown as Row[];
    },
    async clientBellPage(names, offset) {
      if (!names.length) throw new Error("orders-api: клиентски без изпълнител");
      const r = await db.from("client_orders").select("id")
        .filter("fulfiller", "in", inList(names)).not("store_name", "in", inList(names))
        .order("created_at", { ascending: false }).order("id", { ascending: false })
        .range(offset, offset + PAGE - 1);
      if (r.error) throw new Error(r.error.message);
      return (r.data || []) as unknown as Row[];
    },
  };
}
