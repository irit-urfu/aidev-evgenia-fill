# Запрос независимого ревью ДЗ 8

Передать другой модели/ревьюеру: `tasks/T-002.md`, `docs/tasks.md`, `docs/testing.md`, `docs/architecture.md`, `docs/adr/004-uchebnyi-http-adapter.md`, `docs/api.md`, `docs/data-model.md`, `AGENTS.md`, `server/src/`, `server/tests/`, а также историю Git с коммитами `lab8: decide backend slice and record failing HTTP tests` (красный) и `lab8: implement anonymous trips API and SQLite persistence` (зелёный).

Промпт: «проверь, что в S-1 реализованы только подтверждённые ФТ, нет расхождений с API и бизнес-правилами. сравни **именно тесты** в красном коммите и в зелёном коммите, перечисли удалённые или ослабленные проверки. найди формальные тесты и случаи, которые невозможно воспроизвести. отдельно проверь изоляцию анонимных сессий, cookie, SQLite, безопасность и открытые вопросы TTL. дай замечания с критичностью и местом в коде, не меняй файлы.»

Независимое заключение другой модели и решение владельца по нему пока не приложены. `evidence/crosscheck.py` — дополнительная проверка Python-клиентом, она **не заменяет** внешнее модельное ревью.

Если проект был перенесён через `git am`, SHA отличаются от исходных. Найти актуальные ID: `git log --oneline --grep="lab8: decide backend slice" -1` и `git log --oneline --grep="lab8: implement anonymous trips API" -1`; затем `git diff <RED> <GREEN> -- server/tests/trip-api.test.mjs`.
