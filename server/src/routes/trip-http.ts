import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { InvalidTripDateRangeError } from '../domain/invalid-trip-date-range-error.ts';
import { InvalidTripDestinationError, InvalidTripNameError, projectTripDays, validateTripInput } from '../domain/trip.ts';
import { SqliteTripRepository } from '../repositories/sqlite-trip-repository.ts';
import { InvalidPlaceInputError } from '../domain/invalid-place-input-error.ts';
import { InvalidVisitInputError } from '../domain/invalid-visit-input-error.ts';
import { validateVisitInput } from '../domain/place-visit.ts';

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

function sessionForRequest(request: IncomingMessage, response: ServerResponse, repository: SqliteTripRepository): string {
  const cookies = request.headers.cookie;
  const cookie = typeof cookies === 'string'
    ? cookies.split(';').map(value => value.trim()).find(value => value.startsWith('trip_session='))
    : undefined;
  const sessionId = cookie?.slice('trip_session='.length);
  if (sessionId && repository.hasSession(sessionId)) {
    return sessionId;
  }
  const newId = repository.createSession();
  response.setHeader('set-cookie', `trip_session=${newId}; HttpOnly; SameSite=Lax; Path=/`);
  return newId;
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const bytes: number[] = [];
  for await (const chunk of request) {
    if (bytes.length + chunk.length > 65536) {
      throw new SyntaxError('Слишком большой запрос');
    }
    bytes.push(...chunk);
  }
  return JSON.parse(new TextDecoder().decode(new Uint8Array(bytes))) as unknown;
}

export function createTripServer(databasePath: string): Server {
  const repository = new SqliteTripRepository(databasePath);
  const server = createServer(async (request, response) => {
    try {
      const path = new URL(request.url ?? '/', 'http://localhost').pathname;
      if (path === '/api/v1/trips' && request.method === 'GET') {
        const sessionId = sessionForRequest(request, response, repository);
        sendJson(response, 200, { trips: repository.listTrips(sessionId) });
        return;
      }

      if (path === '/api/v1/trips' && request.method === 'POST') {
        const sessionId = sessionForRequest(request, response, repository);
        const input = validateTripInput(await readJson(request));
        sendJson(response, 201, repository.createTrip(sessionId, input));
        return;
      }

      const placesMatch = /^\/api\/v1\/trips\/([0-9a-f-]{36})\/places$/.exec(path);
      if (placesMatch && request.method === 'GET') {
        const sessionId = sessionForRequest(request, response, repository);
        const trip = repository.getTrip(sessionId, placesMatch[1]);
        if (!trip) {
          sendJson(response, 404, { error: { code: 'NOT_FOUND', message: 'Не найдено' } });
          return;
        }
        sendJson(response, 200, { places: repository.listPlaces(sessionId, trip.id) });
        return;
      }

      const visitsMatch = /^\/api\/v1\/trips\/([0-9a-f-]{36})\/visits$/.exec(path);
      if (visitsMatch && request.method === 'POST') {
        const sessionId = sessionForRequest(request, response, repository);
        const trip = repository.getTrip(sessionId, visitsMatch[1]);
        if (!trip) {
          sendJson(response, 404, { error: { code: 'NOT_FOUND', message: 'Не найдено' } });
          return;
        }
        const input = validateVisitInput(await readJson(request), trip);
        const result = repository.createVisit(sessionId, trip.id, input);
        if (!result) {
          sendJson(response, 404, { error: { code: 'NOT_FOUND', message: 'Не найдено' } });
          return;
        }
        sendJson(response, 201, result);
        return;
      }

      const match = /^\/api\/v1\/trips\/([0-9a-f-]{36})$/.exec(path);
      if (match && request.method === 'GET') {
        const sessionId = sessionForRequest(request, response, repository);
        const trip = repository.getTrip(sessionId, match[1]);
        if (!trip) {
          sendJson(response, 404, { error: { code: 'NOT_FOUND', message: 'Поездка не найдена' } });
          return;
        }
        const visitsByDate = new Map<string, ReturnType<typeof repository.listVisits>>();
        for (const visit of repository.listVisits(sessionId, trip.id)) {
          const dayVisits = visitsByDate.get(visit.date) ?? [];
          dayVisits.push(visit);
          visitsByDate.set(visit.date, dayVisits);
        }
        const days = projectTripDays(trip).map(day => ({ ...day, visits: visitsByDate.get(day.date) ?? [] }));
        sendJson(response, 200, { ...trip, days });
        return;
      }

      sendJson(response, 404, { error: { code: 'NOT_FOUND', message: 'Не найдено' } });
    } catch (error) {
      if (error instanceof InvalidTripDateRangeError || error instanceof InvalidTripNameError || error instanceof InvalidTripDestinationError || error instanceof InvalidPlaceInputError || error instanceof InvalidVisitInputError) {
        sendJson(response, 422, { error: { code: error.code, message: error.message, field: error.field } });
      } else if (error instanceof SyntaxError) {
        sendJson(response, 400, { error: { code: 'INVALID_JSON', message: 'Некорректный JSON' } });
      } else {
        sendJson(response, 500, { error: { code: 'INTERNAL_ERROR', message: 'Не удалось сохранить изменения' } });
      }
    }
  });
  const originalClose = server.close.bind(server);
  server.close = (callback: () => void) => originalClose(() => {
    repository.close();
    callback();
  });
  return server;
}
