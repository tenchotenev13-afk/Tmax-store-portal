Отворено: 18.12 · Кой чака: Code · Сесия: razliki-r3b

Миграцията `razliki-r3b-revoke-delete-schema.sql` (rollback `-down.sql`) —
отнема DELETE за anon / authenticated върху `differences_reports` и
`stock_differences` (след Р3б браузърът не трие от тях никъде; правилото от
02.11 — `tests/delete-tables-whitelist.test.js`, двете са в `REVOKED_LATER`).

**Кога (решение на Тенчо 18.12 — правилото на 3д, не „20 мин“):** след 2
работни дни с 0 DELETE от браузъра (anon, `Mozilla…`) към двете таблици в
`edge_logs`, броено от push-а на Р3б (SHA и час — в лога на сесията, когато
стане). Пример: push в петък 18.12 → проверка за понеделник 21.12 и вторник
22.12 → миграцията най-рано в сряда 23.12. Отделно „давай“ от Тенчо, както
всяка миграция.

**Проверката** (MCP `query_logs`, ClickHouse; прозорец ≤ 24 ч — по един
пуск на работен ден, `iso_timestamp_start` / `_end` за деня по София):

```sql
select log_attributes['request.method'] as method,
       splitByChar('?', log_attributes['request.path'])[1] as path, count() as n
  from logs
 where source = 'edge_logs'
   and log_attributes['request.method'] = 'DELETE'
   and (log_attributes['request.path'] like '/rest/v1/stock_differences%'
        or log_attributes['request.path'] like '/rest/v1/differences_reports%')
   and log_attributes['request.headers.user_agent'] like 'Mozilla%'
 group by method, path
```

Очаквано за всеки от двата дни: празен резултат. База за сравнение (18.12,
последните 24 ч преди Р3б — старият път на живо): 6 DELETE към
`/rest/v1/stock_differences` и 6 към `/rest/v1/differences_reports`.
Попадение след push-а → стар отворен портал (виж `portal_version`) или
пропуснат път — НЕ се прилага, търси се кой.

След прилагането: проверката в края на schema файла (DELETE го няма при anon /
authenticated) и `node tests/delete-tables-whitelist.test.js .`.
