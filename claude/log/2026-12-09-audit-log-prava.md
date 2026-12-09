# 09.12 — audit-log-prava

- `audit_log`: anon / authenticated губят SELECT, UPDATE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN (DELETE го нямаше от 02.11); INSERT остава — браузърът пише входа / изхода (`shared.js` logAudit) и `diff_report_moved` (`stock-differences.js`) със `sbPost`, `return=minimal`. Политиките, секвенцията `audit_log_id_seq`, mirror_reader и service_role — непокътнати.
- Сверено преди: RLS включен, като anon SELECT → 0 реда (одитът не е изтичал, но TRUNCATE заобикаля RLS); edge_logs 24 ч — браузъри само POST 201, GET само огледалото; 0 функции / изгледи / тригери с audit_log; auth-login не пише в него; kasa-api, grafik-api, revaluation-action, set-history-pin — service ключ.
- Миграция `audit-log-prava-schema.sql` (rollback `…-down.sql` → точно arwDxtm) — приложена 09.12 през `apply_migration` → `20261209141828`. След: relacl `anon=a`, `authenticated=a`; GET с публичния ключ → 401 / 42501; mirror_reader — 35 437 реда; edge_logs 14:18:36Z — истински POST от браузър (`login_success`) → 201.
- Тест `tests/audit-log-prava-schema.test.js` (25; мутации 10/10 падат): модел на правата за миграцията и rollback-а, браузърът не чете (и `H` с `return=minimal`), едж функциите със service ключа.
- Ред за Живко: няма (само права). Деплой / portal_version: не (файлове на портала не са пипани).
