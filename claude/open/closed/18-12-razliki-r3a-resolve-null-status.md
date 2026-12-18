Отворено: 18.12 · Кой чака: Тенчо · Сесия: razliki-r3b
Затворено: 18.12 · Как: решение на Тенчо 18.12 — влиза в миграцията на Р3б: razliki-r3b-schema.sql прави create or replace на razliki_line_resolve с тялото на Р3а (= живото, md5 на prosrc 3ef5b1f1…ec92, сверено 18.12) и само coalesce(s.status, 'pending') в delete-а; rollback-ът връща точното тяло от Р3а; закован в razliki-r3b-schema.test.js §8 (мутанти М23–М26 — убити); комитът на Р3б (сесия razliki-r3b)

Находка при поправката за празния статус в Р3б (Тенчо, 18.12):
`stock_returns.status` е nullable (default 'pending'; днес 0 празни). Живата
rpc `razliki_line_resolve` (Р3а, `razliki-r3a-schema.sql` ред ~202, миграция
`20261217220342`) трие чакащите връщания при смяна на типа ОТ „Връщане“ с

    delete from public.stock_returns s
     where s.diff_line_id = p_line_id and s.source = 'diff' and s.status not in ('taken', 'completed');

За `status IS NULL` условието дава NULL → записът НЕ се трие и остава в „За
връщане“, вързан за ред, който вече не е „Връщане“. Проверката за blocked (ред
~174, `s.status in ('taken','completed')`) с NULL също не спира — тоест
празният статус вече се третира като чакащ там; несъответствието е само в
delete-а. Днес не се проявява (0 празни), но е същият клас като поправеното в
Р3б (`coalesce(sr.status, 'pending')`, D22 / D24).

Предложение: нова малка миграция `create or replace` на `razliki_line_resolve`
само с `coalesce(s.status, 'pending')` в двете места + ред в
`razliki-r3a-schema.test.js` (без голо `s.status (not )?in (`). Не е в Р3б —
пипа живата rpc на Р3а (отделно „давай“, отделна сесия или след Р3б).

**Решение на Тенчо (18.12):** влиза в миграцията на Р3б.
