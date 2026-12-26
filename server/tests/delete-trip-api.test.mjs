import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createTripServer } from '../src/routes/trip-http.ts';

const tripData = { name: 'альбина', startDate: '2026-11-07', endDate: '2026-11-09' };

async function withServer(action) {
  const dir = await mkdtemp(join(tmpdir(), 'travel-planner-delete-'));
  const dbPath = join(dir, 'trips.sqlite');
  const server = createTripServer(dbPath);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  try {
    await action({ base });
  } finally {
    await new Promise(resolve => server.close(resolve));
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
  const response = await fetch(`${base}/trips/${tripId}/visits`, {
    method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body)
  });
  assert.equal(response.status, 201);
  return response.json();
}

async function listTrips(base, cookie) {
  const response = await fetch(`${base}/trips`, { headers: { cookie } });
  assert.equal(response.status, 200);
  return (await response.json()).trips;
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

test('T-DELETE: удаление всей поездки', async t => {
  await t.test('D-01: DELETE пустой поездки возвращает 204, затем 404', async () => {
    await withServer(async ({ base }) => {
      const { trip, cookie } = await createTrip(base);
      const deleted = await fetch(`${base}/trips/${trip.id}`, { method: 'DELETE', headers: { cookie } });
      assert.equal(deleted.status, 204);
      const reopened = await fetch(`${base}/trips/${trip.id}`, { headers: { cookie } });
      assert.equal(reopened.status, 404);
      assert.deepEqual(await listTrips(base, cookie), []);
    });
  });

  await t.test('D-02: DELETE поездки каскадно удаляет места и посещения', async () => {
    await withServer(async ({ base }) => {
      const { trip, cookie } = await createTrip(base);
      const { place, visit } = await createVisit(base, trip.id, cookie, { date: '2026-11-07', place: { name: 'альбина' } });
      const deleted = await fetch(`${base}/trips/${trip.id}`, { method: 'DELETE', headers: { cookie } });
      assert.equal(deleted.status, 204);
      const places = await fetch(`${base}/trips/${trip.id}/places`, { headers: { cookie } });
      assert.equal(places.status, 404);
      const dayVisits = await fetch(`${base}/trips/${trip.id}/days/2026-11-07/visits`, { headers: { cookie } });
      assert.equal(dayVisits.status, 404);
      assert.ok(place.id);
      assert.ok(visit.id);
    });
  });

  await t.test('D-03: удаление одной поездки не влияет на другую в той же сессии', async () => {
    await withServer(async ({ base }) => {
      const { trip: first, cookie } = await createTrip(base);
      const second = await fetch(`${base}/trips`, {
        method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify({ ...tripData, name: 'вторая' })
      });
      assert.equal(second.status, 201);
      const secondTrip = await second.json();
      const deleted = await fetch(`${base}/trips/${first.id}`, { method: 'DELETE', headers: { cookie } });
      assert.equal(deleted.status, 204);
      const remaining = await listTrips(base, cookie);
      assert.equal(remaining.length, 1);
      assert.equal(remaining[0].id, secondTrip.id);
      const details = await getDetails(base, secondTrip.id, cookie);
      assert.equal(details.name, 'вторая');
    });
  });

  await t.test('D-04: чужая сессия не может удалить поездку', async () => {
    await withServer(async ({ base }) => {
      const { trip, cookie } = await createTrip(base);
      const deleted = await fetch(`${base}/trips/${trip.id}`, { method: 'DELETE' });
      assert.equal(deleted.status, 404);
      const details = await getDetails(base, trip.id, cookie);
      assert.equal(details.id, trip.id);
    });
  });

  await t.test('D-05: удаление несуществующей поездки возвращает 404', async () => {
    await withServer(async ({ base }) => {
      const { cookie } = await createTrip(base);
      const deleted = await fetch(`${base}/trips/00000000-0000-4000-8000-000000000067`, { method: 'DELETE', headers: { cookie } });
      assert.equal(deleted.status, 404);
    });
  });

  await t.test('D-06: неудачное удаление не теряет данные поездки', async () => {
    await withServer(async ({ base }) => {
      const { trip, cookie } = await createTrip(base);
      await createVisit(base, trip.id, cookie, { date: '2026-11-07', place: { name: 'альбина' } });
      const before = await getDetails(base, trip.id, cookie);
      const deleted = await fetch(`${base}/trips/${trip.id}`, { method: 'DELETE' });
      assert.equal(deleted.status, 404);
      const after = await getDetails(base, trip.id, cookie);
      assert.deepEqual(before.days[0].visits.map(v => v.id), after.days[0].visits.map(v => v.id));
      assert.equal((await listPlaces(base, trip.id, cookie)).length, 1);
    });
  });
});
