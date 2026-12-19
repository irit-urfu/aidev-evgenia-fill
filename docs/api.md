# HTTP-контракт MVP · Пунктир

**Актуализировано для ДЗ 10, 13.12.2026.** Источники: `spec.md` (16 ФТ), `vision.md` (БП-01–11), `product.md` (С-1–С-4). Все операции ниже реализованы в `server/src/routes/trip-http.ts`, используются в локальном режиме. Не обещать публичного TLS/deploy.

## Общие соглашения

- База: `/api/v1`; JSON UTF-8; даты — корректные календарные `YYYY-MM-DD` без времени/часового пояса; идентификаторы UUID.
- Анонимная сессия создаётся сервером, cookie `trip_session` — `HttpOnly; SameSite=Lax; Path=/`, без `Expires/Max-Age`. Для loopback HTTP `Secure` отсутствует; сайт **не предназначен для публикации** без HTTPS и дополнительной защиты.
- `sessionId` никогда не принимается из тела и не возвращается в JSON. Для чужих поездок, мест, посещений и неизвестных ID используется одинаковый 404 (без раскрытия владельца).
- Ошибки: `{ "error": { "code": "...", "message": "...", "field": "..." } }` (`field` не всегда есть). `400` битый JSON, `404` недоступный ресурс, `409` конфликт посещений с датами, `422` предметная ошибка, `500` безопасная ошибка сохранения. Тело запроса ограничено 64 KiB.

| Метод | Путь относительно `/api/v1` | Успех | Ошибки | ФТ |
|---|---|---|---|---|
| `GET` | `/trips` | `200 {trips: Trip[]}` | 500 | FR-1.1/1.3/1.5 |
| `POST` | `/trips` | `201 Trip` | 400,422,500 | FR-2.1/2.2/2.3 |
| `GET` | `/trips/{tripId}` | `200 TripDetail` с `days[].visits[]` | 404,500 | FR-1.4/2.6/5.7 |
| `PATCH` | `/trips/{tripId}` | `200 Trip` | 400,404,409,422,500 | FR-2.3/2.4 |
| `GET` | `/trips/{tripId}/places` | `200 {places: Place[]}` | 404,500 | FR-4.5 |
| `POST` | `/trips/{tripId}/visits` | `201 {place:Place, visit:Visit}` | 400,404,422,500 | FR-4.4/4.5/5.1/5.2 |
| `GET` | `/trips/{tripId}/days/{date}/visits` | `200 {visits: VisitView[]}` | 404,422,500 | FR-5.7 |
| `PUT` | `/trips/{tripId}/days/{date}/visits/order` | `200 {visits: VisitView[]}` | 400,404,422,500 | FR-5.5 |
| `DELETE` | `/trips/{tripId}/visits/{visitId}` | `204` без тела | 404,500 | FR-5.6 |

## Объекты и действия

`Trip`: `{id,name,startDate,endDate,destination?}`. Создание требует `name,startDate,endDate`, необязательное `destination`. Пробельное имя отклоняется `422 INVALID_TRIP_NAME`; обратные/невозможные даты — `422 INVALID_DATE_RANGE` с `field=startDate|endDate`.

`TripDetail`: поля Trip + `days:[{date,visits:[{id,placeId,date,position}]}]`. Все календарные дни включительны, даже без посещений. Позиции начинаются с 1.

`PATCH` принимает любое подмножество `{name,destination,startDate,endDate}`; непереданные поля не меняются, `destination:""` очищает направление. Пример: `{"name":"Выходные в Казани","endDate":"2026-11-08"}`. Если существуют посещения вне нового диапазона, `409`:

```json
{"error":{"code":"VISITS_OUTSIDE_DATES","message":"На 9 ноября запланированы посещения. Перенесите или удалите их перед изменением дат","affectedVisits":[{"date":"2026-11-09","placeName":"Центр семьи Казан"}]}}
```

Состояние поездки и посещения при ошибке не меняются. Перенос выполняется вручную: новое посещение того же места в нужный день → удаление старого → повтор PATCH.

`Place`: `{id,tripId,name,address?}`. Имена могут совпадать, идентичность задаёт `id`. `POST /visits`: `{date,place:{name,address?}}` (новое Place + Visit атомарно) **или** `{date,placeId}` (повтор существующего Place). Ровно одна форма; дата должна входить в поездку, иначе `422 INVALID_VISIT_DATE`; пустое имя — `422 INVALID_PLACE_NAME`; неизвестное/чужое Place — `404`. `Visit`: `{id,placeId,date,position}`.

`VisitView`: те же поля Visit плюс `place:{id,tripId,name,address?}` для отображения в маршруте без второго запроса. `GET /days/{date}/visits` сортирует по `position`; пустой день возвращает `{visits:[]}`.

`PUT .../order` принимает `{visitIds:["uuid-1","uuid-2"]}` — **ровно все** ID посещений этого дня по одному разу, в желаемом порядке. Неполный список, дубли, ID другого дня и неверный тип — `422 INVALID_VISIT_ORDER`, без частичной записи; позиции после успеха последовательны. Пустой список допустим для пустого дня. `DELETE` удаляет конкретный Visit, уплотняет позиции, не удаляет Place и другие Visit.

## Веб-страница

`GET /`, `/index.html`, `/app.js`, `/style.css` отдаются локально, остальные статические пути запрещены (404). UI вызывает этот же API с `credentials:'same-origin'`. Внешних API, CDN, карт и аналитики нет.
