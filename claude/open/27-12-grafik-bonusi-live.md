Отворено: 27.12 · Кой чака: Тенчо · Сесия: grafik-bonusi-etap-2

Бонуси в „👥 Персонал“ — проверка на живо, след деплоя на grafik-api и push-а (права — както при заплатата, затова след
`27-12-grafik-zaplati-live`). Тестов бонус с основание „проверка дд.мм“:

- управител с право на запис: „💰 Бонус“ → жълто; „↩ Оттегли“; второ предложение, което остава за admin;
- admin: „✔ Приеми“, „✕ Откажи“ с причина, „💰 Начисли“, отказ на вече начислен; управителят вижда статуса и причината;
- ТРЗ: ◀ ▶ в „👥 Персонал“, вижда бонусите и заплатата за месеца, без бутони; регионален — само своите обекти;
- „📤 Месечен отчет по хора“: „Бонус (нето, €)“, „Чакащи предложения (€)“, „Основание“ — видът в Excel.

Тестовите редове ги трие сесията, само по `id` и след „да“ на Тенчо (от екрана триене няма):

    select b.id, s.store_name, s.full_name, b.month, b.amount, b.reason, b.status, b.proposed_by, b.decided_by
      from public.grafik_staff_bonus b join public.grafik_staff s on s.id = b.staff_id
     where b.reason like 'проверка%' order by b.month, b.id;

    delete from public.grafik_staff_bonus where id = '<id от горното>' returning *;
