Отворено: 25.12 · Кой чака: Code · Сесия: patna-obvivka

„Пътна книжка“: обвивката (репото `patna-knizhka`) се обновява само при промяна в `patna-shell/`. Прави го Code сесията, която я е променила, след push-а в портала и отделно „давай“. Промяна само в `patna/patna.js` или `patna/patna.css` не иска нищо: обвивката ги тегли от портала, а версията `?v=` е ETag-ът на живия `patna.js`.

Разметката е на две места: промени ли се `patna/index.html`, сменя се и `patna-shell/index.html` (`tests/patna-shell.test.js` пада иначе) — тогава и обвивката се обновява. Нова разметка, която `patna.js` очаква, стига до двата адреса с разлика от няколко минути.

Командата (Git Bash, `SHA` — пушнатият комит на портала); комитът носи точно папката:

    URL=https://github.com/tenchotenev13-afk/patna-knizhka.git
    git fetch "$URL" main
    C=$(git commit-tree "$SHA:patna-shell" -p FETCH_HEAD -m "patna-shell от $SHA")
    git push "$URL" "$C:refs/heads/main"

Проверка: `git fetch "$URL" main`, после `git rev-parse FETCH_HEAD^{tree}` = `git rev-parse "$SHA:patna-shell"`.
