import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createTripServer } from '../src/routes/trip-http.ts';

const tripData = { name: 'альбина', startDate: '2026-11-07', endDate: '2026-11-09' };

async function openServer(dbPath) {
  const server = createTripServer(dbPath);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${server.address().port}/api/v1`,
    close: () => new Promise(resolve => server.close(resolve))
  };
}

async function withServer(action) {
  const dir = await mkdtemp(join(tmpdir(), 'travel-planner-places-'));
  const dbPath = join(dir, 'trips.sqlite');
  const server = await openServer(dbPath);
  try {
    await action({ ...server, dbPath });
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
}

async function createTrip(base, data = tripData) {
  const response = await fetch(`${base}/trips`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data)
  });
  assert.equal(response.status, 201);
  return { trip: await response.json(), cookie: response.headers.get('set-cookie').split(';')[0] };
}

async function createVisit(base, tripId, cookie, body) {
  return fetch(`${base}/trips/${tripId}/visits`, {
    method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body)
  });
}

async function listPlaces(base, tripId, cookie) {
  const response = await fetch(`${base}/trips/${tripId}/places`, { headers: { cookie } });
  assert.equal(response.status, 200);
  return (await response.json()).places;
}

async function getDetails(base, tripId, cookie) {
  const response = await fetch(`${base}/trips/${tripId}`, { headers: { cookie } });
  assert.equal(response.status, 200);
  return response.json();
}

test('T-003/T-004/T-005: места и посещения по дням', async t => {
  await t.test('B-01: новое Место и Посещение, trim, чтение', async () => {
    await withServer(async ({ base }) => {
      const { trip, cookie } = await createTrip(base);
      const response = await createVisit(base, trip.id, cookie, {
        date: '2026-11-07', place: { name: '  альбина  ', address: '  центр  ' }
      });
      assert.equal(response.status, 201);
      const { place, visit } = await response.json();
      assert.match(place.id, /^[0-9a-f-]{36}$/);
      assert.equal(place.tripId, trip.id);
      assert.equal(place.name, 'альбина');
      assert.equal(place.address, 'центр');
      assert.match(visit.id, /^[0-9a-f-]{36}$/);
      assert.deepEqual({ placeId: visit.placeId, date: visit.date, position: visit.position }, {
        placeId: place.id, date: '2026-11-07', position: 1
      });
      assert.deepEqual(await listPlaces(base, trip.id, cookie), [place]);
      const details = await getDetails(base, trip.id, cookie);
      assert.deepEqual(details.days.map(day => day.date), ['2026-11-07', '2026-11-08', '2026-11-09']);
      assert.deepEqual(details.days[0].visits, [visit]);
      assert.deepEqual(details.days[1].visits, []);
    });
  });

  await t.test('B-02: одно Место можно посетить дважды в день и в другой день', async () => {
    await withServer(async ({ base }) => {
      const { trip, cookie } = await createTrip(base);
      const initial = await createVisit(base, trip.id, cookie, { date: '2026-11-07', place: { name: 'альбина' } });
      assert.equal(initial.status, 201);
      const first = await initial.json();
      const next = await createVisit(base, trip.id, cookie, { date: '2026-11-07', placeId: first.place.id });
      const other = await createVisit(base, trip.id, cookie, { date: '2026-11-08', placeId: first.place.id });
      assert.equal(next.status, 201);
      assert.equal(other.status, 201);
      const second = await next.json();
      const third = await other.json();
      assert.equal(second.place.id, first.place.id);
      assert.equal(third.place.id, first.place.id);
      assert.equal(new Set([first.visit.id, second.visit.id, third.visit.id]).size, 3);
      assert.deepEqual([first.visit.position, second.visit.position, third.visit.position], [1, 2, 1]);
      assert.equal((await listPlaces(base, trip.id, cookie)).length, 1);
      const days = (await getDetails(base, trip.id, cookie)).days;
      assert.deepEqual(days.map(day => day.visits.map(v => v.id)), [[first.visit.id, second.visit.id], [third.visit.id], []]);
    });
  });

  await t.test('B-03: одинаковые названия Мест не объединяются', async () => {
    await withServer(async ({ base }) => {
      const { trip, cookie } = await createTrip(base);
      const one = await createVisit(base, trip.id, cookie, { date: '2026-11-07', place: { name: 'альбина' } });
      const two = await createVisit(base, trip.id, cookie, { date: '2026-11-07', place: { name: 'альбина' } });
      assert.equal(one.status, 201);
      assert.equal(two.status, 201);
      assert.notEqual((await one.json()).place.id, (await two.json()).place.id);
      assert.equal((await listPlaces(base, trip.id, cookie)).length, 2);
    });
  });

  await t.test('B-04: пустое имя отклоняется без записи', async () => {
    await withServer(async ({ base }) => {
      const { trip, cookie } = await createTrip(base);
      const response = await createVisit(base, trip.id, cookie, { date: '2026-11-07', place: { name: '   ' } });
      assert.equal(response.status, 422);
      assert.deepEqual((await response.json()).error, { code: 'INVALID_PLACE_NAME', message: 'Введите название места', field: 'place.name' });
      assert.deepEqual(await listPlaces(base, trip.id, cookie), []);
      assert.deepEqual((await getDetails(base, trip.id, cookie)).days[0].visits, []);
    });
  });

  await t.test('B-05: дата за диапазоном или невозможная дата отклоняется', async () => {
    await withServer(async ({ base }) => {
      const { trip, cookie } = await createTrip(base);
      for (const date of ['2026-11-06', '2026-11-10', '2026-11-31', '2026-2-07']) {
        const response = await createVisit(base, trip.id, cookie, { date, place: { name: 'альбина' } });
        assert.equal(response.status, 422);
        assert.equal((await response.json()).error.field, 'date');
      }
      assert.deepEqual(await listPlaces(base, trip.id, cookie), []);
    });
  });

  await t.test('B-06: нельзя использовать Место из другой своей поездки', async () => {
    await withServer(async ({ base }) => {
      const { trip, cookie } = await createTrip(base);
      const other = await fetch(`${base}/trips`, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(tripData) });
      const otherTrip = await other.json();
      const initial = await createVisit(base, trip.id, cookie, { date: '2026-11-07', place: { name: 'альбина' } });
      assert.equal(initial.status, 201);
      const placeId = (await initial.json()).place.id;
      const response = await createVisit(base, otherTrip.id, cookie, { date: '2026-11-07', placeId });
      assert.equal(response.status, 404);
      assert.deepEqual((await getDetails(base, otherTrip.id, cookie)).days[0].visits, []);
    });
  });

  await t.test('B-07: чужая сессия не видит Места и не пишет Посещения', async () => {
    await withServer(async ({ base }) => {
      const { trip, cookie } = await createTrip(base);
      const places = await fetch(`${base}/trips/${trip.id}/places`);
      assert.equal(places.status, 404);
      const response = await createVisit(base, trip.id, 'trip_session=unknown', { date: '2026-11-07', place: { name: 'альбина' } });
      assert.equal(response.status, 404);
      assert.deepEqual(await listPlaces(base, trip.id, cookie), []);
    });
  });

  await t.test('B-08: неизвестное Место возвращает 404', async () => {
    await withServer(async ({ base }) => {
      const { trip, cookie } = await createTrip(base);
      const response = await createVisit(base, trip.id, cookie, { date: '2026-11-07', placeId: '00000000-0000-4000-8000-000000000067' });
      assert.equal(response.status, 404);
      assert.deepEqual((await getDetails(base, trip.id, cookie)).days[0].visits, []);
    });
  });

  await t.test('B-09: нельзя одновременно передать place и placeId или ни одного', async () => {
    await withServer(async ({ base }) => {
      const { trip, cookie } = await createTrip(base);
      for (const payload of [
        { date: '2026-11-07' },
        { date: '2026-11-07', placeId: '00000000-0000-4000-8000-000000000067', place: { name: 'альбина' } }
      ]) {
        const response = await createVisit(base, trip.id, cookie, payload);
        assert.equal(response.status, 422);
        assert.equal((await response.json()).error.field, 'place');
      }
      assert.deepEqual(await listPlaces(base, trip.id, cookie), []);
    });
  });

  await t.test('B-10: сбой SQLite при INSERT visit откатывает новое Место', async () => {
    await withServer(async ({ base, dbPath }) => {
      const { trip, cookie } = await createTrip(base);
      const db = new DatabaseSync(dbPath);
      try {
        db.exec("CREATE TRIGGER fail_visit_insert BEFORE INSERT ON visits BEGIN SELECT RAISE(ABORT, 'forced failure'); END;");
        const response = await createVisit(base, trip.id, cookie, { date: '2026-11-07', place: { name: 'альбина' } });
        assert.equal(response.status, 500);
        assert.deepEqual(await listPlaces(base, trip.id, cookie), []);
        assert.deepEqual((await getDetails(base, trip.id, cookie)).days[0].visits, []);
        db.exec('DROP TRIGGER fail_visit_insert');
        const recovered = await createVisit(base, trip.id, cookie, { date: '2026-11-07', place: { name: 'альбина' } });
        assert.equal(recovered.status, 201);
      } finally {
        db.close();
      }
    });
  });

  await t.test('B-11: повторное открытие SQLite сохраняет Место и Посещение', async () => {
    await withServer(async ({ base, dbPath }) => {
      const { trip, cookie } = await createTrip(base);
      const created = await createVisit(base, trip.id, cookie, { date: '2026-11-09', place: { name: 'альбина' } });
      assert.equal(created.status, 201);
      const { place, visit } = await created.json();
      const reopened = await openServer(dbPath);
      try {
        assert.deepEqual(await listPlaces(reopened.base, trip.id, cookie), [place]);
        assert.deepEqual((await getDetails(reopened.base, trip.id, cookie)).days[2].visits, [visit]);
      } finally {
        await reopened.close();
      }
    });
  });

  await t.test('B-12: нестроковый адрес и повреждённый JSON', async () => {
    await withServer(async ({ base }) => {
      const { trip, cookie } = await createTrip(base);
      const invalid = await createVisit(base, trip.id, cookie, { date: '2026-11-07', place: { name: 'альбина', address: 67 } });
      assert.equal(invalid.status, 422);
      assert.equal((await invalid.json()).error.field, 'place.address');
      const malformed = await fetch(`${base}/trips/${trip.id}/visits`, {
        method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: '{invalid'
      });
      assert.equal(malformed.status, 400);
      assert.deepEqual(await listPlaces(base, trip.id, cookie), []);
    });
  });
});
