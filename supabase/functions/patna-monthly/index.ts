// supabase/functions/patna-monthly/index.ts
// „Пътна книжка“ — отчетът на 10-о число и напомнянията на 1-во и 5-о (pg_cron).
// Логиката е в handler.ts; темите (notification_topics), получателите и маркерите
// — в repo.ts. Ползва и patna-api/handler.ts и repo.ts: промяна в отчета там →
// деплой и на тази функция.
import * as XLSX from "npm:xlsx@0.18.5";
import { handleMonthly } from "./handler.ts";
import { makeMonthlyRepo } from "./repo.ts";

Deno.serve((req) => handleMonthly(req, makeMonthlyRepo, XLSX));
