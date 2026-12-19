import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createTripServer } from '../src/routes/trip-http.ts';

const sample = { name: 'альбина', destination: 'Казань', startDate: '2026-11-07', endDate: '2026-11-09' };
const id67 = '00000000-0000-4000-8000-000000000067';

async function withServer(action) {
  const dir = await mkdtemp(join(tmpdir(), 'travel-completion-'));
  const path = join(dir, 'trips.sqlite');
  const server = createTripServer(path);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try { await action({ origin, path }); }
  finally { await new Promise(resolve => server.close(resolve)); await rm(dir, { recursive: true, force: true }); }
}

async function send(origin, method, path, cookie, body) {
  const response = await fetch(`${origin}${path}`, {
    method, headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const data = response.status === 204 ? undefined : await response.json();
  return { status: response.status, data, cookie: response.headers.get('set-cookie')?.split(';')[0] };
}

async function trip(origin, cookie, payload = sample) {
  const result = await send(origin, 'POST', '/api/v1/trips', cookie, payload);
  assert.equal(result.status, 201);
  return { id: result.data.id, cookie: cookie ?? result.cookie };
}

async function visit(origin, id, cookie, date, place, placeId) {
  const result = await send(origin, 'POST', `/api/v1/trips/${id}/visits`, cookie, { date, ...(placeId ? { placeId } : { place: { name: place } }) });
  assert.equal(result.status, 201);
  return result.data;
}

const urlFor = (id, suffix) => `/api/v1/trips/${id}${suffix}`;

test('T-006/T-007/T-008: MVP завершение', async t => {
  await t.test('C-01: GET дня показывает визиты в позиции и пустой день', async () => withServer(async ({ origin }) => {
    const { id, cookie } = await trip(origin);
    await visit(origin, id, cookie, '2026-11-07', 'альбина');
    await visit(origin, id, cookie, '2026-11-07', 'второе');
    const response = await send(origin, 'GET', urlFor(id, '/days/2026-11-07/visits'), cookie);
    assert.equal(response.status, 200);
    assert.deepEqual(response.data.visits.map(v => v.position), [1, 2]);
    assert.deepEqual(response.data.visits.map(v => v.place.name), ['альбина', 'второе']);
    const empty = await send(origin, 'GET', urlFor(id, '/days/2026-11-09/visits'), cookie);
    assert.deepEqual(empty.data, { visits: [] });
  }));

  await t.test('C-02: PUT меняет только один день и сохраняет порядок после чтения', async () => withServer(async ({ origin }) => {
    const { id, cookie } = await trip(origin);
    const a = await visit(origin, id, cookie, '2026-11-07', 'альбина');
    const b = await visit(origin, id, cookie, '2026-11-07', 'второе');
    const c = await visit(origin, id, cookie, '2026-11-08', 'другой день');
    const path = urlFor(id, '/days/2026-11-07/visits/order');
    const changed = await send(origin, 'PUT', path, cookie, { visitIds: [b.visit.id, a.visit.id] });
    assert.equal(changed.status, 200);
    assert.deepEqual(changed.data.visits.map(v => v.id), [b.visit.id, a.visit.id]);
    assert.deepEqual(changed.data.visits.map(v => v.position), [1, 2]);
    const detail = await send(origin, 'GET', urlFor(id, ''), cookie);
    assert.deepEqual(detail.data.days.map(day => day.visits.map(v => v.id)), [[b.visit.id, a.visit.id], [c.visit.id], []]);
  }));

  await t.test('C-03: неполный, повторяющийся и чужой набор ID отклоняется без записи', async () => withServer(async ({ origin }) => {
    const { id, cookie } = await trip(origin);
    const a = await visit(origin, id, cookie, '2026-11-07', 'альбина');
    const b = await visit(origin, id, cookie, '2026-11-07', 'второе');
    const c = await visit(origin, id, cookie, '2026-11-08', 'третий');
    for (const visitIds of [[a.visit.id], [a.visit.id, a.visit.id], [c.visit.id, b.visit.id], 'wrong']) {
      const response = await send(origin, 'PUT', urlFor(id, '/days/2026-11-07/visits/order'), cookie, { visitIds });
      assert.equal(response.status, 422);
      assert.equal(response.data.error.code, 'INVALID_VISIT_ORDER');
      const after = await send(origin, 'GET', urlFor(id, '/days/2026-11-07/visits'), cookie);
      assert.deepEqual(after.data.visits.map(v => v.id), [a.visit.id, b.visit.id]);
    }
  }));

  await t.test('C-04: чужая поездка не позволяет GET и PUT порядка, неверная дата отклоняется', async () => withServer(async ({ origin }) => {
    const { id, cookie } = await trip(origin);
    const a = await visit(origin, id, cookie, '2026-11-07', 'альбина');
    const path = urlFor(id, '/days/2026-11-07/visits');
    assert.equal((await send(origin, 'GET', path)).status, 404);
    assert.equal((await send(origin, 'PUT', `${path}/order`, '', { visitIds: [a.visit.id] })).status, 404);
    for (const bad of ['2026-11-32', '2026-11-06']) {
      const response = await send(origin, 'GET', urlFor(id, `/days/${bad}/visits`), cookie);
      assert.equal(response.status, 422);
    }
  }));

  await t.test('C-05: DELETE удаляет лишь один повтор, Place остаётся', async () => withServer(async ({ origin }) => {
    const { id, cookie } = await trip(origin);
    const a = await visit(origin, id, cookie, '2026-11-07', 'альбина');
    const b = await visit(origin, id, cookie, '2026-11-07', '', a.place.id);
    const response = await send(origin, 'DELETE', urlFor(id, `/visits/${a.visit.id}`), cookie);
    assert.equal(response.status, 204);
    const day = await send(origin, 'GET', urlFor(id, '/days/2026-11-07/visits'), cookie);
    assert.deepEqual(day.data.visits.map(v => [v.id, v.position]), [[b.visit.id, 1]]);
    const places = await send(origin, 'GET', urlFor(id, '/places'), cookie);
    assert.equal(places.data.places.length, 1);
  }));

  await t.test('C-06: удаление середины уплотняет позиции, соседний день не меняется', async () => withServer(async ({ origin }) => {
    const { id, cookie } = await trip(origin);
    const a = await visit(origin, id, cookie, '2026-11-07', 'альбина');
    const b = await visit(origin, id, cookie, '2026-11-07', 'второе');
    const c = await visit(origin, id, cookie, '2026-11-07', 'третье');
    const d = await visit(origin, id, cookie, '2026-11-08', 'четвертое');
    assert.equal((await send(origin, 'DELETE', urlFor(id, `/visits/${b.visit.id}`), cookie)).status, 204);
    const detail = (await send(origin, 'GET', urlFor(id, ''), cookie)).data;
    assert.deepEqual(detail.days.map(day => day.visits.map(v => [v.id, v.position])), [
      [[a.visit.id, 1], [c.visit.id, 2]], [[d.visit.id, 1]], []
    ]);
  }));

  await t.test('C-07: DELETE неизвестного или чужого посещения → одинаковый 404', async () => withServer(async ({ origin }) => {
    const { id, cookie } = await trip(origin);
    const a = await visit(origin, id, cookie, '2026-11-07', 'альбина');
    assert.equal((await send(origin, 'DELETE', urlFor(id, `/visits/${a.visit.id}`), '')).status, 404);
    assert.equal((await send(origin, 'DELETE', urlFor(id, `/visits/${id67}`), cookie)).status, 404);
    assert.equal((await send(origin, 'DELETE', urlFor(id67, `/visits/${a.visit.id}`), cookie)).status, 404);
    assert.equal((await send(origin, 'GET', urlFor(id, '/days/2026-11-07/visits'), cookie)).data.visits.length, 1);
  }));

  await t.test('C-08: PATCH меняет название и направление, не теряя визитов', async () => withServer(async ({ origin }) => {
    const { id, cookie } = await trip(origin);
    const a = await visit(origin, id, cookie, '2026-11-07', 'альбина');
    const update = await send(origin, 'PATCH', urlFor(id, ''), cookie, { name: '  новая поездка  ', destination: '  Екатеринбург  ' });
    assert.equal(update.status, 200);
    assert.equal(update.data.name, 'новая поездка');
    assert.equal(update.data.destination, 'Екатеринбург');
    const detail = (await send(origin, 'GET', urlFor(id, ''), cookie)).data;
    assert.equal(detail.days[0].visits[0].id, a.visit.id);
  }));

  await t.test('C-09: PATCH корректно расширяет и сокращает свободный диапазон', async () => withServer(async ({ origin }) => {
    const { id, cookie } = await trip(origin);
    const extended = await send(origin, 'PATCH', urlFor(id, ''), cookie, { endDate: '2026-11-11' });
    assert.equal(extended.status, 200);
    assert.equal((await send(origin, 'GET', urlFor(id, ''), cookie)).data.days.length, 5);
    const shortened = await send(origin, 'PATCH', urlFor(id, ''), cookie, { startDate: '2026-11-08', endDate: '2026-11-08', destination: '' });
    assert.equal(shortened.status, 200);
    assert.equal('destination' in shortened.data, false);
    assert.equal((await send(origin, 'GET', urlFor(id, ''), cookie)).data.days.length, 1);
  }));

  await t.test('C-10: PATCH конфликт перечисляет посещения и не меняет поездку', async () => withServer(async ({ origin }) => {
    const { id, cookie } = await trip(origin);
    await visit(origin, id, cookie, '2026-11-09', 'альбина');
    await visit(origin, id, cookie, '2026-11-09', 'второе');
    const blocked = await send(origin, 'PATCH', urlFor(id, ''), cookie, { endDate: '2026-11-08', name: 'новая поездка' });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.data.error.code, 'VISITS_OUTSIDE_DATES');
    assert.deepEqual(blocked.data.error.affectedVisits, [
      { date: '2026-11-09', placeName: 'альбина' }, { date: '2026-11-09', placeName: 'второе' }
    ]);
    const after = (await send(origin, 'GET', urlFor(id, ''), cookie)).data;
    assert.equal(after.endDate, sample.endDate);
    assert.equal(after.name, sample.name);
    assert.equal(after.days[2].visits.length, 2);
  }));

  await t.test('C-11: PATCH некорректное имя и обратные даты возвращают 422 без изменения', async () => withServer(async ({ origin }) => {
    const { id, cookie } = await trip(origin);
    for (const payload of [{ name: '   ' }, { endDate: '2026-11-06' }, { destination: 67 }]) {
      const response = await send(origin, 'PATCH', urlFor(id, ''), cookie, payload);
      assert.equal(response.status, 422);
    }
    assert.equal((await send(origin, 'GET', urlFor(id, ''), cookie)).data.name, sample.name);
  }));

  await t.test('C-12: чужой PATCH недоступен, после рестарта данные не потеряны', async () => withServer(async ({ origin, path }) => {
    const { id, cookie } = await trip(origin);
    assert.equal((await send(origin, 'PATCH', urlFor(id, ''), '', { name: 'чужая' })).status, 404);
    assert.equal((await send(origin, 'PATCH', urlFor(id67, ''), cookie, { name: 'чужая' })).status, 404);
    assert.equal((await send(origin, 'PATCH', urlFor(id, ''), cookie, { name: 'сохранено' })).status, 200);
    const reopened = createTripServer(path);
    await new Promise(resolve => reopened.listen(0, '127.0.0.1', resolve));
    try {
      const at = `http://127.0.0.1:${reopened.address().port}`;
      assert.equal((await send(at, 'GET', urlFor(id, ''), cookie)).data.name, 'сохранено');
    } finally { await new Promise(resolve => reopened.close(resolve)); }
  }));

  await t.test('C-13: локальный браузерный UI доступен по / и отдаёт нужные ресурсы', async () => withServer(async ({ origin }) => {
    const page = await fetch(origin);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /ПУНКТИР|Пунктир/);
    const script = await fetch(`${origin}/app.js`);
    assert.equal(script.status, 200);
    assert.match(script.headers.get('content-type'), /javascript/);
    assert.match(await script.text(), /api\/v1\/trips/);
    const style = await fetch(`${origin}/style.css`);
    assert.equal(style.status, 200);
    assert.match(style.headers.get('content-type'), /text\/css/);
  }));

  await t.test('C-14: несуществующий статический путь не отдаёт секреты/API', async () => withServer(async ({ origin }) => {
    const missing = await fetch(`${origin}/.git/config`);
    assert.equal(missing.status, 404);
    const api = await fetch(`${origin}/api/v1/trips`);
    assert.equal(api.status, 200);
    assert.ok(Array.isArray((await api.json()).trips));
  }));
});
