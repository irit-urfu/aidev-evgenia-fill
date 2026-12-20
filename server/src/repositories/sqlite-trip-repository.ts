import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Trip, TripInput } from '../domain/trip.ts';
import type { Place, PlaceInput, Visit, VisitInput, VisitView } from '../domain/place-visit.ts';
import { InvalidVisitOrderError } from '../domain/invalid-visit-order-error.ts';
import { TripDatesConflictError } from '../domain/trip-dates-conflict-error.ts';

interface TripRow {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  destination: string | null;
}

interface PlaceRow {
  id: string;
  trip_id: string;
  name: string;
  address: string | null;
}

interface VisitViewRow extends VisitRow {
  trip_id: string;
  place_name: string;
  place_address: string | null;
}

interface VisitRow {
  id: string;
  place_id: string;
  date: string;
  position: number;
}

function toPlace(row: PlaceRow): Place {
  return {
    id: row.id,
    tripId: row.trip_id,
    name: row.name,
    ...(row.address ? { address: row.address } : {})
  };
}

function toVisit(row: VisitRow): Visit {
  return { id: row.id, placeId: row.place_id, date: row.date, position: row.position };
}

function toVisitView(row: VisitViewRow): VisitView {
  return { ...toVisit(row), place: toPlace({ id: row.place_id, trip_id: row.trip_id, name: row.place_name, address: row.place_address }) };
}

function toTrip(row: TripRow): Trip {
  return {
    id: row.id,
    name: row.name,
    startDate: row.start_date,
    endDate: row.end_date,
    ...(row.destination ? { destination: row.destination } : {})
  };
}

export class SqliteTripRepository {
  private readonly database: DatabaseSync;

  constructor(location: string) {
    if (location !== ':memory:') {
      mkdirSync(dirname(location), { recursive: true });
    }
    this.database = new DatabaseSync(location);
    this.database.exec(readFileSync(new URL('../../migrations/001-trips.sql', import.meta.url), 'utf8'));
    this.database.exec(readFileSync(new URL('../../migrations/002-places-visits.sql', import.meta.url), 'utf8'));
  }

  hasSession(id: string): boolean {
    return Boolean(this.database.prepare('SELECT id FROM sessions WHERE id = ?').get(id));
  }

  createSession(): string {
    const id = randomUUID();
    this.database.prepare('INSERT INTO sessions(id) VALUES (?)').run(id);
    return id;
  }

