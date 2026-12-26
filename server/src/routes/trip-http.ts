import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { InvalidTripDateRangeError } from '../domain/invalid-trip-date-range-error.ts';
import { InvalidTripDestinationError, InvalidTripNameError, projectTripDays, validateTripInput } from '../domain/trip.ts';
import { SqliteTripRepository } from '../repositories/sqlite-trip-repository.ts';
import { InvalidPlaceInputError } from '../domain/invalid-place-input-error.ts';
import { InvalidVisitInputError } from '../domain/invalid-visit-input-error.ts';
import { validateVisitInput } from '../domain/place-visit.ts';
import { InvalidVisitOrderError } from '../domain/invalid-visit-order-error.ts';
import { TripDatesConflictError } from '../domain/trip-dates-conflict-error.ts';
import { validateTripDay } from '../domain/validate-trip-day.ts';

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
      if (request.method === 'GET') {
        const assets: Record<string, { file: string; type: string }> = {
          '/': { file: 'index.html', type: 'text/html; charset=utf-8' },
          '/index.html': { file: 'index.html', type: 'text/html; charset=utf-8' },
          '/app.js': { file: 'app.js', type: 'text/javascript; charset=utf-8' },
          '/style.css': { file: 'style.css', type: 'text/css; charset=utf-8' }
        };
        const asset = assets[path];
        if (asset) {
          const content = readFileSync(new URL(`../../../web/${asset.file}`, import.meta.url), 'utf8');
          response.writeHead(200, { 'content-type': asset.type, 'cache-control': 'no-store',
            'content-security-policy': "default-src 'self'; connect-src 'self'; img-src 'self'; style-src 'self'; script-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'" });
          response.end(content);
          return;
        }
      }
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

      const dayMatch = /^\/api\/v1\/trips\/([0-9a-f-]{36})\/days\/(\d{4}-\d{2}-\d{2})\/visits(?:\/order)?$/.exec(path);
      if (dayMatch && ((path.endsWith('/order') && request.method === 'PUT') || (!path.endsWith('/order') && request.method === 'GET'))) {
        const sessionId = sessionForRequest(request, response, repository);
        const trip = repository.getTrip(sessionId, dayMatch[1]);
        if (!trip) {
          sendJson(response, 404, { error: { code: 'NOT_FOUND', message: 'Не найдено' } });
          return;
        }
        validateTripDay(dayMatch[2], trip);
        if (request.method === 'GET') {
          sendJson(response, 200, { visits: repository.listDayVisits(sessionId, trip.id, dayMatch[2]) });
        } else {
          const input = await readJson(request);
          const ids = input && typeof input === 'object' && !Array.isArray(input)
            ? (input as Record<string, unknown>).visitIds : undefined;
          sendJson(response, 200, { visits: repository.reorderVisits(sessionId, trip.id, dayMatch[2], ids) });
        }
        return;
      }

      const deleteMatch = /^\/api\/v1\/trips\/([0-9a-f-]{36})\/visits\/([0-9a-f-]{36})$/.exec(path);
      if (deleteMatch && request.method === 'DELETE') {
        const sessionId = sessionForRequest(request, response, repository);
        if (!repository.deleteVisit(sessionId, deleteMatch[1], deleteMatch[2])) {
          sendJson(response, 404, { error: { code: 'NOT_FOUND', message: 'Не найдено' } });
          return;
        }
        response.writeHead(204);
        response.end();
        return;
      }

      const match = /^\/api\/v1\/trips\/([0-9a-f-]{36})$/.exec(path);
      if (match && request.method === 'DELETE') {
        const sessionId = sessionForRequest(request, response, repository);
        if (!repository.deleteTrip(sessionId, match[1])) {
          sendJson(response, 404, { error: { code: 'NOT_FOUND', message: 'Не найдено' } });
          return;
        }
        response.writeHead(204);
        response.end();
        return;
      }
      if (match && request.method === 'PATCH') {
        const sessionId = sessionForRequest(request, response, repository);
        const existing = repository.getTrip(sessionId, match[1]);
        if (!existing) {
          sendJson(response, 404, { error: { code: 'NOT_FOUND', message: 'Не найдено' } });
          return;
        }
        const patch = await readJson(request);
        if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
          sendJson(response, 422, { error: { code: 'INVALID_TRIP_NAME', message: 'Введите название поездки', field: 'name' } });
          return;
        }
        const fields = patch as Record<string, unknown>;
        const input = validateTripInput({ ...existing, ...fields });
        const updated = repository.updateTrip(sessionId, existing.id, input);
        sendJson(response, 200, updated);
        return;
      }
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
      if (error instanceof TripDatesConflictError) {
        sendJson(response, 409, { error: { code: error.code, message: error.message, affectedVisits: error.affectedVisits } });
      } else if (error instanceof InvalidTripDateRangeError || error instanceof InvalidTripNameError || error instanceof InvalidTripDestinationError || error instanceof InvalidPlaceInputError || error instanceof InvalidVisitInputError || error instanceof InvalidVisitOrderError) {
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
