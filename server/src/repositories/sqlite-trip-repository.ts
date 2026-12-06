import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Trip, TripInput } from '../domain/trip.ts';

interface TripRow {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  destination: string | null;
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

  close(): void {
    this.database.close();
  }
}
