import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createTripServer } from '../src/routes/trip-http.ts';

async function useTripServer(operation) {
  const directory = await mkdtemp(join(tmpdir(), 'travel-planner-test-'));
  const dbPath = join(directory, 'trips.sqlite');
  const server = createTripServer(dbPath);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}/api/v1`;
  try {
    await operation({ base, dbPath });
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
}

async function createTrip(base, payload, cookie) {
  return fetch(`${base}/trips`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(payload)
  });
}

const validTrip = {
  name: '  альбина  ',
  startDate: '2026-11-07',
  endDate: '2026-11-09',
  destination: 'Екатеринбург'
};

test('T-002: backend поездки в анонимной сессии', async t => {
  await t.test('A-01: создаёт поездку и показывает все дни в своей сессии', async () => {
    await useTripServer(async ({ base }) => {
      const created = await createTrip(base, validTrip);
      assert.equal(created.status, 201);
      const cookieHeader = created.headers.get('set-cookie');
      assert.match(cookieHeader, /HttpOnly/);
      assert.match(cookieHeader, /SameSite=Lax/);
      const cookie = cookieHeader.split(';')[0];
      const trip = await created.json();
      assert.match(trip.id, /^[0-9a-f-]{36}$/);
      assert.equal(trip.name, 'альбина');
      assert.equal(trip.destination, 'Екатеринбург');
      assert.ok(!('sessionId' in trip));
      const opened = await fetch(`${base}/trips/${trip.id}`, { headers: { cookie } });
      assert.equal(opened.status, 200);
      const detail = await opened.json();
      assert.deepEqual(detail.days, [
        { date: '2026-11-07', visits: [] },
        { date: '2026-11-08', visits: [] },
        { date: '2026-11-09', visits: [] }
      ]);
    });
  });

  await t.test('A-02: две поездки доступны в списке и после повторного запроса', async () => {
    await useTripServer(async ({ base }) => {
      const first = await createTrip(base, validTrip);
      const cookie = first.headers.get('set-cookie').split(';')[0];
      const second = await createTrip(base, { ...validTrip, name: 'вторая поездка' }, cookie);
      assert.equal(second.status, 201);
      for (let i = 0; i < 2; i++) {
        const list = await fetch(`${base}/trips`, { headers: { cookie } });
        assert.equal(list.status, 200);
        const data = await list.json();
        assert.equal(data.trips.length, 2);
        assert.deepEqual(new Set(data.trips.map(trip => trip.name)), new Set(['альбина', 'вторая поездка']));
        assert.ok(data.trips.every(trip => !('sessionId' in trip)));
      }
    });
  });

  await t.test('A-03: другая сессия не получает чужие поездки', async () => {
    await useTripServer(async ({ base }) => {
      const response = await createTrip(base, validTrip);
      const { id } = await response.json();
      const anotherList = await fetch(`${base}/trips`);
      assert.deepEqual((await anotherList.json()).trips, []);
      const forbidden = await fetch(`${base}/trips/${id}`);
      assert.equal(forbidden.status, 404);
    });
  });

  await t.test('A-04: пустое имя и обратные даты не записываются', async () => {
    await useTripServer(async ({ base }) => {
      const emptyName = await createTrip(base, { ...validTrip, name: '   ' });
      const cookie = emptyName.headers.get('set-cookie').split(';')[0];
      assert.equal(emptyName.status, 422);
      assert.equal((await emptyName.json()).error.message, 'Введите название поездки');
      const backwards = await createTrip(base, { ...validTrip, endDate: '2026-11-06' }, cookie);
      assert.equal(backwards.status, 422);
      const error = (await backwards.json()).error;
      assert.equal(error.code, 'INVALID_DATE_RANGE');
      assert.equal(error.field, 'endDate');
      const list = await fetch(`${base}/trips`, { headers: { cookie } });
      assert.deepEqual((await list.json()).trips, []);
    });
  });

  await t.test('A-05: однодневная поездка содержит один день', async () => {
    await useTripServer(async ({ base }) => {
      const response = await createTrip(base, { ...validTrip, endDate: validTrip.startDate });
      const cookie = response.headers.get('set-cookie').split(';')[0];
      const trip = await response.json();
      const detail = await fetch(`${base}/trips/${trip.id}`, { headers: { cookie } });
      assert.deepEqual((await detail.json()).days, [{ date: validTrip.startDate, visits: [] }]);
    });
  });

  await t.test('A-06: данные остаются в файле SQLite после переподключения', async () => {
    await useTripServer(async ({ base, dbPath }) => {
      const created = await createTrip(base, validTrip);
      const cookie = created.headers.get('set-cookie').split(';')[0];
      const { id } = await created.json();
      const restarted = createTripServer(dbPath);
      await new Promise(resolve => restarted.listen(0, '127.0.0.1', resolve));
      try {
        const address = restarted.address();
        const reopened = await fetch(`http://127.0.0.1:${address.port}/api/v1/trips/${id}`, { headers: { cookie } });
        assert.equal(reopened.status, 200);
        assert.equal((await reopened.json()).id, id);
      } finally {
        await new Promise(resolve => restarted.close(resolve));
      }
    });
  });

  await t.test('A-07: невалидный JSON возвращает 400', async () => {
    await useTripServer(async ({ base }) => {
      const response = await fetch(`${base}/trips`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{invalid' });
      assert.equal(response.status, 400);
    });
  });
});
