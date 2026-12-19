PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS places (
  id TEXT NOT NULL PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  address TEXT,
  UNIQUE (id, trip_id)
);
CREATE INDEX IF NOT EXISTS places_trip_idx ON places(trip_id);
CREATE TABLE IF NOT EXISTS visits (
  id TEXT NOT NULL PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES trips(id),
  place_id TEXT NOT NULL,
  date TEXT NOT NULL,
  position INTEGER NOT NULL CHECK (position >= 1),
  FOREIGN KEY (place_id, trip_id) REFERENCES places(id, trip_id),
  UNIQUE (trip_id, date, position)
);
CREATE INDEX IF NOT EXISTS visits_trip_date_idx ON visits(trip_id, date);
