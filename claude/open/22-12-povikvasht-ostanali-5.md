Отворено: 22.12 · Кой чака: Тенчо · Сесия: anon-dostap-opis

- **Проверка на повикващия и в останалите пет функции**: `send-scheduled-report`, `send-routed-report`, `bulletin-notify`, `dynamic-responder`, `swift-handler`. Същият модел (`supabase/functions/_shared/caller.ts`). Първо опис кой ги вика: кроновете, порталът, RM-app (`swift-handler`), `dynamic-responder` → `send-routed-report`. Преди преминаването на всички заявки към пропуска.
