Отворено: 27.11 · Кой чака: Code · Сесия: grafik-zashtita
Затворено: 09.12 · Как: миграция `audit-log-prava-schema.sql` → `20261209141828` (сесия audit-log-prava); relacl anon=a, authenticated=a; GET с публичния ключ → 401/42501; mirror_reader чете (35 437 реда); edge_logs 14:18:36Z — POST от браузър → 201 (`login_success`). Тест `tests/audit-log-prava-schema.test.js`.

**Вярното описание (09.12):** RLS на `audit_log` беше включен — политики `anon_insert_audit_log` (INSERT) и `mirror_reader_select`; като anon SELECT виждаше 0 реда, т.е. четенето с публичния ключ НЕ е изтичало. Оставаха излишни права: anon / authenticated = arwDxtm (SELECT, UPDATE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN; DELETE отнет от 02.11) — TRUNCATE заобикаля RLS и с публичния ключ можеше да изтрие целия одит. Махнати са всички освен INSERT: браузърът пише входа / изхода (`shared.js` logAudit) и `diff_report_moved` (`stock-differences.js`) със `sbPost` и `return=minimal`. Едж функциите (kasa-api, grafik-api, revaluation-action, set-history-pin) — със service ключа. Политиките и секвенцията не са пипани. Rollback: `audit-log-prava-schema-down.sql`.

Преместването на записите от браузъра към сървъра (фалшиви редове с публичния ключ още са възможни) — отделна точка, ако реши Тенчо.

---


- **СПЕШНО, за сесията по сигурността (решение на Тенчо 27.11: тук не се поправя).** `public.audit_log` е отворен за публичния (anon) ключ: anon и authenticated имат **SELECT, INSERT, UPDATE и TRUNCATE** (сверено 27.11 в `information_schema.role_table_grants`; mirror_reader — само SELECT, 30 357 реда).
- Следствия: всеки с ключа от клиента чете целия одит (кой какво е правил, имейли, детайли); пише фалшиви редове; променя съществуващи; **TRUNCATE изтрива всичко с една заявка** (DELETE е отнет от 02.11, TRUNCATE — не).
- Графикът вече не разчита на него за нови неща: одитът на четенето и ПИН събитията са в `grafik_audit` (без права за anon, `grafik-zashtita-schema.sql`). Промените по графика се пишат и в двата.
- Посока: кой в браузъра пише в `audit_log` (grep `audit_log` в *.js) → INSERT остава или минава през едж функция; SELECT / UPDATE / TRUNCATE за anon и authenticated — revoke; огледалото чете с mirror_reader (не се засяга).
