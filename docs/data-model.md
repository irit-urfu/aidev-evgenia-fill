# Модель данных MVP · Пунктир

**Актуально для ДЗ 10 (13.12.2026).** Источник: `vision.md` §5–6, `spec.md` §3–5. Решение хранения: ADR-002, локальный HTTP: ADR-004, клиент: ADR-005.

```mermaid
erDiagram
  SESSION ||--o{ TRIP : owns
  TRIP ||--o{ PLACE : contains
  TRIP ||--o{ VISIT : schedules
  PLACE ||--o{ VISIT : referenced_by
```

| Таблица | Поля и ограничения | Смысл |
|---|---|---|
| `sessions` | `id TEXT PRIMARY KEY` | Серверная анонимная сессия, случайный UUID; `expiresAt` не реализован: конкретный TTL не утверждён |
| `trips` | `id`, `session_id` FK, `name` (trim, not empty), `start_date`, `end_date`, `destination` | Список и редактирование поездок текущей сессии |
| `places` | `id`, `trip_id` FK, `name` (trim, not empty), `address`, `UNIQUE(id,trip_id)` | Место принадлежит поездке; совпадение имён допустимо |
| `visits` | `id`, `trip_id`, `place_id`, `date`, `position INTEGER CHECK >=1`, `UNIQUE(trip_id,date,position)`, составной FK `(place_id,trip_id)` на `places` | Отдельное включение места в день и порядок внутри дня |

`Day` **не хранится**, вычисляется из `Trip.startDate..endDate` включительно и наполняется `Visit` в сохранённом порядке. Даты в SQLite — текст `YYYY-MM-DD`; сервер валидирует календарь и диапазон при создании/изменении. Нет времени посещения и координат.

## Операции и инварианты

- `createVisit` нового Place: `BEGIN IMMEDIATE` → Place → Visit → `COMMIT`, при ошибке `ROLLBACK`. Для существующего Place ID сверяется внутри своей поездки.
- `reorderVisits`: транзакция, проверка полного набора ID конкретного дня; временное смещение позиций выше текущего диапазона, затем установка 1..N. Поэтому `UNIQUE(trip_id,date,position)` не нарушается на промежуточных шагах.
- `deleteVisit`: транзакция, удаление одной строки Visit по владельцу, затем последовательное уплотнение позиций. Place остаётся.
- `updateTrip`: транзакция, проверка всех Visit нового диапазона и откат с `affectedVisits` при конфликте, без потери данных. Все чтения/записи фильтруются по `sessions.id` через принадлежность поездки.
- Миграции: `server/migrations/001-trips.sql` и `002-places-visits.sql`, повторный старт применяет `CREATE TABLE IF NOT EXISTS`, схему не удаляет. SQLite-файлы находятся в `data/` и игнорируются Git.

Вне MVP: учётные записи, совместное редактирование, удаление самой поездки, поиск карт, бюджет, автоматический перенос, синхронизация устройств. Для публичного HTTPS-сервиса потребуется отдельная политика сессий/истечения и аудит безопасности.
