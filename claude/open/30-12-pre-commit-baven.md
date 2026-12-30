Отворено: 30.12 · Кой чака: Code · Сесия: razliki-izhvarlete

- `.githooks/pre-commit`, стъпка 1b: `git ls-files --error-unmatch` се вика отделно за всеки тест от TESTS (724) — над 2 минути при две сесии наведнъж. Една заявка `git ls-files tests` и сравнение на списъците дава същото. Не е пипано.
