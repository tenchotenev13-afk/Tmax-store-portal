# 16.12 — grafik-dve-odobrenia

- Две одобрения (решение на Тенчо 16.12): draft → submitted → approved_regional (регионалният — работния; admin също) → approved (ТРЗ — официалния и присъствената за целия месец; admin също, поотделно). Връщане: от submitted — регионален / admin; от approved_regional и approved — ТРЗ / admin. reopen — правата на canReturn.
- grafik-api: `approve_regional` (един / масово), `approve` само от approved_regional (от submitted → `needs_regional`), `can_approve_regional` в me / load_month / overview, одит `grafik_approve_regional` и `grafik_approve` (step 2, „целия месец“); `isFiled` включва approved_regional.
- Екран: баджове „Подаден — чака регионалния“ / „Одобрен от регионалния — чака ТРЗ“ / „Одобрен“ (title — кой и кога за всяка стъпка), „✔ Одобри работния“, неактивен „✔ Одобри“ за ТРЗ на подаден, обзор — „N чакат мен“ и филтър, обобщение — 2 колони за стъпка 1, телефонът — същите бутони.
- Миграция `grafik_dve_odobrenia`, версия 20261216054009, приложена 16.12 (`grafik-dve-odobrenia-schema.sql` + `-down.sql`; ред в zhivko-opashka): CHECK + `regional_approved_*` + `grafik_daily_save` приема approved_regional.
- Тестове: `grafik-dve-odobrenia.test.js` (нов), `grafik-ui.test.js` (фалшивият сървър — новият поток), `handler.test.ts`; 7 мутации падат.
- Код: `4cf8896a`. Деплой `grafik-api` v42 през CLI от `4cf8896a` преди push-а; живата v41 преди това — 7/7 = origin/main; обратно четене 7/7 байт в байт, `ezbr_sha256` `ea8e84d6…3b59`, `verify_jwt` true, без пропуск → 401. Тестове върху `4cf8896a`: smoke 0, Deno 177/177, `npm test` 616 теста exit 0.
- portal_version 2026-12-16T08:19:35Z (вдигнат 08:19 UTC, 95 мин след push dbed5b15; CI success)
