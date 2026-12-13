# Протокол полной локальной приёмки · ДЗ 10

**Зафиксированная реализация:** Git `d7f9e4c` (последующие изменения: документация, скрипты проверки и имя пакета без изменения приёмочных C-01–C-14). **Дата:** 13.12.2026 UTC. **Среда:** Linux container, Node v22.16.0, глобальный TypeScript v5.8.3, Python 3.13 + Playwright/Chromium, база SQLite в отдельной временной директории; никаких производственных сервисов.

| Проверка | Реальный результат | Доказательство |
|---|---|---|
| `npm start` на временной SQLite + HTTP запросы | Сервер стартует, `/`, `/app.js`, `/style.css` — HTTP 200; `/api/v1/trips` — 200 и Set-Cookie; неизвестный путь — 404; БД инициализируется | `cli-http-smoke.txt` |
| `npm test` до работы | 31 успешно, 0 падений | `baseline-test.txt` |
| Red `node --experimental-strip-types --test server/tests/mvp-completion.test.mjs` до реализации | 13 новых сценариев требуют поведения (404 вместо 200/204/409/422), общий красный результат: 14 fail, 1 pass; ошибки импорта нет | `red-mvp-test.txt` |
| `npm run check` после реализации | TypeScript — exit 0; `node --check web/app.js` — exit 0; **46/46** тестов зелёные | `final-check.txt`, `web-syntax.txt` |
| `TZ=Pacific/Auckland npm test` | 46 успешно | `timezone-auckland.txt` |
| `TZ=Pacific/Honolulu npm test` | 46 успешно | `timezone-honolulu.txt` |
| UI С-1→С-2→С-3→С-4 | создание поездки, три дня, два места, перестановка, повтор существующего места, удаление отдельного визита, конфликт PATCH с перечнем, повторное открытие; успешно | `browser-acceptance.txt` |
| Новый браузерный документ, та же тестовая сессия | поездка и сохранённый порядок восстановлены | `browser-acceptance.txt` |
| Overflow 320/390/1440 | `scrollWidth=innerWidth`, JS errors: 0 | `browser-acceptance.txt`, `demo-mobile.png`, `demo-desktop.png` |
| Контраст выбранных текстовых пар | 4.53–12.09:1, все >=4.5:1 | `contrast-audit.txt` |
| Реальная SQLite транзакция с ошибкой INSERT | Rollback Place+Visit; повторная запись возможна | старый B-10 в `final-check.txt` |
| Сессии, чужие UUID и неизвестные визиты | HTTP 404, без изменений данных | A-03, B-06/07/08, C-04/07/12 |
| Переоткрытие реального SQLite-файла | поездка/визиты сохраняются | A-06, B-11, C-12 |
| Паритет новых приёмочных тестов red→green | `git diff --exit-code 29f26f3 d7f9e4c -- server/tests/mvp-completion.test.mjs` = exit 0 | `red-green-test-parity.txt` |
| Полный чистый `npm ci` без локального cache / registry | **не выполнен**, `npm ci --offline` вернул ENOTCACHED typescript@7.0.2 | `environment.txt` |
| Прямое браузерное HTTP-навигация и cookie-флаги браузера | **не проверены**: среда блокирует `page.goto` (ERR_BLOCKED_BY_ADMINISTRATOR). В Playwright использован управляемый JS-fetch мост к реальному loopback API/SQLite. Нужна ручная проверка `http://127.0.0.1:3000/` на Mac | `browser-acceptance.py`, ограничения в отчёте |
| HTTPS, production, нагрузка, TTL, full WCAG/скринридер | **не проверены / вне локального учебного релиза** | `docs/nfr-checklist.md` |

**Вывод:** в локальной тестовой среде реализованы и проверены все 16 ФТ выбранного MVP, но это **не означает**, что владелец выполнил финальную приёмку на своей машине или что сервис готов к публичному deployment. Статусы задач оставлены `на проверке`.