  createTrip(sessionId: string, input: TripInput): Trip {
    const id = randomUUID();
    this.database.prepare('INSERT INTO trips(id, session_id, name, start_date, end_date, destination) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, sessionId, input.name, input.startDate, input.endDate, input.destination ?? '');
    return { id, ...input };
  }

  listTrips(sessionId: string): Trip[] {
    const rows = this.database.prepare('SELECT id, name, start_date, end_date, destination FROM trips WHERE session_id = ? ORDER BY rowid')
      .all(sessionId) as TripRow[];
    return rows.map(toTrip);
  }

  getTrip(sessionId: string, id: string): Trip | null {
    const row = this.database.prepare('SELECT id, name, start_date, end_date, destination FROM trips WHERE session_id = ? AND id = ?')
      .get(sessionId, id) as TripRow | undefined;
    return row ? toTrip(row) : null;
  }

  listPlaces(sessionId: string, tripId: string): Place[] {
    const rows = this.database.prepare(`
      SELECT p.id, p.trip_id, p.name, p.address FROM places p
      JOIN trips t ON p.trip_id = t.id
      WHERE t.session_id = ? AND t.id = ? ORDER BY p.rowid
    `).all(sessionId, tripId) as PlaceRow[];
    return rows.map(toPlace);
  }

  listVisits(sessionId: string, tripId: string): Visit[] {
    const rows = this.database.prepare(`
      SELECT v.id, v.place_id, v.date, v.position FROM visits v
      JOIN trips t ON v.trip_id = t.id
      WHERE t.session_id = ? AND t.id = ? ORDER BY v.date, v.position
    `).all(sessionId, tripId) as VisitRow[];
    return rows.map(toVisit);
  }

  createVisit(sessionId: string, tripId: string, input: VisitInput): { place: Place; visit: Visit } | null {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      if (!this.getTrip(sessionId, tripId)) {
        this.database.exec('ROLLBACK');
        return null;
      }
      let place: Place;
      if (input.placeId) {
        const row = this.database.prepare(`
          SELECT p.id, p.trip_id, p.name, p.address FROM places p
          JOIN trips t ON p.trip_id = t.id
          WHERE t.session_id = ? AND t.id = ? AND p.id = ?
        `).get(sessionId, tripId, input.placeId) as PlaceRow | undefined;
        if (!row) {
          this.database.exec('ROLLBACK');
          return null;
        }
        place = toPlace(row);
      } else {
        const data = input.place as PlaceInput;
        place = { id: randomUUID(), tripId, ...data };
        this.database.prepare('INSERT INTO places(id, trip_id, name, address) VALUES (?, ?, ?, ?)')
          .run(place.id, tripId, data.name, data.address ?? '');
      }
      const positionRow = this.database.prepare('SELECT COALESCE(MAX(position), 0) + 1 AS next_position FROM visits WHERE trip_id = ? AND date = ?')
        .get(tripId, input.date) as { next_position: number };
      const visit = { id: randomUUID(), placeId: place.id, date: input.date, position: positionRow.next_position };
      this.database.prepare('INSERT INTO visits(id, trip_id, place_id, date, position) VALUES (?, ?, ?, ?, ?)')
        .run(visit.id, tripId, place.id, input.date, String(visit.position));
      this.database.exec('COMMIT');
      return { place, visit };
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  listDayVisits(sessionId: string, tripId: string, date: string): VisitView[] {
    const rows = this.database.prepare(`
      SELECT v.id, v.trip_id, v.place_id, v.date, v.position,
        p.name AS place_name, p.address AS place_address
      FROM visits v JOIN places p ON v.place_id = p.id AND v.trip_id = p.trip_id
      JOIN trips t ON v.trip_id = t.id
      WHERE t.session_id = ? AND t.id = ? AND v.date = ? ORDER BY v.position
    `).all(sessionId, tripId, date) as VisitViewRow[];
    return rows.map(toVisitView);
  }

  reorderVisits(sessionId: string, tripId: string, date: string, ids: unknown): VisitView[] {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const existing = this.listDayVisits(sessionId, tripId, date);
      if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string') || ids.length !== existing.length ||
        new Set(ids).size !== existing.length || ids.some(id => !existing.some(visit => visit.id === id))) {
        throw new InvalidVisitOrderError();
      }
      const offset = existing.length + 1;
      for (const [index, visit] of existing.entries()) {
        this.database.prepare('UPDATE visits SET position = ? WHERE id = ?')
          .run(String(offset + index), visit.id);
      }
      for (const [index, id] of ids.entries()) {
        this.database.prepare('UPDATE visits SET position = ? WHERE id = ?')
          .run(String(index + 1), id);
      }
      const result = this.listDayVisits(sessionId, tripId, date);
      this.database.exec('COMMIT');
      return result;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  deleteVisit(sessionId: string, tripId: string, visitId: string): boolean {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const row = this.database.prepare(`
        SELECT v.date, v.position FROM visits v JOIN trips t ON v.trip_id = t.id
        WHERE v.id = ? AND v.trip_id = ? AND t.session_id = ?
      `).get(visitId, tripId, sessionId) as { date: string; position: number } | undefined;
      if (!row) {
        this.database.exec('ROLLBACK');
        return false;
      }
      this.database.prepare('DELETE FROM visits WHERE id = ?').run(visitId);
      const remaining = this.database.prepare(`
        SELECT id FROM visits WHERE trip_id = ? AND date = ? AND position > ? ORDER BY position
      `).all(tripId, row.date, String(row.position)) as { id: string }[];
      for (const [index, item] of remaining.entries()) {
        this.database.prepare('UPDATE visits SET position = ? WHERE id = ?')
          .run(String(row.position + index), item.id);
      }
      this.database.exec('COMMIT');
      return true;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  deleteTrip(sessionId: string, id: string): boolean {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      if (!this.getTrip(sessionId, id)) {
        this.database.exec('ROLLBACK');
        return false;
      }
      this.database.prepare('DELETE FROM visits WHERE trip_id = ?').run(id);
      this.database.prepare('DELETE FROM places WHERE trip_id = ?').run(id);
      this.database.prepare('DELETE FROM trips WHERE id = ? AND session_id = ?').run(id, sessionId);
      this.database.exec('COMMIT');
      return true;
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  updateTrip(sessionId: string, id: string, input: TripInput): Trip | null {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      const old = this.getTrip(sessionId, id);
      if (!old) {
        this.database.exec('ROLLBACK');
        return null;
      }
      const affected = this.database.prepare(`
        SELECT v.date, p.name AS placeName FROM visits v
        JOIN places p ON v.place_id = p.id AND v.trip_id = p.trip_id
        WHERE v.trip_id = ? AND (v.date < ? OR v.date > ?)
        ORDER BY v.date, v.position
      `).all(id, input.startDate, input.endDate) as { date: string; placeName: string }[];
      if (affected.length) {
        throw new TripDatesConflictError(affected);
      }
      this.database.prepare(`
        UPDATE trips SET name = ?, destination = ?, start_date = ?, end_date = ?
        WHERE id = ? AND session_id = ?
      `).run(input.name, input.destination ?? '', input.startDate, input.endDate, id, sessionId);
      this.database.exec('COMMIT');
      return { id, ...input };
    } catch (error) {
      this.database.exec('ROLLBACK');
      throw error;
    }
  }

  close(): void {
    this.database.close();
  }
}
